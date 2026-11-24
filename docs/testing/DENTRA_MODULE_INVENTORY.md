# DENTRA V2 — Complete Module Inventory (A through Z)

**Document ID:** `docs/testing/DENTRA_MODULE_INVENTORY.md`  
**Phase:** Phase Two — Complete Module Inventory  
**Date:** 2026-11-24  
**Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2)

---

## Module Summary Index (A–Z)

| Code | Module Name | Primary Routes | Primary Roles | Subscription Gate |
|---|---|---|---|---|
| **A** | Authentication & Onboarding | `/login`, `/auth/xoftware-redirect`, `/auth/xoftware-callback`, `/logout`, `/reset-password/{token}` | All Roles / Guest | Public / Central OIDC |
| **B** | Organization & Clinic Provisioning | `/auth/xoftware-callback` (JIT bootstrap), `dentra:reconcile-organization` | `org_owner`, `system` | Active / Trial Central Entitlement |
| **C** | Home & Role Dashboards | `/`, `/app`, `/app/home`, `/app/more`, `/app/foundation` | `org_owner`, `admin`, `doctor`, `staff` | Any (Read-Only Banner if Expired) |
| **D** | Patient Registration & Directory | `GET /app/patients`, `POST /app/patients`, `GET /app/patients/activity-feed` | `org_owner`, `admin`, `doctor`, `staff` | `patient_management` (Write blocked if Expired) |
| **E** | Patient Profiles & Doctor Assignments | `GET/PATCH /app/patients/{patient}`, `/assign-doctor`, `/transfer-doctor`, `/release-doctor`, `/medical-alerts` | `org_owner`, `admin`, `doctor`, `staff` | `patient_management` |
| **F** | Dentist Profiles & Verification | `GET /app/admin/doctors`, `POST /app/foundation/dentists/{userId}/credentials`, `/verify`, `/reject`, `/revoke`, `/schedule` | `org_owner`, `admin` (Verify); `doctor` (View/Own) | `standard_operations` |
| **G** | Appointments & Calendar | `GET /app/calendar*`, `POST /app/appointments`, `PATCH /app/appointments/{id}/reschedule`, `/confirm`, `/cancel`, `/no-show`, `/confirm-appointment` | `org_owner`, `admin`, `doctor`, `staff`, Public Token | `appointments` |
| **H** | Check-In & Walk-In Registration | `POST /app/walk-ins`, `GET /app/walk-ins/today`, `POST /app/queue/tickets` | `org_owner`, `admin`, `doctor`, `staff` | `queue` / `standard_operations` |
| **I** | Reception Queue & Public Waiting TV | `GET /app/staff/dashboard`, `GET /app/reception`, `PATCH /app/queue/tickets/{id}/assign`, `/cancel`, `/display/{tenant}/{branch}` | `org_owner`, `admin`, `staff`, Public Display | `queue` / `standard_operations` |
| **J** | Doctor Command Center (DCC) | `GET /app/dcc`, `GET /app/dcc/summary`, `POST /app/queue/call-next`, `/call`, `/accept-walkin`, `/revert`, `/no-show`, `POST /app/dentists/status` | Verified `doctor` (or Solo-Practice Admin) | `emr` / `queue` |
| **K** | Clinical Encounter Workspace | `GET /app/clinical/patients/{patient}/workspace`, `GET /app/clinical/encounters/{visit}`, `POST /app/clinical/encounters/{visit}/complete`, `/receipt/send` | Verified `doctor` (or Solo-Practice Admin) | `emr` |
| **L** | Clinical Notes & SOAP Amendments | `POST /app/clinical/encounters/{visit}/notes`, `POST /app/clinical/encounters/{visit}/amendments` | Verified `doctor` (or Solo-Practice Admin) | `emr` |
| **M** | Odontogram & Procedure Templates | `GET /app/clinical/encounters/{visit}/odontogram`, `POST .../odontogram/conditions`, `POST .../odontogram/clear`, `GET /app/clinical/procedure-templates` | Verified `doctor` (or Solo-Practice Admin) | `emr` |
| **N** | Treatment Planning & Digital Index Card (Ledger) | `GET /app/clinical/encounters/{visit}/ledger`, `POST /app/clinical/encounters/{visit}/ledger` | Verified `doctor` (Full); `staff` (Payment-only) | `emr` |
| **O** | Clinical Attachments & Patient Documents | `POST/GET/DELETE /app/clinical/encounters/{visit}/attachments*`, `POST/GET/DELETE /app/patients/{patient}/documents*`, `GET /api/documents/download` | Verified `doctor`, authorized `staff`/`admin` | `emr` |
| **P** | Billing, Invoices, Payments & POS | `GET /app/billing`, `GET /app/billing/invoices/{invoice}`, `POST .../generate-from-visit/{visit}`, `POST .../payments`, `POST .../void`, `POST .../email-receipt` | `org_owner`, `admin`, `staff`, `doctor` (view/POS) | `clinic_billing` (Pro Plan) |
| **Q** | Clinic Packages, Enrollment & Installments | `GET/POST/PUT /app/billing/packages*`, `GET/POST /app/patients/{patient}/packages*`, `POST /app/patients/packages/{id}/payments`, `GET /app/admin/packages-services` | `org_owner`, `admin`, `staff`, `doctor` | `clinic_billing` (Pro Plan) |
| **R** | Follow-Up Center & Availability Portal | `GET/POST /app/follow-ups*`, `PATCH /app/follow-ups/{id}/status`, `/remind`, `/bulk-resend`, `/invite-patient`, `/payment-remind`, `GET/POST /portal/availability/{token}` | `org_owner`, `admin`, `doctor`, `staff`, Public Token | `follow_up` |
| **S** | Reminders, In-App Notifications & Webhooks | `GET /app/notifications`, `POST /app/notifications/read-all`, `POST /app/notifications/{id}/read`, `POST /api/v1/actions/{token}`, `POST /api/v1/webhooks/provider/{channel}/{driver}` | All Authenticated Roles | `standard_operations` |
| **T** | Workforce Management (Staff, Invitations, Matrix, Roles) | `GET /app/admin/workforce`, `/staff`, `/invitations`, `/schedules`, `/staff-matrix`, `/roles`, `POST /app/foundation/invitations*`, `PATCH /app/foundation/members/{userId}*`, `/invitations/workforce/{token}*` | `org_owner`, `admin`, `branch_admin` | `standard_operations` |
| **U** | Branches & Operatories | `GET /app/admin/branches`, `POST /app/foundation/branches`, `PATCH/POST /app/foundation/branches/{branchId}`, `POST /app/context/switch-branch` | `org_owner`, `admin` | `standard_operations` (Quota: `max_branches`) |
| **V** | Organization Administration & Context Switching | `GET /app/admin`, `GET /app/foundation`, `POST /app/context/switch-tenant`, `GET /app/profile`, `PATCH /app/profile`, `POST /app/profile/password` | `org_owner`, `admin`, All Roles (own profile) | Any |
| **W** | Settings, Clinical Preferences & Branding | `GET /app/admin/settings`, `GET /app/admin/preferences`, `POST /app/foundation/clinical-preferences`, `POST/DELETE /app/foundation/clinic-branding` | `org_owner`, `admin` | `standard_operations` |
| **X** | Subscription, Entitlements & Central Webhooks | `GET /api/navigation`, `GET /api/tenant`, `POST /api/v1/webhooks/xoftware`, `POST /api/v1/integration/challenge` | `org_owner`, `admin`, M2M Webhook | Central Authority / Ed25519 + HMAC |
| **Y** | Platform Administration & Satellite Pairing | `GET /app/platform*`, `/overview`, `/monitoring*`, `/accounts*`, `/clinics*`, `/support*`, `/settings`, `POST /app/platform/integrations/xoftware/*` | `platform_operator` (`system` / Super Admin, Zero-PHI) | Platform Operator Claim |
| **Z** | Audit Logs, Management Reports & Data Exports | `GET /app/audit-logs`, `GET /app/admin/reports`, `GET /app/admin/exports`, `POST /app/foundation/exports`, `GET /app/foundation/exports/{export}/download`, `POST /api/exports` | `org_owner`, `admin` | `reports`, `data_export` (Allowed even when Expired) |

