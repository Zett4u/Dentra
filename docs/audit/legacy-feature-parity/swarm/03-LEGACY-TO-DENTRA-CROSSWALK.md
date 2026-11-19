# Legacy V1 to DENTRA V2 Consolidated Crosswalk

> **Audit Metadata**
> - **Agent:** Agent 02 (`legacy-rev` — Legacy Reverse Engineer)
> - **Stage:** Stage 1 — Independent Read-Only Audit
> - **Legacy V1 Source (Read-Only):** `/home/zendrick/projects/ProjectClinic - Copy` (`534` runtime files, `65` SQL tables in `database/clinic_db.sql`)
> - **DENTRA V2 Target (Read-Only):** `/home/zendrick/projects/Clinic` (`routes/web.php`, `routes/api.php`, `routes/console.php`, `75` migrations, `app/Http/Controllers/`, `app/Domains/`, `app/Models/`, `resources/js/Pages/`)
> - **Baseline Docs Verified:** `docs/audit/legacy-feature-parity/03-LEGACY-TO-DENTRA-MAPPING.md`, `docs/legacy-migration/02-LEGACY-V2-DATA-CROSSWALK.md`, `docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`

---

## 0. Baseline Corrections (Verified Against Filesystem)

Direct filesystem verification of `/home/zendrick/projects/ProjectClinic - Copy` identified **4 non-existent Legacy V1 filenames** referenced in baseline `03-LEGACY-TO-DENTRA-MAPPING.md`. This crosswalk supersedes those references with verified actual files:

| Baseline Mapping Citation (Missing in Repo) | Verified Actual Legacy V1 File(s) | Consolidated DENTRA V2 Target |
| :--- | :--- | :--- |
| `walk_in_intake.php` | `staff_dashboard.php`, `includes/staff/patient_intake_modal.php`, `create_queue_ticket.php`, `api/fetch_pending_walkins.php`, `api/assign_walkin_doctor.php` | `WalkInIntakeController` (`/app/walk-ins`), `QueueTicketController` (`/app/queue/tickets`), `StaffDashboardController` (`/app/staff/dashboard`, `/app/reception`) |
| `cancel_appointment.php` | `update_appointment.php`, `update_appointment_status.php`, `confirm_appointment_action.php`, `api/appointment_confirm.php` | `AppointmentLifecycleController::cancel()` (`POST /app/appointments/{appointment}/cancel`) |
| `patient_registration.php` | `staff_create_patient.php`, `register.php` | `PatientRegistrationController::store()` (`POST /app/patients`) + `StorePatientRequest` + `RegisterPatientAction` |
| `packages.php` | `packages_list.php`, `app/Domains/Packages/Services/PackageService.php`, `api/packages/void_payment.php`, `staff_record_package_payment.php` | `ClinicPackageController` (`/app/billing/packages/*`) & `PatientPackageController` (`/app/patients/{patient}/packages/*`) |

---

## 1. Functional & Code Crosswalk (Legacy V1 -> Consolidated DENTRA V2)

### A. Reception, Walk-In Queue & Public Waiting TV

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Staff Reception Dashboard | `staff_dashboard.php`, `api/v1/staff_queue.php`, `StaffQueueController.php`, `api/fetch_pending_walkins.php` | `GET /app/staff/dashboard`, `GET /app/reception`, `GET /app/walk-ins/today` | `StaffDashboardController::index()`, `WalkInIntakeController::today()` | `QueueTicket`, `WalkInIntake`, `DentistProfile` / `Pages/Staff/Dashboard.tsx` | Removes GET-time `status='no_show'` DB write bug; enforces `queue.manage`/`queue.view` + read-only mode. |
| Walk-In Arrival Intake | `includes/staff/patient_intake_modal.php`, `create_queue_ticket.php` (`queue_type='walk_in'`) | `POST /app/walk-ins` | `WalkInIntakeController::store()` + `StoreWalkInIntakeRequest` + `RegisterWalkInArrivalAction` | `WalkInIntake`, `QueueTicket` / `Pages/Staff/Dashboard.tsx` | Dedicated normalized `walk_in_intakes` record linked to branch & tenant. |
| Queue Ticket Check-In | `create_queue_ticket.php` (`GET_LOCK`, `queue_ticket_counters`, `ChairStateRepository`) | `POST /app/queue/tickets` | `QueueTicketController::store()` + `StoreQueueTicketRequest` + `CheckInQueueTicketAction`, `QueueNumberService` | `QueueTicket`, `QueueTicketCounter`, `QueueAssignmentLog` | Tenant+branch scoped atomic counter; removes raw `GET_LOCK` string concatenation. |
| Assign Walk-In / Alternate Doctor | `api/assign_walkin_doctor.php`, `create_queue_ticket.php` | `PATCH /app/queue/tickets/{ticket}/assign`, `POST /app/queue/tickets/{ticket}/accept-walkin` | `QueueTicketController::assign()`, `acceptWalkIn()` + `AssignQueueDentistRequest` + `AssignAlternateDentistAction`, `CallQueuePatientAction::acceptWalkIn()` | `QueueTicket`, `QueueAssignmentLog` | Enforces verified branch dentist & logs assignment history. |
| Cancel / No-Show Queue Ticket | `cancel_queue_ticket.php` | `POST /app/queue/tickets/{ticket}/cancel`, `POST /app/queue/tickets/{ticket}/no-show` | `QueueTicketController::cancel()`, `noShow()` + `CancelQueueTicketAction`, `MarkQueueNoShowAction` | `QueueTicket`, `DentistChairSession` | Explicit `no-show` action with valid schema status instead of legacy broken ENUM write on GET. |
| Public Waiting Room TV Display | `public_queue.php`, `queue_sse.php`, `helpers/queue_presenter.php` (`buildPublicQueuePayload`) | `GET /display/{tenantSlug}/{branchSlug}`, `GET /display/{tenantSlug}/{branchSlug}/state`, `GET /app/queue/public-display`, `GET /app/queue/public-display/state` | `PublicQueueDisplayController::display()`, `publicState()`, `index()`, `state()` | `QueueTicket`, `Tenant`, `Branch` / `Pages/Queue/PublicDisplay.tsx` | **Security Upgrade:** Zero-PHI payload (`queue_code`, `queue_number`, `dentist_name`, `status`, timestamps only). Eliminates legacy `patient_full_name` SSE leak. |

