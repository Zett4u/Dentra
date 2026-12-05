# DENTRA — Security Remediation Promotion Report (`staging`)

**Date:** 2026-12-05 (`+08:00`)  
**Repository:** `Zett4u/Dentra`  
**Source Branch:** `fix/security-remediation-audit` (`d4caf6f` -> hardened at `f4200b1`)  
**Base Staging Commit:** `5670fb1b93ae63f9e777d2fbe630a03ffadd8cdb`  
**Promoted Merge Commit (`staging`):** `29b556169475c3f38ea6b8103177bfb4bcd47ea4`  
**Default Branch (`master` / `origin/master`):** `03cc66b181b1e845865eb53318e527b219b18290` (**Unchanged / Not Merged**)  
**Live Staging Target:** `https://clinicstaging.xoftwarex.com` (Dokploy compose `dentra-staging-cr3whh`)

---

## 1. Executive Summary

The DENTRA CodeQL and Laravel/Symfony Composer security remediation (`fix/security-remediation-audit`, `f4200b1`) was independently audited, test-strengthened, cleanly merged (`--no-ff`) into `staging` at commit `29b556169475c3f38ea6b8103177bfb4bcd47ea4`, pushed to `origin/staging`, and deployed to `https://clinicstaging.xoftwarex.com`.

- **PHP / Composer Advisories:** Reduced from **32** (`5670fb1`) to **0** (`29b5561`, verified locally and inside live `dentra_staging_app` container via `composer audit --no-interaction`).
- **21 Dependabot CVEs (`#1`–`#21`):** All 21 resolved cleanly on `staging` (`laravel/framework v12.75.0`, `symfony/http-kernel v7.4.25`, `symfony/http-foundation v7.4.25`, `symfony/mailer v7.4.24`, `symfony/routing v7.4.24`, `symfony/yaml v7.4.25`), plus 11 additional unrated Symfony advisories resolved.
- **4 CodeQL Findings (`CWE-287`, `CWE-354`, `CWE-770`, `CWE-863`):** All 4 verified remediated in code, test suite (`7/7` in `CodeQLAndDependencySecurityTest`), and live staging boundaries.
- **GitHub Live Alert Status (`Zett4u/Dentra`):** All 4 CodeQL alerts and 21 Dependabot alerts remain **`open`** on GitHub because both scanners monitor `master` (`03cc66b`), which was **not** merged per release policy. No alerts were manually dismissed.

---

## 2. Diff Scope & Database Migration Safety

`git diff 5670fb1..29b5561 --stat` touches **13 files (`+851 / -163` lines)** strictly scoped to security remediation, lockfile upgrades, security regression tests, and verification documentation:

- `app/Services/Auth/ExternalIdentityService.php` (`CWE-287`)
- `app/Domains/Identity/Services/ExternalIdentityService.php` (`CWE-287`)
- `app/Services/Crypto/CryptoService.php` (`CWE-354`)
- `app/Domains/Notification/Services/CredentialEncryptionService.php` (`CWE-354`)
- `app/Http/Middleware/ResolveTenantContext.php` (`CWE-863`)
- `routes/api.php`, `routes/web.php` (`CWE-770`)
- `composer.lock` (`laravel/framework v12.75.0`, `symfony/* 7.4.24–7.4.25`, `laravel/octane v2.20.0`, `laravel/sanctum v4.3.3`)
- `tests/Feature/Security/CodeQLAndDependencySecurityTest.php` (`7` test cases including HTTP OIDC & session boundary tests)
- `docs/security/SECURITY-REMEDIATION-MATRIX.md`, `SECURITY-REMEDIATION-REPORT.md`, `DEPENDENCY-VERIFICATION-MATRIX.md`, `CODEQL-VERIFICATION-MATRIX.md`
- **Migrations added:** `0` (`migrate:status` on `dentra_staging_app` remains clean at batch `[17]`, startup log confirms `Nothing to migrate.`).

Unrelated dirty/untracked files in the developer workspace were preserved untouched.

---

## 3. Pre-Promotion Verification Summary (Before `staging` Merge)

| Check | Outcome | Notes |
|---|---|---|
| `composer audit` & `composer audit --locked` | **PASS (0 advisories)** | Exit `0` |
| `composer validate --no-check-publish --strict` | **PASS** | `./composer.json is valid` |
| `./vendor/bin/pint --test` (4 touched PHP files) | **PASS** | `4 files` clean |
| Backend Security/Auth/Unit Batch (`dentra-web`, PHPUnit) | **286 passed, 0 failed** | `1853` assertions in `233.10s`; includes `CodeQLAndDependencySecurityTest` (`7/7`), `Auth`, `Security`, `PatientCryptoTest`, `ClinicalDataExportIntegrityTest`, `Webhook`, `TenantIsolationTest`, `BranchIsolationTest` |
| Backend Core Feature Batch (`dentra-web`, PHPUnit) | **247 passed, 2 failed** | `2163` assertions in `303.35s`; both failures are pre-existing baseline failures in `PatientWorkspaceAndDccIntegrationTest` already documented in `08-FINAL-RELEASE-SUMMARY.md:27` |
| Frontend `./node_modules/.bin/tsc --noEmit` | **PASS (0 errors)** | Clean compilation |
| Frontend `./node_modules/.bin/vite build` | **PASS** | `3611 modules` built in `55.39s`; zero frontend source changes in `5670fb1..29b5561` |
| Local Chromium + HTTP Check (`127.0.0.1:8000`) | **PASS** | `loginStatus: 200`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, CSP present, `localStorage/sessionStorage: 0`, `/app` -> `/login`, bad OIDC callback -> `/login`, `/api/tenant` `401`, `/api/exports` `401`, `/api/documents/download` `401` |