---

## Detailed Module Breakdown (A through Z)

### A. Authentication & Onboarding
- **Routes:** `GET /`, `GET /login`, `POST /login`, `GET /auth/xoftware-redirect`, `GET /auth/xoftware-callback`, `POST /auth/xoftware-callback`, `POST /logout`, `GET /reset-password/{token}`, `POST /reset-password`, `POST /dev/session-login` (local/testing only).
- **Frontend Components:** `Pages/Auth/LoginNotice.tsx`, `Pages/Auth/ResetPassword.tsx`, `Pages/Errors/RestrictedAccess.tsx`.
- **Backend Controllers:** `XoftwareOAuthController`, `PasswordResetController`, `FrontendFoundationController`.
- **Services & Domain Actions:** `XoftwareJwtValidator`, `ExternalIdentityService`, `SecurityAuditService`.
- **Database Entities:** `users`, `external_identities`, `personal_access_tokens`, `password_reset_tokens`, `security_audit_events`.
- **Applicable Roles:** Guest -> Authenticated (`org_owner`, `admin`, `branch_admin`, `doctor`, `staff`, `platform_operator`).
- **Required Subscription Entitlements:** Valid Central organization entitlement (`active`, `trial`, `past_due`, or `expired` for read-only continuity).
- **Existing Tests:** `tests/Feature/Auth/XoftwareSSOFlowTest.php`, `tests/Feature/Auth/DirectLoginAndLogoutTest.php`, `tests/e2e/root-redirect-and-auth.spec.ts`, `tests/e2e/dentra_sso_boundary_security.spec.ts`.
- **Dependencies:** Module B (Provisioning), Module X (Entitlements).

### B. Organization & Clinic Provisioning
- **Routes:** Invoked automatically during `GET /auth/xoftware-callback` when an authoritative Central `owner` / `org_owner` logs in for an organization (`xoftware_org_id`) not yet provisioned in DENTRA, or via CLI reconciliation.
- **Frontend Components:** `Components/Admin/ClinicOnboardingWizard.tsx`.
- **Backend Controllers:** `XoftwareOAuthController::resolveTenantAndRole`.
- **Services & Domain Actions:** `TenantProvisioningService::provisionFromCentralAssertion`, `TenantProvisioningService::reconcileOrganization`, `CentralEntitlementClient::assertEntitlements`.
- **Database Entities:** `tenants`, `branches`, `tenant_subscriptions`, `tenant_memberships`, `branch_memberships`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `system`.
- **Required Subscription Entitlements:** Central assertion `authorized = true` and `commercial_status IN ('active', 'trial', 'past_due')`.
- **Existing Tests:** `tests/Feature/Auth/AutomaticClinicOnboardingTest.php`, `tests/Feature/Admin/ClinicOnboardingAndBrandingTest.php`.
- **Dependencies:** Module A (OIDC Auth), Module X (Central Entitlement Client).

### C. Home & Role Dashboards
- **Routes:** `GET /app`, `GET /app/home`, `GET /app/more`, `GET /app/foundation`, `GET /app/admin`.
- **Frontend Components:** `Pages/Home/Index.tsx`, `Pages/More/Index.tsx`, `Pages/Admin/Dashboard.tsx`, `Components/Home/AdminHomeView.tsx`, `Layouts/AppShellLayout.tsx`.
- **Backend Controllers:** `MobileHomeController`, `ClinicAdminController`, `FrontendFoundationController`.
- **Services & Domain Actions:** `NavigationCapabilityModel`, `CapabilityResolverService`, `DatabaseEntitlementResolver`.
- **Database Entities:** `tenants`, `branches`, `tenant_subscriptions`, `appointments`, `queue_tickets`, `patient_visits`, `invoices`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `doctor`, `staff`.
- **Required Subscription Entitlements:** Accessible in all states (renders read-only expiration banner when subscription is `expired` / `suspended`).
- **Existing Tests:** `tests/Feature/Mobile/Stage8MobileHomeAndMoreTest.php`, `tests/Feature/Admin/ClinicAdminModularDashboardTest.php`, `tests/e2e/stage8_mobile_app_experience.spec.ts`.
- **Dependencies:** Module A, Module X.

