# 01 — Complete System Discovery & Architectural Baseline

**Document:** Stage 7 — Phase A System Discovery (`s7-sys-backend`: Backend Architecture + Database Integrity Auditors)  
**Target Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2)  
**Discovery Date:** `2026-11-18`  
**Audit Posture:** Strictly Read-Only Discovery & Evidence Verification (`0` source, migration, resource, or test edits)

---

## 1. Repository & Runtime Baseline

### 1.1 Exact Git Snapshot
| Metric | Verified Value |
| :--- | :--- |
| **Branch** | `feat/ws1-019-role3-doctor-dcc-finalization` |
| **HEAD Commit** | `92af1ed4227013f95ec21b554a5d257c14d656d8` |
| **Tracked Working Tree Diff (`git diff --shortstat`)** | `64 files changed, 5658 insertions(+), 1948 deletions(-)` |
| **`git status --porcelain=v1 -uall` Total** | `136` entries (`64` tracked modified, `62` pre-existing untracked from Stage 5/6/capstone audits & hardening helpers + `10` new Stage 7 audit artifacts/screenshots) |
| **Protected External / Prior Workstreams Modified** | `0` (`Legacy V1`, `Xoftware X`, `docs/audit/legacy-feature-parity/`, `app/`, `routes/`, `database/`, `resources/`, `tests/` untouched) |

### 1.2 Verified Codebase Component Inventory
Measured directly across `/home/zendrick/projects/Clinic`:

| Layer / Directory | Verified Count | Key Breakdown |
| :--- | :---: | :--- |
| **`app/` PHP Source Files** | **303** | Across `app/Domains/*`, `Http/`, `Models/`, `Services/`, `Console/`, `Jobs/`, `Mail/`, `Policies/`, `Listeners/`, `Observers/`, `Scopes/`, `Traits/`, `Providers/` |
| **HTTP Controllers** (`app/Http/Controllers`) | **41** | Base `Controller` (`1`), `Auth/*` (`2`), `Api/*` (`6`), `Web/*` (`25`), `Web/Platform/*` (`7`) |
| **FormRequests** (`app/Http/Requests`) | **11** | `StorePatient`, `UpdatePatient`, `StoreAppointment`, `RescheduleAppointment`, `CancelAppointment`, `ConfirmAppointment`, `MarkNoShow`, `StoreWalkInIntake`, `StoreQueueTicket`, `AssignQueueDentist`, `UpdateDentistStatus` |
| **Route/HTTP Middleware** (`app/Http/Middleware`) | **7** | `ResolveTenantContext`, `ResolveBranchContext`, `EnforceOperationalAccess`, `EnsurePlatformOperator`, `HandleInertiaRequests`, `ValidateWebhookSecurity` (`webhook.security`), plus framework aliases in `bootstrap/app.php` |
| **Eloquent & Domain Models** | **68** | `67` `app/Models/*.php` + `1` domain value model (`app/Domains/Subscription/Models/TenantEffectiveAccess.php`) |
| **Business Domains** (`app/Domains/*`) | **19** | `Admin` (`1`), `Appointment` (`8`), `Billing` (`8`), `Clinical` (`7`), `Document` (`2`), `Export` (`4`), `Identity` (`3`), `Migration` (`2`), `Navigation` (`1`), `Notification` (`49`), `Patient` (`12`), `Platform` (`7`), `Privacy` (`2`), `Queue` (`9`), `Realtime` (`4`), `Reminder` (`3`), `Satellite` (`1`), `Subscription` (`9`), `Tenant` (`1`) |
| **Domain Actions** (`app/Domains/**/Actions`) | **25** | Atomic write/domain use-cases (`Appointment`, `Billing`, `Clinical`, `Patient`, `Queue`) |
| **Services** (`app/Domains/**/Services` + `app/Services`) | **63** | `57` Domain Services + `6` Core Services (`SecurityAuditService`, `ExternalIdentityService`, `CryptoService`, etc.) |
| **Queued Jobs & Mailables** | **6 / 3** | Jobs (`EvaluateRemindersJob`, `SendAppointmentConfirmationEmailJob`, `SendClinicTransactionalEmailJob`, `ReResolveTenantStateMiddleware`, `ReResolvesTenantState`, `TenantAwareJobInterface`); Mail (`AppointmentConfirmationMail`, `ClinicalReceiptMail`, `ClinicTransactionalMail`) |
| **Events / Listeners / Observers** | **0 / 2 / 1** | `0` `app/Events`; Listeners: `Octane/FlushContextListener`, `RehashPasswordOnLogin`; Observer: `TenantObserver` |
| **Policies / Scopes / Traits / Providers** | **5 / 2 / 2 / 1** | Policies (`Base`, `Branch`, `DataExport`, `Patient`, `Tenant`); Scopes (`TenantScope`, `BranchScope`); Traits (`BelongsToTenant`, `BelongsToBranch`); `AppServiceProvider` |
| **Artisan Console Commands** | **11** | `CreatePlatformOperatorCommand`, `EvaluateRemindersCommand`, `MarkElapsedAppointmentsNoShowCommand`, `MigrateLegacyClinicDataCommand`, `ProcessDeliveriesCommand`, `PruneCalendarChangesCommand`, `PruneExpiredExportsCommand`, `ReconcileCentralTenantsCommand`, `RelayOutboxEventsCommand`, `SeedClinicQaLabFixturesCommand`, `SeedThreeClinicStagingCommand` |
| **Database Layer** (`database/`) | **76 / 4 / 1** | `76` migration files (`78` `Schema::create` table definitions), `4` seeders, `1` factory |
| **Config & Routes** | **14 / 3** | `14` files in `config/*.php`; `3` route files (`web.php`, `api.php`, `console.php`), **`191` registered HTTP routes**, **`4` scheduled Artisan tasks** |
| **Frontend (`resources/`)** | **103** | Includes `47` `Pages/**/*.tsx` Inertia TSX pages & `27` `Components/**/*.tsx` shared React components |
| **Automated Test Files (`tests/`)** | **150** | `100` PHP files (`3` Unit, `95` Feature, plus helpers), `43` `.ts` Playwright specs, `6` `.mjs` UAT/acceptance scripts (+ `1` static PNG asset) |

