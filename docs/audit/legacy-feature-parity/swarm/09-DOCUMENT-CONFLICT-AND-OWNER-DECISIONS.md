# 09 — Document Conflicts, Security Policy Boundaries & Owner Decisions (Stage 1 Swarm Deliverable)

- **Audit Agent:** `sec-auditor` (Agent 08 — Security & Permission Auditor)
- **Workstream:** WS1 — DENTRA V2 Legacy Feature Parity & Engineering Audit
- **Governance Principle:** **Zero Security Weakening.** Where Legacy V1 User Manuals, Legacy V1 PHP source code (`/home/zendrick/projects/ProjectClinic - Copy`), and DENTRA V2 security architecture (`/home/zendrick/projects/Clinic`) diverge, no resolution may weaken clinician verification (`DentistProfile`), multi-tenant/branch isolation, AES-256-GCM / HMAC cryptography, Zero-PHI public displays, or immutable financial/clinical audit trails.

---

## 1. Summary Matrix of Document & Architectural Conflicts

| Conflict ID | Linked Gap / Finding | Domain | User Manual Specification | Legacy V1 PHP Behavior (`/home/zendrick/projects/ProjectClinic - Copy`) | DENTRA V2 Current Behavior (`/home/zendrick/projects/Clinic`) | Security Boundary Classification |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`CONF-01`** | `GAP-01` / `SEC-FIN-02` | Staff Treatment Ledger `Paid` Collection vs Clinician-Only Workspace | Part 2 Manual pp. 60–61: Staff can edit **only** the `Paid` column in the patient Treatment Ledger; all clinical fields (`Treatment`, `Base Fee`, `Discount`, `Doctor`) are locked for Staff. | `api/treatment_ledger.php:267-406` & `save_ledger_rows.php`: Allows `staff` to update `paid_amount` on existing ledger rows while blocking `staff` from adding/deleting rows or editing clinical columns; logs edits to `ledger_edit_logs`. | `InitializeClinicalEncounterAction.php:60-66` (`WS1-019`) blocks `staff` (`403`) from `/app/clinical/encounters/{visit}`. `RegistryShell.tsx:2351-2380` Patient Profile Tab 4 (`Billing / Ledger`) is read-only. `ClinicalLedgerController::save:161-227` has payment-only backend logic for `staff`, and `/app/billing` provides Front Desk POS collection. | **Hard Security Boundary on `/app/clinical/encounters/{visit}` (`403` for non-dentists must stay); Product/UX Surface Decision on Profile Tab 4 vs `/app/billing`.** |
| **`CONF-02`** | `GAP-05` | Patient Registration `Email` Requiredness vs `Gender` Optionality | Part 1 & Part 2 Manuals: `Email` listed as Required; `Gender` listed as Optional (`Male / Female / Prefer not to say`). | `staff_create_patient.php:204-291`: Server validation requires only `first_name`, `last_name`, `dob`, and `mobile_number`; **both `email` and `gender` are optional** in PHP code. | `StorePatientRequest.php:60, 62` & `RegistryShell.tsx:1568-1622`: `email` is `nullable\|email` (optional); `gender` is `required\|in:male,female,other,prefer_not_to_say`. | **Product / Intake Policy Decision (No cryptographic or RBAC regression in either option).** |
| **`CONF-03`** | `GAP-06` | Patient Release Reason Optional vs Mandatory Governance | Part 1 & Part 2 Manuals: Label reads `Release Reason (Optional)` when releasing a patient from a doctor. | **Role-split in Legacy V1:** `doctor_release_patient.php:89-95` makes `release_reason` **mandatory** for Doctors; `staff_assign_patient.php:121` makes reason **optional** for Staff (defaults to `'Patient Released'`). | `PatientDirectoryController.php:334`, `PatientDoctorAssignmentService.php:427`, & `RegistryShell.tsx:3010`: Enforces `reason` (`required\|string\|min:3`) for **all** roles (`doctor`, `staff`, `admin`, `org_owner`) and logs to `patient_assignment_logs`. | **Clinical Governance Boundary for Doctors (Mandatory reason must be preserved); Owner Policy Decision for Staff/Admin administrative releases.** |
| **`CONF-04`** | Modernization Gate | Zero-PHI Public TV Display & Messenger-First Architecture vs Legacy V1 | Legacy V1 Manual shows patient names on queue display and references SMS reminder tables. | `public_queue.php:1-160` displays full patient names publicly; `confirm_appointment.php:1-160` exposes full patient name and writes `confirm_runtime.log`; legacy DB has empty/dormant `sms_*` tables. | `PublicQueueDisplayController.php` & `PublicDisplay.tsx` enforce **Zero-PHI** (ticket number, position, doctor name only). `PatientAppointmentConfirmationController.php` & `AppointmentTokenService.php` enforce SHA-256 single-use tokens + `patientFirstName` only. `07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md` defines Zero-PHI Meta Messenger templates gated by `06-NEW-ROADMAP-GATE.md`. | **Mandatory Privacy & Security Modernization (Must NOT revert to full-name TV display or raw token logging).** |
| **`CONF-05`** | `EX-01`..`EX-13` | Legacy SQL Historical Data Exceptions (`u954141192_dentrabase.sql`) | Manuals assume clean current-state constraints on all historical records. | Legacy production SQL dump (`65` tables) contains `13` historical anomaly classes (`EX-01`..`EX-13`), including orphan child rows, `0000-00-00` dates, `2` missing attachment files (`EX-09`), and `3` non-E.164 phones (`EX-11`). | `docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md` classifies all `65` tables and `EX-01`..`EX-13` with **₱0.00 financial drift** (`₱217,300.00` gross / `₱5,440.00` discount / `₱211,860.00` net / `₱82,060.00` paid across `67` active ledger rows), quarantining `2` missing attachments (`EX-09`) and encrypting `3` non-E.164 phones (`EX-11`) via fallback AES-256-GCM. | **Data Integrity & Cryptographic Preservation Boundary (Must NOT weaken runtime validation for new writes or silently drop valid historical balances).** |
| **`CONF-06`** | Package Payment Remarks | Package Payment `Remarks` Optional vs Required (`PatientPackageController`) | Staff & Doctor Manuals (pp. 52–53, 59–60): Field label reads `Remarks (Optional)` when recording a package installment payment. | `staff_record_package_payment.php`: Treats payment `remarks` as optional (`nullable`). | `PatientPackageController.php:124`: Validates `remarks` as required during package payment recording. | **Product / UX Validation Decision (Can safely default empty remarks to `'Package installment payment'` for audit completeness without weakening financial security).** |
| **`CONF-07`** | `SEC-CLIN-01` | Staff Clinical Attachment Viewing vs Clinician-Only Medical Media Gate | Staff Manual (pp. 69–70): Shows `Open / Download Original` on visit attachments from a Staff view. | `serve_attachment.php`: Permitted authenticated clinic sessions (including `staff`) to stream visit attachments. | `ClinicalAttachmentController.php:167-174` & `CapabilityResolverService.php:406-410`: Denies `staff` with `403 UNAUTHORIZED_CLINICAL_ACCESS` (and `SEC-CLIN-01` must remove the `org_owner`/`admin`/unverified-`doctor` bypass). | **Hard Clinical Privacy Boundary (Must NOT grant `staff` or non-practitioner admins access to confidential clinical attachments/radiographs; preserve `403`).** |
| **`CONF-08`** | Invoice Void Governance | Admin-Only `Void Invoice` vs Staff Manual Screenshot | Staff Manual (p. 85): Screenshot displays a `Void Invoice` action in a Staff billing view. | Legacy billing scripts lacked strict admin-only reversal separation. | `BillingInvoiceController.php:355-359`: Strictly restricts `voidInvoice` (`void`/`refund`) to `['org_owner', 'admin', 'branch_admin']` (`403` for `staff` and `doctor`), requiring `reason` (`min:5`), `lockForUpdate()`, and `SecurityAuditService` logging. | **Hard Financial Internal-Control Boundary (Must NOT allow `staff` to void or refund invoices; preserve admin-only `voidInvoice` gate).** |
| **`CONF-09`** | `SEC-CLIN-03` | Dual-Hat Owner/Admin Verified Dentist Clinical Standing | Legacy V1 separates `admin` and `doctor` logins, though clinic owners in small practices are often practicing dentists. | Legacy V1 checks `$_SESSION['role'] === 'doctor'`. | `InitializeClinicalEncounterAction.php:60-66` & `ClinicalWorkspaceController.php:334` allow `org_owner`/`admin`/`branch_admin` with a verified `DentistProfile` to open/save encounters, whereas `CapabilityResolverService.php:406-410` and `DoctorCommandCenterController.php:118-123` require `$userRole === 'doctor'`. | **RBAC Consistency Decision (Requires Owner choice while keeping `DentistProfile::isVerified()` and explicit `BranchMembership` mandatory).** |