### D. Patient Registration & Directory
- **Routes:** `GET /app/patients`, `GET /app/patients-shell`, `POST /app/patients`, `GET /app/patients/activity-feed`.
- **Frontend Components:** `Pages/Patients/RegistryShell.tsx`, `Pages/Patients/Components/MobilePatientCard.tsx`.
- **Backend Controllers:** `PatientDirectoryController`, `PatientRegistrationController`.
- **Services & Domain Actions:** `PatientDirectoryService`, `RegisterPatientAction`, `PatientFinancialSummaryService`.
- **Database Entities:** `patients`, `patient_branch_assignments`, `patient_doctor_assignments`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `doctor`, `staff`.
- **Required Subscription Entitlements:** `patient_management` (Read allowed when expired; `POST /app/patients` requires active operational subscription).
- **Existing Tests:** `tests/e2e/patient-directory.spec.ts`, `tests/e2e/patient-registration.spec.ts`, `tests/e2e/patient-editing-duplicates.spec.ts`, `tests/e2e/slice1_full_parity_local.spec.ts`.
- **Dependencies:** Module C, Module U (Branch Context).

### E. Patient Profiles & Patient Assignments
- **Routes:** `GET /app/patients/{patient}`, `PATCH /app/patients/{patient}`, `GET /app/patients/{patient}/activity`, `POST /app/patients/{patient}/assign-doctor`, `POST /app/patients/{patient}/transfer-doctor`, `POST /app/patients/{patient}/release-doctor`, `PATCH /app/patients/{patient}/medical-alerts`, `POST /app/patients/{patient}/notes`.
- **Frontend Components:** `Pages/Patients/RegistryShell.tsx` (7-tab modal), `Pages/Patients/Workspace.tsx`, `Pages/Patients/Components/EditPatientDrawer.tsx`, `Pages/Patients/Components/Tabs/{OverviewTab,AppointmentsTab,PackageTab,LedgerTab,BillingTab,DocumentsTab,TimelineTab}.tsx`.
- **Backend Controllers:** `PatientDirectoryController`, `AuditTrailController`.
- **Services & Domain Actions:** `PatientDoctorAssignmentService`, `UpdatePatientAction`, `PatientFinancialSummaryService`.
- **Database Entities:** `patients`, `patient_doctor_assignments`, `patient_release_logs`, `appointments`, `queue_tickets`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `doctor`, `staff`.
- **Required Subscription Entitlements:** `patient_management`.
- **Existing Tests:** `tests/Feature/Patient/PatientDoctorAssignmentAndActivityTest.php`, `tests/Feature/Patient/PatientWorkspaceAndDocumentTest.php`.
- **Dependencies:** Module D, Module F (Verified Dentist).

