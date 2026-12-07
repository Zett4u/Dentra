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
LOCK_FILE="${DENTRA_LOCK_FILE:-/tmp/${STACK_PREFIX}-deploy.lock}"

STATE_COMPOSE="${ROOT_DIR}/docker-compose.state.yml"
EDGE_COMPOSE="${ROOT_DIR}/docker-compose.edge.yml"
SLOT_COMPOSE="${ROOT_DIR}/docker-compose.slot.yml"

ACTION="${1:-}"
shift || true

RELEASE_SHA=""
APP_IMAGE=""
EXPLICIT_SLOT=""
DRY_RUN=0
MIGRATIONS_APPROVED=0
RETIRE_STANDBY=0
RETAIN_HOURS=72
SMOKE_CMD=""

usage() {
    cat <<'EOF'
Usage: zero-downtime-release.sh <command> [options]

Commands:
  deploy        Validate guards, boot inactive slot, verify readiness/smoke, atomically switch edge
  rollback      Verify standby slot health and atomically switch edge back (never mutates DB)
  verify-slot   Run full readiness & log checks against a specific slot (--slot blue|green)
  guard-check   Run all static & migration release guards without mutating containers
  prune-assets  Safely remove retained Vite assets older than --retain-hours not in active manifests
  status        Report active slot, container health, and stack status

Options:
  --sha <sha>              Explicit Git/release SHA (required for deploy)
  --image <repo:tag>       Immutable app Docker image tag (required for deploy)
  --slot <blue|green>      Target slot override
  --smoke-cmd <cmd>        Shell command to run against target slot URL before traffic switch
  --migrations-approved    Allow approved additive pending migrations
  --retire-standby         Stop standby slot web/app/sse after successful cutover (skip if keeping warm)
  --retain-hours <hours>   Asset retention window for prune-assets (default: 72)
  --dry-run                Validate guards and print plan without mutating state
EOF
}

log()  { printf '[%s] [dentra-zdt] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
fail() { printf '[%s] [dentra-zdt] BLOCKED: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
    case "$1" in
        --sha) RELEASE_SHA="${2:-}"; shift 2 ;;
        --image) APP_IMAGE="${2:-}"; shift 2 ;;
        --slot) EXPLICIT_SLOT="${2:-}"; shift 2 ;;
        --smoke-cmd) SMOKE_CMD="${2:-}"; shift 2 ;;
        --migrations-approved) MIGRATIONS_APPROVED=1; shift ;;
        --retire-standby) RETIRE_STANDBY=1; shift ;;
        --retain-hours) RETAIN_HOURS="${2:-72}"; shift 2 ;;
        --dry-run) DRY_RUN=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) fail "Unknown option: $1" ;;
    esac
done

[ -n "$ACTION" ] || { usage; exit 1; }

slot_compose_cmd() {
    local slot="$1"
    shift
    DENTRA_SLOT="$slot" \
    DENTRA_STACK_PREFIX="$STACK_PREFIX" \
    DENTRA_BACKEND_NETWORK="$BACKEND_NET" \
    DENTRA_PUBLIC_NETWORK="$PUBLIC_NET" \
    APP_IMAGE="${APP_IMAGE:-placeholder}" \
    DENTRA_RELEASE_SHA="${RELEASE_SHA:-unknown}" \
    docker compose -f "$SLOT_COMPOSE" "$@"
}

