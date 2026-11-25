# DENTRA V2 — Module 1–2 Final Closure, Database Trigger Hardening, Full Regression & Staging Readiness Report

**Date:** 2026-11-25 14:27+08:00  
**Project:** DENTRA V2  
**Branch:** `staging`  
**Base HEAD:** `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`  
**Remote Baseline (`origin/staging`):** `91cca38a025393e5dc344a17e1f22a11aa0b969c` (`3` ahead, `0` behind prior to release packaging)  
**Execution Mode:** Final Security Closure, Regression Verification & Git Release Packaging (`0` deployments, `0` production changes, `0` Xoftware X edits, `0` Module 3 edits)

---

## 1. Executive Verdict

**Verdict:** **`B — READY WITH DOCUMENTED LIMITATIONS AND OWNER DECISIONS.`**

All Module 2.6.5 security findings (`FINDING-ATTR-01`, `FINDING-DEL-01`, `FINDING-DEL-02`), Phase 3 profile-password hardening (`FINDING-MOD2-PROF-01`), and database-level MySQL `8.4.11` trigger enforcement (`trg_users_immutable_central_auth_origin`) are implemented, verified, and passing full backend (`911/911` PHPUnit) and frontend (`291/291` Vitest, `0` TypeScript errors, `3588`-module Vite build) regression suites. Local `clinic_v2_testing` forensic records and all `98` screenshot PNGs are intact. Staging deployment remains gated on `BLK-STG-01..05` (including staging MySQL `log_bin_trust_function_creators=1` + `TRIGGER` privilege for the migration account without `SUPER`) and the WSL Playwright host library limitation (`libnspr4.so` / `libnss3.so`).

---

## 2. Initial Baseline & Isolated Test Environment

- **Git Baseline:** `staging` at `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`, `origin/staging` at `91cca38a025393e5dc344a17e1f22a11aa0b969c` (`3` ahead, `0` behind).
- **Isolated Test Database:** `phpunit.xml` targets `DB_CONNECTION=mysql`, `DB_HOST=dentra-s0-mysql`, `DB_DATABASE=clinic_v2_phpunit_test`, `DB_USERNAME=dentra_tester` (MySQL `8.4.11`), guarded by `TestDatabaseSafetyGuardTest`.

---

## 3. All Findings Identified & Remediated

1. **`FINDING-ATTR-01` (Audit Attribution) — Fixed:**
   - Added nullable indexed `subject_user_id` (+ `idx_sec_audit_subject_action`) to `security_audit_events` via `2026_11_25_000001_harden_central_identity_origin_and_audit_attribution.php`.
   - Updated `SecurityAuditEvent` and `SecurityAuditService::logSecurityEvent(..., ?int $subjectUserId = null, bool $strict = false)`. All `138` existing call sites in `app/` remain 100% compatible.
   - Updated `ExternalIdentity::booted()` (`static::deleted`), `XoftwareOAuthController`, and `Domains\Identity\Services\ExternalIdentityService` to separate real actor (`Auth::id()` / `system`) from `subject_user_id`.
   - Updated `User::hasCentralManagedIdentity()` to match `subject_user_id = id` or legacy `(subject_user_id IS NULL AND actor_id = id)`.
2. **`FINDING-DEL-01` (Mass-Delete Unlink Helper) — Fixed:**
   - Refactored `App\Services\Auth\ExternalIdentityService::unlinkAccount()` to lock rows (`lockForUpdate()`), call `$user->markAsCentralManaged()`, delete via `$identity->deleteQuietly()`, and record `external_identity.deleted` with `strict: true` inside `DB::transaction()` so audit failures roll back the unlink.
