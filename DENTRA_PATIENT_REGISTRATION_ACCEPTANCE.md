# DENTRA V2 — PATIENT REGISTRATION & CLINICAL WORKFLOW ACCEPTANCE REPORT
**Workstream**: WS1 — DENTRA V2 Clinic Repository (`/home/zendrick/projects/Clinic`)  
**Directive**: Patient Registration & Tenant Isolation Directive  
**Date**: 2026-11-06  
**Status**: **DONE (Core Clinic-Owned Patient Registration & End-to-End Clinical Linkage Verified)**

---

## 1. Executive Summary & Core Business Rule

DENTRA V2 is a multi-tenant dental practice management SaaS serving independent, competing dental clinic businesses. Each clinic owns and manages its own patient relationships and clinical records.

- **Non-Marketplace Guarantee**: DENTRA V2 never operates as a public clinic directory, referral marketplace, clinic ranking engine, or cross-clinic patient directory.
- **Strict Identity Separation**: Three completely distinct onboarding and identity processes are enforced in code and database schema:

| Identity / Account Process | Authoritative System | Target Tables | Online Account Required? | Access Scope |
|---|---|---|---|---|
| **A. Clinic Business Onboarding** | Xoftware X Central (WS2) → Provisioned to DENTRA | `tenants`, `branches`, `tenant_subscriptions` | Yes (Clinic Owner in Central) | Clinic organization & subscribed entitlements |
| **B. Clinic Workforce Onboarding** | Xoftware X Central OIDC/SSO + MFA | `users`, `tenant_memberships`, `branch_memberships`, `dentist_profiles` | Yes (Central Workforce Identity + MFA) | Role- & branch-scoped clinical/admin operations |
| **C. Public / Walk-In Patient Registration** | DENTRA V2 Clinic Tenant (Reception, Doctor, or Admin) | `patients`, `patient_branch_assignments` | **NO** (`patients.user_id` is nullable and defaults to `null`) | Owned exclusively by the registering clinic (`tenant_id`) and assigned branch (`branch_id`) |

---

## 2. Retained & Completed Patient Registration Functionality

### 2.1 Intake Fields & Validation (`StorePatientRequest` & `RegisterPatientAction`)
- **Required Demographic Fields**:
  - `first_name`, `last_name` (Unicode letter/mark validation)
  - `phone` (normalized to E.164 `+639XXXXXXXXX` via `PhoneNormalizer`)
  - `dob` (Date of birth, validated `before_or_equal:today` and `after:1900-01-01`; computes `is_pediatric` when age `< 18`)
  - `gender` (`male`, `female`, `other`, `prefer_not_to_say`)
- **Optional Fields**:
  - `middle_name`, `suffix`
  - `email` (**strictly optional / nullable** — walk-in, elderly, and pediatric patients without email addresses register cleanly without error)
  - `address`
  - `emergency_contact_name`, `emergency_contact_phone`
  - `intake_source` (`walk_in`, `referral`, `online_booking`, `repeat`, `other`)
  - `override_duplicate`, `duplicate_override_reason`
- **Prohibited Client Inputs**:
  - `tenant_id`, `chart_number`, `user_id`, and `status` are strictly prohibited in client payloads (`StorePatientRequest`, `UpdatePatientRequest`) and derived exclusively from server-side `TenantContext` and atomic sequence generators.

### 2.2 Cryptographic PII Protection & Blind Indexing (`PatientCryptoService`)
- **AES-256-GCM Authenticated Encryption**:
  - `phone_ciphertext`, `email_ciphertext`, and `emergency_contact_phone_ciphertext` are encrypted at rest using distinct 32-byte key-id envelopes.
- **Deterministic HMAC-SHA256 Blind Indexes**:
  - `phone_lookup_hmac` and `email_lookup_hmac` enable O(1) indexed search and duplicate detection within a clinic tenant (`idx_patients_tenant_phone_hmac`, `uq_patients_tenant_email_hmac`) without exposing plaintext PII or performing full-table scans.
- **Directory Contact Masking (`PatientDirectoryService`)**:
  - Paginated list views mask phone (`+63 917 *** **67`) and email (`c***@patient.local`), while full decrypted contact details are revealed only inside the authorized `GET /app/patients/{patient}` profile view (`patient.viewed` security audit event emitted).

### 2.3 Tenant-Scoped Duplicate Detection & Override Governance (`PatientDuplicateDetector`)
- **Hard Email Conflict (Same Clinic Only)**:
  - Duplicate email within the same `tenant_id` is blocked (`DUPLICATE_PATIENT_EMAIL`).
  - Identical email in a different competing clinic (`tenant_id` B) is **never** flagged or blocked.
- **Soft Duplicate Warning & Audited Override (Same Clinic Only)**:
  - Matching phone or matching normalized `first_name + last_name + dob` within the same `tenant_id` triggers `POTENTIAL_DUPLICATE_PATIENT`.
  - If the matching candidate belongs to another branch within the same clinic that the current receptionist is not assigned to, candidate details are redacted as `REDACTED (Restricted Branch)`.
  - Authorized staff can confirm a distinct patient (e.g., family member sharing a mobile number) by checking `override_duplicate` and supplying `duplicate_override_reason`, which emits a PHI-scrubbed `patient.duplicate_override` security audit log.

