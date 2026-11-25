#!/bin/sh
set -e

# ==============================================================================
# DENTRA V2 — DOCKER CONTAINER ENTRYPOINT
# Safe initialization for App, Worker, and Scheduler in Staging & Production
# ==============================================================================

# Ensure storage directories exist (including private local disk root)
mkdir -p /var/www/html/storage/framework/cache/data \
         /var/www/html/storage/framework/sessions \
         /var/www/html/storage/framework/views \
         /var/www/html/storage/logs \
         /var/www/html/storage/app/public \
         /var/www/html/storage/app/private \
         /var/www/html/storage/app/clinical_attachments 2>/dev/null || true

mkdir -p /var/www/html/bootstrap/cache 2>/dev/null || true

# Sync image-built public directory (index.php, manifest.json, images, Vite build) into shared public volume
if [ "$1" = "php-fpm" ] && [ -d "/var/www/public-image-dist" ] && [ -w "/var/www/html/public" ]; then
    echo "==> [Init] Syncing public directory and Vite build assets into shared public volume..."
    cp -af /var/www/public-image-dist/. /var/www/html/public/ 2>/dev/null || true
fi

# If composer install is currently in progress in another container, wait for completion (with stale lock protection)
if [ -f "/var/www/html/storage/.composer_installing" ] && [ -f "/var/www/html/vendor/autoload.php" ]; then
    rm -f /var/www/html/storage/.composer_installing 2>/dev/null || true
fi

WAIT_COUNT=0
while [ -f "/var/www/html/storage/.composer_installing" ] && [ $WAIT_COUNT -lt 60 ]; do
    echo "==> [Init] Waiting for Composer installation to complete ($WAIT_COUNT/60)..."
    sleep 2
    WAIT_COUNT=$((WAIT_COUNT + 1))
done

if [ -f "/var/www/html/storage/.composer_installing" ]; then
    echo "==> [Init] Clearing stale .composer_installing lock file..."
    rm -f /var/www/html/storage/.composer_installing 2>/dev/null || true
fi

# Install Composer production dependencies if vendor is missing (only if writable)
if [ ! -f "/var/www/html/vendor/autoload.php" ] && [ -w "/var/www/html" ]; then
    touch /var/www/html/storage/.composer_installing 2>/dev/null || true
    echo "==> [Init] Vendor autoload missing. Installing Composer dependencies (no-dev)..."
    if ! composer install --no-dev --optimize-autoloader --no-interaction --prefer-dist; then
        rm -f /var/www/html/storage/.composer_installing 2>/dev/null || true
        exit 1
    fi
    rm -f /var/www/html/storage/.composer_installing 2>/dev/null || true
fi

# Prevent fatal boot failures if bootstrap/cache retains dev-only providers when running --no-dev
if [ -f "/var/www/html/vendor/autoload.php" ] && [ -w "/var/www/html/bootstrap/cache" ]; then
    if [ ! -d "/var/www/html/vendor/nunomaduro/collision" ] && grep -qE "PailServiceProvider|SailServiceProvider|CollisionServiceProvider" /var/www/html/bootstrap/cache/packages.php 2>/dev/null; then
        rm -f /var/www/html/bootstrap/cache/packages.php /var/www/html/bootstrap/cache/services.php 2>/dev/null || true
    fi
    if [ ! -f "/var/www/html/bootstrap/cache/packages.php" ]; then
        php artisan package:discover --ansi >/dev/null 2>&1 || true
    fi
fi

# Build frontend assets if missing or stale for the deployed revision (app container only)
if [ "$1" = "php-fpm" ] && [ -w "/var/www/html/public" ] && command -v npm >/dev/null 2>&1; then
    CURRENT_REV="$(git -c safe.directory=/var/www/html rev-parse --short HEAD 2>/dev/null || echo "")"
    BUILT_REV="$(cat /var/www/html/public/build/.built_rev 2>/dev/null || echo "")"
    if [ ! -f "/var/www/html/public/build/manifest.json" ] || { [ -n "$CURRENT_REV" ] && [ "$CURRENT_REV" != "$BUILT_REV" ]; }; then
        echo "==> [Init] Vite build missing or stale (built='${BUILT_REV:-none}', current='${CURRENT_REV:-unknown}'). Installing npm dependencies and building assets..."
        if [ -d "/var/www/html/node_modules/.pnpm" ]; then
            echo "==> [Init] Removing incompatible pnpm node_modules layout before npm ci..."
            rm -rf /var/www/html/node_modules 2>/dev/null || true
        fi
        if [ ! -d "/var/www/html/node_modules/@vite" ] && [ ! -d "/var/www/html/node_modules/vite" ]; then
            npm ci --prefer-offline || { rm -rf /var/www/html/node_modules 2>/dev/null || true; npm install; }
        fi
        NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1024}" npm run build
        if [ -n "$CURRENT_REV" ] && [ -d "/var/www/html/public/build" ]; then
            printf '%s\n' "$CURRENT_REV" > /var/www/html/public/build/.built_rev 2>/dev/null || true
        fi
        php artisan optimize:clear >/dev/null 2>&1 || true
    fi
fi

# Ensure storage symlink exists
if [ ! -L "/var/www/html/public/storage" ] && [ -w "/var/www/html/public" ]; then
    php artisan storage:link 2>/dev/null || true
fi

# Ensure proper permissions on writable paths if running as root
if [ "$(id -u)" = "0" ]; then
    chown -R www-data:www-data /var/www/html/storage 2>/dev/null || true
    chmod -R 775 /var/www/html/storage 2>/dev/null || true
    chown -R www-data:www-data /var/www/html/bootstrap/cache 2>/dev/null || true
    chmod -R 775 /var/www/html/bootstrap/cache 2>/dev/null || true
fi

# Database migration execution (App container only, when RUN_MIGRATIONS is true or default)
if [ "$1" = "php-fpm" ] && [ "${RUN_MIGRATIONS:-true}" = "true" ] && [ -n "${DB_HOST}" ]; then
    echo "==> [Init] Verifying database connectivity before running additive migrations..."
    MAX_TRIES="${DB_WAIT_MAX_TRIES:-30}"
    COUNT=0
    until php artisan db:monitor --max=100 >/dev/null 2>&1 || [ "$COUNT" -ge "$MAX_TRIES" ]; do
        echo "==> [Init] Waiting for database at ${DB_HOST}:${DB_PORT:-3306} ($COUNT/$MAX_TRIES)..."
        sleep 2
        COUNT=$((COUNT + 1))
    done

    if ! php artisan db:monitor --max=100 >/dev/null 2>&1; then
        echo "==> [Init] ERROR: Database unreachable after ${MAX_TRIES} attempts. Aborting container startup before migrations." >&2
        exit 1
    fi

    echo "==> [Init] Running non-destructive database migrations (force)..."
    php artisan migrate --force --no-interaction
fi

# Execute the container command
exec "$@"
