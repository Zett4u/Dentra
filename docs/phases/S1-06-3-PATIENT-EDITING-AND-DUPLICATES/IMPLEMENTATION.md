# S1-06.3 — Technical Implementation Report

## 1. Executive Summary

- **Feature Branch:** `feature/s1-06-3-patient-editing-duplicates`
- **Base Commit:** `78fd7df` (sprint0/audit-and-foundation baseline with S1-UI-LEGACY-V1-MIRROR)
- **Delivered Capabilities:**
  1. Authorized demographic editing (`PATCH /app/patients/{patient}`).
  2. Optimistic concurrency control using timestamp checks returning HTTP 409 Conflict on stale edits.
  3. Hard duplicate blocking for emails across patients and clinic staff members.
  4. Soft duplicate detection for mobile phones (via HMAC blind index) and Name + DOB matching.
  5. Cryptographically bound duplicate override workflow with mandatory justification.
  6. Reconstructed Legacy V1 Edit Patient Modal (`staff_edit_patient.php` mirror) in React 19 / Inertia v2.
  7. 100% test pass rate across 266 PHPUnit tests, 13 Vitest tests, and 5 Playwright E2E browser tests.

---

## 2. File-by-File Technical Changes

### 2.1 Backend Domain & HTTP Layer

#### 1. `app/Domains/Patient/Services/PatientDuplicateDetector.php` (New File)
- **Namespace:** `App\Domains\Patient\Services`
- **Method `detectDuplicates(int $tenantId, array $data, ?int $excludePatientId = null, ?User $actor = null): ?array`:**
  - **Hard duplicate check 1 (Patient email):** Hashes email using `CryptoService::computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1')` and queries `Patient::where('tenant_id', $tenantId)->where('email_lookup_hmac', $hmac)`. Excludes `$excludePatientId`. If matched, returns `['is_hard_duplicate' => true, 'type' => 'email', 'message' => 'A patient with this email address is already registered in this clinic.']`.
  - **Hard duplicate check 2 (Staff/Doctor email):** Queries `User::where('tenant_id', $tenantId)->where('email_lookup_hmac', $hmac)`. If matched, returns `['is_hard_duplicate' => true, 'type' => 'email', 'message' => 'This email address is reserved by a clinic doctor or staff member.']`.
  - **Soft duplicate check 1 (Phone HMAC):** Hashes normalized phone with `CryptoService::computeLookupHmac($normalizedPhone, 'PHONE_LOOKUP_KEY_V1')` and queries `Patient::where('tenant_id', $tenantId)->where('phone_lookup_hmac', $hmac)`.
  - **Soft duplicate check 2 (Name + DOB):** Queries `Patient::where('tenant_id', $tenantId)->where('first_name', $first)->where('last_name', $last)->where('dob', $dob)`.
  - **Cryptographic Candidate Binding:**
    ```php
    $candidateHash = hash('sha256', sprintf(
        '%d:%d:%s:%s',
        $tenantId,
        $candidate->id,
        $candidate->phone_lookup_hmac ?? '',
        $candidate->dob?->format('Y-m-d') ?? ''
    ));
    ```
  - **Cross-Branch Redaction:** Evaluates whether `$actor` has branch access to the candidate's assigned branch. If unauthorized, redacts `candidate_name` and `candidate_chart` to `[Confidential Patient - Branch Restricted]` to prevent cross-branch reconnaissance.

#### 2. `app/Http/Requests/UpdatePatientRequest.php` (New File)
- **Namespace:** `App\Http\Requests`
- **Authorization & Security Checks (`authorize()`):**
  - Resolves patient via `$this->route('patient')`. Verifies patient exists within `TenantContext::id()`. Returns 404 on tenant mismatch.
  - Checks if user is authenticated and active.
  - Rejects `patient` or `guardian` roles (HTTP 403).
  - Checks `patients.edit` capability via `CapabilityResolver`.
  - Checks branch assignment: if actor is not org admin and not assigned to patient's primary branch, denies with 403.
  - Checks subscription status: if subscription is `EXPIRED`, aborts with 403.
  - Checks immutable parameters: if request contains `id`, `tenant_id`, `chart_number`, `user_id`, or `status`, fails validation.
  - **Optimistic Concurrency Check:**
    ```php
    if ($this->has('updated_at')) {
        $clientUpdatedAt = Carbon::parse($this->input('updated_at'))->toIso8601String();
        $dbUpdatedAt = $patient->updated_at->toIso8601String();
        if ($clientUpdatedAt !== $dbUpdatedAt) {
            abort(409, 'CONCURRENCY_CONFLICT: This patient record has been modified by another staff member. Please refresh the record before saving.');
        }
    }
    ```
- **Validation Rules:**
  - Strict field allowlist: `first_name`, `middle_name`, `last_name`, `suffix`, `dob`, `gender`, `phone`, `email`, `address`, `emergency_contact_name`, `emergency_contact_phone`, `updated_at`.
  - Runs `PatientDuplicateDetector` excluding current patient ID.

#### 3. `app/Domains/Patient/Actions/UpdatePatientAction.php` (New File)
- **Namespace:** `App\Domains\Patient\Actions`
- **Method `execute(Patient $patient, array $data, User $actor, ?string $overrideReason = null): PatientProfileRecord`:**
  - Wraps updates in an atomic database transaction.
  - Checks if `phone`, `email`, or `emergency_contact_phone` changed compared to existing decrypted values. If changed, encrypts using `PatientCryptoService::encryptEnvelope()` and recomputes HMAC blind indexes.
  - Updates demographic fields on the `Patient` model.
  - Emits `patient.updated` security audit log:
    ```php
    $this->securityAudit->logSecurityEvent(
        'patient.updated',
        'Patient demographic record updated',
        $actor,
        [
            'patient_id' => $patient->id,
            'chart_number' => $patient->chart_number,
            'updated_fields' => array_keys($changedData),
        ]
    );
    ```
  - If a duplicate warning was overridden, emits `patient.duplicate_override` audit log.
  - Returns fresh decrypted profile record via `PatientProfileService::getPatientProfile($patient->id, $actor)`.

