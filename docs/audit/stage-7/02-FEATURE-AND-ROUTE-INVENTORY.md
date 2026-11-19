# 02 — Complete Feature, Route & Console Command Inventory

**Document:** Stage 7 — Phase A System Route & Feature Mapping (`s7-sys-backend`)  
**Source of Truth:** `docker exec dentra-web php artisan route:list --json` (`191` registered HTTP routes), [`routes/web.php`](file:///home/zendrick/projects/Clinic/routes/web.php), [`routes/api.php`](file:///home/zendrick/projects/Clinic/routes/api.php), [`routes/console.php`](file:///home/zendrick/projects/Clinic/routes/console.php)  
**Verification Date:** `2026-11-18`

---

## 1. Route Totals Summary (`191` Registered HTTP Routes + `4` Scheduled Jobs)

| Category | Route Count | Auth / Isolation Middleware | Notes |
| :--- | :---: | :--- | :--- |
| **1. Public & Runtime Probes** | `6` | `web` or none | `/`, `/health`, `/up`, `/sanctum/csrf-cookie`, Laravel `/storage/{path}` |
| **2. Auth, SSO, Password Reset & Invitations** | `11` | `web` (`+auth` on invite accept, `+throttle` on OAuth callback & reset) | Direct login, Xoftware OIDC, dev login (`app.debug` + non-prod), password reset, workforce invite show/accept |
| **3. Patient Appointment Confirmation** | `2` | `web` (`+throttle:20,1` on submit) | Public SHA-256 token confirmation (`/confirm-appointment`) |
| **4. Public Queue Waiting Display** | `2` | `web` | Zero-PHI TV monitor `/display/{tenantSlug}/{branchSlug}` + `/state` |
| **5. Platform Super-Admin** | `38` | `web, auth, EnsurePlatformOperator` | Isolated operator control plane (`/app/platform/*`) |
| **6. Clinic Admin & Organization Governance** | `40` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` | Admin modular hub (`/app/admin/*`), `/app/foundation/*`, `/app/audit-logs`, context switches |
| **7. Doctor (DCC & Clinical Workspace)** | `17` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` | DCC, dentist status, encounter notes/odontogram/ledger/attachments/receipt |
| **8. Dental Assistant & Staff Reception / Queue** | `14` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` | Queue & walk-ins + `/app/staff/dashboard`, `/app/reception` *(Dental Assistants run as `role='staff'`, `staff_category='dental_assistant'`)* |
| **9. Front-Desk Scheduling, Patients & Follow-Ups** | `32` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` | Calendar, appointments lifecycle, patient directory/registration/doctor assignment, follow-ups |
| **10. Billing & Packages** | `15` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` | Invoices, POS payments, voids, receipts, clinic packages catalog, patient package enrollments |
| **11. API v1 & Protected API** | `11` | `api` or `api, auth:sanctum, tenant.context, branch.context` or `api, web` (`/api/v1/sse`) | Health, challenge, nav/tenant info, exports, signed document download, interactive action token, SSE |
| **12. Webhooks** | `3` | `api` (provider) / `api, ValidateWebhookSecurity` (xoftware) | Central Xoftware X signed webhooks & unauthenticated provider channel webhooks |
| **TOTAL HTTP ROUTES** | **`191`** | — | **100% of `route:list --json` accounted for (`6+11+2+2+38+40+17+14+32+15+11+3 = 191`)** |

---

## 2. Complete Route Enumeration by Category

### 2.1 Public & Runtime Probes (`6` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 1 | `GET\|HEAD` | `/` | `home` | `Web\FrontendFoundationController@root` | `web` |
| 180 | `GET\|HEAD` | `/health` | `web.health` | `Api\V1\HealthCheckController` | `web` |
| 188 | `GET\|HEAD` | `/sanctum/csrf-cookie` | `sanctum.csrf-cookie` | `Laravel\Sanctum\Http\Controllers\CsrfCookieController@show` | `web` |
| 189 | `GET\|HEAD` | `/storage/{path}` | `storage.local` | `Closure` *(Laravel temporary-URL local file serve)* | `—` |
| 190 | `PUT` | `/storage/{path}` | `storage.local.upload` | `Closure` *(Laravel signed local upload)* | `—` |
| 191 | `GET\|HEAD` | `/up` | `—` | `Closure` | `—` |

### 2.2 Auth, SSO, Password Reset & Invitations (`11` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 172 | `GET\|HEAD` | `/auth/xoftware-callback` | `web.auth.xoftware.callback.get` | `Auth\XoftwareOAuthController@callback` | `web` |
| 173 | `POST` | `/auth/xoftware-callback` | `web.auth.xoftware.callback` | `Auth\XoftwareOAuthController@exchangeCode` | `web, throttle:10,1` |
| 174 | `GET\|HEAD` | `/auth/xoftware-redirect` | `web.auth.xoftware.redirect` | `Auth\XoftwareOAuthController@redirect` | `web` |
| 177 | `POST` | `/dev/session-login` | `dev.session.login` | `Web\FrontendFoundationController@establishDevSession` | `web` |
| 181 | `GET\|HEAD` | `/invitations/workforce/{token}` | `web.invitations.workforce.show` | `Web\FrontendFoundationController@showWorkforceInvitation` | `web` |
| 182 | `POST` | `/invitations/workforce/{token}/accept` | `web.invitations.workforce.accept` | `Web\FrontendFoundationController@acceptWorkforceInvitation` | `web, auth` |
| 183 | `GET\|HEAD` | `/login` | `login` | `Web\FrontendFoundationController@loginNotice` | `web` |
| 184 | `POST` | `/login` | `login.post` | `Auth\XoftwareOAuthController@directLogin` | `web` |
| 185 | `GET\|POST\|HEAD` | `/logout` | `logout` | `Auth\XoftwareOAuthController@logout` | `web` |
| 186 | `POST` | `/reset-password` | `password.update` | `Auth\PasswordResetController@resetPassword` | `web, throttle:10,1` |
| 187 | `GET\|HEAD` | `/reset-password/{token}` | `password.reset` | `Auth\PasswordResetController@showResetForm` | `web` |

### 2.3 Patient Appointment Confirmation (`2` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 175 | `GET\|HEAD` | `/confirm-appointment` | `web.appointment.confirm.view` | `Web\PatientAppointmentConfirmationController@show` | `web` |
| 176 | `POST` | `/confirm-appointment` | `web.appointment.confirm.submit` | `Web\PatientAppointmentConfirmationController@confirm` | `web, throttle:20,1` |

### 2.4 Public Display (`2` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 178 | `GET\|HEAD` | `/display/{tenantSlug}/{branchSlug}` | `web.queue.display` | `Web\PublicQueueDisplayController@display` | `web` |
| 179 | `GET\|HEAD` | `/display/{tenantSlug}/{branchSlug}/state` | `web.queue.display.state` | `Web\PublicQueueDisplayController@publicState` | `web` |

### 2.5 Platform Super-Admin (`38` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 120 | `GET\|HEAD` | `/app/platform` | `app.platform.index` | `Web\Platform\PlatformDashboardController@index` | `web, auth, EnsurePlatformOperator` |
| 121 | `GET\|HEAD` | `/app/platform/accounts` | `app.platform.accounts` | `Web\Platform\PlatformAccountsController@index` | `web, auth, EnsurePlatformOperator` |
| 122 | `POST` | `/app/platform/accounts/invite` | `app.platform.accounts.invite` | `Web\Platform\PlatformAccountsController@invite` | `web, auth, EnsurePlatformOperator` |
| 123 | `POST` | `/app/platform/accounts/super-admin/invite` | `app.platform.accounts.super-admin.invite` | `Web\Platform\PlatformAccountsController@inviteSuperAdmin` | `web, auth, EnsurePlatformOperator` |
| 124 | `GET\|HEAD` | `/app/platform/accounts/{user}/details` | `app.platform.accounts.details` | `Web\Platform\PlatformAccountsController@getUserDetails` | `web, auth, EnsurePlatformOperator` |
| 125 | `POST` | `/app/platform/accounts/{user}/reset-mfa` | `app.platform.accounts.reset-mfa` | `Web\Platform\PlatformAccountsController@resetMfa` | `web, auth, EnsurePlatformOperator` |
| 126 | `POST` | `/app/platform/accounts/{user}/reset-password` | `app.platform.accounts.reset-password` | `Web\Platform\PlatformAccountsController@resetPasswordDirect` | `web, auth, EnsurePlatformOperator` |
| 127 | `POST` | `/app/platform/accounts/{user}/revoke-sessions` | `app.platform.accounts.revoke-sessions` | `Web\Platform\PlatformAccountsController@revokeSessions` | `web, auth, EnsurePlatformOperator` |
| 128 | `PATCH` | `/app/platform/accounts/{user}/role` | `app.platform.accounts.role` | `Web\Platform\PlatformAccountsController@updateRole` | `web, auth, EnsurePlatformOperator` |
| 129 | `POST` | `/app/platform/accounts/{user}/send-reset-link` | `app.platform.accounts.send-reset-link` | `Web\Platform\PlatformAccountsController@sendResetLink` | `web, auth, EnsurePlatformOperator` |
| 130 | `PATCH` | `/app/platform/accounts/{user}/status` | `app.platform.accounts.status` | `Web\Platform\PlatformAccountsController@updateStatus` | `web, auth, EnsurePlatformOperator` |
| 131 | `GET\|HEAD` | `/app/platform/audit` | `app.platform.audit` | `Closure` *(redirect -> `app.platform.monitoring.audit`)* | `web, auth, EnsurePlatformOperator` |
| 132 | `GET\|HEAD` | `/app/platform/clinics` | `app.platform.clinics` | `Web\Platform\PlatformClinicsController@index` | `web, auth, EnsurePlatformOperator` |
| 133 | `GET\|HEAD` | `/app/platform/clinics/{clinic}` | `app.platform.clinics.show` | `Web\Platform\PlatformClinicsController@showClinic` | `web, auth, EnsurePlatformOperator` |
| 134 | `GET\|HEAD` | `/app/platform/clinics/{clinic}/branches/{branch}` | `app.platform.clinics.branch.show` | `Web\Platform\PlatformClinicsController@showBranch` | `web, auth, EnsurePlatformOperator` |
| 135 | `PATCH` | `/app/platform/clinics/{clinic}/status` | `app.platform.clinics.status` | `Web\Platform\PlatformClinicsController@updateClinicStatus` | `web, auth, EnsurePlatformOperator` |
| 136 | `GET\|HEAD` | `/app/platform/connection` | `app.platform.connection` | `Closure` *(render/redirect Xoftware connection)* | `web, auth, EnsurePlatformOperator` |
| 137 | `POST` | `/app/platform/incidents` | `app.platform.incidents.store` | `Web\Platform\PlatformMonitoringController@storeIncident` | `web, auth, EnsurePlatformOperator` |
| 138 | `PATCH` | `/app/platform/incidents/{incident}` | `app.platform.incidents.update` | `Web\Platform\PlatformMonitoringController@updateIncident` | `web, auth, EnsurePlatformOperator` |
| 139 | `GET\|HEAD` | `/app/platform/integrations/xoftware` | `app.platform.integrations.xoftware` | `Closure` | `web, auth, EnsurePlatformOperator` |
| 140 | `POST` | `/app/platform/integrations/xoftware/cancel-staged-pairing` | `app.platform.integrations.xoftware.cancel-staged-pairing` | `Web\PlatformConnectionController@cancelStagedPairing` | `web, auth, EnsurePlatformOperator` |
| 141 | `POST` | `/app/platform/integrations/xoftware/complete-pairing` | `app.platform.integrations.xoftware.complete-pairing` | `Web\PlatformConnectionController@completePairing` | `web, auth, EnsurePlatformOperator` |
| 142 | `POST` | `/app/platform/integrations/xoftware/disconnect` | `app.platform.integrations.xoftware.disconnect` | `Web\PlatformConnectionController@disconnect` | `web, auth, EnsurePlatformOperator` |
| 143 | `GET\|HEAD` | `/app/platform/integrations/xoftware/logs` | `app.platform.integrations.xoftware.logs` | `Web\PlatformConnectionController@logs` | `web, auth, EnsurePlatformOperator` |
| 144 | `POST` | `/app/platform/integrations/xoftware/pairing-request` | `app.platform.integrations.xoftware.pairing-request` | `Web\PlatformConnectionController@generatePairingRequest` | `web, auth, EnsurePlatformOperator` |
| 145 | `POST` | `/app/platform/integrations/xoftware/rotate-keys` | `app.platform.integrations.xoftware.rotate-keys` | `Web\PlatformConnectionController@rotateKeys` | `web, auth, EnsurePlatformOperator` |
| 146 | `POST` | `/app/platform/integrations/xoftware/test-connection` | `app.platform.integrations.xoftware.test-connection` | `Web\PlatformConnectionController@testConnection` | `web, auth, EnsurePlatformOperator` |
| 147 | `GET\|HEAD` | `/app/platform/monitoring` | `app.platform.monitoring` | `Web\Platform\PlatformMonitoringController@index` | `web, auth, EnsurePlatformOperator` |
| 148 | `GET\|HEAD` | `/app/platform/monitoring/audit` | `app.platform.monitoring.audit` | `Web\Platform\PlatformMonitoringController@auditTrail` | `web, auth, EnsurePlatformOperator` |
| 149 | `GET\|HEAD` | `/app/platform/monitoring/audit/export` | `app.platform.monitoring.audit.export` | `Web\Platform\PlatformMonitoringController@exportAuditCsv` | `web, auth, EnsurePlatformOperator` |
| 150 | `GET\|HEAD` | `/app/platform/monitoring/telemetry` | `app.platform.monitoring.telemetry` | `Web\Platform\PlatformMonitoringController@telemetry` | `web, auth, EnsurePlatformOperator` |
| 151 | `GET\|HEAD` | `/app/platform/overview` | `app.platform.overview` | `Web\Platform\PlatformDashboardController@index` | `web, auth, EnsurePlatformOperator` |
| 152 | `GET\|HEAD` | `/app/platform/settings` | `app.platform.settings` | `Web\Platform\PlatformSettingsController@index` | `web, auth, EnsurePlatformOperator` |
| 153 | `GET\|HEAD` | `/app/platform/support` | `app.platform.support` | `Web\Platform\PlatformSupportController@index` | `web, auth, EnsurePlatformOperator` |
| 154 | `POST` | `/app/platform/support` | `app.platform.support.store` | `Web\Platform\PlatformSupportController@store` | `web, auth, EnsurePlatformOperator` |
| 155 | `GET\|HEAD` | `/app/platform/support/{ticket}` | `app.platform.support.show` | `Web\Platform\PlatformSupportController@show` | `web, auth, EnsurePlatformOperator` |
| 156 | `POST` | `/app/platform/support/{ticket}/reply` | `app.platform.support.reply` | `Web\Platform\PlatformSupportController@reply` | `web, auth, EnsurePlatformOperator` |
| 157 | `PATCH` | `/app/platform/support/{ticket}/status` | `app.platform.support.status` | `Web\Platform\PlatformSupportController@updateStatus` | `web, auth, EnsurePlatformOperator` |

### 2.6 Clinic Admin & Organization Governance (`40` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 16 | `GET\|HEAD` | `/app/admin` | `app.admin.dashboard` | `Web\ClinicAdminController@dashboard` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 17 | `GET\|HEAD` | `/app/admin/branches` | `app.admin.branches` | `Web\ClinicAdminController@branches` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 18 | `GET\|HEAD` | `/app/admin/doctors` | `app.admin.doctors` | `Web\ClinicAdminController@doctors` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 19 | `GET\|HEAD` | `/app/admin/exports` | `app.admin.exports` | `Web\ClinicAdminController@exports` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 20 | `GET\|HEAD` | `/app/admin/invitations` | `app.admin.invitations` | `Web\ClinicAdminController@invitations` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 21 | `GET\|HEAD` | `/app/admin/preferences` | `app.admin.preferences` | `Web\ClinicAdminController@preferences` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 22 | `GET\|HEAD` | `/app/admin/reports` | `app.admin.reports` | `Web\ClinicAdminController@reports` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 23 | `GET\|HEAD` | `/app/admin/roles` | `app.admin.roles` | `Web\ClinicAdminController@roles` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 24 | `GET\|HEAD` | `/app/admin/schedules` | `app.admin.schedules` | `Web\ClinicAdminController@schedules` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 25 | `GET\|HEAD` | `/app/admin/settings` | `app.admin.settings` | `Web\ClinicAdminController@settings` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 26 | `GET\|HEAD` | `/app/admin/staff` | `app.admin.staff` | `Web\ClinicAdminController@staff` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 27 | `GET\|HEAD` | `/app/admin/staff-matrix` | `app.admin.staff_matrix` | `Web\ClinicAdminController@staffMatrix` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 28 | `GET\|HEAD` | `/app/admin/team` | `app.admin.team` | `Web\ClinicAdminController@team` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 38 | `GET\|HEAD` | `/app/audit-logs` | `app.audit-logs.index` | `Web\AuditTrailController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 71 | `POST` | `/app/context/switch-branch` | `app.context.switch-branch` | `Web\FrontendFoundationController@switchBranch` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 72 | `POST` | `/app/context/switch-tenant` | `app.context.switch-tenant` | `Web\FrontendFoundationController@switchTenant` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 82 | `GET\|HEAD` | `/app/foundation` | `app.foundation` | `Web\ClinicAdminController@dashboard` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 83 | `POST` | `/app/foundation/branches` | `app.foundation.branches.store` | `Web\FrontendFoundationController@storeBranch` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 84 | `PATCH\|POST` | `/app/foundation/branches/{branchId}` | `app.foundation.branches.update` | `Web\FrontendFoundationController@updateBranch` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 85 | `POST` | `/app/foundation/clinic-branding` | `app.foundation.clinic-branding` | `Web\FrontendFoundationController@storeClinicBranding` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 86 | `DELETE` | `/app/foundation/clinic-branding` | `app.foundation.clinic-branding.destroy` | `Web\FrontendFoundationController@destroyClinicBranding` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 87 | `POST` | `/app/foundation/clinical-preferences` | `app.foundation.clinical-preferences` | `Web\FrontendFoundationController@updateClinicalPreferences` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 88 | `POST` | `/app/foundation/dentists/{userId}/credentials` | `app.foundation.dentists.credentials` | `Web\FrontendFoundationController@updateDentistCredentials` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 89 | `POST` | `/app/foundation/dentists/{userId}/reject` | `app.foundation.dentists.reject` | `Web\FrontendFoundationController@rejectDentistCredentials` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 90 | `POST` | `/app/foundation/dentists/{userId}/revoke` | `app.foundation.dentists.revoke` | `Web\FrontendFoundationController@revokeDentist` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 91 | `POST` | `/app/foundation/dentists/{userId}/schedule` | `app.foundation.dentists.schedule` | `Web\FrontendFoundationController@updateDentistSchedule` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 92 | `POST` | `/app/foundation/dentists/{userId}/verify` | `app.foundation.dentists.verify` | `Web\FrontendFoundationController@verifyDentist` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 93 | `POST` | `/app/foundation/exports` | `app.foundation.exports.request` | `Web\FrontendFoundationController@requestExport` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 94 | `GET\|HEAD` | `/app/foundation/exports/{export}/download` | `app.foundation.exports.download` | `Web\FrontendFoundationController@downloadExport` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 95 | `POST` | `/app/foundation/invitations` | `app.foundation.invitations.store` | `Web\FrontendFoundationController@storeInvitation` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 96 | `POST` | `/app/foundation/invitations/{invitationId}/resend` | `app.foundation.invitations.resend` | `Web\FrontendFoundationController@resendInvitation` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 97 | `POST` | `/app/foundation/invitations/{invitationId}/revoke` | `app.foundation.invitations.revoke` | `Web\FrontendFoundationController@revokeInvitation` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 98 | `PATCH\|POST` | `/app/foundation/members/{userId}` | `app.foundation.members.update` | `Web\FrontendFoundationController@updateMember` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 99 | `POST` | `/app/foundation/members/{userId}/capabilities` | `app.foundation.members.capabilities` | `Web\FrontendFoundationController@updateMemberCapabilities` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 100 | `POST` | `/app/foundation/members/{userId}/restore` | `app.foundation.members.restore` | `Web\FrontendFoundationController@restoreMember` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 101 | `POST` | `/app/foundation/members/{userId}/revoke` | `app.foundation.members.revoke` | `Web\FrontendFoundationController@revokeMember` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 102 | `POST` | `/app/foundation/members/{userId}/suspend` | `app.foundation.members.suspend` | `Web\FrontendFoundationController@suspendMember` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 103 | `POST` | `/app/foundation/preferences` | `app.foundation.preferences` | `Web\FrontendFoundationController@updateClinicalPreferences` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 104 | `POST` | `/app/foundation/procedure-templates` | `app.foundation.procedure-templates.store` | `Web\FrontendFoundationController@storeProcedureTemplate` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 105 | `POST` | `/app/foundation/staff/assign-branch` | `app.foundation.staff.assign-branch` | `Web\FrontendFoundationController@assignStaffBranch` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |

### 2.7 Doctor — Command Center & Clinical Workspace (`17` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 56 | `GET\|HEAD` | `/app/clinical/encounters/{visit}` | `app.clinical.encounters.show` | `Web\ClinicalWorkspaceController@show` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 57 | `POST` | `/app/clinical/encounters/{visit}/amendments` | `app.clinical.encounters.amendments` | `Web\ClinicalWorkspaceController@addAmendment` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 58 | `POST` | `/app/clinical/encounters/{visit}/attachments` | `app.clinical.attachments.store` | `Web\ClinicalAttachmentController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 59 | `GET\|HEAD` | `/app/clinical/encounters/{visit}/attachments/{attachment}` | `app.clinical.attachments.show` | `Web\ClinicalAttachmentController@show` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 60 | `DELETE` | `/app/clinical/encounters/{visit}/attachments/{attachment}` | `app.clinical.attachments.destroy` | `Web\ClinicalAttachmentController@destroy` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 62 | `POST` | `/app/clinical/encounters/{visit}/complete` | `app.clinical.encounters.complete` | `Web\ClinicalWorkspaceController@complete` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 63 | `GET\|HEAD` | `/app/clinical/encounters/{visit}/ledger` | `app.clinical.ledger.index` | `Web\ClinicalLedgerController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 64 | `POST` | `/app/clinical/encounters/{visit}/ledger` | `app.clinical.ledger.save` | `Web\ClinicalLedgerController@save` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 65 | `POST` | `/app/clinical/encounters/{visit}/notes` | `app.clinical.encounters.save-notes` | `Web\ClinicalWorkspaceController@saveNotes` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 66 | `GET\|HEAD` | `/app/clinical/encounters/{visit}/odontogram` | `app.clinical.odontogram.show` | `Web\ClinicalOdontogramController@show` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 67 | `POST` | `/app/clinical/encounters/{visit}/odontogram/clear` | `app.clinical.odontogram.clear` | `Web\ClinicalOdontogramController@clear` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 68 | `POST` | `/app/clinical/encounters/{visit}/odontogram/conditions` | `app.clinical.odontogram.store` | `Web\ClinicalOdontogramController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 69 | `POST` | `/app/clinical/encounters/{visit}/receipt/send` | `app.clinical.encounters.receipt.send` | `Web\ClinicalWorkspaceController@sendReceipt` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 70 | `GET\|HEAD` | `/app/clinical/procedure-templates` | `app.clinical.procedure-templates.index` | `Web\ProcedureTemplateController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 73 | `GET\|HEAD` | `/app/dcc` | `app.dcc.index` | `Web\DoctorCommandCenterController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 74 | `GET\|HEAD` | `/app/dcc/summary` | `app.dcc.summary` | `Web\DoctorCommandCenterController@summary` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 75 | `POST\|PATCH` | `/app/dentists/status` | `app.dentists.status.update` | `Web\DentistStatusController@update` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |

### 2.8 Dental Assistant & Staff — Reception & Queue (`14` routes)
> **Dental Assistant Architecture Note:** There is **no separate `/app/dental-assistant` route namespace**. Dental assistants hold `tenant_memberships.role = 'staff'` with `staff_category = 'dental_assistant'`, sharing Staff reception/queue/calendar/patient routes while [`CapabilityResolverService.php:408-410`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php#L408-L410) removes `billing.process_payment` and `billing.write` by default (unless explicitly overridden) and clinician gates block clinical chart/attachment actions.

| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 158 | `POST` | `/app/queue/call-next` | `app.queue.call-next` | `Web\QueueTicketController@callNext` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 159 | `GET\|HEAD` | `/app/queue/public-display` | `app.queue.public-display` | `Web\PublicQueueDisplayController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 160 | `GET\|HEAD` | `/app/queue/public-display/state` | `app.queue.public-display.state` | `Web\PublicQueueDisplayController@state` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 161 | `POST` | `/app/queue/tickets` | `app.queue.tickets.store` | `Web\QueueTicketController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 162 | `POST` | `/app/queue/tickets/{ticket}/accept-walkin` | `app.queue.tickets.accept-walkin` | `Web\QueueTicketController@acceptWalkIn` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 163 | `PATCH` | `/app/queue/tickets/{ticket}/assign` | `app.queue.tickets.assign` | `Web\QueueTicketController@assign` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 164 | `POST` | `/app/queue/tickets/{ticket}/call` | `app.queue.tickets.call` | `Web\QueueTicketController@callPatient` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 165 | `POST` | `/app/queue/tickets/{ticket}/cancel` | `app.queue.tickets.cancel` | `Web\QueueTicketController@cancel` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 166 | `POST` | `/app/queue/tickets/{ticket}/no-show` | `app.queue.tickets.no-show` | `Web\QueueTicketController@noShow` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 167 | `POST` | `/app/queue/tickets/{ticket}/revert` | `app.queue.tickets.revert` | `Web\QueueTicketController@revert` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 168 | `GET\|HEAD` | `/app/reception` | `app.reception` | `Web\StaffDashboardController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 169 | `GET\|HEAD` | `/app/staff/dashboard` | `app.staff.dashboard` | `Web\StaffDashboardController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 170 | `POST` | `/app/walk-ins` | `app.walk-ins.store` | `Web\WalkInIntakeController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 171 | `GET\|HEAD` | `/app/walk-ins/today` | `app.walk-ins.today` | `Web\WalkInIntakeController@today` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |

### 2.9 Staff Operations — Scheduling, Patient Directory & Follow-Up Center (`32` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 29 | `POST` | `/app/appointments` | `app.appointments.store` | `Web\AppointmentCalendarController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 31 | `POST` | `/app/appointments/{appointment}/cancel` | `app.appointments.cancel` | `Web\AppointmentLifecycleController@cancel` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 32 | `POST` | `/app/appointments/{appointment}/confirm` | `app.appointments.confirm` | `Web\AppointmentLifecycleController@confirm` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 33 | `POST` | `/app/appointments/{appointment}/no-show` | `app.appointments.no-show` | `Web\AppointmentLifecycleController@markNoShow` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 34 | `PATCH` | `/app/appointments/{appointment}/reschedule` | `app.appointments.reschedule` | `Web\AppointmentCalendarController@reschedule` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 35 | `POST` | `/app/appointments/{appointment}/start-visit` | `app.appointments.start-visit` | `Web\AppointmentCalendarController@startVisit` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 36 | `POST` | `/app/appointments/{id}/remind` | `app.appointments.remind` | `Web\AppointmentLifecycleController@sendReminder` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 37 | `POST` | `/app/appointments/{id}/resend-confirmation` | `app.appointments.resend_confirmation` | `Web\AppointmentLifecycleController@resendConfirmation` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 49 | `GET\|HEAD` | `/app/calendar` | `app.calendar.index` | `Web\AppointmentCalendarController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 50 | `GET\|HEAD` | `/app/calendar/day-count` | `app.calendar.day-count` | `Web\AppointmentCalendarController@dayCount` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 51 | `GET\|HEAD` | `/app/calendar/events` | `app.calendar.events` | `Web\AppointmentCalendarController@events` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 52 | `GET\|HEAD` | `/app/calendar/patients` | `app.calendar.patients` | `Web\AppointmentCalendarController@patients` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 53 | `GET\|HEAD` | `/app/calendar/slots` | `app.calendar.slots` | `Web\AppointmentCalendarController@slots` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 54 | `GET\|HEAD` | `/app/calendar/stream` | `app.calendar.stream` | `Web\CalendarStreamController@stream` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 55 | `GET\|HEAD` | `/app/calendar/stream/status` | `app.calendar.stream.status` | `Web\CalendarStreamController@status` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 76 | `GET\|HEAD` | `/app/follow-ups` | `app.follow-ups.index` | `Web\FollowUpCenterController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 77 | `POST` | `/app/follow-ups` | `app.follow-ups.store` | `Web\FollowUpCenterController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 78 | `POST` | `/app/follow-ups/bulk-resend` | `app.follow-ups.bulk-resend` | `Web\FollowUpCenterController@bulkResendPendingConfirmations` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 79 | `POST` | `/app/follow-ups/email-deliveries/{deliveryId}/retry` | `app.follow-ups.email-retry` | `Web\FollowUpCenterController@retryEmailDelivery` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 80 | `POST` | `/app/follow-ups/{id}/remind` | `app.follow-ups.remind` | `Web\FollowUpCenterController@sendReminder` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 81 | `PATCH` | `/app/follow-ups/{id}/status` | `app.follow-ups.update-status` | `Web\FollowUpCenterController@updateStatus` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 106 | `GET\|HEAD` | `/app/patients` | `app.patients.index` | `Web\PatientDirectoryController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 107 | `POST` | `/app/patients` | `app.patients.store` | `Web\PatientRegistrationController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 108 | `GET\|HEAD` | `/app/patients-shell` | `app.patients.shell` | `Web\FrontendFoundationController@patientRegistryShell` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 109 | `GET\|HEAD` | `/app/patients/activity-feed` | `app.patients.activity-feed` | `Web\PatientDirectoryController@activityFeed` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 111 | `GET\|HEAD` | `/app/patients/{patient}` | `app.patients.show` | `Web\PatientDirectoryController@show` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 112 | `PATCH` | `/app/patients/{patient}` | `app.patients.update` | `Web\PatientDirectoryController@update` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 113 | `GET\|HEAD` | `/app/patients/{patient}/activity` | `app.patients.activity` | `Web\AuditTrailController@patientActivity` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 114 | `POST` | `/app/patients/{patient}/assign-doctor` | `app.patients.assign-doctor` | `Web\PatientDirectoryController@assignDoctor` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 115 | `PATCH` | `/app/patients/{patient}/medical-alerts` | `app.patients.medical-alerts.update` | `Web\PatientDirectoryController@updateMedicalAlerts` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 118 | `POST` | `/app/patients/{patient}/release-doctor` | `app.patients.release-doctor` | `Web\PatientDirectoryController@releaseDoctor` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 119 | `POST` | `/app/patients/{patient}/transfer-doctor` | `app.patients.transfer-doctor` | `Web\PatientDirectoryController@transferDoctor` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |

### 2.10 Billing & Packages (`15` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 30 | `GET\|HEAD` | `/app/appointments/{appointment}/billing-summary` | `app.appointments.billing-summary` | `Web\AppointmentCalendarController@billingSummary` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 39 | `GET\|HEAD` | `/app/billing` | `app.billing.index` | `Web\BillingInvoiceController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 40 | `POST` | `/app/billing/invoices/generate-from-visit/{visit}` | `app.billing.invoices.generate` | `Web\BillingInvoiceController@generateFromVisit` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 41 | `GET\|HEAD` | `/app/billing/invoices/{invoice}` | `app.billing.invoices.show` | `Web\BillingInvoiceController@show` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 42 | `POST` | `/app/billing/invoices/{invoice}/email-receipt` | `app.billing.invoices.email-receipt` | `Web\BillingInvoiceController@emailReceipt` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 43 | `POST` | `/app/billing/invoices/{invoice}/payments` | `app.billing.invoices.record-payment` | `Web\BillingInvoiceController@recordPayment` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 44 | `POST` | `/app/billing/invoices/{invoice}/void` | `app.billing.invoices.void` | `Web\BillingInvoiceController@voidInvoice` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 45 | `GET\|HEAD` | `/app/billing/packages` | `app.billing.packages.index` | `Web\ClinicPackageController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 46 | `POST` | `/app/billing/packages` | `app.billing.packages.store` | `Web\ClinicPackageController@store` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 47 | `PUT` | `/app/billing/packages/{package}` | `app.billing.packages.update` | `Web\ClinicPackageController@update` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 48 | `POST` | `/app/billing/packages/{package}/archive` | `app.billing.packages.archive` | `Web\ClinicPackageController@archive` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 61 | `GET\|HEAD` | `/app/clinical/encounters/{visit}/billing-summary` | `app.clinical.encounters.billing-summary` | `Web\BillingInvoiceController@getVisitBillingSummary` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 110 | `POST` | `/app/patients/packages/{patientPackage}/payments` | `app.patients.packages.record-payment` | `Web\PatientPackageController@recordPayment` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 116 | `GET\|HEAD` | `/app/patients/{patient}/packages` | `app.patients.packages.index` | `Web\PatientPackageController@index` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |
| 117 | `POST` | `/app/patients/{patient}/packages/enroll` | `app.patients.packages.enroll` | `Web\PatientPackageController@enroll` | `web, auth, ResolveTenantContext, ResolveBranchContext, EnforceOperationalAccess` |

### 2.11 API v1 & Protected API (`11` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 2 | `GET\|HEAD` | `/api/documents/download` | `api.documents.download` | `Closure` | `api, auth:sanctum, ResolveTenantContext, ResolveBranchContext` |
| 3 | `POST` | `/api/exports` | `api.exports.create` | `Closure` | `api, auth:sanctum, ResolveTenantContext, ResolveBranchContext` |
| 4 | `GET\|HEAD` | `/api/exports/{export}/download` | `api.exports.download` | `Closure` | `api, auth:sanctum, ResolveTenantContext, ResolveBranchContext` |
| 5 | `GET\|HEAD` | `/api/health` | `api.health` | `Api\V1\HealthCheckController` | `api` |
| 6 | `POST` | `/api/integration/challenge` | `api.integration.challenge` | `Api\V1\SatelliteChallengeController@handle` | `api` |
| 7 | `GET\|HEAD` | `/api/navigation` | `api.navigation` | `Closure` | `api, auth:sanctum, ResolveTenantContext, ResolveBranchContext` |
| 8 | `GET\|HEAD` | `/api/tenant` | `api.tenant` | `Closure` | `api, auth:sanctum, ResolveTenantContext, ResolveBranchContext` |
| 9 | `POST` | `/api/v1/actions/{token}` | `api.v1.actions.execute` | `Api\V1\ReminderActionController@execute` | `api` |
| 10 | `GET\|HEAD` | `/api/v1/health` | `api.v1.health` | `Api\V1\HealthCheckController` | `api` |
| 11 | `POST` | `/api/v1/integration/challenge` | `api.v1.integration.challenge` | `Api\V1\SatelliteChallengeController@handle` | `api` |
| 12 | `GET\|HEAD` | `/api/v1/sse` | `api.v1.sse` | `Api\V1\SseStreamController@stream` | `api, web` |

### 2.12 Webhooks (`3` routes)
| # | Method | URI | Name | Controller / Action | Middleware |
|---:|---|---|---|---|---|
| 13 | `POST` | `/api/v1/webhooks/provider/{channel}/{driver}` | `api.v1.webhooks.provider` | `Api\ProviderWebhookController@handle` | `api` |
| 14 | `POST` | `/api/v1/webhooks/xoftware` | `api.v1.webhooks.xoftware` | `Api\V1\WebhookController@handle` | `api, ValidateWebhookSecurity` |
| 15 | `POST` | `/api/webhooks/xoftware` | `api.webhooks.xoftware` | `Api\V1\WebhookController@handle` | `api, ValidateWebhookSecurity` |

---

## 3. Scheduled & Artisan Console Routes (`routes/console.php` & `app/Console/Commands/`)

### 3.1 Scheduled Tasks ([`routes/console.php`](file:///home/zendrick/projects/Clinic/routes/console.php))
1. `clinic:evaluate-reminders` — `everyFifteenMinutes()->withoutOverlapping()` -> [`EvaluateRemindersCommand.php`](file:///home/zendrick/projects/Clinic/app/Console/Commands/EvaluateRemindersCommand.php) -> `ReminderEngineInterface::evaluateDueReminders()`
2. `calendar:prune-changes` — `hourly()->withoutOverlapping()` -> [`PruneCalendarChangesCommand.php`](file:///home/zendrick/projects/Clinic/app/Console/Commands/PruneCalendarChangesCommand.php) -> `CalendarChangePublisher::prune()`
3. `exports:prune-expired` — `daily()->withoutOverlapping()` -> [`PruneExpiredExportsCommand.php`](file:///home/zendrick/projects/Clinic/app/Console/Commands/PruneExpiredExportsCommand.php) -> `DataExport` storage cleanup
4. `appointments:mark-elapsed-no-show` — `hourly()->withoutOverlapping()` -> [`MarkElapsedAppointmentsNoShowCommand.php`](file:///home/zendrick/projects/Clinic/app/Console/Commands/MarkElapsedAppointmentsNoShowCommand.php)

### 3.2 Manual / Worker CLI Commands (`app/Console/Commands/`)
Plus inline `inspire` in `routes/console.php`:
- `CreatePlatformOperatorCommand` (`platform:create-operator`)
- `MigrateLegacyClinicDataCommand` (`clinic:migrate-legacy` / fail-closed `--source` / `--rollback` / `--backup-proof`)
- `ProcessDeliveriesCommand` (`clinic:process-deliveries` worker loop)
- `RelayOutboxEventsCommand` (`realtime:relay-outbox` SSE MySQL->Redis stream relay loop)
- `ReconcileCentralTenantsCommand` (`tenants:reconcile-central`)
- `SeedClinicQaLabFixturesCommand` / `SeedThreeClinicStagingCommand` (QA/staging fixtures)

---

## 4. Major Feature-to-Architecture & Test Mapping

| Major Feature | Controller(s) | Validation (`Request` / Inline) | Domain Action(s) / Service(s) | Primary Model(s) / Table(s) | Permission / Plan Gate | Automated Test Coverage |
|---|---|---|---|---|---|---|
| **Auth, Direct Login, Central OIDC & Password Reset** | `XoftwareOAuthController`, `PasswordResetController`, `FrontendFoundationController` (`root`, `loginNotice`, `establishDevSession`) | Inline `$request->validate` (`token`, `email`, `password\|confirmed\|min:8`) | `ExternalIdentityService`, `SecurityAuditService` *(bypassed in reset)*, `TenantProvisioningService` | `User` (`users`), `external_identities`, `password_reset_tokens`, `sessions`, `SecurityAuditEvent` | Public (`web`), `throttle:10,1` on `/auth/xoftware-callback` POST & `/reset-password` | `DirectLoginAndLogoutTest.php`, `XoftwareSSOFlowTest.php`, `AuthenticationTest.php`, `AutomaticClinicOnboardingTest.php`, `root-redirect-and-auth.spec.ts`, `dentra_sso_boundary_security.spec.ts` |
| **Workforce Invitations & Team Onboarding** | `FrontendFoundationController` (`storeInvitation`..`acceptWorkforceInvitation`), `PlatformAccountsController` | Inline `$request->validate` (`email`, `role`, `branch_ids[]`, `license_number`) | `TransactionalEmailService`, `CapabilityResolverService`, `PlatformAccountManagementService` *(broken invite)* | `WorkforceInvitation`, `TenantMembership`, `BranchMembership`, `DentistProfile`, `NotificationDelivery` | `org_owner`/`admin`/`branch_admin` (`branch_admin` restricted to `doctor`/`staff`); quota & active sub check | `ClinicWorkforceManagementTest.php`, `DentistCredentialGovernanceTest.php`, `workforce-and-logout-ux.spec.ts`, `PlatformAccessManagementTest.php` |
| **Public Appointment Confirmation** | `PatientAppointmentConfirmationController` (`show`, `confirm`) | Inline query/body `token` | `AppointmentTokenService`, `CalendarChangePublisher`, `SecurityAuditService` | `AppointmentToken`, `Appointment`, `AppointmentStatusHistory`, `calendar_change_events` | Public signed token (`SHA-256` single-use); `throttle:20,1` on submit | `AppointmentConfirmationLoopTest.php` |
| **Public Queue Display Monitor (Zero-PHI TV)** | `PublicQueueDisplayController` (`display`, `publicState`, `index`, `state`) | Path slug validation (`status='active'`) | `DoctorStatusService`, queue ticket projection | `Tenant`, `Branch`, `QueueTicket`, `DentistProfile`, `DentistSchedule` | Public routes (`/display/*`) & authenticated `/app/queue/public-display*` | `PublicWaitingScreenAndRoleParityTest.php`, `walkin_ticket_and_public_display.spec.ts` |
| **Platform Super-Admin Control Plane** | `PlatformDashboardController`, `PlatformAccountsController`, `PlatformClinicsController`, `PlatformMonitoringController`, `PlatformSettingsController`, `PlatformSupportController`, `PlatformConnectionController` | Inline `$request->validate` | `PlatformAccountManagementService`, `PlatformClinicDirectoryService`, `PlatformMonitoringService`, `PlatformSupportService`, `PlatformAuthorizationService`, `SatellitePairingService` | `User`, `Tenant`, `Branch`, `PlatformIncident`, `PlatformIncidentUpdate`, `PlatformSupportTicket`, `PlatformSupportMessage`, `satellite_pairing_tokens`, `satellite_keys`, `SecurityAuditEvent` | `auth` + `EnsurePlatformOperator` (`role='system'`, `is_platform_operator=true`, Central SSO verification) | `PlatformSuperAdminControlCenterTest.php`, `PlatformOperatorIsolationTest.php`, `PlatformAccessManagementTest.php`, `UnifiedSuperAdminSsoTest.php`, `SatellitePairingTest.php`, `SatelliteChallengeTest.php`, `super-admin-platform.spec.ts` |
| **Clinic Admin Hub, Branches, Branding, Exports & Audit Logs** | `ClinicAdminController`, `FrontendFoundationController`, `AuditTrailController` | Inline `$request->validate` + MIME file validation | `TenantDataExportService`, `DataExportAuthorizationService`, `SecurityAuditService`, `NavigationCapabilityModel` | `Tenant`, `Branch`, `BranchMembership`, `ProcedureTemplate`, `DataExport`, `SecurityAuditEvent`, `PatientDoctorAssignment`, `PatientReleaseLog` | `org_owner`/`admin`/`branch_admin`; `DataExportPolicy`; `CapabilityResolver` (`reports.view`, `patients.view`); exports allowed in expired mode | `ClinicAdminModularDashboardTest.php`, `ClinicOnboardingAndBrandingTest.php`, `DataExportTest.php`, `ClinicalDataExportIntegrityTest.php`, `BranchIsolationTest.php`, `TenantIsolationTest.php`, `admin-dashboard-modular.spec.ts` |
| **Patient Directory, Registration, Encryption & Doctor Assignment** | `PatientDirectoryController`, `PatientRegistrationController`, `AuditTrailController@patientActivity` | `StorePatientRequest`, `UpdatePatientRequest`, inline assignment/medical alert rules | `PatientRegistrationService`, `PatientDuplicateService`, `PatientCryptoService`, `PatientDoctorAssignmentService`, `PatientDirectoryService` | `Patient` (`patients`), `tenant_chart_sequences`, `patient_branch_assignments`, `PatientDoctorAssignment`, `PatientReleaseLog`, `Household` | `patients.list`, `patients.view`, `patients.create`, `patients.edit`, `clinical_records.read_limited` / `read`; `DEC-02`/`DEC-03` preserved | `PatientRegistrationTest.php`, `PatientDirectoryTest.php`, `PatientEditingAndDuplicateTest.php`, `PatientCryptoTest.php`, `ChartNumberTest.php`, `PatientDoctorAssignmentAndActivityTest.php`, `PatientAuthorizationTest.php`, `PatientCapabilityTest.php`, `PatientTenantIsolationTest.php`, `patient-registration.spec.ts`, `patient-directory.spec.ts` |
| **Appointment Scheduling, Lifecycle & Realtime Calendar** | `AppointmentCalendarController`, `AppointmentLifecycleController`, `CalendarStreamController` | `StoreAppointmentRequest`, `RescheduleAppointmentRequest`, `CancelAppointmentRequest`, `ConfirmAppointmentRequest`, `MarkNoShowRequest` | `CreateAppointmentAction`, `CreateOpenTimeAppointmentAction`, `RescheduleAppointmentAction`, `AppointmentLifecycleService`, `DentistAvailabilityService`, `CalendarChangePublisher`, `AppointmentTokenService` | `Appointment`, `AppointmentStatusHistory`, `AppointmentToken`, `appointment_idempotency_keys`, `calendar_change_events`, `DentistSchedule`, `DentistProfile` | `appointments.view`, `.create`, `.reschedule`, `.manage_status`, `.cancel` *(Note: `slots()` misses explicit check; `billingSummary()` has `entitlements[0]` bug)* | `AppointmentSchedulingTest.php`, `ConcurrentSchedulingSafetyTest.php`, `AppointmentLifecycleTest.php`, `OpenTimeAppointmentTest.php`, `RealtimeCalendarTest.php`, `Slice2CalendarParityTest.php`, `appointment-scheduling.spec.ts`, `appointment_lifecycle.spec.ts`, `calendar-realtime-multiclient.spec.ts` |
| **Walk-In Intake & Queue Operations + Staff Dashboard** | `WalkInIntakeController`, `QueueTicketController`, `StaffDashboardController` | `StoreWalkInIntakeRequest`, `StoreQueueTicketRequest`, `AssignQueueDentistRequest`, inline rules on `cancel`/`call` | `RegisterWalkInArrivalAction`, `CreateQueueTicketAction`, `AssignQueueDentistAction`, `CallQueuePatientAction`, `ClaimNextQueuePatientAction`, `CancelQueueTicketAction`, `MarkQueueTicketNoShowAction`, `RevertQueueTicketAction`, `AcceptWalkInTicketAction` | `WalkInIntake`, `QueueTicket`, `queue_ticket_counters`, `queue_assignment_logs`, `PatientVisit`, `DentistChairSession` | `queue.view`, `queue.manage` *(Note: `QueueTicketController::cancel()` misses capability check)*; active chair operator checks on `callNext`/`callPatient`/`acceptWalkIn` | `WalkInIntakeTest.php`, `QueueManagementTest.php`, `QueueConcurrencySafetyTest.php`, `DccLiveQueueOperationsTest.php`, `Slice3ReceptionAndDccParityTest.php`, `reception_and_dcc_queue.spec.ts`, `open_time_and_walk_in.spec.ts` |
| **Doctor Command Center (DCC) & Dentist Status** | `DoctorCommandCenterController`, `DentistStatusController` | `UpdateDentistStatusRequest` | `DoctorStatusService`, `DentistAvailabilityService`, `CompleteClinicalEncounterAction` (summary helpers) | `DentistProfile`, `dentist_status_logs`, `QueueTicket`, `Appointment`, `PatientVisit` | Verified dentist (`role='doctor'` or `DentistProfile::isVerified()`); `ClinicalPlanGate` | `Role3DoctorDccAndClinicalSecurityTest.php`, `DccLiveQueueOperationsTest.php`, `ClinicalEncounterParityTest.php` |
| **Clinical Encounter Workspace (SOAP, Odontogram, Ledger, Attachments)** | `ClinicalWorkspaceController`, `ClinicalLedgerController`, `ClinicalOdontogramController`, `ClinicalAttachmentController`, `ProcedureTemplateController` | Inline `$request->validate` + `mimes:jpeg,jpg,png,webp,gif` (`10MB`, max `5` per visit) | `InitializeClinicalEncounterAction`, `CompleteClinicalEncounterAction`, `SaveClinicalNotesAction`, `AddClinicalNoteAmendmentAction`, `SaveToothConditionAction`, `ClearOdontogramAction`, `SaveVisitTreatmentLedgerAction`, `GetProcedureTemplatesAction`, `ClinicalPlanGate` | `PatientVisit`, `ClinicalNote`, `ClinicalNoteAmendment`, `PatientToothRecord`, `VisitTreatmentLedger`, `LedgerEditLog`, `VisitAttachment`, `ProcedureTemplate`, `DentistChairSession`, `ClinicalFollowUp` | Clinician-only (`doctor` or dual-hat verified dentist `DEC-07`/`DEC-09`); Pro plan (`ClinicalPlanGate`); `DEC-01` read-only staff block | `ClinicalWorkspaceTest.php`, `OdontogramTest.php`, `VisitCompletionTest.php`, `Slice4ClinicalWorkspaceParityTest.php`, `ProcedureTemplateCatalogTest.php`, `Role3DoctorDccAndClinicalSecurityTest.php`, `MedicalDocumentSecurityTest.php`, `clinical_encounter_parity.spec.ts` |
| **Billing, POS Invoicing, Packages & Email Receipts** | `BillingInvoiceController`, `ClinicPackageController`, `PatientPackageController` | Inline `$request->validate` (`DEC-06` `remarks` required on package payments; tender enums differ) | `CreateInvoiceFromVisitAction`, `RecordPaymentTransactionAction`, `EnrollPatientPackageAction`, `RecordPackagePaymentAction`, `TenantSequenceService`, `TransactionalEmailService` | `Invoice`, `InvoiceItem`, `PaymentTransaction`, `tenant_invoice_sequences`, `ClinicPackage`, `PatientPackage`, `PackagePayment`, `VisitTreatmentLedger` | `billing.view`, `billing.write`, `billing.process_payment`, `billing.void_invoice` (`org_owner`/`admin`/`branch_admin` only per `DEC-08`); plan gate; `dental_assistant` default deny | `FormalInvoicingAndPaymentTest.php`, `ClinicPackageAndEnrollmentTest.php`, `Slice5PackagesAndBillingParityTest.php`, `PosFinancialIntegrityTest.php`, `slice5_billing_packages_local.spec.ts` |
| **Follow-Up Center, Reminders & Notifications** | `FollowUpCenterController`, `AppointmentLifecycleController@sendReminder`, `ReminderActionController`, `ProviderWebhookController` | Inline `$request->validate` (`followup_type`, `status`, `due_date`) | `TransactionalEmailService`, `NotificationDispatcher`, `DeliveryExecutionService`, `ActionTokenService`, `ProviderWebhookProcessor`, `EvaluateRemindersJob`, `SendAppointmentConfirmationEmailJob`, `SendClinicTransactionalEmailJob` | `ClinicalFollowUp`, `ClinicalFollowupLog`, `NotificationDelivery`, `reminder_instances`, `notification_templates`, `communication_consents`, `provider_delivery_events` | Branch & clinic RBAC (`admin`/`doctor`/`staff`); Pro/reminder capabilities; signed tokens on `/api/v1/actions/{token}` | `Slice6FollowUpCenterParityTest.php`, `Gate5CommunicationAndIntegrationTest.php`, `NotificationOrchestrationTest.php`, `DeliveryExecutionWorkerTest.php`, `ReminderVersioningTest.php`, `SmtpIntegrationAndDynamicSenderTest.php` |
| **Central Xoftware X Sync & Webhooks** | `WebhookController`, `SatelliteChallengeController`, `HealthCheckController` | Challenge payload validation | `WebhookSecurityService`, `SubscriptionLifecycleService`, `SatellitePairingService`, `OutboxRelayService` | `processed_webhook_events`, `TenantSubscription`, `satellite_keys`, `satellite_pairing_tokens`, `satellite_connection_logs`, `sse_events` | `ValidateWebhookSecurity` (`webhook.security`) on `webhooks/xoftware`; Ed25519 signature verification | `WebhookSecurityTest.php`, `SatelliteEd25519WebhookTest.php`, `AuthoritativeSubscriptionVersionOrderingTest.php`, `SubscriptionLifecycleReconciliationTest.php`, `RealtimeSubscriptionSyncTest.php` |
| **Legacy SQL Data Migration** | CLI-only (`MigrateLegacyClinicDataCommand`) | CLI flags (`--source`, `--rollback`, `--backup-proof`, `--dry-run`, `--sanitize`) | `LegacyMigrationService`, `LegacySqlDumpParser` | `LegacyIdCrosswalk` (`legacy_id_crosswalks`) + all migrated domain tables (`patients`, `invoices`, `patient_packages`, `patient_visits`, etc.) | Fail-closed Artisan CLI (`BACKUP_PROOF_REQUIRED` on staging/prod); `DEC-05` / `EX-01..13` quarantined | `Slice7LegacySqlMigrationParityTest.php`, `Stage6HardeningRegressionTest.php` |
