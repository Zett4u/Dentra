#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# DENTRA V2 — ZERO-DOWNTIME BLUE-GREEN RELEASE CONTROLLER & AUTOMATED GUARDS
# Enforces .agents/rules/dentra-zero-downtime-deployment.md on every operation.
# ==============================================================================

ROOT_DIR="${DENTRA_ROOT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
STACK_PREFIX="${DENTRA_STACK_PREFIX:-dentra_staging}"
BACKEND_NET="${DENTRA_BACKEND_NETWORK:-${STACK_PREFIX}_backend_net}"
PUBLIC_NET="${DENTRA_PUBLIC_NETWORK:-dokploy-network}"
EDGE_ALIAS="${DENTRA_EDGE_ALIAS:-dentra_staging_edge}"
LOCK_FILE="${DENTRA_LOCK_FILE:-/tmp/${STACK_PREFIX}-deploy.lock}"

MYSQL_VOL="${DENTRA_MYSQL_VOLUME:-dentra-staging-cr3whh_dentra_staging_mysql_data}"
REDIS_VOL="${DENTRA_REDIS_VOLUME:-dentra-staging-cr3whh_dentra_staging_redis_data}"
STORAGE_VOL="${DENTRA_STORAGE_VOLUME:-dentra-staging-cr3whh_app_storage}"
SHARED_ASSETS_VOL="${DENTRA_SHARED_ASSETS_VOLUME:-${STACK_PREFIX}_shared_vite_assets}"
ENV_FILE="${DENTRA_ENV_FILE:-/etc/dokploy/compose/dentra-staging-cr3whh/code/.env}"

STATE_COMPOSE="${ROOT_DIR}/docker-compose.state.yml"
EDGE_COMPOSE="${ROOT_DIR}/docker-compose.edge.yml"
SLOT_COMPOSE="${ROOT_DIR}/docker-compose.slot.yml"

usage() {
    cat <<'EOF'
Usage: zero-downtime-release.sh <command> [options]

Commands:
  init-state    Verify non-concurrent external DB/Redis mounts, start state + edge safely
  deploy        Validate guards, env, & external volumes; boot inactive slot, verify & switch
  rollback      Verify standby slot health and atomically switch edge back (never mutates DB)
  verify-slot   Run full readiness, log, and redacted APP_KEY/SSE parity checks on a slot
  verify-env    Validate required keys & print redacted SHA-8 fingerprints from --env-file
  guard-check   Run all static Compose, volume-adoption, Traefik, and migration release guards
  prune-assets  Safely remove retained Vite assets older than --retain-hours not in manifests
  status        Report active slot, container health, and stack status

Options:
  --sha <sha>              Explicit Git/release SHA (required for deploy)
  --image <repo:tag>       Immutable app Docker image tag (required for deploy)
  --slot <blue|green>      Target slot override
  --env-file <path>        Authoritative runtime .env path (default: /etc/dokploy/compose/dentra-staging-cr3whh/code/.env)
  --smoke-cmd <cmd>        Shell command to run against target slot URL before traffic switch
  --external-url <url>     Optional external HTTPS base URL to verify post-switch (auto-rolls back on failure)
  --migrations-approved    Allow approved additive pending migrations
  --retire-standby         Stop standby slot web/app/sse after cutover (omit to keep warm)
  --retain-hours <hours>   Asset retention window for prune-assets (default: 72)
  --dry-run                Validate guards and print plan without mutating state
EOF
}

ACTION="${1:-}"
[ "$ACTION" = "-h" ] || [ "$ACTION" = "--help" ] && { usage; exit 0; }
shift || true

RELEASE_SHA=""
APP_IMAGE=""
EXPLICIT_SLOT=""
DRY_RUN=0
MIGRATIONS_APPROVED=0
RETIRE_STANDBY=0
RETAIN_HOURS=72
SMOKE_CMD=""
EXTERNAL_URL=""
ENV_FILE_EXPLICIT=0

# Argument defaults

log()  { printf '[%s] [dentra-zdt] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { printf '[%s] [dentra-zdt] BLOCKED: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
    case "$1" in
        --sha) RELEASE_SHA="${2:-}"; shift 2 ;;
        --image) APP_IMAGE="${2:-}"; shift 2 ;;
        --slot) EXPLICIT_SLOT="${2:-}"; shift 2 ;;
        --env-file) ENV_FILE="${2:-}"; ENV_FILE_EXPLICIT=1; shift 2 ;;
        --smoke-cmd) SMOKE_CMD="${2:-}"; shift 2 ;;
        --external-url) EXTERNAL_URL="${2:-}"; shift 2 ;;
        --migrations-approved) MIGRATIONS_APPROVED=1; shift ;;
        --retire-standby) RETIRE_STANDBY=1; shift ;;
        --retain-hours) RETAIN_HOURS="${2:-72}"; shift 2 ;;
        --dry-run) DRY_RUN=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) fail "Unknown option: $1" ;;
    esac
done

[ -n "$ACTION" ] || { usage; exit 1; }

compose_env_args() {
    if [ -f "$ENV_FILE" ]; then
        printf -- '--env-file\n%s\n' "$ENV_FILE"
    fi
}

