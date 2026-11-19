# 06 — Role, Capability & Subscription Permission Audit (Stage 1 Swarm Deliverable)

- **Audit Agent:** `sec-auditor` (Agent 08 — Security & Permission Auditor)
- **Workstream:** WS1 — DENTRA V2 Legacy Feature Parity & Engineering Audit
- **Primary Sources Inspected:**
  - `app/Domains/Subscription/Services/CapabilityResolverService.php`
  - `app/Domains/Navigation/Services/NavigationCapabilityModel.php`
  - `app/Domains/Admin/Services/ClinicAdminWorkspaceService.php`
  - `app/Policies/BasePolicy.php`, `PatientPolicy.php`, `BranchPolicy.php`, `TenantPolicy.php`, `DataExportPolicy.php`
  - `app/Http/Middleware/ResolveTenantContext.php`, `ResolveBranchContext.php`, `EnforceOperationalAccess.php`, `EnsurePlatformOperator.php`
  - All Web & API Controllers under `app/Http/Controllers/` and Domain Actions under `app/Domains/`

---

## 1. Canonical Role & Actor Taxonomy

DENTRA V2 expands Legacy V1's 3-role model (`admin`, `doctor`, `staff`) into an 8-actor zero-trust taxonomy governed by `TenantMembership`, `BranchMembership`, `DentistProfile`, and `CapabilityResolverService`:

| Actor / Role | Identity & Standing Source | Branch Scope Model | Clinical Access Standing |
| :--- | :--- | :--- | :--- |
| **`org_owner`** | `TenantMembership.role = 'org_owner'` (`status = 'active'`) | Tenant-wide (`ResolveBranchContext` sets `isOrgAdminBypass = true` when no explicit `BranchMembership` row exists; `BranchPolicy::manage` restricted to `org_owner` only) | **Denied (`403`)** unless dual-hat verified `DentistProfile` (see `SEC-CLIN-03` divergence; `isOrgAdminBypass` strictly blocked from `CLINICAL_CAPABILITIES` at `CapabilityResolverService.php:283-285`) |
| **`admin`** | `TenantMembership.role = 'admin'` (`status = 'active'`) | Tenant-wide (`isOrgAdminBypass = true` when no explicit `BranchMembership` row exists; `BranchPolicy::view` allowed, `BranchPolicy::manage` denied) | **Denied (`403`)** unless dual-hat verified `DentistProfile` (never via `isOrgAdminBypass`) |
| **`branch_admin`** | `TenantMembership.role = 'branch_admin'` + active `BranchMembership` | Strictly scoped to assigned `BranchMembership` branches (`isOrgAdminBypass = false`) | **Denied (`403`)** unless dual-hat verified `DentistProfile` |
| **`doctor` (Verified)** | `TenantMembership.role = 'doctor'` + active `BranchMembership` + `DentistProfile::isVerified() === true` (non-expired) | Strictly scoped to active `BranchMembership` (`work_mode`: standard or `all_in_one`) | **Authorized** for all `CLINICAL_CAPABILITIES` (`clinical_records.read`, `clinical_records.write`, SOAP sign/lock, amendments, odontogram, ledger authoring, attachments) |
| **`doctor` (Unverified / Expired / Suspended)** | `TenantMembership.role = 'doctor'` with missing, `pending`, `suspended`, `revoked`, or expired `DentistProfile` | Scoped to active `BranchMembership` | **Strictly Denied (`403`)** across `CapabilityResolverService`, `DoctorCommandCenterController`, and `InitializeClinicalEncounterAction` (*exception gap:* `ClinicalAttachmentController::show` — see `SEC-CLIN-01`) |
| **`staff` (`receptionist` / default)** | `TenantMembership.role = 'staff'`, `staff_sub_role = 'receptionist'` (or `null`) + active `BranchMembership` | Strictly scoped to active `BranchMembership` | **Strictly Denied (`403`)** from `/app/dcc`, `/app/clinical/encounters/{visit}`, SOAP notes, odontogram, and clinical attachments |
| **`staff` (`dental_assistant`)** | `TenantMembership.role = 'staff'`, `staff_sub_role = 'dental_assistant'` + active `BranchMembership` | Strictly scoped to active `BranchMembership` | **Strictly Denied (`403`)** from clinical authoring; operational capabilities restricted (`patients.create`, `patients.edit`, `patients.archive`, `billing.write`, `billing.process_payment` stripped by `CapabilityResolverService`) |
| **`patient` / Guardian** | `TenantMembership.role = 'patient'` or active `PatientPortalDelegation` | Patient Portal self/delegated record scope (`PatientPolicy.php:38-57`) | Self-view (`patients.view`) or active non-expired guardian delegation (`patient_portal.delegated_view`); zero workforce `/app` access |
| **`platform_operator`** | `users.is_platform_operator = true` verified via `EnsurePlatformOperator` (60s TTL + per-POST Central revalidation) | `/platform/*` Control Plane only | **Strictly Denied (`403`)** from all patient PII/PHI, clinical records, and dentist credential verification (`PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST`) |
| **`public` (Unauthenticated)** | Synthetic guest `TenantContext` / `BranchContext` on `/display/{tenant}/{branch}` and `/confirm-appointment` | Single branch display or single SHA-256 token | Zero-PHI TV queue state (`PublicQueueDisplayController`) or single-use appointment confirmation (`PatientAppointmentConfirmationController`) |

