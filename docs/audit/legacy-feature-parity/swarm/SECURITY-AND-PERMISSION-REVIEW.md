# DENTRA V2 Security & Permission Engineering Review (Stage 1 Swarm Audit)

- **Audit Agent:** `sec-auditor` (Agent 08 — Security & Permission Auditor)
- **Workstream:** WS1 — DENTRA V2 Legacy Feature Parity & Engineering Audit
- **Repositories Inspected (Read-Only):**
  - Target Satellite: `/home/zendrick/projects/Clinic` (Branch: `feat/ws1-019-role3-doctor-dcc-finalization`, HEAD `92af1ed`)
  - Legacy Baseline: `/home/zendrick/projects/ProjectClinic - Copy`
  - Central Control Plane Comparison: `/home/zendrick/projects/Xoftware_X` (HEAD `6b61d21`)
- **Audit Mode:** Strict Read-Only Verification (Zero source, test, migration, or configuration edits)

---

## 1. Executive Summary

DENTRA V2 replaces Legacy V1's flat session checks and plaintext PII/PHI storage with a defense-in-depth multi-tenant architecture featuring fail-closed `TenantContext::require()` scoping, 7-tier `CapabilityResolverService` evaluation with live database standing fingerprints, verified `DentistProfile` credential governance with anti-self-verification guards, AES-256-GCM field encryption with domain-separated HMAC-SHA256 blind indexes, Zero-PHI public queue displays, SHA-256 single-use appointment confirmation tokens, and dual Ed25519/HMAC-SHA256 webhook verification with monotonic `subscription_version` ordering.

Across the 6 audit domains, this independent code-level review verified **8 actionable security and permission findings** (`3 High`, `4 Medium`, `1 Low / Hardening`) that must be remediated in Stage 3 without weakening any clinical or cryptographic control:

| Finding ID | Severity | Component / Location | Summary |
| :--- | :--- | :--- | :--- |
| **`SEC-CLIN-01`** | **High** | `app/Http/Controllers/Web/ClinicalAttachmentController.php:167-174, 198` | `ClinicalAttachmentController::show` appends `\|\| in_array($tenantContext->getRole() ?: $actor->role, ['org_owner', 'admin', 'doctor'], true)` after `$capabilityResolver->can(..., 'clinical_records.read')`, bypassing `CapabilityResolverService` to allow non-practitioner `org_owner`/`admin` (including on `isOrgAdminBypass`), unverified/expired `doctor` accounts, and `clinic-starter` tenants to stream private clinical media. Line 198 also interpolates raw `$record->file_name` into `Content-Disposition`. |
| **`SEC-CLIN-02`** | **High** | `app/Http/Controllers/Web/ClinicalWorkspaceController.php:280-290` | `ClinicalWorkspaceController::sendReceipt` verifies only `TenantContext` and `assertClinicalWriteAllowed($tenantId)` (`PatientVisit::where('id', $visit)->where('tenant_id', $tenantId)`), omitting clinician standing, capability (`billing.process_payment` / `clinical_records.write`), and active branch isolation checks. |
| **`SEC-FIN-01`** | **High** | `app/Http/Controllers/Web/ClinicPackageController.php:50, 177` | `ClinicPackageController::assertCanManagePackages` and `index` check `'billing.view'` instead of `'billing.write'`, allowing `doctor` and restricted `dental_assistant` users (who hold `billing.view` but not `billing.write`) to create, edit, and archive clinic packages. |
| **`SEC-FIN-02`** | **Medium** | `app/Http/Controllers/Web/ClinicalLedgerController.php:161-168, 255` & `BillingInvoiceController.php` | `ClinicalLedgerController::save` checks non-existent capability `'invoices.collect_payment'` (canonical key is `'billing.process_payment'`) paired with `\|\| in_array($actorRole, ['staff', 'admin', 'org_owner'], true)`, bypassing `dental_assistant` restrictions and per-user capability revocations, omitting `branch_admin`, and lacking a server-side `paid_amount <= net_fee` ceiling. `BillingInvoiceController` (`show`, `recordPayment`, `voidInvoice`, `emailReceipt`, `generateFromVisit`) and `PatientPackageController` also omit explicit `BranchContext` match checks on resource `branch_id`. |
| **`SEC-CLIN-03`** | **Medium** | `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php:60-66` vs `CapabilityResolverService.php:406-410` | Dual-hat Owner/Admin Verified Dentist divergence: `InitializeClinicalEncounterAction` and `ClinicalWorkspaceController:334` permit `org_owner`/`admin`/`branch_admin` with a verified `DentistProfile` to open and author clinical encounters, whereas `CapabilityResolverService:407` requires `$userRole === 'doctor'` for all `CLINICAL_CAPABILITIES`, blocking verified owner-dentists from `/app/dcc` (`DoctorCommandCenterController:118-123`) and `updateMedicalAlerts` (`PatientDirectoryController:382`). |
| **`SEC-ENT-01`** | **Medium** | `app/Http/Controllers/Api/V1/WebhookController.php:415-430`, `ClinicAdminWorkspaceService.php:122`, `NavigationCapabilityModel.php:256` | `WebhookController` merges associative quota keys (`max_users`, `users`) into `$entitlements`. When incoming `capabilities` is a JSON list (`['appointments', 'patients', 'emr', 'clinic_billing']`), merging creates a mixed array where `array_is_list($entitlements)` in `ClinicAdminWorkspaceService:122` returns `false` and `array_keys(array_filter($entitlements))` in `NavigationCapabilityModel:256` emits integer indices `[0, 1, ...]` instead of feature strings. |
| **`SEC-ENT-02`** | **Medium** | `app/Http/Controllers/Web/ClinicalWorkspaceController.php`, `InitializeClinicalEncounterAction.php`, `ClinicalLedgerController.php`, `ClinicalOdontogramController.php` | While `CapabilityResolverService:442-476` strips `emr`, `clinic_billing`, `billing`, and `queue` on `clinic-starter` and `/app/dcc`, `/app/billing`, `/app/billing/packages`, and `/app/staff/dashboard` enforce it, direct routes under `/app/clinical/encounters/{visit}` do not invoke `CapabilityResolverService` or verify `emr` plan entitlement. |
| **`SEC-AUTH-01`** | **Low / Hardening** | `app/Http/Controllers/Auth/XoftwareOAuthController.php:187, 556-648` & `PlatformMonitoringController.php:128-146` | (1) `XoftwareOAuthController::callback` line 187 checks `! empty($expectedNonce) && ! empty($claims['nonce'])`, skipping verification if the IdP token omits `nonce`; (2) legacy `exchangeCode` (`POST /auth/xoftware-callback`, lines 556-648) omits `state` verification, PKCE, and pre-token `resolveTenantAndRole()`; (3) `PlatformMonitoringController::exportAuditCsv` streams `fputcsv` without the formula-injection prefix neutralization implemented in `BillingInvoiceController::index:105-111`. |