### F. Dentist Profiles & Verification
- **Routes:** `GET /app/admin/doctors`, `POST /app/foundation/dentists/{userId}/credentials`, `POST /app/foundation/dentists/{userId}/schedule`, `POST /app/foundation/dentists/{userId}/verify`, `POST /app/foundation/dentists/{userId}/reject`, `POST /app/foundation/dentists/{userId}/revoke`.
- **Frontend Components:** `Pages/Admin/Doctors.tsx`, `Pages/Admin/Workforce.tsx`, `Components/Admin/DentistCredentialsModal.tsx`, `Components/Admin/DentistScheduleModal.tsx`.
- **Backend Controllers:** `ClinicAdminController`, `FrontendFoundationController`.
- **Services & Domain Actions:** `DentistProfile::verify`, `DentistProfile::reject`, `DentistProfile::revoke`, `DentistAvailabilityService`.
- **Database Entities:** `dentist_profiles`, `dentist_schedules`, `tenant_memberships`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin` (Verification authority; self-verification prohibited in `team_based` mode, permitted for `org_owner`/`admin` in `solo_practice` mode).
- **Required Subscription Entitlements:** `standard_operations`.
- **Existing Tests:** `tests/Feature/AuthorizationAndEntitlementRepairTest.php`, `tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php`.
- **Dependencies:** Module T (Workforce).

### G. Appointments & Calendar
- **Routes:** `GET /app/calendar`, `GET /app/calendar/events`, `GET /app/calendar/patients`, `GET /app/calendar/day-count`, `GET /app/calendar/stream`, `GET /app/calendar/stream/status`, `GET /app/calendar/slots`, `POST /app/appointments`, `PATCH /app/appointments/{appointment}/reschedule`, `GET /app/appointments/{appointment}/billing-summary`, `POST /app/appointments/{appointment}/start-visit`, `POST /app/appointments/{appointment}/confirm`, `POST /app/appointments/{appointment}/cancel`, `POST /app/appointments/{appointment}/no-show`, `POST /app/appointments/{id}/remind`, `POST /app/appointments/{id}/resend-confirmation`, `GET /confirm-appointment`, `POST /confirm-appointment`.
- **Frontend Components:** `Pages/Appointments/Calendar.tsx`, `Pages/Appointments/CreateAppointmentModal.tsx`, `Pages/Appointments/PatientConfirmation.tsx`, `Pages/Appointments/Components/{ClinicCalendar,CalendarToolbar,CalendarSidebar,AppointmentQuickView,AppointmentEvent,MobileAgendaView,MiniCalendar,CalendarLegend}.tsx`.
- **Backend Controllers:** `AppointmentCalendarController`, `AppointmentLifecycleController`, `CalendarStreamController`, `PatientAppointmentConfirmationController`.
- **Services & Domain Actions:** `CreateAppointmentAction`, `CreateOpenTimeAppointmentAction`, `RescheduleAppointmentAction`, `DentistAvailabilityService`, `CalendarChangePublisher`, `AppointmentTokenService`.
- **Database Entities:** `appointments`, `appointment_status_histories`, `calendar_change_events`, `notification_deliveries`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `doctor`, `staff`, Public Patient (token confirmation).
- **Required Subscription Entitlements:** `appointments`.
- **Existing Tests:** `tests/Feature/Appointment/AppointmentSchedulingTest.php`, `tests/Feature/Appointment/AppointmentLifecycleTest.php`, `tests/Feature/Appointment/OpenTimeAppointmentTest.php`, `tests/Feature/Appointment/AppointmentConfirmationLoopTest.php`, `tests/e2e/slice2_calendar_parity_local.spec.ts`.
- **Dependencies:** Module D (Patients), Module F (Dentists).

### H. Check-In & Walk-In Registration
- **Routes:** `POST /app/walk-ins`, `GET /app/walk-ins/today`, `POST /app/queue/tickets`.
- **Frontend Components:** `Pages/Staff/Dashboard.tsx` (Inline Walk-In Intake Card + `#walkinSuccessModal`), `Pages/DCC/CommandCenter.tsx` (Add Walk-In Modal + Floating `+` trigger `btn-floating-add-walkin`), `Components/Queue/ThermalTicketSlip.tsx`.
- **Backend Controllers:** `WalkInIntakeController`, `QueueTicketController`.
- **Services & Domain Actions:** `CheckInQueueTicketAction`.
- **Database Entities:** `queue_tickets`, `queue_assignment_logs`, `appointments`, `calendar_change_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `doctor`, `staff`.
- **Required Subscription Entitlements:** `queue` / `standard_operations`.
- **Existing Tests:** `tests/Feature/Appointment/WalkInIntakeTest.php`, `tests/e2e/open_time_and_walk_in.spec.ts`, `tests/e2e/walkin_ticket_and_public_display.spec.ts`.
- **Dependencies:** Module D (Patients), Module G (Appointments).

### I. Reception Queue & Public Waiting TV
- **Routes:** `GET /app/staff/dashboard`, `GET /app/reception`, `PATCH /app/queue/tickets/{ticket}/assign`, `POST /app/queue/tickets/{ticket}/cancel`, `GET /app/queue/public-display`, `GET /app/queue/public-display/state`, `GET /display/{tenantSlug}/{branchSlug}`, `GET /display/{tenantSlug}/{branchSlug}/state`.
- **Frontend Components:** `Pages/Staff/Dashboard.tsx`, `Pages/Queue/PublicDisplay.tsx`.
- **Backend Controllers:** `StaffDashboardController`, `QueueTicketController`, `PublicQueueDisplayController`.
- **Services & Domain Actions:** `CheckInQueueTicketAction`, `DoctorStatusService`.
- **Database Entities:** `queue_tickets`, `queue_assignment_logs`, `dentist_profiles`, `dentist_chair_sessions`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `staff`, Public Waiting Room Display (Zero-PHI).
- **Required Subscription Entitlements:** `queue`.
- **Existing Tests:** `tests/Feature/Queue/QueueManagementTest.php`, `tests/Feature/Queue/PublicWaitingScreenAndRoleParityTest.php`, `tests/e2e/slice3_queue_reception_dcc_local.spec.ts`.
- **Dependencies:** Module H (Check-In/Walk-In).

### J. Doctor Command Center (DCC)
- **Routes:** `GET /app/dcc`, `GET /app/dcc/summary`, `POST /app/queue/call-next`, `POST /app/queue/tickets/{ticket}/call`, `POST /app/queue/tickets/{ticket}/accept-walkin`, `POST /app/queue/tickets/{ticket}/revert`, `POST /app/queue/tickets/{ticket}/no-show`, `POST|PATCH /app/dentists/status`.
- **Frontend Components:** `Pages/DCC/CommandCenter.tsx`.
- **Backend Controllers:** `DoctorCommandCenterController`, `QueueTicketController`, `DentistStatusController`.
- **Services & Domain Actions:** `CallQueuePatientAction`, `RevertQueueTicketAction`, `MarkQueueNoShowAction`, `DoctorStatusService`.
- **Database Entities:** `queue_tickets`, `dentist_chair_sessions`, `patient_visits`, `appointments`, `dentist_profiles`.
- **Applicable Roles:** Verified `doctor` (or `org_owner`/`admin`/`branch_admin` in `solo_practice` mode).
- **Required Subscription Entitlements:** `emr` / `queue`.
- **Existing Tests:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php`, `tests/Feature/Queue/Slice3ReceptionAndDccParityTest.php`, `tests/e2e/reception_and_dcc_queue.spec.ts`.
- **Dependencies:** Module F (Verified Dentist), Module I (Reception Queue).

### K. Clinical Encounter Workspace
- **Routes:** `GET /app/clinical/patients/{patient}/workspace`, `GET /app/clinical/encounters/{visit}`, `POST /app/clinical/encounters/{visit}/complete`, `POST /app/clinical/encounters/{visit}/receipt/send`.
- **Frontend Components:** `Pages/Clinical/Workspace.tsx`, `Components/Clinical/ClinicalActionToolbar.tsx`, `Components/Clinical/CompleteVisitModal.tsx`, `Components/Clinical/VisitReceiptModal.tsx`.
- **Backend Controllers:** `ClinicalWorkspaceController`.
- **Services & Domain Actions:** `InitializeClinicalEncounterAction`, `CompleteClinicalEncounterAction`, `CreateInvoiceFromVisitAction`, `TransactionalEmailService`.
- **Database Entities:** `patient_visits`, `dentist_chair_sessions`, `queue_tickets`, `appointments`, `clinical_follow_ups`, `invoices`, `payment_transactions`, `security_audit_events`.
- **Applicable Roles:** Verified `doctor` (or Solo-Practice Clinician); `staff` (limited view/payment access where authorized).
- **Required Subscription Entitlements:** `emr`.
- **Existing Tests:** `tests/Feature/Clinical/ClinicalEncounterParityTest.php`, `tests/Feature/FinancialIntegrityIncidentTest.php`, `tests/e2e/slice4_clinical_workspace_local.spec.ts`.
- **Dependencies:** Module J (DCC), Module L (SOAP), Module M (Odontogram), Module N (Ledger), Module P (Billing).

