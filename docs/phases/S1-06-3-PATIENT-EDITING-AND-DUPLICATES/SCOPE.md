# S1-06.3 — Scope Definition: Authorized Patient Demographic Editing & Duplicate Patient Protection

## 1. Mission Statement

Deliver DENTRA V2's foundational patient maintenance and data integrity milestone:
**Authorized receptionist opens an existing patient record → edits approved demographic details → validates and saves changes → updated encrypted information is persisted → patient directory and profile refresh correctly → potential duplicate patient registrations are detected and safely handled.**

This milestone builds directly on the merged baseline of S1-06.1 (Real Patient Registration), S1-06.2 (Live Patient Directory & Search), and the approved Legacy V1 Exact Visual Mirror. All UI elements adhere strictly to the established Legacy V1 visual identity (`staff_edit_patient.php` and `patient_records_list.php:5980-6060`).

---

## 2. In-Scope Deliverables

1. **Source & Repository Foundation:**
   - Isolated work strictly on feature branch `feature/s1-06-3-patient-editing-duplicates` branched from mainline `sprint0/audit-and-foundation` at commit `78fd7df`.
   - Read-only integrity strictly preserved for reference projects Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) and Xoftware X (`/home/zendrick/projects/Xoftware_X`).
   - Baseline preservation: 249 PHPUnit tests (1,198 assertions), 11 Vitest tests, 3 Playwright tests.

2. **Domain Service — Patient Duplicate Detection (`PatientDuplicateDetector`):**
   - Tenant-scoped duplicate detection engine covering both hard and soft duplicate criteria:
     - **Hard Duplicate (Blocking):** Email address collision within the same tenant via `email_lookup_hmac`, or collision with staff/doctor user accounts (via `EMAIL_LOOKUP_KEY_V1` lookup HMAC). Hard duplicates strictly prevent submission and cannot be overridden.
     - **Soft Duplicate (Warning & Authorized Override):**
       - Primary mobile phone match within tenant via `phone_lookup_hmac`.
       - Combination match on `first_name` + `last_name` + `dob`.
     - Cross-branch privacy masking: candidate records belonging to branches outside the actor's authorized branches have names and details redacted to prevent cross-branch information harvesting.
     - Cryptographic candidate state binding: computes `sha256(tenant_id:candidate_patient_id:phone_hmac:dob)` to prevent tampering or race conditions during the override flow.

3. **Form Request & Controller for Patient Demographic Editing (`UpdatePatientRequest` & `PatientDirectoryController`):**
   - Explicit field allowlist: `first_name`, `middle_name`, `last_name`, `suffix`, `dob`, `gender`, `phone`, `email`, `address`, `emergency_contact_name`, `emergency_contact_phone`.
   - Strict prohibition of immutable/governed attributes: `id`, `tenant_id`, `chart_number`, `user_id`, `status`.
   - Tenant boundary enforcement (BOLA protection): queries strictly within resolved `tenant_id`; cross-tenant requests fail closed with HTTP 404.
   - Branch boundary enforcement: staff assigned to specific branches cannot edit patients assigned to branches outside their purview (HTTP 403).
   - Role & capability gating: requires `patients.edit` capability. Explicitly rejects `patient` or `guardian` roles from accessing staff update endpoints (HTTP 403).
   - Subscription lifecycle enforcement: write operations blocked when subscription state is `EXPIRED` (HTTP 403).
   - Optimistic concurrency control: compares client-provided `updated_at` against current database timestamp. Returns HTTP 409 Conflict if modified concurrently by another staff member.

4. **Action & Persistence Architecture (`UpdatePatientAction`):**
   - Executes inside an atomic database transaction (`DB::transaction`).
   - Re-encryption minimization: verifies whether decrypted/normalized values of `phone`, `email`, or `emergency_contact_phone` actually changed. Only re-encrypts and re-computes blind HMACs when modified.
   - Updates `Patient` model demographic columns and persists encrypted envelope columns (`phone_encrypted`, `email_encrypted`, `emergency_contact_phone_encrypted`).
   - Emits structured, tamper-evident security audit logs (`patient.updated` and `patient.duplicate_override`) via `SecurityAuditService::logSecurityEvent` with changed attribute keys (zero plaintext PHI).
   - Returns fresh decrypted profile via `PatientProfileService`.

5. **Legacy V1 Exact UI Reconstruction (`RegistryShell.tsx`):**
   - Reconstructs `staff_edit_patient.php` and `patient_records_list.php:5980-6060` modal inside `RegistryShell.tsx`:
     - Personal Details: First Name, Middle Name, Last Name, Suffix.
     - Contact Information: Email Address, Primary Mobile Phone, Residential Address.
     - Demographics: Date of Birth, Sex / Gender at Birth.
     - Emergency Contact: Contact Name, Emergency Phone.
     - Clinical Governance notice: clearly states chart number, clinical notes, and medical records are locked under clinical governance.
   - Optimistic concurrency banner: displays alert with `CONCURRENCY_CONFLICT` badge and reload guidance upon 409 response.
   - Duplicate warning banner on registration: displays `POTENTIAL_DUPLICATE_PATIENT` alert, matched candidate info, override acknowledgment checkbox, and justification textarea (minimum 5 characters).
   - Client-side responsive support: verified across desktop (1440×900, 1366×768), tablet (768×1024), and mobile (390×844).

6. **Comprehensive Test Suite & Quality Gate:**
   - 17 new PHPUnit tests in `tests/Feature/Patient/PatientEditingAndDuplicateTest.php` (total backend suite expanded to **266 passed tests, 1,252 assertions**).
   - 2 new Vitest component tests in `resources/js/__tests__/FrontendFoundation.test.tsx` (total frontend suite **13 passed Vitest tests**).
   - 1 new end-to-end browser test in `tests/e2e/patient-editing-duplicates.spec.ts` (total **5 passed Playwright tests**).
   - 5 visual screenshot artifacts captured:
     - `s1-06-3-patient-edit-modal.png`
     - `s1-06-3-edit-success.png`
     - `s1-06-3-duplicate-warning.png`
     - `s1-06-3-updated-profile.png`
     - `s1-06-3-mobile-editing.png`

---

## 3. Out-of-Scope Boundaries

- **Clinical Charting & Odontogram (S1-07):** Tooth chart status, dental procedures, clinical findings, periodontal charting, and treatment notes remain locked under clinical governance.
- **Appointments & Scheduling (S1-08):** Calendar booking, operatory scheduling, doctor availability, and appointment status changes are excluded.
- **Billing, Invoicing & Payments (S1-09):** Fee schedules, ledger balances, claims, and invoices are excluded.
- **Reference Codebase Alterations:** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) and Xoftware X (`/home/zendrick/projects/Xoftware_X`) remain strictly read-only.
- **Mainline Merging & Remote Push:** All work is committed to `feature/s1-06-3-patient-editing-duplicates`. Mainline merging requires separate user authorization.
