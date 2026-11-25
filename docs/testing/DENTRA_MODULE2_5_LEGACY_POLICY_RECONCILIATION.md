# DENTRA V2 — Module 2.5 Legacy Policy Reconciliation & Triage Report

**Document ID:** `docs/testing/DENTRA_MODULE2_5_LEGACY_POLICY_RECONCILIATION.md`
**Phase:** Module 2.5 — Workstream B (Attribution & Reconciliation of `10` Baseline PHPUnit Failures)
**Date:** `2026-11-25`
**Scope Guard:** Production code was **not** weakened or hacked to make legacy tests pass; only verified obsolete test fixtures/assertions (`8` of `10`) were updated, while `#4` & `#5` (`DirectLoginAndLogoutTest`) were deliberately left untouched as an unresolved `POLICY CONFLICT`.

---

## 1. Classification Summary

| Category | Count | Items | Action Taken in Module 2.5 |
|---|---:|---|---|
| **`APPROVED BUSINESS RULE`** | `6` | `#2`, `#3`, `#7`, `#8`, `#9`, `#10` | Verified production rule & aligned obsolete test assertion; re-verified green in full `php artisan test`. |
| **`FIXTURE DEFECT`** | `2` | `#1`, `#6` | Replaced expired hardcoded date / mismatched Starter plan fixture; re-verified green in full `php artisan test`. |
| **`POLICY CONFLICT`** | `2` | `#4`, `#5` | Preserved untouched (`DirectLoginAndLogoutTest.php:73,82`); escalated to Project Owner for policy choice. |
| **`APPLICATION DEFECT`** | `0` | — | None discovered across the `10` pre-existing baseline failures. |
| **`HISTORICAL TEST DRIFT`** | `0` | — | Cleanly disambiguated into `APPROVED BUSINESS RULE` and `FIXTURE DEFECT` above. |

---

## 2. Detailed Per-Failure Audit & Resolution Record

| # | Test File, Method & Line | Classification | Verified Authoritative Production Behavior | Reconciliation Applied | Post-Edit Status |
|---|---|---|---|---|---|
| **1** | `tests/Feature/Appointment/AppointmentLifecycleTest.php` `test_cancellation_releases_slot_availability` (`line 623`) | **`FIXTURE DEFECT`** | Appointment booking enforces future-dated slots in clinic timezone (`Asia/Manila`); hardcoded past `'2026-11-20'` legitimately triggers `422` when system clock is `2026-11-25`. | Replaced hardcoded `'2026-11-20'` with dynamic `now('Asia/Manila')->addDays(7)` skipping Sunday. | **PASS** (`24/24` targeted + full suite) |
| **2** | `tests/Feature/Appointment/AppointmentSchedulingTest.php` `test_dentist_availability_service_identifies_off_duty_days` (`line 799`) | **`APPROVED BUSINESS RULE`** | `DentistAvailabilityService.php:123` checks branch operating schedule first and returns `'branch_closed'` when Sunday branch hours are closed, prior to evaluating per-dentist shifts. | Updated expected reason from `'off_duty'` to `'branch_closed'`. | **PASS** (full suite) |
| **3** | `tests/Feature/Appointment/RealtimeCalendarTest.php` `test_dentist_lunch_and_working_hours_bounds_enforced` (`line 524`) | **`APPROVED BUSINESS RULE`** | `RescheduleAppointmentAction.php:185` enforces branch operating hours (`09:00`–`18:00`) before individual dentist hours, returning `409 OUTSIDE_BRANCH_OPERATING_HOURS` for `08:00`. | Updated expected error code from `'OUTSIDE_WORKING_HOURS'` to `'OUTSIDE_BRANCH_OPERATING_HOURS'`. | **PASS** (full suite) |
| **4** | `tests/Feature/Auth/DirectLoginAndLogoutTest.php` `test_workforce_email_entry_delegates_to_central_and_never_authenticates_locally` (`line 73`) | **`POLICY CONFLICT`** | `XoftwareOAuthController::directLogin()` (`lines 138–172`) intentionally authenticates local seeded/invited workforce accounts with hashed local password via `Auth::guard('web')->login($user)` (tested in `ClinicWorkforceManagementTest` Scenario I), whereas earlier commit `6262e28` assumed SSO-only redirect on `/login`. | **Untouched** per Module 2.5 Workstream B policy guard — awaits Project Owner decision (hybrid password vs. strict SSO-only). | **FAIL** *(Intentional documented hold)* |
| **5** | `tests/Feature/Auth/DirectLoginAndLogoutTest.php` `test_local_password_is_never_sufficient_for_any_role` (`line 82`) | **`POLICY CONFLICT`** | Same root policy divergence as `#4`: `POST /login` authenticates `'doctor'` and `'staff'` accounts carrying valid local passwords instead of leaving `assertGuest()`. | **Untouched** per Module 2.5 Workstream B policy guard — awaits Project Owner decision. | **FAIL** *(Intentional documented hold)* |
| **6** | `tests/Feature/CapabilityResolverTest.php` `test_expired_subscription_resolves_read_capabilities_but_denies_write_capabilities` (`lines 86–90`) | **`FIXTURE DEFECT`** | Starter tier restricts `billing.*` capabilities; expired read-only Pro capability check requires a `'clinic-pro'` entitlement fixture rather than `'starter'`. | Updated mock `TenantEffectiveAccess` fixture from `starter` to `'clinic-pro'` with `['clinic_billing' => true, 'data_export' => true]`. | **PASS** (full suite) |
| **7** | `tests/Feature/Clinical/VisitCompletionTest.php` `test_complete_visit_releases_chair_session_and_marks_ticket_done` (`line 277`) | **`APPROVED BUSINESS RULE`** | Opt-in billing hardening (`INV-20261124-0001`) marks a finalized `₱0`-paid visit invoice as `'UNPAID'` rather than `'NO CHARGE'`. | Updated expected `payment_status` to `'UNPAID'`. | **PASS** (full suite) |
| **8** | `tests/Feature/Mobile/Stage9NotificationsAndSubscriptionTest.php` `test_subscription_summary_populated...` (`line 735`) | **`APPROVED BUSINESS RULE`** | Module 1 commit `ea78045` (`HandleInertiaRequests`) renders unpaired/unpaid trial summaries explicitly as `'Trial Plan (Unpaid)'` so trials cannot be mistaken for active paid plans. | Updated expected badge label to `'Trial Plan (Unpaid)'`. | **PASS** (full suite) |
| **9** | `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` `test_dentist_cannot_self_verify_credential` (`line 642`) | **`APPROVED BUSINESS RULE`** | `DentistProfile::verify()` (`lines 283–286`) validates admin verifier authority first, throwing `'UNAUTHORIZED_CREDENTIALER'` before `'DENTIST_CANNOT_SELF_VERIFY'`. | Updated `expectExceptionMessage('UNAUTHORIZED_CREDENTIALER')`. | **PASS** (full suite) |
| **10** | `tests/Feature/Staging/P0ExpiredReadOnlyAndNavigationStabilityTest.php` `test_navigation_sidebar_modules_remain_identical...` (`line 190`) | **`APPROVED BUSINESS RULE`** | `ClinicPackageController::index()` (`lines 54–58`) redirects browser requests from legacy `'/app/billing/packages'` (`302`) to consolidated `'/app/admin/packages-services'` after admin consolidation. | Replaced legacy `'/app/billing/packages'` route entry with `'/app/admin/packages-services'`. | **PASS** (`4/4` + full suite) |
