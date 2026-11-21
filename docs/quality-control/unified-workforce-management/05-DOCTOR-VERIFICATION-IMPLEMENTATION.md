# Quality Control: Doctor Profiles & PRC Verification Implementation
**Module:** Unified Workforce Management (`/app/admin/workforce`)  
**Tab:** Doctor Profiles & Verification (`activeTab=doctors`)  
**Workspace:** WS1 — DENTRA V2

---

## 1. Overview & Clinical Standing Governance
In dental clinical management, licensed practitioners carry legal and clinical responsibilities:
- Prescribing medications (PTR).
- Authorizing and signing clinical encounter notes in the Digital Index Card (DIC).
- Finalizing treatment ledgers and medical charting.

In the unified console, Doctor Profiles & Verification is consolidated into Tab 2, eliminating the detached `/app/admin/doctors` screen while retaining full clinical governance and auditability.

---

## 2. Invariants & Security Controls
1. **Separation of Clinical Standing from General Staff:**
   - Non-doctor staff members (e.g., receptionists or assistants) cannot have medical credentials submitted (`/app/foundation/dentists/{userId}/credentials`). Attempts return HTTP `403 Forbidden` (`CROSS_TENANT_OR_NON_DOCTOR_DENIED`).
2. **PRC License Verification:**
   - Review and verification require clinic administrative standing (`org_owner` or `admin`).
   - Doctors cannot self-verify (`DENTIST_CANNOT_SELF_VERIFY`).
   - Platform operators cannot bypass local clinical review (`PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST`).
3. **Revocation & Lockout:**
   - Revoking verification immediately invalidates the capability resolver cache for that doctor.
   - An unverified or revoked doctor is immediately blocked from signing clinical charts or issuing prescriptions, while remaining able to review appointment schedules.

---

## 3. UI Actions & Controls
- **Table Columns:** Doctor Name & Contact, PRC License & PTR Number, Specialization, Primary & Assigned Branches, Verification Standing Badge (`Verified PRC`, `Pending Review`, `Rejected`, `Revoked`).
- **Row Actions:**
  - `Edit Credentials`: Launches `DentistCredentialsModal` to update license and specialization.
  - `Configure Working Hours`: Opens `DentistScheduleModal` with doctor appointment settings.
  - `Verify Credentials`: Immediate administrative approval granting prescribing authority.
  - `Reject Credentials`: Opens rejection reason modal requiring min 5 characters explanation.
  - `Revoke Standing`: Launches destructive confirmation dialog to withdraw clinical signing rights.

---

## 4. Verification Evidence
- **Vitest Suite:** `resources/js/__tests__/UnifiedWorkforceManagement.test.tsx` (`navigates to Doctor Profiles & Verification tab and displays credentials and PRC status`).
- **Feature Test:** `tests/Feature/Admin/UnifiedWorkforceManagementTest.php`:
  - `test_non_doctor_staff_cannot_have_doctor_credentials_submitted` (HTTP 403 verified).
  - `test_doctor_prc_verification_and_revocation_lifecycle` (State transitions verified).