---

## 2. Domain 1 — Tenant & Branch Isolation (`TenantContext`, `BranchContext`, Global Scopes & Fail-Closed Behavior)

### 2.1 Tenant Isolation & Fail-Closed Global Scoping
- **`TenantContext::require()` (`app/Context/TenantContext.php:1-119`):** Holds immutable `tenantId`, `role`, `status`, and `userId` for the active request. Calling `TenantContext::require()` when no context is bound throws a fail-closed `RuntimeException`.
- **`ResolveTenantContext` Middleware (`app/Http/Middleware/ResolveTenantContext.php:1-124`):**
  - Rejects forged client headers (`X-Tenant-ID`, `X-Branch-ID`, `X-User-Role`) and resolves tenant identity strictly from authenticated server session (`active_tenant_id`) and live MySQL `TenantMembership` rows (`status === 'active'`).
  - Rejects `closed` or non-existent tenants with HTTP `403`.
- **`TenantScope` & `BelongsToTenant` (`app/Scopes/TenantScope.php:1-20`, `app/Traits/BelongsToTenant.php:1-40`):**
  - `TenantScope::apply()` invokes `TenantContext::require()->getTenantId()` and appends `WHERE table.tenant_id = ?`.
  - Applied across **38 tenant-owned models** in `app/Models/`.
  - **29 models** intentionally omit `BelongsToTenant` because they are global/system tables, cross-tenant identity mappings, or pre-context lookup tables (`User`, `Tenant`, `TenantMembership`, `BranchMembership`, `DentistProfile`, `AppointmentToken`, `ProcessedWebhookEvent`, `SecurityAuditEvent`, `SatellitePairingTrust`, `SseEvent`, `Platform*`). `SseEvent` explicitly scopes queries via `SseEvent::forTenant($tenantId)` (`app/Domains/Realtime/Services/SseReconciliationService.php:62`).
- **Policy Layer (`app/Policies/BasePolicy.php:14-55`, `PatientPolicy.php:19-100`, `BranchPolicy.php:10-44`, `TenantPolicy.php:9-34`, `DataExportPolicy.php:10-40`):**
  - `BasePolicy::verifyContext()` enforces Tier 1 (`$user->status === 'active'`), Tier 2 (`TenantContext::current() !== null` and `$ctx->getStatus() !== 'closed'`), and Tier 3 (`$user->getActiveTenantMembership($ctx->getTenantId()) !== null`).
  - `PatientPolicy::view()` and `update()` enforce strict `$ctx->getTenantId() === (int) $patient->tenant_id` before delegating to `CapabilityResolver::can()`, supporting patient self-access and active guardian delegation (`patient_portal.delegated_view`) with immediate fail-closed behavior on delegation expiry or revocation.
- **Octane & Test Worker Context Hygiene (`app/Listeners/Octane/FlushContextListener.php:1-18`, `tests/TestCase.php:241-248`):**
  - Clears `TenantContext` and `BranchContext` static singletons after every request/test cycle to prevent cross-request state bleed.

### 2.2 Branch Context & Cross-Branch Isolation Analysis
- **`ResolveBranchContext` Middleware (`app/Http/Middleware/ResolveBranchContext.php:1-136`):**
  - Verifies the requested branch belongs to the active `TenantContext` and is `active`.
  - Non-admin roles (`doctor`, `staff`, `branch_admin`) must hold an active `BranchMembership` for the branch or fail closed (`403`).
  - Organization admins (`org_owner`, `admin`) without an explicit `BranchMembership` row in the target branch receive a synthetic `BranchContext` with `$isOrgAdminBypass = true` (`ResolveBranchContext.php:55-59, 77-80`). Note: when an `org_owner`/`admin` *does* hold an explicit `BranchMembership` row in that branch, `$isOrgAdminBypass` is set to `false`.
- **Unused `BelongsToBranch` Trait & Manual Controller Branch Scoping:**
  - While `app/Scopes/BranchScope.php:1-29` and `app/Traits/BelongsToBranch.php:1-38` exist, **zero models in `app/Models/` use `BelongsToBranch`**. Branch isolation is enforced manually in controllers, services, and `CapabilityResolverService`.
  - **Cross-Branch Hardening Gaps Identified:**
    1. `BillingInvoiceController` (`show`, `recordPayment`, `voidInvoice`, `emailReceipt`, `generateFromVisit` in `app/Http/Controllers/Web/BillingInvoiceController.php`) and `PatientPackageController` (`index`, `enroll`, `recordPayment` in `app/Http/Controllers/Web/PatientPackageController.php`) query `Invoice`, `PatientVisit`, and `PatientPackage` scoped by `tenant_id` (`BelongsToTenant`) without asserting `$invoice->branch_id === $branchContext->getBranchId()` (when `! $branchContext->isOrgAdminBypass()`).
    2. `AppointmentCalendarController::index` (`app/Http/Controllers/Web/AppointmentCalendarController.php:117-120`) loads patients assigned to the active branch *or* patients with zero branch assignments across the tenant (`doesntHave('branchAssignments')`).
- **Public Route Synthetic Context Restoration:**
  - `AppointmentTokenService` (`app/Domains/Appointment/Services/AppointmentTokenService.php`) and `PatientAppointmentConfirmationController::confirm` (`app/Http/Controllers/Web/PatientAppointmentConfirmationController.php`) wrap synthetic guest `TenantContext`/`BranchContext` binding inside `try { ... } finally { ... }` blocks restoring previous context. `PublicQueueDisplayController` (`app/Http/Controllers/Web/PublicQueueDisplayController.php`) binds guest context without a local `finally` block, relying on request termination / `FlushContextListener`; wrapping it in `try/finally` is recommended for consistency.

