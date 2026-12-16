<?php

use App\Http\Controllers\Api\V1\HealthCheckController;
use App\Http\Controllers\Api\V1\SseStreamController;
use App\Http\Controllers\Auth\PasswordResetController;
use App\Http\Controllers\Auth\XoftwareOAuthController;
use App\Http\Controllers\Web\AppointmentCalendarController;
use App\Http\Controllers\Web\AppointmentLifecycleController;
use App\Http\Controllers\Web\AuditTrailController;
use App\Http\Controllers\Web\BillingInvoiceController;
use App\Http\Controllers\Web\CalendarStreamController;
use App\Http\Controllers\Web\ClinicAdminController;
use App\Http\Controllers\Web\ClinicalAttachmentController;
use App\Http\Controllers\Web\ClinicalLedgerController;
use App\Http\Controllers\Web\ClinicalOdontogramController;
use App\Http\Controllers\Web\ClinicalWorkspaceController;
use App\Http\Controllers\Web\ClinicPackageController;
use App\Http\Controllers\Web\ClinicPackagesServicesController;
use App\Http\Controllers\Web\CorporateWebsiteController;
use App\Http\Controllers\Web\PublicClinicWebsiteController;
use App\Http\Controllers\Web\DentistStatusController;
use App\Http\Controllers\Web\DoctorCommandCenterController;
use App\Http\Controllers\Web\FollowUpCenterController;
use App\Http\Controllers\Web\FrontendFoundationController;
use App\Http\Controllers\Web\InAppNotificationController;
use App\Http\Controllers\Web\MobileHomeController;
use App\Http\Controllers\Web\PatientAppointmentConfirmationController;
use App\Http\Controllers\Web\PatientAppointmentRescheduleController;
use App\Http\Controllers\Web\PatientDirectoryController;
use App\Http\Controllers\Web\PatientDocumentController;
use App\Http\Controllers\Web\PatientPackageController;
use App\Http\Controllers\Web\PatientRegistrationController;
use App\Http\Controllers\Web\PlatformConnectionController;
use App\Http\Controllers\Web\Platform\PlatformAccountsController;
use App\Http\Controllers\Web\Platform\PlatformAuditController;
use App\Http\Controllers\Web\Platform\PlatformClinicsController;
use App\Http\Controllers\Web\Platform\PlatformDashboardController;
use App\Http\Controllers\Web\Platform\PlatformMonitoringController;
use App\Http\Controllers\Web\Platform\PlatformSettingsController;
use App\Http\Controllers\Web\Platform\PlatformSupportController;
use App\Http\Controllers\Web\ProcedureTemplateController;
use App\Http\Controllers\Web\PublicAvailabilityController;
use App\Http\Controllers\Web\PublicQueueDisplayController;
use App\Http\Controllers\Web\QueueTicketController;
use App\Http\Controllers\Web\UserProfileController;
use App\Http\Controllers\Web\StaffDashboardController;
use App\Http\Controllers\Web\WalkInIntakeController;
use App\Http\Middleware\EnsureSseGatewaySecret;
use Illuminate\Support\Facades\Route;

// Root Gateway: Corporate Product Website on dentra.com / local root, or role redirect on app / authenticated
Route::get('/', function (\Illuminate\Http\Request $request, CorporateWebsiteController $corporateController, \App\Domains\Tenant\Services\TenantDomainRoutingService $domainService, FrontendFoundationController $appController) {
    $domainType = $request->attributes->get('dentra_domain_type')
        ?? $domainService->determineDomainType($request);

    // If request arrived on a clinic subdomain, display that clinic's website
    if ($domainType === \App\Domains\Tenant\Services\TenantDomainRoutingService::DOMAIN_TYPE_CLINIC) {
        return app(PublicClinicWebsiteController::class)->show($request);
    }

    // If request is on app domain or path is an app ingress, delegate to Clinical OS root
    if ($domainType === \App\Domains\Tenant\Services\TenantDomainRoutingService::DOMAIN_TYPE_APP) {
        return $appController->root($request);
    }

    // Default to Corporate Product Website
    return $corporateController->index($request);
})->name('home');

Route::post('/api/corporate/request-demo', [CorporateWebsiteController::class, 'requestDemo'])->middleware('throttle:10,1')->name('corporate.demo');

// Public Individual Clinic Websites & Booking Flow
Route::get('/clinic/{slug}', [PublicClinicWebsiteController::class, 'show'])->name('clinic.public.show');
Route::post('/clinic/{slug}/book', [PublicClinicWebsiteController::class, 'book'])->middleware('throttle:20,1')->name('clinic.public.book');

// Subdomain booking direct endpoints (when accessing via https://{clinic}.dentra.com/book)
Route::get('/book', [PublicClinicWebsiteController::class, 'show'])->name('clinic.subdomain.book');
Route::post('/book', [PublicClinicWebsiteController::class, 'book'])->middleware('throttle:20,1')->name('clinic.subdomain.book.submit');
Route::get('/health', HealthCheckController::class)->name('web.health');
Route::get('/manifest.webmanifest', [\App\Http\Controllers\Web\PwaManifestController::class, 'manifest'])->name('pwa.manifest');

// External Identity Provider: OIDC Authorization Code Flow with PKCE S256
Route::get('/auth/xoftware-redirect', [XoftwareOAuthController::class, 'redirect'])->middleware('throttle:20,1')->name('web.auth.xoftware.redirect');
Route::get('/auth/xoftware-callback', [XoftwareOAuthController::class, 'callback'])->name('web.auth.xoftware.callback.get');
Route::post('/auth/xoftware-callback', [XoftwareOAuthController::class, 'exchangeCode'])->middleware('throttle:10,1')->name('web.auth.xoftware.callback');

