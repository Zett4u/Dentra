#!/bin/sh
set -eu

STATE_DIR="/etc/nginx/upstream-state"
CONF_FILE="${STATE_DIR}/active-upstream.conf"
SLOT_FILE="${STATE_DIR}/active-slot"
INITIAL_SLOT="${DENTRA_INITIAL_SLOT:-blue}"

mkdir -p "$STATE_DIR"

if [ ! -f "$CONF_FILE" ]; then
    cat > "${CONF_FILE}.tmp" <<EOF
upstream dentra_active_slot {
    server web-${INITIAL_SLOT}:80 max_fails=0;
    keepalive 32;
}
EOF
    mv "${CONF_FILE}.tmp" "$CONF_FILE"
    printf '%s\n' "$INITIAL_SLOT" > "$SLOT_FILE"
fi

# Configure Nginx graceful reload worker shutdown timeout cleanly in main context
if ! grep -q '^worker_shutdown_timeout' /etc/nginx/nginx.conf 2>/dev/null; then
    sed -i 's/^worker_processes.*/&\nworker_shutdown_timeout 30s;/' /etc/nginx/nginx.conf
fi

exec "$@"
