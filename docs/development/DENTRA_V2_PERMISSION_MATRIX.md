# DENTRA V2 — Actual Codebase Permission & Responsibility Matrix

**Branch:** `development/module-3`  
**Verified Against:** `CapabilityResolverService.php`, `ClinicAdminWorkspaceService.php`, `PlatformAuthorizationService.php`, `NavigationCapabilityModel.php`, and Web Controllers  
**Scope:** Reconciled from actual business rules (zero invented role grants).

---

## 1. Discovered Role & Responsibility Taxonomy

| Responsibility Group | Codebase Representation (`role` / `membership.role` / `staff_category`) | Scope |
| :--- | :--- | :--- |
| **Platform Super Administrator** | `users.role = 'system'` or `is_platform_operator = true` | Operator plane (`/app/platform/*`) only; **strictly isolated (`403`) from tenant clinical & admin routes**. |
| **Clinic Owner** | `tenant_memberships.role = 'org_owner'` | Tenant-wide admin, branch creation/management (`branches.manage`), billing/voids, data export, team governance; **never auto-granted clinical sign-off unless verified doctor or `solo_practice` override**. |
| **Clinic Administrator** | `tenant_memberships.role = 'admin'` | Tenant-wide operational/workforce/reports/settings/preferences/exports (`users.manage`, `settings.manage`, `billing.void_invoice`, `data.export`); cannot manage owners/branches (`branches.manage` is `org_owner`-only). |
| **Branch Manager** | `tenant_memberships.role = 'branch_admin'` | Branch-scoped admin (`/app/admin/staff`, `team`, `doctors`, `schedules`, `reports`); **denied** tenant-wide `preferences` & `exports` (`403`), cannot elevate/edit owners or other admins. |
| **Dentist / Doctor** | `tenant_memberships.role = 'doctor'` (+ `DentistProfile` verified vs. unverified; preset `doctor_only` vs. `all_in_one`) | Branch-scoped clinical operations (`clinical_records.*`, `odontogram.*`, `xrays.*`, `treatment_plans.*`, `visits.*`) **strictly gated by active verified `DentistProfile`**; denied all `/app/admin/*` routes (`403`). `all_in_one` preset grants operational intake/billing in solo/hybrid mode. |
| **Receptionist / Front Desk** | `tenant_memberships.role = 'staff'` (`staff_category = 'receptionist'` or null) | Patient directory/registration/edits, scheduling, queue management (`queue.manage`), limited reception safety alerts (`clinical_records.read_limited` = allergies/alerts only), billing/payments (`billing.write`, `billing.process_payment`); **denied clinical notes/odontogram/signing (`403`) & admin routes (`403`)**. |
| **Dental Assistant** | `tenant_memberships.role = 'staff'` (`staff_category = 'dental_assistant'`) | Same patient/appointment intake as `staff`, **EXCEPT** `billing.write` and `billing.process_payment` are denied by default (`CapabilityResolverService.php:459`) unless explicitly delegated; denied clinical signing & admin routes. |
| **Billing / Finance Staff** | Modeled via `staff` + capability overrides (`billing.view`, `billing.write`, `billing.process_payment`, `reports.view`) or `admin` (`billing.void_invoice`) — *no dedicated `finance` enum exists* | Can manage invoices, payments, packages, payment reminders, and reports; **denied clinical note/odontogram/visit mutations (`403`)**. |
| **Inventory Staff** | *Not yet modeled as a role/module in DENTRA V2 (belongs to later module)* | N/A (document as unimplemented future module). |
| **Patient / Guardian** | `users.role = 'patient'` / `PatientPortalDelegation` | Self/delegated portal views only (`patients.view` own, `appointments.view_own`, `billing.view_own`); denied all clinic operational routes (`403`). |

---

## 2. Capability & Endpoint Matrix (`✓` Permitted, `R` Read/Limited/Own, `✗` Denied `403`)

| Module / Action | Platform Admin | Clinic Owner | Clinic Admin | Branch Admin | Doctor (Verified) | Doctor (Unverified) | Receptionist (`staff`) | Dental Assistant |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Dashboard (`/app/home`)** | Redirect `/platform` | ✓ | ✓ | ✓ (Branch) | ✓ | ✓ | ✓ | ✓ |
| **Admin Console (`/app/admin/*`)** | ✗ (`403`) | ✓ | ✓ | ✓ (Branch; no `preferences`/`exports`/`branches.manage`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) |
| **Staff / Team / Invitations (`users.manage`)** | ✗ | ✓ | ✓ (no Owner edit) | ✓ (Branch staff/docs) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) |
| **Patient Directory & Create/Edit** | ✗ | ✓ | ✓ | ✓ (Branch) | ✓ (Branch) | ✓ (Branch) | ✓ (Branch) | ✓ (Branch) |
| **Patient Clinical Alerts (`read_limited`)** | ✗ | ✗ (unless solo/clin) | ✗ (unless solo/clin) | ✗ (unless solo/clin) | ✓ (Read+Write) | ✗ | ✓ (Read Only) | ✓ (Read Only) |
| **Clinical Records, Notes, Odontogram, DCC** | ✗ (`403`) | Solo override only | Solo override only | Solo override only | ✓ | ✗ (`403`) | ✗ (Redacted / `403`) | ✗ (Redacted / `403`) |
| **Clinical Imaging (`xray` upload / view)** | ✗ | Solo override only | Solo override only | Solo override only | ✓ (Upload + View) | ✗ (`403`) | View limited / Upload ✗ | View limited / Upload ✗ |
| **Appointments & Queue (`queue.manage`)** | ✗ | ✓ | ✓ | ✓ (Branch) | Own/Read (`call-next`) | ✗ (`403` chair) | ✓ (`queue.manage`) | ✓ (if override != `false`) |
| **Billing / Invoices / Payments** | ✗ | ✓ + Void | ✓ + Void | ✓ (Branch) | View / Collect if flag | View only | ✓ (Write + Pay; no Void) | **✗** (Pay/Write denied) |
| **Follow-Ups & Payment Reminders** | ✗ | ✓ | ✓ | ✓ (Branch) | Own patients (Follow-ups); Payment remind ✗ | ✗ | ✓ (Capability-gated) | Follow-ups ✓ / **Pay Remind ✗** |
| **Audit Logs (`/app/audit-logs`)** | ✗ (`403`) | ✓ (Full) | ✓ (Full) | ✓ (Branch) | **R** (Patient/Clinical/Own only) | **R** (Own/Branch op only) | **R** (Patient/Appt/Own only) | **R** (Patient/Appt/Own only) |
| **Cryptographic Data Export (`data.export`)** | ✗ | ✓ | ✓ | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) |
| **Platform Admin (`/app/platform/*`)** | ✓ | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) | ✗ (`403`) |
