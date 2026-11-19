# 04 — DENTRA MODULE AND FEATURE TRACEABILITY

**Document Reference:** `docs/capstone-audit/04-DENTRA-MODULE-AND-FEATURE-TRACEABILITY.md`  
**Audit Date:** November 15, 2026  
**Auditor Roles:** Principal Software Architect, Healthcare Systems Analyst, Senior QA Engineer  
**Classification Schema:**
- `VERIFIED IMPLEMENTED`: Code exists, routes active, database persisted, and automated tests pass with staging verification.
- `PARTIALLY IMPLEMENTED`: Core backend schema/services or basic UI exists, but full multi-role workflow or frontend interface is incomplete.
- `PLANNED`: Documented in formal project contracts/backlog with defined database structures, scheduled for future implementation sprints.
- `PROPOSED / AWAITING APPROVAL`: Documented in roadmap/master plan proposals, awaiting formal adviser/clinic approval before code authoring.
- `EXCLUDED`: Explicitly outside system boundaries by academic scope, clinical safety rules, or regulatory policy.
- `UNKNOWN`: Mentioned informally without traceable specification, code, or test evidence.

---

## 1. Traceability Matrix: Module 1 — User and Access Management

| Feature / Capability | Manuscript Section | Obsidian Task / Contract | Code Entities (Controllers, Actions, Models) | Database Tables / Migrations | Routes & Endpoints | Test Suite & Evidence | Implementation Status |
|---|---|---|---|---|---|---|:---:|
| **Central OIDC Single Sign-On** | Page 18, 20 | `WS1-017`, `WS1-019` | `XoftwareOAuthController.php`, `User.php` | `users`, `satellite_pairing_tokens`, `satellite_keys` | `/auth/xoftware-redirect`, `/auth/xoftware-callback` | `dentra_sso_boundary_security.spec.ts` | **VERIFIED IMPLEMENTED** |
| **Local Password Reset & Sessions** | Page 20 | `WS1-010`, `WS1-019` | `PasswordResetController.php`, `PlatformAccountsController.php` | `password_resets`, `sessions` | `/reset-password`, `/accounts/{user}/reset-password` | `PlatformAccountsTest.php` | **VERIFIED IMPLEMENTED** |
| **Super Admin Platform Console** | Page 18 | `WS1-019` (Role 1) | `PlatformAccountsController.php`, `PlatformClinicsController.php`, `PlatformMonitoringController.php` | `tenants`, `branches`, `security_audit_events` | `/app/platform/overview`, `/clinics`, `/monitoring`, `/accounts` | `WS1-PHASE1-SUPERADMIN-FINAL-ACCEPTANCE.md` (Screenshots `p1-superadmin-*.png`) | **VERIFIED IMPLEMENTED** |
| **Clinic Owner Admin Console** | Page 18 | `WS1-018`, `WS1-019` (Role 2) | `ClinicAdminController.php`, `FrontendFoundationController.php` | `tenants`, `branches`, `tenant_memberships`, `branch_memberships` | `/app/admin/staff`, `/doctors`, `/schedules`, `/branches`, `/roles`, `/preferences` | `ClinicOnboardingAndBrandingTest.php`, `ClinicAdminModularDashboardTest.php` (20 passed) | **VERIFIED IMPLEMENTED** |
| **Doctor Credential Verification** | Page 18 | `WS1-019` (Role 2/3) | `DentistProfile.php`, `FrontendFoundationController::verifyDentist` | `dentist_profiles` (columns `license_number`, `is_verified`, `verified_at`) | `POST /foundation/dentists/{id}/verify`, `/reject`, `/revoke` | `Role3DoctorDccAndClinicalSecurityTest.php` | **VERIFIED IMPLEMENTED** |
| **7-Factor Capability Authorization** | Page 20, 35 | `WS1-010`, `WS1-019` | `CapabilityResolverService.php`, `CapabilityResolver.php` | `tenant_memberships`, `branch_memberships` | Internal authorization service | `Role3DoctorDccAndClinicalSecurityTest.php` (37 passed) | **VERIFIED IMPLEMENTED** |
| **Audit Logging with PHI Redaction** | Page 20, 30 | `WS1-010`, `WS1-019` | `SecurityAuditService.php`, `SecurityAuditEvent.php` | `security_audit_events` | `GET /app/platform/monitoring/audit`, `GET /audit-logs` | `PatientDoctorAssignmentAndActivityTest.php` | **VERIFIED IMPLEMENTED** |
| **Multi-Tenant Data Isolation** | Implicit | `WS1-001`–`WS1-020` | `TenantContext.php`, `BranchContext.php`, `TenantScope.php` | All operational tables (`tenant_id`, `branch_id`) | Global query scopes on models | `Role3DoctorDccAndClinicalSecurityTest.php`, `PatientRegistrationAndIsolationAcceptanceTest.php` | **VERIFIED IMPLEMENTED** |

