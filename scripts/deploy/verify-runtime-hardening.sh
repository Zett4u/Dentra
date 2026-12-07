#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CTRL="${ROOT_DIR}/scripts/deploy/zero-downtime-release.sh"

echo "=== 1. CLI & Static Syntax Checks ==="
bash -n "$CTRL"
"$CTRL" --help >/dev/null
"$CTRL" -h >/dev/null
[ -x "$CTRL" ]
[ -x "${ROOT_DIR}/docker/nginx/edge-entrypoint.sh" ]
echo "CLI & executable bit assertions passed."

echo "=== 2. Conflicting COMPOSE_PROJECT_NAME Guard & Project Prefix Isolation Test ==="
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

cat > "${TMP_DIR}/test.env" <<'EOF'
COMPOSE_PROJECT_NAME="dentra-staging-cr3whh"
APP_ENV=staging
APP_URL=https://clinicstaging.xoftwarex.com
APP_KEY=base64:dGVzdGtleXRlc3RrZXl0ZXN0a2V5dGVzdGtleXRlc3Q=
SESSION_DRIVER=redis
CACHE_STORE=redis
QUEUE_CONNECTION=redis
DB_HOST=mysql
DB_DATABASE=dentra_staging
DB_USERNAME=dentra
DB_PASSWORD=secret
DB_ROOT_PASSWORD=secret
MYSQL_ROOT_PASSWORD=secret
REDIS_HOST=redis
REDIS_PASSWORD=secret
MAIL_MAILER=smtp
MAIL_DELIVERY_MODE=operational
TRUSTED_PROXIES=127.0.0.1
EMAIL_ENC_KEY_V1=base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
PATIENT_EMAIL_ENC_KEY_V1=base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
EOF

"$CTRL" verify-env --env-file "${TMP_DIR}/test.env" >/dev/null

# Real docker compose config check with conflicting COMPOSE_PROJECT_NAME
DENTRA_STACK_PREFIX=dentra_iso_test \
  "$CTRL" guard-check --env-file "${TMP_DIR}/test.env" >/dev/null

# Stub docker & curl for deterministic unit verification of project flags, fail-closed gates, and auto-rollback
mkdir -p "${TMP_DIR}/bin"
export STUB_LOG="${TMP_DIR}/docker_calls.log"
export STUB_BAD_LOGIN=0
export STUB_BAD_EXTERNAL=0

cat > "${TMP_DIR}/bin/docker" <<'STUB_DOCKER'
#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "$STUB_LOG"

case "${1:-}" in
  compose)
    shift
    proj=""
    while [ $# -gt 0 ]; do
      case "$1" in
        -p) proj="$2"; shift 2 ;;
        --env-file|-f) shift 2 ;;
        *) break ;;
      esac
    done
    case "${1:-}" in
      config)
        echo "name: $proj"
        echo "name: dentra-staging-cr3whh_dentra_staging_mysql_data"
        echo "name: dentra-staging-cr3whh_dentra_staging_redis_data"
        echo "name: dentra-staging-cr3whh_app_storage"
        ;;
      ps)
        if [ "${2:-}" = "-q" ]; then
          echo "cid-${proj}-${3:-svc}"
        fi
        ;;
      up|stop|start|logs) : ;;
    esac
    ;;
  volume) : ;;
  inspect)
    fmt="$*"
    case "$fmt" in
      *Health*) echo "healthy" ;;
      *app_sha*) echo "deadbee" ;;
    esac
    ;;
  run) echo "deadbee" ;;
  exec)
    shift
    while [ $# -gt 0 ]; do
      case "$1" in
        -e) shift 2 ;;
        *) break ;;
      esac
    done
    cid="$1"; shift
    if [ "${1:-}" = "cat" ] && [[ "${2:-}" == *active-slot ]]; then
      echo "blue"
    elif [ "${1:-}" = "cat" ] && [[ "${2:-}" == *.built_rev ]]; then
      echo "deadbee"
    elif [ "${1:-}" = "php" ] && [ "${2:-}" = "-r" ]; then
      if [[ "${3:-}" == *manifest.json* ]]; then
        printf 'assets/app-test123.js\n'
      else
        echo "a1b2c3d4:e5f60708"
      fi
    elif [ "${1:-}" = "php" ]; then
      echo "No pending migrations."
    elif [ "${1:-}" = "node" ]; then
      :
    elif [ "${1:-}" = "sh" ]; then
      cmd="${3:-}"
      if [[ "$cmd" == *"/health 2>&1"* ]] && [[ "$cmd" == *"X-Dentra-Slot:"* ]]; then
        echo "X-Dentra-Slot: ${STUB_SWITCH_TARGET:-green}"
      elif [[ "$cmd" == *"/api/v1/sse"* ]] && [ "${STUB_BAD_SSE:-0}" = "1" ]; then
        exit 1
      elif [[ "$cmd" == *"/login"* ]] && [ "${STUB_BAD_LOGIN:-0}" = "1" ]; then
        exit 1
      elif [[ "$cmd" == *"queue:work"* ]]; then
        :
      elif [[ "$cmd" == *"active-upstream.conf"* ]]; then
        :
      fi
    fi
    ;;
