# DENTRA Critical Reliability Remediation Report
## Navigation Latency (PHP-FPM Worker Starvation) + Transactional Email Delivery Restoration

- **Date:** 2026-12-06
- **Branch:** `staging`
- **Deployed Staging Baseline SHA (`origin/staging`):** `a8f65615298ae0db63ddb303460d6bc81016c151`
- **Remediation Commits (Local Only — Not Pushed / Not Deployed):**
  1. `5f7eafc27f0ca1555023e7a27472f5953b40072c` (`fix(performance): prevent php-fpm starvation from realtime streams`)
  2. `f65c7dffaf3864a7888a9b0b1b360b775e10a407` (`fix(mail): restore transactional email delivery workflows`)
  3. Phase 2 Hover Prefetch, Query/OPcache Tuning & Playwright E2E Suite (see Section 8 below)
- **Production Safety Status:** Live staging containers (`https://clinicstaging.xoftwarex.com`), live `dentra_staging` DB, live Redis, and live mail were NOT modified, restarted, flushed, or pushed to. All verification ran strictly inside isolated local Docker containers (`dentra-val-*`, torn down on exit), `clinic_v2_phpunit_test`, and an isolated TCP SMTP capture sink (`0.0.0.0:10250`).

---

## 1. Executive Summary

Two production-critical reliability defects were verified and resolved locally:

1. **20–40s Module Navigation Latency (PHP-FPM Worker Starvation + Non-Persistent Shell):**
   - **Root causes verified:**
     - Both `/api/v1/sse` (`SseStreamController`) and `/app/calendar/stream` (`CalendarStreamController`) held synchronous PHP-FPM workers (`pm.max_children = 5` stock default) in `25s` blocking `usleep()` loops per open tab, saturating all 5 PHP-FPM children during normal multi-tab clinic usage.
     - `docker/nginx/default.conf:53` matched `^/(calendar/stream|api/v1/sse)` and missed `/app/calendar/stream`.
     - `SseReconciliationService` / `RedisStreamService` issued `EXISTS` checks every `500ms` across idle SSE loops (`12,435,084` misses vs `157,846` hits on staging Redis).
     - `<AppShellLayout>` was rendered inside individual page components rather than a persistent Inertia layout, tearing down and reopening `/api/v1/sse` on every page transition.
   - **Fix implemented (`5f7eafc`):** Dedicated zero-dependency async Node.js 22 SSE gateway (`docker/sse/server.mjs`) backed by Redis `PSUBSCRIBE` push (`RedisPubSubPublisher`) and 15ms internal HMAC-authenticated authorization handshakes (`EnsureSseGatewaySecret`, internal Nginx server `:8081`), custom PHP-FPM pool (`docker/php/zz-fpm.conf`, `pm = dynamic`, `pm.max_children = 10`, `slowlog = 3s`, internal-only `/fpm-status`), unbuffered Nginx proxy routing for `/api/v1/sse`, `/calendar/stream`, and `/app/calendar/stream`, and persistent `<PersistentAppShell>` in `resources/js/app.tsx` + `AppShellLayout.tsx`.