3. **`FINDING-DEL-02` (Durable Central Origin + MySQL Trigger) — Fixed:**
   - Added `users.auth_origin` (`central_sso` / `invited_local`) with fail-closed backfill (`clinic_v2_testing`: `7` users = `1` `central_sso` active `org_owner`, `6` `invited_local` workforce, `0` ambiguous).
   - Added MySQL `BEFORE UPDATE` trigger `trg_users_immutable_central_auth_origin` via `2026_11_25_000002_enforce_immutable_central_auth_origin_trigger.php`: rejects any update where `OLD.auth_origin = 'central_sso'` and `NEW.auth_origin` is `NULL` or `<> 'central_sso'` (`SQLSTATE '45000'`, `CENTRAL_IDENTITY_ORIGIN_IMMUTABLE`). Non-MySQL drivers (e.g. SQLite) skip trigger DDL and rely on Eloquent hooks.
   - Enforced Eloquent immutability in `User::booted()` (`static::updating` throws `\DomainException('CENTRAL_IDENTITY_ORIGIN_IMMUTABLE')`).
   - **MySQL `8.4.11` Privilege & Trigger Verification:** With DBA-configured `SET GLOBAL log_bin_trust_function_creators = 1` and `dentra_tester` holding `TRIGGER` without `SUPER`, `CentralAuthOriginTriggerTest` (`3 passed, 19 assertions`) proved Eloquent, raw SQL (`invited_local` and `NULL`), and query-builder downgrades are all rejected, while retaining `central_sso`, unrelated column updates, `invited_local` updates, and `down()`/`up()` trigger rollback/reapplication all succeed.
   - **Staging Infrastructure Requirement:** Staging MySQL `8.4.x` must configure `log_bin_trust_function_creators=1` (without granting `SUPER` to the application account) and grant `TRIGGER` to the migration user before running migrations.
4. **`FINDING-MOD2-PROF-01` (Profile Password Central Guard) — Fixed:**
   - Updated `UserProfileController::updatePassword()` (`POST /app/profile/password`) to reject `$user->hasCentralManagedIdentity()` and audit `user.password.update_rejected`.

---

## 4. Regression, Build & Forensic Verification

- **Full PHPUnit (`docker exec dentra-web php artisan test` on `clinic_v2_phpunit_test`, MySQL `8.4.11` with trigger active):** **`911 passed (6870 assertions)`** in `352.94s` (`0` failures, `0` skipped, exit `0`), including `CentralAuthOriginTriggerTest` (`3 passed, 19 assertions`), `DirectLoginAndLogoutTest` + `AuthenticationTest`, and `InvitationConcurrencyTest` (2-process `proc_open()` MySQL InnoDB `FOR UPDATE`).
- **Full Vitest (`./node_modules/.bin/vitest run --no-cache`):** **`Test Files 40 passed (40)`, `Tests 291 passed (291)`** in `53.77s` (`0` failures, `0` skipped).
- **TypeScript (`./node_modules/.bin/tsc --noEmit`):** **`0` errors**, exit `0`.
- **Vite Production Build (`./node_modules/.bin/vite build --outDir /tmp/dentra-vite-build`):** **`3588` modules transformed**, built in `17.29s`, exit `0`.
- **Playwright E2E:** Pre-closure baseline (`steps/64971/output.txt`, `2026-11-25 12:53:01+08:00`) passed **`10/10` (`4.3m`)** across all `6` viewports (`360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1440x900`). Post-closure re-run remains **environment-blocked locally** in WSL due to missing `libnspr4.so` / `libnss3.so` and non-interactive Windows interop hangs; `0` frontend/UI/route files were modified after the `10/10` baseline.
- **Forensic DB Integrity (`clinic_v2_testing`):**
  - `invoices:5` (`INV-20261124-0001`, `30.00/30.00/0.00/paid/finalized`): `sha256=4471b90b661a8bf73e800a60c102d71c299e5c474ae62c12e6281f279684aba5` (**UNCHANGED**)
  - `invoice_items:3`: `sha256=43190e0f71dca2bc7a71f4881ccde30308b9c520d3048b495c22e023c47d0771` (**UNCHANGED**)
  - `payment_transactions:3` (`PAY-20261124-0001`): `sha256=61b8df4cec89ced8fa442aed3059a7b63c719ff2dfa8853b14b0c7309f3be7e5` (**UNCHANGED**)
  - `package_payments:3`: `sha256=9366c41f3eb1dc55975a27bec80f6826a35dc6ba27ec81bda82148423fd24fce` (**UNCHANGED**)
  - `patient_packages:1`: `sha256=ec4c782b7935e6e8d0150569a015db5ddb3fe2388342bfea57e388ffa3600f9d` (**UNCHANGED**)
  - `patient_visits:25`: `sha256=6cf63bd97ac3a9464901644f72fa2684e18ffaa44ddc59d6b35c3cdab28a28c2` (**UNCHANGED**)
  - `security_audit_events:4451`: `updated_at=2026-11-24 07:29:19` untouched; JSON hash `12eef8e6e6f886937d830f8fc207d04346451b34dc9b988a5e6f5cf7e46f7412` reflects the added nullable `subject_user_id: null` schema column.
- **Screenshot Hash Integrity:** **`98/98` PNGs** (`MISSING=0`, `MISMATCHES=0`), combined SHA-256 `7a8485949e298ffb5b28e542a8ac80d0d408ed566174b42b83634d625fa82788`.