### B. Calendar, Scheduling, Availability & Patient Confirmations

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Clinic Calendar & Real-Time Sync | `app/Domains/Appointments/Controllers/AppointmentCalendarController.php`, `AppointmentService.php` | `GET /app/calendar`, `/app/calendar/events`, `/app/calendar/patients`, `/app/calendar/day-count`, `/app/calendar/stream`, `/app/calendar/stream/status` | `AppointmentCalendarController::index()`, `events()`, `patients()`, `dayCount()`; `CalendarStreamController::stream()`, `status()`; `CalendarChangePublisher` | `Appointment`, `SseEvent` / `Pages/Appointments/Calendar.tsx` | Adds real-time `CalendarStreamController` SSE + `calendar:prune-changes` hourly job. |
| Doctor Slot Availability | `app/Domains/Appointments/Services/DoctorAvailabilityService.php` | `GET /app/calendar/slots` | `AppointmentCalendarController::slots()` + `DentistAvailabilityService` | `DentistSchedule`, `DentistProfile`, `Appointment` | Tenant+branch scoped schedules & conflict detection. |
| Create Appointment (Fixed 1-Hr & Open Time) | `create_appointments.php`, `admin_create_appointment.php`, `includes/appointments/appointment_creation_service.php` | `POST /app/appointments` | `AppointmentCalendarController::store()` + `StoreAppointmentRequest` + `CreateAppointmentAction`, `CreateOpenTimeAppointmentAction` | `Appointment`, `AppointmentStatusHistory`, `AppointmentToken` / `CreateAppointmentModal.tsx` | Preserves `fixed_one_hour` vs `open_time`, `purpose` (`2026_11_09_100000`), and SHA-256 confirmation tokens. |
| Reschedule Appointment | `update_appointment.php`, `patient_reschedule.php`, `patient_submit_reschedule.php` | `PATCH /app/appointments/{appointment}/reschedule` | `AppointmentCalendarController::reschedule()` + `RescheduleAppointmentRequest` + `RescheduleAppointmentAction` | `Appointment`, `AppointmentStatusHistory` | Optimistic concurrency (`expected_revision`) + idempotency key. *(Note: Public self-reschedule page not exposed separately in `routes/web.php`; see `PatientConfirmation` & `ReminderActionController`.)* |
| Confirm / Cancel / No-Show Lifecycle | `update_appointment_status.php`, `api/appointment_confirm.php` | `POST /app/appointments/{appointment}/confirm`, `/cancel`, `/no-show`, `POST /app/appointments/{appointment}/start-visit` | `AppointmentLifecycleController::confirm()`, `cancel()`, `markNoShow()` + `Confirm/Cancel/MarkNoShowRequest` + `AppointmentLifecycleService`; `AppointmentCalendarController::startVisit()` | `Appointment`, `AppointmentStatusHistory`, `PatientVisit` | Requires structured `cancellation_reason` + `expected_revision` guard. |
| Public Token Confirmation Loop | `confirm_appointment.php`, `confirm_appointment_action.php`, `patient_confirm_appointment.php`, `includes/appointment_token_service.php` | `GET /confirm-appointment`, `POST /confirm-appointment`, `POST /api/v1/actions/{token}` | `PatientAppointmentConfirmationController::show()`, `confirm()` + `AppointmentTokenService`; `ReminderActionController::execute()` + `ActionTokenService` | `AppointmentToken`, `Appointment` / `Pages/Appointments/PatientConfirmation.tsx` | Removes predictable date-based nonce & `confirm_runtime.log`; enforces `throttle:20,1`, SHA-256 single-use tokens, Zero-PHI notice state, and Google Calendar link. |
| Resend Confirmation & Manual/Automated Reminders | `resend_appointment_confirmation.php`, `includes/appointment_confirmation_resend_service.php`, `api/send_appointment_reminder.php`, `cron/run_reminder_job.php`, `SendAppointmentRemindersJob.php` | `POST /app/appointments/{id}/resend-confirmation`, `POST /app/appointments/{id}/remind`, Artisan `clinic:evaluate-reminders` (every 15 min) | `AppointmentLifecycleController::resendConfirmation()`, `sendReminder()`; `EvaluateRemindersCommand` + `ReminderEngineService`, `TransactionalEmailService` | `AppointmentToken`, `NotificationDelivery`, `ReminderInstance` | Queued jobs (`SendAppointmentConfirmationEmailJob`), `PhiLeakDetector`, consent checks, and delivery tracking. |

### C. Follow-Up Center & Patient Availability Invitations

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 6-Tab Follow-Up & Confirmation Center | `staff_pending_confirmations.php`, `api/fetch_pending_confirmations.php`, `includes/pending_confirmation_toolbar.php` | `GET /app/follow-ups` | `FollowUpCenterController::index()` | `Appointment`, `ClinicalFollowUp`, `ClinicalFollowupLog`, `NotificationDelivery`, `PatientPackage`, `Invoice` / `Pages/FollowUp/Index.tsx` | Consolidates Legacy 6 tabs (`all`, `pending_confirmation`, `confirmed`, `inactive`, `with_balance`, `ready_to_schedule`) + Clinical Recalls + Transactional Email Delivery History. |
| Clinical Recall Creation & Status Updates | *(Fragmented across `patient_visits.follow_up_recommendation` & availability invites)* | `POST /app/follow-ups`, `PATCH /app/follow-ups/{id}/status`, `POST /app/follow-ups/{id}/remind` | `FollowUpCenterController::store()`, `updateStatus()`, `sendReminder()` | `ClinicalFollowUp`, `ClinicalFollowupLog` | Dedicated normalized `clinical_follow_ups` & `clinical_followup_logs` tables (`2026_01_01_000062`). |
| Bulk Resend Pending Confirmations & Email Retry | `api/bulk_resend_confirmation.php`, `admin_bulk_resend_pending_confirmations.php`, `api/send_payment_reminder.php` | `POST /app/follow-ups/bulk-resend`, `POST /app/follow-ups/email-deliveries/{deliveryId}/retry` | `FollowUpCenterController::bulkResendPendingConfirmations()`, `retryEmailDelivery()` | `NotificationDelivery`, `AppointmentToken`, `SecurityAuditEvent` | Replaces legacy `audit_logs` string log with structured `SecurityAuditService` + delivery retry loop. |
| Patient Availability Invitations | `api/send_availability_invite.php`, `patient_availability.php`, `patient_submit_availability.php`, `api/get_availability_request.php` | *(Data migrated into `clinical_follow_ups` via `LegacyMigrationService:2706`; no public `/availability` submission route in `routes/web.php`)* | `LegacyMigrationService` (historical migration); `FollowUpCenterController` (`ready_to_schedule` tab) | `ClinicalFollowUp` | **Observed Difference:** Legacy public availability form & GET-mutation endpoints (`submitted->reviewed`, `expired` on GET) were NOT ported as public routes; historical rows migrate into `clinical_follow_ups`. |

