# Staging Deployment Verification (`clinicstaging.xoftwarex.com`)

**Date:** 2026-12-02 UTC / 2026-12-03 PHT (`Asia/Manila`)  
**Target Environment:** Staging ONLY (`dentra-staging-cr3whh` on `hostinger-dokploy`)  
**Deployed Commit:** `943d97f89e164cf3cd345b393374ef7be381a4f0` (`origin/staging`)  
**Production Deployment:** None (prohibited in Phase 8)

## 1. Deployed Scope (Verified Phase 7 Fixes + Staging Safeguard)
Committed and pushed cleanly on branch `staging` (excluding unrelated working-tree files and test screenshots):
- `app/Domains/Migration/Services/LegacyMigrationService.php`
- `app/Domains/Migration/Services/LegacySqlDumpParser.php`
- `app/Http/Controllers/Auth/XoftwareOAuthController.php`
- `app/Http/Controllers/Web/ClinicalAttachmentController.php`
- `docker-compose.dokploy.yml` (`MAIL_MAILER: log` lock across `app`, `worker`, `scheduler`)
- `tests/Feature/Migration/Phase7DominguezMigrationRemediationTest.php`
- `tests/Feature/Auth/DirectLoginAndLogoutTest.php`
- `tests/Feature/Workforce/ClinicWorkforceManagementTest.php`

## 2. Deployment & Container Verification
Dokploy automated GitHub webhook build log: `/etc/dokploy/logs/dentra-staging-cr3whh/dentra-staging-cr3whh-2026-12-02:21:44:36.log` → `Docker Compose Deployed: ✅`.

Running containers verified on commit `943d97f89e164cf3cd345b393374ef7be381a4f0`:
- `dentra_staging_app`: `APP_ENV=staging`, `HAS_RESOLVE_TOOTH=YES`, `HAS_REDIRECT_WORKSPACE=YES`
- `dentra_staging_worker`: `APP_ENV=staging`, `HAS_RESOLVE_TOOTH=YES`, `HAS_REDIRECT_WORKSPACE=YES`
- `dentra_staging_scheduler`: `APP_ENV=staging`, `HAS_RESOLVE_TOOTH=YES`, `HAS_REDIRECT_WORKSPACE=YES`

## 3. Health Check & Log Review
```http
GET https://clinicstaging.xoftwarex.com/api/v1/health HTTP/2 200
{"status":"ok","service":"dentra-clinic-v2","timestamp":"2026-12-02T21:50:17+00:00","checks":{"database":"ok","migrations":"ok","cache_queue":"ok"},"central_integration":{"webhook_verification_configured":true}}
```
- Container logs (`dentra_staging_app`, `dentra_staging_worker`, `dentra_staging_scheduler`): healthy boot, `[public/storage]` linked cleanly, zero unhandled boot exceptions.

**Result:** **PASS**
