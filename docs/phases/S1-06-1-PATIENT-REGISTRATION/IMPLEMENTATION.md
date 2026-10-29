# S1-06.1 — Technical Implementation Details

## 1. Overview

Ticket S1-06.1 implements the complete vertical registration slice for DENTRA V2. It satisfies Section 3.1 (`patients` table), Section 3.2 (`patient_branch_assignments` table), and Section 14 Item 19 (atomic chart sequencing) while bridging the React 19 / Inertia v2 frontend with the Laravel 12 backend.

---

## 2. Architecture & Transaction Flow

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Front-Desk Staff / Receptionist
    participant UI as RegistryShell (React 19 / Inertia v2)
    participant Req as StorePatientRequest
    participant Ctrl as PatientRegistrationController
    participant Act as RegisterPatientAction
    participant Seq as ChartNumberService
    participant Crypto as PatientCryptoService
    participant DB as MySQL 8.4 (patients & PBA)
    participant Audit as SecurityAuditService

    Staff->>UI: Open Drawer, Enter Patient Details, Submit
    UI->>Req: POST /app/patients (FormData)
    Note over Req: Fail-closed auth (patients.create)<br/>E.164 phone normalization check<br/>HMAC-SHA256 duplicate email check
    Req->>Ctrl: store(StorePatientRequest, RegisterPatientAction)
    Ctrl->>Act: execute(data, actor, tenantContext, branchContext)
    rect rgb(240, 248, 255)
        Note over Act,DB: DB::transaction()
        Act->>Seq: generate(tenantId) (SELECT ... FOR UPDATE)
        Seq-->>Act: chart_number (e.g., 2026-00001)
        Act->>Crypto: encryptPhone(phone), encryptEmail(email), encryptEmergencyPhone()
        Crypto-->>Act: AES-256-GCM ciphertexts + HMAC blind indexes
        Act->>DB: Patient::create(demographics + ciphertexts + HMACs)
        Act->>DB: PatientBranchAssignment::create(assignment_type='primary')
        Act->>Audit: logSecurityEvent('patient.registered', scrubbedContext)
    end
    Act-->>Ctrl: Patient (persisted model)
    Ctrl-->>UI: Redirect Back with Session Flash (registeredPatient)
    UI-->>Staff: Display Success Banner with Allocated Chart Number
```

---

## 3. Modified & Created Components

### 3.1 Backend Form Request: [`StorePatientRequest.php`](file:///home/zendrick/projects/Clinic/app/Http/Requests/StorePatientRequest.php)

- **Fail-Closed Authorization:** Enforces active user authentication, active non-closed tenant context, and `patients.create` capability via `CapabilityResolver`.
- **Validation Rules:**
  - `first_name`: Required, max 100 characters, Unicode sanitized (no control chars or unescaped HTML tags).
  - `middle_name`: Nullable, max 100 characters.
  - `last_name`: Required, max 100 characters.
  - `suffix`: Nullable, max 30 characters.
  - `dob`: Required, format `YYYY-MM-DD`, `before_or_equal:today`.
  - `gender`: Required, enum `['male', 'female', 'other', 'prefer_not_to_say']`.
  - `phone`: Required, validated via `PhoneNormalizationService` hook to guarantee valid E.164 canonicalization.
  - `email`: Nullable, valid email format. Hook computes `computeEmailHmac()` and checks for tenant collision against `uq_patients_tenant_email_hmac`.
  - `address`: Nullable, max 1000 characters.
  - `emergency_contact_name`: Nullable, max 200 characters.
  - `emergency_contact_phone`: Nullable, verified normalizable.
  - `intake_source`: Nullable, in `['walk_in', 'referral', 'online_booking', 'repeat', 'other']`.

### 3.2 Domain Action: [`RegisterPatientAction.php`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Actions/RegisterPatientAction.php)

- Orchestrates the atomic database transaction:
  1. **Atomic Chart Allocation:** Invokes `ChartNumberService::generate($tenantId)` which locks the sequence row via `SELECT ... FOR UPDATE` on `tenant_chart_sequences`. Rolls back cleanly on failure without burning sequence numbers.
  2. **Envelope Cryptography:** Invokes `PatientCryptoService::encryptPhone()` and `encryptEmail()` to produce AES-256-GCM envelope JSON blobs (`iv`, `tag`, `ciphertext`) and 64-character deterministic HMAC-SHA256 blind indexes.
  3. **Patient Entity Creation:** Inserts record with immutable `tenant_id` and `chart_number`.
  4. **Primary Branch Association:** Inserts `patient_branch_assignments` record with `assignment_type = 'primary'`, enforced by MySQL generated column `primary_flag`.
  5. **Security Audit:** Calls `SecurityAuditService::logSecurityEvent()` with action `patient.registered`, storing `chart_number`, `branch_id`, and `intake_source` while automatically scrubbing any plaintext PII.

### 3.3 Web Controller & Routes: [`PatientRegistrationController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/PatientRegistrationController.php)

- Web route: `POST /app/patients` registered under `['auth', 'tenant.context', 'branch.context']` in `routes/web.php`.
- Handles both Inertia redirect with session flash (`session('registeredPatient')`) and JSON responses (status 201).
- Middleware [`HandleInertiaRequests.php`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/HandleInertiaRequests.php) updated to lazily expose `flash` props without polluting the global shared Inertia dictionary.

### 3.4 Frontend Registration UI: [`RegistryShell.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Patients/RegistryShell.tsx)

- Integrated Inertia v2 `useForm` hook for complete form lifecycle management (`data`, `setData`, `post`, `processing`, `errors`, `reset`).
- Added responsive input controls for all intake fields.
- Clinical Governance Lock: Explicitly locks Medical Alerts & Allergy entry with an educational policy badge informing staff that chairside SPI documentation is restricted to examining clinicians.
- Renders `patient-registration-success-banner` upon receiving allocated chart confirmation.