2. **Transactional Email Delivery Regression Across All 4 Clinic Workflows:**
   - **Root causes verified:**
     - **Double `Reply-To` contamination:** `MAIL_REPLY_TO_ADDRESS=inquiry@xoftwarex.com` caused Laravel's `Mailer::alwaysReplyTo()` to inject `inquiry@xoftwarex.com` on `createMessage()`, and `Mailable::buildRecipients()` appended the branch/clinic `reply_to_email` (including clinic `@gmail.com` addresses on branches 16, 17, 18, 19, and 29), emitting two conflicting `Reply-To` recipients per outbound email.
     - **Password reset same-minute failure:** `TransactionalEmailService::dispatchPasswordResetEmail()` hashed `"pwd_reset|{$targetUser->id}|".now()->format('YmdHi')` with `NotificationDelivery::create(...)`, throwing `SQLSTATE[23000]` on repeat/double clicks within 1 minute; `FrontendFoundationController::resetMemberPassword()` and `PlatformAccountManagementService::sendPasswordResetEmail()` swallowed the exception after deleting the prior broker token and reported `email_sent` inaccurately.
     - **Follow-Up Center cross-section leakage & cooldown collisions:** `FollowUpCenterController::index()` leaked prior `appointment.confirmation_requested` (`Sent`) badges into the `Confirmed` tab without `event_type` scoping; `AppointmentLifecycleController::sendReminder()` blocked reminders on newly confirmed appointments for 60s if confirmation had been requested recently; `dispatchFollowUpReminderEmail()` used `updateOrCreate` and mutated existing delivery rows on retry; `FollowUp/Index.tsx` did not reset `pollTickRef` on resend; and `SendClinicTransactionalEmailJob` did not clear `TenantContext` when `$prevContext` was `null`.
   - **Fix implemented (`f65c7df`):** Shared `NormalizesClinicReplyTo` trait enforcing a single intentional `Reply-To` header at Symfony Email finalization across `ClinicTransactionalMail`, `AppointmentConfirmationMail`, and `ClinicalReceiptMail`; token-hashed non-colliding `dispatchPasswordResetEmail` keys with honest `failed_terminal` status surfacing; section-scoped `NotificationDelivery` queries (`pending_confirmation`, `confirmed`, `with_balance`, `inactive`, `ready_to_schedule`) + scoped reminder cooldown; fresh `create()` rows on follow-up reminder retry; `pollTickRef` reset on Follow-Up sends; and `TenantContext::clear()` cleanup in `SendClinicTransactionalEmailJob`.

---

## 2. SSE Gateway Architecture Evaluation

| Option | Summary | Pros | Cons / Risks | Decision |
|---|---|---|---|---|
| **Option A: Async Node.js 22 SSE Gateway + Redis Pub/Sub** | Dedicated `sse` container using existing `node` binary, 15ms internal Laravel auth (`web:8081` + HMAC), single Redis `PSUBSCRIBE` connection | **0 PHP-FPM workers pinned**; 0 Redis polling misses when idle; preserves 100% of Laravel session/Sanctum/tenant/branch/capability checks; zero npm dependencies | Requires `sse` container in Compose + Nginx proxy block | **Selected** |
| **Option B: Laravel Octane / FrankenPHP / Swoole** | Run entire app on coroutine/event-loop PHP runtime | Single language runtime | `TenantContext`, `BranchContext`, and service memoization rely on static/request state; any leak across coroutines creates severe multi-tenant PHI/auth bleed risk | **Rejected** |
| **Option C: Visibility-Gated Conditional Polling Only** | Replace all SSE with periodic REST polling | No persistent sockets | Degrades live Queue Display / Reception / Calendar responsiveness and increases periodic DB/PHP request churn under open tabs | **Used only as existing `/app/calendar/stream/status` fallback** |

---

## 3. Navigation Latency Before vs. After (Measured in Isolated Stack)

| Condition / Metric | Staging Baseline (Pre-Fix, `a8f6561`) | Local Validation After Fix (`5f7eafc`) |
|---|---|---|
| **PHP-FPM Pool Config** | Stock default `pm.max_children = 5` | Custom `zz-fpm.conf`: `pm = dynamic`, `max_children = 10`, `start_servers = 4`, `min_spare = 3`, `max_spare = 6`, `max_requests = 500`, `slowlog = 3s` |
| **FPM Workers Under Idle Multi-Tab SSE** | Saturated (`5/5` pinned on `/api/v1/sse` + `/app/calendar/stream`) | `active = 1`, `idle = 3..4`, `listenQueue = 0` across **9 concurrent open browser contexts** (18 streams across `/api/v1/sse` + `/app/calendar/stream`) |
| **Condition A Navigation** | `440 ms – 21,261 ms` | SPA clicks: **258 ms – 438 ms** (`/app/calendar` 438ms, `/app/admin/workforce` 370ms, `/app/admin` 286ms); hard reloads: **854 ms – 1,298 ms** |
| **Condition B Concurrent SSE Load Navigation** | `7,490 ms – 24,837 ms` | **747 ms – 916 ms** even on full hard reloads under 8 active background SSE browser contexts (`0` timeouts, `0` 5xx) |
| **Persistent Shell `/api/v1/sse` Reconnects on SPA Switch** | Reconnected on every page transition | **0 new connections** on SPA route changes (`EventSource` opens once in `<PersistentAppShell>`, verified by both Vitest & Playwright) |
| **Multi-Viewport Layout Checks** | N/A | Verified **6 viewports** (`1440x900`, `1280x800`, `1024x1366`, `768x1024`, `430x932`, `390x844`) with **0px horizontal overflow**, `0` console/page/5xx errors |
| **Nginx Security Gates** | N/A | Public `:80` `/fpm-status` -> **404**, `/internal/sse/*` -> **404**; Internal `:8081` `/fpm-status?json` -> **200** (`allow 127.0.0.1`/RFC1918 only) |