---

## 3. End-to-End Clinical Workflow Connections Verified

Patient records created in the Patient Registry (`/app/patients`) connect directly to all downstream clinical and financial modules:

1. **Patient Directory & Profile Modal (`resources/js/Pages/Patients/RegistryShell.tsx`, `PatientProfileService.php`)**:
   - **Registration Banner Quick-Actions**: Immediately after registering a patient, staff can click **Book Appointment** (`/app/calendar?patient_id={id}`) or **Admit Walk-In** (`/app/staff/dashboard?patient_id={id}`).
   - **Directory Row Actions**: Each live patient row provides **Patient Record** (opens 4-tab profile modal), **Workspace** (jumps to `/app/clinical/encounters/{latest_visit_id}` or the Clinical Chart tab), and **Appt.** (jumps to `/app/calendar?patient_id={id}`).
   - **4-Tab Patient Profile Modal**:
     - **Demographics**: Decrypted contact details, primary branch, emergency contact, and `Edit Demographics` modal with optimistic concurrency (`409 CONCURRENCY_CONFLICT`).
     - **Appointments (S1-08)**: Lists the patient's appointments in this clinic with direct buttons to **Book Appointment** or **Admit Walk-In**.
     - **Clinical Chart (S1-07)**: Lists chairside `PatientVisit` encounters (with **Open Clinical Workspace** links), active **Odontogram** findings (`FDI #tooth_number`), and the **Digital Index Card** treatment ledger table (`V2 Clinical Ledger` provenance).
     - **Billing & Ledger**: Displays Total Billed, Total Paid, Balance Due, and itemized `Invoice` records with links to `/app/billing/invoices/{id}`.
2. **Appointments & Walk-In Queue (`AppointmentCalendarController`, `StaffDashboardController`, `CheckInQueueTicketAction`)**:
   - `?patient_id=` query parameter pre-selects the patient in both the Reception Walk-In widget (`/app/staff/dashboard`) and the Appointment Calendar booking modal (`/app/calendar`).
   - Patient dropdown options and queue check-ins are strictly filtered by `tenant_id` and active `branch_id` (unless the actor holds `isOrgAdminBypass`).
3. **Doctor Command Center (DCC) & Clinical Encounter Workspace (`DoctorCommandCenterController`, `ClinicalWorkspaceController`, `ClinicalOdontogramController`, `ClinicalLedgerController`, `BillingInvoiceController`)**:
   - Calling a patient from DCC initializes `PatientVisit` (`/app/clinical/encounters/{visit}`).
   - Doctors record SOAP notes, interactive 32-tooth FDI Odontogram conditions, and Digital Index Card treatment rows (`visit_treatment_ledgers`).
   - Compiling an invoice (`POST /app/billing/visits/{visit}/invoice`) and recording partial or full payments (`POST /app/billing/invoices/{invoice}/payments`) updates both the encounter and the patient profile's Billing & Ledger tab.

---

## 4. Acceptance Scenarios Verified

| Scenario | Description | Automated Test & Browser Verification | Status |
|---|---|---|---|
| **Scenario A** | Clinic A staff registers patient → schedules appointment & queue check-in → Clinic A doctor opens encounter, records SOAP notes, updates Odontogram (`#46`), records Digital Index Card rows (`₱2,500` gross, `₱300` discount, `₱2,200` net, `₱1,000` paid, `₱1,200` balance), compiles invoice, and verifies full history in Patient Profile | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_a_clinic_owned_patient_registration_and_complete_clinical_lifecycle` + Playwright E2E | **DONE** |
| **Scenario B** | Clinic B staff/doctor attempts to view, edit, schedule, queue, or bill Clinic A's patient (including forged `?tenant_id=` and `X-Tenant-Id`), plus cross-branch staff denial within Clinic A | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b_cross_clinic_and_cross_branch_access_strictly_denied` | **DONE** |
| **Scenario C** | Same real-world person (identical name, phone, and email) registers at both competing Clinic A and Clinic B → both succeed independently with zero cross-clinic duplicate warning or record merging | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_c_same_person_in_two_competing_clinics_is_independently_isolated` | **DONE** |
| **Scenario D** | Walk-in patient registered without an email address (`email: null`) and without any online/portal account (`user_id: null`) completes walk-in queue, encounter, Digital Index Card, and cash billing end-to-end | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_d_walk_in_patient_without_email_or_portal_account_works_end_to_end` | **DONE** |
| **Scenario E** | Clinic workforce `BranchMembership`, `TenantMembership`, or `User` status is revoked/suspended mid-session → immediate `403` (`BRANCH_ACCESS_DENIED`, `TENANT_MEMBERSHIP_REQUIRED`, `USER_ACCOUNT_INACTIVE`) on protected routes | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_e_revoked_workforce_membership_immediately_blocks_clinic_operations` | **DONE** |

