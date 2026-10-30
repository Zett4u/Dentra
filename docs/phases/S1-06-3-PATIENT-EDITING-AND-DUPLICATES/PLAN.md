# S1-06.3 — Technical Implementation Plan

## 1. Architecture Overview

S1-06.3 bridges the real patient registration and live directory features by adding full demographic editing lifecycle management, optimistic concurrency control, and duplicate prevention.

```mermaid
flowchart TD
    subgraph UI["Legacy V1 Mirrored UI (React 19 / Inertia v2)"]
        A[Patient Directory] -->|Click Patient| B[Read-Only Profile Modal]
        B -->|Click Edit Demographics| C[Edit Demographics Modal]
        C -->|Submit PATCH| D[Optimistic Concurrency Check]
        E[Add Patient Registration] -->|Submit POST| F[Live Duplicate Warning Flow]
    end

    subgraph Backend["Laravel 12 Application Tier"]
        D --> G[UpdatePatientRequest]
        G -->|Validation & Policy| H[PatientDuplicateDetector]
        H -->|Pass / Excluded Self| I[UpdatePatientAction]
        I -->|Re-encrypt Changed PII| J[PatientCryptoService]
        I -->|Atomic Transaction| K[(MySQL 8.4 clinic_v2_testing)]
        I -->|Sanitized Event| L[SecurityAuditService]
        F --> M[StorePatientRequest]
        M --> H
        H -->|Conflict Found| N[Return 422 POTENTIAL_DUPLICATE_PATIENT]
        M -->|Override & Reason & Hash| O[RegisterPatientAction]
        O --> K
    end
```

---

## 2. Component Design & Responsibilities

### 2.1 Domain Service: `PatientDuplicateDetector`
- **Class:** `App\Domains\Patient\Services\PatientDuplicateDetector`
- **Responsibilities:**
  - Execute multi-factor duplicate patient checks scoped strictly by tenant.
  - Detect hard duplicate email collisions using blind index HMACs on `patients` (`email_lookup_hmac`) and clinic staff accounts on `users` (`email_lookup_hmac`).
  - Detect soft duplicate phone collisions using normalized `phone_lookup_hmac`.
  - Detect soft duplicate name + birthdate collisions (`first_name`, `last_name`, `dob`).
  - Compute a deterministic SHA-256 state binding hash: `sha256(tenant_id:candidate_patient_id:phone_hmac:dob)`.
  - Evaluate the acting user's branch assignments against candidate patient's branch assignments. If actor lacks access to the candidate's branch, redact candidate demographic details (`[Confidential Patient - Branch Restricted]`) to avoid unauthorized data leakage.

### 2.2 Form Request & Authorization: `UpdatePatientRequest`
- **Class:** `App\Http\Requests\UpdatePatientRequest`
- **Responsibilities:**
  - Locate patient via `patient` route parameter strictly within active `TenantContext::id()`. If not found, abort with HTTP 404 (BOLA defense).
  - Verify actor has `patients.edit` capability via `CapabilityResolver`.
  - Verify actor's role is not `patient` or `guardian` (reject with HTTP 403).
  - Verify actor has branch access to patient's assigned branch.
  - Verify subscription state is not `EXPIRED` (reject with HTTP 403).
  - Enforce field allowlist. Reject prohibited fields (`id`, `tenant_id`, `chart_number`, `user_id`, `status`).
  - Validate demographic field formats (e.g. phone E.164 / PH format, email format, DOB max today).
  - Run `PatientDuplicateDetector` excluding the current patient ID.
  - Perform optimistic concurrency check: verify client `updated_at` matches database `updated_at`. If timestamps diverge, abort with HTTP 409 Conflict.

### 2.3 Domain Action: `UpdatePatientAction`
- **Class:** `App\Domains\Patient\Actions\UpdatePatientAction`
- **Responsibilities:**
  - Run within a database transaction.
  - Compare new normalized phone, email, and emergency phone against current decrypted values.
  - Re-encrypt and compute new HMAC blind indexes only for changed sensitive fields.
  - Update demographic attributes on the `Patient` model.
  - Emit `patient.updated` security audit log with changed field names (no plaintext PII).
  - If a duplicate warning was overridden, emit `patient.duplicate_override` audit log.
  - Return updated, decrypted profile record via `PatientProfileService`.

### 2.4 User Interface: `RegistryShell.tsx`
- **File:** `resources/js/Pages/Patients/RegistryShell.tsx`
- **Responsibilities:**
  - Render "Edit Demographics" button in Patient Profile footer when `permissions.canEditPatient` is true.
  - Render Legacy V1 Edit Patient Profile modal (`staff_edit_patient.php` mirror).
  - Prepopulate form with current decrypted patient details and store initial `updated_at`.
  - Send `PATCH /app/patients/{id}` request with CSRF token and JSON body.
  - Display inline field errors or HTTP 409 Concurrency Conflict banner.
  - On successful update, display success banner, update open drawer details, and refresh directory listing.
  - Render duplicate warning banner in registration drawer when soft duplicate is detected, with override checkbox and justification input.

---

## 3. Execution Phases

1. **Phase 1: Domain Service & Core Business Logic**
   - Implement `PatientDuplicateDetector` with hard email, staff reservation, phone HMAC, and Name+DOB detection.
   - Implement SHA-256 state binding hash and cross-branch masking.
2. **Phase 2: Controller, Requests & Action**
   - Implement `UpdatePatientRequest` with BOLA checks, capability gating, concurrency validation, and allowlist.
   - Implement `UpdatePatientAction` with conditional re-encryption and audit event emission.
   - Update `StorePatientRequest` and `RegisterPatientAction` to handle duplicate override flow.
   - Add `PATCH /app/patients/{patient}` route in `routes/web.php` and controller method in `PatientDirectoryController`.
3. **Phase 3: Automated Feature Testing**
   - Write comprehensive PHPUnit feature test suite in `tests/Feature/Patient/PatientEditingAndDuplicateTest.php` covering all authorization, security, concurrency, duplicate detection, and encryption scenarios.
4. **Phase 4: Frontend Modal Reconstruction & Integration**
   - Build Edit Patient Modal matching Legacy V1 exact layout.
   - Connect duplicate warning banner and override controls to registration modal.
   - Add Vitest component tests in `FrontendFoundation.test.tsx`.
5. **Phase 5: End-to-End Verification & Evidence Capture**
   - Write Playwright E2E test in `tests/e2e/patient-editing-duplicates.spec.ts`.
   - Run browser automation and capture all 5 required visual screenshot artifacts.
   - Execute static analysis, security audits, and code styling verification.
6. **Phase 6: Documentation & Sign-Off**
   - Produce complete 10-file documentation package and deliver final architecture review gate.
