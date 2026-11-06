# DENTRA V2 — DOCTOR, STAFF, BRANCH & PERMISSION MATRIX

**Date:** 2026-11-06  
**Repository:** `/home/zendrick/projects/Clinic` (WS1 — Clinic Repository)  
**Identity Authority:** Xoftware X Central OIDC/PKCE (`xoftware_org_id` immutable UUID binding)  
**Clinical & Branch Authority:** DENTRA V2 [`CapabilityResolverService`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php), [`TenantMembership`](file:///home/zendrick/projects/Clinic/app/Models/TenantMembership.php), [`BranchMembership`](file:///home/zendrick/projects/Clinic/app/Models/BranchMembership.php), [`DentistProfile`](file:///home/zendrick/projects/Clinic/app/Models/DentistProfile.php)

---

## 1. Core Separation of Concerns

1. **Xoftware X Central Identity vs. DENTRA Local Clinical Standing:**
   - Central owns authentication, password/credential security, MFA, session security, and organization membership (`xoftware_org_id`).
   - DENTRA owns local administrative role (`org_owner`, `admin`, `branch_admin`, `doctor`, `staff`), support staff sub-category (`receptionist`, `dental_assistant`, `administrative_staff`, `clinic_manager`), branch assignments (`BranchMembership`), doctor PRC credential verification (`DentistProfile`), and per-member delegable capability overrides (`capability_overrides`).
2. **Non-Negotiable Clinical Governance Invariants:**
   - **Organization ownership (`org_owner`) or administrative standing (`admin`) NEVER automatically grants dentist/clinical signing privileges.**
   - **OIDC claims (`clinical_role` or `role = doctor`) NEVER auto-verify a dentist or invent a fake PRC license number.** Every new doctor begins in `verification_status = 'unverified'` (`can_prescribe = false`, `can_supervise = false`) until an authorized Clinic Owner or Clinic Administrator explicitly reviews their PRC license and verifies them (`POST /app/foundation/dentists/{userId}/verify`).
   - **A doctor can NEVER self-verify (`DENTIST_CANNOT_SELF_VERIFY`) or self-edit their own PRC credentials (`CLINICIAN_CANNOT_SELF_APPROVE_CREDENTIALS`).**
   - **Non-dentists can NEVER be delegated clinical capabilities (`clinical_records.write`, `clinical.odontogram.write`, `prescriptions.create`).**

---

## 2. Authoritative 14-Category Permission Matrix

| # | Operational / Clinical Category | Capability Key(s) | Clinic Owner (`org_owner`) | Clinic Admin (`admin`) | Branch Manager (`branch_admin`) | Doctor — Verified PRC (`doctor`) | Doctor — Unverified (`doctor`) | Receptionist (`staff`) | Dental Assistant (`staff`) | Admin / Billing Staff (`staff`) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | **Patient Registration & Demographics** | `patients.list`, `patients.view`, `patients.create`, `patients.edit` | Full (All Branches) | Full (All Branches) | Assigned Branches | Assigned Branches | View Only (`patients.list`, `patients.view`) | Assigned Branches | View Only (Create/Edit Delegable) | Assigned Branches |
| 2 | **Appointment Scheduling & Reschedule** | `appointments.view`, `appointments.manage` | Full (All Branches) | Full (All Branches) | Assigned Branches | Assigned Branches | View Only | Assigned Branches | View Only (Delegable) | Assigned Branches |
| 3 | **Follow-Up Center & Recall Emails** | `appointments.manage`, `patients.view` | Full (All Branches) | Full (All Branches) | Assigned Branches | Create & Send (Assigned Branches) | Denied | Assigned Branches | View Only | Assigned Branches |
| 4 | **Live Queue & Walk-In Intake** | `queue.view`, `queue.manage` | Full (All Branches) | Full (All Branches) | Assigned Branches | Call Next, Chair & Complete | Denied | Branch Intake & Triage | Assist Queue | View Only (Delegable) |
| 5 | **Doctor Command Center (DCC)** | `clinical_records.read`, `clinical_records.write` | Denied *(unless also Verified Doctor)* | Denied *(unless also Verified Doctor)* | Denied | **Full Clinical Workspace** | Restricted Banner (Pending PRC) | Denied | Denied | Denied |
| 6 | **Odontogram & 5-Surface Charting** | `clinical.odontogram.read`, `clinical.odontogram.write` | Read-Only *(unless Verified Doctor)* | Read-Only *(unless Verified Doctor)* | Denied | **Full Charting & Conditions** | Denied (`403`) | Denied | Read-Limited | Denied |
| 7 | **Digital Index Card & Treatment Notes** | `clinical_records.read`, `clinical_records.write`, `clinical_records.read_limited` | Read-Limited | Read-Limited | Read-Limited | **Full Author, Sign & Amend** | Denied (`403`) | Read-Limited (Medical Alerts) | Read-Limited | Denied (Delegable Read-Limited) |
| 8 | **Clinical Encounter Sign-Off & Prescribing** | `clinical_records.write`, `prescriptions.create` | **Never Auto-Granted** | **Never Auto-Granted** | **Never** | **Verified PRC Required** | **Blocked (`403`)** | **Never** | **Never** | **Never** |
| 9 | **Billing, POS Payments, Packages & Receipts** | `billing.view`, `billing.create`, `billing.void` | Full + Void | Full + Void | Branch Billing | If `can_collect_payments` Enabled | Denied | Create & Collect (`billing.create`) | Denied *(unless `billing.create` Delegated)* | Create & Collect (`billing.create`) |
| 10 | **Service Catalog & Procedure Templates** | `settings.manage` / Role Check | Full Create/Edit | Full Create/Edit | Branch Create/Edit | Create/Edit Templates | View Only | View Only | View Only | View Only |
| 11 | **Staff & Doctor Administration** | `staff.manage` | Full + Verify PRC | Full + Verify PRC *(Cannot alter Owner)* | Branch Staff Only *(No Admin/Owner)* | Denied (No Self-Verify) | Denied | Denied | Denied | Denied |
| 12 | **Branch Configuration & Switching** | `branches.manage` | Create / Edit / Switch All | Create / Edit / Switch All | Edit Assigned Branch | Switch Assigned Branches | Assigned Branch | Switch Assigned Branches | Switch Assigned Branches | Switch Assigned Branches |
| 13 | **Audit Logs & Activity History** | `audit.view` | Full Tenant Audit | Full Tenant Audit | Branch Audit | Patient Activity Timeline | Denied | Patient Activity Timeline | Denied | Delegable (`audit.view`) |
| 14 | **Cryptographic Data Export** | `exports.request` | Request & Decrypt | Request & Download | Denied | Denied | Denied | Denied | Denied | Denied |

---

## 3. Per-Member Delegable Capabilities (`CapabilityResolverService::DELEGABLE_CAPABILITIES`)

Clinic Owners and Administrators can grant (`true`) or revoke (`false`) the following non-clinical capabilities on an individual [`TenantMembership`](file:///home/zendrick/projects/Clinic/app/Models/TenantMembership.php) via `PATCH /app/foundation/members/{userId}`:

- `patients.create` — Register new patients
- `patients.edit` — Edit patient demographics & contacts
- `appointments.manage` — Book, reschedule, confirm, cancel, and send follow-up reminders
- `queue.manage` — Register walk-ins and manage reception queue tickets
- `clinical_records.read_limited` — View patient medical alerts and visit history summaries
- `billing.view` — View invoices, balances, and treatment packages
- `billing.create` — Generate invoices, enroll packages, and record POS/installment payments
- `reports.view` — View clinic operational & financial summaries
- `audit.view` — Access the clinic security & operational audit log viewer
- `staff.manage` — Manage branch staff assignments

**Hard-Blocked from Delegation (`CapabilityResolverService::CLINICAL_CAPABILITIES`):**
- `clinical_records.read`
- `clinical_records.write`
- `clinical.odontogram.read`
- `clinical.odontogram.write`
- `prescriptions.create`

---

## 4. Privilege Escalation & Hierarchy Safeguards

1. **No Self-Escalation (`SELF_ESCALATION_BLOCKED`):** No user may modify their own `role` or `capability_overrides`, nor suspend/revoke their own membership.
2. **Owner Protection (`OWNER_PROTECTION`):** An `admin` or `branch_admin` cannot modify, demote, suspend, or revoke an `org_owner` membership, nor grant `org_owner` standing.
3. **Branch Manager Scope (`UNAUTHORIZED_BRANCH_ADMIN`):** A `branch_admin` can only invite or manage `doctor` and `staff` members within their own assigned branches and cannot modify `org_owner`, `admin`, or other `branch_admin` accounts.
4. **Immediate Revocation & Branch Removal Enforcement:**
   - Unassigning a branch (`POST /app/foundation/staff/assign-branch` or `PATCH /app/foundation/members/{userId}`) immediately invalidates capability caches and drops `active_branch_id` in [`ResolveBranchContext`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/ResolveBranchContext.php) on the next request.
   - Suspending (`POST /app/foundation/members/{userId}/suspend`) or revoking (`POST /app/foundation/members/{userId}/revoke`) a member immediately blocks tenant access (`403`) and prevents OIDC login from silently re-activating the membership while preserving all historical clinical encounters, invoices, payments, and audit logs.

---

## 5. Flexible Operations Modes & All-in-One Doctor Capability Presets

### Operations Modes (Configured per Clinic and Branch)
1. **Solo Practice / All-in-One (`solo_practice`)**:
   - Standard for 1-dentist clinics where the doctor performs patient registration, appointments, queue check-in / calling next, treatment, clinical notes, odontogram charting, billing, and receipt issuance through a single account.
   - Authorized doctors default to the `all_in_one` operational preset.
2. **Team-Based Practice (`team_based`)**:
   - Standard for clinics with dedicated receptionists, dental assistants, and cashiers.
   - Doctors default to `doctor_only` (clinical focus).
3. **Custom / Hybrid Mode (`custom`)**:
   - Tailored per employee and per branch.
   - A doctor can hold an `all_in_one` preset at Branch A while holding a `doctor_only` preset at Branch B.

### Operational Presets Comparison

| Operational Preset | Intended Role | Active Operational Capabilities | Active Clinical Capabilities | Blocked Actions |
|---|---|---|---|---|
| **`all_in_one`** | Solo Practice Dentist | `queue.manage`, `queue.view`, `patients.create`, `patients.edit`, `appointments.create`, `appointments.reschedule`, `appointments.cancel`, `reminders.manage`, `billing.write`, `billing.process_payment`, `reports.view`, `services.manage` | Full Clinical Workspace, `visits.open`, `visits.complete`, `clinical_records.write`, `odontogram.write`, `xrays.upload` *(PRC verified)* | `billing.void_invoice`, `data.export`, `users.manage`, `branches.manage` |
| **`doctor_only`** | Team-Based Dentist | `queue.view`, `patients.view`, `appointments.view` | Full Clinical Workspace, `visits.open`, `visits.complete`, `clinical_records.write`, `odontogram.write`, `xrays.upload` *(PRC verified)* | Reception queue ticket mutations, front-desk billing creation, voiding, admin |
| **`reception_only`** | Front Desk Staff | `queue.manage`, `queue.view`, `patients.create`, `patients.edit`, `appointments.create`, `appointments.reschedule`, `appointments.cancel`, `reminders.manage`, `billing.write`, `billing.process_payment` | **None** *(Strictly blocked from clinical records, SOAP notes, and odontogram)* | Clinical charting, encounter signing, prescribing, voiding, admin |
| **`custom`** | Hybrid Staff / Doctor | Individual overrides defined via `capability_overrides` | Clinical capabilities strictly require verified PRC `DentistProfile` | High-risk owner capabilities cannot be granted |

