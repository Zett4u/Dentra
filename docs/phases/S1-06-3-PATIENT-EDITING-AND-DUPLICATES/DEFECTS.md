# S1-06.3 — Defects Log and Root Cause Analysis

## 1. Summary of Identified Defects and Remediation

During the development and automated testing of S1-06.3, 8 technical defects were detected, analyzed, and permanently resolved prior to the quality gate sign-off.

---

## 2. Detailed Defect Registry

### Defect 1: Raw Column Query on Encrypted `User` Model
- **Severity:** HIGH
- **Component:** `PatientDuplicateDetector.php`
- **Symptom:** `PDOException: SQLSTATE[42S22]: Column not found: 1054 Unknown column 'email' in 'where clause'`.
- **Root Cause:** In DENTRA V2, the `users` table does not store raw `email` strings; sensitive fields are stored encrypted in `email_ciphertext` with blind index `email_lookup_hmac`. Querying `User::where('email', $email)` caused MySQL syntax error 1054.
- **Resolution:** Updated `PatientDuplicateDetector` to compute the blind index HMAC via `CryptoService::computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1')` and query `User::where('email_lookup_hmac', $hmac)`. Added mutators `setEmailAttribute` and `setPhoneAttribute` to `User.php` for seamless ORM behavior.

### Defect 2: Fail-Closed TenantContext Violation during Sub-Query
- **Severity:** CRITICAL
- **Component:** `PatientDuplicateDetector.php`
- **Symptom:** `RuntimeException: TenantContext is required but has not been resolved. Operation denied (fail-closed) at app/Context/TenantContext.php:39`.
- **Root Cause:** Attempting to eager-load `primaryBranchAssignment.branch` on a candidate `Patient` model triggered `TenantScope::apply()`, which asserts an active `TenantContext`. In unit test scenarios where duplicate detection ran without an explicit HTTP request scope, this triggered fail-closed rejection.
- **Resolution:** Replaced eager loading with an explicit query:
  `PatientBranchAssignment::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('patient_id', $candidate->id)->where('is_primary', true)->first()`, ensuring robust operation across both HTTP and worker/service contexts.

### Defect 3: Swallowing HTTP 409 Exception in Form Request
- **Severity:** HIGH
- **Component:** `UpdatePatientRequest.php`
- **Symptom:** Concurrency test `optimistic_concurrency_conflict_returns_409_when_record_is_stale` returned HTTP 200 instead of HTTP 409.
- **Root Cause:** In `UpdatePatientRequest`, `abort(409, ...)` throws `Symfony\Component\HttpKernel\Exception\HttpException`, which extends `\Exception`. A downstream generic `catch (\Exception $e)` block wrapping date parsing swallowed the `HttpException` and silently ignored the abort.
- **Resolution:** Added an explicit `catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) { throw $e; }` block before any generic exception handler, ensuring the 409 status code propagates cleanly to the HTTP client.

### Defect 4: Obsolete Mock Provider Method in Test Harness
- **Severity:** MEDIUM
- **Component:** `PatientEditingAndDuplicateTest.php`
- **Symptom:** `Error: Call to undefined method MockSubscriptionProvider::setTenantState()`.
- **Root Cause:** The `MockSubscriptionProvider` API was updated in S1-05 to use `setMockOverride((int) $tenantId, new TenantEffectiveAccess(...))` rather than direct state mutation.
- **Resolution:** Updated the test helper method to invoke `MockSubscriptionProvider::setMockOverride()` with `SubscriptionState::EXPIRED`.

### Defect 5: Duplicate Import Statement
- **Severity:** LOW
- **Component:** `StorePatientRequest.php`
- **Symptom:** `Fatal error: Cannot use App\Domains\Patient\Services\PatientDuplicateDetector as PatientDuplicateDetector because the name is already in use`.
- **Root Cause:** A duplicate `use App\Domains\Patient\Services\PatientDuplicateDetector;` statement was present in the imports block.
- **Resolution:** Removed the redundant import statement.

### Defect 6: Invalid Mobile Phone Digit Length in Synthetic Test Seed
- **Severity:** MEDIUM
- **Component:** `tests/e2e/patient-editing-duplicates.spec.ts`
- **Symptom:** Playwright registration failed validation with `Please provide a valid Philippine or international phone number (e.g., 09171234567)`.
- **Root Cause:** The test generated mobile numbers using `0917` + 6-digit timestamp slice + `11`, totaling 12 digits. Valid Philippine mobile format (`09` + 9 digits) strictly requires 11 digits.
- **Resolution:** Adjusted the generator to `0917123${Date.now().toString().slice(-4)}` and `0918987${Date.now().toString().slice(-4)}`, strictly producing valid 11-digit numbers.

### Defect 7: Missing CSRF Token in Blade View for AJAX PATCH
- **Severity:** HIGH
- **Component:** `resources/views/app.blade.php` & `resources/js/Pages/Patients/RegistryShell.tsx`
- **Symptom:** Edit patient submission resulted in `CSRF token mismatch` (HTTP 419).
- **Root Cause:** `resources/views/app.blade.php` did not declare `<meta name="csrf-token">`. While Inertia's `useForm` automatically reads the `XSRF-TOKEN` cookie, direct `fetch()` calls in the modal lacked the meta tag.
- **Resolution:**
  1. Added `<meta name="csrf-token" content="{{ csrf_token() }}">` to `resources/views/app.blade.php`.
  2. Enhanced `handleSaveEditProfile` in `RegistryShell.tsx` to read both `<meta name="csrf-token">` and `document.cookie` `XSRF-TOKEN` fallback, providing robust CSRF authorization.

### Defect 8: TypeScript Strict Mode Type Mismatch on Cookie Regex
- **Severity:** LOW
- **Component:** `resources/js/Pages/Patients/RegistryShell.tsx`
- **Symptom:** `TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'`.
- **Root Cause:** `decodeURIComponent(xsrfMatch[1])` triggered a TypeScript compilation error because array indexing on `RegExpMatchArray` can yield `undefined`.
- **Resolution:** Refactored to `(xsrfMatch && xsrfMatch[1] ? decodeURIComponent(xsrfMatch[1]) : '')`.

---

## 3. Defect Prevention Summary

All 8 defects were detected through the automated test pyramid (Pint, TypeScript compiler, Vitest, PHPUnit, and Playwright) and resolved on the feature branch prior to branch integration.