---

## 4. Transactional Email Verification Across All 4 Flows

Verified end-to-end through `dentra-val-worker` (`php artisan queue:work redis`) delivering over real TCP SMTP (`MAIL_MAILER=smtp`, `MAIL_REPLY_TO_ADDRESS=inquiry@xoftwarex.com`) into isolated local SMTP capture sink (`0.0.0.0:10250`):

1. **Follow-Up Center (`Pending`, `Confirmed`, `Balance`, `Inactive`):**
   - `Confirmed` tab renders `Not Sent` when only `appointment.confirmation_requested` was previously sent (verified in PHPUnit + Playwright).
   - `resend-confirmation` returns `200` (`delivery_status: pending`), transitions cleanly to `Sent` after worker processes SMTP delivery.
   - `dispatchFollowUpReminderEmail()` retry creates distinct `NotificationDelivery` rows instead of overwriting prior rows.
2. **Calendar / Appointment (`Confirmation`, `Reminder`):**
   - `POST /app/appointments/{id}/remind` on a newly confirmed appointment returns `200` immediately without being blocked by prior confirmation cooldown (`AppointmentLifecycleController::sendReminder` scoped by lifecycle status).
   - SMTP capture confirmed single `Reply-To` header (`Validation Dental Clinic — Main Branch <clinic-val@dentra-val.test>`), no `inquiry@xoftwarex.com` duplicate.
3. **Billing Receipt (`POST /app/billing/invoices/{id}/email-receipt`):**
   - Queued (`200`, `billing` queue) and delivered over SMTP with subject `Payment Receipt (INV-VAL-364) — Validation Dental Clinic` and single `Reply-To`.
4. **Password Reset (`POST /app/foundation/members/{user}/reset-password`):**
   - Two consecutive requests in the same second returned `200` (`delivery_id: 109` and `delivery_id: 110`) and delivered two distinct SMTP messages with zero `SQLSTATE[23000]` collisions.
   - Invalid-email target returns `email_sent: false` with `delivery_status: failed_terminal` instead of misleading `email_sent: true`.

---

## 5. Automated Check Summary

| Check | Result | Exact Scope & Notes |
|---|---|---|
| **TypeScript (`tsc --noEmit`)** | **Passed (0 errors)** | Executed across full `resources/js` TypeScript graph |
| **Vitest (`vitest run`)** | **Passed (60 files / 384 tests)** | Includes new `resources/js/__tests__/PersistentAppShell.test.tsx` verifying 1 `/api/v1/sse` connection across multi-module renders |
| **Vite Build (`vite build`)** | **Passed (23.52s)** | Clean production asset bundle generated |
| **Node Syntax (`node --check`)** | **Passed** | Verified `docker/sse/server.mjs` |
| **PHP Syntax (`php -l`)** | **Passed (19 files)** | All modified & added controllers, jobs, mailables, services, routes, and test classes |
| **Targeted PHPUnit Suites (post-final-edit)** | **Passed (74 tests, 291 assertions)** | `TransactionalEmailReliabilityRegressionTest`, `BranchReplyToAndEmailWorkflowsTest`, `EmailJobIdempotencyTest`, `SseGatewayAuthAndPublishTest`, `RealtimeCalendarTest`, `RealtimeSubscriptionSyncTest`, `AsyncPasswordResetAndQueueReconciliationTest` |
| **Full PHPUnit Suite (run before final cooldown test tweak)** | **1,136 tests: 5 pre-existing errors, 7 pre-existing failures** | **0** errors/failures in any Notification, Mail, SSE, Password Reset, Billing, or Follow-Up tests. All 5 errors (`BranchScheduleAvailabilityTest` x3, `PatientWorkspaceAndDccIntegrationTest` x2) and 7 failures (`CalendarPatientSearchAndHistoryTest`, `Role3DoctorDccAndClinicalSecurityTest`, `DataExportTest`, `DynamicNavigationTest`, `ExampleTest`, `PatientRegistrationAndIsolationAcceptanceTest`, `QueueAppointmentWorkflowCorrectionTest` — several caused by branch Sunday schedule falling on `2026-12-20`) are pre-existing outside this workstream |
| **Isolated Stack + SMTP + Chromium Playwright E2E (post-final-edit)** | **Passed (`task-32210`, exit 0)** | Nginx `:80`/`:8081` + PHP-FPM (`zz-fpm.conf`) + Node SSE Gateway + Redis Worker + TCP SMTP capture + Chromium Condition A/B & 6 viewports |

