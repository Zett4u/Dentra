# S1-06.1 — Test Verification Report

## 1. Executive Summary

- **PHPUnit Regression Suite:** **`229` passing tests, `1077` assertions, `0` failures** (up from `217` tests / `998` assertions in S1-05).
- **Execution Time:** `41.67s` on disposable MySQL 8.4 container (`dentra-s0-mysql`, `clinic_v2_testing`, non-root user `dentra_tester`) and Redis 7 container (`dentra-s0-redis`).
- **Vitest Suite:** **`9` passing component tests, `0` failures** (up from `7` tests).
- **Playwright Browser Tests:** **`2` passing end-to-end tests** in real headless Chromium (`156.0.8078.4`) against live server (`http://127.0.0.1:8095`).
- **Dependency & Security Audits:**
  - `composer validate --strict`: Exit code `0` (`./composer.json is valid`).
  - `composer audit --no-interaction`: Exit code `0` (`0` security vulnerability advisories).
  - `npm audit`: Exit code `0` (`found 0 vulnerabilities`).
- **Code Style (Laravel Pint):**
  - Changed PHP files: **`PASS` (`8` files inspected, `0` style issues)**.
  - Full repository Pint check: Reported separately (`251` files, `65` pre-existing legacy issues from Sprint 0 untouched).

---

## 2. Test Execution Matrix

| Test Layer | Test Target | Exit Code | Result Summary |
| :--- | :--- | :--- | :--- |
| **PHPUnit Feature** | `tests/Feature/Patient/PatientRegistrationTest.php` | `0` | **`12` passed (`79` assertions)** in `12.06s` |
| **PHPUnit Frontend** | `tests/Feature/Frontend/FrontendFoundationTest.php` | `0` | **`7` passed (`35` assertions)** |
| **PHPUnit Full Suite** | `tests/` (Full Project Regression) | `0` | **`229` passed (`1077` assertions)** in `41.67s` |
| **Vitest Component** | `resources/js/__tests__/FrontendFoundation.test.tsx` | `0` | **`9` passed (`9`)** in `1.85s` |
| **Playwright E2E** | `tests/e2e/patient-registration.spec.ts` | `0` | **`1` passed (`1`)** in `6.1s` |
| **Playwright E2E** | `tests/e2e/frontend-foundation.spec.ts` | `0` | **`1` passed (`1`)** in `5.1s` |
| **TypeScript Typecheck** | `npm run typecheck` (`tsc --noEmit`) | `0` | **`0` type errors** |
| **ESLint Check** | `npm run lint` (`eslint resources/js`) | `0` | **`0` errors, `0` warnings** |
| **Production Build** | `npm run build` (`vite build`) | `0` | **`792` modules transformed**, bundles emitted |
| **Pint (Changed Files)** | `php vendor/bin/pint --test <8 files>` | `0` | **`PASS` (`8` files)** |

---

## 3. Dedicated S1-06.1 Feature Tests Detail

The 12 test cases implemented in [`tests/Feature/Patient/PatientRegistrationTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Patient/PatientRegistrationTest.php):

1. `test_authorized_staff_can_register_new_patient_with_valid_details_and_allocate_chart_number`:
   - Validates reception staff registration workflow.
   - Asserts encrypted `phone_ciphertext` and `email_ciphertext` with valid AES-256-GCM envelope structure (`iv`, `tag`, `ciphertext`).
   - Asserts deterministic HMAC-SHA256 blind indexes `phone_lookup_hmac` and `email_lookup_hmac`.
   - Asserts emergency contact phone encrypted envelope.
   - Asserts sequential gap-tolerant chart number generated matching year format (`2026-00001`).
   - Asserts primary branch assignment created in `patient_branch_assignments` table with `assignment_type = 'primary'`.
2. `test_patient_registration_emits_security_audit_log_without_plaintext_phi`:
   - Spies on `Log::info()` and verifies `[SECURITY_AUDIT]` structured JSON payload.
   - Asserts `action: 'patient.registered'`, `tenant_id`, `actor_id`, and `chart_number`.
   - Asserts `first_name`, `last_name`, `phone`, and `email` are completely scrubbed from context.
3. `test_duplicate_email_within_same_tenant_fails_validation`:
   - Verifies duplicate email within the same tenant fails validation with session error on `email`.
4. `test_duplicate_email_in_different_tenants_succeeds_under_tenant_isolation`:
   - Verifies that two different tenants can register patients with the identical email address without collision, respecting the `['tenant_id', 'email_lookup_hmac']` unique index.
5. `test_unauthorized_user_roles_cannot_register_patients`:
   - Verifies that users with role `patient` or without `patients.create` capability are denied with 403 Forbidden.
6. `test_unauthenticated_request_is_redirected_to_login`:
   - Verifies unauthenticated POST to `/app/patients` redirects to `/login`.
7. `test_tenant_without_active_subscription_cannot_register_patient`:
   - Overrides tenant subscription state to `EXPIRED` via `MockSubscriptionProvider::setMockOverride()`.
   - Verifies request fails closed with 403 Forbidden.
8. `test_validation_rejects_missing_required_fields`:
   - Verifies validation errors for `first_name`, `last_name`, `dob`, `gender`, and `phone`.
9. `test_validation_rejects_future_date_of_birth`:
   - Verifies validation error when `dob` is set in the future.
10. `test_validation_rejects_invalid_phone_format`:
    - Verifies validation error when `phone` cannot be normalized to valid E.164.
11. `test_json_api_request_returns_201_with_sanitized_patient_resource`:
    - Verifies `Accept: application/json` returns 201 Created with sanitized patient resource.
12. `test_transaction_rollback_preserves_chart_sequence_and_leaves_zero_orphaned_records`:
    - Forces a transaction abort mid-execution.
    - Verifies that no orphaned patient record is committed.
    - Verifies that the atomic chart number sequence is rolled back without leaking numbers.

---

## 4. Visual Evidence Artifacts

The following visual artifacts were generated by Playwright during live browser execution:
- [`s1-06-1-registration-success.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-06-1-PATIENT-REGISTRATION/s1-06-1-registration-success.png) — Real browser screenshot confirming patient registration drawer submission, success banner, allocated chart number, and zero token storage.
- [`s1-05-foundation-poc.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-05-FRONTEND-FOUNDATION/s1-05-foundation-poc.png) — Foundation proof-of-concept visual evidence.
- [`s1-05-patient-registry-shell.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-05-FRONTEND-FOUNDATION/s1-05-patient-registry-shell.png) — Initial UI shell demonstration.