state_compose_cmd() {
    local -a extra=()
    [ -f "$ENV_FILE" ] && extra=(--env-file "$ENV_FILE")
    DENTRA_STACK_PREFIX="$STACK_PREFIX" \
    DENTRA_BACKEND_NETWORK="$BACKEND_NET" \
    DENTRA_ENV_FILE="$ENV_FILE" \
    DENTRA_MYSQL_VOLUME="$MYSQL_VOL" \
    DENTRA_REDIS_VOLUME="$REDIS_VOL" \
    DENTRA_STORAGE_VOLUME="$STORAGE_VOL" \
    DENTRA_SHARED_ASSETS_VOLUME="$SHARED_ASSETS_VOL" \
    docker compose -p "${STACK_PREFIX}_state" "${extra[@]}" -f "$STATE_COMPOSE" "$@"
}

edge_compose_cmd() {
    local -a extra=()
    [ -f "$ENV_FILE" ] && extra=(--env-file "$ENV_FILE")
    DENTRA_STACK_PREFIX="$STACK_PREFIX" \
    DENTRA_BACKEND_NETWORK="$BACKEND_NET" \
    DENTRA_PUBLIC_NETWORK="$PUBLIC_NET" \
    DENTRA_EDGE_ALIAS="$EDGE_ALIAS" \
    docker compose -p "${STACK_PREFIX}_edge" "${extra[@]}" -f "$EDGE_COMPOSE" "$@"
}

slot_compose_cmd() {
    local slot="$1"
    shift
    local -a extra=()
    [ -f "$ENV_FILE" ] && extra=(--env-file "$ENV_FILE")
    DENTRA_SLOT="$slot" \
    DENTRA_STACK_PREFIX="$STACK_PREFIX" \
    DENTRA_BACKEND_NETWORK="$BACKEND_NET" \
    DENTRA_PUBLIC_NETWORK="$PUBLIC_NET" \
    DENTRA_ENV_FILE="$ENV_FILE" \
    DENTRA_STORAGE_VOLUME="$STORAGE_VOL" \
    DENTRA_SHARED_ASSETS_VOLUME="$SHARED_ASSETS_VOL" \
    APP_IMAGE="${APP_IMAGE:-placeholder}" \
    DENTRA_RELEASE_SHA="${RELEASE_SHA:-unknown}" \
    docker compose -p "${STACK_PREFIX}_${slot}" "${extra[@]}" -f "$SLOT_COMPOSE" "$@"
}

get_active_slot() {
    local edge_cid
    edge_cid="$(edge_compose_cmd ps -q edge 2>/dev/null || true)"
    if [ -n "$edge_cid" ]; then
        docker exec "$edge_cid" cat /etc/nginx/upstream-state/active-slot 2>/dev/null | tr -d '[:space:]' || echo "blue"
    else
        echo "blue"
    fi
}

opposite_slot() {
    if [ "$1" = "blue" ]; then echo "green"; else echo "blue"; fi
}

validate_env_contract() {
    local require_file="${1:-1}"
    if [ ! -f "$ENV_FILE" ]; then
        if [ "$require_file" -eq 1 ]; then
            fail "Authoritative DENTRA_ENV_FILE not found: $ENV_FILE"
        fi
        log "Info: DENTRA_ENV_FILE ($ENV_FILE) absent in local check; skipping runtime key parity."
        return 0
    fi

    log "Validating required runtime keys & redacted fingerprints in $ENV_FILE..."
    python3 - "$ENV_FILE" <<'PY' || fail "Authoritative environment contract check failed on $ENV_FILE."
import sys, hashlib

path = sys.argv[1]
cfg = {}
with open(path, 'r', encoding='utf-8', errors='replace') as f:
    for raw in f:
        line = raw.strip()
        if not line or line.startswith('#') or '=' not in line:
            continue
        k, v = line.split('=', 1)
        v = v.strip()
        if len(v) >= 2 and ((v[0] == '"' and v[-1] == '"') or (v[0] == "'" and v[-1] == "'")):
            v = v[1:-1]
        cfg[k.strip()] = v

required = [
    'APP_ENV', 'APP_URL', 'APP_KEY',
    'SESSION_DRIVER', 'CACHE_STORE', 'QUEUE_CONNECTION',
    'DB_HOST', 'DB_DATABASE', 'DB_USERNAME', 'DB_PASSWORD',
    'REDIS_HOST', 'MAIL_MAILER', 'MAIL_DELIVERY_MODE',
    'TRUSTED_PROXIES', 'EMAIL_ENC_KEY_V1', 'PATIENT_EMAIL_ENC_KEY_V1',
]
missing = [k for k in required if not cfg.get(k)]
if missing:
    print("Missing required env keys:", ", ".join(missing), file=sys.stderr)
    sys.exit(1)

if cfg.get('SESSION_DRIVER') != 'redis' or cfg.get('CACHE_STORE') != 'redis' or cfg.get('QUEUE_CONNECTION') != 'redis':
    print("Invalid Redis state drivers (must all be redis).", file=sys.stderr)
    sys.exit(1)

non_secret = {'APP_ENV', 'APP_URL', 'SESSION_DRIVER', 'CACHE_STORE', 'QUEUE_CONNECTION', 'MAIL_MAILER', 'MAIL_DELIVERY_MODE'}
for k in required:
    val = cfg[k]
    summary = val if k in non_secret else f"SET:sha8={hashlib.sha256(val.encode()).hexdigest()[:8]}"
    print(f"  env_ok {k}={summary}")
PY
}

