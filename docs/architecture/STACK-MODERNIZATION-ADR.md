# ADR: Stack Modernization

Status: **PROPOSED, requires explicit owner approval per step** (major upgrades are stop conditions). Date 2026-10-28. Supersedes nothing; refines `ADR-001-STACK-DECISION.md`, `STACK_AUDIT.md`, `UPGRADE_PLAN.md`.
Versions below are OBSERVED in lockfiles/manifests unless marked. Candidate versions are **not verified** as installable: check each at migration time (Packagist/npm), do not trust this table for numbers.

## 1. Current vs candidate
| Layer | Observed | Candidate | Recommendation |
|---|---|---|---|
| Laravel | 11.57.0 (`composer.lock`). Prior `composer audit`: 5 advisories, no 11.x fix | patched 12.x, then 13 | **IN-PLACE UPGRADE**, 11→12 first, isolated branch |
| PHP | 8.2.35 (test container); host has none | 8.3/8.4 | Upgrade only after Laravel 12 passes; Laravel 12 supports 8.2+ (verify at time); 8.4 later |
| Test runner | PHPUnit 11.5.56, Pint | keep | KEEP; add Pest only if team wants (no value now) |
| Frontend | Vite ^7, Tailwind ^4, axios; no React/TS, no lockfile, no node_modules | React 19 + TS + Vite + Tailwind 4, Playwright, Vitest | Greenfield adoption, incremental, per ADR below |
| Integration style | Sanctum API + Blade welcome | Inertia (React) vs React SPA | **Recommend Inertia v2 + React/TS** (PROPOSED): session auth fits future OIDC and local patient sessions, no token storage in browser, SSR not required, reuses Laravel policies. Alternative: SPA with Sanctum cookie mode. Decide in ADR-002 before first UI slice |
| Database | MySQL 8.4 (tests) | MySQL 8.4 LTS | KEEP |
| Redis | referenced, not exercised | Redis | KEEP, activate with queue slice; verify tenant-key prefixing |
| Octane | in composer.json, unused | drop or keep | **EVALUATE: recommend remove** (adds state-leak risk across tenants; no need) |
| Docker/Nginx | no compose/Dockerfile in V2 repo (only `docs/qa/harness/Dockerfile`) | Compose + Nginx | ADD (dev/test) in Sprint 1, no prod change |
| CI | `.github/workflows/ci.yml`, inconsistent (STACK_AUDIT §5.3) | MySQL service, Pint, tests, audit | FIX |
| PWA | absent | installable PWA | Stage 3 |

## 2. Sequence (each its own branch, gate, rollback)
1. CI + test-DB guard hardening (no runtime change).
2. Laravel 11→12.x latest patch; `composer audit` clean target; run full suite on MySQL 8.4.
3. Frontend foundation: lockfile, `npm ci`, ESLint, `tsc`, Vitest, Playwright; React 19 + Inertia on one non-clinical page.
4. PHP 8.3/8.4 (separately).
5. Laravel 13 when dependency compatibility and tests permit.
Never combine upgrade + React + tenancy/OIDC change in one PR (v4 §0).

## 3. Risks
Laravel 12 breaking changes (verify upgrade guide at time); lack of down() reversibility in the 33 migrations (not verified; assume none); Octane removal touches `composer.lock`; lockfile creation changes transitive JS versions.

## 4. Rollback
Branch-per-step, `git revert`, restore `composer.lock`/`package-lock.json` from tag; DB: upgrades make no schema change, so rollback = code only. Tag `baseline/pre-sprint0` exists; add `baseline/pre-stage1` after approval.

## 5. Test strategy
Before each step: capture baseline (PHPUnit counts/assertions, `composer audit`, Pint). After: same + tenant suite (22) + route list diff. A step passes only with equal-or-better counts and zero new failures.

## 6. Hard stops
Do not upgrade now. Do not claim React/PHP 8.4 present. Do not deploy a Laravel 11 build to any shared environment (known advisories).