---

## 2. Deep-Dive Analysis & Non-Weakening Resolution Options

### 2.1 `CONF-01` (`GAP-01` / `SEC-FIN-02`): Staff Payment-Only Ledger Entry vs Clinician-Only Workspace vs Billing Hub POS

#### Evidence Inspected
1. **Legacy V1 User Manual (Part 2, pp. 60–61):** Specifies that Reception/Staff can collect payments directly on a patient's Treatment Ledger by editing **only** the `Paid` column, while `Treatment`, `Base Fee`, `Discount`, and `Doctor` are read-only for Staff.
2. **Legacy V1 PHP Code (`api/treatment_ledger.php:267-406`, `save_ledger_rows.php:1-200`):**
   - Permits `staff` to submit updates to existing ledger rows, strips/ignores any changes to clinical columns (`treatment_rendered`, `base_fee`, `discount`), updates `paid_amount`, and writes an audit entry to `ledger_edit_logs`.
3. **DENTRA V2 Code (`app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php:60-66`, `app/Http/Controllers/Web/ClinicalLedgerController.php:161-255`, `resources/js/Pages/Patients/RegistryShell.tsx:2351-2380`):**
   - `InitializeClinicalEncounterAction.php:60-66` (`WS1-019`) enforces a strict clinician-only gate on `/app/clinical/encounters/{visit}`, aborting with `403 UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS` for `staff`.
   - `ClinicalLedgerController::save` (`POST /app/clinical/encounters/{visit}/ledger`) actually contains payment-only branch logic at lines 201–227 (`if (! $canClinicalWrite && $canCollectPayment)`), blocking new rows, row deletion, and clinical field edits while updating `paid_amount`.
   - However, because `staff` cannot open `/app/clinical/encounters/{visit}` and `RegistryShell.tsx:2351-2380` renders Patient Profile Tab 4 (`Billing / Ledger`) as a read-only table, `staff` currently have no UI surface to edit the `Paid` column on ledger rows (they instead use `/app/billing` Front Desk POS).
   - Furthermore, as documented in `SEC-FIN-02`, `ClinicalLedgerController.php:163-164` checks the non-existent capability `'invoices.collect_payment'` with a raw role fallback `|| in_array($actorRole, ['staff', 'admin', 'org_owner'], true)`, lacks a server-side `paid_amount <= net_fee` check, and does not write to `LedgerEditLog` when payment-only edits occur.

