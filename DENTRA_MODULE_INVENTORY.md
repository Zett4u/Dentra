# DENTRA V2 — Complete Module Inventory

**Generated**: 2026-11-24  
**Repository**: `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2)  
**Stack**: Laravel 11, Inertia.js 2.3, React 19, TypeScript 5.9, Tailwind CSS 4.0, MySQL 8.4, Redis 7

---

## Stage A — Identity, Authentication & Access Foundations

### A1. Authentication, OIDC PKCE S256 & Session Lifecycle
- **Routes**:
  - `GET /` (`home`) -> `FrontendFoundationController@root`
  - `GET /login` (`login`) -> `FrontendFoundationController@loginNotice`
  - `POST /login` (`login.post`) -> `XoftwareOAuthController@directLogin`
  - `GET /auth/xoftware-redirect` (`web.auth.xoftware.redirect`) -> `XoftwareOAuthController@redirect`
  - `GET /auth/xoftware-callback` (`web.auth.xoftware.callback.get`) -> `XoftwareOAuthController@callback`
  - `POST /auth/xoftware-callback` (`web.auth.xoftware.callback`) -> `XoftwareOAuthController@exchangeCode`
  - `POST /logout` (`logout`) -> `XoftwareOAuthController@logout`
  - `GET /reset-password/{token}` (`password.reset`) -> `PasswordResetController@showResetForm`
  - `POST /reset-password` (`password.update`) -> `PasswordResetController@resetPassword`
  - `GET /app/csrf-token` (`app.csrf-token`)
- **Frontend Pages**:
  - `resources/js/Pages/Auth/LoginNotice.tsx`
  - `resources/js/Pages/Auth/ResetPassword.tsx`
  - `resources/js/Pages/Errors/RestrictedAccess.tsx`
- **Services / Actions**:
  - `App\Domains\Identity\Services\XoftwareOAuthService`
  - `App\Domains\Identity\Actions\ProvisionUserFromCentralAction`
  - `App\Domains\Identity\Actions\AutomaticClinicOnboardingAction`
- **Database Models**:
  - `User`, `Tenant`, `TenantMembership`, `Branch`, `BranchMembership`, `SecurityAuditEvent`
- **Existing Automated Tests**:
  - `tests/Feature/Auth/XoftwareSSOFlowTest.php`
  - `tests/Feature/Auth/DirectLoginAndLogoutTest.php`
  - `tests/Feature/Auth/AutomaticClinicOnboardingTest.php`
  - `tests/e2e/root-redirect-and-auth.spec.ts`
  - `tests/e2e/dentra_sso_boundary_security.spec.ts`

### A2. Tenant/Branch Context, RBAC, Dentist Verification & Subscription Entitlements
- **Routes**:
  - `POST /app/context/switch-branch` (`app.context.switch-branch`) -> `FrontendFoundationController@switchBranch`
  - `POST /app/context/switch-tenant` (`app.context.switch-tenant`) -> `FrontendFoundationController@switchTenant`
  - `GET /api/navigation` (`api.navigation`) -> `NavigationCapabilityModel@buildNavigation`
  - `GET /api/tenant` (`api.tenant`)
  - `POST /api/v1/webhooks/xoftware` (`api.v1.webhooks.xoftware`) -> `WebhookController@handle`
- **Services / Middleware**:
  - `App\Http\Middleware\ResolveTenantContext`
  - `App\Http\Middleware\ResolveBranchContext`
  - `App\Http\Middleware\EnforceOperationalAccess`
  - `App\Domains\Subscription\Services\DatabaseEntitlementResolver`
  - `App\Domains\Subscription\Services\CentralEntitlementClient`
  - `App\Domains\Subscription\Services\CapabilityResolverService`
  - `App\Domains\Subscription\Support\TenantEffectiveAccess`
  - `App\Domains\Navigation\Services\NavigationCapabilityModel`
- **Required Permissions & Entitlements**:
  - Plan tiers: `starter` (core clinical, appointments, queue, patients, odontogram, ledger) vs `pro` (`clinic_billing`, `multi_branch`, `advanced_analytics`, `audit_trail`, `staff_matrix`, `packages`).
  - Access Modes: `solo_practice` (All-in-One Admin + Clinical Access) vs `team_based` (strict verified dentist clinical boundary).
- **Database Models**:
  - `TenantSubscription`, `DentistProfile`, `TenantMembership`, `BranchMembership`, `ProcessedWebhook`
- **Existing Automated Tests**:
  - `tests/Feature/AuthorizationAndEntitlementRepairTest.php`
  - `tests/Feature/CapabilityResolverTest.php`
  - `tests/Feature/SubscriptionEffectiveAccessTest.php`
  - `tests/Feature/TenantIsolationTest.php`
  - `tests/Feature/BranchIsolationTest.php`

---

## Stage B — Organization Operations & Workforce Administration

### B1. Home Dashboards, Mobile Shell & User Profile
- **Routes**:
  - `GET /app/home` (`app.home`) -> `MobileHomeController@index`
  - `GET /app/more` (`app.more`) -> `MobileHomeController@more`
  - `GET /app/profile` (`app.profile.edit`) -> `UserProfileController@edit`
  - `PATCH /app/profile` (`app.profile.update`) -> `UserProfileController@updateProfile`
  - `POST /app/profile/password` (`app.profile.password`) -> `UserProfileController@updatePassword`
  - `GET /app/notifications` (`app.notifications.index`) -> `InAppNotificationController@index`
  - `POST /app/notifications/read-all` (`app.notifications.read-all`) -> `InAppNotificationController@markAllRead`
  - `POST /app/notifications/{notification}/read` (`app.notifications.read`) -> `InAppNotificationController@markRead`
- **Frontend Pages**:
  - `resources/js/Pages/Home/Index.tsx`
  - `resources/js/Pages/More/Index.tsx`
  - `resources/js/Pages/Profile/Index.tsx`
- **Database Models**:
  - `User`, `InAppNotification`, `SecurityAuditEvent`
- **Existing Automated Tests**:
  - `tests/Feature/User/UserProfileManagementTest.php`
  - `tests/e2e/stage8_mobile_app_experience.spec.ts`

### B2. Admin Overview, Unified Workforce Management, Invitations, Matrix & Roles
- **Routes**:
  - `GET /app/admin` (`app.admin.dashboard`) -> `ClinicAdminController@dashboard`
  - `GET /app/admin/workforce` (`app.admin.workforce`) -> `ClinicAdminController@workforce`
  - `GET /app/admin/staff` (`app.admin.staff`) -> `ClinicAdminController@staff`
  - `GET /app/admin/invitations` (`app.admin.invitations`) -> `ClinicAdminController@invitations`
  - `GET /app/admin/doctors` (`app.admin.doctors`) -> `ClinicAdminController@doctors`
  - `GET /app/admin/schedules` (`app.admin.schedules`) -> `ClinicAdminController@schedules`
  - `GET /app/admin/staff-matrix` (`app.admin.staff_matrix`) -> `ClinicAdminController@staffMatrix`
  - `GET /app/admin/roles` (`app.admin.roles`) -> `ClinicAdminController@roles`
  - `POST /app/foundation/invitations` -> `FrontendFoundationController@storeInvitation`
  - `POST /app/foundation/invitations/{invitationId}/resend` -> `FrontendFoundationController@resendInvitation`
  - `POST /app/foundation/invitations/{invitationId}/revoke` -> `FrontendFoundationController@revokeInvitation`
  - `GET /invitations/workforce/{token}` -> `FrontendFoundationController@showWorkforceInvitation`
  - `POST /invitations/workforce/{token}/accept` -> `FrontendFoundationController@acceptWorkforceInvitation`
  - `POST /invitations/workforce/setup` -> `FrontendFoundationController@setupWorkforceAccount`
  - `PATCH|POST /app/foundation/members/{userId}` -> `FrontendFoundationController@updateMember`
  - `POST /app/foundation/members/{userId}/capabilities` -> `FrontendFoundationController@updateMemberCapabilities`
  - `POST /app/foundation/members/{userId}/suspend` -> `FrontendFoundationController@suspendMember`
  - `POST /app/foundation/members/{userId}/restore` -> `FrontendFoundationController@restoreMember`
  - `POST /app/foundation/members/{userId}/revoke` -> `FrontendFoundationController@revokeMember`
  - `POST /app/foundation/dentists/{userId}/credentials` -> `FrontendFoundationController@updateDentistCredentials`
  - `POST /app/foundation/dentists/{userId}/schedule` -> `FrontendFoundationController@updateDentistSchedule`
  - `POST /app/foundation/dentists/{userId}/verify` -> `FrontendFoundationController@verifyDentist`
  - `POST /app/foundation/dentists/{userId}/reject` -> `FrontendFoundationController@rejectDentistCredentials`
  - `POST /app/foundation/dentists/{userId}/revoke` -> `FrontendFoundationController@revokeDentist`
  - `POST /app/foundation/staff/assign-branch` -> `FrontendFoundationController@assignStaffBranch`
- **Frontend Pages**:
  - `resources/js/Pages/Admin/Dashboard.tsx`
  - `resources/js/Pages/Admin/Workforce.tsx`
  - `resources/js/Pages/Admin/Staff.tsx`
  - `resources/js/Pages/Admin/Invitations.tsx`
  - `resources/js/Pages/Admin/Doctors.tsx`
  - `resources/js/Pages/Admin/Schedules.tsx`
  - `resources/js/Pages/Admin/StaffMatrix.tsx`
  - `resources/js/Pages/Admin/Roles.tsx`
- **Required Permissions**:
  - `staff.view`, `staff.invite`, `staff.manage_roles`, `dentists.verify`, `branches.manage`
- **Database Models**:
  - `TenantMembership`, `BranchMembership`, `WorkforceInvitation`, `DentistProfile`, `DentistSchedule`
- **Existing Automated Tests**:
  - `tests/Feature/Admin/UnifiedWorkforceManagementTest.php`
  - `tests/Feature/Workforce/ClinicWorkforceManagementTest.php`
  - `tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php`
  - `tests/e2e/workforce-and-logout-ux.spec.ts`

### B3. Branches, Clinic Settings, Preferences & Service Catalog
- **Routes**:
  - `GET /app/admin/branches` (`app.admin.branches`) -> `ClinicAdminController@branches`
  - `POST /app/foundation/branches` -> `FrontendFoundationController@storeBranch`
  - `PATCH|POST /app/foundation/branches/{branchId}` -> `FrontendFoundationController@updateBranch`
  - `GET /app/admin/settings` (`app.admin.settings`) -> `ClinicAdminController@settings`
  - `GET /app/admin/preferences` (`app.admin.preferences`) -> `ClinicAdminController@preferences`
  - `POST /app/foundation/clinical-preferences` -> `FrontendFoundationController@updateClinicalPreferences`
  - `POST /app/foundation/clinic-branding` -> `FrontendFoundationController@storeClinicBranding`
  - `DELETE /app/foundation/clinic-branding` -> `FrontendFoundationController@destroyClinicBranding`
  - `GET /app/admin/packages-services` (`app.admin.packages-services`) -> `ClinicPackagesServicesController@index`
  - `POST /app/admin/service-catalog` -> `ClinicPackagesServicesController@storeService`
  - `PUT /app/admin/service-catalog/{template}` -> `ClinicPackagesServicesController@updateService`
  - `DELETE /app/admin/service-catalog/{template}` -> `ClinicPackagesServicesController@destroyService`
  - `POST /app/admin/service-catalog/{template}/active` -> `ClinicPackagesServicesController@setServiceActive`
- **Frontend Pages**:
  - `resources/js/Pages/Admin/Branches.tsx`
  - `resources/js/Pages/Admin/Preferences.tsx`
  - `resources/js/Pages/Admin/PackagesServices.tsx`
- **Database Models**:
  - `Branch`, `Tenant`, `ProcedureTemplate`, `ClinicPackage`
- **Existing Automated Tests**:
  - `tests/Feature/Admin/BranchSourceOfTruthTest.php`
  - `tests/Feature/Admin/ClinicOnboardingAndBrandingTest.php`
  - `tests/Feature/Admin/OperationsModeAndSubscriptionPortabilityTest.php`

---

## Stage C — Clinical Operations

### C1. Patient Directory, Registration, Profile Workspace & Dentist Assignment
- **Routes**:
  - `GET /app/patients` (`app.patients.index`) -> `PatientDirectoryController@index`
  - `POST /app/patients` (`app.patients.store`) -> `PatientRegistrationController@store`
  - `GET /app/patients/{patient}` (`app.patients.show`) -> `PatientDirectoryController@show`
  - `PATCH /app/patients/{patient}` (`app.patients.update`) -> `PatientDirectoryController@update`
  - `GET /app/patients/{patient}/activity` (`app.patients.activity`) -> `AuditTrailController@patientActivity`
  - `POST /app/patients/{patient}/assign-doctor` -> `PatientDirectoryController@assignDoctor`
  - `POST /app/patients/{patient}/transfer-doctor` -> `PatientDirectoryController@transferDoctor`
  - `POST /app/patients/{patient}/release-doctor` -> `PatientDirectoryController@releaseDoctor`
  - `PATCH /app/patients/{patient}/medical-alerts` -> `PatientDirectoryController@updateMedicalAlerts`
  - `POST /app/patients/{patient}/notes` -> `PatientDirectoryController@saveNotes`
  - `POST /app/patients/{patient}/documents` -> `PatientDocumentController@store`
  - `GET /app/patients/{patient}/documents/{document}` -> `PatientDocumentController@show`
  - `DELETE /app/patients/{patient}/documents/{document}` -> `PatientDocumentController@destroy`
- **Frontend Pages**:
  - `resources/js/Pages/Patients/RegistryShell.tsx`
  - `resources/js/Pages/Patients/Workspace.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/OverviewTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/AppointmentsTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/LedgerTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/BillingTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/PackageTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/DocumentsTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/TimelineTab.tsx`
- **Services / Actions**:
  - `App\Domains\Patient\Services\PatientDoctorAssignmentService`
  - `App\Domains\Billing\Services\PatientFinancialSummaryService`
- **Database Models**:
  - `Patient`, `PatientBranchAssignment`, `PatientDoctorAssignment`, `PatientDocument`
- **Existing Automated Tests**:
  - `tests/e2e/patient-directory.spec.ts`
  - `tests/e2e/patient-registration.spec.ts`
  - `tests/e2e/patient-editing-duplicates.spec.ts`

### C2. Appointment Scheduling, Calendar & Public Confirmation
- **Routes**:
  - `GET /app/calendar` (`app.calendar.index`) -> `AppointmentCalendarController@index`
  - `GET /app/calendar/events` (`app.calendar.events`) -> `AppointmentCalendarController@events`
  - `GET /app/calendar/slots` (`app.calendar.slots`) -> `AppointmentCalendarController@slots`
  - `POST /app/appointments` (`app.appointments.store`) -> `AppointmentCalendarController@store`
  - `PATCH /app/appointments/{appointment}/reschedule` -> `AppointmentCalendarController@reschedule`
  - `POST /app/appointments/{appointment}/start-visit` -> `AppointmentCalendarController@startVisit`
  - `POST /app/appointments/{appointment}/confirm` -> `AppointmentLifecycleController@confirm`
  - `POST /app/appointments/{appointment}/cancel` -> `AppointmentLifecycleController@cancel`
  - `POST /app/appointments/{appointment}/no-show` -> `AppointmentLifecycleController@markNoShow`
  - `POST /app/appointments/{id}/remind` -> `AppointmentLifecycleController@sendReminder`
  - `POST /app/appointments/{id}/resend-confirmation` -> `AppointmentLifecycleController@resendConfirmation`
  - `GET /confirm-appointment` (`web.appointment.confirm.view`) -> `PatientAppointmentConfirmationController@show`
  - `POST /confirm-appointment` (`web.appointment.confirm.submit`) -> `PatientAppointmentConfirmationController@confirm`
- **Frontend Pages**:
  - `resources/js/Pages/Appointments/Calendar.tsx`
  - `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`
  - `resources/js/Pages/Appointments/PatientConfirmation.tsx`
- **Services / Actions**:
  - `App\Domains\Appointment\Actions\CreateAppointmentAction`
  - `App\Domains\Appointment\Actions\CreateOpenTimeAppointmentAction`
  - `App\Domains\Appointment\Services\DentistAvailabilityService`
  - `App\Domains\Appointment\Services\CalendarChangePublisher`
- **Database Models**:
  - `Appointment`, `AppointmentStatusHistory`, `CalendarChangeEvent`
- **Existing Automated Tests**:
  - `tests/Feature/Appointment/AppointmentSchedulingTest.php`
  - `tests/Feature/Appointment/AppointmentLifecycleTest.php`
  - `tests/Feature/Appointment/OpenTimeAppointmentTest.php`
  - `tests/e2e/appointment-scheduling.spec.ts`

### C3. Reception Queue, Walk-In Intake, Doctor Command Center (DCC) & Public TV Display
- **Routes**:
  - `GET /app/reception` (`app.reception`) / `GET /app/staff/dashboard` -> `StaffDashboardController@index`
  - `GET /app/dcc` (`app.dcc.index`) -> `DoctorCommandCenterController@index`
  - `GET /app/dcc/summary` (`app.dcc.summary`) -> `DoctorCommandCenterController@summary`
  - `POST /app/walk-ins` (`app.walk-ins.store`) -> `WalkInIntakeController@store`
  - `GET /app/walk-ins/today` (`app.walk-ins.today`) -> `WalkInIntakeController@today`
  - `POST /app/queue/call-next` -> `QueueTicketController@callNext`
  - `POST /app/queue/tickets` -> `QueueTicketController@store`
  - `PATCH /app/queue/tickets/{ticket}/assign` -> `QueueTicketController@assign`
  - `POST /app/queue/tickets/{ticket}/call` -> `QueueTicketController@callPatient`
  - `POST /app/queue/tickets/{ticket}/accept-walkin` -> `QueueTicketController@acceptWalkIn`
  - `POST /app/queue/tickets/{ticket}/revert` -> `QueueTicketController@revert`
  - `POST /app/queue/tickets/{ticket}/cancel` -> `QueueTicketController@cancel`
  - `POST /app/queue/tickets/{ticket}/no-show` -> `QueueTicketController@noShow`
  - `POST|PATCH /app/dentists/status` -> `DentistStatusController@update`
  - `GET /app/queue/public-display` -> `PublicQueueDisplayController@index`
  - `GET /display/{tenantSlug}/{branchSlug}` -> `PublicQueueDisplayController@display`
- **Frontend Pages**:
  - `resources/js/Pages/Staff/Dashboard.tsx`
  - `resources/js/Pages/DCC/CommandCenter.tsx`
  - `resources/js/Pages/Queue/PublicDisplay.tsx`
- **Services / Actions**:
  - `App\Domains\Queue\Actions\CheckInQueueTicketAction`
  - `App\Domains\Queue\Actions\CallQueuePatientAction`
  - `App\Domains\Queue\Services\DoctorStatusService`
- **Database Models**:
  - `QueueTicket`, `DentistChairSession`, `PatientVisit`
- **Existing Automated Tests**:
  - `tests/Feature/Queue/DccLiveQueueOperationsTest.php`
  - `tests/Feature/Queue/QueueManagementTest.php`
  - `tests/e2e/reception_and_dcc_queue.spec.ts`

### C4. Clinical Encounter Workspace, SOAP Notes, Odontogram & Treatment Ledger
- **Routes**:
  - `GET /app/clinical/patients/{patient}/workspace` -> `ClinicalWorkspaceController@resolvePatientWorkspace`
  - `GET /app/clinical/encounters/{visit}` (`app.clinical.encounters.show`) -> `ClinicalWorkspaceController@show`
  - `POST /app/clinical/encounters/{visit}/notes` -> `ClinicalWorkspaceController@saveNotes`
  - `POST /app/clinical/encounters/{visit}/amendments` -> `ClinicalWorkspaceController@addAmendment`
  - `POST /app/clinical/encounters/{visit}/attachments` -> `ClinicalAttachmentController@store`
  - `GET /app/clinical/encounters/{visit}/attachments/{attachment}` -> `ClinicalAttachmentController@show`
  - `DELETE /app/clinical/encounters/{visit}/attachments/{attachment}` -> `ClinicalAttachmentController@destroy`
  - `GET /app/clinical/encounters/{visit}/odontogram` -> `ClinicalOdontogramController@show`
  - `POST /app/clinical/encounters/{visit}/odontogram/conditions` -> `ClinicalOdontogramController@store`
  - `POST /app/clinical/encounters/{visit}/odontogram/clear` -> `ClinicalOdontogramController@clear`
  - `GET /app/clinical/encounters/{visit}/ledger` -> `ClinicalLedgerController@index`
  - `POST /app/clinical/encounters/{visit}/ledger` -> `ClinicalLedgerController@save`
  - `POST /app/clinical/encounters/{visit}/complete` -> `ClinicalWorkspaceController@complete`
  - `POST /app/clinical/encounters/{visit}/receipt/send` -> `ClinicalWorkspaceController@sendReceipt`
- **Frontend Pages & Key Components**:
  - `resources/js/Pages/Clinical/Workspace.tsx`
  - `resources/js/Components/Clinical/OdontogramChart.tsx`
  - `resources/js/Components/Clinical/TreatmentLedger.tsx`
  - `resources/js/Components/Clinical/CompleteVisitModal.tsx`
  - `resources/js/Components/Clinical/VisitReceiptModal.tsx`
- **Services / Actions**:
  - `App\Domains\Clinical\Actions\InitializeClinicalEncounterAction`
  - `App\Domains\Clinical\Actions\CompleteClinicalEncounterAction`
  - `App\Domains\Clinical\Actions\SaveToothConditionAction`
- **Database Models**:
  - `PatientVisit`, `ClinicalNote`, `ClinicalNoteAmendment`, `ToothCondition`, `ToothConditionHistory`, `VisitTreatmentLedger`, `LedgerEditLog`
- **Existing Automated Tests**:
  - `tests/Feature/Clinical/ClinicalEncounterParityTest.php`
  - `tests/e2e/clinical_encounter_parity.spec.ts`
  - `tests/e2e/slice4_clinical_workspace_local.spec.ts`

---

## Stage D — Financial Operations

### D1. Billing Hub, Formal Invoicing, Package Installments, POS Payments, Receipts & Refunds/Voids
- **Routes**:
  - `GET /app/billing` (`app.billing.index`) -> `BillingInvoiceController@index`
  - `GET /app/billing/invoices/{invoice}` (`app.billing.invoices.show`) -> `BillingInvoiceController@show`
  - `POST /app/billing/invoices/generate-from-visit/{visit}` -> `BillingInvoiceController@generateFromVisit`
  - `POST /app/billing/invoices/{invoice}/payments` -> `BillingInvoiceController@recordPayment`
  - `POST /app/billing/invoices/{invoice}/void` -> `BillingInvoiceController@voidInvoice`
  - `POST /app/billing/invoices/{invoice}/email-receipt` -> `BillingInvoiceController@emailReceipt`
  - `GET /app/clinical/encounters/{visit}/billing-summary` -> `BillingInvoiceController@getVisitBillingSummary`
  - `GET /app/billing/packages` (`app.billing.packages.index`) -> `ClinicPackageController@index`
  - `POST /app/billing/packages` -> `ClinicPackageController@store`
  - `PUT /app/billing/packages/{package}` -> `ClinicPackageController@update`
  - `POST /app/billing/packages/{package}/archive` -> `ClinicPackageController@archive`
  - `GET /app/patients/{patient}/packages` -> `PatientPackageController@index`
  - `POST /app/patients/{patient}/packages/enroll` -> `PatientPackageController@enroll`
  - `POST /app/patients/packages/{patientPackage}/payments` -> `PatientPackageController@recordPayment`
- **Frontend Pages & Components**:
  - `resources/js/Pages/Billing/Index.tsx`
  - `resources/js/Pages/Billing/InvoiceShow.tsx`
  - `resources/js/Pages/Billing/Packages.tsx`
  - `resources/js/Components/Billing/BirOfficialReceiptDocument.tsx`
- **Services / Actions**:
  - `App\Domains\Billing\Actions\CreateInvoiceFromVisitAction`
  - `App\Domains\Billing\Actions\RecordPaymentTransactionAction`
  - `App\Domains\Billing\Actions\EnrollPatientPackageAction`
  - `App\Domains\Billing\Actions\RecordPackagePaymentAction`
  - `App\Domains\Billing\Services\TenantSequenceService`
  - `App\Domains\Billing\Services\PatientFinancialSummaryService`
- **Required Permissions & Entitlements**:
  - Subscription Feature: `clinic_billing` (Pro Plan)
  - Capabilities: `billing.view`, `billing.write`, `billing.process_payment`, `billing.void_invoice`
- **Database Models**:
  - `Invoice`, `InvoiceItem`, `PaymentTransaction`, `ClinicPackage`, `PatientPackage`, `PackagePayment`, `TenantSequence`
- **Existing Automated Tests**:
  - `tests/Feature/FinancialIntegrityIncidentTest.php`
  - `tests/Feature/PosFinancialIntegrityTest.php`
  - `tests/Feature/Billing/FormalInvoicingAndPaymentTest.php`
  - `tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php`
  - `tests/e2e/slice5_billing_packages_local.spec.ts`

---

## Stage E — Follow-Up, Reporting, Data Export, Audit & Platform Administration

### E1. Follow-Up Center & Public Availability Self-Service Portal
- **Routes**:
  - `GET /app/follow-ups` (`app.follow-ups.index`) -> `FollowUpCenterController@index`
  - `POST /app/follow-ups` -> `FollowUpCenterController@store`
  - `PATCH /app/follow-ups/{id}/status` -> `FollowUpCenterController@updateStatus`
  - `POST /app/follow-ups/{id}/remind` -> `FollowUpCenterController@sendReminder`
  - `POST /app/follow-ups/email-deliveries/{deliveryId}/retry` -> `FollowUpCenterController@retryEmailDelivery`
  - `POST /app/follow-ups/invite-patient` -> `FollowUpCenterController@sendAvailabilityInvite`
  - `POST /app/follow-ups/payment-remind` -> `FollowUpCenterController@sendPaymentReminder`
  - `POST /app/follow-ups/bulk-remind` -> `FollowUpCenterController@bulkSendAppointmentReminders`
  - `POST /app/follow-ups/bulk-invite` -> `FollowUpCenterController@bulkSendAvailabilityInvites`
  - `POST /app/follow-ups/bulk-payment-reminders` -> `FollowUpCenterController@bulkSendPaymentReminders`
  - `GET /portal/availability/{token}` -> `PublicAvailabilityController@show`
  - `POST /portal/availability/{token}` -> `PublicAvailabilityController@submit`
- **Frontend Pages**:
  - `resources/js/Pages/FollowUp/Index.tsx`
  - `resources/js/Pages/Portal/Availability.tsx`
- **Database Models**:
  - `ClinicalFollowUp`, `ClinicalFollowupLog`, `PatientAvailabilityInvitation`, `TransactionalEmailDelivery`

### E2. Reports, Data Portability Exports & Security Audit Trail
- **Routes**:
  - `GET /app/admin/reports` (`app.admin.reports`) -> `ClinicAdminController@reports`
  - `GET /app/admin/exports` (`app.admin.exports`) -> `ClinicAdminController@exports`
  - `POST /app/foundation/exports` -> `FrontendFoundationController@requestExport`
  - `GET /app/foundation/exports/{export}/download` -> `FrontendFoundationController@downloadExport`
  - `GET /app/audit-logs` (`app.audit-logs.index`) -> `AuditTrailController@index`
  - `POST /api/exports` (`api.exports.create`)
  - `GET /api/exports/{export}/download` (`api.exports.download`)
- **Frontend Pages**:
  - `resources/js/Pages/Admin/Reports.tsx`
  - `resources/js/Pages/Admin/Exports.tsx`
  - `resources/js/Pages/Admin/AuditLogs.tsx`
- **Database Models**:
  - `DataExport`, `SecurityAuditEvent`, `LedgerEditLog`

### E3. Platform Operator Control Center & Xoftware X Satellite Pairing
- **Routes**:
  - `GET /app/platform` (`app.platform.index`) -> `PlatformDashboardController@index`
  - `GET /app/platform/monitoring` (`app.platform.monitoring`) -> `PlatformMonitoringController@index`
  - `GET /app/platform/accounts` (`app.platform.accounts`) -> `PlatformAccountsController@index`
  - `GET /app/platform/clinics` (`app.platform.clinics`) -> `PlatformClinicsController@index`
  - `GET /app/platform/support` (`app.platform.support`) -> `PlatformSupportController@index`
  - `GET /app/platform/settings` (`app.platform.settings`) -> `PlatformSettingsController@index`
  - `POST /app/platform/integrations/xoftware/pairing-request` -> `PlatformConnectionController@generatePairingRequest`
  - `POST /app/platform/integrations/xoftware/complete-pairing` -> `PlatformConnectionController@completePairing`
  - `POST /app/platform/integrations/xoftware/test-connection` -> `PlatformConnectionController@testConnection`
- **Frontend Pages**:
  - `resources/js/Pages/Platform/Overview.tsx`
  - `resources/js/Pages/Platform/Monitoring.tsx`
  - `resources/js/Pages/Platform/Accounts.tsx`
  - `resources/js/Pages/Platform/Clinics/Index.tsx`
  - `resources/js/Pages/Platform/Support/Index.tsx`
  - `resources/js/Pages/Platform/Settings.tsx`
- **Existing Automated Tests**:
  - `tests/Feature/Platform/PlatformSuperAdminControlCenterTest.php`
  - `tests/Feature/Platform/SatellitePairingTest.php`
  - `tests/e2e/super-admin-platform.spec.ts`