*Honest baseline note:* Known pre-existing `staging` failures outside the security remediation diff remain unchanged: `PatientWorkspaceAndDccIntegrationTest` (`2` cases observed failing in the Core Feature Batch), `Stage8MobileExperience.test.tsx:656` (`min-h-[40px]` vs `min-h-[44px]`), and `Phase96CalendarSmartPatientSearch.test.tsx:336` (`5000ms` Vitest timeout).

---

## 4. Live Staging Promotion & Deployment Evidence (`clinicstaging.xoftwarex.com`)

1. **Pre-Promotion MySQL Backup Verified on `hostinger-dokploy`:**
   - `/root/backups/dentra_staging_pre_security_20261204_234709Z.sql.gz` (`364K`, `gzip -t` exit `0` / `BACKUP_GZIP_OK`).
2. **Staging Merge & Remote Push:**
   - Merge commit `29b556169475c3f38ea6b8103177bfb4bcd47ea4` pushed to `origin/staging` (`5670fb1..29b5561`).
3. **Dokploy Rollout Verified (`hostinger-dokploy`):**
   - Deploy log: `/etc/dokploy/logs/dentra-staging-cr3whh/dentra-staging-cr3whh-2026-12-04:23:50:30.log` ended with `Docker Compose Deployed: ✅`.
   - `/etc/dokploy/compose/dentra-staging-cr3whh/code` `HEAD`: `29b556169475c3f38ea6b8103177bfb4bcd47ea4`.
   - Recreated containers at `2026-12-05 00:00:33–00:00:40 +0000 UTC`: `dentra_staging_app` (`healthy`), `dentra_staging_worker`, `dentra_staging_scheduler`.
   - Installed versions inside live `dentra_staging_app`: `laravel/framework v12.75.0`, `symfony/http-kernel v7.4.25`, `symfony/routing v7.4.24`.
   - Live `docker exec dentra_staging_app composer audit --no-interaction`: `No security vulnerability advisories found.`
   - Container init logs clean (`Nothing to migrate.`, `fpm is running`, `ready to handle connections`, worker storage link active, zero fatal errors).
4. **Live Staging Smoke & Security Boundary Tests (`https://clinicstaging.xoftwarex.com`):**
   - `GET /api/health`: `HTTP/2 200` with `{"status":"ok","service":"dentra-clinic-v2","checks":{"database":"ok","migrations":"ok","cache_queue":"ok"},"central_integration":{"webhook_verification_configured":true}}`.
   - Security headers verified on `/api/health`: `content-security-policy`, `strict-transport-security`, `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: strict-origin-when-cross-origin`, `permissions-policy`.
   - Unauthenticated boundary probes:
     - `GET /api/tenant` -> `401`
     - `POST /api/exports` -> `401`
     - `GET /api/documents/download?path=dGVzdA==&user_id=1&signature=tampered` -> `401`
     - `GET /auth/xoftware-callback?code=tampered&state=tampered` -> `302` to `/login`
     - `GET /app` -> `302` to `/login`
   - Live headless Chromium (`playwright`) on `https://clinicstaging.xoftwarex.com`: `loginStatus: 200`, `loginBodyLen: 705`, `localStorage: 0`, `sessionStorage: 0`, `appBlocked: true`, `badOidcBlocked: true`, `pageErrors: []`, `consoleErrors: []`.
   - Live read-only container crypto & route checks (`dentra_staging_app`):
     - `CryptoService::encryptEnvelope` + `decryptEnvelope` roundtrip `OK`, 4-byte truncated GCM tag rejected (`Invalid AES-256-GCM nonce or authentication tag length.`).
     - Live `route:list` throttles verified: `api.navigation` (`120,1`), `api.tenant` (`120,1`), `api.exports.create` (`10,1`), `api.exports.download` (`30,1`), `api.documents.download` (`30,1`), `app.foundation.exports.request` (`10,1`), `app.foundation.exports.download` (`30,1`).

---

## 5. Rollback Procedure (If Ever Needed)

1. Revert merge commit safely on `staging` (`git revert -m 1 29b556169475c3f38ea6b8103177bfb4bcd47ea4`) and push `origin/staging` so Dokploy redeploys `5670fb1` cleanly (`0` schema rollbacks needed because `0` migrations were added).
2. If database recovery is ever required for unrelated operational reasons: restore `/root/backups/dentra_staging_pre_security_20261204_234709Z.sql.gz` into `dentra_staging_mysql`.

---

## 6. Next Gate Before Production (`master`)

See [MASTER-PROMOTION-ASSESSMENT.md](./MASTER-PROMOTION-ASSESSMENT.md) — `master` (`03cc66b`) remains intentionally untouched pending explicit user/release authorization.