### L. Clinical Notes & SOAP
- **Routes:** `POST /app/clinical/encounters/{visit}/notes`, `POST /app/clinical/encounters/{visit}/amendments`.
- **Frontend Components:** `Pages/Clinical/Workspace.tsx` (SOAP Notes section + Timeline & Amendments drawer), `Components/Clinical/PatientLogsSection.tsx`.
- **Backend Controllers:** `ClinicalWorkspaceController::saveNotes`, `ClinicalWorkspaceController::addAmendment`.
- **Services & Domain Actions:** Optimistic locking (`version`), clinical sign & lock (`is_locked`, `locked_at`, `locked_by`), immutable post-lock amendments.
- **Database Entities:** `clinical_notes`, `clinical_note_amendments`, `security_audit_events`.
- **Applicable Roles:** Verified `doctor` (or Solo-Practice Clinician).
- **Required Subscription Entitlements:** `emr`.
- **Existing Tests:** `tests/Feature/Clinical/ClinicalEncounterParityTest.php`.
- **Dependencies:** Module K (Clinical Workspace).

### M. Odontogram & Procedure Templates
- **Routes:** `GET /app/clinical/encounters/{visit}/odontogram`, `POST /app/clinical/encounters/{visit}/odontogram/conditions`, `POST /app/clinical/encounters/{visit}/odontogram/clear`, `GET /app/clinical/procedure-templates`, `POST /app/foundation/procedure-templates`.
- **Frontend Components:** `Components/Clinical/OdontogramChart.tsx`, `Pages/Clinical/Workspace.tsx`.
- **Backend Controllers:** `ClinicalOdontogramController`, `ProcedureTemplateController`.
- **Services & Domain Actions:** `SaveToothConditionAction`, `ClearToothConditionAction`.
- **Database Entities:** `tooth_conditions`, `tooth_condition_histories`, `procedure_templates`.
- **Applicable Roles:** Verified `doctor` (or Solo-Practice Clinician).
- **Required Subscription Entitlements:** `emr`.
- **Existing Tests:** `tests/Feature/Clinical/ClinicalEncounterParityTest.php`, `tests/e2e/slice4_clinical_workspace_local.spec.ts`.
- **Dependencies:** Module K (Clinical Workspace).

### N. Treatment Planning & Digital Index Card (Treatment Ledger)
- **Routes:** `GET /app/clinical/encounters/{visit}/ledger`, `POST /app/clinical/encounters/{visit}/ledger`.
- **Frontend Components:** `Components/Clinical/TreatmentLedger.tsx`, `Pages/Patients/Components/Tabs/LedgerTab.tsx`.
- **Backend Controllers:** `ClinicalLedgerController`.
- **Services & Domain Actions:** `LedgerEditLogPresenter`, `ClinicalPlanGate`.
- **Database Entities:** `visit_treatment_ledgers`, `ledger_edit_logs`, `security_audit_events`.
- **Applicable Roles:** Verified `doctor` / Solo-Practice Clinician (full authoring); `staff` with `billing.process_payment` (payment-only updates to `paid_amount`; strictly blocked from editing clinical findings or fees).
- **Required Subscription Entitlements:** `emr`.
- **Existing Tests:** `tests/Feature/Clinical/ClinicalEncounterParityTest.php`, `tests/Feature/FinancialIntegrityIncidentTest.php`.
- **Dependencies:** Module K (Clinical Workspace), Module M (Odontogram).

### O. Clinical Attachments & Patient Documents
- **Routes:** `POST /app/clinical/encounters/{visit}/attachments`, `GET /app/clinical/encounters/{visit}/attachments/{attachment}`, `DELETE /app/clinical/encounters/{visit}/attachments/{attachment}`, `POST /app/patients/{patient}/documents`, `GET /app/patients/{patient}/documents/{document}`, `DELETE /app/patients/{patient}/documents/{document}`, `GET /api/documents/download`.
- **Frontend Components:** `Components/Clinical/VisitAttachments.tsx`, `Pages/Patients/Components/Tabs/DocumentsTab.tsx`.
- **Backend Controllers:** `ClinicalAttachmentController`, `PatientDocumentController`.
- **Services & Domain Actions:** `MedicalDocumentStorageInterface` (private tenant-isolated storage, signed URL verification, 5-image per visit cap).
- **Database Entities:** `visit_attachments`, `patient_documents`, `security_audit_events`.
- **Applicable Roles:** Verified `doctor`, authorized `staff`/`admin` (Org Admin branch bypass blocked from confidential clinical media download per `/api/documents/download` security policy).
- **Required Subscription Entitlements:** `emr`.
- **Existing Tests:** `tests/Feature/Security/MedicalDocumentSecurityTest.php`, `tests/Feature/Patient/PatientWorkspaceAndDocumentTest.php`.
- **Dependencies:** Module E (Patient Profile), Module K (Clinical Workspace).