### D. Patient Directory, Registration, Editing, Assignment, Transfer & Release

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Patient Directory & Profile Drawer | `patient_records_list.php`, `ajax_get_patient_record.php` | `GET /app/patients`, `GET /app/patients-shell`, `GET /app/patients/{patient}` | `PatientDirectoryController::index()`, `show()` + `PatientDirectoryService`, `PatientProfileService` | `Patient`, `PatientBranchAssignment`, `PatientDoctorAssignment`, `Household`, `HouseholdMember` / `Pages/Patients/RegistryShell.tsx` | Uses HMAC blind-index search (`PatientCryptoService`), masks contact fields by capability, preserves doctor/staff assignment tabs (`all`, `assigned`, `unassigned`, `my_patients`). Fixes legacy `l.id` vs `l.ledger_id` bug. |
| Register New Patient | `staff_create_patient.php`, `includes/staff/patient_intake_modal.php` | `POST /app/patients` | `PatientRegistrationController::store()` + `StorePatientRequest` + `RegisterPatientAction`, `ChartNumberService`, `PatientDuplicateDetector`, `PhoneNormalizationService` | `Patient`, `TenantChartSequence`, `PatientBranchAssignment` | **Observed Rule Differences:** (1) Email is `nullable` in both Legacy & DENTRA V2 (`StorePatientRequest:62`); (2) `gender` is **required** in `StorePatientRequest:60` (`male,female,other,prefer_not_to_say`) vs **optional/nullable** in Legacy `staff_create_patient.php` (`CONF-02`/`GAP-05`); (3) adds duplicate override governance & auto-generated `chart_number`. |
| Edit Patient & Medical Alerts | `staff_edit_patient.php` | `PATCH /app/patients/{patient}`, `PATCH /app/patients/{patient}/medical-alerts` | `PatientDirectoryController::update()`, `updateMedicalAlerts()` + `UpdatePatientRequest` + `UpdatePatientAction` | `Patient` (`allergies_ciphertext`, `medical_alerts_ciphertext` via `2026_11_09_100003`) | Splits chairside encrypted medical alerts/allergies into clinician-only (`clinical_records.write`) endpoint. |
| Direct Assign / Transfer / Release Doctor | `staff_assign_patient.php`, `doctor_release_patient.php`, `create_patient_assignment_request.php`, `doctor_respond_patient_assignment_request.php`, `doctor_request_patient_transfer.php`, `doctor_respond_patient_transfer.php`, `cancel_patient_transfer_request.php` | `POST /app/patients/{patient}/assign-doctor`, `POST /app/patients/{patient}/transfer-doctor`, `POST /app/patients/{patient}/release-doctor` | `PatientDirectoryController::assignDoctor()`, `transferDoctor()`, `releaseDoctor()` + `PatientDoctorAssignmentService` | `PatientDoctorAssignment` (`2026_11_09_100001`), `PatientReleaseLog` (`2026_11_09_100002`) | **Observed Rule Difference:** DENTRA V2 `PatientDirectoryController::releaseDoctor():334` mandates `reason` (`required|string|min:3|max:500`) for all roles (matching Legacy `doctor_release_patient.php`), whereas Legacy `staff_assign_patient.php` defaulted blank staff release reasons to `'Patient Released'` (`CONF-03`/`GAP-06`). Request/approval sub-tables consolidated into direct governed actions. |

### E. Doctor Command Center (DCC) & 3-Tier Call-Next Priority

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| DCC Dashboard & Summary Feed | `doctor_dashboard.php`, `doctor_command_center_ajax.php`, `api/v1/doctor_command_center.php`, `DoctorCommandCenterController.php`, `QueueRepository.php` | `GET /app/dcc`, `GET /app/dcc/summary` | `DoctorCommandCenterController::index()`, `summary()` | `QueueTicket`, `Appointment`, `PatientVisit`, `DentistProfile`, `DentistSchedule` / `Pages/DCC/CommandCenter.tsx` | Enforces `emr` Pro entitlement + verified `DentistProfile` + branch membership. |
| Call Next Patient (3-Tier Priority) | `doctor_call_patient.php`, `doctor_claim_patient.php`, `app/Domains/DoctorCommandCenter/Services/QueueService.php::claimNextPatient()` | `POST /app/queue/call-next`, `POST /app/queue/tickets/{ticket}/call` | `QueueTicketController::callNext()`, `callPatient()` + `ClaimNextQueuePatientAction`, `CallQueuePatientAction` | `QueueTicket`, `PatientVisit`, `DentistChairSession` | **Parity + Safety Upgrade:** Preserves exact 3-Tier priority (Tier 1 own due <=15m/open-time -> Tier 2 shared pool/walk-ins due <=15m -> Tier 3 fallback own-first), `break_time`/`rest_day` block, and `lockForUpdate()`. **Safer prior-current handling:** concludes previous `current` ticket as `done` + completes visit instead of Legacy's destructive `DELETE` of open `patient_visits`. |
| Revert In-Chair Ticket | `doctor_revert_visit.php` | `POST /app/queue/tickets/{ticket}/revert` | `QueueTicketController::revert()` + `RevertQueueTicketAction` | `QueueTicket`, `DentistChairSession` | Verified dentist + branch guard. |
| Doctor Availability Status Toggle | `update_doctor_status.php` | `POST`/`PATCH /app/dentists/status` | `DentistStatusController::update()` + `UpdateDentistStatusRequest` + `DoctorStatusService` | `DentistProfile` (`queue_status` via `2026_01_01_000041`), `DentistStatusLog` (`000042`) | Logs transitions (`available`, `idle`, `break_time`, `rest_day`) in `dentist_status_logs`. |

