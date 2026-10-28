# ADR: Stack Modernization

Status: **STEP 1 & STEP 2 IMPLEMENTED ON BRANCH `modernization/laravel-12`** (Requires owner merge approval). Date: 2026-10-28. Refines `ADR-001-STACK-DECISION.md`, `STACK_AUDIT.md`, `UPGRADE_PLAN.md`.

## 1. Current vs candidate
| Layer | Observed | Candidate | Recommendation / Status |
|---|---|---|---|
| Laravel | **12.70.2** (`composer.lock`). `composer audit`: 0 advisories (was 5). 176 tests pass (731 assertions). | Laravel 13 (deferred to later milestone) | **IMPLEMENTED & VERIFIED** on `modernization/laravel-12` |
| PHP | 8.2.35 (test container `dentra-s0-php82`); host has none | 8.3/8.4 | Keep 8.2 baseline; evaluate 8.3/8.4 in separate dedicated ticket |
| Test runner | PHPUnit 11.5.56, Pint | keep | KEEP (176 tests, 731 assertions green) |
| Frontend | Vite ^7, Tailwind ^4, axios; no React/TS, no lockfile, no node_modules | React 19 + TS + Vite + Tailwind 4, Playwright, Vitest | Greenfield adoption, incremental, per ADR below |
| Integration style | Sanctum API + Blade welcome | Inertia (React) vs React SPA | **Recommend Inertia v2 + React/TS** (PROPOSED): session auth fits future OIDC and local patient sessions, no token storage in browser, SSR not required, reuses Laravel policies. Alternative: SPA with Sanctum cookie mode. Decide in ADR-002 before first UI slice |
| Database | MySQL 8.4 (disposable container tests) | MySQL 8.4 LTS | KEEP; tested under dedicated non-root user `dentra_tester` |
| Redis | referenced, not exercised | Redis | KEEP, activate with queue slice; verify tenant-key prefixing |
| Octane | in composer.json, unused | drop or keep | **EVALUATE: recommend remove** (adds state-leak risk across tenants; no need) |
| Docker/Nginx | no compose/Dockerfile in V2 repo (only `docs/qa/harness/Dockerfile`) | Compose + Nginx | ADD (dev/test) in Sprint 1, no prod change |
| CI | `.github/workflows/ci.yml` aligned to MySQL 8.4 service | MySQL service, Pint, tests, audit | S1-01.1 hardened; GitHub Actions remote runner NOT VERIFIED |
| PWA | absent | installable PWA | Stage 3 |

## 2. Sequence (each its own branch, gate, rollback)
1. CI + test-DB guard hardening (S1-01.1: **COMPLETE**).
2. Laravel 11→12.x latest patch (`v12.70.2`); `composer audit` 0 advisories; full suite on MySQL 8.4 (S1-02: **COMPLETE**).
3. Frontend foundation: lockfile, `npm ci`, ESLint, `tsc`, Vitest, Playwright; React 19 + Inertia on one non-clinical page.
4. PHP 8.3/8.4 (separately).
5. Laravel 13 when dependency compatibility and tests permit (deferred).
Never combine upgrade + React + tenancy/OIDC change in one PR (v4 §0).

## 3. Risks
Laravel 12 breaking changes (verify upgrade guide at time); lack of down() reversibility in the 33 migrations (not verified; assume none); Octane removal touches `composer.lock`; lockfile creation changes transitive JS versions.

## 4. Rollback
Branch-per-step, `git revert`, restore `composer.lock`/`package-lock.json` from tag; DB: upgrades make no schema change, so rollback = code only. Tag `baseline/pre-sprint0` exists; add `baseline/pre-stage1` after approval.

## 5. Test strategy
Before each step: capture baseline (PHPUnit counts/assertions, `composer audit`, Pint). After: same + tenant suite (22) + route list diff. A step passes only with equal-or-better counts and zero new failures.

## 6. Hard stops
Do not upgrade now. Do not claim React/PHP 8.4 present. Do not deploy a Laravel 11 build to any shared environment (known advisories).