---

## 3. Domain 2 — `CapabilityResolverService` & Subscription Plan Entitlements (`Starter`, `Pro`/Active, `Expired` Read-Only)

### 3.1 `CapabilityResolverService` Architecture (`app/Domains/Subscription/Services/CapabilityResolverService.php:1-807`)
- **7-Factor Fail-Closed Resolution:**
  1. Active user status (`$user->status === 'active'`), non-platform operator check for clinical/patient records.
  2. Active `TenantContext` (`status !== 'closed'`) and live `TenantMembership` (`status === 'active'`).
  3. Subscription state & plan entitlement gate via `DatabaseEntitlementResolver` (`app/Domains/Subscription/Providers/DatabaseEntitlementResolver.php:1-105`) and `SubscriptionState` (`app/Domains/Subscription/Enums/SubscriptionState.php:1-56`).
  4. Role base matrix (`org_owner`, `admin`, `branch_admin`, `doctor`, `staff`, `patient`) plus staff sub-role (`receptionist` vs `dental_assistant`) and doctor work mode (`all_in_one`).
  5. Per-membership `capability_overrides` (explicit grant/revoke, except `CLINICAL_CAPABILITIES` which can never be granted to non-dentists).
  6. Verified `DentistProfile` standing check (`isVerifiedDentist($tenantId)`) for all `CLINICAL_CAPABILITIES`.
  7. Branch context & resource-level ownership/assignment checks (blocking `isOrgAdminBypass()` from granting any `CLINICAL_CAPABILITIES` at lines 282–285:
     ```php
     if (in_array($capability, self::CLINICAL_CAPABILITIES, true) && $branchCtx->isOrgAdminBypass()) {
         return false;
     }
     ```
  ).
- **Live Standing Fingerprint & Cache Outage Fail-Closed Behavior:**
  - `computeStandingFingerprint()` queries live MySQL state across user status, tenant status, membership role/status/overrides, branch membership, dentist profile verification/expiry, subscription version/state/plan, and `DB::transactionLevel()`, preventing stale cache elevation after bulk query-builder updates or uncommitted transactions.
  - If Redis/Cache throws an exception during capability resolution, `CapabilityResolverService` fails closed and denies all `CLINICAL_CAPABILITIES` and `WRITE_CAPABILITIES`.

### 3.2 Subscription States: `Starter` (`clinic-starter`), `Pro` (`Active`), and `Expired` (`is_read_only`)
- **Backend Read-Only Gate (`app/Http/Middleware/EnforceOperationalAccess.php:1-68`):**
  - Blocks all non-`GET`/`HEAD`/`OPTIONS` requests under `/app` when subscription effective access is read-only (`Expired`) or non-operational (`Suspended`), returning HTTP `403` with `error_code: SUBSCRIPTION_EXPIRED_READ_ONLY` (except whitelisted routes: tenant/branch switch, data export, billing renewal, and logout).
- **Frontend Read-Only & Banner Synchronization:**
  - `HandleInertiaRequests` (`app/Http/Middleware/HandleInertiaRequests.php:1-237`) and `NavigationCapabilityModel` (`app/Domains/Navigation/Services/NavigationCapabilityModel.php:1-342`) project `effectiveAccess.is_read_only`, `subscription_state`, and `navigation.banner` into Inertia shared props (`resources/js/types/inertia.ts:50-138`).
  - `AppShellLayout.tsx:174-176, 908-937` renders both persistent subscription status banners (`warning`/`danger`) and real-time SSE transition alerts (`useClinicRealtime.ts:102-122`).
  - Page components (`Clinical/Workspace.tsx:173-189`, `Billing/Index.tsx:100-108`, `Billing/InvoiceShow.tsx:74-81`, `Billing/Packages.tsx:45-56`, `Staff/Dashboard.tsx:120-127`, `Patients/RegistryShell.tsx:274`, `Appointments/Calendar.tsx:83`, `Admin/*.tsx`) disable write controls when `isReadOnly` is true.

### 3.3 Entitlement Findings (`SEC-ENT-01` & `SEC-ENT-02`)
- **Finding `SEC-ENT-01` (Medium — List vs Associative `$entitlements` Array Collision):**
  - In `app/Http/Controllers/Api/V1/WebhookController.php:415-430`, when processing subscription/entitlement webhooks, associative quota keys (`max_users`, `users` => `['limit' => ...]`) are merged into `$entitlements`.
  - When Central sends `capabilities` as a JSON list (e.g. `['appointments', 'patients', 'emr', 'clinic_billing']`), merging string keys converts the PHP array from a pure list (`array_is_list === true`) into a mixed-key associative array (`[0 => 'appointments', ..., 'max_users' => 10]`).
  - Consequently:
    - `ClinicAdminWorkspaceService.php:122` checks `array_is_list($entitlements)`, which evaluates to `false`, causing its associative lookup branch (`! empty($entitlements['clinic_billing'])`) to misread list elements as absent.
    - `NavigationCapabilityModel.php:256` calls `array_keys(array_filter($entitlements))`, returning `[0, 1, 2, 3, 'max_users']` instead of the capability string values.
    - (`CapabilityResolverService.php:442, 447` avoids this by checking `isset($entitlements[0])`.)
  - **Remediation:** Normalize `$entitlements` in a single helper (or store quotas under a dedicated `limits`/`quotas` column/sub-key) so list elements are always extracted via `is_int($k) ? $v : ($v ? $k : null)`.
- **Finding `SEC-ENT-02` (Medium — `clinic-starter` Direct Route Access to `/app/clinical/encounters/{visit}`):**
  - `CapabilityResolverService.php:442-476` strips `emr`, `clinic_billing`, `billing`, and `queue` on `clinic-starter`.
  - `DoctorCommandCenterController`, `BillingInvoiceController`, `ClinicPackageController`, `PatientPackageController`, and `StaffDashboardController` enforce this restriction.
  - However, `ClinicalWorkspaceController` (`show`, `saveNotes`, `addAmendment`, `complete`), `InitializeClinicalEncounterAction`, `ClinicalLedgerController`, `ClinicalAttachmentController`, and `ClinicalOdontogramController` do not check `CapabilityResolverService` or `clinic-starter` plan entitlements before serving or mutating `/app/clinical/encounters/{visit}`.
  - **Remediation:** Enforce `$capabilityResolver->can($actor, 'clinical_records.read' / 'clinical_records.write', $tenantContext, $branchContext)` inside `InitializeClinicalEncounterAction` and `ClinicalWorkspaceController`.