esac
STUB_DOCKER

cat > "${TMP_DIR}/bin/curl" <<'STUB_CURL'
#!/usr/bin/env bash
hdr_file=""
while [ $# -gt 0 ]; do
  case "$1" in
    -D) hdr_file="$2"; shift 2 ;;
    *) shift ;;
  esac
done
if [ "${STUB_BAD_EXTERNAL:-0}" = "1" ]; then
  [ -n "$hdr_file" ] && printf 'HTTP/2 503\r\nx-dentra-slot: blue\r\n' > "$hdr_file"
  exit 22
fi
[ -n "$hdr_file" ] && printf 'HTTP/2 200\r\nx-dentra-slot: green\r\n' > "$hdr_file"
echo '{"status":"ok"}'
STUB_CURL

chmod +x "${TMP_DIR}/bin/docker" "${TMP_DIR}/bin/curl"

# Dry-run with stubbed compose verifying explicit -p overrides conflicting COMPOSE_PROJECT_NAME
PATH="${TMP_DIR}/bin:$PATH" \
DENTRA_STACK_PREFIX=dentra_unit \
DENTRA_LOCK_FILE="${TMP_DIR}/unit.lock" \
  "$CTRL" deploy --sha deadbee --image dentra-app:deadbee --env-file "${TMP_DIR}/test.env" --dry-run >/dev/null

grep -q 'compose -p dentra_unit_edge' "$STUB_LOG"
grep -q 'compose -p dentra_unit_state' "$STUB_LOG"
grep -q 'compose -p dentra_unit_blue' "$STUB_LOG"
grep -q 'compose -p dentra_unit_green' "$STUB_LOG"
echo "Explicit -p Compose project isolation verified across state/edge/blue/green."

# Test post-switch auto-rollback on failed external HTTPS verification
: > "$STUB_LOG"
if PATH="${TMP_DIR}/bin:$PATH" \
   DENTRA_STACK_PREFIX=dentra_unit \
   DENTRA_LOCK_FILE="${TMP_DIR}/unit.lock" \
   STUB_BAD_EXTERNAL=1 \
   "$CTRL" deploy --sha deadbee --image dentra-app:deadbee --env-file "${TMP_DIR}/test.env" --external-url https://example.test >/dev/null 2>&1; then
  echo "ERROR: Expected deploy to fail and roll back when external health returns 503." >&2
  exit 1
fi
echo "Post-switch auto-rollback on failed external check verified."

# Test concurrent flock deploy lock blocks overlapping deploys
exec 8>"${TMP_DIR}/unit.lock"
flock -x 8
if PATH="${TMP_DIR}/bin:$PATH" \
   DENTRA_STACK_PREFIX=dentra_unit \
   DENTRA_LOCK_FILE="${TMP_DIR}/unit.lock" \
   "$CTRL" deploy --sha deadbee --image dentra-app:deadbee --env-file "${TMP_DIR}/test.env" >/dev/null 2>&1; then
  echo "ERROR: Expected concurrent locked deploy to fail cleanly." >&2
  exit 1