---

## 2. Traceability Matrix: Module 2 — Appointment and Follow-Up Management

| Feature / Capability | Manuscript Section | Obsidian Task / Contract | Code Entities (Controllers, Actions, Models) | Database Tables / Migrations | Routes & Endpoints | Test Suite & Evidence | Implementation Status |
|---|---|---|---|---|---|---|:---:|
| **Interactive Monthly/Weekly/Day Calendar** | Page 20 | `WS1-004` | `AppointmentCalendarController.php`, `AppointmentQuickView.tsx` | `appointments`, `dentist_schedules`, `dentist_leave_dates` | `GET /calendar`, `GET /calendar/events` | `Slice2CalendarParityTest.php` (6 passed), `AppointmentCalendar.test.tsx` (16 passed) | **VERIFIED IMPLEMENTED** |
| **Doctor Conflict & Operating Hours Check** | Page 20 | `WS1-004` | `AppointmentSlotService.php` | `dentist_schedules`, `branches` (operating hours) | `GET /calendar/slots`, `POST /appointments` | `Slice2CalendarParityTest.php` | **VERIFIED IMPLEMENTED** |
| **Appointment Lifecycle State Machine** | Page 20 | `WS1-004` | `AppointmentLifecycleController.php`, `Appointment.php` | `appointments` (`status` enum) | `PATCH /appointments/{id}/reschedule`, `POST .../confirm`, `cancel`, `no-show` | `Slice2CalendarParityTest.php` | **VERIFIED IMPLEMENTED** |
| **Start Visit from Calendar** | Page 20 | `WS1-004`, `WS1-006` | `AppointmentCalendarController::startVisit` | `appointments`, `patient_visits`, `queue_tickets` | `POST /appointments/{id}/start-visit` | `Slice2CalendarParityTest.php` (line 891 redirect to `/app/clinical/encounters/{id}`) | **VERIFIED IMPLEMENTED** |
| **Tokenized Patient Confirmation Link** | Page 20 | `WS1-004` | `AppointmentTokenService.php`, `PatientAppointmentConfirmationController.php` | `appointment_tokens` | `GET /confirm-appointment`, `POST /confirm-appointment` | `Slice2CalendarParityTest.php` | **VERIFIED IMPLEMENTED** |
| **Follow-Up Tracking & 6-Tab Center** | Page 20, 32 | `WS1-009` | `FollowUpCenterController.php`, `ClinicalFollowUp.php`, `FollowUp/Index.tsx` | `clinical_follow_ups` | `GET /follow-ups`, `PATCH /follow-ups/{id}/status` | `CompleteClinicOperationsAndParityTest.php` | **VERIFIED IMPLEMENTED** |
| **Transactional Email Reminder & Cooldown** | Page 20 | `WS1-009` | `FollowUpCenterController::remind`, `NotificationDelivery.php` | `notification_deliveries` | `POST /follow-ups/{id}/remind`, `POST .../bulk-resend` | `CompleteClinicOperationsAndParityTest.php` | **VERIFIED IMPLEMENTED** |
| **Meta Messenger Automated Push** | *Proposed* | `WS1-016` | Specification authored: `07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md` | Proposed: `tenant_messenger_connections`, `patient_messenger_links` | None active | `WS1-016-approved-roadmap-features-only-after-legacy-parity.md` (Gated) | **PLANNED** |

---

## 3. Traceability Matrix: Module 3 — Treatment Lifecycle Management