#### Security Boundary
- **Non-Negotiable:** Staff (`receptionist` / `dental_assistant`) and non-practitioner admins must **never** be granted access to the `/app/clinical/encounters/{visit}` clinical workspace (SOAP notes, odontogram, medical alerts, clinical attachments).

#### Non-Weakening Resolution Options for Owner Decision
- **Option A (Recommended for Strict Legacy Manual Parity + Security):**
  1. Keep `/app/clinical/encounters/{visit}` strictly clinician-only (`403` for `staff`).
  2. Enable inline `Paid`-column collection for authorized billing users (`$capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext)`) inside **Patient Profile Modal Tab 4 (`Billing / Ledger`)** in `RegistryShell.tsx:2351-2380`, keeping `Treatment`, `Base Fee`, `Discount`, and `Doctor` locked (`disabled`/`readOnly`).
  3. Fix `ClinicalLedgerController::save` (`SEC-FIN-02`) to check `'billing.process_payment'` (removing `'invoices.collect_payment'` and the raw role-array fallback so `dental_assistant` and revoked overrides are denied), enforce `0 <= paid_amount <= ($base_fee - $discount)`, and record `LedgerEditLog` + `PaymentTransaction` entries.
- **Option B (Modernized POS Consolidation):**
  1. Keep `/app/clinical/encounters/{visit}` strictly clinician-only (`403` for `staff`) and keep Patient Profile Tab 4 read-only.
  2. Formally ratify `/app/billing` (Billing Hub POS) as the sole Staff payment collection surface, and add a "Collect Payment in Billing Hub" shortcut link from Patient Profile Tab 4. (Still remediate `SEC-FIN-02` in `ClinicalLedgerController::save` and `BillingInvoiceController`.)

