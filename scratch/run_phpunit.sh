#!/bin/sh
# Runs PHPUnit inside dentra-web against the project's synthetic test DB (dentra_tester / clinic_v2_testing).
DBU=$(grep ^DB_USERNAME= /app/.env | cut -d= -f2)
DBP=$(grep ^DB_PASSWORD= /app/.env | cut -d= -f2)
APP_ENV=testing DB_HOST=dentra-s0-mysql DB_USERNAME=$DBU DB_PASSWORD=$DBP php vendor/bin/phpunit "$@"
