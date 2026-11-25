# DENTRA V2 — Module 2.4.2 Full PHPUnit Failure Reconciliation

**Document ID:** `docs/testing/DENTRA_MODULE2_4_2_FULL_PHP_FAILURE_RECONCILIATION.md`
**Phase:** Module 2.4.2 — Independent Baseline Reproduction & Legacy Failure Audit
**Baseline Reproduced:** Detached Git Worktree `@ 65bea932a0a6c4f4e816f8250595c2eb3b22de4e` (with `public/build`, `vendor`, `.env` mounted read-only; isolated DB `clinic_v2_phpunit_test`)
**Current Working Tree Run:** `104/113` suites passed, **`885 passed, 10 failed` (`6602` assertions, `208.78s`)**
**Baseline Worktree Run (`65bea93`, 10 files):** **`144 passed, 13 failed` (`955` assertions, `67.74s`)** — Exact match on all **`10`** failures below **plus** the `3` `FlexibleOperationsModeAndAllInOneDoctorTest` failures now fixed in Module 2.4.1.

---

## 1. Empirical Reconciliation Finding

Every single one of the **`10` failures** in the current full `php artisan test` run reproduced **100% identically on the untouched baseline commit `65bea93`** in an isolated Git worktree. **`0` regressions were introduced by Module 2.4 or Module 2.4.1.**