---

### 2.2 `CONF-02` (`GAP-05`): Patient Registration `Email` Requiredness vs `Gender` Optionality

#### Evidence Inspected
1. **User Manuals (Part 1 & Part 2):** List `Email` as a Required field during patient registration (for transactional appointment/receipt notifications) and `Gender` as Optional (`Male / Female / Prefer not to say`).
2. **Legacy V1 PHP Code (`staff_create_patient.php:204-291`):** Only validates `first_name`, `last_name`, `dob`, and `mobile_number` as required on the server; both `email` and `gender` are optional in PHP execution.
3. **DENTRA V2 Code (`app/Http/Requests/StorePatientRequest.php:60, 62`, `UpdatePatientRequest.php`, `resources/js/Pages/Patients/RegistryShell.tsx:1568-1622`):**
   - `email` is `nullable|email:rfc` (encrypted via `PATIENT_EMAIL_ENC_KEY_V1` + blind index `PATIENT_EMAIL_LOOKUP_KEY_V1` when present).
   - `gender` is `required|in:male,female,other,prefer_not_to_say`.

#### Security Boundary
- Neither option weakens encryption or access control: `PatientCryptoService` gracefully handles `null` or populated emails using AES-256-GCM and HMAC-SHA256 blind indexing.

#### Non-Weakening Resolution Options for Owner Decision
- **Option A (Align with Legacy PHP Runtime & Walk-In Practicality):** Keep `email` optional (`nullable|email`) so walk-in patients without email addresses (or elderly/pediatric patients) can be registered without dummy placeholder emails, and make `gender` optional (`nullable|in:male,female,other,prefer_not_to_say`, defaulting to `prefer_not_to_say` or `null`).
- **Option B (Strict Manual Parity):** Make `email` required in `StorePatientRequest` and `RegistryShell.tsx` and make `gender` optional (`nullable`).

---

### 2.3 `CONF-03` (`GAP-06`): Patient Release Reason Optional vs Mandatory Governance

#### Evidence Inspected
1. **User Manuals (Part 1 & Part 2):** Show the modal field label as `Release Reason (Optional)`.
2. **Legacy V1 PHP Code (`doctor_release_patient.php:89-95` vs `staff_assign_patient.php:121`):**
   - In `doctor_release_patient.php:89-95`, when a **Doctor** releases an assigned patient, the server enforces a **mandatory** release reason.
   - In `staff_assign_patient.php:121`, when **Staff** releases/unassigns a patient, the reason is **optional** and defaults to `'Patient Released'`.
3. **DENTRA V2 Code (`app/Http/Controllers/Web/PatientDirectoryController.php:334`, `app/Domains/Patient/Services/PatientDoctorAssignmentService.php:427`, `resources/js/Pages/Patients/RegistryShell.tsx:3010`):**
   - Validates `reason` as `required|string|min:3|max:500` for **all** actors (`doctor`, `staff`, `admin`, `org_owner`) and records the reason in `patient_assignment_logs`.

#### Security & Clinical Governance Boundary
- **Non-Negotiable:** Clinician-initiated patient releases (`doctor` role) must retain mandatory reason logging (`min:3`) to prevent un-audited clinical handoff or abandonment disputes.

#### Non-Weakening Resolution Options for Owner Decision
- **Option A (Recommended — Keep Mandatory for All Roles):** Retain mandatory `reason` (`min:3`) across all roles in `PatientDirectoryController::releaseDoctor` and `PatientDoctorAssignmentService`, updating the UI/manual label from `(Optional)` to `(Required)` for full auditability.
- **Option B (Match Legacy V1 Role-Split Governance):** Keep `reason` mandatory (`required|string|min:3`) when the actor is a `doctor`, and allow `nullable|string|max:500` (defaulting server-side to `'Administrative release by staff/admin'` in `patient_assignment_logs`) when executed by `staff`, `branch_admin`, `admin`, or `org_owner`.

