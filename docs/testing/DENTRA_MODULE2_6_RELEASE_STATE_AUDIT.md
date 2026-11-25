# DENTRA V2 — Module 2.6 Release State Audit (Phase 0 Reconstruction)

**Document ID:** `docs/testing/DENTRA_MODULE2_6_RELEASE_STATE_AUDIT.md`
**Phase:** Module 2.6 — Phase 0 (Independent Repository, Commit, Evidence & Blocker Reconstruction)
**Date:** `2026-11-25`
**Git Staging / Commit State:** **`0` Staged Files | `0` Commits Created in Module 2.6 | `0` Pushes**

---

## 1. Independently Verified Repository Facts

- **Active Branch & Ancestry:** Branch `staging` at local commit `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`, **`3` local commits ahead (`0` behind)** `origin/staging` (`91cca38a025393e5dc344a17e1f22a11aa0b969c`):
  1. `ea78045` — `fix(auth): enforce unpaired OIDC trial cap and preserve commercial denial codes`
  2. `88cc623` — `feat(workforce): harden dentist verification UI, permission gating, and dev fixture isolation`
  3. `65bea93` — `docs(testing): record Module 1-2 acceptance, Module 2.1-2.3 readiness and UAT runbooks`
- **Git Index & Diff State:** `git diff --cached --stat` is empty (`0` staged files). Unstaged working tree contains `19` tracked modifications (`459` insertions, `115` deletions prior to Module 2.6 report generation), `2` untracked app/test files (`config/cors.php`, `tests/Feature/Runtime/RedisStreamFallbackLoggingTest.php`), `36` pre-2.6 untracked Markdown docs (`+ 11` Module 2.6 Markdown reports), and `82` untracked PNG screenshots under `docs/testing/evidence/`.
- **Binary Screenshot Inventory:** Total `find docs/testing/evidence -name '*.png'` = **`98`** (`15` tracked unchanged, `1` modified `04-account-menu-1440x900-desktop.png`, `82` untracked). Excluded from code/doc commits under Option B.
- **Packaging Groups Verified:**
  - Group 4a (`6` files): `InvoiceShow.tsx`, `FollowUp/Index.tsx`, `RedisStreamService.php`, `docker/nginx/default.conf`, `docker/php/entrypoint.sh`, `config/cors.php`.
  - Group 4b (`13` files): `InvoiceShow.test.tsx`, `Stage6HardeningRegression.test.tsx`, `FlexibleOperationsModeAndAllInOneDoctorTest.php`, `SecurityHeadersTest.php`, `RedisStreamFallbackLoggingTest.php`, plus `8` reconciled PHPUnit feature suites (`AppointmentLifecycleTest`, `AppointmentSchedulingTest`, `RealtimeCalendarTest`, `CapabilityResolverTest`, `VisitCompletionTest`, `Stage9NotificationsAndSubscriptionTest`, `ClinicRoleAndCapabilityTest`, `P0ExpiredReadOnlyAndNavigationStabilityTest`).
  - Group 4c (`47` untracked `.md` + `1` modified `DENTRA_MODULE_EXECUTION_REPORT.md`): Module 2.3.2–2.6 Markdown reports & execution tracker.
- **Static Deployment Artifacts Verified Present:** [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml), [`docker/php/Dockerfile`](file:///home/zendrick/projects/Clinic/docker/php/Dockerfile), [`docker/php/entrypoint.sh`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh), [`docker/nginx/default.conf`](file:///home/zendrick/projects/Clinic/docker/nginx/default.conf) (`nginx -t` passing exit `0`), and [`.env.staging.example`](file:///home/zendrick/projects/Clinic/.env.staging.example).

---

## 2. Previously Reported Facts NOT Independently Verified Live on Staging

The following items are recorded from earlier local reports or static files and remain **unverified on live staging (`clinicstaging.xoftwarex.com` / VPS `187.124.139.188`)** because staging access is unauthorized in Module 2.6:
1. Live Dokploy runtime env vars, secrets (`APP_KEY`, crypto keys, `XOFTWARE_CLIENT_SECRET`, `XOFTWARE_WEBHOOK_SECRET`), and Traefik TLS/HSTS headers.
2. Live staging MySQL `dentra_staging` backup + `app_storage` archive + isolated scratch restore *(note: earlier `1.2M` / `80`-table scratch restore only tested local `clinic_v2_testing`)*.
3. Live `staging.xoftwarex.com` OIDC PKCE roundtrip, JWKS fetch, M2M challenge, signed inbound webhook delivery, and `QA-CLINIC-A/B/C` + `Enterprise`/`Cancelled` subscription states.
4. Live staging `dentra_staging_app`/`worker`/`scheduler` `php -m | grep redis`, queue worker processing, scheduler cron ticks, and `LOG_STACK=daily` disk rotation (`note: local dentra-web runs PHP 8.2.35 without phpredis, whereas staging Dockerfile builds php:8.3-fpm with redis`).

---

## 3. Outstanding Decisions, Technical Blockers & Owner Authorizations

| Category | ID | Summary & Requirement |
|---|---|---|
| **Outstanding Policy Decision** | **`DEC-AUTH-01`** | Choose **Option A** (Hybrid OIDC + invited workforce local password) vs **Option B** (Strict SSO-only) for `DirectLoginAndLogoutTest.php` (`lines 73 & 82`). *(No auth code/test edits performed pending Owner decision.)* |
| **Owner Packaging & Push Auth** | **`BLK-STG-01`** | Authorize Commit `4a` (`6` app/infra), Commit `4b` (`13` or `14` test files depending on `DEC-AUTH-01`), Commit `4c` (`47` untracked `.md` + `DENTRA_MODULE_EXECUTION_REPORT.md`), Option B PNG archive, and `git push origin staging`. |
| **External Staging Infra Blockers** | **`BLK-STG-02..05`** | Staging DB + `app_storage` pre-deploy backup/restore (`BLK-STG-02`); `QA-CLINIC-A/B/C` & Central entitlement state check (`BLK-STG-03`); live Dokploy env/Traefik HTTPS/`/dev/session-login -> 404` & `phpredis` verification (`BLK-STG-04`); setting `LOG_STACK=daily` (`BLK-STG-05`, currently `LOG_STACK=single` in `.env.staging.example:37`) and verifying worker/scheduler health. |
| **Resolved Locally** | **`BLK-STG-06`** | `InvoiceShow.tsx` TypeScript contract resolved (`npx tsc --noEmit` exit `0`, `InvoiceShow.test.tsx` `7/7`). |
