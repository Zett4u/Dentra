# S1-06.1 — Phased Implementation & Verification Plan

## 1. Phase Overview

S1-06.1 is structured into two sequential stages:
- **Stage A:** Controlled local merge and post-merge verification of S1-05 (`feature/s1-05-frontend-foundation` $\rightarrow$ `sprint0/audit-and-foundation`).
- **Stage B:** Isolated branch execution of Ticket S1-06.1: Real Patient Registration on `feature/s1-06-1-patient-registration`.

---

## 2. Stage A Execution Workflow

```mermaid
flowchart TD
    A["Verify Pre-Merge Requirements<br/>(4c82933 into cbab5b2)"] --> B["Controlled Local Merge<br/>(Merge Commit: 82716a0)"]
    B --> C["Post-Merge Regression Suite<br/>(217 PHPUnit tests, 7 Vitest, 1 Playwright)"]
    C --> D["Branch Creation: feature/s1-06-1-patient-registration<br/>& Checkpoint Bundle"]
```

1. **Pre-Merge Audit:**
   - Source commit `4c82933` verified on `feature/s1-05-frontend-foundation`.
   - Destination commit `cbab5b2` verified on `sprint0/audit-and-foundation`.
   - Complete feature branch diff inspected; confirmed no unencrypted patient data, credentials, or SQL dumps.
   - Verified that `establishDevSession` helper is hard-blocked with 404 in production or when `app.debug` is false.
2. **Controlled Non-Fast-Forward Merge:**
   - Merged cleanly without conflicts, producing merge commit `82716a0`.
3. **Merged HEAD Verification:**
   - TypeScript check, ESLint, Vitest (7 tests), Vite build, npm audit (0 vulnerabilities), Composer validate/audit (0 advisories).
   - Full PHPUnit regression run on disposable MySQL 8.4 container: 217 passed, 998 assertions, 0 failures.

---

## 3. Stage B Execution Workflow

```mermaid
flowchart TD
    E["Read-Only Legacy V1 Audit<br/>(staff_create_patient.php)"] --> F["V2 Patient & Branch Schema Audit"]
    F --> G["Build FormRequest: StorePatientRequest<br/>(Normalization, HMAC Duplicate Check)"]
    G --> H["Build Domain Action: RegisterPatientAction<br/>(Chart Sequencing, AES-256-GCM, PBA)"]
    H --> I["Build Controller & Routes<br/>(PatientRegistrationController, /app/patients)"]
    I --> J["Inertia Frontend Integration<br/>(useForm, Governance Lock, Success Banner)"]
    J --> K["Verification Suite<br/>(PHPUnit 229 tests, Vitest 9 tests, Playwright E2E)"]
    K --> L["Package Phase Documentation<br/>(10 Flexzone Reports)"]
```

### Milestone Milestones & Gates

1. **Milestone 1 — Schema & Legacy Alignment:**
   - Audit `patients` table schema: Confirm `dob` (not `date_of_birth`), `gender` (not `sex_at_birth`), `chart_number`, `phone_ciphertext`, `phone_lookup_hmac`, `email_ciphertext`, `email_lookup_hmac`, `emergency_contact_name`, `emergency_contact_phone_ciphertext`, and `intake_source`.
   - Audit `patient_branch_assignments` table: Confirm `primary_flag` stored generated column and `uq_pba_patient_one_primary` invariant.
   - Audit `staff_create_patient.php` in Legacy V1 for intake field validations and sanitization.
2. **Milestone 2 — Backend Domain Implementation:**
   - Create `app/Http/Requests/StorePatientRequest.php` with fail-closed authorization, phone normalizer hook, and tenant-scoped email duplicate check.
   - Create `app/Domains/Patient/Actions/RegisterPatientAction.php` orchestrating atomic `DB::transaction()` with chart generation, AES-256-GCM envelope encryption, primary branch assignment, and scrubbed security audit logging.
   - Create `app/Http/Controllers/Web/PatientRegistrationController.php` and register route `POST /app/patients`.
   - Update `HandleInertiaRequests` to lazily share `flash` props without leaking unencrypted PHI to global props.
3. **Milestone 3 — Frontend UI & Inertia v2 Integration:**
   - Update `resources/js/types/inertia.ts` with `RegisteredPatientConfirmation` and `flash` prop definitions.
   - Update `resources/js/Pages/Patients/RegistryShell.tsx` to bind form inputs to Inertia `useForm`.
   - Add explicit Clinical Governance Locked badge to medical history and allergy inputs.
   - Render real `patient-registration-success-banner` upon receiving session flash confirmation.
4. **Milestone 4 — Testing & Quality Gates:**
   - Author 12 feature tests in `tests/Feature/Patient/PatientRegistrationTest.php`.
   - Author 2 Vitest component tests in `resources/js/__tests__/FrontendFoundation.test.tsx`.
   - Author Playwright E2E test in `tests/e2e/patient-registration.spec.ts` capturing screenshot evidence.
   - Run Laravel Pint, `npm audit`, `composer validate`, and full PHPUnit regression suite (229 tests, 1077 assertions).
   - Package all 10 Flexzone reports in `docs/phases/S1-06-1-PATIENT-REGISTRATION/`.
