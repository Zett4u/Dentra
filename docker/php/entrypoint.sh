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

# Sync image-built public directory (index.php, manifest.json, images, Vite build) into slot public volume
if [ "$1" = "php-fpm" ] && [ -d "/var/www/public-image-dist" ] && [ -w "/var/www/html/public" ]; then
    echo "==> [Init] Syncing public directory and Vite build assets into slot public volume..."
    cp -af /var/www/public-image-dist/. /var/www/html/public/
    if [ -d "/var/www/public-image-dist/build" ]; then
        mkdir -p /var/www/html/public/build
        cp -af /var/www/public-image-dist/build/. /var/www/html/public/build/
        # Clean slot-private old hashed assets while never touching shared retained assets
        if [ -d "/var/www/html/public/build/assets" ] && [ -d "/var/www/public-image-dist/build/assets" ]; then
            for f in /var/www/html/public/build/assets/*; do
                [ -e "$f" ] || continue
                base="$(basename "$f")"
                if [ ! -e "/var/www/public-image-dist/build/assets/$base" ]; then
                    rm -f "$f"
                fi
            done
        fi
        # Additively retain hashed Vite assets across overlapping Blue/Green browser tabs
        if [ "${RUN_ASSET_RETENTION_SYNC:-false}" = "true" ] && [ -d "/var/www/shared-assets" ] && [ -w "/var/www/shared-assets" ] && [ -d "/var/www/public-image-dist/build/assets" ]; then
            NOW_TS="$(date +%s)"
            RET_FILE="/var/www/shared-assets/.retention.tsv"
            touch "$RET_FILE"
            for f in /var/www/public-image-dist/build/assets/*; do
                [ -f "$f" ] || continue
                base="$(basename "$f")"
                cp -n "$f" "/var/www/shared-assets/$base" 2>/dev/null || cp -af "$f" "/var/www/shared-assets/$base"
                grep -v "^${base}	" "$RET_FILE" > "${RET_FILE}.tmp" 2>/dev/null || true
                printf '%s\t%s\n' "$base" "$NOW_TS" >> "${RET_FILE}.tmp"
                mv "${RET_FILE}.tmp" "$RET_FILE"
            done
        fi
    fi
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

# Fail closed if Vite build assets or revision marker are missing/mismatched (never fall back to stale assets)
if [ "$1" = "php-fpm" ]; then
    if [ ! -f "/var/www/html/public/build/manifest.json" ]; then
        echo "==> [Init] ERROR: /var/www/html/public/build/manifest.json is missing. Rebuild the Docker image to bundle Vite assets." >&2
        exit 1
    fi
    if [ -f "/var/www/public-image-dist/build/.built_rev" ]; then
        DIST_REV="$(cat /var/www/public-image-dist/build/.built_rev 2>/dev/null || echo '')"
        LIVE_REV="$(cat /var/www/html/public/build/.built_rev 2>/dev/null || echo '')"
        if [ -z "$DIST_REV" ] || [ "$DIST_REV" != "$LIVE_REV" ]; then
            echo "==> [Init] ERROR: Vite asset revision mismatch (dist='$DIST_REV', live='$LIVE_REV')." >&2
            exit 1
        fi
    fi
fi

# Ensure storage symlink exists
if [ ! -L "/var/www/html/public/storage" ] && [ -w "/var/www/html/public" ]; then
    php artisan storage:link 2>/dev/null || true
fi

# Cache compiled config and event maps on runtime containers in staging/production for sub-20ms boot
if [ "$1" = "php-fpm" ] && { [ "${APP_ENV:-}" = "staging" ] || [ "${APP_ENV:-}" = "production" ]; } && [ "${RUN_CONFIG_CACHE:-true}" = "true" ]; then
    echo "==> [Init] Caching Laravel configuration and event discovery maps..."
    php artisan config:cache --no-interaction >/dev/null 2>&1 || true
    php artisan event:cache --no-interaction >/dev/null 2>&1 || true
fi

# Ensure proper permissions on writable paths if running as root
if [ "$(id -u)" = "0" ]; then
    touch /var/www/html/storage/logs/laravel.log 2>/dev/null || true
    chown -R www-data:www-data /var/www/html/storage 2>/dev/null || true
    chmod -R 775 /var/www/html/storage 2>/dev/null || true
    chmod 664 /var/www/html/storage/logs/laravel.log 2>/dev/null || true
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