### P. Billing, Invoices, Payments & POS
- **Routes:** `GET /app/billing`, `GET /app/billing/invoices/{invoice}`, `POST /app/billing/invoices/generate-from-visit/{visit}`, `POST /app/billing/invoices/{invoice}/payments`, `POST /app/billing/invoices/{invoice}/void`, `POST /app/billing/invoices/{invoice}/email-receipt`, `GET /app/clinical/encounters/{visit}/billing-summary`.
- **Frontend Components:** `Pages/Billing/Index.tsx`, `Pages/Billing/InvoiceShow.tsx`, `Components/Billing/BirOfficialReceiptDocument.tsx`, `Pages/Patients/Components/Tabs/BillingTab.tsx`.
- **Backend Controllers:** `BillingInvoiceController`.
- **Services & Domain Actions:** `CreateInvoiceFromVisitAction`, `RecordPaymentTransactionAction`, `TenantSequenceService`, `PatientFinancialSummaryService`, `TransactionalEmailService`.
- **Database Entities:** `invoices`, `invoice_items`, `payment_transactions`, `tenant_sequences`, `visit_treatment_ledgers`, `ledger_edit_logs`, `package_payments`, `patient_packages`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `staff` (`billing.view`, `billing.write`, `billing.process_payment`; `billing.void_invoice` restricted to Admin/Owner), `doctor` (view / chairside POS when `can_collect_payments`).
- **Required Subscription Entitlements:** `clinic_billing` / `billing` (**Pro / Enterprise Plan**; Starter plan receives `403 PLAN_UPGRADE_REQUIRED`).
- **Existing Tests:** `tests/Feature/FinancialIntegrityIncidentTest.php`, `tests/Feature/PosFinancialIntegrityTest.php`, `tests/Feature/Billing/FormalInvoicingAndPaymentTest.php`, `tests/e2e/slice5_billing_packages_local.spec.ts`.
- **Dependencies:** Module K (Visit Completion), Module N (Treatment Ledger).

### Q. Packages & Service Catalog
- **Routes:** `GET /app/billing/packages`, `POST /app/billing/packages`, `PUT /app/billing/packages/{package}`, `POST /app/billing/packages/{package}/archive`, `GET /app/patients/{patient}/packages`, `POST /app/patients/{patient}/packages/enroll`, `POST /app/patients/packages/{patientPackage}/payments`, `GET /app/admin/packages-services`, `POST /app/admin/service-catalog`, `PUT /app/admin/service-catalog/{template}`, `DELETE /app/admin/service-catalog/{template}`, `POST /app/admin/service-catalog/{template}/active`.
- **Frontend Components:** `Pages/Billing/Packages.tsx`, `Pages/Admin/PackagesServices.tsx`, `Components/Clinical/PatientPackageTab.tsx`, `Pages/Patients/Components/Tabs/PackageTab.tsx`.
- **Backend Controllers:** `ClinicPackageController`, `PatientPackageController`, `ClinicPackagesServicesController`.
- **Services & Domain Actions:** `CreateClinicPackageAction`, `UpdateClinicPackageAction`, `ArchiveClinicPackageAction`, `EnrollPatientPackageAction`, `RecordPackagePaymentAction`, `ClinicPackageListingService`.
- **Database Entities:** `clinic_packages`, `patient_packages`, `package_payments`, `procedure_templates`, `invoices`, `invoice_items`, `payment_transactions`.
- **Applicable Roles:** `org_owner`, `admin` (Catalog CRUD); `staff`, `doctor`, `admin` (Patient Enrollment & Installment Collection).
- **Required Subscription Entitlements:** `clinic_billing` (Pro Plan).
- **Existing Tests:** `tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php`, `tests/Feature/Billing/Slice5PackagesAndBillingParityTest.php`, `tests/Feature/FinancialIntegrityIncidentTest.php`.
- **Dependencies:** Module E (Patient Profile), Module P (Billing).

### R. Follow-Up Center & Availability Portal
- **Routes:** `GET /app/follow-ups`, `POST /app/follow-ups`, `PATCH /app/follow-ups/{id}/status`, `POST /app/follow-ups/{id}/remind`, `POST /app/follow-ups/email-deliveries/{deliveryId}/retry`, `POST /app/follow-ups/bulk-resend`, `POST /app/follow-ups/invite-patient`, `POST /app/follow-ups/payment-remind`, `GET /app/follow-ups/availability/{patientId}`, `POST /app/follow-ups/availability/{invitationId}/cancel`, `POST /app/follow-ups/bulk-remind`, `POST /app/follow-ups/bulk-invite`, `POST /app/follow-ups/bulk-payment-reminders`, `GET /portal/availability/{token}`, `POST /portal/availability/{token}`.
- **Frontend Components:** `Pages/FollowUp/Index.tsx`, `Pages/FollowUp/Components/AvailabilityReviewDrawer.tsx`, `Pages/Portal/Availability.tsx`, `Pages/Public/PatientAvailability.tsx`.
- **Backend Controllers:** `FollowUpCenterController`, `PublicAvailabilityController`.
- **Services & Domain Actions:** `TransactionalEmailService`, `PatientFinancialSummaryService`.
- **Database Entities:** `clinical_follow_ups`, `clinical_followup_logs`, `patient_availability_invitations`, `appointments`, `notification_deliveries`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`, `doctor`, `staff`, Public Patient (token availability portal).
- **Required Subscription Entitlements:** `follow_up`.
- **Existing Tests:** `tests/Feature/FollowUp/Slice6FollowUpCenterParityTest.php`, `tests/e2e/integrated_patient_journey.spec.ts`.
- **Dependencies:** Module G (Appointments), Module K (Visit Completion Follow-Up), Module P (Billing Balances).

### S. Reminders, Notifications & Outbound Delivery Runtime
- **Routes:** `GET /app/notifications`, `POST /app/notifications/read-all`, `POST /app/notifications/{notification}/read`, `GET /api/v1/sse`, `POST /api/v1/actions/{token}`, `POST /api/v1/webhooks/provider/{channel}/{driver}`.
- **Frontend Components:** `Layouts/AppShellLayout.tsx` (Notification Bell & Drawer).
- **Backend Controllers:** `InAppNotificationController`, `SseStreamController`, `ReminderActionController`, `ProviderWebhookController`.
- **Services & Domain Actions:** `TransactionalEmailService`, Outbox & Delivery Execution Workers.
- **Database Entities:** `notifications`, `notification_deliveries`, `outbox_messages`.
- **Applicable Roles:** All Authenticated Users.
- **Required Subscription Entitlements:** `standard_operations`.
- **Existing Tests:** `tests/Feature/Mobile/Stage9NotificationsAndSubscriptionTest.php`, `tests/Feature/Runtime/NotificationOrchestrationTest.php`, `tests/Feature/Runtime/DeliveryExecutionWorkerTest.php`.
- **Dependencies:** Module G, Module R.

### T. Workforce Management (Staff, Invitations, Schedules, Matrix & Roles)
- **Routes:** `GET /app/admin/workforce`, `GET /app/admin/staff`, `GET /app/admin/team`, `GET /app/admin/invitations`, `GET /app/admin/schedules`, `GET /app/admin/staff-matrix`, `GET /app/admin/roles`, `POST /app/foundation/invitations`, `POST /app/foundation/invitations/{invitationId}/resend`, `POST /app/foundation/invitations/{invitationId}/revoke`, `PATCH|POST /app/foundation/members/{userId}`, `POST /app/foundation/members/{userId}/capabilities`, `POST /app/foundation/members/{userId}/suspend`, `POST /app/foundation/members/{userId}/restore`, `POST /app/foundation/members/{userId}/revoke`, `POST /app/foundation/members/{userId}/reset-password`, `POST /app/foundation/staff/assign-branch`, `GET /invitations/workforce/{token}`, `POST /invitations/workforce/{token}/accept`, `POST /invitations/workforce/setup`.
- **Frontend Components:** `Pages/Admin/Workforce.tsx`, `Pages/Admin/Staff.tsx`, `Pages/Admin/Invitations.tsx`, `Pages/Admin/Schedules.tsx`, `Pages/Admin/StaffMatrix.tsx`, `Pages/Admin/Roles.tsx`, `Components/Admin/InviteTeamModal.tsx`, `Components/Admin/MemberDetailDrawer.tsx`.
- **Backend Controllers:** `ClinicAdminController`, `FrontendFoundationController`.
- **Services & Domain Actions:** `CapabilityResolverService`, `WorkforceInvitation` lifecycle actions.
- **Database Entities:** `users`, `tenant_memberships`, `branch_memberships`, `workforce_invitations`, `dentist_profiles`, `dentist_schedules`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`.
- **Required Subscription Entitlements:** `standard_operations` (Seat quota enforced via `max_users` / `max_doctors`).
- **Existing Tests:** `tests/Feature/Admin/UnifiedWorkforceManagementTest.php`, `tests/Feature/Workforce/ClinicWorkforceManagementTest.php`, `tests/e2e/workforce-and-logout-ux.spec.ts`.
- **Dependencies:** Module F (Dentists), Module U (Branches).

