# 06 — Role, Capability & Subscription Entitlement Matrix

**Authorization Authority:** Server-authoritative `CapabilityResolverService` (`app/Domains/Subscription/Services/CapabilityResolverService.php`) + active `TenantMembership` / `BranchMembership` + `EntitlementResolver` (`clinic-pro`, `clinic-starter`, `expired` read-only) + `DentistProfile` verification (`WS1-019`). UI visibility mirrors server enforcement and never serves as the security boundary.

---

## 1. Workforce & User Role Authorization Matrix (Active `clinic-pro` Tenant)

| Workflow / Endpoint | `org_owner` / `admin` / `branch_admin` | `doctor` (Verified `DentistProfile`) | `doctor` (Unverified / Revoked) | `staff` (Reception / Cashier) | `patient` | `platform_operator` (`system`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Patient Directory & Blind Search** (`GET /app/patients`) | Allowed (Org owner bypasses branch for admin views, denied clinical attachment downloads) | Allowed (branch-scoped; sees `My Patients` + shared branch search) | Directory Allowed; clinical actions blocked | Allowed (branch-scoped) | **403 Denied** (self profile only) | **403 Denied** (Zero-PHI plane) |
| **Patient Registration / Edit** (`POST/PATCH /app/patients`) | Allowed | Allowed (branch-scoped) | Allowed if `patients.create` | Allowed (`dental_assistant` configurable via `DELEGABLE_CAPABILITIES`) | **403 Denied** on clinic endpoint | **403 Denied** |
| **Medical Alerts & Allergies** (`PATCH /app/patients/{id}/medical-alerts`) | **Denied (`403`)** unless holding verified `DentistProfile` | **Allowed** (AES-256-GCM encrypted) | **403 Denied** | **403 Denied** (`clinical_records.read_limited` view only) | **403 Denied** | **403 Denied** |
| **Assign Patient to Doctor** (`POST .../assign-doctor`) | Assign any active verified branch doctor | **Self-assign ONLY** (`403` assigning to another doctor) | Branch check / blocked | Assign any active verified branch doctor | **403 Denied** | **403 Denied** |
| **Transfer / Release Doctor** (`POST .../transfer-doctor`, `release-doctor`) | Any assigned branch patient (blocked `409` if in chair / active appts) | **Own patients ONLY** (`403` otherwise; cannot transfer to self) | Own check / blocked | Any assigned branch patient (blocked `409` if in chair / active appts) | **403 Denied** | **403 Denied** |
| **Calendar Create Appointment** (`POST /app/appointments`) | Select any verified doctor in branch | **Locked strictly to Self** (server + UI enforced) | Blocked if unverified | Select any verified doctor in branch | Portal booking only (`appointments.create_portal`) | **403 Denied** |
| **Reception Dashboard & Walk-In** (`/app/staff/dashboard`, `POST /app/queue/tickets`) | Allowed (`org_owner`/`admin`/`branch_admin`) | Denied unless `operational_preset === 'all_in_one'` | Denied | Allowed (`queue.manage`) | **403 Denied** | **403 Denied** |
| **Doctor Command Center (`/app/dcc`)** | **Allowed ONLY if holding verified `DentistProfile` (`403` otherwise)** | Allowed (own queue + branch 3-tier pool; horizontal lookup restricted) | **403 Denied (`DOCTOR_CREDENTIALS_REVOKED`)** | **403 Denied** | **403 Denied** | **403 Denied** |
| **Clinical Workspace & Sign SOAP** (`/app/clinical/encounters/{visit}`) | **Allowed ONLY if holding verified `DentistProfile` (`403` otherwise)** | Allowed (verified active branch clinician) | **403 Denied** on active encounters (historical read allowed) | **403 Denied (`UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS`)** *(see Conflict `GAP-01`)* | **403 Denied** | **403 Denied** |
| **Treatment Ledger Save** (`POST .../ledger`) | Doctor-verified admin: full edit | Full edit on pending rows; `edit_reason` required after completion | Blocked | Backend allows **payment-only** (`Paid`) (`403` on fee/procedure edits), **blocked by Workspace entry gate (`GAP-01`)** | **403 Denied** | **403 Denied** |
| **Clinical Attachments Upload/Stream** (`.../attachments`) | Non-practitioner Org Admin **403 Denied** on confidential media | Full upload (`max 5`), stream (`nosniff`), delete | Read historical / blocked writes | **403 Denied** in `Slice7` test (`ClinicalAttachmentController`) | **403 Denied** | **403 Denied** |
| **Clinic Packages Catalog** (`/app/billing/packages`) | Create, Edit (`applied_cannot_edit` locked if enrolled), Archive | View (`billing.view`) | View | Create/Manage if `billing.write` (Catalog & Enrollment) | **403 Denied** | **403 Denied** |
| **Billing Hub, POS Payment & Void** (`/app/billing*`) | Full POS payment + **Exclusive `Void Invoice`** (`billing.void_invoice`) | View clinical billing (or collect if permitted) | View | Record Payment, Issue/Email/Print Receipt (**`Void Invoice` returns 403**) | View own receipts | **403 Denied** |
| **Follow-Up Center (`/app/follow-ups`)** | Branch/Tenant-wide (`resolveAuthorizedRole`) | **Auto-scoped** to doctor's treated/assigned patients & own branch deliveries | Scoped | Branch-wide (`Bulk Resend`, `Confirm`, `Remind`, `Reschedule`) | Public token confirmation `/confirm-appointment` only | **403 Denied** |

---

## 2. Subscription Tier & Entitlement Gating Matrix

| Entitlement Tier / Tenant State | Patients & Assignments | Calendar & Confirmations | Reception & Queue | DCC / EMR / Odontogram / Workspace | Clinic Billing & Packages | Data Exports (`data.export`) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`clinic-pro` (`active`)** | Full Read/Write | Full Read/Write + Reminders | Full Live Queue + TV Display | Full Clinical Suite | Full Invoicing, POS, Packages, CSV Export | Allowed (`admin`/`org_owner`) |
| **`clinic-starter` (`active`)** | Full Read/Write (`Patients`, `Doctor Assignments`) | Full Read/Write | Basic Reception / Queue where entitled | **403 `PLAN_UPGRADE_REQUIRED` / 404 Gated** (`emr` absent) | **403 `PLAN_UPGRADE_REQUIRED`** (`clinic_billing` absent; Quick View Billing tab shows clean HTTP 200 upgrade prompt) | Allowed (`admin`/`org_owner`) |
| **`expired` (`Read-Only Mode`, e.g. Clinic B)** | Directory & 7-Tab Historical View (**Writes 403 `READ_ONLY_MODE`**) | View calendar & historical Quick View (**Booking/Reschedule/Reminders 403**) | View historical state (**Queue tickets/check-in 403**) | View historical completed visits (**Notes/Ledger/Uploads/Odontogram writes 403**) | View/Print historical invoices & receipts (**Payment/Void/Package/Email 403**) | **Allowed** (Portability continuity guaranteed) |
| **`suspended` / `closed`** | `closed`: **All 403**; `suspended`: Non-export capabilities denied | Denied | Denied | Denied | Denied | `suspended`: Allowed; `closed`: Denied |
