# Baseline Test Results (pre-upgrade, as-is working tree)

Environment: container `dentra-s0-php82` (PHP 8.2.35, built from `docs/qa/harness/Dockerfile`) + throwaway `mysql:8.4` container on private Docker network `dentra-s0`. DB settings were injected via `-e DB_HOST/DB_USERNAME/DB_PASSWORD/DB_DATABASE`, so no existing database was touched.

Command prefix `D` = `docker run --rm --network dentra-s0 -v $PWD:/app -w /app -e DB_HOST=dentra-s0-mysql -e DB_USERNAME=root -e DB_PASSWORD=<throwaway> -e DB_DATABASE=clinic_v2_testing dentra-s0-php82`

| Check | Command | Result |
|---|---|---|
| composer validate | `D composer validate --no-check-publish` | PASS ("valid") |
| composer audit | `D composer audit` | **FAIL**: 5 advisories on laravel/framework 11.57.0 |
| Pint | `D php vendor/bin/pint --test` | **FAIL**: style issues incl. `class_attributes_separation` in 4 test files (QueueWorkerTenantIsolation, SecurityHeaders, SupportAccessBoundary, WebhookSecurity). Full count not captured. `./vendor/bin/pint` itself is not executable (permission denied); run via `php`. |
| PHPUnit | `D php artisan test` | **FAIL**: 7 failed, 145 passed (602 assertions), ~19.5 s, exit 2 |
| npm build / lint / type-check | | NOT RUN: no lockfile or node_modules; no lint/type-check scripts exist |
| Migrations on fresh DB | via test run (RefreshDatabase) | Ran (tests executed); not separately verified for `down()` reversibility |

## Failing tests (observed symptoms only; root causes NOT yet diagnosed)
1. `Gate5CommunicationAndIntegrationTest` g5 19 (server-side code exchange issues Sanctum token)
2. same file, g5 20 (first Xoftware login creates user + external identity): QueryException
3. same file, g5 21 (subsequent login maps to existing user): QueryException
4. `Patient\ChartNumberTest` 20 concurrent transactions generate unique numbers
5. `Security\MedicalDocumentSecurityTest` download URL prevents intra-tenant BOLA: `SQLSTATE 1364 Field 'joined_at' doesn't have a default value` on `tenant_memberships` insert (looks like a test-fixture/schema mismatch; unconfirmed)
6. `Security\WebhookSecurityTest` valid signed webhook: got HTTP 500, expected 200
7. `Security\WebhookSecurityTest` duplicate webhook idempotency: HTTP 500

Not fixed in Sprint 0 baseline step: the instructions require recording defects without hiding them. Triage is ticket S0-04.

## Recommended CI checks
`composer validate`, `composer audit`, `pint --test`, `artisan test` against a MySQL 8.4 service, `npm ci && npm run build` (once a lockfile exists), and later `npm audit`, ESLint, `tsc --noEmit`.
