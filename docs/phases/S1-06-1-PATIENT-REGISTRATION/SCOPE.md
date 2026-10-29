# S1-06.1 — Scope Definition: Real Patient Registration & Clinical Intake

## 1. Mission Statement

Deliver DENTRA V2's first real, end-to-end, Legacy-First clinical operations transaction: **Patient Registration**.

Connect the S1-05 React 19 / Inertia v2 UI and design system primitives to the hardened S1-01 / S1-02 / S1-03 backend clinical domains, executing one complete atomic transaction:
**Authorized receptionist / staff $\rightarrow$ Open Registration Drawer $\rightarrow$ Enter patient intake details $\rightarrow$ Server validation $\rightarrow$ Save AES-256-GCM encrypted patient record $\rightarrow$ Allocate atomic collision-free chart number $\rightarrow$ Assign primary clinic branch $\rightarrow$ Record scrubbed ISO 27001 security audit $\rightarrow$ Display real success confirmation.**

## 2. In-Scope Deliverables

1. **Source & Repository Integrity:**
   - Completed Stage A non-fast-forward merge of `feature/s1-05-frontend-foundation` (`4c82933`) into `sprint0/audit-and-foundation` (`cbab5b2`), producing merge commit `82716a0`.
   - Verified post-merge baseline of 217 passing PHPUnit tests (998 assertions), 7 Vitest tests, and 1 Playwright test.
   - Created dedicated feature branch `feature/s1-06-1-patient-registration` from `82716a0`.
   - Created safe recoverable pre-implementation bundle `/home/zendrick/.gemini/antigravity/brain/6370f918-e7fb-476e-aa60-6c570e76242f/scratch/pre-s1-06.1-20261030.bundle` (mode `0600`).
2. **Schema & Domain Alignment:**
   - Audited actual `patients` and `patient_branch_assignments` table schemas (`dob`, `gender`, `chart_number`, `phone_ciphertext`, `phone_lookup_hmac`, `email_ciphertext`, `email_lookup_hmac`, `emergency_contact_phone_ciphertext`).
   - Audited Legacy V1 intake rules strictly in read-only mode (`staff_create_patient.php`, `staff_edit_patient.php`, `ajax_get_patients.php`, `ajax_get_patient_record.php`).
3. **Form Request & Validation (`StorePatientRequest`):**
   - Fail-closed tenant context and capability authorization (`patients.create`).
   - Validated name components (`first_name`, `middle_name`, `last_name`, `suffix`), date of birth (`dob <= today`), `gender` (`male`, `female`, `other`, `prefer_not_to_say`), phone normalization check via `PhoneNormalizationService` (`09XXXXXXXXX` / `+63XXXXXXXXXX`), optional email with duplicate blind-index HMAC detection (`uq_patients_tenant_email_hmac`), optional address, emergency contact name and normalized emergency contact phone, and `intake_source`.
4. **Domain Action (`RegisterPatientAction`):**
   - Executes inside `DB::transaction()`:
     1. Allocates gap-tolerant, atomic chart number via `ChartNumberService::generate($tenantId)` (`SELECT ... FOR UPDATE` on `tenant_chart_sequences`).
     2. Encrypts phone, email, and emergency contact phone via `PatientCryptoService` (AES-256-GCM envelope) and computes deterministic search HMACs.
     3. Creates immutable `Patient` record.
     4. Establishes primary branch assignment via `PatientBranchAssignment::create()` with `assignment_type = 'primary'`.
     5. Records ISO 27001 / ASVS 5.0 audit event via `SecurityAuditService::logSecurityEvent()` with strictly scrubbed PHI.
5. **Web Controller & Routes:**
   - Route `POST /app/patients` registered under `['auth', 'tenant.context', 'branch.context']` middleware stack.
   - Handled by `PatientRegistrationController::store`, supporting both Inertia web redirects with flash payload and JSON API responses (status 201).
   - Lazily shared session flash in `HandleInertiaRequests` middleware (`registeredPatient`, `success`, `error`).
6. **Frontend Integration (`Patients/RegistryShell.tsx`):**
   - Integrated Inertia v2 `useForm` for reactive registration input and server validation error presentation.
   - Gated allergy and medical-history intake with an explicit **Clinical Governance Policy Locked** badge, ensuring reception staff cannot input unverified clinical SPI before dentist examination.
   - Displayed real `patient-registration-success-banner` upon registration confirming allocated chart number, patient display name, and primary branch assignment.
7. **Comprehensive Verification Battery:**
   - 12 new PHPUnit feature tests in `tests/Feature/Patient/PatientRegistrationTest.php` (total test suite expanded to **229 tests, 1077 assertions, 0 failures**).
   - 2 new Vitest component tests in `resources/js/__tests__/FrontendFoundation.test.tsx` (total **9 passing Vitest tests**).
   - Dedicated Playwright E2E browser test in `tests/e2e/patient-registration.spec.ts` executing end-to-end registration against live containerized server with visual evidence capture (`s1-06-1-registration-success.png`).
   - Zero Composer advisories, zero npm vulnerabilities, and clean Laravel Pint on all 8 modified PHP files.

## 3. Out-of-Scope Boundaries

- **Subsequent Patient Registry Backlog (S1-06.2):** Live patient search, filter pagination, patient profile editing, and patient portal self-service account linking are scheduled for subsequent iterations.
- **Clinical Exam & Odontogram Entry (S1-08):** Medical alerts, contraindications, and chairside dental examination records remain strictly excluded from reception intake.
- **Reference Code Modification:** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) and Xoftware X (`/home/zendrick/projects/Xoftware_X`) remained strictly read-only throughout.
- **Direct Mainline Merging:** `feature/s1-06-1-patient-registration` is preserved independently and will not be merged into `sprint0/audit-and-foundation` without separate authorization.
