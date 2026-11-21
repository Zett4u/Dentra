# 06 — Doctor Management Cleanup

## Target Route
`/app/admin/doctors` (`resources/js/Pages/Admin/Doctors.tsx` and `resources/js/Components/Admin/DentistCredentialsModal.tsx`)

## Removed from Doctors & Verification
1. **Removed Columns**:
   - Removed the **`Leave / Appts`** column (`key: 'appointments'`, `header: 'Leave / Appts'`).
   - Removed the **`Verification Standing`** column (`key: 'standing'`, `header: 'Verification Standing'`).
2. **Removed Scheduling Controls**:
   - Removed `<DentistScheduleModal />` from `resources/js/Pages/Admin/Doctors.tsx`, eliminating the in-page `Slot Duration (Minutes)`, `Buffer (Min)`, and `Planned Leave / Unavailable Dates (YYYY-MM-DD, comma-separated)` fields from `/app/admin/doctors`.
   - Removed the duplicate `Leave / Unavailable Dates (YYYY-MM-DD, comma-separated)` input (`input-dentist-leave-dates`) from `resources/js/Components/Admin/DentistCredentialsModal.tsx`.

## Preserved & Focused Doctor Verification Workflow
- **Focused Table Columns**:
  1. `Doctor Name` (Identity & email)
  2. `PRC License #` (License number & expiration date)
  3. `Specialization & Branch` (Clinical specialty, assigned primary branch, & operatory chair)
  4. `Prescribing / POS` (`Rx: Authorized / Restricted`, `Billing: Enabled / Reception Only`)
  5. `Actions` (`Edit Credentials & Verification`, `Verify Credentials (Admin Review)`, `Reject Credentials`, `Revoke Credentials`, or invitation resend/revoke for pending invites)
- **Verification Record & Audit Preservation**:
  - `DentistCredentialsModal` includes a dedicated **Verification Record** summary card (`data-testid="modal-dentist-verification-details"`) displaying the practitioner's verification status, reviewer name (`verified_by_name`), review date (`verified_at`), and prior rejection reason (`rejection_reason`) when applicable.
  - All backend verification records (`dentist_profiles`) and security audit events (`security_audit_events`) remain intact.
