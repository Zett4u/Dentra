# DENTRA V2 — P6 Role, Permission & Branch Isolation Matrix

**Date:** 2026-11-25  
**Branch:** `development/module-3`  
**Source Audited:** `CapabilityResolverService.php`, `ClinicalLedgerController.php`, `ClinicalWorkspaceController.php`, `ClinicalAttachmentController.php`, `BillingInvoiceController.php`, `QueueTicketController.php`, `AppointmentCalendarController.php`.

---

| Capability / Endpoint | `org_owner` / `admin` | `branch_admin` | `doctor` (Verified) | `staff` (Receptionist) | `dental_assistant` | Cross-Branch / Cross-Tenant |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DCC & Shared Queue View** | Allowed (`solo_practice` / org scope) | Allowed (assigned branch) | Allowed (assigned branch, own-doctor priority) | Allowed on Reception (shared state) | Blocked from chair ops | **403 Blocked** (unless `isOrgAdminBypass()`) |
| **Queue Chair Ops (`callNext`, `callPatient`, `revert`, `noShow`)** | Allowed only in `solo_practice` | Allowed only in `solo_practice` | Allowed (verified dentist; `revert`/`noShow` self-owned) | **403 Blocked** (`assertVerifiedChairOperator`) | **403 Blocked** | **403 Blocked** |
| **Clinical Workspace Read / Notes / Attachments** | `solo_practice` admin only | `solo_practice` admin only | Allowed (`clinical_records.read` + `write` + verified) | Redacted PHI (`[REDACTED_CLINICAL_PHI]`) / Read-limited | Limited per delegation; no signing | **403 Blocked** |
| **Digital Index Card — Clinical Authoring** | `solo_practice` admin only | `solo_practice` admin only | Allowed (verified dentist + active branch) | **403 Blocked** (`UNAUTHORIZED_CLINICAL_MODIFICATION`) | **403 Blocked** | **403 Blocked** |
| **Digital Index Card — Row Payment Allocation** | Allowed (`billing.process_payment`) | Allowed (`billing.process_payment`) | Allowed (when permitted on active visit) | Allowed (`paid_amount` only; clinical fields immutable) | **403 Blocked** (unless delegated) | **403 Blocked** |
| **Encounter Completion (`POST /complete`)** | `solo_practice` admin only | `solo_practice` admin only | Allowed (must be `treating_doctor_id` / `doctor_id` / `solo_practice` admin) | **403 Blocked** | **403 Blocked** | **403 Blocked** |
| **Invoice Void (`POST /void`)** | Allowed (`billing.void_invoice`) | Allowed (`billing.void_invoice`, branch-scoped) | **403 Blocked** | **403 Blocked** | **403 Blocked** | **403 Blocked** |
| **Receipt Email (`sendReceipt` / `emailReceipt`)** | Allowed | Allowed | Allowed (verified dentist) | Allowed (`billing.process_payment`) | **403 Blocked** | **403 Blocked** |

**Verified Automated Evidence:** `P0RoleAndTeamAuthorizationTest`, `SharedDccWorkflowVerificationTest`, `Role3DoctorDccAndClinicalSecurityTest`, `ClinicAdminModularDashboardTest`, `FlexibleOperationsModeAndAllInOneDoctorTest`.
