# ADR-001: Stack Decision

Status: **PROPOSED, awaiting human approval** (framework major upgrade is a stop condition).

## Context
Observed facts are in `STACK_AUDIT.md`. Key: Laravel 11.57.0 has unpatched advisories, there is no React/TS frontend, no Docker/Nginx files, tests are 145/152 passing, and the codebase is multi-tenant while DENTRA scope is single-clinic.

## Options
| | A. Keep + security updates | B. In-place upgrade | C. Major migration |
|---|---|---|---|
| Description | Stay on Laravel 11 | Laravel 11 to 12.61.1+ (then optionally 13), PHP 8.3, MySQL 8.4, add Vite/React/TS | New framework/architecture |
| Security | **Not possible**: advisories list no 11.x fix | Resolves audited advisories | Same, at far higher cost |
| Runtime support | PHP 8.2 nearing end of active support (inferred; verify) | PHP 8.3+; Laravel 13 needs 8.3+ | n/a |
| Effort | None | Low-medium: app is small (33 migrations, ~38 tests), committed `composer.json` already targeted ^12 | Very high |
| Data migration | none | none (no schema change required by framework bump; verify with test DB) | likely |
| Rollback | n/a | git tag `baseline/pre-sprint0`, revert `composer.json`/lock, restore from DB backup | complex |
| Capstone schedule | Blocks Gate 0 security | Fits Sprint 0/1 | Jeopardizes 12-month plan |

## Recommendation
**Option B, staged:**
1. Laravel 11 to **12.x (>= 12.61.1)** on PHP 8.2 first (smallest jump, fixes audited advisories, matches the committed `^12.0`). Gate: all baseline results no worse than today; `composer audit` clean.
2. PHP 8.2 to 8.3/8.4 in CI + Docker (independent step).
3. Laravel 13 only after step 1 is stable and after verifying 13.x release notes and package compatibility (Octane, Sanctum). Not required by the audit.
4. Frontend: **greenfield** React 19 + TypeScript + Vite + Tailwind 4 SPA/Inertia decision (see D-02); no migration risk because nothing exists.
5. Retain MySQL 8.4 (already used in CI/tests) and Redis; add Docker Compose + Nginx files (none exist today).
6. Keep a modular monolith. Do not adopt microservices.

## Not authorized yet
Laravel major upgrade, PHP runtime change in any real environment, schema changes, removal of multi-tenancy. Details and commands: `UPGRADE_PLAN.md`.

## Consequences / risks
Upgrade can expose hidden failures in the 7 already-failing tests; fix baseline defects first or record them as pre-existing. Octane worker-state leaks are a risk for tenant context (QueueWorkerTenantIsolation tests exist; keep them).