---

## 2. Master Role × Capability Matrix (Pro / Active Subscription)

The matrix below documents the verified behavior of `CapabilityResolverService`, Eloquent Policies, and Web/API Controllers under an **Active (`Pro` / `clinic-pro`)** subscription:

| Capability / Action Surface | `org_owner` | `admin` | `branch_admin` | `doctor` (Verified) | `doctor` (`all_in_one` Verified) | `doctor` (Unverified) | `staff` (`receptionist`) | `staff` (`dental_assistant`) | `platform_operator` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Tenant Settings (`TenantPolicy::update`)** | Allowed | Allowed | `403` | `403` | `403` | `403` | `403` | `403` | `403` |
| **Branch Create / Manage (`BranchPolicy::manage`)** | Allowed | `403` | `403` | `403` | `403` | `403` | `403` | `403` | `403` |
| **Verify `DentistProfile` Credentials** | Allowed | Allowed | `403` | `403` (Self-Verify Blocked) | `403` (Self-Verify Blocked) | `403` | `403` | `403` | `403` (Blocked) |
| **Team / Staff Invitations & Role Matrix (`team.manage`)** | Allowed | Allowed | Allowed (Branch) | `403` | `403` | `403` | `403` | `403` | `403` |
| **Tenant Data Export (`DataExportPolicy`, `data.export`)** | Allowed | Allowed | `403` | `403` | `403` | `403` | `403` | `403` | `403` |
| **Audit Trail Viewer (`/app/audit-trail`)** | Allowed | Allowed | Allowed (Branch) | `403` | `403` | `403` | `403` | `403` | Platform Audit Only |
| **Patient List & View (`patients.list`, `patients.view`)** | Allowed | Allowed | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | `403` |
| **Patient Create & Edit (`patients.create`, `patients.edit`)** | Allowed | Allowed | Allowed (Branch) | `403` | Allowed (`all_in_one`) | `403` | Allowed (Branch) | `403` | `403` |
| **Patient Archive (`patients.archive`)** | Allowed | Allowed | Allowed (Branch) | `403` | `403` | `403` | `403` (Unless Override) | `403` | `403` |
| **Assign / Release Primary Doctor (`PatientDirectoryController`)** | Allowed | Allowed | Allowed (Branch) | Release Own Assigned Only | Release Own Assigned Only | `403` | Allowed (Branch) | `403` | `403` |
| **Update Medical Alerts (`PATCH /app/patients/{id}/medical-alerts`)** | `403`* | `403`* | `403`* | Allowed (`clinical_records.write`) | Allowed (`clinical_records.write`) | `403` | `403` | `403` | `403` |
| **Appointments View (`appointments.view`)** | Allowed | Allowed | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | `403` |
| **Appointments Create / Reschedule / Cancel (`appointments.write`)** | Allowed | Allowed | Allowed (Branch) | Allowed (Own / Branch) | Allowed (Branch) | `403` | Allowed (Branch) | `403` | `403` |
| **Queue View & Manage (`queue.view`, `queue.manage`)** | Allowed | Allowed | Allowed (Branch) | Allowed (Branch) | Allowed (Branch) | `queue.view` Only | Allowed (Branch) | `queue.view` Only | `403` |
| **Doctor Command Center (`/app/dcc`)** | `403`* | `403`* | `403`* | Allowed | Allowed | `403` | `403` | `403` | `403` |
| **Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`)** | `403` (Allowed if Verified Dentist*) | `403` (Allowed if Verified Dentist*) | `403` (Allowed if Verified Dentist*) | Allowed | Allowed | `403` | `403` | `403` | `403` |
| **SOAP Sign & Lock / Append-Only Amendment / Odontogram** | `403` (Allowed if Verified Dentist*) | `403` (Allowed if Verified Dentist*) | `403` (Allowed if Verified Dentist*) | Allowed | Allowed | `403` | `403` | `403` | `403` |
| **Clinical Attachments Upload / Delete (`ClinicalAttachmentController`)** | `403` (Allowed if Verified Dentist*) | `403` (Allowed if Verified Dentist*) | `403` | Allowed (`clinical_records.write`) | Allowed (`clinical_records.write`) | `403` | `403` | `403` | `403` |
| **Clinical Attachments Stream (`GET /app/clinical/encounters/{visit}/attachments/{id}`)** | `403` Policy (**Bypassed in Code: `SEC-CLIN-01`**) | `403` Policy (**Bypassed in Code: `SEC-CLIN-01`**) | `403` | Allowed | Allowed | `403` Policy (**Bypassed: `SEC-CLIN-01`**) | `403` | `403` | `403` |
| **Clinical Ledger Treatment Authoring (`Base Fee`, `Discount`, Procedure)** | `403` (Allowed if Verified Dentist) | `403` (Allowed if Verified Dentist) | `403` | Allowed | Allowed | `403` | `403` | `403` | `403` |
| **Clinical Ledger `Paid` Collection (`ClinicalLedgerController::save`)** | Allowed | Allowed | Omitted in Fallback (`SEC-FIN-02`) | Allowed | Allowed | `403` | Allowed (Backend Only; Blocked from Workspace UI: `CONF-01`) | Allowed by Fallback Bug (`SEC-FIN-02`) | `403` |
| **Clinic Packages View (`billing.view`)** | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | `403` |
| **Clinic Packages Create / Edit / Archive (`ClinicPackageController`)** | Allowed | Allowed | Allowed | `403` Policy (**Bypassed in Code: `SEC-FIN-01`**) | Allowed (`all_in_one`) | `403` Policy (**Bypassed: `SEC-FIN-01`**) | Allowed | `403` Policy (**Bypassed: `SEC-FIN-01`**) | `403` |
| **Billing Hub POS Invoice Create & Record Payment (`billing.write`, `billing.process_payment`)** | Allowed | Allowed | Allowed | `403` (View Only) | Allowed (`all_in_one`) | `403` | Allowed | `403` Policy (**Controller Gap: `SEC-FIN-02`**) | `403` |
| **Billing Hub Invoice Void / Refund (`BillingInvoiceController::voidInvoice`)** | Allowed | Allowed | Allowed | `403` | `403` | `403` | `403` | `403` | `403` |

*\*Note on Dual-Hat Owner/Admin Verified Dentists (`SEC-CLIN-03`): `InitializeClinicalEncounterAction.php:60-66` and `ClinicalWorkspaceController.php:334` allow `org_owner`, `admin`, and `branch_admin` with a verified `DentistProfile` to open/save encounters, whereas `CapabilityResolverService.php:406-410` restricts `CLINICAL_CAPABILITIES` strictly to `$userRole === 'doctor'`, blocking them from `/app/dcc` and `updateMedicalAlerts`.*

---

## 3. Subscription Plan & Lifecycle State Matrix (`Starter`, `Pro`/Active, `Expired`, `Suspended`)

| Feature / Module / Capability | `clinic-starter` (`Starter` Active) | `clinic-pro` / Enterprise (`Active` / `Grace` / `PastDue`) | `Expired` (`is_read_only = true`) | `Suspended` (`is_operational = false`) |
| :--- | :--- | :--- | :--- | :--- |
| **Global Write Middleware (`EnforceOperationalAccess`)** | Operational (Writes Allowed for Starter Modules) | Operational (All Authorized Writes Allowed) | **Read-Only (`403 SUBSCRIPTION_EXPIRED_READ_ONLY` on all `POST`/`PUT`/`PATCH`/`DELETE` except export/switch/renew/logout)** | **Blocked (`403` on mutations; read-only/restricted shell)** |
| **Patient Registry & Demographics (`patients.*`)** | Enabled (View, Create, Edit, Archive) | Enabled | View Only (Create/Edit/Archive disabled in UI & `403` on Backend) | Blocked / Read-Only |
| **Appointment Calendar & Follow-Up (`appointments.*`)** | Enabled (View, Create, Reschedule, Cancel) | Enabled | View Only (Create/Reschedule/Cancel disabled in UI & `403` on Backend) | Blocked / Read-Only |
| **Reception Queue & Walk-In Intake (`queue.*`, `/app/staff/dashboard`)** | **Disabled (`403` via `CapabilityResolverService:444-476` & hidden in nav)** | Enabled | View Only (`allowQueueWrites = false` in `Staff/Dashboard.tsx:127` & `403` on Backend) | Disabled (`403`) |
| **Doctor Command Center (`/app/dcc`)** | **Disabled (`403` in `DoctorCommandCenterController` & `CapabilityResolverService`)** | Enabled (Verified Dentists) | View Only (Start/Complete disabled) | Disabled (`403`) |
| **Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`)** | **Policy: Disabled** (**Code Gap `SEC-ENT-02`: Direct URL bypasses `CapabilityResolverService`**) | Enabled (Verified Dentists) | Read-Only (`isEncounterLocked = true` in `Clinical/Workspace.tsx:178` & `403` on Backend) | Disabled (`403`) |
| **Billing Hub & Packages (`/app/billing`, `/app/billing/packages`)** | **Disabled (`403` in `BillingInvoiceController`, `ClinicPackageController`, `PatientPackageController`)** | Enabled | Read-Only + CSV Export Allowed (`allowRecordPayment = false`, `allowVoidInvoice = false`, `canMutate = false`) | Disabled (`403`) |
| **Tenant Data Export (`/app/admin/exports`)** | Enabled (`org_owner` / `admin`) | Enabled (`org_owner` / `admin`) | **Enabled** (Whitelisted in `EnforceOperationalAccess` for DPA data portability) | Whitelisted for `org_owner` / `admin` |
| **UI Banner (`AppShellLayout.tsx:908-937`, `useClinicRealtime.ts`)** | None (Active) | None (`Active`) / Warning (`Grace`, `PastDue`) | Danger/Warning Read-Only Banner + Real-Time SSE Alert | Danger Suspension Banner + Real-Time SSE Alert |