---

## 6. Files Changed

### Commit 1 (`5f7eafc` — `fix(performance): prevent php-fpm starvation from realtime streams`)
- `docker/php/zz-fpm.conf` (new)
- `docker/php/Dockerfile`
- `docker/nginx/default.conf`
- `docker/sse/server.mjs` (new)
- `docker-compose.dokploy.yml`
- `app/Domains/Realtime/Services/RedisPubSubPublisher.php` (new)
- `app/Http/Middleware/EnsureSseGatewaySecret.php` (new)
- `app/Domains/Appointment/Services/CalendarChangePublisher.php`
- `app/Domains/Realtime/Services/RedisStreamService.php`
- `app/Http/Controllers/Api/V1/SseStreamController.php`
- `app/Http/Controllers/Web/CalendarStreamController.php`
- `app/Http/Controllers/Auth/XoftwareOAuthController.php`
- `routes/web.php`
- `resources/js/Components/ui/AppShellLayout.tsx`
- `resources/js/app.tsx`
- `resources/js/__tests__/PersistentAppShell.test.tsx` (new)
- `tests/Feature/Appointment/SseGatewayAuthAndPublishTest.php` (new)

### Commit 2 (`f65c7df` — `fix(mail): restore transactional email delivery workflows`)
- `app/Domains/Notification/Concerns/NormalizesClinicReplyTo.php` (new)
- `app/Mail/ClinicTransactionalMail.php`
- `app/Mail/AppointmentConfirmationMail.php`
- `app/Mail/ClinicalReceiptMail.php`
- `app/Jobs/SendClinicTransactionalEmailJob.php`
- `app/Domains/Notification/Services/TransactionalEmailService.php`
- `app/Http/Controllers/Web/FrontendFoundationController.php`
- `app/Domains/Platform/Services/PlatformAccountManagementService.php`
- `app/Http/Controllers/Web/FollowUpCenterController.php`
- `app/Http/Controllers/Web/AppointmentLifecycleController.php`
- `resources/js/Pages/FollowUp/Index.tsx`
- `tests/Feature/Notification/TransactionalEmailReliabilityRegressionTest.php` (new)

---

## 7. Deployment & Rollback Plan (Requires Explicit Owner Authorization)

### Deployment Steps (Staging `clinicstaging.xoftwarex.com`)
1. Confirm pre-existing working-tree docs/untracked files on deploy host will not interfere or push clean commits `5f7eafc` and `f65c7df` to `origin/staging`.
2. Verify `APP_KEY` and `REDIS_PASSWORD` exist in Dokploy `.env` so `dentra_staging_sse` shares the exact HMAC secret (`hash_hmac('sha256', 'dentra-sse-gateway', APP_KEY)`) with `dentra_staging_app`.
3. Rebuild and recreate Dokploy Compose stack cleanly (`web`, `app`, `sse`, `worker`, `scheduler` — no destructive DB commands):
   - `docker compose -f docker-compose.dokploy.yml up -d --build`