---

## 5. Reconciled Release Manifest

- **Group 4a — Application, Migrations & Infrastructure (`18` files):**
  - `app/Domains/Identity/Services/ExternalIdentityService.php` (`M`)
  - `app/Domains/Realtime/Services/RedisStreamService.php` (`M`)
  - `app/Http/Controllers/Auth/PasswordResetController.php` (`M`)
  - `app/Http/Controllers/Auth/XoftwareOAuthController.php` (`M`)
  - `app/Http/Controllers/Web/FrontendFoundationController.php` (`M`)
  - `app/Http/Controllers/Web/UserProfileController.php` (`M`)
  - `app/Models/ExternalIdentity.php` (`M`)
  - `app/Models/SecurityAuditEvent.php` (`M`)
  - `app/Models/User.php` (`M`)
  - `app/Services/Audit/SecurityAuditService.php` (`M`)
  - `app/Services/Auth/ExternalIdentityService.php` (`M`)
  - `config/cors.php` (`??`)
  - `database/migrations/2026_11_25_000001_harden_central_identity_origin_and_audit_attribution.php` (`??`)
  - `database/migrations/2026_11_25_000002_enforce_immutable_central_auth_origin_trigger.php` (`??`)
  - `docker/nginx/default.conf` (`M`)
  - `docker/php/entrypoint.sh` (`M`)
  - `resources/js/Pages/Billing/InvoiceShow.tsx` (`M`)
  - `resources/js/Pages/FollowUp/Index.tsx` (`M`)
- **Group 4b — Automated Tests (`16` files):**
  - `tests/Feature/Auth/CentralAuthOriginTriggerTest.php` (`??`)
  - `tests/Feature/Auth/DirectLoginAndLogoutTest.php` (`M`)
  - `tests/Feature/Auth/InvitationConcurrencyTest.php` (`??`)
  - `tests/Feature/Runtime/RedisStreamFallbackLoggingTest.php` (`??`)
  - `tests/Feature/Appointment/AppointmentLifecycleTest.php` (`M`)
  - `tests/Feature/Appointment/AppointmentSchedulingTest.php` (`M`)
  - `tests/Feature/Appointment/RealtimeCalendarTest.php` (`M`)
  - `tests/Feature/CapabilityResolverTest.php` (`M`)
  - `tests/Feature/Clinical/VisitCompletionTest.php` (`M`)
  - `tests/Feature/Mobile/Stage9NotificationsAndSubscriptionTest.php` (`M`)
  - `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` (`M`)
  - `tests/Feature/Security/SecurityHeadersTest.php` (`M`)
  - `tests/Feature/Staging/P0ExpiredReadOnlyAndNavigationStabilityTest.php` (`M`)
  - `tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php` (`M`)
  - `resources/js/__tests__/InvoiceShow.test.tsx` (`M`)
  - `resources/js/__tests__/Stage6HardeningRegression.test.tsx` (`M`)
- **Group 4c — Documentation (`76` files):**
  - `docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md` (`M`)
  - `docs/testing/DENTRA_V2_MODULE1_2_FINAL_CLOSURE_REPORT.md` (`??`)
  - `74` Module 2.3.2–2.6.5 markdown reports under `docs/testing/` (`??`)
- **Excluded Evidence:** `98` PNGs under `docs/testing/evidence/` remain untracked/uncommitted.

---

## 6. Remaining Staging Blockers (`BLK-STG-01..05`)

- **`BLK-STG-01`:** Owner deployment approval (code packaging/push to `origin/staging` authorized in this run; deployment remains unapproved).
- **`BLK-STG-02`:** Staging DB & `app_storage` backup + scratch restore drill (**NOT TESTABLE LOCALLY**).
- **`BLK-STG-03`:** Live Xoftware X subscription-state entitlement assertions (**NOT TESTABLE LOCALLY**).
- **`BLK-STG-04`:** Dokploy env, TLS, Redis, `/dev/session-login` 404 check, OIDC, JWKS, M2M, signed webhooks, and staging MySQL `log_bin_trust_function_creators=1` + `TRIGGER` privilege (**NOT TESTABLE LOCALLY**).
- **`BLK-STG-05`:** Staging log rotation, queue workers, scheduler, operational monitoring (**NOT TESTABLE LOCALLY**).
- **Browser Acceptance:** Post-closure Playwright re-run on a host with Chromium OS libraries (`libnspr4.so` / `libnss3.so`).
