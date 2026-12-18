# ==============================================================================
# DENTRA V2 — HARDENED MULTI-STAGE PRODUCTION DOCKERFILE
# Targets:
#   - app: PHP 8.3-FPM + baked vendor + baked Vite build (no Node/npm/git/zip)
#   - sse: Distroless/Alpine Node 22 runtime running as unprivileged `node` user
# ==============================================================================

FROM node:22-alpine AS frontend_builder
WORKDIR /build
COPY package.json package-lock.json vite.config.ts tsconfig.json ./
RUN npm ci --no-audit --no-fund
COPY resources/ ./resources/
COPY public/ ./public/
RUN NODE_OPTIONS="--max-old-space-size=1024" npm run build

FROM composer:2 AS composer_builder
WORKDIR /build
COPY composer.json composer.lock ./
RUN composer install \
    --no-dev \
    --optimize-autoloader \
    --no-interaction \
    --no-scripts \
    --prefer-dist

FROM node:22-alpine AS sse
WORKDIR /var/www/html
RUN apk update && apk upgrade --no-cache && rm -rf /var/cache/apk/*
COPY --chown=node:node docker/sse/server.mjs ./docker/sse/server.mjs
RUN rm -rf /usr/local/lib/node_modules/npm /opt/yarn* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg
USER node
EXPOSE 8080
ENTRYPOINT ["node", "/var/www/html/docker/sse/server.mjs"]

FROM php:8.3-fpm-alpine AS app
# Alpine runtime eliminates Debian Trixie unfixed libxml2/linux-libc-dev CRITICAL CVEs; align www-data UID/GID 33 for Compose volumes
RUN apk update && apk upgrade --no-cache && apk add --no-cache \
    curl \
    icu-data-full \
    mariadb-client \
    shadow \
    && groupmod -g 33 www-data && usermod -u 33 -g 33 www-data \
    && apk del --no-cache shadow \
    && rm -rf /var/cache/apk/*

COPY --from=mlocati/php-extension-installer /usr/bin/install-php-extensions /usr/local/bin/
RUN install-php-extensions pdo_mysql redis bcmath zip intl pcntl opcache gd

WORKDIR /var/www/html

COPY . /var/www/html
COPY --from=composer_builder --chown=www-data:www-data /build/vendor ./vendor
COPY --from=frontend_builder --chown=www-data:www-data /build/public/build ./public/build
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
    && MANIFEST_SHA="$(sha256sum /var/www/html/public/build/manifest.json | cut -c1-12)" \
    && printf '%s\n' "${BUILD_REV:-$MANIFEST_SHA}" > /var/www/html/public/build/.built_rev \
    && cp -a /var/www/html/public /var/www/public-image-dist \
    && chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache /var/www/html/public/build /var/www/public-image-dist

EXPOSE 9000

CMD ["php-fpm"]