#### 4. `app/Http/Requests/StorePatientRequest.php` (Updated)
- Added validation for `override_duplicate` (boolean), `duplicate_override_reason` (string, min 5), and `duplicate_candidate_hash` (string, 64 hex chars).
- Runs `PatientDuplicateDetector`. If duplicate detected and override not confirmed or invalid, appends validation error `duplicate` containing candidate metadata.
- Emits `patient.duplicate_warning` security audit log upon detection.

#### 5. `app/Domains/Patient/Actions/RegisterPatientAction.php` (Updated)
- Injected `SecurityAuditService`.
- If `override_duplicate` is present and true, logs `patient.duplicate_override` audit log with sanitized reason and candidate hash.

#### 6. `app/Http/Controllers/Web/PatientDirectoryController.php` (Updated)
- Added `update(UpdatePatientRequest $request, string $patientId, UpdatePatientAction $updateAction)`:
  - Invokes `UpdatePatientAction`.
  - Returns JSON response with `profile` and `message` when called via AJAX/fetch, or redirects with flash when called via Inertia.
- Enforces strict no-cache security headers (`Cache-Control: no-store, no-cache, must-revalidate, private`).

#### 7. `app/Models/User.php` (Updated)
- Added `email` and `phone` to `$fillable`.
- Added `setEmailAttribute` and `setPhoneAttribute` mutators to transparently encrypt envelopes and populate `email_lookup_hmac` and `phone_lookup_hmac` using `CryptoService`.

#### 8. `routes/web.php` (Updated)
- Registered `PATCH /app/patients/{patient}` mapped to `PatientDirectoryController@update` with name `patients.update`.

---

### 2.2 Frontend React & Styling Layer

#### 1. `resources/js/Pages/Patients/RegistryShell.tsx` (Updated)
- **Edit Demographics Button:** Added to Patient Profile Drawer footer, gated by `permissions.canEditPatient`.
- **Edit Patient Modal (`editPatientProfileModal`):**
  - Reconstructed Legacy V1 layout matching `staff_edit_patient.php` and `patient_records_list.php:5980-6060`.
  - Sections:
    1. Personal Details: First Name, Middle Name, Last Name, Suffix.
    2. Contact Information: Email Address, Primary Mobile Phone, Residential Address.
    3. Demographics: Date of Birth, Sex / Gender at Birth.
    4. Emergency Contact: Emergency Contact Name, Emergency Contact Phone.
    5. Clinical Governance Policy notice: explains that medical records, chart numbers, and odontograms are locked and managed under clinical supervision.
- **Optimistic Concurrency Conflict Banner:**
  - Captures HTTP 409 status code.
  - Displays red warning banner with `CONCURRENCY_CONFLICT` badge.
  - Informs user of concurrent modification and advises refreshing.
- **Duplicate Detection & Override Banner in Registration Drawer:**
  - Displays `POTENTIAL_DUPLICATE_PATIENT` warning banner when registration returns duplicate validation error.
  - Shows candidate chart number, masked name, and matched criteria.
  - Provides "I confirm this is a distinct individual" override checkbox.
  - Provides mandatory justification textarea (minimum 5 characters).
- **CSRF Token Handling:** Automatically retrieves CSRF token from `<meta name="csrf-token">` or `XSRF-TOKEN` cookie, passing `X-CSRF-TOKEN` and `X-XSRF-TOKEN` headers.
- **Directory Refresh:** Automatically invokes `router.reload({ only: ['patients'] })` upon successful demographic update to synchronize directory search and table rows.

#### 2. `resources/views/app.blade.php` (Updated)
- Added `<meta name="csrf-token" content="{{ csrf_token() }}">` inside `<head>` to support standard AJAX/fetch operations.

---

## 3. UI Token & Styling Reference Table

| UI Element | Legacy V1 Reference | DENTRA V2 Tailwind Token / Color | Behavior |
| :--- | :--- | :--- | :--- |
| **Modal Header** | `patient_records_list.php:5984` | `bg-[#0e2238] text-white border-b border-[#354a78]` | Displays modal title & icon with close button |
| **Section Dividers** | `staff_edit_patient.php:124` | `border-b border-[#dfe6e8] text-[#122a50] font-semibold text-xs` | Groups form fields logically |
| **Primary Save Button** | `staff_edit_patient.php:310` | `rounded-full bg-[#354a78] hover:bg-[#122a50] text-white font-bold text-xs` | Submits form; shows spinner when submitting |
| **Cancel Button** | `staff_edit_patient.php:315` | `rounded-full border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs` | Closes modal and resets dirty inputs |
| **Clinical Governance Alert** | DENTRA V2 ASVS L2 / DPA 2012 | `bg-amber-50/90 border border-amber-300 text-amber-950 rounded-xl` | Informs user of immutable chart fields |
| **Concurrency Alert** | ASVS 5.0 Concurrency Control | `bg-red-50 border border-red-300 text-red-950 rounded-xl` | Notifies user of stale record overwrite attempt |
| **Duplicate Alert** | DENTRA V2 Patient De-duplication | `bg-amber-50 border border-amber-300 text-amber-950 rounded-xl` | Prompts for confirmation & justification |