// Session Termination (POST-only logout; GET safely redirects home without mutating session)
Route::post('/logout', [XoftwareOAuthController::class, 'logout'])->name('logout');
Route::get('/logout', fn () => redirect()->route('home'));

// Public Authentication Gateway (Inertia v2)
Route::get('/login', [FrontendFoundationController::class, 'loginNotice'])->name('login');
Route::post('/login', [XoftwareOAuthController::class, 'directLogin'])->middleware('throttle:20,1')->name('login.post');

// Public Password Reset Loop
Route::get('/reset-password/{token}', [PasswordResetController::class, 'showResetForm'])->middleware('throttle:20,1')->name('password.reset');
Route::post('/reset-password', [PasswordResetController::class, 'resetPassword'])->middleware('throttle:10,1')->name('password.update');

// S1-07.4 Public Patient Appointment Confirmation & Email-Based Rescheduling Loops
Route::get('/confirm-appointment', [PatientAppointmentConfirmationController::class, 'show'])->middleware('throttle:30,1')->name('web.appointment.confirm.view');
Route::post('/confirm-appointment', [PatientAppointmentConfirmationController::class, 'confirm'])->middleware('throttle:20,1')->name('web.appointment.confirm.submit');
Route::post('/confirm-appointment/reschedule-session', [PatientAppointmentConfirmationController::class, 'startReschedule'])->middleware('throttle:20,1')->name('web.appointment.confirm.reschedule_session');

Route::get('/reschedule-appointment', [PatientAppointmentRescheduleController::class, 'show'])->middleware('throttle:30,1')->name('web.appointment.reschedule.view');
Route::get('/reschedule-appointment/availability', [PatientAppointmentRescheduleController::class, 'availability'])->middleware('throttle:60,1')->name('web.appointment.reschedule.availability');
Route::get('/reschedule-appointment/date-options', [PatientAppointmentRescheduleController::class, 'dateOptions'])->middleware('throttle:60,1')->name('web.appointment.reschedule.date_options');
Route::post('/reschedule-appointment', [PatientAppointmentRescheduleController::class, 'submit'])->middleware('throttle:15,1')->name('web.appointment.reschedule.submit');

// Public Patient Availability Self-Service Portal (Unauthenticated, Token-Guarded)
Route::prefix('portal/availability')->name('portal.availability.')->group(function () {
    Route::get('/{token}/schedule', [PublicAvailabilityController::class, 'schedule'])->middleware('throttle:60,1')->name('schedule');
    Route::get('/{token}', [PublicAvailabilityController::class, 'show'])->middleware('throttle:30,1')->name('show');
    Route::post('/{token}', [PublicAvailabilityController::class, 'submit'])->middleware('throttle:10,1')->name('submit');
});

// S1-08.3 Public Waiting TV Display (Zero-PHI Waiting Room Screen)
Route::get('/display/{tenantSlug}/{branchSlug}', [PublicQueueDisplayController::class, 'display'])->middleware('throttle:120,1')->name('web.queue.display');
Route::get('/display/{tenantSlug}/{branchSlug}/state', [PublicQueueDisplayController::class, 'publicState'])->middleware('throttle:120,1')->name('web.queue.display.state');

// Non-Production Development Session Helper (Hard-blocked with 404 outside local/testing)
Route::post('/dev/session-login', [FrontendFoundationController::class, 'establishDevSession'])->name('dev.session.login');

// Workforce Invitation Inspection & Acceptance (Central-backed identity required for acceptance)
Route::get('/invitations/workforce/{token}', [FrontendFoundationController::class, 'showWorkforceInvitation'])->middleware('throttle:20,1')->name('web.invitations.workforce.show');
Route::post('/invitations/workforce/{token}/accept', [FrontendFoundationController::class, 'acceptWorkforceInvitation'])->middleware(['auth', 'throttle:20,1'])->name('web.invitations.workforce.accept');
Route::post('/invitations/workforce/setup', [FrontendFoundationController::class, 'setupWorkforceAccount'])->middleware('throttle:10,1')->name('web.invitations.workforce.setup');

// Internal async SSE gateway authorization subrequests (secret-guarded + blocked on public Nginx port 80)
Route::prefix('internal/sse/authorize')
    ->middleware([EnsureSseGatewaySecret::class, 'throttle:600,1'])
    ->group(function () {
        Route::get('/runtime', [SseStreamController::class, 'authorizeInternal'])->name('internal.sse.authorize.runtime');
        Route::get('/calendar', [CalendarStreamController::class, 'authorizeInternal'])
            ->middleware(['auth', 'tenant.context', 'branch.context', 'operational.access'])
            ->name('internal.sse.authorize.calendar');
    });

