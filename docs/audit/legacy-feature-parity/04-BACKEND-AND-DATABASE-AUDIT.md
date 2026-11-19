# 04 — Backend Architecture, API & Database Persistence Audit

**Scope:** Laravel 12 Backend (`routes/web.php`, `routes/api.php`, `routes/console.php`, `41` Controllers, `67` Eloquent Models, `app/Domains/*`, `75` Database Migrations).

---

## 1. Domain & Controller Architecture Overview

DENTRA V2 organizes business logic cleanly inside `app/Domains/` (Actions + Services) invoked by thin HTTP controllers (`app/Http/Controllers/Web/*` and `Api/*`):
- **Patient (`app/Domains/Patient/`):** `RegisterPatientAction`, `UpdatePatientAction`, `PatientDoctorAssignmentService`, `PatientDirectoryService`, `PatientProfileService`, `PatientDuplicateDetector`, `PatientCryptoService`, `PhoneNormalizationService`.
- **Appointment (`app/Domains/Appointment/`):** `CreateAppointmentAction`, `CreateOpenTimeAppointmentAction`, `RescheduleAppointmentAction`, `AppointmentLifecycleService`, `AppointmentTokenService`, `CalendarChangePublisher`, `DentistAvailabilityService`.
- **Queue (`app/Domains/Queue/`):** `CheckInQueueTicketAction`, `RegisterWalkInArrivalAction`, `ClaimNextQueuePatientAction`, `AssignAlternateDentistAction`, `RevertQueueTicketAction`, `MarkQueueNoShowAction`.
- **Clinical (`app/Domains/Clinical/`):** `InitializeClinicalEncounterAction`, `CompleteClinicalEncounterAction`, `GetPatientOdontogramAction`, `SaveToothConditionAction`, `GetProcedureTemplatesAction`, `WorkspaceController`, `ClinicalLedgerController`, `ClinicalOdontogramController`, `ClinicalAttachmentController`.
- **Billing (`app/Domains/Billing/`):** `CreateClinicPackageAction`, `UpdateClinicPackageAction`, `ArchiveClinicPackageAction`, `EnrollPatientPackageAction`, `RecordPackagePaymentAction`, `CreateInvoiceFromVisitAction`, `RecordPaymentTransactionAction`, `TenantSequenceService`.
- **Follow-Up & Notifications (`app/Domains/Notification/`):** `FollowUpCenterController`, `TransactionalEmailService`, `SendAppointmentConfirmationEmailJob`.
- **Subscription & Security (`app/Domains/Subscription/`):** `CapabilityResolverService`, `EntitlementResolver`, `TenantContext`, `BranchContext`.
- **Migration (`app/Domains/Migration/`):** `LegacySqlDumpParser`, `LegacyMigrationService`, `MigrateLegacyClinicDataCommand`.

---

## 2. Database Schema & Persistence Verification (`75` Migrations)

All `75` migrations execute cleanly (`php artisan migrate:status` verified green on both local and staging). Key data integrity invariants verified in code & tests:

1. **Tenant & Branch Scoping:** `TenantContext::current()` / `BranchContext::current()` enforce strict multi-tenant & branch isolation (`tenant_id` on every clinical/financial model; cross-tenant probes return `403`/`404`).
2. **AES-256-GCM PII & PHI Encryption + HMAC Search:**
   - `patients` stores `email_ciphertext`, `phone_ciphertext`, `allergies_ciphertext`, `medical_alerts_ciphertext` + `email_lookup_hmac`, `phone_lookup_hmac`.
   - `clinical_notes` encrypts clinical SOAP text at rest.
3. **Atomic Financial & Sequence Guarantees:**
   - `tenant_chart_sequences` allocates immutable sequential chart numbers per tenant.
   - `tenant_invoice_sequences` allocates `INV-YYYYMMDD-XXXX` and `PAY-YYYYMMDD-XXXX` inside database transactions.
   - `appointment_idempotency_keys` and cache idempotency keys (`patient_reg_idem:{tenant}:{key}`) prevent duplicate submissions on double clicks/retries.