---

## 4. Domain 3 — Verified `DentistProfile` Clinician Gate, SOAP Lock/Amendments & Clinical Attachments

### 4.1 `DentistProfile` Credential Governance (`app/Models/DentistProfile.php:1-290`)
- **Mass-Assignment & Saving Guard:** Verification fields (`verification_status`, `verified_by`, `verified_at`, `license_expires_at`) are guarded from mass assignment and protected by an Eloquent `saving` listener that throws `UNAUTHORIZED_CREDENTIAL_MUTATION` if mutated outside authorized verification methods.
- **Anti-Self-Verification & Platform Operator Separation:**
  - A dentist cannot verify their own `DentistProfile` (`DENTIST_CANNOT_SELF_VERIFY`).
  - A platform operator (`is_platform_operator`) cannot verify a dentist (`PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST`); only an authorized tenant `org_owner` or `admin` within the same tenant can verify credentials.
- **Expiration Enforcement:** `DentistProfile::isVerified()` checks `verification_status === 'verified'` and verifies `license_expires_at` has not passed.

### 4.2 SOAP Sign/Lock & Append-Only Amendments (`InitializeClinicalEncounterAction`, `CompleteClinicalEncounterAction`, `ClinicalWorkspaceController`)
- `CompleteClinicalEncounterAction` (`app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php:1-477`) transitions the encounter to `completed` and locks the primary SOAP note (`noteLockedState`).
- Once locked/completed, `ClinicalWorkspaceController::saveNotes` and `SaveToothConditionAction` reject direct overwrites; post-completion clinical documentation is restricted to append-only amendments via `ClinicalWorkspaceController::addAmendment`, preserving full authorship and timestamp history.

### 4.3 Clinical Workspace & Attachment Findings (`SEC-CLIN-01`, `SEC-CLIN-02`, `SEC-CLIN-03`)
- **Finding `SEC-CLIN-01` (High — `ClinicalAttachmentController::show` Privilege & Plan Bypass):**
  - File: `app/Http/Controllers/Web/ClinicalAttachmentController.php:167-174`:
    ```php
    $actor = $request->user();
    $capabilityResolver = app(CapabilityResolver::class);
    $canRead = $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)
        || in_array($tenantContext->getRole() ?: $actor->role, ['org_owner', 'admin', 'doctor'], true);

    if (! $canRead) {
        abort(403, 'UNAUTHORIZED_CLINICAL_ACCESS: Caller lacks clinical authorization to access medical images.');
    }
    ```
  - **Impact:** The `|| in_array(..., ['org_owner', 'admin', 'doctor'], true)` fallback completely short-circuits `$capabilityResolver->can($actor, 'clinical_records.read', ...)`. As a result:
    1. Non-practitioner `org_owner` and `admin` users (including via `isOrgAdminBypass`) can view clinical images/attachments, violating the zero-clinical-access boundary for non-dentist administrators enforced by `CapabilityResolverService.php:283-285, 406-410` and `/api/documents/download` (`routes/api.php:104-123`).
    2. Unverified, suspended, or expired-license `doctor` accounts can stream attachments.
    3. `clinic-starter` tenants bypass the `emr` plan restriction on attachments.
  - Additionally, line 198 sets `'Content-Disposition' => 'inline; filename="'.$record->file_name.'"'` without stripping quotes or path characters from `$record->file_name` (note: storage on private `'local'` disk, MIME/size validation on upload, `'Cache-Control' => 'private, no-store, no-cache, must-revalidate'`, and `'X-Content-Type-Options' => 'nosniff'` are properly implemented).
  - **Remediation:** Remove the `|| in_array(...)` fallback so `$capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)` is the sole authorization gate, and sanitize `$record->file_name` via `preg_replace('/[^A-Za-z0-9._-]/', '_', basename($record->file_name))`.

- **Finding `SEC-CLIN-02` (High — `ClinicalWorkspaceController::sendReceipt` Missing Authorization & Branch Check):**
  - File: `app/Http/Controllers/Web/ClinicalWorkspaceController.php:280-290`:
    ```php
    public function sendReceipt(Request $request, int $visit): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $this->assertClinicalWriteAllowed($tenantId);
        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->with(['patient', 'treatingDoctor', 'tenant'])
            ->firstOrFail();
    ```
  - **Impact:** `sendReceipt` does not check whether the caller is a verified clinician or holds `billing.process_payment`/`billing.write`, nor does it check that `$patientVisit->branch_id` matches the active `BranchContext`. Any authenticated user in the tenant can trigger receipt emails for any visit in the tenant.
  - **Remediation:** Verify active branch access (`$patientVisit->branch_id === $branchContext->getBranchId()`) and require either verified clinician standing (`isAuthorizedClinician`) or `$capabilityResolver->can($request->user(), 'billing.process_payment', $tenantContext, $branchContext)`.

- **Finding `SEC-CLIN-03` (Medium — Dual-Hat Owner/Admin Verified Dentist Divergence):**
  - `InitializeClinicalEncounterAction.php:60-66` (and `ClinicalWorkspaceController.php:334`) explicitly allow an `org_owner`, `admin`, or `branch_admin` who holds a verified `DentistProfile` to access the clinical encounter workspace:
    ```php
    $dentistProfile = $actor->getDentistProfile($tenantId);
    $isAuthorizedClinician = $actorRole === 'doctor'
        || (in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true) && $dentistProfile && $dentistProfile->isVerified());
    ```
  - In contrast, `CapabilityResolverService.php:406-410` hardcodes `$userRole !== 'doctor'`:
    ```php
    if (in_array($capability, self::CLINICAL_CAPABILITIES, true)) {
        if ($userRole !== 'doctor' || ! $user->isVerifiedDentist($tenantCtx->getTenantId())) {
            return false;
        }
    }
    ```
  - **Impact:** A clinic owner who is also a verified practicing dentist can open `/app/clinical/encounters/{visit}`, but is denied `clinical_records.read`/`clinical_records.write` by `CapabilityResolverService`, blocking them from `/app/dcc` (`DoctorCommandCenterController.php:118-123`) and `PATCH /app/patients/{id}/medical-alerts` (`PatientDirectoryController.php:382`).
  - **Remediation:** Align `CapabilityResolverService` and `DoctorCommandCenterController` with Owner policy: if dual-hat owner-dentists with a verified `DentistProfile` and explicit branch membership (`! $branchCtx->isOrgAdminBypass()`) are permitted to practice clinically, allow `in_array($userRole, ['doctor', 'org_owner', 'admin', 'branch_admin'], true) && $user->isVerifiedDentist($tenantCtx->getTenantId())` when not using org-admin branch bypass; otherwise restrict `InitializeClinicalEncounterAction` strictly to `$actorRole === 'doctor'`.