validate_external_volumes_config() {
    local check_live_existence="${1:-0}"
    log "Validating external volume adoption declarations & Blue/Green consistency..."

    # Ensure Compose definitions never fall back to creating implicit empty DB/Redis/Storage volumes
    python3 - "$STATE_COMPOSE" "$SLOT_COMPOSE" <<'PY' || fail "Compose volume external contract check failed."
import sys, re

state_txt = open(sys.argv[1]).read()
slot_txt = open(sys.argv[2]).read()

for label, content, req_vols in [
    ("docker-compose.state.yml", state_txt, ("mysql_data", "redis_data", "app_storage")),
    ("docker-compose.slot.yml", slot_txt, ("app_storage", "shared_vite_assets")),
]:
    if "\nvolumes:\n" not in content:
        print(f"{label} missing top-level volumes block", file=sys.stderr)
        sys.exit(1)
    vols_section = content.split("\nvolumes:\n", 1)[1]
    for v in req_vols:
        m = re.search(rf"(?ms)^  {v}:\n(.*?)(?=^  \S|\Z)", vols_section)
        if not m or "external: true" not in m.group(1):
            print(f"{label}: volume '{v}' must set external: true", file=sys.stderr)
            sys.exit(1)
PY

    if [ -f "$ENV_FILE" ]; then
        local st_cfg bl_cfg gr_cfg
        st_cfg="$(state_compose_cmd config 2>/dev/null)" || fail "state compose config invalid"
        bl_cfg="$(slot_compose_cmd blue config 2>/dev/null)" || fail "blue slot compose config invalid"
        gr_cfg="$(slot_compose_cmd green config 2>/dev/null)" || fail "green slot compose config invalid"
        printf '%s' "$st_cfg" | grep -q "name: ${MYSQL_VOL}" || fail "State stack did not resolve mysql_data=${MYSQL_VOL}"
        printf '%s' "$st_cfg" | grep -q "name: ${REDIS_VOL}" || fail "State stack did not resolve redis_data=${REDIS_VOL}"
        printf '%s' "$bl_cfg" | grep -q "name: ${STORAGE_VOL}" || fail "Blue slot did not resolve app_storage=${STORAGE_VOL}"
        printf '%s' "$gr_cfg" | grep -q "name: ${STORAGE_VOL}" || fail "Green slot did not resolve app_storage=${STORAGE_VOL}"
    fi

    if [ "$check_live_existence" -eq 1 ]; then
        for v in "$MYSQL_VOL" "$REDIS_VOL" "$STORAGE_VOL"; do
            docker volume inspect "$v" >/dev/null 2>&1 || fail "Required external volume missing on Docker host: $v"
        done
        log "Verified existing external volumes on Docker host: $MYSQL_VOL, $REDIS_VOL, $STORAGE_VOL."
    fi
}

check_no_concurrent_db_mount() {
    log "Checking no other container concurrently mounts MySQL ($MYSQL_VOL) or Redis ($REDIS_VOL)..."
    local state_mysql_cid state_redis_cid
    state_mysql_cid="$(state_compose_cmd ps -q mysql 2>/dev/null || true)"
    state_redis_cid="$(state_compose_cmd ps -q redis 2>/dev/null || true)"

    local running_ids cid mounts
    running_ids="$(docker ps -q)"
    for cid in $running_ids; do
        [ "$cid" = "$state_mysql_cid" ] || [ "$cid" = "$state_redis_cid" ] && continue
        mounts="$(docker inspect -f '{{range .Mounts}}{{.Name}} {{end}}' "$cid" 2>/dev/null || true)"
        case " $mounts " in
            *" $MYSQL_VOL "*) fail "Container $cid is still running and mounting MySQL volume $MYSQL_VOL. Stop it cleanly before starting state stack." ;;
            *" $REDIS_VOL "*) fail "Container $cid is still running and mounting Redis volume $REDIS_VOL. Stop it cleanly before starting state stack." ;;
        esac
    done
    log "Zero conflicting MySQL/Redis volume mounts detected."
}

