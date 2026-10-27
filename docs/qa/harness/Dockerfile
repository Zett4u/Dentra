FROM php:8.2-cli
RUN apt-get update -qq && apt-get install -y -qq git unzip libicu-dev libzip-dev >/dev/null && docker-php-ext-install -j2 pdo_mysql bcmath intl pcntl zip >/dev/null
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
