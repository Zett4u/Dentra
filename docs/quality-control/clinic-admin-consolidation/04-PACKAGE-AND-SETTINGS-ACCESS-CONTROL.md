# 04 — Package and Settings Access Control

## Summary of Changes

### 1. Navigation & Capability Projection (`app/Domains/Navigation/Services/NavigationCapabilityModel.php`)
- Added `$isTenantWideAdminRole = in_array($effectiveRole, ['org_owner', 'admin'], true)`.
- Added `'package_management' => $isTenantWideAdminRole` to `effectiveAccess.modules` and `'package_catalog_manage' => $isOperational && $isTenantWideAdminRole` to `effectiveAccess.actions`.
- Gated `canCreatePackage`, `canEditPackage`, `canArchivePackage`, and `packages_manage` on `$isTenantWideAdminRole && $can('billing.write')`.
- Kept `modules.packages => $canReadBilling` intact so patient-level package tabs, enrollment, and installment payment collection continue to work in Reception and clinical workflows.

### 2. Backend Authorization Enforcement
- `ClinicAdminWorkspaceService::assertTenantWideAdmin(?User $actor, int $tenantId)`: Verifies active server-side `TenantMembership` in `['org_owner', 'admin']` (and rejects platform operators and non-admin workforce roles with HTTP 403).
- `ClinicPackageController`:
  - `index()`, `store()`, `update()`, and `archive()` now call `$this->adminWorkspace->assertTenantWideAdmin($user, $tenantId)`.
  - Browser GET requests to the legacy `/app/billing/packages` URL by authorized Clinic Administrators redirect to `/app/admin/packages-services?tab=packages` (preserving query parameters).
  - Direct requests to `/app/billing/packages` or `/app/admin/packages-services` by Reception (`staff`) or Doctor (`doctor`) return **HTTP 403 Forbidden**.
- `ClinicPackagesServicesController`:
  - Enforces `assertTenantWideAdmin` on `index()`, `storeService()`, `updateService()`, and `setServiceActive()`.
- `FrontendFoundationController::storeProcedureTemplate`:
  - Restricted to `['org_owner', 'admin']` (removed `doctor` and `branch_admin` from catalog mutation roles).
- `ClinicAdminController::settings` / `preferences` and `FrontendFoundationController::updateClinicalPreferences`:
  - Enforce tenant-wide Clinic Administrator standing (`org_owner` / `admin`), returning HTTP 403 to Reception and Doctor accounts.