check_traefik_safety() {
    log "Checking Traefik router isolation & Edge alias ($EDGE_ALIAS)..."
    grep -qE "dentra_staging_edge|\$\{DENTRA_EDGE_ALIAS" "$EDGE_COMPOSE" || fail "$EDGE_COMPOSE must expose stable network alias on $PUBLIC_NET."
    if grep -qE 'traefik\.http\.routers\.(dentra-staging-web|dentra-staging-cr3whh-3-web)' "$EDGE_COMPOSE"; then
        fail "$EDGE_COMPOSE reuses legacy router name (risk of duplicate-router collision with dentra-staging-cr3whh.yml)."
    fi

    if docker ps -q --filter "name=^dentra_staging_web$" | grep -q .; then
        local legacy_traefik
        legacy_traefik="$(docker inspect -f '{{index .Config.Labels "traefik.enable"}}' dentra_staging_web 2>/dev/null || echo "")"
        if [ "$legacy_traefik" = "true" ] && edge_compose_cmd ps -q edge 2>/dev/null | grep -q .; then
            local edge_traefik
            edge_traefik="$(docker inspect -f '{{index .Config.Labels "traefik.enable"}}' "$(edge_compose_cmd ps -q edge)" 2>/dev/null || echo "")"
            if [ "$edge_traefik" = "true" ]; then
                fail "Both legacy dentra_staging_web and edge have traefik.enable=true concurrently."
            fi
        fi
    fi
}

run_static_guards() {
    local check_live="${1:-0}"
    local require_env="${2:-0}"
    log "Running Phase 9 release guards..."
    for f in "$STATE_COMPOSE" "$EDGE_COMPOSE" "$SLOT_COMPOSE"; do
        [ -f "$f" ] || fail "Required Compose definition missing: $f"
    done

    if grep -qE '^\s*container_name:' "$SLOT_COMPOSE"; then
        fail "$SLOT_COMPOSE contains fixed container_name; two slots cannot run simultaneously."
    fi
    if ! grep -q 'RUN_MIGRATIONS:.*false' "$SLOT_COMPOSE"; then
        fail "$SLOT_COMPOSE must default RUN_MIGRATIONS to false on routine slot startup."
    fi
    if ! grep -q 'shared_vite_assets' "$SLOT_COMPOSE"; then
        fail "$SLOT_COMPOSE must mount shared_vite_assets for old hashed asset continuity."
    fi
    if ! grep -q 'SIGQUIT' "$SLOT_COMPOSE" || ! grep -q 'SIGTERM' "$SLOT_COMPOSE"; then
        fail "$SLOT_COMPOSE must configure SIGQUIT/SIGTERM graceful shutdown signals."
    fi

    validate_external_volumes_config "$check_live"
    check_traefik_safety
    validate_env_contract "$require_env"
    log "All Phase 9 release guards passed."
}

check_migrations_compatibility() {
    local probe_slot="$1"
    local app_cid
    app_cid="$(slot_compose_cmd "$probe_slot" ps -q app 2>/dev/null || true)"
    [ -n "$app_cid" ] || { log "No running app container in slot '$probe_slot' to query migrate:status; skipping DB live check."; return 0; }

    local pending_list
    pending_list="$(docker exec "$app_cid" php artisan migrate:status --pending 2>&1 || true)"
    if printf '%s' "$pending_list" | grep -qi 'No pending migrations'; then
        log "Database migration state clean: zero pending migrations."
        return 0
    fi
    if printf '%s' "$pending_list" | grep -qE '(^|[[:space:].])Pending([[:space:]]|$)'; then
        log "Detected pending database migrations:"
        printf '%s\n' "$pending_list"
        if [ "$MIGRATIONS_APPROVED" -ne 1 ]; then
            fail "Pending migrations require explicit --migrations-approved after expand-and-contract verification."
        fi
        local line fname
        while IFS= read -r line; do
            fname="$(printf '%s' "$line" | sed -nE 's/.*([0-9]{4}_[0-9]{2}_[0-9]{2}_[0-9]+_[A-Za-z0-9_]+).*/\1/p')"
            if [ -n "$fname" ] && [ -f "${ROOT_DIR}/database/migrations/${fname}.php" ]; then
                if grep -qE '->dropColumn\(|Schema::drop(IfExists)?\(|->renameColumn\(|DROP\s+(TABLE|COLUMN)' "${ROOT_DIR}/database/migrations/${fname}.php"; then
                    fail "Pending migration ${fname}.php contains destructive/incompatible DDL; expand-and-contract required."
                fi
            fi
        done <<< "$pending_list"
        log "Pending migrations passed destructive-DDL compatibility check (approved)."
    else
        log "Database migration state clean: zero pending migrations."
    fi
}

wait_for_slot_healthy() {
    local slot="$1"
    local require_scheduler="${2:-1}"
    local deadline=$(( $(date +%s) + 180 ))
    local services="app web sse worker notification_worker"
    if [ "$require_scheduler" = "1" ]; then
        services="$services scheduler"
    fi

    log "Waiting for all containers in slot '$slot' to reach Docker healthy state..."
    while true; do
        local all_ok=1
        for svc in $services; do
            local cid status
            cid="$(slot_compose_cmd "$slot" ps -q "$svc" 2>/dev/null || true)"
            if [ -z "$cid" ]; then
                all_ok=0
                break
            fi
            status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo "missing")"
            if [ "$status" != "healthy" ]; then
                all_ok=0
                break
            fi
        done

        if [ "$all_ok" -eq 1 ]; then
            log "All containers in slot '$slot' reported healthy."
            return 0
        fi
        if [ "$(date +%s)" -ge "$deadline" ]; then
            slot_compose_cmd "$slot" ps >&2 || true
            fail "Timed out waiting for slot '$slot' containers to become healthy."
        fi
        sleep 2
    done
}

