FROM php:8.3-fpm

# Install system dependencies
RUN apt-get update && apt-get install -y \
    git \
    curl \
    libpng-dev \
    libonig-dev \
    libxml2-dev \
    zip \
    unzip \
    libzip-dev \
    libicu-dev \
    default-mysql-client \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Install docker php extension installer
COPY --from=mlocati/php-extension-installer /usr/bin/install-php-extensions /usr/local/bin/

# Install required PHP extensions for Laravel 12 + Octane/Inertia + MySQL 8.4 + Redis 7
RUN install-php-extensions pdo_mysql redis bcmath zip intl pcntl opcache gd

# Install Composer 2.x
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer

# Install Node.js 22+ & npm
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y nodejs \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /var/www/html

# Copy application source into the image and pre-build Composer & Vite production assets
# so containers remain fully functional even if host bind mounts are stale or omitted.
COPY . /var/www/html
COPY docker/php/zz-fpm.conf /usr/local/etc/php-fpm.d/zz-fpm.conf
ARG BUILD_REV=
RUN rm -f /var/www/html/bootstrap/cache/*.php \
    && mkdir -p /var/www/html/storage/framework/cache/data \
                /var/www/html/storage/framework/sessions \
                /var/www/html/storage/framework/views \
                /var/www/html/storage/logs \
                /var/www/html/storage/app/public \
                /var/www/html/storage/app/private \
                /var/www/html/storage/app/clinical_attachments \
                /var/www/html/bootstrap/cache \
    && composer install --no-dev --optimize-autoloader --no-interaction --prefer-dist \
    && npm ci --prefer-offline \
    && NODE_OPTIONS="--max-old-space-size=1024" npm run build \
    && MANIFEST_SHA="$(sha256sum /var/www/html/public/build/manifest.json | cut -c1-12)" \
    && printf '%s\n' "${BUILD_REV:-$MANIFEST_SHA}" > /var/www/html/public/build/.built_rev \
    && cp -a /var/www/html/public /var/www/public-image-dist \
    && chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache /var/www/html/public/build /var/www/public-image-dist

EXPOSE 9000

CMD ["php-fpm"]
