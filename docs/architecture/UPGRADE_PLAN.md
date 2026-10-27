# Upgrade Plan (PROPOSED, NOT EXECUTED)

Prereqs: ADR-001 approved; a decision on the uncommitted working tree (commit it on a branch first, see D-03); fresh DB backup if any real data exists.

All commands run in the harness container (`docs/qa/harness/Dockerfile`), never against `.env`'s DB.

## Stage 0: preserve
```
git tag baseline/pre-upgrade && git switch -c upgrade/laravel-12
```
## Stage 1: Laravel 12
```
composer require laravel/framework:^12.61.1 --with-all-dependencies   # edit composer.json from ^11.0
composer update laravel/octane laravel/sanctum laravel/tinker laravel/pail laravel/pint nunomaduro/collision phpunit/phpunit --with-all-dependencies
```
Then follow the official Laravel 12 upgrade guide (verify; do not trust this plan blindly). Gates:
- `composer audit` shows no laravel/framework advisories
- `php artisan test`: failures no more than the baseline 7 (same names)
- `pint --test`, `php artisan route:list`, `php artisan migrate:fresh --env=testing` OK
## Stage 2: PHP 8.3/8.4
Change Dockerfile base image and CI `php-version`; rerun gates.
## Stage 3 (optional): Laravel 13, Node lockfile, React/TS scaffold. Separate ADR.

## Rollback
`git switch` back to `baseline/pre-upgrade`; `composer install` from the old lock; no schema changes occur in stages 1-2 (verify with `migrate:status` diff). Containers: `docker rm -f dentra-s0-mysql; docker network rm dentra-s0`.