verify_slot_readiness() {
    local slot="$1"
    local require_scheduler="${2:-1}"
    wait_for_slot_healthy "$slot" "$require_scheduler"

    local edge_cid sse_cid app_cid
    edge_cid="$(edge_compose_cmd ps -q edge)"
    sse_cid="$(slot_compose_cmd "$slot" ps -q sse)"
    app_cid="$(slot_compose_cmd "$slot" ps -q app)"
    [ -n "$edge_cid" ] && [ -n "$sse_cid" ] && [ -n "$app_cid" ] || fail "Missing runtime container(s) in slot '$slot'."

    log "Verifying HTTP /up, /health, /api/v1/health, and /login on slot '$slot'..."
    docker exec "$edge_cid" sh -c "
        set -e
        wget -q -O- http://web-${slot}:80/up >/dev/null
        wget -q -O- http://web-${slot}:80/health | grep -q '\"status\":\"ok\"'
        wget -q -O- http://web-${slot}:80/health | grep -q '\"database\":\"ok\"'
        wget -q -O- http://web-${slot}:80/health | grep -q '\"cache_queue\":\"ok\"'
        wget -q -O- http://web-${slot}:80/api/v1/health | grep -q '\"status\":\"ok\"'
        LOGIN_HTML=\"\$(wget --header='X-Forwarded-Proto: https' -q -O- http://web-${slot}:80/login)\"
        printf '%s' \"\$LOGIN_HTML\" | grep -qi '<html'
        printf '%s' \"\$LOGIN_HTML\" | grep -q 'data-page='
        if printf '%s' \"\$LOGIN_HTML\" | grep -Eq 'http:(//|\\\\/\\\\/)[^\"&]*:443(/|\\\\/)auth'; then
            echo 'Insecure :443 HTTP OAuth URL detected in /login payload' >&2
            exit 1
        fi
        REDIRECT_CODE=\"\$(wget -S -O /dev/null http://web-${slot}:80/app/follow-ups 2>&1 | awk 'tolower(\$1)==\"http/1.1\"{print \$2; exit}')\"
        [ \"\$REDIRECT_CODE\" = '302' ] || [ \"\$REDIRECT_CODE\" = '401' ]
    " || fail "Slot '$slot' HTTP readiness, Inertia /login, or forwarded HTTPS check failed."

    log "Verifying built Vite manifest & active asset bundles on slot '$slot'..."
    local entry_assets
    entry_assets="$(docker exec "$app_cid" php -r '
        $m = json_decode(@file_get_contents("/var/www/html/public/build/manifest.json"), true);
        if (!is_array($m) || empty($m["resources/js/app.tsx"]["file"])) exit(1);
        echo $m["resources/js/app.tsx"]["file"] . "\n";
        if (!empty($m["resources/js/Pages/FollowUp/Index.tsx"]["file"])) echo $m["resources/js/Pages/FollowUp/Index.tsx"]["file"] . "\n";
    ')" || fail "Slot '$slot' Vite manifest.json invalid or missing app.tsx entrypoint."
    for asset_file in $entry_assets; do
        docker exec "$edge_cid" sh -c "
            HDRS=\"\$(wget -q -S -O /dev/null http://web-${slot}:80/build/${asset_file} 2>&1 || true)\"
            printf '%s' \"\$HDRS\" | grep -qi 'HTTP/1\\.1 200' && printf '%s' \"\$HDRS\" | grep -qi 'X-Dentra-Slot: ${slot}'
        " || fail "Slot '$slot' asset /build/${asset_file} did not return HTTP 200 with X-Dentra-Slot=${slot}."
    done

    log "Verifying SSE fail-closed auth, /healthz & redacted APP_KEY/HMAC parity on slot '$slot'..."
    docker exec "$edge_cid" sh -c '
        c1="$(wget -S -O /dev/null http://web-'"${slot}"':80/api/v1/sse 2>&1 | awk "tolower(\$1)==\"http/1.1\"{print \$2; exit}")"
        c2="$(wget -S -O /dev/null "http://web-'"${slot}"':80/api/v1/sse?token=invalid" 2>&1 | awk "tolower(\$1)==\"http/1.1\"{print \$2; exit}")"
        [ "$c1" = "401" ] && [ "$c2" = "401" ]
    ' || fail "Slot '$slot' unauthenticated /api/v1/sse did not fail closed with 401."
    docker exec "$sse_cid" node -e "fetch('http://127.0.0.1:8080/healthz').then(async r=>{const j=await r.json(); if(!r.ok||!j.ok||!j.redis||j.draining){process.exit(1);}}).catch(()=>process.exit(1))" \
        || fail "Slot '$slot' SSE gateway /healthz verification failed."

    local w_cid nw_cid
    w_cid="$(slot_compose_cmd "$slot" ps -q worker 2>/dev/null || true)"
    nw_cid="$(slot_compose_cmd "$slot" ps -q notification_worker 2>/dev/null || true)"
    [ -n "$w_cid" ] && [ -n "$nw_cid" ] || fail "Missing worker or notification_worker container in slot '$slot'."
    docker exec "$w_cid" sh -c 'tr "\0" " " < /proc/1/cmdline | grep -q "queue:work"' \
        || fail "Queue worker process inactive in slot '$slot'."
    docker exec "$nw_cid" sh -c 'tr "\0" " " < /proc/1/cmdline | grep -q -- "--queue=notifications"' \
        || fail "Notification worker process inactive in slot '$slot'."

    local app_fp sse_fp
    app_fp="$(docker exec "$app_cid" sh -c 'php -r "require \"/var/www/html/vendor/autoload.php\"; \$a=require \"/var/www/html/bootstrap/app.php\"; \$a->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap(); \$k=(string)config(\"app.key\"); \$s=(string)(env(\"SSE_GATEWAY_SECRET\") ?: hash_hmac(\"sha256\",\"dentra-sse-gateway\",\$k)); echo substr(hash(\"sha256\",\$k),0,8).\":\".substr(hash(\"sha256\",\$s),0,8);"')"
    sse_fp="$(docker exec "$sse_cid" node -e 'const c=require("crypto"); const k=process.env.APP_KEY||""; const s=process.env.SSE_GATEWAY_SECRET||c.createHmac("sha256",k).update("dentra-sse-gateway").digest("hex"); console.log(c.createHash("sha256").update(k).digest("hex").slice(0,8)+":"+c.createHash("sha256").update(s).digest("hex").slice(0,8));')"
    [ -n "$app_fp" ] && [ "$app_fp" = "$sse_fp" ] || fail "APP_KEY / SSE_GATEWAY_SECRET fingerprint mismatch between app ($app_fp) and sse ($sse_fp) in slot '$slot'."
    log "Redacted APP_KEY:SSE_SECRET parity verified on slot '$slot' ($app_fp)."

    if [ -n "$RELEASE_SHA" ]; then
        local img_rev label_sha
        img_rev="$(docker exec "$app_cid" cat /var/www/public-image-dist/build/.built_rev 2>/dev/null || echo "")"
        if [ -z "$img_rev" ] || { [ "$img_rev" != "$RELEASE_SHA" ] && [ "${img_rev:0:7}" != "${RELEASE_SHA:0:7}" ]; }; then
            fail "Image .built_rev='${img_rev:-missing}' does not match required --sha='$RELEASE_SHA'."
        fi
        if [ -n "$APP_IMAGE" ]; then
            label_sha="$(docker image inspect -f '{{index .Config.Labels "org.dentra.app_sha"}}' "$APP_IMAGE" 2>/dev/null || echo "")"
            if [ -n "$label_sha" ] && [ "$label_sha" != "$RELEASE_SHA" ] && [ "${label_sha:0:7}" != "${RELEASE_SHA:0:7}" ]; then
                fail "Image label org.dentra.app_sha='$label_sha' does not match required --sha='$RELEASE_SHA'."
            fi
        fi
        log "Release SHA verified inside image (.built_rev=$img_rev)."
    fi

    log "Checking recent container logs on slot '$slot' for fatal errors..."
    local bad_logs
    bad_logs="$(slot_compose_cmd "$slot" logs --tail=50 app web sse 2>&1 | grep -iE 'PHP Fatal error|ParseError|Uncaught Error|SQLSTATE\[' || true)"
    if [ -n "$bad_logs" ]; then
        printf '%s\n' "$bad_logs" >&2
        fail "Fatal/SQL error detected in slot '$slot' logs before promotion."
    fi

    log "Slot '$slot' passed all readiness, security parity & health verification gates."
}