### 1.3 Active Runtime Stack & Dependencies
Verified via `docker exec dentra-web php artisan about --json`, [`composer.json`](file:///home/zendrick/projects/Clinic/composer.json), and [`package.json`](file:///home/zendrick/projects/Clinic/package.json):

| Layer | Component / Version | Verified Runtime Configuration |
| :--- | :--- | :--- |
| **PHP / Laravel** | `PHP 8.2.35` / `Laravel 12.70.2` (`^12.69.0`) | `app.timezone = UTC` ([`config/app.php:68`](file:///home/zendrick/projects/Clinic/config/app.php#L68)), `laravel/octane ^2.5` (`frankenphp`), `inertiajs/inertia-laravel ^2.0`, `laravel/sanctum ^4.3` |
| **Database / Cache / Queue** | `MySQL 8.4.11` (`dentra-s0-mysql`) & `Redis 7.4.11` (`dentra-s0-redis`) | Runtime container drivers: `queue = database` (`after_commit = false` in [`config/queue.php:44,73`](file:///home/zendrick/projects/Clinic/config/queue.php#L44-L73)), `session = database` ([`config/session.php`](file:///home/zendrick/projects/Clinic/config/session.php)), `cache = database`, `mail = smtp` |
| **Frontend Toolchain** | `Node v22.21.1`, `React 19.3.1`, `@inertiajs/react ^2.3.29` | `@fullcalendar/react ^7.1.3`, `vite ^7.0.7`, `tailwindcss ^4.0.0`, `typescript ^5.9.3`, `vitest ^5.0.5`, `@playwright/test ^1.64.1` |

---

## 2. Core Multi-Tenant & Security Architecture

### 2.1 Tenant, Branch & Operator Isolation Model
1. **Tenancy Scoping:** Multi-tenant models apply `BelongsToTenant` + `TenantScope` and `BelongsToBranch` + `BranchScope`, backed by request-scoped `TenantContext` and `BranchContext` singletons populated by `ResolveTenantContext` and `ResolveBranchContext` middleware. `Octane/FlushContextListener` flushes per-request state between Octane/FrankenPHP requests.
2. **Subscription & Capability Plane:** `EnforceOperationalAccess` resolves `TenantEffectiveAccess` via `EntitlementResolver` (`READ_ONLY_MODE` during expired/suspended states) and enforces route eligibility; granular UI & controller checks use `CapabilityResolverService` combining `tenant_memberships.role`, `staff_category` (e.g., `dental_assistant` restricts `billing.write`/`billing.process_payment` at [`CapabilityResolverService.php:408-410`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php#L408-L410)), branch overrides, and clinician standing (`DentistProfile::isVerified()`).
3. **Platform Super-Admin Boundary (`EnsurePlatformOperator`):** Operators with `role = 'system'` and `is_platform_operator = true` are isolated under `/app/platform/*` via `EnsurePlatformOperator` and Central SSO challenge/OIDC session bindings (`platform_operator_auth`). They cannot access private clinic charts (`InitializeClinicalEncounterAction`, `ClinicalAttachmentController`), though several Stage 7 audit findings uncover cross-tenant audit leakage (`tenant_id = 1`) and broken invite/revocation contracts (see `05-BACKEND-AND-DATABASE-REVIEW.md`).
4. **Cryptography & Blind Indexes:** Patient contact PII (`email`, `phone`, `emergency_contact_phone`) and workforce invitation emails use AES-256-GCM ciphertexts with deterministic HMAC-SHA256 blind indexes (`email_lookup_hmac`, `phone_lookup_hmac`).
5. **Realtime Outbox:** Appointment, queue, and clinical mutations write privacy-minimized notifications to `calendar_change_events` and `sse_events`, streamed by `SseStreamController` and `CalendarStreamController`, and pruned hourly (`calendar:prune-changes`).

---

## 3. Cross-Document Audit Synthesis (Stage 6, Legacy Migration, Capstone Truth & Vault Governance)

### 3.1 Stage 6 Audit & Discrepancy Check (`docs/audit/legacy-feature-parity/stage-6/`)
- **Reported Stage 6 Claims ([`00-STAGE-6-EXECUTIVE-SUMMARY.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/stage-6/00-STAGE-6-EXECUTIVE-SUMMARY.md), [`06-PHASE-C-VERIFICATION-REPORT.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/stage-6/06-PHASE-C-VERIFICATION-REPORT.md), [`08-PHASE-D-ADVERSARIAL-AND-RELEASE-READINESS.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/stage-6/08-PHASE-D-ADVERSARIAL-AND-RELEASE-READINESS.md)):**
  - Reported `847/847` passing checks (`773/773` PHPUnit in `87.60s`, `72/72` Vitest, `2/2` Playwright E2E) and `175/180` canonical (`97.22%`) / `184/190` expanded (`96.84%`) legacy feature parity (`6` remaining items all Owner-Gated `DEC-01..03`).
  - Closed `49/52` audit items (`15` P0 + `19` P1 closed), leaving `3` explicitly deferred items: **`S6-P2-12`** (`config/queue.php` `after_commit => false`, runtime Redis horizon benchmark), **`S6-P3-05`** (`DoctorCommandCenterController` / `PatientPackageController` pagination on large datasets), and **`S6-P3-06`** (`User.php` static cache flush helper for Octane).
- **Direct Stage 7 Refutations / Corrections of Stage 6 Claims:**
  1. [`07-INDEPENDENT-SECURITY-CODE-PERF-REVIEW.md:38`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/stage-6/07-INDEPENDENT-SECURITY-CODE-PERF-REVIEW.md#L38) asserts `PublicQueueDisplayController` (`display` / `publicState`) restores/clears `TenantContext` and `BranchContext` in `try/finally`. **Direct inspection ([`PublicQueueDisplayController.php:43-132`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/PublicQueueDisplayController.php#L43-L132)) proves zero `try/finally` wrappers exist in live code.**
  2. Stage 6 reported completing `whereDate` sargable conversions (`PERF-08`) and removing all stale `isset($entitlements[0])` checks (`SEC-ENT-01`). **Direct inspection proves `17` `whereDate(` calls remain across `8` files** (including live calendar `dayCount`, patient/doctor daily conflict checks, and `FrontendFoundationController.php:1018,1031`), and **`isset($entitlements[0])` remains at [`AppointmentCalendarController.php:727`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/AppointmentCalendarController.php#L727)**.
  3. Stage 6 did not audit the newly expanded auth/reset/platform surfaces (`PasswordResetController`, `FrontendFoundationController::loginNotice`, `PlatformAccountManagementService`, `PlatformMonitoringService`, `ProviderWebhookController`, `ReminderActionController`), where multiple P0/P1 defects exist (detailed in `05-BACKEND-AND-DATABASE-REVIEW.md`).

### 3.2 Legacy Data Migration & Financial Reconciliation (`docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`)
- **Source Scope (`clinic_db.sql`):** `1,896,187` bytes (`SHA-256: be5735ce2cb87f4da80d6d05c020e7fd3a7e00d198155299740a8565749bd6e1`), **`65` tables** (`54` populated, `11` empty): `7` migrated cleanly, `13` transformed with documented semantics, `4` preserved as historical reference, `29` excluded (`11` empty + `18` obsolete), `7` quarantined (`prescriptions` + `user_suspensions` + `5` `sms_*`), `5` not yet covered.
- **Reconciled Totals (`₱0.00` Drift):**
  - **Invoices (`64` valid):** `₱138,380.00` total billed (`₱0.00` discount), `₱113,560.00` derived paid (`46` POS `payment_transactions` = `₱74,810.00` + `18` `INVOICE_PAID_WITHOUT_TX` = `₱38,750.00`), **`₱24,820.00` balance due** (`12` partial invoices).
  - **Packages (`10` enrollments):** `₱455,000.00` contractual total (`₱318,050.00` remaining balance + `₱31,750.00` posted across `11` completed `package_payments` + `₱105,200.00` pre-ledger `EX-07`; row `#888` `₱300.00` remains `status = 'draft'` unposted).
  - **Clinical Index Ledgers:** `25` V2 `visit_treatment_ledgers` (`1` + `7` valid `visit_services` + `17` visit-linked `treatment_session_items`), while `35` card-only unlinked sessions & `24` orphan `visit_services` remain quarantined under `EX-02`/`EX-10`.

### 3.3 Academic / Capstone Baseline (`docs/capstone-audit/`)
Confirmed as pre-existing system truth baseline ([`01-DENTRA-SYSTEM-TRUTH-BASELINE.md`](file:///home/zendrick/projects/Clinic/docs/capstone-audit/01-DENTRA-SYSTEM-TRUTH-BASELINE.md), [`02-DENTRA-CAPSTONE-CONFLICT-MATRIX.md`](file:///home/zendrick/projects/Clinic/docs/capstone-audit/02-DENTRA-CAPSTONE-CONFLICT-MATRIX.md), [`04-DENTRA-MODULE-AND-FEATURE-TRACEABILITY.md`](file:///home/zendrick/projects/Clinic/docs/capstone-audit/04-DENTRA-MODULE-AND-FEATURE-TRACEABILITY.md), [`08-DENTRA-PENDING-DECISIONS-AND-SIGNOFF.md`](file:///home/zendrick/projects/Clinic/docs/capstone-audit/08-DENTRA-PENDING-DECISIONS-AND-SIGNOFF.md)):
- **Module 6 Patient Self-Service Portal UI:** Backend foundations (`patient_portal_invitations`, `patient_portal_delegations`, `.view_own` / `.read_own` capabilities) exist, while self-service `/portal/*` patient web routes are intentionally deferred to Phase 9.
- **Payment Hardware Boundary:** Cash/card/GCash/Maya/bank payments are manual POS recording with external terminal reference capture (no direct Maya/payment gateway API webhook/checkout).
- **Offline PWA Boundary:** Service worker/manifest assets only; clinical & billing state requires live online DB persistence.
- **AI Features:** Zero implemented AI/ML clinical code; AI Smile Studio remains proposed/unimplemented.
- **Commit Hygiene:** `docs/capstone-audit/` is academic documentation and must remain isolated from production/staging code deployment commits.

### 3.4 Obsidian Command Center & Quarantine Status (`DEC-01..09`, `EX-01..13`)
- Per [`Definition-of-Done.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/04-Governance/Definition-of-Done.md), an item achieves `verified` status only with **UI + independently checked backend/database + next-step usability + authorization tests + human sign-off**; dashboard updates require manual execution of `refresh_dashboards.py`.
- **Owner-Gated Policies (`DEC-01`..`DEC-09`) & Migration Exceptions (`EX-01`..`EX-13`):** Independently verified **100% preserved & quarantined** in runtime code (`InitializeClinicalEncounterAction.php:71-77`, `StorePatientRequest.php:60-62`, `PatientDirectoryController.php:334`, `PublicQueueDisplayController.php`, `LegacyMigrationService.php:399,552,852`, `PatientPackageController.php:160`, `ClinicalAttachmentController.php:169-180,308`, `BillingInvoiceController.php:550-555`, `CapabilityResolverService.php:386-400`). No Wave 2 remediation may alter these boundaries without explicit Owner / Clinical / Accounting sign-off.
