# S1-06.2 — Scope Definition: Live Patient Search, Directory & Read-Only Profile

## 1. Mission Statement

Deliver DENTRA V2's core clinical discovery and demographic inspection capability:
**A receptionist registers a patient, searches for that patient in the actual database using secure indexes, opens the patient profile, and sees only information they are authorized to view.**

Connect the S1-06.1 real patient persistence foundation to:
1. A live database patient directory with multi-modal search (Chart Number exact/prefix, Phone HMAC blind index, Email HMAC blind index, Name prefix).
2. Data minimization with field-level contact masking in list views (`+63 917 *** **42`, `g***@synthetic-demo.local`).
3. An authorized, decrypted, read-only Patient Profile slide-over drawer displaying complete contact information, demographics, primary branch, and branch assignments.
4. Strict fail-closed tenant and branch authorization (`patients.list`, `patients.view`) and ISO 27001 / ASVS 5.0 security audit logging (`patient.viewed`).

---

## 2. In-Scope Deliverables

1. **Source & Repository Integrity:**
   - Completed Stage A non-fast-forward merge of S1-06.1 (`4a61aec`) into `sprint0/audit-and-foundation` (`82716a0`), producing merge commit `d298ebb`.
   - Verified post-merge baseline of 230 passing PHPUnit tests (1,084 assertions), 9 Vitest tests, and 2 Playwright tests.
   - Created dedicated feature branch `feature/s1-06-2-patient-directory` from `d298ebb`.
   - Preserved recoverable pre-implementation bundle `scratch/pre-s1-06.2-20261030.bundle` (mode `0600`, size 1.2MB).
2. **Patient Directory Service (`PatientDirectoryService`):**
   - Scoped strictly to active `tenant_id` and active assigned `branch_id`.
   - Bounded pagination (5–50 records per page, default 15) with deterministic ordering (`last_name ASC, first_name ASC, id ASC`).
   - Multi-modal secure search filter using indexed plaintext columns and HMAC blind indexes:
     - Chart Number exact/prefix (`uq_patients_tenant_chart`).
     - Phone HMAC blind index exact match (`phone_lookup_hmac = computePhoneHmac(query)`).
     - Email HMAC blind index exact match (`email_lookup_hmac = computeEmailHmac(query)`).
     - Name prefix match (`idx_patients_tenant_name` composite index on `tenant_id, last_name, first_name`).
   - Field-level contact masking for safe directory presentation; raw ciphertexts and HMACs are strictly omitted from payloads.
3. **Patient Profile Service (`PatientProfileService`):**
   - Resource-level capability check (`patients.view` / `patient_portal.delegated_view`).
   - Strict fail-closed tenant boundary (404/403 BOLA denial).
   - Strict branch boundary for clinic staff.
   - Decrypts contact PII envelopes (`phone`, `email`, `emergency_contact_phone`) via `PatientCryptoService`.
   - Emits structured `patient.viewed` security audit event via `SecurityAuditService::logSecurityEvent` with scrubbed context (zero plaintext PII/PHI).
   - Returns full demographic payload with primary and secondary branch assignments.
   - Excludes clinical exam records, notes, and odontograms (clinical governance locked).
4. **Web Controller & Routes (`PatientDirectoryController`):**
   - Route `GET /app/patients` -> `PatientDirectoryController::index` (renders `Patients/RegistryShell` with live paginated `patients` prop, or returns JSON if requested).
   - Route `GET /app/patients/{patient}` -> `PatientDirectoryController::show` (returns JSON profile).
   - Route `GET /app/patients-shell` preserved for backward-compatible S1-06.1 regression verification.
   - Enforced non-cacheable headers (`Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`).
5. **Frontend Integration (`Patients/RegistryShell.tsx`):**
   - Replaced synthetic demo data with live paginated server records from `patients` prop.
   - Connected `SearchInput` to debounced server search via Inertia router (`router.get('/app/patients', ...)`).
   - Added working pagination toolbar for bounded page navigation.
   - Connected row click and "Open Drawer" action to fetch and display the real decrypted `PatientProfileRecord`.
   - Connected registration flow: newly registered patient appears in the directory table and can be searched and inspected immediately.
6. **Comprehensive Verification Battery:**
   - 19 new PHPUnit feature tests in `tests/Feature/Patient/PatientDirectoryTest.php` (total suite expanded to **249 passing tests, 1,198 assertions, 0 failures**).
   - 2 new Vitest component tests in `resources/js/__tests__/FrontendFoundation.test.tsx` (total **11 passing Vitest tests, 0 failures**).
   - 3 passing Playwright browser E2E tests in `tests/e2e/patient-directory.spec.ts` capturing real screenshots:
     - [`s1-06-2-patient-directory.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-06-2-PATIENT-DIRECTORY/s1-06-2-patient-directory.png)
     - [`s1-06-2-patient-profile.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-06-2-PATIENT-DIRECTORY/s1-06-2-patient-profile.png)
   - Zero Composer advisories, zero npm vulnerabilities, and clean Laravel Pint formatting on all modified PHP files.

---

## 3. Out-of-Scope Boundaries

- **Patient Editing & Archival (S1-07):** Patient demographic editing, status toggling, and soft-delete archival remain scheduled for future sprint tickets.
- **Odontogram & Clinical Records (S1-08):** Medical history intake, allergy alerts, tooth charting, and clinical notes remain strictly gated under clinical governance.
- **Billing & Ledger Operations (S1-09):** Invoicing, payment capture, and balance calculations are excluded.
- **Reference Code Modification:** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) and Xoftware X (`/home/zendrick/projects/Xoftware_X`) remained strictly read-only throughout.
- **Direct Mainline Merging:** `feature/s1-06-2-patient-directory` is preserved independently and will not be merged into `sprint0/audit-and-foundation` without separate authorization.