switch_edge_upstream() {
    local target_slot="$1"
    local edge_cid
    edge_cid="$(edge_compose_cmd ps -q edge)"
    [ -n "$edge_cid" ] || fail "Edge proxy container is not running."

    log "Atomically switching edge traffic to slot '$target_slot' (with rollback preservation)..."
    docker exec "$edge_cid" sh -c "
        set -eu
        DIR=/etc/nginx/upstream-state
        cp -f \"\${DIR}/active-upstream.conf\" \"\${DIR}/active-upstream.conf.prev\"
        cp -f \"\${DIR}/active-slot\" \"\${DIR}/active-slot.prev\"

        cat > \"\${DIR}/active-upstream.conf.tmp\" <<'EOF'
map \$server_port \$dentra_active_upstream {
    default web-${target_slot}:80;
}
EOF
        mv \"\${DIR}/active-upstream.conf.tmp\" \"\${DIR}/active-upstream.conf\"
        printf '%s\n' '${target_slot}' > \"\${DIR}/active-slot\"

        if ! nginx -t >/dev/null 2>&1 || ! nginx -s reload >/dev/null 2>&1; then
            mv -f \"\${DIR}/active-upstream.conf.prev\" \"\${DIR}/active-upstream.conf\"
            mv -f \"\${DIR}/active-slot.prev\" \"\${DIR}/active-slot\"
            nginx -t && nginx -s reload
            exit 1
        fi
    " || fail "Edge reload failed; previous upstream preserved cleanly."

    local hdr
    hdr="$(docker exec "$edge_cid" sh -c "wget -S -O /dev/null http://127.0.0.1/health 2>&1" | grep -i 'X-Dentra-Slot:' || true)"
    if ! printf '%s' "$hdr" | grep -qi "$target_slot"; then
        docker exec "$edge_cid" sh -c '
            DIR=/etc/nginx/upstream-state
            mv -f "${DIR}/active-upstream.conf.prev" "${DIR}/active-upstream.conf"
            mv -f "${DIR}/active-slot.prev" "${DIR}/active-slot"
            nginx -s reload
        ' >/dev/null 2>&1 || true
        fail "Post-switch health header check failed ($hdr); previous edge upstream restored."
    fi
    log "Traffic promotion verified via edge ($hdr)."
}