---

### 2.4 `CONF-04`: Zero-PHI Public TV Queue Display & Messenger-First Architecture

#### Evidence Inspected
1. **Public TV Queue Display:**
   - Legacy V1 `public_queue.php:1-160` rendered full patient names on unauthenticated waiting-room TV screens.
   - DENTRA V2 `PublicQueueDisplayController.php:1-213` and `resources/js/Pages/Queue/PublicDisplay.tsx:1-398` render only queue ticket numbers (`A-001`), queue position, status, and doctor display name (**Zero-PHI**).
2. **Public Appointment Confirmation:**
   - Legacy V1 `confirm_appointment.php:1-160` exposed full patient names on public confirmation links and wrote debug payloads to `confirm_runtime.log`.
   - DENTRA V2 `AppointmentTokenService.php:1-274` and `PatientAppointmentConfirmationController.php:1-327` use 256-bit single-use tokens hashed with SHA-256 (`hash('sha256', $rawToken)`), `min(now+48h, appt_start)` expiry, `lockForUpdate()` atomic consumption, `throttle:20,1`, and expose only `patientFirstName`.
3. **Messenger-First Notification Spec:**
   - `docs/legacy-migration/07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md` (1–177) defines a Zero-PHI Meta Messenger notification architecture (`X-Hub-Signature-256` HMAC verification, PSID opt-in binding, `PhiLeakDetector` enforcement, and `CONFIRMED`/`NEEDS_RESCHEDULE` postbacks), explicitly gated as a post-parity roadmap item under `06-NEW-ROADMAP-GATE.md`.

#### Security Boundary & Recommendation
- **Mandatory Retention of Security Modernization:** Do **not** revert `/display/{tenantSlug}/{branchSlug}` to display patient names, and do **not** weaken SHA-256 single-use confirmation token hashing or `patientFirstName`-only redaction. Keep Messenger integration gated behind `06-NEW-ROADMAP-GATE.md` while preserving transactional Email + SHA-256 confirmation link parity for V2 launch.

---

### 2.5 `CONF-05`: Legacy SQL Historical Data Exceptions (`EX-01`..`EX-13`)

#### Evidence Inspected
- `docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md` (1–136) documents all `65` legacy tables and `13` historical exception classes (`EX-01` through `EX-13`) from `u954141192_dentrabase.sql`:
  - **Financial Integrity (`EX-05`, `EX-06`, `EX-07`):** `67` active treatment ledger rows reconcile with **₱0.00 drift** (`₱217,300.00` Base Fee, `₱5,440.00` Discount, `₱211,860.00` Net Fee, `₱82,060.00` Paid, `₱129,800.00` Balance). Orphan/soft-deleted parent visits and test rows are quarantined in migration exception logs rather than silently mutating balances.
  - **Clinical Media Quarantine (`EX-09`):** `2` legacy `visit_attachments` rows referencing missing disk files are quarantined with explicit metadata flags rather than fabricating broken attachment records or bypassing `ClinicalAttachmentController` storage checks.
  - **Cryptographic Fallback for Non-Standard Phones (`EX-11`):** `3` legacy patient rows with non-E.164 phone strings are encrypted at rest via `CryptoService` (AES-256-GCM) with normalized fallback blind indexes so zero historical PII is stored in plaintext while strict E.164 validation remains enforced for all new/updated V2 intake requests.

#### Security Boundary & Recommendation
- **Ratify `EX-01`..`EX-13` Quarantine & Reconciliation Policy:** Preserve strict validation on all new V2 writes (`StorePatientRequest`, `ClinicalAttachmentController`, `ClinicalLedgerController`) while maintaining read-only historical visibility and AES-256-GCM encryption on migrated legacy records.

---

### 2.6 `CONF-06`: Package Payment `Remarks` Optional vs Required (`PatientPackageController`)

#### Evidence Inspected
- **Manuals (Staff & Doctor pp. 52–53, 59–60) & Legacy V1 (`staff_record_package_payment.php`):** Display `Remarks (Optional)` and allow nullable remarks when recording a package installment payment.
- **DENTRA V2 (`app/Http/Controllers/Web/PatientPackageController.php:124`):** Validates `remarks` as required.

