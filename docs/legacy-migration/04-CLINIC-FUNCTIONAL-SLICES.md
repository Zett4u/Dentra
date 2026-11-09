# DENTRA V2 — Dependency-Ordered Clinic Functional Slices

Each slice must pass the complete **Acceptance Chain** (`Browser Click -> Route -> Server Policy/Validation -> Durable MySQL Write -> Reload & Cross-Role Login -> Negative Checks`) before being recorded as ready for owner UAT.

---

## Slice 1 — Patient Identity, Doctor Ownership, 7-Tab Record & Master Activity Feed *(ACTIVE)*
- **Legacy Scope:** `patient_records_list.php`, `staff_assign_patient.php`, `doctor_release_patient.php`, `get_global_activity_logs.php`, `ajax_get_patient_record.php`, Staff pp.32–71, Doctor pp.31–70.
- **Concrete Deliverables:**
  1. New tables & models: `patient_doctor_assignments` & `patient_release_logs`, plus patient medical alerts/allergies encrypted fields & update endpoint.
  2. Server actions/endpoints: `POST /app/patients/{patient}/assign-doctor`, `POST /app/patients/{patient}/transfer-doctor`, `POST /app/patients/{patient}/release-doctor`, `GET /app/patients/activity-feed`, `PATCH /app/patients/{patient}/medical-alerts`.
  3. Re-sync today's active queue ticket + future active appointments upon transfer; `409` guard when in active consultation/visit; `409` doctor release guard on active future appointments; `patient_release_logs` audit; Clinic B read-only `403` and cross-tenant `404`.
  4. `RegistryShell.tsx`: Segmented directory tabs (`All`, `Assigned`/`My Patients`, `Unassigned` + counts), real `Assigned Doctor`, `Visits`, `Last Visit` columns (remove hardcoded `"Dr. Assigned"`), `All Activity Logs` Master Feed modal, working Assign/Transfer/Release modals, and 7-tab Patient Profile modal (`Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents`, `Timeline & Activity`) + inline header CTAs + clean copy (remove sprint tags).
- **Obsidian Links:** `WS1-002`, `WS1-003`, `WS1-013`.

## Slice 2 — Calendar & Appointment Scheduling Parity
- **Legacy Scope:** `calendar.php`, `create_appointments.php`, Staff pp.10–24, Doctor pp.12–25.
- **Deliverables:** Remove `limit(100)` patient truncation -> async search; Open Time counter & Purpose of Visit; Doctor role locks Attending Doctor to self & filters assigned patients; 2-tab `AppointmentQuickView` (`Details` + `Billing & Payments`) with `Send Reminder`, `Copy Link`, `Duplicate`, `Check In`, `Start Visit`.
- **Obsidian Links:** `WS1-004`.

## Slice 3 — Reception, Queue Tickets, Doctor DCC & Mobile (`390x844`)
- **Legacy Scope:** `staff_dashboard.php`, `doctor_command_center.php`, `queue_tickets`, Staff pp.1–9, Doctor pp.1–11, Mobile pp.1–12.
- **Deliverables:** Add `revert` & `noShow` to `QueueTicketController`; wire real DCC `Now Serving` actions + direct Clinical Workspace entry (remove `"Sprint S1-09"` modal & `visit_id || 1` fallback); fix `DoctorCommandCenterController` membership role check; verify Reception <-> DCC <-> Public Display TV live sync & mobile viewport `390x844`.
- **Obsidian Links:** `WS1-005`, `WS1-013`.

## Slice 4 — Clinical Workspace, Digital Index Card, SOAP & 5-Image Cap
- **Legacy Scope:** `ajax_treatment_card.php`, `save_ledger_rows.php`, `upload_visit_attachment.php`, Doctor pp.5–10, Mobile pp.5–10.
- **Deliverables:** 4 header KPIs + 8-button sticky footer bar; `TDY` checkbox; Ledger Audit History viewer; completed-row edit lock; staff payment-only edit lock; enforce `$this->assertClinicalWriteAllowed($tenantId)` in `ClinicalLedgerController::save()`; fix `$actor->role !== 'admin'` in `ClinicalAttachmentController.php:182`; 5-image cap verification.
- **Obsidian Links:** `WS1-006`, `WS1-007`, `WS1-014`.

## Slice 5 — Clinic Packages, Enrollments, Billing & Receipts
- **Legacy Scope:** `packages.php`, `enroll_package.php`, `billing.php`, `staff_void_invoice.php`, Staff pp.72–88.
- **Deliverables:** Fix `PatientPackageTab.tsx:405-414` empty-state `+ Enroll` ignoring `isReadOnly`; hide Enroll when active package exists; `Date Created & Creator` column in `Billing/Packages.tsx`; `Billing Source` filter (`Clinical` vs `Package`); centralized Package Billing ledger in Billing; Paid vs Unpaid Official Receipt view/print/email; double-booking guard.
- **Obsidian Links:** `WS1-008`.

## Slice 6 — Follow-Up Center & Real Outbound Notification Delivery
- **Legacy Scope:** `Follow-up Center`, `admin_bulk_resend_pending_confirmations.php`, Staff pp.25–31, Doctor pp.26–30.
- **Deliverables:** Multi-select & `Bulk Resend Pending Confirmations`; `Date` & `Schedule Status` filters; full per-tab actions; fix `$user->role` checks & branch scoping in `FollowUpCenterController`; verify real email delivery & failure classification with controlled synthetic addresses (no fake success toasts).
- **Obsidian Links:** `WS1-009`, `WS1-010`.

## Slice 7 — Legacy SQL Dump Migration, Reconciliation & Rollback Rehearsal
- **Legacy Scope:** `clinic_db.sql` (65 tables), physical visit attachments, historical contracts & balances.
- **Deliverables:** Replace `LegacyMigrationService::sampleLegacyDataset()` stub with real SQL/schema extractor, deterministic crosswalk IDs, attachment SHA-256 verification, `--dry-run` counts & peso totals reconciliation, isolated test import, and verified rollback rehearsal **only after** backup prerequisite is resolved.
- **Obsidian Links:** `WS1-011`, `WS1-012`, `WS1-015`.