| Feature / Capability | Manuscript Section | Obsidian Task / Contract | Code Entities (Controllers, Actions, Models) | Database Tables / Migrations | Routes & Endpoints | Test Suite & Evidence | Implementation Status |
|---|---|---|---|---|---|---|:---:|
| **Walk-In Intake & Ticketing** | Page 20, 36 | `WS1-005` | `WalkInController.php`, `QueueTicketController.php`, `WalkInIntake.php` | `walk_in_intakes`, `queue_tickets` | `POST /walk-ins`, `POST /queue/tickets` | `DccLiveQueueOperationsTest.php` | **VERIFIED IMPLEMENTED** |
| **Queue Progression & Priority** | Page 20, 34 | `WS1-005` | `QueueTicketController.php`, `QueueTicket.php` | `queue_tickets` (`status` enum) | `POST /queue/call-next`, `PATCH .../assign`, `POST .../revert`, `no-show` | `DccLiveQueueOperationsTest.php` | **VERIFIED IMPLEMENTED** |
| **Doctor Command Center (DCC)** | Page 18, 20 | `WS1-005`, `WS1-019` | `DoctorCommandCenterController.php`, `CommandCenter.tsx` | `queue_tickets`, `dentist_chair_sessions`, `dentist_profiles` | `GET /app/dcc`, `GET /app/dcc/summary` | `Role3DoctorDccAndClinicalSecurityTest.php`, Playwright Scenario A | **VERIFIED IMPLEMENTED** |
| **Chairside Patient Call & Chair Session** | Page 20 | `WS1-006`, `WS1-019` | `CallQueuePatientAction.php`, `DentistChairSession.php` | `dentist_chair_sessions`, `patient_visits` | `POST /queue/tickets/{id}/call`, `POST .../accept-walkin` | `Role3DoctorDccAndClinicalSecurityTest.php`, Playwright Scenario B | **VERIFIED IMPLEMENTED** |
| **Public TV Queue Kiosk** | Page 20 | `WS1-005` | `PublicQueueDisplayController.php`, `PublicDisplay/Index.tsx` | `queue_tickets` | `GET /display/{tenant}/{branch}`, `GET .../state` | `PublicDisplay.test.tsx` (2 passed) | **VERIFIED IMPLEMENTED** |
| **Clinical Action Center (Pending Plans)** | Page 20 | `WS1-019` (Role 3) | `DoctorCommandCenterController::buildSummary` | `patient_tooth_records`, `visit_treatment_ledgers`, `clinical_follow_ups` | `GET /app/dcc` (props `plannedLedgerRows`, `proposedToothRows`) | `Role3DoctorDccAndClinicalSecurityTest.php`, Playwright Scenario A | **VERIFIED IMPLEMENTED** |
| **Encounter Completion & Atomic Handoff** | Page 20 | `WS1-006`, `WS1-019` | `CompleteClinicalEncounterAction.php`, `ClinicalWorkspaceController::complete` | `patient_visits`, `clinical_notes`, `dentist_chair_sessions`, `invoices` | `POST /clinical/encounters/{id}/complete` | `VisitCompletionTest.php`, Playwright Scenario G | **VERIFIED IMPLEMENTED** |

---

## 4. Traceability Matrix: Module 4 — Electronic Dental Records Management

