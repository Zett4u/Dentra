# DENTRA V2 — Authoritative Role & Subscription Plan Matrix

**Authority Model:** Server-authoritative `CapabilityResolverService` (`app/Domains/Subscription/Services/CapabilityResolverService.php`) + Central Entitlement Projection (`effectiveAccess`) + Branch Isolation (`BranchContext`). UI gating mirrors server rules only and is never relied on for security.

---

## 1. Three Staging Reference Clinics (Approved Entitlement Boundaries)

| Clinic / QA Tenant | Subscription State | Plan Code | Allowed Operational Surface | Forbidden / Restricted Surface |
| :--- | :--- | :--- | :--- | :--- |
| **Clinic A** | `active` | `clinic-pro` (Full Pro) | Full Patients, Doctor Assignments/Transfers, Calendar, Reception, DCC, Clinical Workspace, Odontogram, Attachments, Billing, Clinic Packages, Follow-Up Center, Admin, Exports, Audit Logs | Standard RBAC per role & branch |
| **Clinic B** (`15fba33b-edc5-4112-b139-944f19005790`) | `expired` | `clinic-pro` (Expired Read-Only) | Read-only historical continuity: View Patient Directory (`canAccessDirectory` read path), Patient Profile, Historical Encounters, Ledger, Historical Invoices/Receipts (View/Print), Historical Packages, Follow-Up view, Admin/Audit view, Authorized Data Export (`data.export` for admin/org_owner) | **ALL mutations HTTP 403:** Create/Edit Patient, Assign/Transfer/Release Doctor, Create/Reschedule/Cancel Appointment, Walk-in/Queue calls, Save Clinical Notes/Ledger/Uploads, Generate Invoice, Record Payment, Email Receipt, Void/Refund, Create/Edit/Archive/Enroll Package, Send Follow-Up Reminders |
| **Clinic C** | `active` | `clinic-starter` (Starter) | Core Patients (registration/search/edit/assign/transfer/release), Calendar Scheduling, Appointment Confirmation, Reception/Basic Operations where entitled, Follow-Up (within plan), Team/Foundation | **Plan-Gated Pro Modules Blocked (`403` / `RestrictedAccess` page, hidden from sidebar):** Clinic Billing (`/app/billing`), Clinic Packages (`/app/billing/packages`), Full EMR/Odontogram/Clinical Workspace (`/app/clinical/*`) per Starter entitlements (`emr`, `clinic_billing`, `billing`, `queue` checks in `CapabilityResolverService:444-476`) |

---

## 2. Clinic Workforce Roles (Within Authorized Active Clinic)

| Capability Area | `org_owner` / `admin` / `branch_admin` | `doctor` (Verified DentistProfile) | `staff` (Reception / Cashier / Dental Assistant) | `patient` |
| :--- | :--- | :--- | :--- | :--- |
| Patient Register / Edit / View | Yes (Org owner bypasses branch unless clinical capability) | Yes (branch-scoped) | Yes (branch-scoped) | Self only (`view`/`edit` own profile; directory `403`) |
| Patient Medical Alerts & Allergies | Read limited if permitted; **clinical write restricted to verified clinician/clinical staff rule** | Read & Write | `clinical_records.read_limited` view (`staff` cannot alter clinical diagnoses) | Forbidden on staff endpoints |
| Assign Unassigned Patient to Doctor | Pick any active verified doctor in branch | **Self-assign ONLY** (`403` if assigning to another doctor) | Pick any active verified doctor in branch | Forbidden (`403`) |
| Transfer Patient Doctor | Transfer to another active doctor (blocked `409` if in chair/service) | **Own patients ONLY** (`403` if unowned; cannot transfer to self; blocked `409` if in chair) | Transfer to another active doctor (blocked `409` if in chair/service) | Forbidden (`403`) |
| Release Patient to Unassigned Pool | Release any assigned patient in branch | **Own patients ONLY**, mandatory reason, blocked `409` if active future appointments or pending transfer | Release any assigned patient in branch | Forbidden (`403`) |
| Master Clinic Activity Feed | All tenant/branch events | Scoped strictly to doctor's active assigned patients (`patient_doctor_assignments`) | All branch events | Forbidden (`403`) |
| Calendar Booking | Select any verified doctor & patient in branch | **Attending Doctor locked to self**; patient search scoped appropriately | Select any verified doctor & patient in branch | Portal booking only (`appointments.create_portal`) |
| Reception / Queue Claim / Complete | Manage tickets (`queue.manage`); cannot sign clinical encounters without verified DentistProfile | Claim/Next/Revert/No-Show/Complete own visits (`visits.open`, `visits.complete`) | Check-in, Walk-in, Assign, Cancel (`queue.manage`); **cannot sign clinical encounters** | Wait display only (Zero-PHI) |
| Digital Index Card Ledger | View; billing staff/admin payment role | Full clinical procedure, fee, discount, SOAP, attachments | **Payment-only lock** where delegated (`billing.process_payment`); cannot edit clinical fee/finding (`403`) | View own billing only |
| Invoices / Payments / Packages / Void | All billing + `billing.void_invoice` (admin/org_owner only) | View clinical billing (or collect if `DentistProfile.can_collect_payments`) | Generate invoice & record payments (`dental_assistant` denied billing writes by default unless delegated); **cannot void invoice** | View own |

> [!CAUTION]
> **Critical Existing Bugs Found in Role Checks:** `DoctorCommandCenterController`, `FollowUpCenterController` (`lines 58, 77, 82, 330`), and `ClinicalAttachmentController` (`line 182`) currently inspect `$user->role` instead of tenant membership role (`TenantContext::current()->getRole()` / `$user->getActiveTenantMembership($tenantId)->role`). Each must be corrected in its respective vertical slice.