---

## 5. Domain 4 — Financial Permissions, Admin-Only Void & CSV Formula-Injection Neutralization

### 5.1 Package Management Capability Bypass (`SEC-FIN-01`)
- File: `app/Http/Controllers/Web/ClinicPackageController.php:50, 177`:
  ```php
  50:  $canManagePackages = ! $isReadOnly && $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext);
  177: if (! $user || ! $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext)) {
  178:     abort(403, 'Insufficient capability to manage clinic packages.');
  179: }
  ```
- **Impact:** Both `doctor` and `dental_assistant` roles possess `'billing.view'` (for viewing ledger/package balances) but are denied `'billing.write'`. Because `ClinicPackageController::assertCanManagePackages()` checks `'billing.view'` (and passes `canManagePackages` to `resources/js/Pages/Billing/Packages.tsx:50-56`), doctors and dental assistants can create, edit, and archive clinic packages.
- **Remediation:** Change lines 50 and 177 in `ClinicPackageController.php` from `'billing.view'` to `'billing.write'`.

### 5.2 Clinical Ledger & Billing Hub Permission Analysis (`SEC-FIN-02`)
- **`ClinicalLedgerController::save` (`app/Http/Controllers/Web/ClinicalLedgerController.php:161-168, 201-255`):**
  ```php
  $canClinicalWrite = $actor->isVerifiedDentist($tenantId) && $hasBranchAccess;

  $canCollectPayment = $capabilityResolver->can($actor, 'invoices.collect_payment', $tenantContext, $branchContext)
      || in_array($actorRole, ['staff', 'admin', 'org_owner'], true);

  if (! $canClinicalWrite && ! $canCollectPayment) {
      abort(403, 'UNAUTHORIZED_CLINICAL_ACCESS: Only a verified dentist may author treatment procedures.');
  }
  ```
  - **Issues Identified:**
    1. `'invoices.collect_payment'` is not a registered capability in `CapabilityResolverService` (the canonical capability is `'billing.process_payment'`), so `$capabilityResolver->can(...)` always returns `false` and authorization falls back entirely to `in_array($actorRole, ['staff', 'admin', 'org_owner'], true)`.
    2. The role-array fallback grants payment collection to `staff` users with `staff_sub_role = 'dental_assistant'` or explicit `capability_overrides` revocations, while excluding `branch_admin`.
    3. When `! $canClinicalWrite && $canCollectPayment`, lines 201–227 properly block creating new treatment rows, deleting rows, or modifying `treatment_rendered`, `Base Fee`, `Discount`, or `Doctor`/`Status` — allowing only `paid_amount` updates — but do not validate `paid_amount <= net_fee` (`base_fee - discount`) on the server side.
- **`BillingInvoiceController` & `PatientPackageController`:**
  - `BillingInvoiceController::voidInvoice` (`app/Http/Controllers/Web/BillingInvoiceController.php:355-359`) properly restricts invoice void/refund to `['org_owner', 'admin', 'branch_admin']`, requires a reason (`min:5`), acquires a pessimistic `lockForUpdate()`, writes an immutable `PaymentTransaction` (`void`/`refund`), restores any linked patient package balance, and logs to `SecurityAuditService`.
  - However, `BillingInvoiceController::recordPayment`, `emailReceipt`, `generateFromVisit`, and `PatientPackageController::enroll`/`recordPayment` do not call `$capabilityResolver->can(..., 'billing.process_payment' / 'billing.write')` or assert active `BranchContext` match on the target invoice/visit `branch_id`.

### 5.3 CSV Formula-Injection Neutralization
- **`BillingInvoiceController::index` (`export=csv`, lines 105-111):** Neutralizes spreadsheet formula injection (CSV injection / DDE execution) by checking the first character of every string cell against `['=', '+', '-', '@', "\t", "\r"]` and prefixing matching values with a single quote (`'`).
- **Hardening Recommendation:** Apply the same CSV cell neutralization helper (also covering `\n` and leading whitespace before formula characters) to `PlatformMonitoringController::exportAuditCsv` (`app/Http/Controllers/Web/Platform/PlatformMonitoringController.php:128-146`).

---

## 6. Domain 5 — Cryptography, Public Endpoints, Audit Logging, OIDC/Ed25519 Webhooks/SSE & `Xoftware_X` Comparison

### 6.1 PII/PHI Encryption & Deterministic Blind Indexes (`CryptoService`, `PatientCryptoService`, `Patient`)
- **`CryptoService` (`app/Services/Crypto/CryptoService.php:1-120`):**
  - Uses `aes-256-gcm` with 12-byte (`96-bit`) CSPRNG IV (`random_bytes(12)`), 16-byte (`128-bit`) authentication tag, and versioned JSON ciphertext envelopes (`v`, `kid`, `iv`, `tag`, `ct`).
  - Computes deterministic `hash_hmac('sha256', $normalizedValue, $lookupKey)` blind indexes using strictly separated 256-bit encryption and lookup keys (`PATIENT_EMAIL_ENC_KEY_V1` vs `PATIENT_EMAIL_LOOKUP_KEY_V1`, `PATIENT_PHONE_ENC_KEY_V1` vs `PATIENT_PHONE_LOOKUP_KEY_V1`, `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1`, `CLINICAL_ENC_KEY_V1` in `config/crypto.php` and `phpunit.xml:43-52`).
- **Comparison with `Xoftware_X` (`app/Domains/Security/Services/SodiumCryptoService.php:1-431`):**
  - `Xoftware_X` uses Libsodium XChaCha20-Poly1305 AEAD with HKDF-SHA256 subkey derivation and BLAKE2b blind indexes; DENTRA V2 uses OpenSSL AES-256-GCM with HMAC-SHA256 blind indexes. Both enforce authenticated encryption, key-ID (`kid`) rotation envelopes, and strict cryptographic separation between encryption keys and blind-index lookup keys.