with_deploy_lock() {
    exec 9>"$LOCK_FILE"
    flock -n 9 || fail "Another deployment/rollback holds lock $LOCK_FILE."
}

case "$ACTION" in
    guard-check)
        run_static_guards 0 "$ENV_FILE_EXPLICIT"
        ACTIVE_SLOT="$(get_active_slot)"
        check_migrations_compatibility "$ACTIVE_SLOT"
        ;;

    verify-env)
        validate_env_contract 1
        ;;

    init-state)
        run_static_guards 1 1
        if [ "$DRY_RUN" -eq 1 ]; then
            check_no_concurrent_db_mount
            log "[DRY-RUN] External volumes verified & no concurrent DB mounts; ready to boot state & edge."
            exit 0
        fi
        with_deploy_lock
        check_no_concurrent_db_mount
        state_compose_cmd --profile init run --rm shared_assets_init
        state_compose_cmd up -d --wait
        edge_compose_cmd up -d --wait
        log "Stateful stack and Edge switcher running cleanly on external volumes."
        ;;

    status)
        ACTIVE_SLOT="$(get_active_slot)"
        log "Active Edge Slot: ${ACTIVE_SLOT}"
        edge_compose_cmd ps || true
        slot_compose_cmd blue ps || true
        slot_compose_cmd green ps || true
        ;;

    verify-slot)
        [ "$EXPLICIT_SLOT" = "blue" ] || [ "$EXPLICIT_SLOT" = "green" ] || fail "Specify --slot blue|green."
        verify_slot_readiness "$EXPLICIT_SLOT" 0
        ;;

    deploy)
        [ -n "$RELEASE_SHA" ] || fail "Missing required --sha <commit_sha>."
        [ -n "$APP_IMAGE" ] || fail "Missing required --image <image:tag>."
        if [ "$DRY_RUN" -eq 1 ]; then
            run_static_guards 0 "$ENV_FILE_EXPLICIT"
            ACTIVE_SLOT="$(get_active_slot)"
            TARGET_SLOT="${EXPLICIT_SLOT:-$(opposite_slot "$ACTIVE_SLOT")}"
            log "[DRY-RUN] Active='$ACTIVE_SLOT' -> Target='$TARGET_SLOT', Image='$APP_IMAGE', SHA='$RELEASE_SHA', Volumes=($MYSQL_VOL, $REDIS_VOL, $STORAGE_VOL)"
            check_migrations_compatibility "$ACTIVE_SLOT"
            exit 0
        fi

        run_static_guards 1 1
        with_deploy_lock
        ACTIVE_SLOT="$(get_active_slot)"
        TARGET_SLOT="${EXPLICIT_SLOT:-$(opposite_slot "$ACTIVE_SLOT")}"
        [ "$TARGET_SLOT" != "$ACTIVE_SLOT" ] || fail "Target slot '$TARGET_SLOT' equals active slot '$ACTIVE_SLOT'."

        check_migrations_compatibility "$ACTIVE_SLOT"

        img_rev_pre="$(docker run --rm --entrypoint cat "$APP_IMAGE" /var/www/public-image-dist/build/.built_rev 2>/dev/null || echo "")"
        if [ -z "$img_rev_pre" ] || { [ "$img_rev_pre" != "$RELEASE_SHA" ] && [ "${img_rev_pre:0:7}" != "${RELEASE_SHA:0:7}" ]; }; then
            fail "Image '$APP_IMAGE' .built_rev='${img_rev_pre:-missing}' does not match required --sha='$RELEASE_SHA'."
        fi

        log "Starting inactive slot '$TARGET_SLOT' (keeping '$ACTIVE_SLOT' serving live traffic)..."
        slot_compose_cmd "$TARGET_SLOT" up -d --pull never

        verify_slot_readiness "$TARGET_SLOT" 1

        if [ -n "$SMOKE_CMD" ]; then
            log "Running pre-promotion smoke check against '$TARGET_SLOT'..."
            TARGET_SLOT="$TARGET_SLOT" sh -c "$SMOKE_CMD" || fail "Smoke test failed on '$TARGET_SLOT'; '$ACTIVE_SLOT' remains active."
        fi

        switch_edge_upstream "$TARGET_SLOT"

        if [ -n "$EXTERNAL_URL" ]; then
            log "Verifying external endpoint ${EXTERNAL_URL%/}/health reflects slot '$TARGET_SLOT'..."
            local ext_ok=0 attempt
            for attempt in 1 2 3; do
                if curl -fsS -m 5 -D /tmp/.dentra_ext_hdrs "${EXTERNAL_URL%/}/health" 2>/dev/null | grep -q '"status":"ok"' \
                   && grep -qi "^x-dentra-slot:[[:space:]]*${TARGET_SLOT}" /tmp/.dentra_ext_hdrs; then
                    ext_ok=1
                    break
                fi
                sleep 1
            done
            rm -f /tmp/.dentra_ext_hdrs
            if [ "$ext_ok" -ne 1 ]; then
                log "External health/slot verification failed; auto-rolling back edge to '$ACTIVE_SLOT'..."
                switch_edge_upstream "$ACTIVE_SLOT" || true
                fail "Post-switch external health verification failed on ${EXTERNAL_URL%/}/health; traffic restored to '$ACTIVE_SLOT'."
            fi
            log "Post-switch external HTTPS health verified cleanly on slot '$TARGET_SLOT'."
        fi

        active_app_cid="$(slot_compose_cmd "$ACTIVE_SLOT" ps -q app 2>/dev/null || true)"
        if [ -n "$active_app_cid" ]; then
            docker exec "$active_app_cid" php artisan queue:restart >/dev/null 2>&1 || true
            slot_compose_cmd "$ACTIVE_SLOT" stop scheduler >/dev/null 2>&1 || true
        fi

        if [ "$RETIRE_STANDBY" -eq 1 ]; then
            log "Retiring standby slot '$ACTIVE_SLOT' after explicit --retire-standby flag..."
            slot_compose_cmd "$ACTIVE_SLOT" stop
        else
            log "Standby slot '$ACTIVE_SLOT' remains warm and healthy for instant rollback."
        fi
        ;;

    rollback)
        if [ "$DRY_RUN" -eq 1 ]; then
            run_static_guards 0 "$ENV_FILE_EXPLICIT"
            ACTIVE_SLOT="$(get_active_slot)"
            ROLLBACK_SLOT="${EXPLICIT_SLOT:-$(opposite_slot "$ACTIVE_SLOT")}"
            log "[DRY-RUN] Active='$ACTIVE_SLOT' -> Rollback='$ROLLBACK_SLOT'"
            exit 0
        fi

        run_static_guards 1 1
        ACTIVE_SLOT="$(get_active_slot)"
        ROLLBACK_SLOT="${EXPLICIT_SLOT:-$(opposite_slot "$ACTIVE_SLOT")}"
        [ "$ROLLBACK_SLOT" != "$ACTIVE_SLOT" ] || fail "Rollback slot '$ROLLBACK_SLOT' is already active."

        with_deploy_lock
        log "Ensuring standby slot '$ROLLBACK_SLOT' scheduler is running and verifying full slot readiness before traffic reversal..."
        slot_compose_cmd "$ROLLBACK_SLOT" start scheduler >/dev/null 2>&1 || true
        verify_slot_readiness "$ROLLBACK_SLOT" 1
        switch_edge_upstream "$ROLLBACK_SLOT"
        slot_compose_cmd "$ACTIVE_SLOT" stop scheduler >/dev/null 2>&1 || true
        log "Rollback complete: traffic returned cleanly to '$ROLLBACK_SLOT' without touching database schema."
        ;;

    prune-assets)
        run_static_guards 0 0
        cutoff_epoch=$(( $(date +%s) - RETAIN_HOURS * 3600 ))
        active_manifests=""
        for s in blue green; do
            w_cid="$(slot_compose_cmd "$s" ps -q web 2>/dev/null || true)"
            if [ -n "$w_cid" ]; then
                active_manifests+="$(docker exec "$w_cid" cat /var/www/html/public/build/manifest.json 2>/dev/null || true)"
            fi
        done

        ref_cid="$(slot_compose_cmd "$(get_active_slot)" ps -q app 2>/dev/null || true)"
        [ -n "$ref_cid" ] || fail "Need at least one running app container to inspect /var/www/shared-assets."

        log "Auditing shared Vite assets with retain window >= ${RETAIN_HOURS}h (dry_run=${DRY_RUN})..."
        docker exec -e CUTOFF="$cutoff_epoch" -e DRY="$DRY_RUN" -e MANIFESTS="$active_manifests" "$ref_cid" sh -c '
            RET="/var/www/shared-assets/.retention.tsv"
            [ -f "$RET" ] || { echo "No .retention.tsv found; skipping."; exit 0; }
            while IFS="	" read -r file ts; do
                [ -n "$file" ] || continue
                case "$MANIFESTS" in
                    *"assets/$file"*) continue ;;
                esac
                if [ "${ts:-9999999999}" -lt "$CUTOFF" ]; then
                    if [ "$DRY" = "1" ]; then
                        echo "[DRY-RUN] Would prune expired unreferenced asset: $file"
                    else
                        rm -f "/var/www/shared-assets/$file"
                        echo "Pruned expired unreferenced asset: $file"
                    fi
                fi
            done < "$RET"
        '
        ;;

    *)
        usage
        fail "Unsupported action: $ACTION"
        ;;
esac