---

## 4. Detailed Audit of Permission Discrepancies & Enforcement Gaps

### 4.1 `SEC-CLIN-01` — `ClinicalAttachmentController::show` Role Fallback Bypasses `CapabilityResolverService`
- **Location:** `app/Http/Controllers/Web/ClinicalAttachmentController.php:167-174`
- **Code Inspected:**
  ```php
  $actor = $request->user();
  $capabilityResolver = app(CapabilityResolver::class);
  $canRead = $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)
      || in_array($tenantContext->getRole() ?: $actor->role, ['org_owner', 'admin', 'doctor'], true);
  ```
- **Discrepancy vs Matrix:**
  - In `CapabilityResolverService.php:283-285, 406-410` and `routes/api.php:104-123` (`/api/documents/download`), non-practitioner `org_owner` and `admin` roles, unverified `doctor` roles, and `clinic-starter` tenants are strictly denied `clinical_records.read` (`403`).
  - The `|| in_array(...)` clause in `ClinicalAttachmentController::show` overrides `CapabilityResolverService` and grants read access to all `org_owner`, `admin`, and `doctor` users regardless of `DentistProfile` verification, `isOrgAdminBypass`, or `clinic-starter` plan restrictions.

### 4.2 `SEC-CLIN-02` — `ClinicalWorkspaceController::sendReceipt` Lacks Role, Capability & Branch Verification
- **Location:** `app/Http/Controllers/Web/ClinicalWorkspaceController.php:280-290`
- **Discrepancy vs Matrix:**
  - Does not verify that the caller is an authorized clinician or holds `billing.process_payment`, nor does it check that `$patientVisit->branch_id === BranchContext::current()->getBranchId()`.