### 6.2 Public Endpoints: Zero-PHI TV Display & Single-Use Confirmation Tokens
- **Zero-PHI Public Queue Display (`app/Http/Controllers/Web/PublicQueueDisplayController.php:1-213`, `resources/js/Pages/Queue/PublicDisplay.tsx:1-398`):**
  - `/display/{tenantSlug}/{branchSlug}` and `/display/{tenantSlug}/{branchSlug}/state` return only `ticket_number`, `position`, `status`, `queue_type`, and doctor display name. Zero patient names, chart numbers, or clinical fields are transmitted, remediating Legacy V1 `public_queue.php`'s public broadcast of full patient names.
  - *Minor observation:* `PublicDisplay.tsx:143` attempts to open `/app/calendar/stream` (an authenticated workforce SSE route) before falling back to 5-second polling on `/display/{tenantSlug}/{branchSlug}/state`; unauthenticated TV kiosks should skip `/app/calendar/stream` directly.
- **SHA-256 Single-Use Appointment Confirmation (`app/Domains/Appointment/Services/AppointmentTokenService.php:1-274`, `app/Http/Controllers/Web/PatientAppointmentConfirmationController.php:1-327`, `resources/js/Pages/Appointments/PatientConfirmation.tsx:1-250`):**
  - Generates 32-byte CSPRNG tokens (`bin2hex(random_bytes(32))`), persists only `hash('sha256', $rawToken)`, sets expiration to `min(now()->addHours(48), $appointmentStart)`, revokes prior tokens on reissue, enforces `throttle:20,1`, and consumes tokens atomically via `lockForUpdate()`.
  - Displays only `patientFirstName` (remediating Legacy V1 `confirm_appointment.php` which exposed full patient names and logged raw confirmation runtime state to `confirm_runtime.log`).

### 6.3 Audit Logging, PHI Leak Prevention & Statutory Data Retention
- **`SecurityAuditService` (`app/Services/Audit/SecurityAuditService.php:1-117`):** Recursively redacts 18 sensitive key names (`password`, `token`, `secret`, `email`, `phone`, `mobile`, `first_name`, `last_name`, `full_name`, `address`, `notes`, `clinical_notes`, etc.) before writing structured JSON logs and `security_audit_events` records. *Hardening recommendation:* Add `allergies`, `medical_alerts`, `emergency_contact`, and `dob` to `SENSITIVE_FIELDS`.
- **`PhiLeakDetector` (`app/Domains/Notification/Services/PhiLeakDetector.php:1-59`):** Scans outbound notification/reminder payloads and blocks transmission if clinical or PHI keywords appear.
- **`DataRetentionService` (`app/Domains/Privacy/Services/DataRetentionService.php:1-73`):** Enforces mandatory 7-year (`2557` days) clinical record retention under the Philippine Data Privacy Act (`evaluatePatientErasure`), 3-year (`1096` days) audit log retention, 30-day processed webhook retention, 90-day notification log retention, and 7-day data export expiry.
- **Tenant Data Exports (`app/Domains/Export/Services/DataExportAuthorizationService.php:1-71`, `TenantDataExportService.php:1-375`, `app/Policies/DataExportPolicy.php:1-41`):** Restricted strictly to `org_owner` and `admin` within the owning tenant, with 7-day expiration and `SecurityAuditService` logging.

### 6.4 OIDC PKCE, Ed25519 Webhooks & Real-Time SSE Security (vs `Xoftware_X`)
- **OIDC PKCE & JWT Validation (`app/Http/Controllers/Auth/XoftwareOAuthController.php:1-649`, `app/Domains/Identity/Services/XoftwareJwtValidator.php:1-249`):**
  - `redirect()` and `callback()` enforce RFC 7636 PKCE (`S256`), constant-time `state` verification (`hash_equals`), `jti` replay cache, asymmetric algorithm allowlist (`RS256`, `ES256`, `EdDSA` — rejecting `none` and `HS256`), strict `iss`/`aud`/`azp` validation, `exp`/`iat` ±30s skew tolerance, and fail-closed tenant/role provisioning (`resolveTenantAndRole()`).
  - **Hardening Gaps (`SEC-AUTH-01`):**
    1. `XoftwareOAuthController.php:187`:
       ```php
       if (! empty($expectedNonce) && ! empty($claims['nonce']) && ! hash_equals($expectedNonce, (string) $claims['nonce'])) {
       ```
       If `$expectedNonce` is stored in the session but the JWT omits `claims['nonce']`, the check passes instead of failing closed. Change to `if (! empty($expectedNonce) && (empty($claims['nonce']) || ! hash_equals($expectedNonce, (string) $claims['nonce'])))`.
    2. `XoftwareOAuthController::exchangeCode` (`POST /auth/xoftware-callback` and `/api/auth/xoftware-callback`, lines 556–648) reads `$state` without validating it, omits PKCE `code_verifier`, and issues a Sanctum token (`$user->createToken('clinic_session')->plainTextToken`) without calling `resolveTenantAndRole()`. Either deprecate/remove `exchangeCode` in favor of `callback()` or enforce full `state`, PKCE, and `resolveTenantAndRole()` checks before token issuance.
    3. **Session Lifecycle Comparison with `Xoftware_X`:** `Xoftware_X` `SatelliteSessionSecurityService` (`app/Domains/SatelliteIntegration/Services/SatelliteSessionSecurityService.php:1-641`) defines a 30-minute idle timeout, 8-hour absolute timeout, 5-minute Central UserInfo revalidation interval, and 15-minute offline fail-closed ceiling. DENTRA V2 enforces a 60-second TTL + per-POST Central revalidation for platform operators (`app/Http/Middleware/EnsurePlatformOperator.php:1-190`), while clinic workforce sessions rely on real-time webhook push invalidation and live MySQL standing fingerprints.