edge_compose_cmd() {
    DENTRA_STACK_PREFIX="$STACK_PREFIX" \
    DENTRA_BACKEND_NETWORK="$BACKEND_NET" \
    DENTRA_PUBLIC_NETWORK="$PUBLIC_NET" \
    docker compose -f "$EDGE_COMPOSE" "$@"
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

run_static_guards() {
    log "Running Phase 9 static infrastructure release guards..."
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

    log "Static Blue-Green infrastructure guards passed."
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
        # Scan all migrations mentioned or under database/migrations for unapproved destructive DDL
        if grep -rnE '->dropColumn\(|Schema::drop(IfExists)?\(|->renameColumn\(|DROP\s+(TABLE|COLUMN)' "${ROOT_DIR}/database/migrations/" >/dev/null 2>&1; then
            # Inspect only pending migration filenames listed in migrate:status output
            local line fname
            while IFS= read -r line; do
                fname="$(printf '%s' "$line" | sed -nE 's/.*([0-9]{4}_[0-9]{2}_[0-9]{2}_[0-9]+_[A-Za-z0-9_]+).*/\1/p')"
                if [ -n "$fname" ] && [ -f "${ROOT_DIR}/database/migrations/${fname}.php" ]; then
                    if grep -qE '->dropColumn\(|Schema::drop(IfExists)?\(|->renameColumn\(|DROP\s+(TABLE|COLUMN)' "${ROOT_DIR}/database/migrations/${fname}.php"; then
                        fail "Pending migration ${fname}.php contains destructive/incompatible DDL; expand-and-contract required."
                    fi
                fi
            done <<< "$pending_list"
        fi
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

    log "Verifying HTTP /up, /health, /api/v1/health, and critical routes on slot '$slot'..."
    docker exec "$edge_cid" sh -c "
        set -e
        wget -q -O- http://web-${slot}:80/up >/dev/null
        wget -q -O- http://web-${slot}:80/health | grep -q '\"status\":\"ok\"'
        wget -q -O- http://web-${slot}:80/health | grep -q '\"database\":\"ok\"'
        wget -q -O- http://web-${slot}:80/health | grep -q '\"cache_queue\":\"ok\"'
        wget -q -O- http://web-${slot}:80/api/v1/health | grep -q '\"status\":\"ok\"'
        wget -q -O- http://web-${slot}:80/login | grep -qi '<html'
    " || fail "Slot '$slot' HTTP readiness / health verification failed."

    log "Verifying SSE gateway /healthz on slot '$slot'..."
    docker exec "$sse_cid" node -e "fetch('http://127.0.0.1:8080/healthz').then(async r=>{const j=await r.json(); if(!r.ok||!j.ok||!j.redis||j.draining){process.exit(1);}}).catch(()=>process.exit(1))" \
        || fail "Slot '$slot' SSE gateway /healthz verification failed."

    log "Verifying release SHA inside slot '$slot' app image..."
    if [ -n "$RELEASE_SHA" ]; then
        local img_rev
        img_rev="$(docker exec "$app_cid" cat /var/www/public-image-dist/build/.built_rev 2>/dev/null || echo "")"
        if [ -z "$img_rev" ] || { [ "$img_rev" != "$RELEASE_SHA" ] && [ "${img_rev:0:7}" != "${RELEASE_SHA:0:7}" ]; }; then
            fail "Image .built_rev='${img_rev:-missing}' does not match required --sha='$RELEASE_SHA'."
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

    log "Slot '$slot' passed all readiness & health verification gates."
}

switch_edge_upstream() {
    local target_slot="$1"
    local edge_cid
    edge_cid="$(edge_compose_cmd ps -q edge)"
    [ -n "$edge_cid" ] || fail "Edge proxy container is not running."

    log "Atomically switching edge traffic to slot '$target_slot'..."
    docker exec "$edge_cid" sh -c "
        set -eu
        cat > /etc/nginx/upstream-state/active-upstream.conf.tmp <<'EOF'
upstream dentra_active_slot {
    server web-${target_slot}:80 max_fails=0;
    keepalive 32;
}
EOF
        mv /etc/nginx/upstream-state/active-upstream.conf.tmp /etc/nginx/upstream-state/active-upstream.conf
        printf '%s\n' '${target_slot}' > /etc/nginx/upstream-state/active-slot
        nginx -t
        nginx -s reload
    " || fail "Edge reload failed; traffic switch aborted."

    # Verify live edge now returns X-Dentra-Slot: $target_slot
    local hdr
    hdr="$(docker exec "$edge_cid" sh -c "wget -S -O /dev/null http://127.0.0.1/health 2>&1" | grep -i 'X-Dentra-Slot:' || true)"
    printf '%s' "$hdr" | grep -qi "$target_slot" || fail "Edge health check did not report X-Dentra-Slot: $target_slot ($hdr)"
    log "Traffic promotion verified via edge ($hdr)."
}

with_deploy_lock() {
    exec 9>"$LOCK_FILE"
    flock -n 9 || fail "Another deployment/rollback holds lock $LOCK_FILE."
}

case "$ACTION" in
    guard-check)
        run_static_guards
        ACTIVE_SLOT="$(get_active_slot)"
        check_migrations_compatibility "$ACTIVE_SLOT"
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
        # Standby slots intentionally stop scheduler after cutover while keeping web/app/sse/workers warm
        verify_slot_readiness "$EXPLICIT_SLOT" 0
        ;;

    deploy)
        [ -n "$RELEASE_SHA" ] || fail "Missing required --sha <commit_sha>."
        [ -n "$APP_IMAGE" ] || fail "Missing required --image <image:tag>."
        run_static_guards

        if [ "$DRY_RUN" -eq 1 ]; then
            ACTIVE_SLOT="$(get_active_slot)"
            TARGET_SLOT="${EXPLICIT_SLOT:-$(opposite_slot "$ACTIVE_SLOT")}"
            log "[DRY-RUN] Active slot='$ACTIVE_SLOT' -> Target slot='$TARGET_SLOT', Image='$APP_IMAGE', SHA='$RELEASE_SHA'"
            check_migrations_compatibility "$ACTIVE_SLOT"
            log "[DRY-RUN] Guards verified. No containers modified."
            exit 0
        fi

        with_deploy_lock
        ACTIVE_SLOT="$(get_active_slot)"
        TARGET_SLOT="${EXPLICIT_SLOT:-$(opposite_slot "$ACTIVE_SLOT")}"
        [ "$TARGET_SLOT" != "$ACTIVE_SLOT" ] || fail "Target slot '$TARGET_SLOT' equals active slot '$ACTIVE_SLOT'."

        check_migrations_compatibility "$ACTIVE_SLOT"

        # Fast-fail SHA validation directly against immutable image metadata before starting target slot
        img_rev_pre="$(docker run --rm --entrypoint cat "$APP_IMAGE" /var/www/public-image-dist/build/.built_rev 2>/dev/null || echo "")"
        if [ -z "$img_rev_pre" ] || { [ "$img_rev_pre" != "$RELEASE_SHA" ] && [ "${img_rev_pre:0:7}" != "${RELEASE_SHA:0:7}" ]; }; then
            fail "Image '$APP_IMAGE' .built_rev='${img_rev_pre:-missing}' does not match required --sha='$RELEASE_SHA'."
        fi

        log "Starting inactive slot '$TARGET_SLOT' (keeping '$ACTIVE_SLOT' serving live traffic)..."
        slot_compose_cmd "$TARGET_SLOT" up -d --pull never

        verify_slot_readiness "$TARGET_SLOT"

        if [ -n "$SMOKE_CMD" ]; then
            log "Running pre-promotion smoke check against '$TARGET_SLOT'..."
            TARGET_SLOT="$TARGET_SLOT" sh -c "$SMOKE_CMD" || fail "Smoke test failed on '$TARGET_SLOT'; '$ACTIVE_SLOT' remains active."
        fi

        switch_edge_upstream "$TARGET_SLOT"

        # Gracefully instruct old queue workers to finish current job & restart, and pause standby scheduler cron ticks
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
        run_static_guards
        ACTIVE_SLOT="$(get_active_slot)"
        ROLLBACK_SLOT="${EXPLICIT_SLOT:-$(opposite_slot "$ACTIVE_SLOT")}"
        [ "$ROLLBACK_SLOT" != "$ACTIVE_SLOT" ] || fail "Rollback slot '$ROLLBACK_SLOT' is already active."

        if [ "$DRY_RUN" -eq 1 ]; then
            log "[DRY-RUN] Active='$ACTIVE_SLOT' -> Rollback='$ROLLBACK_SLOT'"
            exit 0
        fi

        with_deploy_lock
        log "Ensuring standby slot '$ROLLBACK_SLOT' scheduler is running and verifying full slot readiness before traffic reversal..."
        slot_compose_cmd "$ROLLBACK_SLOT" start scheduler >/dev/null 2>&1 || true
        verify_slot_readiness "$ROLLBACK_SLOT" 1
        switch_edge_upstream "$ROLLBACK_SLOT"
        slot_compose_cmd "$ACTIVE_SLOT" stop scheduler >/dev/null 2>&1 || true
        log "Rollback complete: traffic returned cleanly to '$ROLLBACK_SLOT' without touching database schema."
        ;;

    prune-assets)
        run_static_guards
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
