# S1-06.3 Merge & Verification — Defects Log and Root Cause Analysis

## 1. Integration Defect Analysis and Resolutions

### Defect 1: Undefined Method `setPhoneNumber` on `User.php`
- **Severity:** HIGH
- **Component:** `app/Models/User.php`
- **Symptom:** `BadMethodCallException: Call to undefined method App\Models\User::setPhoneNumber()`.
- **Root Cause:** `setPhoneAttribute` called `$this->setPhoneNumber($phone)`, but only `getPhoneNumber()` existed on the model.
- **Resolution:** Implemented `setPhoneNumber(string $phone): self` with envelope encryption and blind index calculation using `CryptoService`.

### Defect 2: In-Memory Model Instance Caching in Form Request
- **Severity:** MEDIUM
- **Component:** `app/Http/Requests/UpdatePatientRequest.php`
- **Symptom:** `getTargetPatient()` returned the in-memory `$patientParam` instance without re-querying MySQL, missing timestamp modifications applied by concurrent workers.
- **Root Cause:** Route model binding cached the model instance before the request validation hook ran.
- **Resolution:** Updated `getTargetPatient()` to resolve `$id = $patientParam instanceof Patient ? $patientParam->id : $patientParam` and always load a fresh instance via `Patient::withoutGlobalScopes()->where('id', $id)->firstOrFail()`.

### Defect 3: Microsecond Truncation in MySQL 1-Second Timestamp Resolution
- **Severity:** CRITICAL
- **Component:** `app/Domains/Patient/Actions/UpdatePatientAction.php`
- **Symptom:** Rapid successive updates within the same second boundary had identical `updated_at` values in MySQL due to second truncation, allowing stale second edits to pass optimistic concurrency checks.
- **Root Cause:** Carbon comparisons in PHP evaluate microseconds, but MySQL's `datetime` column only stores seconds (`Y-m-d H:i:s`). Carbon evaluated `$now > $patient->updated_at` (different by microseconds), but MySQL persisted the identical second.
- **Resolution:** Explicitly normalized timestamps to second resolution (`startOfSecond()`), advanced the timestamp by 1 second if equal, and executed direct database updates within the locked transaction.

### Defect 4: Unsynced Duplicate Candidate Hash in Client Form State
- **Severity:** MEDIUM
- **Component:** `resources/js/Pages/Patients/RegistryShell.tsx`
- **Symptom:** Submitting duplicate override failed with `Duplicate candidate state has changed` because the client form submitted an empty `duplicate_candidate_hash`.
- **Root Cause:** The server-provided candidate hash in validation errors was not bound to the client form state.
- **Resolution:** Added a `useEffect` hook in `RegistryShell.tsx` to automatically populate `duplicate_candidate_hash` from incoming validation error props.

### Defect 5: Static Patient Name in E2E Registration Test
- **Severity:** LOW
- **Component:** `tests/e2e/patient-registration.spec.ts`
- **Symptom:** Patient registration test failed with `POTENTIAL_DUPLICATE_PATIENT` because the synthetic name `Gabriel Bautista` was static and matched a record from a prior test.
- **Root Cause:** Soft duplicate detection now correctly identifies matching first name, last name, and date of birth.
- **Resolution:** Appended `uniqueSuffix` to the last name in `patient-registration.spec.ts`.