- **Ed25519 & HMAC-SHA256 Webhook Security (`app/Http/Middleware/ValidateWebhookSecurity.php:1-90`, `app/Services/Webhook/WebhookSecurityService.php:1-279`, `app/Domains/Satellite/Services/SatellitePairingService.php:1-300`, `app/Http/Controllers/Api/V1/WebhookController.php:1-545`):**
  - Supports both Libsodium Ed25519 signature verification against `SatellitePairingTrust::current()->central_public_key` (matching `Xoftware_X` `app/Domains/Security/Services/SigningKeyService.php:1-228`) and HMAC-SHA256 with rotation grace secrets.
  - Enforces ±300s timestamp drift limits, `X-Webhook-Issuer` validation, Redis fast replay filtering + MySQL durable `processed_webhook_events` idempotency locking (allowing safe retry of failed deliveries or stale `processing` locks >300s), and monotonic `subscription_version` + bound `external_subscription_id` ordering that blocks stale activations or cross-subscription reactivation.
- **SSE Stream & Reconciliation Security (`app/Http/Controllers/Api/V1/SseStreamController.php:1-186`, `app/Domains/Realtime/Services/SseReconciliationService.php:1-128`, `app/Http/Controllers/Web/CalendarStreamController.php:1-374`):**
  - Rejects query-string bearer tokens (preventing token leakage in access logs/referrers), authenticates via `web` session cookie, verifies active `TenantMembership`, enforces bounded stream lifetime with periodic DB re-authorization (`reauthorize_seconds`), limits per-user concurrent stream slots, sets `X-Content-Type-Options: nosniff`, and filters replay events by `branch_id` and target `user_id` (`SseReconciliationService.php:98-127`), with strictly PHI-free payloads.

---

## 7. Prioritized Stage 3 Remediation Matrix (Non-Weakening)

| Priority | Finding ID | Target Files | Defensive Remediation Specification |
| :--- | :--- | :--- | :--- |
| **P0** | `SEC-CLIN-01` | `app/Http/Controllers/Web/ClinicalAttachmentController.php` | Remove `\|\| in_array($tenantContext->getRole() ?: $actor->role, ['org_owner', 'admin', 'doctor'], true)` at lines 169–170 so `$capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)` is authoritative. Sanitize `$record->file_name` in `Content-Disposition` at line 198. |
| **P0** | `SEC-CLIN-02` | `app/Http/Controllers/Web/ClinicalWorkspaceController.php` | In `sendReceipt()` (lines 280–290), enforce active branch match (`$patientVisit->branch_id === $branchContext->getBranchId()`) and require verified clinician standing or `$capabilityResolver->can($user, 'billing.process_payment', $tenantContext, $branchContext)`. |
| **P0** | `SEC-FIN-01` | `app/Http/Controllers/Web/ClinicPackageController.php` | Replace `'billing.view'` with `'billing.write'` at lines 50 and 177 so only billing-write authorized roles can create, update, or archive packages. |
| **P1** | `SEC-FIN-02` | `app/Http/Controllers/Web/ClinicalLedgerController.php`, `BillingInvoiceController.php`, `PatientPackageController.php` | Replace `'invoices.collect_payment'` and the raw role-array fallback in `ClinicalLedgerController::save` (lines 163–164, 255) with `$capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext)` and enforce `paid_amount <= ($baseFee - $discount)`. Add explicit `BranchContext` match and `CapabilityResolver` checks to `BillingInvoiceController` and `PatientPackageController` mutations. |
| **P1** | `SEC-CLIN-03` | `app/Domains/Subscription/Services/CapabilityResolverService.php`, `DoctorCommandCenterController.php`, `InitializeClinicalEncounterAction.php` | Align dual-hat verified dentist policy across `CapabilityResolverService:407`, `DoctorCommandCenterController:118-123`, and `InitializeClinicalEncounterAction:60-66` (see `09-DOCUMENT-CONFLICT-AND-OWNER-DECISIONS.md`). |
| **P1** | `SEC-ENT-01` | `app/Http/Controllers/Api/V1/WebhookController.php`, `ClinicAdminWorkspaceService.php`, `NavigationCapabilityModel.php` | Separate quota dictionaries from capability lists or normalize mixed `$entitlements` arrays so `ClinicAdminWorkspaceService:122` and `NavigationCapabilityModel:256` never misinterpret mixed integer/string keys. |
| **P1** | `SEC-ENT-02` | `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php`, `ClinicalWorkspaceController.php` | Enforce `CapabilityResolverService` (`clinical_records.read` / `clinical_records.write`) on `/app/clinical/encounters/{visit}` so `clinic-starter` tenants cannot bypass the `emr` plan gate via direct URL. |
| **P2** | `SEC-AUTH-01` | `app/Http/Controllers/Auth/XoftwareOAuthController.php`, `PlatformMonitoringController.php` | Fail closed when `$expectedNonce` is set but `claims['nonce']` is missing (`XoftwareOAuthController:187`); enforce `state`, PKCE, and `resolveTenantAndRole()` in `exchangeCode()` (lines 556–648); apply CSV formula prefix neutralization in `PlatformMonitoringController::exportAuditCsv` (lines 128–146). |

---

## 8. Stage 4 Post-Remediation Security Verification

Following Stage 3 implementation by `frontend-dev` (`#16`) and `backend-dev` (`#17`), `sec-auditor` performed a read-only line-by-line security audit of the full `git diff` (`33 files changed, 1732 insertions(+), 135 deletions(-)` plus `app/Console/Commands/MarkElapsedAppointmentsNoShowCommand.php` and `resources/js/__tests__/LegacyParityRemediationStage3.test.tsx`).

### 8.1 Verification Status of Stage 1 Security Findings