#### Non-Weakening Resolution Options for Owner Decision
- **Option A (Recommended — Manual Parity + Audit Completeness):** Allow `nullable|string|max:500` in `PatientPackageController::recordPayment` (line 124) and default empty remarks server-side to `'Package installment payment'` when persisting the transaction.
- **Option B:** Keep `remarks` required and update the UI label from `(Optional)` to `(Required)`.

---

### 2.7 `CONF-07` (`SEC-CLIN-01`): Staff Clinical Attachment Access vs Clinician-Only Medical Media Gate

#### Evidence Inspected
- **Staff Manual (pp. 69–70) & Legacy V1 (`serve_attachment.php`):** Allowed `staff` accounts to open/download visit attachments.
- **DENTRA V2 (`app/Http/Controllers/Web/ClinicalAttachmentController.php:167-174`, `CapabilityResolverService.php:406-410`, `routes/api.php:104-123`):** Denies `staff` with `403 UNAUTHORIZED_CLINICAL_ACCESS` (and per `SEC-CLIN-01`, must also remove the `|| in_array(..., ['org_owner', 'admin', 'doctor'], true)` fallback so non-practitioner admins and unverified doctors are also denied).

#### Security Boundary & Recommendation
- **Mandatory Clinical Privacy Enforcement:** Do **not** grant `staff` or non-practitioner admins access to clinical attachments/radiographs. Preserve `403` for `staff`, remediate `SEC-CLIN-01` in `ClinicalAttachmentController::show`, and hide attachment open/download links for non-clinicians in the Patient Profile UI.

---

### 2.8 `CONF-08`: Admin-Only `Void Invoice` vs Staff Manual Screenshot

#### Evidence Inspected
- **Staff Manual (p. 85):** Shows a `Void Invoice` button in a Staff billing screenshot.
- **DENTRA V2 (`app/Http/Controllers/Web/BillingInvoiceController.php:355-359`, `resources/js/Pages/Billing/Index.tsx:108`):** Restricts `voidInvoice` strictly to `['org_owner', 'admin', 'branch_admin']` with mandatory `reason` (`min:5`), `lockForUpdate()`, package balance restoration, and `SecurityAuditService` logging.

#### Security Boundary & Recommendation
- **Mandatory Financial Internal Control:** Do **not** allow `staff` or `doctor` roles to void or refund invoices. Preserve the admin-only (`org_owner`, `admin`, `branch_admin`) gate in `BillingInvoiceController::voidInvoice`.

---

### 2.9 `CONF-09` (`SEC-CLIN-03`): Dual-Hat Owner/Admin Verified Dentist Clinical Access

#### Evidence Inspected
- `InitializeClinicalEncounterAction.php:60-66` and `ClinicalWorkspaceController.php:334` allow an `org_owner`, `admin`, or `branch_admin` who holds a verified `DentistProfile` (`$dentistProfile->isVerified()`) to initialize and author clinical encounters.
- `CapabilityResolverService.php:406-410` and `DoctorCommandCenterController.php:118-123` require `$userRole === 'doctor'`, blocking dual-hat owner-dentists from `/app/dcc`, `clinical_records.read`, `clinical_records.write`, and `PATCH /app/patients/{id}/medical-alerts`.

#### Non-Weakening Resolution Options for Owner Decision
- **Option A (Support Dual-Hat Practicing Clinic Owners):** In `CapabilityResolverService.php:407` and `DoctorCommandCenterController.php:118-123`, permit `in_array($userRole, ['doctor', 'org_owner', 'admin', 'branch_admin'], true)` **only when** `$user->isVerifiedDentist($tenantCtx->getTenantId()) === true` **and** `! $branchCtx->isOrgAdminBypass()` (requiring an explicit active `BranchMembership` and a verified, non-expired `DentistProfile`, while preserving the anti-self-verification rule in `DentistProfile`).
- **Option B (Strict Role Separation):** Require practicing clinic owners to hold/switch to a dedicated `doctor` role (or set `InitializeClinicalEncounterAction.php:60-66` and `ClinicalWorkspaceController.php:334` strictly to `$actorRole === 'doctor'`).