### F. Clinical Workspace, SOAP Notes, Amendments, 5-Image Attachments & Odontogram

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Open Encounter Workspace | `doctor_workspace.php`, `resources/views/doctor/{workspace,patient_header,sticky_toolbar}.php` | `GET /app/clinical/encounters/{visit}` | `ClinicalWorkspaceController::show()` + `InitializeClinicalEncounterAction` | `PatientVisit`, `ClinicalNote`, `VisitAttachment`, `VisitTreatmentLedger` / `Pages/Clinical/Workspace.tsx` | Strictly clinician-gated via `isVerifiedDentist($tenantId)` + tenant/branch isolation. |
| SOAP Notes & Post-Lock Amendments | `save_visit_notes.php`, `save_clinical_summary.php`, `amend_visit_note.php`, `resources/views/doctor/soap_notes.php` | `POST /app/clinical/encounters/{visit}/notes`, `POST /app/clinical/encounters/{visit}/amendments` | `ClinicalWorkspaceController::saveNotes()`, `addAmendment()` | `ClinicalNote` (`2026_01_01_000050`), `ClinicalNoteAmendment` | Normalized `clinical_notes` table with optimistic `version`, explicit sign/lock, and append-only `clinical_note_amendments`. |
| 5-Image Visit Attachments | `includes/workspace/attachments.php`, `assets/js/workspace-attachments.js`, `upload_visit_attachment.php`, `delete_visit_attachment.php`, `serve_attachment.php` | `POST /app/clinical/encounters/{visit}/attachments`, `GET /app/clinical/encounters/{visit}/attachments/{attachment}`, `DELETE /app/clinical/encounters/{visit}/attachments/{attachment}` | `ClinicalAttachmentController::store()`, `show()`, `destroy()` | `VisitAttachment` (`2026_01_01_000052`) | Enforces exact max **5 images/visit**, types `xray,before,after,clinical_photo,other`, `jpeg/jpg/png/webp/gif` <=10MB. **Fixes Legacy IDOR & webroot leak:** stores on private `local` disk (`tenants/{tenantId}/encounters/{visitId}/`) with tenant+branch+capability checks and `nosniff`. |
| Odontogram & Procedure Templates | `includes/workspace/odontogram.php`, `assets/js/workspace-odontogram.js`, `get_odontogram_data.php`, `get_procedure_templates.php` | `GET /app/clinical/encounters/{visit}/odontogram`, `POST /app/clinical/encounters/{visit}/odontogram/conditions`, `POST /app/clinical/encounters/{visit}/odontogram/clear`, `GET /app/clinical/procedure-templates` | `ClinicalOdontogramController::show()`, `store()`, `clear()` + `GetPatientOdontogramAction`, `SaveToothConditionAction`; `ProcedureTemplateController::index()` + `GetProcedureTemplatesAction` | `PatientToothRecord` (`2026_01_01_000056`), `ProcedureTemplate` (`2026_01_01_000057`) | Upgraded from derived text parsing to persistent normalized `patient_tooth_records` supporting Permanent (`11-48`) + Primary (`51-85`) FDI teeth. |
| Complete Encounter & Follow-Up Decision | `doctor_complete_visit.php` | `POST /app/clinical/encounters/{visit}/complete`, `POST /app/clinical/encounters/{visit}/receipt/send` | `ClinicalWorkspaceController::complete()`, `sendReceipt()` + `CompleteClinicalEncounterAction`, `CreateInvoiceFromVisitAction` | `PatientVisit`, `QueueTicket`, `Appointment`, `DentistChairSession`, `Invoice` | Atomically releases chair, records follow-up decision/appointment, finalizes ledger rows, auto-generates formal invoice, and triggers receipt email/print. |

### G. Treatment Ledger & Digital Index Card

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Load & Save Treatment Ledger (`tdy`, Locked Rows, Staff Payment-Only) | `api/treatment_ledger.php`, `DigitalIndexCardRepository.php`, `TreatmentCardRepository.php`, `includes/components/digital_index_card.php`, `get_ledger_rows.php`, `save_ledger_rows.php`, `ajax_treatment_card.php` | `GET /app/clinical/encounters/{visit}/ledger`, `POST /app/clinical/encounters/{visit}/ledger` | `ClinicalLedgerController::index()`, `save()` | `VisitTreatmentLedger` (`2026_01_01_000053` + `2026_11_09_120000` `tdy`), `LedgerEditLog` (`2026_01_01_000054`) | **Architecture Consolidation:** Eliminates Legacy dual split-brain (`treatment_plan_items` vs `visit_treatment_ledger`) into single `visit_treatment_ledgers`. Preserves `tdy` boolean, `completed`/`locked` row amendment-reason gate, `$canCollectPayment` Staff Payment-Only protection (`ClinicalLedgerController:201-296`, blocks adding/deleting/editing clinical findings/teeth/fees/discounts/dates), and `LedgerEditLog` + `SecurityAuditService`. *(Note `CONF-01`/`GAP-01`: Staff access boundary between Profile Tab 4, Billing Hub POS, and Clinician-only Workspace.)* |