// Authenticated Clinic Frontend Shell & Clinical Operations
Route::middleware(['auth', 'tenant.context', 'branch.context', 'operational.access'])->prefix('app')->group(function () {
    Route::get('/', [FrontendFoundationController::class, 'root'])->name('app.index');

    // Lightweight CSRF token retrieval for long-lived client sessions
    Route::get('/csrf-token', function () {
        return response()->json(['csrf_token' => csrf_token()]);
    })->name('app.csrf-token');

    // Stage 8 Mobile Navigation & Command Center
    Route::get('/home', [MobileHomeController::class, 'index'])->name('app.home');
    Route::get('/more', [MobileHomeController::class, 'more'])->name('app.more');

    // Active Branch & Clinic Organization Switching (Non-Logout Context Switchers)
    Route::post('/context/switch-branch', [FrontendFoundationController::class, 'switchBranch'])->name('app.context.switch-branch');
    Route::post('/context/switch-tenant', [FrontendFoundationController::class, 'switchTenant'])->name('app.context.switch-tenant');

    // Own-Profile Management (self-service only; never accepts a target user id)
    Route::get('/profile', [UserProfileController::class, 'edit'])->name('app.profile.edit');
    Route::patch('/profile', [UserProfileController::class, 'updateProfile'])->name('app.profile.update');
    Route::post('/profile/password', [UserProfileController::class, 'updatePassword'])->middleware('throttle:10,1')->name('app.profile.password');
    Route::get('/settings/app', [\App\Http\Controllers\Web\PwaManifestController::class, 'installSettings'])->name('app.settings.install');

    // Persisted In-App Notifications & Action Center (Strictly tenant-, user-, and branch-scoped)
    Route::get('/notifications', [InAppNotificationController::class, 'index'])->name('app.notifications.index');
    Route::get('/notifications/feed', [InAppNotificationController::class, 'feed'])->name('app.notifications.feed');
    Route::get('/notifications/preferences', [InAppNotificationController::class, 'preferences'])->name('app.notifications.preferences');
    Route::put('/notifications/preferences', [InAppNotificationController::class, 'updatePreferences'])->name('app.notifications.preferences.update');
    Route::get('/notifications/push/status', [\App\Http\Controllers\Web\PushSubscriptionController::class, 'status'])->name('app.notifications.push.status');
    Route::post('/notifications/push/subscribe', [\App\Http\Controllers\Web\PushSubscriptionController::class, 'subscribe'])->name('app.notifications.push.subscribe');
    Route::post('/notifications/push/unsubscribe', [\App\Http\Controllers\Web\PushSubscriptionController::class, 'unsubscribe'])->name('app.notifications.push.unsubscribe');
    Route::delete('/notifications/push/devices/{subscription}', [\App\Http\Controllers\Web\PushSubscriptionController::class, 'destroy'])->name('app.notifications.push.devices.destroy');
    Route::post('/notifications/read-all', [InAppNotificationController::class, 'markAllRead'])->name('app.notifications.read-all');
    Route::get('/notifications/{notification}/open', [InAppNotificationController::class, 'open'])->name('app.notifications.open');
    Route::post('/notifications/{notification}/read', [InAppNotificationController::class, 'markRead'])->name('app.notifications.read');
    Route::post('/notifications/{notification}/archive', [InAppNotificationController::class, 'archive'])->name('app.notifications.archive');

    Route::get('/action-items', [\App\Http\Controllers\Web\ActionItemController::class, 'index'])->name('app.action-items.index');
    Route::get('/action-items/{actionItem}', [\App\Http\Controllers\Web\ActionItemController::class, 'show'])->name('app.action-items.show');
    Route::get('/action-items/{actionItem}/assignable-staff', [\App\Http\Controllers\Web\ActionItemController::class, 'assignableStaff'])->name('app.action-items.staff');
    Route::post('/action-items/{actionItem}/claim', [\App\Http\Controllers\Web\ActionItemController::class, 'claim'])->name('app.action-items.claim');
    Route::post('/action-items/{actionItem}/release', [\App\Http\Controllers\Web\ActionItemController::class, 'release'])->name('app.action-items.release');
    Route::post('/action-items/{actionItem}/reassign', [\App\Http\Controllers\Web\ActionItemController::class, 'reassign'])->name('app.action-items.reassign');
    Route::post('/action-items/{actionItem}/complete', [\App\Http\Controllers\Web\ActionItemController::class, 'complete'])->name('app.action-items.complete');
    Route::post('/action-items/{actionItem}/cancel', [\App\Http\Controllers\Web\ActionItemController::class, 'cancel'])->name('app.action-items.cancel');

    // Clinic Administration, Team & Workforce Management
    Route::get('/foundation', [ClinicAdminController::class, 'dashboard'])->name('app.foundation');
    Route::prefix('admin')->name('app.admin.')->group(function () {
        Route::get('/', [ClinicAdminController::class, 'dashboard'])->name('dashboard');
        Route::get('/workforce', [ClinicAdminController::class, 'workforce'])->name('workforce');
        Route::get('/staff', [ClinicAdminController::class, 'staff'])->name('staff');
        Route::get('/team', [ClinicAdminController::class, 'team'])->name('team');
        Route::get('/invitations', [ClinicAdminController::class, 'invitations'])->name('invitations');
        Route::get('/doctors', [ClinicAdminController::class, 'doctors'])->name('doctors');
        Route::get('/schedules', [ClinicAdminController::class, 'schedules'])->name('schedules');
        Route::get('/staff-matrix', [ClinicAdminController::class, 'staffMatrix'])->name('staff_matrix');
        Route::get('/branches', [ClinicAdminController::class, 'branches'])->name('branches');
        Route::get('/roles', [ClinicAdminController::class, 'roles'])->name('roles');
        Route::get('/reports', [ClinicAdminController::class, 'reports'])->name('reports');
        Route::get('/settings', [ClinicAdminController::class, 'settings'])->name('settings');
        Route::get('/preferences', [ClinicAdminController::class, 'preferences'])->name('preferences');
        Route::get('/exports', [ClinicAdminController::class, 'exports'])->name('exports');

        // Unified administrator-only "Clinic Packages & Services" console (packages + service/procedure fee catalog).
        Route::get('/packages-services', [ClinicPackagesServicesController::class, 'index'])->name('packages-services');
        Route::post('/service-catalog', [ClinicPackagesServicesController::class, 'storeService'])->name('service-catalog.store');
        Route::put('/service-catalog/{template}', [ClinicPackagesServicesController::class, 'updateService'])->name('service-catalog.update');
        Route::delete('/service-catalog/{template}', [ClinicPackagesServicesController::class, 'destroyService'])->name('service-catalog.destroy');
        Route::post('/service-catalog/{template}/active', [ClinicPackagesServicesController::class, 'setServiceActive'])->name('service-catalog.active');
    });
    Route::post('/foundation/branches', [FrontendFoundationController::class, 'storeBranch'])->name('app.foundation.branches.store');
    Route::match(['patch', 'post'], '/foundation/branches/{branchId}', [FrontendFoundationController::class, 'updateBranch'])->name('app.foundation.branches.update');
    Route::post('/foundation/invitations', [FrontendFoundationController::class, 'storeInvitation'])->name('app.foundation.invitations.store');
    Route::post('/foundation/invitations/{invitationId}/resend', [FrontendFoundationController::class, 'resendInvitation'])->name('app.foundation.invitations.resend');
    Route::post('/foundation/invitations/{invitationId}/revoke', [FrontendFoundationController::class, 'revokeInvitation'])->name('app.foundation.invitations.revoke');
    Route::match(['patch', 'post'], '/foundation/members/{userId}', [FrontendFoundationController::class, 'updateMember'])->name('app.foundation.members.update');
    Route::post('/foundation/members/{userId}/capabilities', [FrontendFoundationController::class, 'updateMemberCapabilities'])->name('app.foundation.members.capabilities');
    Route::post('/foundation/members/{userId}/suspend', [FrontendFoundationController::class, 'suspendMember'])->name('app.foundation.members.suspend');
    Route::post('/foundation/members/{userId}/restore', [FrontendFoundationController::class, 'restoreMember'])->name('app.foundation.members.restore');
    Route::post('/foundation/members/{userId}/revoke', [FrontendFoundationController::class, 'revokeMember'])->name('app.foundation.members.revoke');
    Route::post('/foundation/members/{userId}/reset-password', [FrontendFoundationController::class, 'resetMemberPassword'])->name('app.foundation.members.reset-password');
    Route::post('/foundation/custom-roles', [FrontendFoundationController::class, 'storeCustomRole'])->name('app.foundation.custom-roles.store');
    Route::match(['patch', 'post'], '/foundation/custom-roles/{roleId}', [FrontendFoundationController::class, 'updateCustomRole'])->name('app.foundation.custom-roles.update');
    Route::post('/foundation/custom-roles/{roleId}/duplicate', [FrontendFoundationController::class, 'duplicateCustomRole'])->name('app.foundation.custom-roles.duplicate');
    Route::post('/foundation/custom-roles/{roleId}/archive', [FrontendFoundationController::class, 'archiveCustomRole'])->name('app.foundation.custom-roles.archive');
    Route::post('/foundation/custom-roles/{roleId}/restore', [FrontendFoundationController::class, 'restoreCustomRole'])->name('app.foundation.custom-roles.restore');
    Route::post('/foundation/clinical-preferences', [FrontendFoundationController::class, 'updateClinicalPreferences'])->name('app.foundation.clinical-preferences');
    Route::post('/foundation/preferences', [FrontendFoundationController::class, 'updateClinicalPreferences'])->name('app.foundation.preferences');
    Route::post('/foundation/clinic-branding', [FrontendFoundationController::class, 'storeClinicBranding'])->name('app.foundation.clinic-branding');
    Route::delete('/foundation/clinic-branding', [FrontendFoundationController::class, 'destroyClinicBranding'])->name('app.foundation.clinic-branding.destroy');
    Route::post('/foundation/procedure-templates', [FrontendFoundationController::class, 'storeProcedureTemplate'])->name('app.foundation.procedure-templates.store');
    Route::post('/foundation/dentists/{userId}/credentials', [FrontendFoundationController::class, 'updateDentistCredentials'])->name('app.foundation.dentists.credentials');
    Route::post('/foundation/dentists/{userId}/schedule', [FrontendFoundationController::class, 'updateDentistSchedule'])->name('app.foundation.dentists.schedule');
    Route::post('/foundation/dentists/{userId}/verify', [FrontendFoundationController::class, 'verifyDentist'])->name('app.foundation.dentists.verify');
    Route::post('/foundation/dentists/{userId}/reject', [FrontendFoundationController::class, 'rejectDentistCredentials'])->name('app.foundation.dentists.reject');
    Route::post('/foundation/dentists/{userId}/revoke', [FrontendFoundationController::class, 'revokeDentist'])->name('app.foundation.dentists.revoke');
    Route::post('/foundation/staff/assign-branch', [FrontendFoundationController::class, 'assignStaffBranch'])->name('app.foundation.staff.assign-branch');
    Route::post('/foundation/exports', [FrontendFoundationController::class, 'requestExport'])->middleware('throttle:10,1')->name('app.foundation.exports.request');
    Route::get('/foundation/exports/{export}/download', [FrontendFoundationController::class, 'downloadExport'])->middleware('throttle:30,1')->name('app.foundation.exports.download');
    Route::get('/patients-shell', [FrontendFoundationController::class, 'patientRegistryShell'])->name('app.patients.shell');
    Route::get('/patients', [PatientDirectoryController::class, 'index'])->name('app.patients.index');
    Route::get('/patients/activity-feed', [PatientDirectoryController::class, 'activityFeed'])->name('app.patients.activity-feed');
    Route::get('/patients/{patient}', [PatientDirectoryController::class, 'show'])->name('app.patients.show');
    Route::get('/patients/{patient}/activity', [AuditTrailController::class, 'patientActivity'])->name('app.patients.activity');
    Route::patch('/patients/{patient}', [PatientDirectoryController::class, 'update'])->name('app.patients.update');
    Route::post('/patients/{patient}/assign-doctor', [PatientDirectoryController::class, 'assignDoctor'])->name('app.patients.assign-doctor');
    Route::post('/patients/{patient}/transfer-doctor', [PatientDirectoryController::class, 'transferDoctor'])->name('app.patients.transfer-doctor');
    Route::post('/patients/{patient}/release-doctor', [PatientDirectoryController::class, 'releaseDoctor'])->name('app.patients.release-doctor');
    Route::patch('/patients/{patient}/medical-alerts', [PatientDirectoryController::class, 'updateMedicalAlerts'])->name('app.patients.medical-alerts.update');
    Route::post('/patients/{patient}/notes', [PatientDirectoryController::class, 'saveNotes'])->name('app.patients.notes.save');
    Route::post('/patients/{patient}/clinical-activities', [PatientDirectoryController::class, 'createStandaloneActivity'])->name('app.patients.clinical-activities.store');
    Route::post('/patients', [PatientRegistrationController::class, 'store'])->name('app.patients.store');
    Route::post('/patients/{patient}/documents', [PatientDocumentController::class, 'store'])->name('app.patients.documents.store');
    Route::get('/patients/{patient}/documents/{document}', [PatientDocumentController::class, 'show'])->name('app.patients.documents.show');
    Route::delete('/patients/{patient}/documents/{document}', [PatientDocumentController::class, 'destroy'])->name('app.patients.documents.destroy');

    // Follow-Up Center & Transactional Email Delivery Tracking
    Route::get('/follow-ups', [FollowUpCenterController::class, 'index'])->name('app.follow-ups.index');
    Route::post('/follow-ups', [FollowUpCenterController::class, 'store'])->name('app.follow-ups.store');
    Route::patch('/follow-ups/{id}/status', [FollowUpCenterController::class, 'updateStatus'])->name('app.follow-ups.update-status');
    Route::post('/follow-ups/{id}/remind', [FollowUpCenterController::class, 'sendReminder'])->name('app.follow-ups.remind');
    Route::post('/follow-ups/email-deliveries/{deliveryId}/retry', [FollowUpCenterController::class, 'retryEmailDelivery'])->name('app.follow-ups.email-retry');
    Route::post('/follow-ups/bulk-resend', [FollowUpCenterController::class, 'bulkResendPendingConfirmations'])->name('app.follow-ups.bulk-resend');

    // Legacy Parity Action Endpoints (GAP Fixes)
    Route::post('/follow-ups/invite-patient', [FollowUpCenterController::class, 'sendAvailabilityInvite'])->name('app.follow-ups.invite-patient');
    Route::post('/follow-ups/payment-remind', [FollowUpCenterController::class, 'sendPaymentReminder'])->name('app.follow-ups.payment-remind');
    Route::get('/follow-ups/availability/{patientId}', [FollowUpCenterController::class, 'getAvailabilityRequest'])->name('app.follow-ups.get-availability');
    Route::post('/follow-ups/availability/{invitationId}/cancel', [FollowUpCenterController::class, 'cancelAvailabilityRequest'])->name('app.follow-ups.cancel-availability');
    Route::post('/follow-ups/availability/{invitationId}/confirm', [FollowUpCenterController::class, 'confirmAvailabilityRequest'])->name('app.follow-ups.confirm-availability');
    Route::post('/follow-ups/availability/{invitationId}/decline', [FollowUpCenterController::class, 'declineAvailabilityRequest'])->name('app.follow-ups.decline-availability');
    Route::post('/follow-ups/availability/{invitationId}/request-new', [FollowUpCenterController::class, 'requestNewAvailability'])->name('app.follow-ups.request-new-availability');

    // Multi-Tab Bulk Operations
    Route::post('/follow-ups/bulk-remind', [FollowUpCenterController::class, 'bulkSendAppointmentReminders'])->name('app.follow-ups.bulk-remind');
    Route::post('/follow-ups/bulk-invite', [FollowUpCenterController::class, 'bulkSendAvailabilityInvites'])->name('app.follow-ups.bulk-invite');
    Route::post('/follow-ups/bulk-payment-reminders', [FollowUpCenterController::class, 'bulkSendPaymentReminders'])->name('app.follow-ups.bulk-payment-reminders');

    // S1-07.1 / S1-07.1A Appointment Scheduling & Calendar
    Route::get('/calendar', [AppointmentCalendarController::class, 'index'])->name('app.calendar.index');
    Route::get('/calendar/appointments', [AppointmentCalendarController::class, 'appointmentsList'])->name('app.calendar.appointments');
    Route::get('/calendar/events', [AppointmentCalendarController::class, 'events'])->name('app.calendar.events');
    Route::get('/calendar/patients', [AppointmentCalendarController::class, 'patients'])->name('app.calendar.patients');
    Route::get('/calendar/patients/{patientId}/appointments', [AppointmentCalendarController::class, 'patientAppointments'])
        ->whereNumber('patientId')
        ->name('app.calendar.patients.appointments');
    Route::get('/calendar/day-count', [AppointmentCalendarController::class, 'dayCount'])->name('app.calendar.day-count');
    Route::get('/calendar/stream', [CalendarStreamController::class, 'stream'])->name('app.calendar.stream');
    Route::get('/calendar/stream/status', [CalendarStreamController::class, 'status'])->name('app.calendar.stream.status');
    Route::get('/calendar/slots', [AppointmentCalendarController::class, 'slots'])->name('app.calendar.slots');
    Route::get('/calendar/capacity', [AppointmentCalendarController::class, 'capacity'])->name('app.calendar.capacity');
    Route::post('/appointments', [AppointmentCalendarController::class, 'store'])->name('app.appointments.store');
    Route::patch('/appointments/{appointment}/reschedule', [AppointmentCalendarController::class, 'reschedule'])->name('app.appointments.reschedule');
    Route::get('/appointments/{appointment}/billing-summary', [AppointmentCalendarController::class, 'billingSummary'])->name('app.appointments.billing-summary');
    Route::post('/appointments/{appointment}/start-visit', [AppointmentCalendarController::class, 'startVisit'])->name('app.appointments.start-visit');

    // S1-07.3 Appointment Lifecycle Management
    Route::post('/appointments/{appointment}/confirm', [AppointmentLifecycleController::class, 'confirm'])->name('app.appointments.confirm');
    Route::post('/appointments/{appointment}/cancel', [AppointmentLifecycleController::class, 'cancel'])->name('app.appointments.cancel');
    Route::post('/appointments/{appointment}/no-show', [AppointmentLifecycleController::class, 'markNoShow'])->name('app.appointments.no-show');
    Route::post('/appointments/{id}/remind', [AppointmentLifecycleController::class, 'sendReminder'])->name('app.appointments.remind');
    Route::post('/appointments/{id}/resend-confirmation', [AppointmentLifecycleController::class, 'resendConfirmation'])->name('app.appointments.resend_confirmation');
    Route::post('/appointments/reschedule-requests/{requestId}/approve', [AppointmentLifecycleController::class, 'approveRescheduleRequest'])
        ->whereNumber('requestId')
        ->name('app.appointments.reschedule-requests.approve');
    Route::post('/appointments/reschedule-requests/{requestId}/reject', [AppointmentLifecycleController::class, 'rejectRescheduleRequest'])
        ->whereNumber('requestId')
        ->name('app.appointments.reschedule-requests.reject');

    // S1-07.2 Walk-In Intake
    Route::post('/walk-ins', [WalkInIntakeController::class, 'store'])->name('app.walk-ins.store');
    Route::get('/walk-ins/today', [WalkInIntakeController::class, 'today'])->name('app.walk-ins.today');

    // S1-08 Reception & Staff Dashboard
    Route::get('/staff/dashboard', [StaffDashboardController::class, 'index'])->name('app.staff.dashboard');
    Route::get('/reception', [StaffDashboardController::class, 'index'])->name('app.reception');

    // S1-08 Doctor Command Center (DCC)
    Route::get('/dcc', [DoctorCommandCenterController::class, 'index'])->name('app.dcc.index');
    Route::get('/dcc/summary', [DoctorCommandCenterController::class, 'summary'])->name('app.dcc.summary');

    // S1-08 Queue Ticket Management
    Route::post('/queue/call-next', [QueueTicketController::class, 'callNext'])->name('app.queue.call-next');
    Route::post('/queue/tickets', [QueueTicketController::class, 'store'])->name('app.queue.tickets.store');
    Route::patch('/queue/tickets/{ticket}/assign', [QueueTicketController::class, 'assign'])->name('app.queue.tickets.assign');
    Route::post('/queue/tickets/{ticket}/cancel', [QueueTicketController::class, 'cancel'])->name('app.queue.tickets.cancel');
    Route::post('/queue/tickets/{ticket}/call', [QueueTicketController::class, 'callPatient'])->name('app.queue.tickets.call');
    Route::post('/queue/tickets/{ticket}/accept-walkin', [QueueTicketController::class, 'acceptWalkIn'])->name('app.queue.tickets.accept-walkin');
    Route::post('/queue/tickets/{ticket}/revert', [QueueTicketController::class, 'revert'])->name('app.queue.tickets.revert');
    Route::post('/queue/tickets/{ticket}/no-show', [QueueTicketController::class, 'noShow'])->name('app.queue.tickets.no-show');
    Route::get('/queue/public-display', [PublicQueueDisplayController::class, 'index'])->name('app.queue.public-display');
    Route::get('/queue/public-display/state', [PublicQueueDisplayController::class, 'state'])->name('app.queue.public-display.state');

    // S1-08 Doctor Availability Status
    Route::match(['post', 'patch'], '/dentists/status', [DentistStatusController::class, 'update'])->name('app.dentists.status.update');

    // S1-09 Clinical Workspace & Encounters
    Route::get('/clinical/patients/{patient}/workspace', [ClinicalWorkspaceController::class, 'resolvePatientWorkspace'])->name('app.clinical.patients.workspace');
    Route::get('/clinical/encounters/{visit}', [ClinicalWorkspaceController::class, 'show'])->name('app.clinical.encounters.show');
    Route::post('/clinical/encounters/{visit}/notes', [ClinicalWorkspaceController::class, 'saveNotes'])->name('app.clinical.encounters.save-notes');
    Route::post('/clinical/encounters/{visit}/amendments', [ClinicalWorkspaceController::class, 'addAmendment'])->name('app.clinical.encounters.amendments');
    Route::post('/clinical/encounters/{visit}/attachments', [ClinicalAttachmentController::class, 'store'])->name('app.clinical.attachments.store');
    Route::get('/clinical/encounters/{visit}/attachments/{attachment}', [ClinicalAttachmentController::class, 'show'])->name('app.clinical.attachments.show');
    Route::delete('/clinical/encounters/{visit}/attachments/{attachment}', [ClinicalAttachmentController::class, 'destroy'])->name('app.clinical.attachments.destroy');
    Route::get('/clinical/encounters/{visit}/ledger', [ClinicalLedgerController::class, 'index'])->name('app.clinical.ledger.index');
    Route::post('/clinical/encounters/{visit}/ledger', [ClinicalLedgerController::class, 'save'])->name('app.clinical.ledger.save');
    Route::post('/clinical/encounters/{visit}/complete', [ClinicalWorkspaceController::class, 'complete'])->name('app.clinical.encounters.complete');
    Route::post('/clinical/encounters/{visit}/reopen', [ClinicalWorkspaceController::class, 'reopen'])->name('app.clinical.encounters.reopen');
    Route::post('/clinical/encounters/{visit}/receipt/send', [ClinicalWorkspaceController::class, 'sendReceipt'])->name('app.clinical.encounters.receipt.send');

    // S1-10 Odontogram & Dental Charting / Procedure Templates
    Route::get('/clinical/procedure-templates', [ProcedureTemplateController::class, 'index'])->name('app.clinical.procedure-templates.index');
    Route::get('/clinical/encounters/{visit}/odontogram', [ClinicalOdontogramController::class, 'show'])->name('app.clinical.odontogram.show');
    Route::post('/clinical/encounters/{visit}/odontogram/conditions', [ClinicalOdontogramController::class, 'store'])->name('app.clinical.odontogram.store');
    Route::post('/clinical/encounters/{visit}/odontogram/clear', [ClinicalOdontogramController::class, 'clear'])->name('app.clinical.odontogram.clear');

    // S1-11 Formal Invoicing & POS Multi-Tender Payment Recording
    Route::get('/billing', [BillingInvoiceController::class, 'index'])->name('app.billing.index');
    Route::get('/billing/invoices', fn (\Illuminate\Http\Request $request) => redirect()->route('app.billing.index', $request->query()));
    Route::get('/billing/invoices/{invoice}', [BillingInvoiceController::class, 'show'])->name('app.billing.invoices.show');
    Route::post('/billing/invoices/generate-from-visit/{visit}', [BillingInvoiceController::class, 'generateFromVisit'])->name('app.billing.invoices.generate');
    Route::post('/billing/invoices/{invoice}/payments', [BillingInvoiceController::class, 'recordPayment'])->name('app.billing.invoices.record-payment');
    Route::post('/billing/invoices/{invoice}/payments/{transaction}/reverse', [BillingInvoiceController::class, 'reversePaymentTransaction'])->name('app.billing.invoices.reverse-payment');
    Route::post('/billing/invoices/{invoice}/void', [BillingInvoiceController::class, 'voidInvoice'])->name('app.billing.invoices.void');
    Route::post('/billing/invoices/{invoice}/email-receipt', [BillingInvoiceController::class, 'emailReceipt'])->name('app.billing.invoices.email-receipt');
    Route::get('/clinical/encounters/{visit}/billing-summary', [BillingInvoiceController::class, 'getVisitBillingSummary'])->name('app.clinical.encounters.billing-summary');

    // Audit & Activity Logs
    Route::get('/audit-logs', [AuditTrailController::class, 'index'])->name('app.audit-logs.index');

    // S1-11.2 Clinic Packages, Patient Enrollment & Installment Payments
    Route::get('/billing/packages', [ClinicPackageController::class, 'index'])->name('app.billing.packages.index');
    Route::post('/billing/packages', [ClinicPackageController::class, 'store'])->name('app.billing.packages.store');
    Route::put('/billing/packages/{package}', [ClinicPackageController::class, 'update'])->name('app.billing.packages.update');
    Route::post('/billing/packages/{package}/archive', [ClinicPackageController::class, 'archive'])->name('app.billing.packages.archive');

    Route::get('/patients/{patient}/packages', [PatientPackageController::class, 'index'])->name('app.patients.packages.index');
    Route::post('/patients/{patient}/packages/enroll', [PatientPackageController::class, 'enroll'])->name('app.patients.packages.enroll');
    Route::post('/patients/packages/{patientPackage}/payments', [PatientPackageController::class, 'recordPayment'])->name('app.patients.packages.record-payment');
    Route::post('/patients/packages/{patientPackage}/cancel', [PatientPackageController::class, 'cancel'])->name('app.patients.packages.cancel');
    Route::post('/patients/packages/{patientPackage}/void', [PatientPackageController::class, 'void'])->name('app.patients.packages.void');
    Route::post('/patients/{patient}/checkout', [BillingInvoiceController::class, 'patientCheckout'])->name('app.patients.checkout');
});