### U. Branches & Operatories
- **Routes:** `GET /app/admin/branches`, `POST /app/foundation/branches`, `PATCH|POST /app/foundation/branches/{branchId}`, `POST /app/context/switch-branch`.
- **Frontend Components:** `Pages/Admin/Branches.tsx`, `Layouts/AppShellLayout.tsx` (Branch Switcher).
- **Backend Controllers:** `ClinicAdminController`, `FrontendFoundationController`.
- **Services & Domain Actions:** `ResolveBranchContext`, `BranchContext`.
- **Database Entities:** `branches`, `branch_memberships`, `dentist_chair_sessions`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin` (Branch creation/editing); All multi-branch members (`switch-branch`).
- **Required Subscription Entitlements:** `standard_operations` (Branch limit enforced via `max_branches`).
- **Existing Tests:** `tests/Feature/Admin/BranchSourceOfTruthTest.php`, `tests/Feature/BranchIsolationTest.php`.
- **Dependencies:** Module V (Organization Admin).

### V. Organization Administration & Own-Profile Management
- **Routes:** `GET /app/admin`, `GET /app/foundation`, `POST /app/context/switch-tenant`, `GET /app/profile`, `PATCH /app/profile`, `POST /app/profile/password`.
- **Frontend Components:** `Pages/Admin/Dashboard.tsx`, `Pages/Foundation/Index.tsx`, `Pages/Profile/Index.tsx`, `Components/Admin/AdminModuleNav.tsx`.
- **Backend Controllers:** `ClinicAdminController`, `FrontendFoundationController`, `UserProfileController`.
- **Services & Domain Actions:** `ResolveTenantContext`, `TenantContext`.
- **Database Entities:** `tenants`, `users`, `tenant_memberships`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin` (Admin Dashboard); All Authenticated Users (`/app/profile`, `/app/context/switch-tenant`).
- **Required Subscription Entitlements:** Any.
- **Existing Tests:** `tests/Feature/User/UserProfileManagementTest.php`, `tests/Feature/Admin/ClinicAdminConsolidationAndTimezoneTest.php`.
- **Dependencies:** Module A.

### W. Settings, Clinical Preferences, Operations Mode & Branding
- **Routes:** `GET /app/admin/settings`, `GET /app/admin/preferences`, `POST /app/foundation/clinical-preferences`, `POST /app/foundation/preferences`, `POST /app/foundation/clinic-branding`, `DELETE /app/foundation/clinic-branding`.
- **Frontend Components:** `Pages/Admin/Preferences.tsx`.
- **Backend Controllers:** `ClinicAdminController`, `FrontendFoundationController`.
- **Services & Domain Actions:** Operations Mode management (`solo_practice` All-in-One Mode vs. `team_based` Multi-Staff Mode), Default Odontogram Chart layout (`split` vs. `unified`), Clinic Logo Branding storage.
- **Database Entities:** `tenants` (`operations_mode`, `clinical_preferences`, `default_clinical_chart`, `logo_path`), `branches` (`operations_mode`), `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin`.
- **Required Subscription Entitlements:** `standard_operations`.
- **Existing Tests:** `tests/Feature/Admin/OperationsModeAndSubscriptionPortabilityTest.php`, `tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php`.
- **Dependencies:** Module V.