| Feature / Capability | Manuscript Section | Obsidian Task / Contract | Code Entities (Controllers, Actions, Models) | Database Tables / Migrations | Routes & Endpoints | Test Suite & Evidence | Implementation Status |
|---|---|---|---|---|---|---|:---:|
| **Patient Directory & Demographics** | Page 20 | `WS1-003` | `PatientDirectoryController.php`, `Patient.php`, `RegistryShell.tsx` | `patients`, `patient_branch_assignments` | `GET /patients`, `GET /patients/{patient}`, `PATCH ...` | `PatientDoctorAssignmentAndActivityTest.php` | **VERIFIED IMPLEMENTED** |
| **AES-256-GCM Encrypted Clinical Fields** | Page 9, 22, 35 | `WS1-003`, `WS1-010` | `PatientCryptoService.php` | `allergies_ciphertext`, `medical_alerts_ciphertext`, emergency phones | `PATCH /patients/{id}/medical-alerts` | `PatientDoctorAssignmentAndActivityTest.php` (line 675) | **VERIFIED IMPLEMENTED** |
| **Doctor Assignment, Transfer & Release** | Page 18, 20 | `WS1-003`, `WS1-014` | `PatientProfileController.php`, `PatientDoctorAssignmentService.php` | `patient_doctor_assignments`, `patient_release_logs` | `POST /patients/{id}/assign-doctor`, `/transfer-doctor`, `/release-doctor` | `PatientDoctorAssignmentAndActivityTest.php` (7 passed) | **VERIFIED IMPLEMENTED** |
| **Interactive 52-Tooth FDI Odontogram** | Page 20, 33 | `WS1-006` | `ClinicalOdontogramController.php`, `SaveToothConditionAction.php`, `OdontogramChart.tsx` | `patient_tooth_records` | `GET .../odontogram`, `POST .../odontogram/conditions`, `/clear` | `OdontogramTest.php` (8 passed), Playwright Scenario D | **VERIFIED IMPLEMENTED** |
| **SOAP Notes Auto-Save & Sign/Lock** | Page 20, 31 | `WS1-006`, `WS1-019` | `ClinicalWorkspaceController.php`, `ClinicalNote.php`, `SoapNotesEditor.tsx` | `clinical_notes` (versioning, `is_locked`, `signed_by_user_id`) | `POST /clinical/encounters/{id}/notes` | `ClinicalWorkspaceTest.php` (7 passed), Playwright Scenario F | **VERIFIED IMPLEMENTED** |
| **Post-Lock Signed Clinical Amendments** | Page 21 | `WS1-006`, `WS1-019` | `ClinicalWorkspaceController::addAmendment`, `ClinicalNoteAmendment.php` | `clinical_note_amendments` | `POST /clinical/encounters/{id}/amendments` | `ClinicalWorkspaceTest.php`, Playwright Scenario F | **VERIFIED IMPLEMENTED** |
| **Digital Index Card / Treatment Ledger** | Page 20, 31 | `WS1-007` | `ClinicalLedgerController.php`, `VisitTreatmentLedger.php`, `TreatmentLedger.tsx` | `visit_treatment_ledgers`, `ledger_edit_logs` | `GET .../ledger`, `POST .../ledger` | `Slice4ClinicalWorkspaceParityTest.php` (9 passed), Playwright Scenario E | **VERIFIED IMPLEMENTED** |
| **Clinical Attachments (X-Rays & Photos)** | Page 20 | `WS1-006`, `WS1-019` | `ClinicalAttachmentController.php`, `VisitAttachment.php` | `visit_attachments` (5-image limit, private storage) | `POST .../attachments`, `GET .../attachments/{id}`, `DELETE ...` | `ClinicalEncounterParityTest.php`, Playwright Scenario E | **VERIFIED IMPLEMENTED** |
| **Automated Radiographic Diagnosis (AI)** | Page 23 | Capstone Boundary | None | None | None | Explicitly excluded by design | **EXCLUDED** |

---

## 5. Traceability Matrix: Module 5 — Billing and Payment Management

