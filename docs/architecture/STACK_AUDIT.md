# DENTRA Stack Audit (Sprint 0)

Date: 2026-10-28. Branch: `sprint0/audit-and-foundation`. Rollback tag: `baseline/pre-sprint0` (HEAD `03cc66b`).
All facts below were observed in the repo or in commands run this session. "Inferred" is marked.

## 1. Working tree state (observed)
- HEAD `03cc66b` "feat(gate-1)..." on `master`. **139 uncommitted entries** (26 modified, remainder untracked) at start. None discarded.
- Backup outside the repo: `<brain>/scratch/worktree-backup-pre-sprint0.tgz` (excludes `.env`, `vendor`, `composer.phar`) and `tracked-changes.patch`.
- **Drift:** committed `composer.json` requires `laravel/framework ^12.0`; the working tree changes it to `^11.0` and adds Octane and Sanctum. The lock resolves to 11.57.0. Someone downgraded 12 to 11 uncommitted. Reason unknown (see OPEN_DECISIONS D-03).

## 2. Inventory
| Layer | Observed | Evidence |
|---|---|---|
| PHP (host) | **not installed** | `php: command not found` |
| PHP (tested) | 8.2.35 in `php:8.2-cli` container (matches CI) | `docs/qa/harness/Dockerfile` |
| PHP constraint | `^8.2` | `composer.json`, lock platform |
| Laravel | 11.57.0 | `composer.lock` |
| Octane / Sanctum | 2.20.0 / 4.3.3 | `composer.lock` |
| PHPUnit / Pint | 11.5.56 / 1.30.4 | `composer.lock` |
| Frontend | **No React, no TypeScript.** Only Vite ^7, Tailwind ^4, axios, laravel-vite-plugin ^2; `resources/js/app.js` + `bootstrap.js`; one `welcome` Blade view | `package.json`, `resources/` |
| Node / npm (host) | 24.18.1 / 11.16.0; no `package-lock.json`, no `node_modules` | commands |
| Database | MySQL (phpunit.xml and `.env.example`); local image `mysql:8.4` used for tests | `phpunit.xml` |
| Redis | referenced in `.env.example`/config; no host binary; not exercised | |
| Docker / Nginx | **No Dockerfile, compose or Nginx config in repo.** Docker 29.6.2 on host | `ls`, `docker --version` |
| CI | `.github/workflows/ci.yml` (PHP 8.2, MySQL 8.4 service, Pint, `artisan test`) | file |
| PWA | not present (no manifest/service worker found in `public/`; inferred from file listing) | |
| Migrations | 33 files, `2026_01_01_0000NN_*` | `database/migrations/` |
| Tests | 38 test files (Feature + 1 Unit placeholder) | `tests/` |

## 3. Security / dependency audit (observed: `composer audit`)
- `laravel/framework`: **5 advisories** (severities reported: critical, high, medium, low, unspecified). Examples seen: CVE-2026-48019 (CRLF injection in default email rule) and GHSA-5vg9-5847-vvmq, GHSA-crmm-hgp2-wgrp. The affected ranges listed include all of `>=11.0.0,<12.0.0`, and `<12.61.1`. **No 11.x fix appears in the output, so Laravel 11 is not remediable in place.** The patched line is 12.61.1+ (or 13.12+ per the advisory ranges shown).
- No abandoned packages reported. `npm audit` NOT RUN (no lockfile).

## 4. Baseline results
See `docs/qa/BASELINE_TEST_RESULTS.md`. Summary: 145 passed, 7 failed; Pint style check fails.

## 5. Operational risks (observed unless marked)
1. Laravel 11 carries unpatched advisories (above).
2. `phpunit.xml` sets `DB_CONNECTION=mysql` and DB name `clinic_v2_testing` but **no `DB_HOST`/credentials**, so tests inherit `.env`. If `.env` points at a real database, `RefreshDatabase` tests could wipe it. I overrode with container env vars.
3. CI is inconsistent with the repo: step is labelled "In-Memory SQLite" but the tests need MySQL; CI DB is `xoftware_clinic_test`; CI runs Pint, which currently fails. CI has never been verified green by me.
4. `.env` contains crypto keys and is git-ignored (good). Key rotation/backup procedure is undocumented (inferred).
5. `composer.phar` (3.6 MB) sits in the repo root; confirm whether it is tracked.
6. Product mismatch (inferred): code is a multi-tenant, branch-scoped SaaS ("Xoftware", Xoftware OAuth, subscriptions). DENTRA scope is single-clinic with six modules. See OPEN_DECISIONS D-01.

## 6. Upgrade blockers
- Octane has no use yet and adds runtime-state risks (inferred); decide keep/remove (D-04).
- Frontend does not exist, so "React 19/TypeScript upgrade" is really a greenfield choice, not an upgrade.
- 7 failing tests and Pint failures must be triaged first so an upgrade can be compared against a known baseline.