### 4.3 `SEC-CLIN-03` — Dual-Hat Owner/Admin Verified Dentist Policy Divergence
- **Locations:**
  - `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php:60-66`
  - `app/Http/Controllers/Web/ClinicalWorkspaceController.php:334`
  - `app/Domains/Subscription/Services/CapabilityResolverService.php:406-410`
  - `app/Http/Controllers/Web/DoctorCommandCenterController.php:118-123`
- **Discrepancy vs Matrix:**
  - `InitializeClinicalEncounterAction` and `ClinicalWorkspaceController` permit `org_owner`, `admin`, and `branch_admin` users who hold a verified `DentistProfile` to open and author clinical encounters.
  - `CapabilityResolverService` (`$userRole !== 'doctor'`) and `DoctorCommandCenterController` deny clinical capabilities to `org_owner`/`admin`/`branch_admin` even when they hold a verified `DentistProfile` and an explicit `BranchMembership`.

### 4.4 `SEC-FIN-01` — `ClinicPackageController` Checks `'billing.view'` Instead of `'billing.write'`
- **Location:** `app/Http/Controllers/Web/ClinicPackageController.php:50, 177`
- **Discrepancy vs Matrix:**
  - `assertCanManagePackages()` checks `$this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext)`.
  - Because `doctor` and `staff` (`dental_assistant`) hold `'billing.view'` for read-only visibility, they pass both the UI prop gate (`canManagePackages` at line 50) and the backend mutation gate (`store`, `update`, `archive` via `assertCanManagePackages()` at line 177).