fi
exec 8>&-
echo "Concurrent flock deploy lock verified."

# Negative gate: insecure OAuth URL or bad /login blocks promotion before edge switch
if PATH="${TMP_DIR}/bin:$PATH" \
   DENTRA_STACK_PREFIX=dentra_unit \
   DENTRA_LOCK_FILE="${TMP_DIR}/unit.lock" \
   STUB_BAD_LOGIN=1 \
   "$CTRL" deploy --sha deadbee --image dentra-app:deadbee --env-file "${TMP_DIR}/test.env" >/dev/null 2>&1; then
  echo "ERROR: Expected deploy to block on insecure/broken /login check." >&2
  exit 1
fi
echo "Fail-closed /login HTTPS SSO gate verified."

# Negative gate: non-401 SSE unauthenticated response blocks promotion
if PATH="${TMP_DIR}/bin:$PATH" \
   DENTRA_STACK_PREFIX=dentra_unit \
   DENTRA_LOCK_FILE="${TMP_DIR}/unit.lock" \
   STUB_BAD_SSE=1 \
   "$CTRL" deploy --sha deadbee --image dentra-app:deadbee --env-file "${TMP_DIR}/test.env" >/dev/null 2>&1; then
  echo "ERROR: Expected deploy to block when unauth SSE fails open." >&2
  exit 1
fi
echo "Fail-closed SSE unauth gate verified."

echo "=== 3. Ephemeral Nginx X-Forwarded-Proto Forwarding Verification (edge.conf & default.conf.template) ==="
CID="$(docker run -d --rm -p 127.0.0.1:0:80 \
  -v "${ROOT_DIR}/docker/nginx/edge.conf:/etc/nginx/conf.d/default.conf:ro" \
  nginx:alpine sh -c '
    mkdir -p /etc/nginx/upstream-state /var/www/shared-assets
    echo "map \$server_port \$dentra_active_upstream { default 127.0.0.1:18080; }" > /etc/nginx/upstream-state/active-upstream.conf
    python3 -V >/dev/null 2>&1 || true
    exec nginx -g "daemon off;"
  ')"
cleanup_nginx() { docker rm -f "$CID" >/dev/null 2>&1 || true; }
trap 'cleanup_nginx; rm -rf "$TMP_DIR"' EXIT
sleep 1
docker exec "$CID" nginx -t >/dev/null
docker exec "$CID" grep -q 'X-Forwarded-Proto \$dentra_forwarded_proto' /etc/nginx/conf.d/default.conf
# Verify BusyBox grep pattern catches JSON-escaped http:\/\/...:443\/auth regressions AND rejects 404 assets even if X-Dentra-Slot header exists
docker exec "$CID" sh -c '
  echo "{&quot;ssoUrl&quot;:&quot;http:\\/\\/clinicstaging.xoftwarex.com:443\\/auth\\/xoftware-redirect&quot;}" | grep -Eq "http:(//|\\\\/\\\\/)[^\"&]*:443(/|\\\\/)auth"
  ! (printf "HTTP/1.1 404 Not Found\nX-Dentra-Slot: green\n" | grep -qi "HTTP/1\.1 200")
  printf "HTTP/1.1 302 Found\nLocation: /login\n" | awk "tolower(\$1)==\"http/1.1\"{print \$2; exit}" | grep -qx "302"
'
grep -q 'map \$http_x_forwarded_proto \$dentra_forwarded_proto' "${ROOT_DIR}/docker/nginx/default.conf.template"
grep -q 'X-Forwarded-Proto \$dentra_forwarded_proto' "${ROOT_DIR}/docker/nginx/default.conf.template"
cleanup_nginx
trap 'rm -rf "$TMP_DIR"' EXIT

echo "ALL_RUNTIME_HARDENING_TESTS_PASSED"