4. Post-deploy smoke verification (read-only/health):
   - `docker exec dentra_staging_web wget -qO- http://127.0.0.1:8081/fpm-status?json` -> confirm `max_children: 10`, `active` low under open tabs.
   - `curl -s -o /dev/null -w '%{http_code}' https://clinicstaging.xoftwarex.com/fpm-status` -> confirm `404`.
   - `docker exec dentra_staging_sse node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>r.json()).then(console.log)"` -> confirm `{ ok: true, redis: true }`.
   - Monitor Redis `keyspace_misses` delta and multi-tab navigation latency in Chromium.

### Rollback Plan
1. If any regression appears after deployment, revert staging branch/deployment back to verified baseline commit **`a8f65615298ae0db63ddb303460d6bc81016c151`**:
   - Note: Neither commit added or altered any database schema/migrations, so rollback is 100% stateless and zero-downtime-safe.
2. Rebuild/restart Dokploy Compose from `a8f65615298ae0db63ddb303460d6bc81016c151` (`docker compose -f docker-compose.dokploy.yml up -d --build --remove-orphans`).

---

## 8. Phase 2 Navigation Optimization & Permanent Playwright E2E Suite

### Root Causes Found in Sub-Second Profiling
1. Hovering sidebar/mobile navigation links waited `hoverDelay: 75ms` plus the full XHR duration (`100–250ms`) before importing modular page chunks, and shared UI primitives were split into 14–20 tiny Vite micro-chunks.
2. `ClinicAdminWorkspaceService::resolveTenantQuotas()` hydrated full `TenantMembership` and `WorkforceInvitation` collections to count roles/statuses, and `HandleInertiaRequests` repeated branch/quota/unread-count queries on every Inertia page payload.
3. OPcache defaults (`128MB` / `10,000` files) and uncached Laravel config/event maps added unnecessary per-request overhead.

### Fixes Implemented
- `resources/js/lib/routePreload.ts`, `resources/js/app.tsx`, `SidebarNav.tsx`, `MobileBottomNav.tsx`: `prefetch.hoverDelay = 15`, immediate JS page chunk preload on `mouseenter`/`focus`/`touchstart` + `router.on('prefetched')`, and `router.flushAll?.()` on branch/tenant switch or logout in `AppShellLayout.tsx`.
- `vite.config.ts`: Consolidated `motion`/`lucide-react`/`@radix-ui`/`@tanstack` and shared UI/framework primitives into `vendor-ui` with zero circular chunks.
- `docker/php/php.ini` & `docker/php/entrypoint.sh`: OPcache `256MB` (`32,531` max files) + startup `config:cache` & `event:cache` in `staging`/`production`.
- `ClinicAdminWorkspaceService.php` & `HandleInertiaRequests.php`: Aggregate `selectRaw` quota queries and short-TTL (`5s`/`10s`) Redis memoization for shared Inertia props outside unit tests.
- `tests/e2e/reliability-sse-and-email.spec.ts`: Permanent Playwright E2E spec verifying hover-prefetch cache hits (`xhrsOnClick: 0`), in-browser transition times (`44ms` `/app/admin`, `56ms` `/app/patients`, `71ms` `/app/admin/workforce`, `108ms` `/app/billing`, `145ms` `/app/follow-ups`, `257ms` `/app/calendar`), `193ms` unhovered SPA `/app/admin/reports`, `0` SSE reconnects across SPA switches, 8 concurrent background SSE contexts, 6 responsive viewports, Nginx internal security 404 gates, Follow-Up tab status isolation, and 5 real SMTP email dispatches with single `Reply-To`.

### Post-Edit Test Verification
- `tsc --noEmit`: 0 errors
- `vite build`: clean in 15.83s (zero circular chunk warnings)
- `vitest run`: 60 files / 384 tests passed
- `phpunit`: 177 tests / 1,505 assertions passed (`Admin/`, `Notification/`, `AsyncOperations/`, `SseGatewayAuthAndPublishTest`, `RealtimeCalendarTest`, `Workstream3LifecycleAndEmailTest`, `RealtimeSubscriptionSyncTest`)
- `E2E_RECORD_VIDEO=1 playwright test tests/e2e/reliability-sse-and-email.spec.ts`: 2 passed (36.7s) against isolated `dentra-val-*` stack + SMTP sink