// Restricted Platform Operations & Satellite Integration (Platform Operator only, zero PHI/clinical access)
Route::middleware(['auth', 'platform.operator'])->prefix('app/platform')->name('app.platform.')->group(function () {
    Route::get('/', [PlatformDashboardController::class, 'index'])->name('index');
    Route::get('/overview', [PlatformDashboardController::class, 'index'])->name('overview');

    // Consolidated settings with connection console tab redirect
    Route::get('/connection', fn () => redirect()->route('app.platform.settings', ['tab' => 'connection']))->name('connection');
    Route::get('/integrations/xoftware', fn () => redirect()->route('app.platform.settings', ['tab' => 'connection']))->name('integrations.xoftware');
    Route::post('/integrations/xoftware/pairing-request', [PlatformConnectionController::class, 'generatePairingRequest'])->name('integrations.xoftware.pairing-request');
    Route::post('/integrations/xoftware/complete-pairing', [PlatformConnectionController::class, 'completePairing'])->name('integrations.xoftware.complete-pairing');
    Route::post('/integrations/xoftware/cancel-staged-pairing', [PlatformConnectionController::class, 'cancelStagedPairing'])->name('integrations.xoftware.cancel-staged-pairing');
    Route::post('/integrations/xoftware/test-connection', [PlatformConnectionController::class, 'testConnection'])->name('integrations.xoftware.test-connection');
    Route::post('/integrations/xoftware/rotate-keys', [PlatformConnectionController::class, 'rotateKeys'])->name('integrations.xoftware.rotate-keys');
    Route::post('/integrations/xoftware/disconnect', [PlatformConnectionController::class, 'disconnect'])->name('integrations.xoftware.disconnect');
    Route::get('/integrations/xoftware/logs', [PlatformConnectionController::class, 'logs'])->name('integrations.xoftware.logs');

    // Monitoring (Consolidated health, HTTP telemetry, security, audit, incidents)
    Route::get('/monitoring', [PlatformMonitoringController::class, 'index'])->name('monitoring');
    Route::get('/monitoring/telemetry', [PlatformMonitoringController::class, 'telemetry'])->name('monitoring.telemetry');
    Route::get('/monitoring/audit', [PlatformMonitoringController::class, 'auditTrail'])->name('monitoring.audit');
    Route::get('/monitoring/audit/export', [PlatformMonitoringController::class, 'exportAuditCsv'])->name('monitoring.audit.export');
    Route::post('/incidents', [PlatformMonitoringController::class, 'storeIncident'])->name('incidents.store');
    Route::patch('/incidents/{incident}', [PlatformMonitoringController::class, 'updateIncident'])->name('incidents.update');

    // Account Management & Complete Workforce Access Control
    Route::get('/accounts', [PlatformAccountsController::class, 'index'])->name('accounts');
    Route::get('/accounts/{user}/details', [PlatformAccountsController::class, 'getUserDetails'])->name('accounts.details');
    Route::patch('/accounts/{user}/status', [PlatformAccountsController::class, 'updateStatus'])->name('accounts.status');
    Route::post('/accounts/{user}/reset-password', [PlatformAccountsController::class, 'resetPasswordDirect'])->name('accounts.reset-password');
    Route::post('/accounts/{user}/send-reset-link', [PlatformAccountsController::class, 'sendResetLink'])->name('accounts.send-reset-link');
    Route::post('/accounts/{user}/revoke-sessions', [PlatformAccountsController::class, 'revokeSessions'])->name('accounts.revoke-sessions');
    Route::post('/accounts/{user}/reset-mfa', [PlatformAccountsController::class, 'resetMfa'])->name('accounts.reset-mfa');
    Route::patch('/accounts/{user}/role', [PlatformAccountsController::class, 'updateRole'])->name('accounts.role');
    Route::post('/accounts/invite', [PlatformAccountsController::class, 'invite'])->name('accounts.invite');
    Route::post('/accounts/super-admin/invite', [PlatformAccountsController::class, 'inviteSuperAdmin'])->name('accounts.super-admin.invite');

    // Clinics & Branches Directory
    Route::get('/clinics', [PlatformClinicsController::class, 'index'])->name('clinics');
    Route::get('/clinics/{clinic}', [PlatformClinicsController::class, 'showClinic'])->name('clinics.show');
    Route::get('/clinics/{clinic}/branches/{branch}', [PlatformClinicsController::class, 'showBranch'])->name('clinics.branch.show');
    Route::patch('/clinics/{clinic}/status', [PlatformClinicsController::class, 'updateClinicStatus'])->name('clinics.status');

    // Support & Messages
    Route::get('/support', [PlatformSupportController::class, 'index'])->name('support');
    Route::post('/support', [PlatformSupportController::class, 'store'])->name('support.store');
    Route::get('/support/{ticket}', [PlatformSupportController::class, 'show'])->name('support.show');
    Route::post('/support/{ticket}/reply', [PlatformSupportController::class, 'reply'])->name('support.reply');
    Route::patch('/support/{ticket}/status', [PlatformSupportController::class, 'updateStatus'])->name('support.status');

    // Governance & Settings (Audit consolidated into Monitoring tab)
    Route::get('/audit', fn () => redirect()->route('app.platform.monitoring', ['tab' => 'audit']))->name('audit');
    Route::get('/settings', [PlatformSettingsController::class, 'index'])->name('settings');
});
