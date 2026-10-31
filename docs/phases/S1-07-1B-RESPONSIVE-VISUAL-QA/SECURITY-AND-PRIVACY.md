# S1-07.1B — Security & Clinical Privacy Audit

## 1. Legacy V1 Data-Safety Containment (`SEC-V1-001`)
- **Runtime Stopped:** `projectclinic_legacy_web` stopped (`127.0.0.1:8090` closed).
- **Database Privilege Isolation:** Revoked all `dentra_tester` privileges on `clinic_db.*`; verified `SHOW GRANTS FOR 'dentra_tester'@'%'` grants access exclusively to `clinic_v2_testing.*`.
- **Metadata-Only Classification:** Classified `clinic_db` (`31` users, `0` RFC 2606 safe domains, `111` appointments) as potentially real/non-synthetic data without querying PII.
- **Quarantine:** Quarantined all Legacy V1 screenshots and scripts outside the Git worktree (`chmod 700` quarantine directory). Documented in `docs/security/LEGACY-V1-VISUAL-INSPECTION-DATA-SAFETY.md`.

## 2. DENTRA V2 Scheduling Security Controls
- **Client-Side Mutation Disabled:** `<FullCalendar editable={false} droppable={false} eventStartEditable={false} eventDurationEditable={false} eventResizableFromStart={false} />` strictly enforced; `.fc-event-resizer` count verified as `0`.
- **Fail-Closed Authorization:** `appointments.view` and `appointments.create` capabilities enforced server-side in `AppointmentCalendarController` and `CreateAppointmentAction`. Patient-role access to `/app/calendar` verified rejected with `403`.
- **Tenant & Branch Isolation:** Cross-tenant patient lookup returns `404` (preventing existence leakage); cross-branch booking returns `403` for branch-restricted staff.
- **PHI-Scrubbed Audit Logging:** `appointment.created` security audit events log only numeric IDs and timestamps with zero plaintext PHI.
- **Strict Content Security Policy:** Removed external Google Fonts stylesheet (`CAL-UI-009`) from `resources/views/app.blade.php` to comply with `style-src 'self' 'unsafe-inline'`.