However, **"pre-existing" does not mean automatically harmless**: while 9 of the 10 failures reflect outdated test assertions superseded by newer approved rules/UI or hardcoded past dates, **`DirectLoginAndLogoutTest` (Items #4–#5) and `AppointmentSchedulingTest` / `RealtimeCalendarTest` / `P0ExpiredReadOnly` / `CapabilityResolverTest` highlight real policy/test-suite drift that must be reconciled explicitly under Owner triage in Module 2.5.**

---

## 2. Complete 10-Failure Attribution Table

| # | Test Suite & Method | Baseline (`65bea93`) | Current Working Tree | Exact Assertion / Expected vs. Actual & Root Cause | Classification | Risk | Required Action |
|---|---|---|---|---|---|---|---|
| **1** | `AppointmentLifecycleTest` `test_cancellation_releases_slot_availability` (`line 653`) | **FAIL** (`422` vs `201`) | **FAIL** (`422` vs `201`) | Hardcodes `'appointment_day' => '2026-11-20'`. Relative to current system date `2026-11-25`, booking validates future dates (`422`). | Confirmed pre-existing + Outdated date fixture | **Low** | Update test fixture date to future dynamic date (`now()->addDays(...)`) in Module 2.5. |
| **2** | `AppointmentSchedulingTest` `test_dentist_availability_service_identifies_off_duty_days` (`line 799`) | **FAIL** (`'off_duty'` vs `'branch_closed'`) | **FAIL** (`'off_duty'` vs `'branch_closed'`) | Asserts `reason === 'off_duty'` when querying next Sunday; operating-hours integration now evaluates branch hours first and returns `'branch_closed'`. | Confirmed pre-existing + Outdated test expectation | **Low** | Confirm operating-hours precedence over dentist shift on closed branch days; align test assertion or branch hours setup. |
| **3** | `RealtimeCalendarTest` `test_dentist_lunch_and_working_hours_bounds_enforced` (`line 524`) | **FAIL** (`OUTSIDE_WORKING_HOURS` vs `OUTSIDE_BRANCH_OPERATING_HOURS`) | **FAIL** (`OUTSIDE_WORKING_HOURS` vs `OUTSIDE_BRANCH_OPERATING_HOURS`) | Move to `08:00:00` returns `409 OUTSIDE_BRANCH_OPERATING_HOURS` (`09:00 - 18:00`) before per-dentist working hours check. | Confirmed pre-existing + Outdated test expectation | **Low** | Confirm intentional error-code specialization; align test expectation or configure 08:00 branch open. |
| **4** | `DirectLoginAndLogoutTest` `test_workforce_email_entry_delegates_to_central_and_never_authenticates_locally` (`line 73`) | **FAIL** (`.../xoftware-redirect` vs `http://localhost`) | **FAIL** (`.../xoftware-redirect` vs `http://localhost`) | Posts `'password' => 'SecurePass123!'` for `'doctor@clinic.com'`. Old commit `6262e28` banned local passwords; later `XoftwareOAuthController::directLogin` (`line 138`) & `ClinicWorkforceManagementTest` enabled local password sign-in (`302` redirect home). | Confirmed pre-existing + Policy/test drift | **Med** *(verify invited local password policy vs SSO-only docs)* | Confirm with Owner that local workforce password login (`Scenario I`) intentionally supersedes `6262e28`; update `DirectLoginAndLogoutTest`. |
| **5** | `DirectLoginAndLogoutTest` `test_local_password_is_never_sufficient_for_any_role` (`line 82`) | **FAIL** (`assertGuest()` failed) | **FAIL** (`assertGuest()` failed) | Same cause as #4: `POST /login` with valid seeded password authenticates user cleanly instead of keeping guest. | Confirmed pre-existing + Policy/test drift | **Med** *(same as #4)* | Reconcile test with current `directLogin` local-credential + SSO hybrid policy. |
| **6** | `CapabilityResolverTest` `test_expired_subscription_resolves_read_capabilities_but_denies_write_capabilities` (`line 94`) | **FAIL** (`false` vs `true`) | **FAIL** (`false` vs `true`) | Fixture mocks `TenantEffectiveAccess(EXPIRED, planCode: 'starter', entitlements: ['data_export' => true])` and expects `billing.view === true`. Newer Starter gate denies `billing.*` (`TenantEffectiveAccess::hasFeature`). | Confirmed pre-existing + Outdated fixture (`starter` vs `pro`) | **Low** | Change test fixture `planCode` to `'clinic-pro'` with historical `'clinic_billing'` entitlement (or test expired `pro` separately from `starter`). |
| **7** | `VisitCompletionTest` `test_complete_visit_releases_chair_session_and_marks_ticket_done` (`line 277`) | **FAIL** (`'NO CHARGE'` vs `'UNPAID'`) | **FAIL** (`'NO CHARGE'` vs `'UNPAID'`) | Expects `'payment_status' => 'NO CHARGE'`; opt-in checkout hardening (`INV-20261124-0001` fix) now returns `'UNPAID'` when a visit invoice is finalized with `₱0` paid. | Confirmed pre-existing + Outdated test expectation | **Low** | Update `VisitCompletionTest:277` to `'UNPAID'` (verified rule per `INV-LEG-15` / `Slice4` / `FinancialIntegrityIncidentTest`). |
| **8** | `Stage9NotificationsAndSubscriptionTest` `test_subscription_summary_populated...` (`line 735`) | **FAIL** (`'Trial Plan'` vs `'Trial Plan (Unpaid)'`) | **FAIL** (`'Trial Plan'` vs `'Trial Plan (Unpaid)'`) | Expects `plan_label === 'Trial Plan'`; Module 1 security fix (`ea78045` / `HandleInertiaRequests`) intentionally labels trials `'Trial Plan (Unpaid)'` so trials never appear as paid plans. | Confirmed pre-existing + Outdated test expectation | **Low** | Update assertion in `Stage9NotificationsAndSubscriptionTest:735` to `'Trial Plan (Unpaid)'`. |
| **9** | `ClinicRoleAndCapabilityTest` `test_dentist_cannot_self_verify_credential` (`line 642`) | **FAIL** (`UNAUTHORIZED_CREDENTIALER` vs `DENTIST_CANNOT_SELF_VERIFY`) | **FAIL** (`UNAUTHORIZED_CREDENTIALER` vs `DENTIST_CANNOT_SELF_VERIFY`) | Asserts exact exception string `'DENTIST_CANNOT_SELF_VERIFY'`; `DentistProfile::verify()` now throws `'UNAUTHORIZED_CREDENTIALER'` on self-verify/unauthorized verify (`DentistCredentialGovernanceTest` passes). | Confirmed pre-existing + Outdated exception message assertion | **Low** | Update expected exception message or code regex cleanly in Module 2.5. |
| **10** | `P0ExpiredReadOnlyAndNavigationStabilityTest` `test_navigation_sidebar_modules_remain_identical...` (`line 205`) | **FAIL** (`302` vs `200`) | **FAIL** (`302` vs `200`) | First route in `$routes` is `'/app/foundation'`, which now returns `302` redirect to `'/app/admin'` after admin consolidation (`67d67d5`), breaking `assertOk()`. | Confirmed pre-existing + Outdated route URL | **Low** | Update `'/app/foundation'` -> `'/app/admin'` in `P0ExpiredReadOnlyAndNavigationStabilityTest:185` (preserve test coverage of expired navigation parity). |

---

## 3. Contrast Proof: Module 2.4.1 Fixes Confirmed

| Suite / Test | Baseline (`65bea93`) | Current Working Tree | Conclusion |
|---|---|---|---|
| `FlexibleOperationsModeAndAllInOneDoctorTest` (`lines 223, 376, 617`) | **3 failed (`5/8`)** | **0 failed (`8/8` pass)** | Resolved in Module 2.4.1 without weakening `team_based` or `staff` security boundaries. |
| **Remaining `10` full-suite PHPUnit failures** | **10 failed** | **10 failed (100% identical)** | **100% confirmed pre-existing prior to Module 2.4 & Module 2.4.1.** |