### X. Subscription, Entitlements & Central Webhooks
- **Routes:** `GET /api/navigation`, `GET /api/tenant`, `POST /api/v1/webhooks/xoftware`, `POST /api/webhooks/xoftware`, `POST /api/v1/integration/challenge`, `POST /api/integration/challenge`.
- **Frontend Components:** `Layouts/AppShellLayout.tsx` (Topbar Subscription Pill & Read-Only Banner), `Pages/Admin/Dashboard.tsx` (Subscription & Quota Card).
- **Backend Controllers:** `WebhookController`, `SatelliteChallengeController`, `HandleInertiaRequests` (`resolveSubscriptionSummary`).
- **Services & Domain Actions:** `DatabaseEntitlementResolver`, `CentralEntitlementClient`, `TenantEffectiveAccess`, `CapabilityResolverService`, `NavigationCapabilityModel`.
- **Database Entities:** `tenant_subscriptions`, `satellite_pairing_trusts`, `webhook_events` / `processed_webhooks`, `security_audit_events`.
- **Applicable Roles:** `org_owner`, `admin` (Subscription UI summary); M2M Signed Webhook (Central Xoftware X).
- **Required Subscription Entitlements:** Ed25519 / HMAC cryptographic verification on inbound webhooks and M2M assertions.
- **Existing Tests:** `tests/Feature/AuthorizationAndEntitlementRepairTest.php`, `tests/Feature/SubscriptionEffectiveAccessTest.php`, `tests/Feature/Subscription/RealtimeSubscriptionSyncTest.php`, `tests/Feature/Security/AuthoritativeSubscriptionVersionOrderingTest.php`, `tests/Feature/Webhook/SatelliteEd25519WebhookTest.php`.
- **Dependencies:** Module A, Module B, Module Y.

### Y. Platform Administration & Satellite Pairing Console
- **Routes:** `GET /app/platform`, `GET /app/platform/overview`, `GET /app/platform/monitoring`, `GET /app/platform/monitoring/telemetry`, `GET /app/platform/monitoring/audit`, `GET /app/platform/monitoring/audit/export`, `POST /app/platform/incidents`, `PATCH /app/platform/incidents/{incident}`, `GET /app/platform/accounts`, `GET /app/platform/accounts/{user}/details`, `PATCH /app/platform/accounts/{user}/status`, `POST /app/platform/accounts/{user}/reset-password`, `POST /app/platform/accounts/{user}/send-reset-link`, `POST /app/platform/accounts/{user}/revoke-sessions`, `POST /app/platform/accounts/{user}/reset-mfa`, `PATCH /app/platform/accounts/{user}/role`, `POST /app/platform/accounts/invite`, `POST /app/platform/accounts/super-admin/invite`, `GET /app/platform/clinics`, `GET /app/platform/clinics/{clinic}`, `GET /app/platform/clinics/{clinic}/branches/{branch}`, `PATCH /app/platform/clinics/{clinic}/status`, `GET /app/platform/support`, `POST /app/platform/support`, `GET /app/platform/support/{ticket}`, `POST /app/platform/support/{ticket}/reply`, `PATCH /app/platform/support/{ticket}/status`, `GET /app/platform/settings`, `POST /app/platform/integrations/xoftware/pairing-request`, `POST /app/platform/integrations/xoftware/complete-pairing`, `POST /app/platform/integrations/xoftware/cancel-staged-pairing`, `POST /app/platform/integrations/xoftware/test-connection`, `POST /app/platform/integrations/xoftware/rotate-keys`, `POST /app/platform/integrations/xoftware/disconnect`, `GET /app/platform/integrations/xoftware/logs`.
- **Frontend Components:** `Pages/Platform/Overview.tsx`, `Pages/Platform/Monitoring.tsx`, `Pages/Platform/Accounts.tsx`, `Pages/Platform/Clinics/{Index,Show,BranchShow}.tsx`, `Pages/Platform/Support/{Index,Show}.tsx`, `Pages/Platform/Settings.tsx`, `Pages/Platform/Integrations/XoftwareConnection.tsx`.
- **Backend Controllers:** `PlatformDashboardController`, `PlatformMonitoringController`, `PlatformAccountsController`, `PlatformClinicsController`, `PlatformSupportController`, `PlatformSettingsController`, `PlatformConnectionController`.
- **Services & Domain Actions:** `PlatformAuthorizationService`, `PlatformDashboardService`, `PlatformClinicDirectoryService`.
- **Database Entities:** `satellite_pairing_trusts`, `platform_incidents`, `platform_support_tickets`, `tenants`, `users`, `security_audit_events`.
- **Applicable Roles:** `platform_operator` (`system` / Super Admin — strictly isolated from patient PHI and clinical records).
- **Required Subscription Entitlements:** Authoritative Central `platform_authorization` claim.
- **Existing Tests:** `tests/Feature/Platform/PlatformSuperAdminControlCenterTest.php`, `tests/Feature/Platform/SatellitePairingTest.php`, `tests/Feature/Platform/SatelliteChallengeTest.php`, `tests/Feature/Security/SupportAccessBoundaryTest.php`, `tests/e2e/super-admin-platform.spec.ts`.
- **Dependencies:** Module A, Module X.

### Z. Audit Logs, Management Reports & Data Portability Exports
- **Routes:** `GET /app/audit-logs`, `GET /app/admin/reports`, `GET /app/admin/exports`, `POST /app/foundation/exports`, `GET /app/foundation/exports/{export}/download`, `POST /api/exports`, `GET /api/exports/{export}/download`.
- **Frontend Components:** `Pages/Admin/AuditLogs.tsx`, `Pages/Admin/Reports.tsx`, `Pages/Admin/Exports.tsx`.
- **Backend Controllers:** `AuditTrailController`, `ClinicAdminController`, `FrontendFoundationController`.
- **Services & Domain Actions:** `SecurityAuditService`, `TenantDataExport`, `DataExportAuthorization` (SHA-256 archive integrity verification).
- **Database Entities:** `security_audit_events`, `ledger_edit_logs`, `data_exports`.
- **Applicable Roles:** `org_owner`, `admin`, `branch_admin`.
- **Required Subscription Entitlements:** `reports` (for Management Reports); `data_export` (explicitly allowed even when subscription is `EXPIRED` / `READ_ONLY` so clinics retain full data portability).
- **Existing Tests:** `tests/Feature/Admin/OperationsModeAndSubscriptionPortabilityTest.php`, `tests/Feature/Staging/P0ExpiredReadOnlyAndNavigationStabilityTest.php`.
- **Dependencies:** All Clinical & Financial Modules.