### H. Packages & Installments

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Clinic Package Catalog & `applied` Edit Lock | `packages_list.php` (`error=applied_cannot_edit`), `PackageService.php` | `GET /app/billing/packages`, `POST /app/billing/packages`, `PUT /app/billing/packages/{package}`, `POST /app/billing/packages/{package}/archive` | `ClinicPackageController::index()`, `store()`, `update()`, `archive()` + `CreateClinicPackageAction`, `UpdateClinicPackageAction`, `ArchiveClinicPackageAction` | `ClinicPackage` (`2026_01_01_000059`) / `Pages/Billing/Packages.tsx` | Pro `clinic_billing` gated + CSRF + read-only guard. Preserves case-insensitive unique `package_name` & `applied` financial-terms edit lock (`UpdateClinicPackageAction:41-53`: locks `contract_amount`, `discount_percent`, `payment_type` once enrolled; allows non-financial rename if unique). |
| Patient Package Enrollment & Installments | `PackageService::enrollPatient()`, `recordPayment()`, `staff_record_package_payment.php`, `resources/views/components/patient/package_modals.php` | `GET /app/patients/{patient}/packages`, `POST /app/patients/{patient}/packages/enroll`, `POST /app/patients/packages/{patientPackage}/payments` | `PatientPackageController::index()`, `enroll()`, `recordPayment()` + `EnrollPatientPackageAction`, `RecordPackagePaymentAction` | `PatientPackage`, `PackagePayment`, `Invoice`, `InvoiceItem`, `PaymentTransaction` | Atomically creates formal `Invoice` + `PaymentTransaction` during payment (eliminates Legacy's `syncPackageInvoices()` GET side effect). |
| Void Package Payment | `api/packages/void_payment.php`, `PackageService::voidPayment()` | `POST /app/billing/invoices/{invoice}/void` (voids linked `PackagePayment` & restores `PatientPackage` balance/status) | `BillingInvoiceController::voidInvoice()` (`L418-442`) | `Invoice`, `PaymentTransaction`, `PackagePayment`, `PatientPackage` | Consolidated into admin-only invoice void/refund flow (`BillingInvoiceController:357, 418-442`), which atomically voids linked `PackagePayment`, restores `remaining_balance`, and re-activates `COMPLETED -> ACTIVE` packages. |

### I. Billing, POS, Void, Receipts & CSV Export

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Billing Hub & Invoice Detail | `staff_billing_transactions.php`, `BillingController.php`, `BillingService.php`, `BillingRepository.php`, `resources/views/staff/billing.php` | `GET /app/billing`, `GET /app/billing/invoices/{invoice}`, `GET /app/clinical/encounters/{visit}/billing-summary`, `GET /app/appointments/{appointment}/billing-summary`, `POST /app/billing/invoices/generate-from-visit/{visit}` | `BillingInvoiceController::index()`, `show()`, `generateFromVisit()`, `getVisitBillingSummary()` + `CreateInvoiceFromVisitAction`, `TenantSequenceService` | `Invoice`, `InvoiceItem`, `PaymentTransaction` (`2026_01_01_000058`) / `Pages/Billing/Index.tsx`, `InvoiceShow.tsx` | Pro `clinic_billing` gated; removes `syncPackageInvoices()` GET DB write. |
| Record Invoice Payment (POS) | `staff_record_payment.php` (full payment only) | `POST /app/billing/invoices/{invoice}/payments` | `BillingInvoiceController::recordPayment()` + `RecordPaymentTransactionAction` | `Invoice`, `PaymentTransaction` | Upgraded to support multi-tender & partial/full POS payments with sequential `payment_number`. |
| Void / Refund Invoice | `staff_void_invoice.php` (staff allowed; unpaid only) | `POST /app/billing/invoices/{invoice}/void` | `BillingInvoiceController::voidInvoice()` | `Invoice`, `PaymentTransaction`, `PackagePayment`, `PatientPackage`, `SecurityAuditEvent` | **Security Upgrade:** Restricted to `org_owner`, `admin`, `branch_admin` (`403`); supports both `void` and paid-invoice `refund` (`reason` required `min:5`). |
| Official Receipt Print & Email | `includes/components/receipt_modal.php`, `send_receipt_email.php` | `POST /app/billing/invoices/{invoice}/email-receipt`, `POST /app/clinical/encounters/{visit}/receipt/send` | `BillingInvoiceController::emailReceipt()`, `ClinicalWorkspaceController::sendReceipt()` + `TransactionalEmailService` | `Invoice`, `NotificationDelivery` | Eliminates Legacy's `fastcgi_finish_request()` SMTP hack and uninitialized `$itemDescription` bug. |
| Billing CSV Export | *(None — verified absent in Legacy V1 runtime)* | `GET /app/billing?export=csv` | `BillingInvoiceController::index()` (`L98-131`) | `Invoice` | **V2 Value-Add + Security:** Streams `text/csv` with formula-injection neutralization prefixing `'`, for leading `=`, `+`, `-`, `@`, `\t`, `\r`. |

### J. Activity Logs & Clinic Administration

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Request / Action | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Global Clinic Activity & Security Audit Viewer | `get_global_activity_logs.php`, `app/Shared/Audit/AuditLogger.php` *(broken)* | `GET /app/audit-logs`, `GET /app/patients/activity-feed` | `AuditTrailController::index()`, `PatientDirectoryController::activityFeed()` + `SecurityAuditService` | `SecurityAuditEvent` (`2026_01_01_000063`) + domain logs / `Pages/Admin/AuditLogs.tsx` | Fixes broken `AuditLogger` schema mismatch; isolates platform operators (`403`); branch-scopes `branch_admin`/`doctor`. |
| Per-Patient Activity Timeline | `patient_records_list.php` (`L594-932`) | `GET /app/patients/{patient}/activity` | `AuditTrailController::patientActivity()` | `Appointment`, `PatientVisit`, `VisitTreatmentLedger`, `LedgerEditLog`, `PatientDoctorAssignment`, `PatientReleaseLog`, `Invoice`, `PaymentTransaction`, `PatientPackage`, `NotificationDelivery` | Preserves `all`, `services`, `transfers`, `visits` filter groups across encrypted records. |
| Clinic Admin Dashboard, Workforce & Schedules | `admin_dashboard.php`, `adminDashboard.php`, `includes/admin/admin_dashboard_data.php`, `admin_create_user.php`, `admin_toggle_account_state.php` | `GET /app/foundation`, `GET /app/admin/*` (`staff`, `team`, `invitations`, `doctors`, `schedules`, `staff-matrix`, `branches`, `roles`, `reports`, `settings`, `preferences`, `exports`), `POST/PATCH /app/foundation/*` | `ClinicAdminController`, `FrontendFoundationController` + `ClinicAdminWorkspaceService` | `Tenant`, `Branch`, `User`, `TenantMembership`, `BranchMembership`, `WorkforceInvitation`, `DentistProfile`, `DentistSchedule`, `ProcedureTemplate` / `Pages/Admin/*.tsx` | Replaces legacy single-table `users` account toggles with governed multi-branch workforce invitations, dentist PRC credential verification, operational presets, and branding/preferences. |

### K. Authentication & Session Security

| Workflow | Legacy V1 File(s) & Function(s) | DENTRA V2 Route(s) | DENTRA V2 Controller / Service | DENTRA V2 Model(s) & Page | Parity & Behavior Upgrade Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Login, Logout, Password Reset & Identity | `login.php`, `includes/auth.php`, `validate_csrf.php`, `app/Domains/Auth/*` | `GET/POST /login`, `/logout`, `/auth/xoftware-redirect`, `/auth/xoftware-callback`, `GET /reset-password/{token}`, `POST /reset-password` | `XoftwareOAuthController`, `PasswordResetController`, `FrontendFoundationController` + `ExternalIdentityService`, `XoftwareJwtValidator`, `PasswordRehashService` | `User`, `ExternalIdentity`, `TenantMembership`, `BranchMembership` / `Pages/Auth/LoginNotice.tsx`, `ResetPassword.tsx` | Upgraded to Xoftware X OIDC Authorization Code + PKCE S256 SSO, Laravel Sanctum + CSRF, and multi-tenant context middleware (`tenant.context`, `branch.context`, `operational.access`). |

---

## 2. Complete 65-Table Legacy SQL (`clinic_db.sql`) -> DENTRA V2 Schema Crosswalk

`LegacySqlDumpParser::TARGET_TABLES` (`app/Domains/Migration/Services/LegacySqlDumpParser.php:15-45`) explicitly extracts **29** table names (`25` present in `clinic_db.sql` + `4` forward-compat names: `odontogram_records`, `tooth_records`, `follow_ups`, `clinical_follow_ups`), writing deterministic legacy-to-V2 ID mappings into `legacy_id_crosswalks` (`2026_11_09_140000_create_legacy_id_crosswalks_table.php`).

| # | Legacy Table (`clinic_db.sql`) | Rows | In Parser? | DENTRA V2 Target Table(s) | DENTRA V2 Migration(s) | Disposition |
| ---: | :--- | ---: | :---: | :--- | :--- | :--- |
| 1 | `announcements` | 1 | No | *(None — clinic notices handled via UI/platform)* | — | `SUPERSEDED_SKIP` |
| 2 | `appointment_email_deliveries` | 13 | No | `notification_deliveries`, `provider_delivery_events` | `000022`, `000023`, `000029`, `000032` | `SUPERSEDED_SKIP` (ephemeral logs) |
| 3 | `appointment_tokens` | 591 | No | `appointment_tokens` | `2026_01_01_000051` | `SUPERSEDED_SKIP` (expired/single-use tokens) |
| 4 | `appointment_types` | 9 | No | `appointments.scheduling_type` / `purpose` | `000036`, `2026_11_09_100000` | `SUPERSEDED_SKIP` |
| 5 | `appointments` | 111 | **Yes** | `appointments`, `appointment_status_histories` | `000036`, `000040`, `2026_11_09_100000` | `MIGRATE` (re-keyed via `legacy_id_crosswalks`) |
| 6 | `appointments_archive` | 0 | No | `appointments` (`deleted_at` soft delete) | `000036` | `OBSOLETE_DROP` (empty) |
| 7 | `audit_logs` | 69 | No | `security_audit_events` | `2026_01_01_000063` | `SUPERSEDED_SKIP` (contains plaintext phone PII in SMS logs) |
| 8 | `billing` | 0 | No | `invoices` | `2026_01_01_000058` | `OBSOLETE_DROP` (empty) |
| 9 | `clinic_packages` | 4 | **Yes** | `clinic_packages` | `2026_01_01_000059` | `MIGRATE` |
| 10 | `clinical_note_amendments` | 0 | No | `clinical_note_amendments` | `2026_01_01_000050` | `CONSOLIDATE` (empty in dump; schema parity exists) |
| 11 | `contact_messages` | 1 | No | *(Public marketing site outside DENTRA app)* | — | `OBSOLETE_DROP` |
| 12 | `doctor_availability_settings` | 3 | No | `dentist_schedules`, `dentist_profiles` | `000034`, `000035` | `TRANSFORM_CONFIG` (reconfigured per branch) |
| 13 | `doctor_leaves` | 0 | No | `dentist_schedules` (exception/unavailable rows) | `000035` | `OBSOLETE_DROP` (empty) |
| 14 | `doctor_schedule` | 0 | No | `dentist_schedules` | `000035` | `OBSOLETE_DROP` (empty) |
| 15 | `doctor_schedule_exceptions` | 0 | No | `dentist_schedules` | `000035` | `OBSOLETE_DROP` (empty) |
| 16 | `doctor_status_logs` | 86 | No | `dentist_status_logs` | `2026_01_01_000042` | `SUPERSEDED_SKIP` (historical status telemetry) |
| 17 | `doctor_weekly_schedules` | 28 | No | `dentist_schedules` | `2026_01_01_000035` | `TRANSFORM_CONFIG` |
| 18 | `email_jobs` | 166 | No | `jobs`, `notification_deliveries` | `000010`, `000022` | `SUPERSEDED_SKIP` (historical queue) |
| 19 | `email_verification` | 2 | No | `patient_portal_invitations`, `workforce_invitations` | `000016`, `000064` | `OBSOLETE_DROP` (legacy self-signup) |
| 20 | `invoice_items` | 669 | **Yes** | `invoice_items` | `2026_01_01_000058` | `MIGRATE` |
| 21 | `invoices` | 64 | **Yes** | `invoices` | `2026_01_01_000058` | `MIGRATE` (reconcile totals/orphans per `09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`) |
| 22 | `ledger_edit_log` | 2 | **Yes** | `ledger_edit_logs` | `2026_01_01_000054` | `MIGRATE` |
| 23 | `login_history` | 0 | No | `security_audit_events` | `2026_01_01_000063` | `OBSOLETE_DROP` (empty) |
| 24 | `medical_records` | 31 | **Yes** | `clinical_notes` / `patient_visits` (encrypted PHI) | `000047`, `000050` | `TRANSFORM_SECURITY` (encrypt PHI) |
| 25 | `message_reads` | 7 | No | *(Internal chat retired)* | — | `OBSOLETE_DROP` |
| 26 | `messages` | 0 | No | *(Internal chat retired)* | — | `OBSOLETE_DROP` (empty) |
| 27 | `mock_accounts` | 3 | No | *(Demo payment stub retired)* | — | `OBSOLETE_DROP` |
| 28 | `notifications` | 1,171 | No | `notifications` | `2026_01_01_000019` | `SUPERSEDED_SKIP` (ephemeral in-app alerts) |
| 29 | `ortho_contracts` | 0 | No | `patient_packages` | `2026_01_01_000059` | `OBSOLETE_DROP` (empty) |
| 30 | `ortho_payments` | 0 | No | `package_payments` | `2026_01_01_000059` | `OBSOLETE_DROP` (empty) |
| 31 | `package_payments` | 12 | **Yes** | `package_payments` | `2026_01_01_000059` | `MIGRATE` |
| 32 | `password_resets` | 1 | No | Laravel password reset tokens / OIDC | `2026_01_01_000003` | `OBSOLETE_DROP` (expired token) |
| 33 | `patient_assignment_requests` | 21 | No | `patient_doctor_assignments` | `2026_11_09_100001` | `SUPERSEDED_SKIP` (resolved workflow requests) |
| 34 | `patient_assignments` | 44 | **Yes** | `patient_doctor_assignments` | `2026_11_09_100001` | `MIGRATE` |
| 35 | `patient_availability_invitations` | 5 | **Yes** | `clinical_follow_ups` | `2026_01_01_000062` | `CONSOLIDATE` (`LegacyMigrationService:2706`) |
| 36 | `patient_packages` | 10 | **Yes** | `patient_packages` | `2026_01_01_000059` | `MIGRATE` |
| 37 | `patient_release_logs` | 16 | **Yes** | `patient_release_logs` | `2026_11_09_100002` | `MIGRATE` |
| 38 | `patient_transfer_requests` | 20 | No | `patient_doctor_assignments` (`transfer_type`, `transfer_reason`) | `2026_11_09_100001` | `SUPERSEDED_SKIP` |
| 39 | `patient_visits` | 54 | **Yes** | `patient_visits`, `clinical_notes` | `000047`, `000050`, `000055` | `MIGRATE` + `TRANSFORM_SECURITY` (split & encrypt SOAP notes) |
| 40 | `payment_transactions` | 46 | **Yes** | `payment_transactions` | `2026_01_01_000058` | `MIGRATE` |
| 41 | `prescriptions` | 10 | **Yes** | `clinical_notes` (plan/prescription notes, encrypted) | `2026_01_01_000050` | `CONSOLIDATE` + `TRANSFORM_SECURITY` |
| 42 | `procedure_templates` | 10 | No | `procedure_templates` | `2026_01_01_000057` | `TRANSFORM_CONFIG` (seeded/tenant-scoped) |
| 43 | `push_subscriptions` | 1 | No | `push_subscriptions` | `000020`, `000024` | `SUPERSEDED_SKIP` (device re-subscription required) |
| 44 | `queue_ticket_counters` | 38 | No | `queue_ticket_counters` | `2026_01_01_000044` | `SUPERSEDED_SKIP` (daily runtime counters) |
| 45 | `queue_tickets` | 83 | **Yes** | `queue_tickets` | `000043`, `000049` | `MIGRATE` |
| 46 | `service_categories` | 10 | No | `procedure_templates` (category metadata) | `2026_01_01_000057` | `SUPERSEDED_SKIP` |
| 47 | `services` | 35 | No | `procedure_templates` | `2026_01_01_000057` | `SUPERSEDED_SKIP` |
| 48 | `sms_conversations` | 2 | No | `notifications`, `notification_deliveries` | `000019`, `000022` | `OBSOLETE_DROP` (Android SMS gateway retired) |
| 49 | `sms_gateways` | 1 | No | `tenant_provider_configs`, `tenant_provider_credentials` | `2026_01_01_000027` | `OBSOLETE_DROP` |
| 50 | `sms_identities` | 1 | No | `tenant_provider_configs` | `2026_01_01_000027` | `OBSOLETE_DROP` |
| 51 | `sms_messages` | 30 | No | `notification_deliveries` | `2026_01_01_000022` | `OBSOLETE_DROP` |
| 52 | `sms_outbox` | 18 | No | `jobs`, `notification_deliveries` | `000010`, `000022` | `OBSOLETE_DROP` |
| 53 | `treatment_cards` | 11 | **Yes** | `visit_treatment_ledgers` (patient-scoped) | `2026_01_01_000053` | `CONSOLIDATE` |
| 54 | `treatment_findings` | 2 | **Yes** | `visit_treatment_ledgers`, `patient_tooth_records` | `000053`, `000056` | `CONSOLIDATE` |
| 55 | `treatment_history` | 352 | **Yes** | `ledger_edit_logs` | `2026_01_01_000054` | `CONSOLIDATE` |
| 56 | `treatment_ledger_edit_logs` | 0 | No | `ledger_edit_logs` | `2026_01_01_000054` | `OBSOLETE_DROP` (empty) |
| 57 | `treatment_plan_items` | 643 | **Yes** | `visit_treatment_ledgers`, `patient_tooth_records` | `000053`, `000056`, `2026_11_09_120000` | `CONSOLIDATE` (primary active Legacy DIC rows) |
| 58 | `treatment_session_items` | 517 | **Yes** | `visit_treatment_ledgers` | `2026_01_01_000053` | `CONSOLIDATE` |
| 59 | `treatment_sessions` | 452 | **Yes** | `patient_visits` / `visit_treatment_ledgers` | `000047`, `000053` | `CONSOLIDATE` |
| 60 | `user_preferences` | 2 | No | `tenants` / `branches` clinical preferences | `2026_01_01_000062` | `SUPERSEDED_SKIP` |
| 61 | `user_suspensions` | 2 | No | `users.status`, `tenant_memberships.status` | `000003`, `000005` | `SUPERSEDED_SKIP` |
| 62 | `users` | 31 | **Yes** | `users` + `tenant_memberships` + `branch_memberships` + `dentist_profiles` (staff/doctors/admins) **AND** `patients` + `patient_branch_assignments` (patients) | `000003`, `000005`, `000006`, `000012`, `000013`, `000034` | `TRANSFORM_SECURITY` (split workforce vs patients; AES-256-GCM PII encryption + HMAC blind index + chart numbers) |
| 63 | `visit_attachments` | 4 | **Yes** | `visit_attachments` (files copied to private disk with SHA-256 verification) | `2026_01_01_000052` | `MIGRATE` + `TRANSFORM_SECURITY` |
| 64 | `visit_services` | 31 | **Yes** | `visit_treatment_ledgers` / `invoice_items` | `000053`, `000058` | `CONSOLIDATE` |
| 65 | `visit_treatment_ledger` | 1 | **Yes** | `visit_treatment_ledgers` | `000053`, `2026_11_09_120000` | `MIGRATE` |

*Note on Historical Exceptions:* Baseline `docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md` documents 13 historical anomalies (`EX-01`..`EX-13`, such as user `#50` corrupted password hash, orphan/synthetic test patients, and ledger/invoice reconciliation edge cases) handled deterministically by `LegacyMigrationService::migrateFromSqlDump()` (`php artisan clinic:migrate-legacy-data`).

---

## 3. Security & Architectural Modernization Matrix (Preserve Strictly)

| Security / Governance Control | Legacy V1 Pattern (Unsafe / Obsolete) | DENTRA V2 Hardened Control (Verified) |
| :--- | :--- | :--- |
| **PII / PHI At-Rest Protection** | Plaintext columns in `users`, `patient_visits`, `medical_records`, `audit_logs` | AES-256-GCM envelope encryption (`CryptoService`, `PatientCryptoService`) + HMAC blind indexes (`*_hash`) for search without plaintext storage |
| **Multi-Tenant & Multi-Branch Isolation** | Single flat DB, zero `tenant_id`/`branch_id` columns | Mandatory `TenantContext::require()`, `BranchContext`, `BelongsToTenant`, `BelongsToBranch`, fail-closed `403`/`404` |
| **Public Waiting Room TV** | `queue_sse.php` leaks `patient_full_name` in unauthenticated JSON | `PublicQueueDisplayController::buildQueueState()` enforces Zero-PHI invariant (codes, dentist name, status, times only) |
| **Clinical Media & Attachments** | Webroot `private/visit_attachments/` + IDOR in `serve_attachment.php` | Private Laravel `local` disk (`tenants/{tenantId}/encounters/{visitId}/`), `ClinicalAttachmentController` tenant/branch/capability checks, `nosniff`, `no-store`; signed URLs for `/api/documents/download` |
| **Clinician-Only Clinical Gate** | Loose role string checks (`doctor`/`doc`) | Active verified `DentistProfile` (`verification_status='verified'`, `status='active'`) + active `BranchMembership` (`isVerifiedDentist()`) |
| **Subscription & Plan Entitlements** | None | `EntitlementResolver` & `CapabilityResolverService` enforcing `Starter` vs `Pro` (`emr`, `clinic_billing`) and `Expired` read-only mode across UI & backend |
| **Financial Governance & Void** | Staff can void unpaid invoices; no paid refund trail; `packages_list.php` lacks CSRF | Admin/Org-Owner-only `voidInvoice()` (`org_owner`/`admin`/`branch_admin`), linked `PackagePayment` reversal, sequential `TenantSequenceService`, CSV formula-injection neutralization (`'`), mandatory CSRF |
| **Audit Trail Integrity** | Broken `AuditLogger` swallowing SQL exceptions; flat `audit_logs` | `SecurityAuditService` writing immutable structured `security_audit_events` + `AuditTrailController` (platform-operator isolated) |
| **Public Confirmation Tokens** | Predictable date-based form nonce + `confirm_runtime.log` in webroot | SHA-256 hashed single-use `appointment_tokens` (`AppointmentTokenService`), Laravel CSRF, `throttle:20,1`, Zero-PHI invalid/expired state |
| **Notifications & Messenger-First** | Direct blocking PHPMailer SMTP & Android SMS gateway | Async `NotificationOrchestratorService`, multi-provider drivers (`MetaMessengerApiDriver`, `SmtpDriver`, `MailgunDriver`, `SesDriver`, `PostmarkDriver`, `SemaphoreDriver`, `GlobeDriver`, `TwilioDriver`, `WebPushVapidDriver`), `PhiLeakDetector`, `ConsentService`, `QuotaEnforcementService` |

---

## 4. DENTRA V2 Enterprise-Only Modules (No Legacy V1 Equivalent — Keep Untouched)

The following DENTRA V2 subsystems have **no Legacy V1 equivalent** and must remain untouched during legacy parity remediation:

1. **Multi-Tenant & Multi-Branch Context Switching:** `/app/context/switch-branch`, `/app/context/switch-tenant` (`FrontendFoundationController`, `tenants`, `branches`, `tenant_memberships`, `branch_memberships`).
2. **Restricted Platform Operator Console (`/app/platform/*`):** `PlatformDashboardController`, `PlatformClinicsController`, `PlatformAccountsController`, `PlatformMonitoringController`, `PlatformSupportController`, `PlatformSettingsController`, `PlatformAuditController` (`platform.operator` middleware, zero-PHI isolated, `platform_incidents`, `platform_support_tickets`).
3. **Xoftware X Central Integration & Satellite Pairing:** `XoftwareOAuthController` (OIDC PKCE S256), `PlatformConnectionController` (`/app/platform/integrations/xoftware/*`), `SatelliteChallengeController` (`/api/v1/integration/challenge`), `WebhookController` (`/api/v1/webhooks/xoftware` with `webhook.security` Ed25519 + `processed_webhook_events`), `ReconcileCentralTenantsCommand`.
4. **Subscription & Entitlement Architecture:** `tenant_subscriptions`, `DatabaseEntitlementResolver`, `CentralEntitlementClient`, `CapabilityResolverService`, `NavigationCapabilityModel`.
5. **Tenant Data Portability Exports:** `DataExport`, `TenantDataExportService`, `DataExportAuthorizationService`, `/app/foundation/exports/*`, `/api/exports/*`, `exports:prune-expired`.
6. **Workforce & Patient Portal Invitations / Delegations:** `workforce_invitations` (`/invitations/workforce/{token}`), `patient_portal_invitations`, `patient_portal_delegations`, `PatientPortalService`.
7. **Support Access Grants & Privacy Compliance:** `tenant_support_access_grants` (`SupportAccessService`), `DataRetentionService`, `PrivacyProcessingInventoryService`, `communication_consents`.
8. **Real-Time Outbox & SSE Reconciliation:** `SseStreamController` (`/api/v1/sse`), `OutboxRelayService`, `RedisStreamService`, `SseReconciliationService`, `RelayOutboxEventsCommand`.