| Feature / Capability | Manuscript Section | Obsidian Task / Contract | Code Entities (Controllers, Actions, Models) | Database Tables / Migrations | Routes & Endpoints | Test Suite & Evidence | Implementation Status |
|---|---|---|---|---|---|---|:---:|
| **Formal Invoicing from Treatment Ledger** | Page 21 | `WS1-008` | `BillingInvoiceController.php`, `CreateInvoiceFromVisitAction.php` | `invoices`, `invoice_items` | `POST /billing/invoices/generate-from-visit/{id}` | `FormalInvoicingAndPaymentTest.php` (6 passed) | **VERIFIED IMPLEMENTED** |
| **Multi-Tender Payment Recording** | Page 21, 30 | `WS1-008` | `BillingInvoiceController::recordPayment`, `RecordPaymentTransactionAction.php` | `payment_transactions` (`cash`, `maya`, `gcash`, `bank_transfer`) | `POST /billing/invoices/{id}/payments` | `FormalInvoicingAndPaymentTest.php` | **VERIFIED IMPLEMENTED** |
| **Outstanding Balance Tracking** | Page 21, 34 | `WS1-008` | `Invoice.php` (running balance attributes) | `invoices` (`total_amount`, `amount_paid`, `balance_due`) | `GET /billing/invoices/{id}`, `GET .../billing-summary` | `FormalInvoicingAndPaymentTest.php` | **VERIFIED IMPLEMENTED** |
| **Invoice Voiding & Balance Restoration** | Page 21 | `WS1-008` | `VoidInvoiceAction.php`, `BillingInvoiceController::void` | `invoices` (`status = void`), `ledger_edit_logs` | `POST /billing/invoices/{id}/void` | `Slice5BillingPackagesParityTest.php` | **VERIFIED IMPLEMENTED** |
| **Clinic Treatment Packages & Installments** | Page 21, 32 | `WS1-008` | `ClinicPackageController.php`, `PatientPackageController.php` | `clinic_packages`, `patient_packages`, `patient_package_installments` | `GET /billing/packages`, `POST /patients/{id}/packages/enroll` | `ClinicPackagesAndInstallmentsParity.test.tsx` (5 passed) | **VERIFIED IMPLEMENTED** |
| **Onsite Maya Terminal Manual Recording** | Page 7, 21, 33 | `WS1-008` | `RecordPaymentTransactionAction.php` (records Maya reference #) | `payment_transactions` (`reference_number`, `method = maya`) | `POST /billing/invoices/{id}/payments` | `FormalInvoicingAndPaymentTest.php` | **VERIFIED IMPLEMENTED** |
| **Direct Maya Hardware Terminal API Driver** | Page 21 | Capstone Boundary | None (unsupported hardware protocol) | None | None | Explicitly qualified as manual recording | **NOT IMPLEMENTED / EXCLUDED** |
| **Patient Online Payment Gateway** | Page 21, 33 | `WS1-008`, `WS2-001` | Deferred to Phase 9 patient portal | None in Clinic repo (Central WS2 handles B2B Maya checkout) | None active in Clinic repo | `DENTRA_PATIENT_PORTAL_PHASE9_CONTRACT.md` | **PLANNED / DEFERRED TO PHASE 9** |

---

## 6. Traceability Matrix: Module 6 — Patient Self-Service Portal

| Feature / Capability | Manuscript Section | Obsidian Task / Contract | Code Entities (Controllers, Actions, Models) | Database Tables / Migrations | Routes & Endpoints | Test Suite & Evidence | Implementation Status |
|---|---|---|---|---|---|---|:---:|
| **Patient Portal Invitation System** | Page 21, 34 | `WS1-019` (Role 5), Phase 9 | `PatientPortalInvitation.php`, `PatientPortalService.php` | `patient_portal_invitations` (SHA-256 token hash) | Internal domain action | `PatientPortalTest.php` | **PARTIALLY IMPLEMENTED (Schema & Service Ready)** |
| **Parent/Guardian Delegation Model** | Page 21 | Phase 9 Contract | `PatientPortalDelegation.php`, `TenantRelationshipInvariantService.php` | `patient_portal_delegations` (`scope` set, `guardian_user_id`) | Internal authorization service | `PatientTenantIsolationTest.php` | **PARTIALLY IMPLEMENTED (Schema & Invariant Ready)** |
| **Patient Self-View Capabilities** | Page 21 | `WS1-019` | `CapabilityResolverService.php` (`.view_own` checks) | `users` (`role = patient`) | Authorization gates ready | `Role3DoctorDccAndClinicalSecurityTest.php` (verified 403 on staff/dcc) | **PARTIALLY IMPLEMENTED (Capability Engine Ready)** |
| **Patient Portal Frontend Web Interface** | Page 21, 34 | Phase 9 Contract | None active | None | None active (`/portal/*` deferred) | `DENTRA_PATIENT_PORTAL_PHASE9_CONTRACT.md` | **PLANNED / DEFERRED TO PHASE 9** |
| **Online Appointment Self-Booking UI** | Page 21 | Phase 9 Contract | None active | None | None active | `DENTRA_PATIENT_PORTAL_PHASE9_CONTRACT.md` | **PLANNED / DEFERRED TO PHASE 9** |
| **PWA Mobile/Desktop Installation** | Page 5, 21, 35 | `WS1-012` | `manifest.json`, `sw.js` | None | Web manifest endpoint | Browser audit verified | **VERIFIED IMPLEMENTED** |
| **AI-Assisted Aesthetic Education** | *Proposed* | 12-Month Plan (Stage 3B) | Architecture proposal only: `docs/planning/STAGE-3-PATIENT-SMILE-STUDIO-REQUIREMENTS.md` | Proposed: `aesthetic_procedures`, `ai_interactions` | None active | Zero code currently implemented | **PROPOSED / AWAITING APPROVAL** |
| **Virtual Smile Studio (2D Overlay)** | *Proposed* | 12-Month Plan (Stage 3C) | Architecture proposal only: `docs/planning/STAGE-3-PATIENT-SMILE-STUDIO-REQUIREMENTS.md` | Proposed: `smile_preview_sessions`, `smile_preview_assets` | None active | Zero code currently implemented | **PROPOSED / AWAITING APPROVAL** |