---

## 3. Owner Decision Checklist for Stage 2 / Stage 3 Sign-Off

| Decision ID | Conflict Ref | Question for Product / Clinical Owner | Security-Approved Default (If Unspecified) |
| :--- | :--- | :--- | :--- |
| **`DEC-01`** | `CONF-01` (`GAP-01`) | Should Receptionist Staff collect ledger payments inline in **Patient Profile Tab 4 (`Paid` column only)** in addition to `/app/billing` POS, while keeping `/app/clinical/encounters/{visit}` strictly `403` for Staff? | **Option A:** Enable payment-only `Paid` edit in Profile Tab 4 gated by `billing.process_payment` + fix `SEC-FIN-02` in `ClinicalLedgerController::save`; keep `/app/clinical/encounters/{visit}` clinician-only (`403`). |
| **`DEC-02`** | `CONF-02` (`GAP-05`) | In Patient Registration (`StorePatientRequest`), should `Email` remain optional (`nullable`) or become required, and should `Gender` become optional (`nullable`)? | **Option A:** Keep `email` `nullable\|email` (walk-in friendly) and make `gender` `nullable\|in:male,female,other,prefer_not_to_say` to match Legacy V1 PHP runtime (`staff_create_patient.php`). |
| **`DEC-03`** | `CONF-03` (`GAP-06`) | When releasing a patient from a doctor (`PatientDirectoryController::releaseDoctor`), should `Release Reason` remain mandatory (`min:3`) for **all** roles or only for **Doctors** (optional for Staff/Admin)? | **Option A:** Keep `reason` (`required\|string\|min:3`) mandatory for all roles to guarantee a complete `patient_assignment_logs` audit trail. |
| **`DEC-04`** | `CONF-04` | Confirm retention of **Zero-PHI Public TV Queue Display** (`/display/{tenant}/{branch}`) and **SHA-256 Single-Use Confirmation Tokens** (`patientFirstName` only), with Meta Messenger gated under `06-NEW-ROADMAP-GATE.md`? | **Retain Zero-PHI TV Display, SHA-256 single-use tokens, and Roadmap Gate (Mandatory Security Baseline).** |
| **`DEC-05`** | `CONF-05` | Confirm acceptance of the `EX-01`..`EX-13` historical migration quarantine & `₱0.00` financial drift register (`09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`)? | **Ratify `EX-01`..`EX-13` quarantine register with AES-256-GCM fallback encryption and zero runtime validation weakening.** |
| **`DEC-06`** | `CONF-06` | Should Package Payment `Remarks` (`PatientPackageController.php:124`) be optional (`nullable` with default `'Package installment payment'`) to match the Manual `(Optional)` label? | **Option A:** Make `remarks` `nullable\|string\|max:500` and default empty input to `'Package installment payment'`. |
| **`DEC-07`** | `CONF-07` (`SEC-CLIN-01`) | Confirm that clinical attachments (`ClinicalAttachmentController`) remain strictly clinician-only (`403` for `staff` and non-practitioner admins), overriding Staff Manual pp. 69–70? | **Keep strictly clinician-only (`403` for `staff` and non-practitioner admins) and remediate `SEC-CLIN-01` (Mandatory Clinical Privacy Boundary).** |
| **`DEC-08`** | `CONF-08` | Confirm that `Void Invoice` (`BillingInvoiceController::voidInvoice`) remains strictly admin-only (`org_owner`, `admin`, `branch_admin`), overriding Staff Manual p. 85? | **Keep strictly admin-only (`403` for `staff` and `doctor`) (Mandatory Financial Internal Control).** |
| **`DEC-09`** | `CONF-09` (`SEC-CLIN-03`) | Should `org_owner` / `admin` / `branch_admin` users who hold a verified `DentistProfile` and active `BranchMembership` be granted clinical capabilities (`/app/dcc`, `clinical_records.*`), or must clinical access require `role = 'doctor'`? | **Option A:** Allow `in_array($role, ['doctor', 'org_owner', 'admin', 'branch_admin'], true)` when `isVerifiedDentist()` is true and `! isOrgAdminBypass()`, aligning `CapabilityResolverService` with `InitializeClinicalEncounterAction`. |