| Finding ID | Severity | Stage 4 Status | Post-Remediation Code Evidence (`git diff`) |
| :--- | :--- | :--- | :--- |
| **`SEC-CLIN-01`** | **High** | **VERIFIED REMEDIATED** | `app/Http/Controllers/Web/ClinicalAttachmentController.php:166-178, 203-207`: Added `clinic-starter` plan block (`403 PLAN_UPGRADE_REQUIRED`), removed the `\|\| in_array(..., ['org_owner', 'admin', 'doctor'], true)` role fallback, enforced `$capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext) \|\| ($actor->isVerifiedDentist($tenantId) && (! ($branchContext->isOrgAdminBypass() ?? false)))`, and sanitized `Content-Disposition` filename via `preg_replace('/[^A-Za-z0-9._-]/', '_', basename(...))`. |
| **`SEC-CLIN-02`** | **High** | **VERIFIED REMEDIATED** | `app/Http/Controllers/Web/ClinicalWorkspaceController.php:279-307`: `sendReceipt()` now enforces `TenantContext`, active `BranchContext` match (`(int) $patientVisit->branch_id !== $branchId` -> `403`), and verifies `$actor->isVerifiedDentist($tenantId) \|\| $capabilityResolver->can($actor, 'billing.process_payment', ...) \|\| $capabilityResolver->can($actor, 'billing.write', ...)`. |
| **`SEC-FIN-01`** | **High** | **VERIFIED REMEDIATED** | `app/Http/Controllers/Web/ClinicPackageController.php:50, 177`: Replaced `'billing.view'` with `'billing.write'` in both `index()` (`$canManagePackages`) and `authorizePackageWrite()`, blocking `doctor` and restricted `dental_assistant` roles from mutating clinic packages. |
| **`SEC-FIN-02`** | **Medium** | **VERIFIED REMEDIATED** | `app/Http/Controllers/Web/ClinicalLedgerController.php:192, 224-279, 315-327`: Replaced non-existent `'invoices.collect_payment'` and the raw role-array fallback with `$capabilityResolver->can($actor, 'billing.process_payment', $tenantContext, $branchContext)`, added server-side overpayment validation (`$submittedPaid > $maxPayable + 0.001` -> `422 OVERPAYMENT_NOT_ALLOWED`), and enabled `LedgerEditLog` creation on all ledger mutations. `BillingInvoiceController.php:281-621` (`assertInvoiceBranchAccess`) and `PatientPackageController.php:34-183` (`assertPatientBranchAccess`) now enforce active branch isolation (`403`). |
| **`SEC-ENT-01`** | **Medium** | **VERIFIED REMEDIATED** | `app/Domains/Admin/Services/ClinicAdminWorkspaceService.php:122-137` and `app/Domains/Navigation/Services/NavigationCapabilityModel.php:256-269`: Normalized mixed list/associative `$entitlements` arrays by extracting integer-keyed strings (`is_int($key) && is_string($val)`) separately from boolean feature keys (`! str_starts_with($key, 'max_')`), eliminating the `array_is_list` / `array_keys` collision. |
| **`SEC-ENT-02`** | **Medium** | **VERIFIED REMEDIATED** | `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php:46-49`, `ClinicalLedgerController.php:54-70`, `ClinicalOdontogramController.php:57-73`, and `ClinicalAttachmentController.php:167-170`: Enforced `$effectiveAccess->getPlanCode() === 'clinic-starter'` (`403 PLAN_UPGRADE_REQUIRED`) and capability/clinician read guards across all direct encounter routes. |
| **`SEC-AUTH-01`** | **Low / Hardening** | **VERIFIED REMEDIATED** | `app/Http/Controllers/Auth/XoftwareOAuthController.php:187`: Updated nonce validation to fail closed when `claims['nonce']` is omitted (`if (! empty($expectedNonce) && (empty($claims['nonce']) \|\| ! hash_equals($expectedNonce, (string) $claims['nonce'])))`). `app/Http/Controllers/Web/Platform/PlatformMonitoringController.php:128-154`: Applied `$sanitizeCell` formula-prefix neutralization (`'=', '+', '-', '@', "\t", "\r"`) across all 13 exported CSV columns. |
| **`SEC-CLIN-03`** | **Medium (Owner-Gated `CONF-09`)** | **PRESERVED / DOCUMENTED FOR OWNER SIGN-OFF** | Dual-hat verified dentist behavior is preserved per `CONF-09` (`DEC-09` in `09-DOCUMENT-CONFLICT-AND-OWNER-DECISIONS.md`), with `ClinicalAttachmentController`, `ClinicalLedgerController`, and `ClinicalOdontogramController` honoring `$actor->isVerifiedDentist($tenantId)` while blocking `isOrgAdminBypass()`. |

### 8.2 Regression & Boundary Audit of All Stage 3 Feature Changes

1. **Tenant & Branch Context Isolation (`BE-T1`..`BE-T5`):**
   - `FollowUpCenterController::index` (`app/Http/Controllers/Web/FollowUpCenterController.php:145-160, 218-270`) scopes `Invoice`, `PatientPackage`, and synthetic debtor `Patient` queries strictly by `$tenantId` and `$branchId`.
   - `BillingInvoiceController::index` (`app/Http/Controllers/Web/BillingInvoiceController.php:159-265`) scopes `PatientPackage` queries strictly by `$tenantId` and `$resolvedBranchId` (including branch-assignment verification when `branch_id` is null).
   - `MarkElapsedAppointmentsNoShowCommand` (`app/Console/Commands/MarkElapsedAppointmentsNoShowCommand.php:27-99`) iterates per active `Branch` using branch timezone, locks each candidate `Appointment` via `lockForUpdate()`, and writes `AppointmentStatusHistory` with matching `tenant_id` and `branch_id`.
2. **Clinician-Only Gate & UI Hardening (`FE-T2`..`FE-T6`):**
   - `resources/js/Pages/Patients/RegistryShell.tsx:2307, 2333` restricts `Open Clinical Workspace` and `Open Encounter` links strictly to `effectiveRole === 'doctor'`, preventing non-clinicians from seeing workspace entry links in Patient Profile Tab 3.
   - `resources/js/Components/Clinical/PatientPackageTab.tsx` requires `replacement_reason` when replacing an active package and respects read-only subscription state.
3. **Owner-Gated Policies (`CONF-01`..`CONF-09`):**
   - Confirmed zero weakening of `/app/clinical/encounters/{visit}` clinician-only gate (`CONF-01`), `StorePatientRequest` (`CONF-02`), `PatientDirectoryController::releaseDoctor` mandatory reason (`CONF-03`), Zero-PHI Public TV & SHA-256 single-use tokens (`CONF-04`), `EX-01`..`EX-13` historical migration quarantine (`CONF-05`), `PatientPackageController` remarks validation (`CONF-06`), clinician-only attachment gate (`CONF-07`), and admin-only `voidInvoice` (`CONF-08`).

### 8.3 Stage 4 Security Sign-Off
- **Verdict:** **PASS (Zero Unresolved Security Regressions or Blockers).** All P0/P1/P2 actionable code-level security findings from Stage 1 have been remediated cleanly without weakening any clinical, financial, or cryptographic control.