4. **Immutable Audit Trails:**
   - `ledger_edit_logs`: records pre/post diff JSON on every ledger creation, adjustment, or deletion (`ClinicalLedgerController.php:263,338,356`).
   - `clinical_note_amendments`: append-only post-lock SOAP amendments (`ClinicalWorkspaceController::addAmendment`).
   - `patient_doctor_assignments` & `patient_release_logs`: full assignment transfer & release provenance, plus `appointment_status_histories` and `queue_assignment_logs` updated atomically on transfer (`PatientDoctorAssignmentService::transferDoctor`).
   - `security_audit_events`: sanitized PHI-free security, export, billing void, bulk resend, and clinical access audit events.
5. **Private Storage Security:** `visit_attachments` streams binaries from `Storage::disk('local')` (`app/private/tenants/...`) via `ClinicalAttachmentController::show` with `X-Content-Type-Options: nosniff` and no public disk exposure.

---

## 3. Verified Backend Findings & Discrepancies

| Finding ID | Location | Verified Observation | Impact |
| :--- | :--- | :--- | :--- |
| **BE-01 (`GAP-01`)** | `ClinicalLedgerController.php:150-245` vs `InitializeClinicalEncounterAction.php:60-66` | `ClinicalLedgerController::save` allows payment-only collection by `staff` (`$canCollectPayment && !$canClinicalWrite`), rejecting clinical field edits with `403`. However, `InitializeClinicalEncounterAction::execute` (`commit 0445096`) blocks `staff` from accessing the workspace (`403 UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS`), leaving `staff` with no Digital Index Card payment input screen (staff must use `/app/billing` instead). | **P1 Role Conflict** (`CONFLICT`) |
| **BE-02 (`GAP-02`)** | `AuditTrailController.php:212` vs `ClinicalLedgerController.php` | `LedgerEditLog` is persisted accurately on ledger mutations and queried inside Patient Activity Timeline (`/app/patients/{id}/activity`), but no dedicated ledger-audit modal endpoint or Workspace/Profile modal consumes it inside the Digital Index Card. | **P2 UI Gap** (`BACKEND ONLY`) |
| **BE-03 (`GAP-03`)** | `FollowUpCenterController.php:118-131,207-244` | `FollowUpCenterController@index` builds `with_balance` tab strictly over `$allBranchAppointments` (last 250 appts). Patients who incurred unpaid walk-in clinical charges or unpaid `patient_packages` without a matching appointment row in that query are omitted from `With Balance`; `date_from`/`date_to` filter is absent; `bulkResendPendingConfirmations` operates globally rather than accepting selected IDs. | **P2 Functional Partial** (`PARTIALLY IMPLEMENTED`) |
| **BE-04 (`GAP-04`)** | `BillingInvoiceController.php:70-133` | Queries `invoices` (including `source=package`), but does not pass enrolled `patient_packages` summary list (`Active Balance`, `Contract`, `Paid`, `Remaining`) for the bottom Billing Packages table shown in Staff Manual pp. 86–88. | **P2 Missing Section** (`MISSING`) |
| **BE-05 (`GAP-05`)** | `StorePatientRequest.php:59-63` | Enforces `'gender' => ['required', ...]` and `'email' => ['nullable', ...]`, whereas Staff/Doctor Manuals pp. 34–35 specify Email Required & Gender Optional. | **P2 Validation Conflict** (`CONFLICT`) |
| **BE-06 (`GAP-06`)** | `PatientDirectoryController.php:334` | Validates `'reason' => ['required', 'string', 'min:3', 'max:500']` on `releaseDoctor`, whereas Staff Manual p. 46 / Doctor Manual p. 47 label `Release Reason (Optional)`. | **P2 Validation Conflict** (`CONFLICT`) |
| **BE-07 (`GAP-08`)** | `routes/console.php` (`lines 1-21`) | Only schedules `clinic:evaluate-reminders`, `calendar:prune-changes`, `exports:prune-expired`. No scheduled Artisan command marks elapsed unarrived appointments as `no_show`. | **P2 Scheduler Partial** (`PARTIALLY IMPLEMENTED`) |
| **BE-08 (Note)** | `SubscriptionLifecycleReconciliationTest.php` (documented in `WS1-019` report) | Pre-existing webhook expectation mismatch (`L816` expects `200` on unknown tenant while `WebhookController` intentionally rejects with `422 UNRESOLVED_TENANT_BINDING` since `d5c2c33`). Unrelated to clinical parity. | Informational |