### 4.5 `SEC-FIN-02` — `ClinicalLedgerController::save` & `BillingInvoiceController` Capability/Branch Gaps
- **Locations:**
  - `app/Http/Controllers/Web/ClinicalLedgerController.php:161-168, 255`
  - `app/Http/Controllers/Web/BillingInvoiceController.php` (`show`, `recordPayment`, `voidInvoice`, `emailReceipt`, `generateFromVisit`)
  - `app/Http/Controllers/Web/PatientPackageController.php` (`index`, `enroll`, `recordPayment`)
- **Discrepancy vs Matrix:**
  - `ClinicalLedgerController::save` checks `'invoices.collect_payment'` (unregistered capability; canonical name is `'billing.process_payment'`) with `|| in_array($actorRole, ['staff', 'admin', 'org_owner'], true)`, bypassing `dental_assistant` restrictions and per-user capability revocations while omitting `branch_admin`.
  - `BillingInvoiceController` and `PatientPackageController` mutations rely on `BelongsToTenant` without verifying `$invoice->branch_id === BranchContext::current()->getBranchId()` for non-admin branch-scoped users or invoking `CapabilityResolverService` (`billing.process_payment` / `billing.write`).

### 4.6 `SEC-ENT-01` & `SEC-ENT-02` — Subscription Entitlement Array Normalization & Starter Clinical Route Gate
- **Locations:**
  - `app/Http/Controllers/Api/V1/WebhookController.php:415-430`
  - `app/Domains/Admin/Services/ClinicAdminWorkspaceService.php:122`
  - `app/Domains/Navigation/Services/NavigationCapabilityModel.php:256`
  - `app/Http/Controllers/Web/ClinicalWorkspaceController.php` & `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php`
- **Discrepancy vs Matrix:**
  - Merging associative quota keys into a list-based `$entitlements` array in `WebhookController` causes `array_is_list($entitlements)` in `ClinicAdminWorkspaceService:122` to return `false` and `array_keys(array_filter($entitlements))` in `NavigationCapabilityModel:256` to return numeric indices.
  - Direct requests to `/app/clinical/encounters/{visit}` do not invoke `CapabilityResolverService` to enforce the `clinic-starter` (`emr`) restriction.
