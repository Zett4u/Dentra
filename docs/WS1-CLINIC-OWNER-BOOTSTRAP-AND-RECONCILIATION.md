# WS1 Clinic Owner Bootstrap & Central Reconciliation Report

**Workstream:** WS1 — DENTRA V2
**Date:** 2026-11-14
**Target Organization:** `Zen` (`99f1e287-7898-4941-9782-d9e66ca1a245`)

---

## 1. Phase 0 Root-Cause Trace (Before State)

### 1.1 Central Authority (`staging.xoftwarex.com`)
- **Organization:** ID `15`, UUID `99f1e287-7898-4941-9782-d9e66ca1a245`, Name `Zen`, Slug `zen`, Status `active`.
- **Owner Identity:** Central User ID `6`, OIDC Subject `usr_e9ac26be-9e7a-498c-b2df-945cfd1c3b0d`, Role `owner` in `organization_users` (`status = active`).
- **Commercial Subscription:** Subscription ID `14`, UUID `2757dcb9-c30e-4849-8316-9b6211e9a13b`, System `1` (Clinic X), Plan `2` (`clinic-pro`), Classification `Legacy Grandfathered Contract`, Status `active`, Valid until `2026-12-29`.
- **Central Gaps Identified & Reconciled:**
  1. `entitlements` table had `0` rows for Org `15` because `EntitlementService::syncForSubscription()` had not been run when the legacy contract subscription was created. Executed `syncForSubscription()` to materialize the 4 `clinic-pro` entitlements (`patients`, `appointments`, `emr`, `clinic_billing`).
  2. `satellite_deployment_tenants` lacked the binding row between Deployment `1` (`ee4327ce-154a-41c9-a852-8b26356a782e`) and Org `15`. Created `SatelliteDeploymentTenant` ID `11` (`provisioning_status = 'provisioned'`) and linked Subscription `14`.

### 1.2 DENTRA Satellite (`clinicstaging.xoftwarex.com`)
- **Local Identity:** DENTRA User ID `28` existed (`external_id = usr_e9ac26be-9e7a-498c-b2df-945cfd1c3b0d`), but held `0` rows in `tenant_memberships`.
- **Local Tenant:** `tenants` had `0` rows where `xoftware_org_id = '99f1e287-7898-4941-9782-d9e66ca1a245'`.
- **First Broken Transition:**
  - `WebhookController` previously ignored `subscription.created` when no local `Tenant` existed yet and declined to auto-create tenants on `tenant.provisioned`.
  - `XoftwareOAuthController::resolveTenantAndRole()` checked `Tenant::where('xoftware_org_id', $orgUuid)->first()` and immediately failed closed with `NO_AUTHORIZED_TENANT` when `$tenant` was `null`, even when the OIDC token proved the user was the organization `owner` of an entitled organization.

---

## 2. Implemented Remediation in WS1 (DENTRA)

1. **`App\Domains\Subscription\Services\CentralEntitlementClient`:**
   - Queries Central's `GET /api/v1/satellite/entitlements/assert?organization_uuid={uuid}` signed with the satellite's active Ed25519 keypair.
   - Verifies the returned EdDSA JWS against `satellite:{deploymentUuid}` using `XoftwareJwtValidator`.
2. **`App\Domains\Tenant\Services\TenantProvisioningService`:**
   - `provisionFromCentralAssertion()`: Idempotently creates or updates the `Tenant` (`xoftware_org_id`), synchronizes `TenantSubscription` (`plan_code`, `status`, `expires_at`, `entitlements`), and provisions the owner's `TenantMembership` (`role = 'org_owner'`, `staff_category = 'clinic_owner'`, `status = 'active'`) while keeping `is_platform_operator = false`.
   - `reconcileOrganization()`: Reconciles any organization UUID by verifying Central's signed entitlement assertion and binding the owner user.
3. **`App\Http\Controllers\Auth\XoftwareOAuthController`:**
   - Performs JIT owner clinic bootstrap during `/auth/xoftware-callback` when `$tenant` is missing locally and `$orgRole` is `owner` or `org_owner`.
   - Emits specific denial reason codes (`ERR_NO_CLINIC_ENTITLEMENT`) when an organization genuinely lacks a Central subscription.
4. **`App\Console\Commands\ReconcileCentralTenantsCommand` (`tenants:reconcile-central`):**
   - CLI reconciliation command supporting `--org-uuid=`, `--owner-email=`, `--owner-sub=`, and `--dry-run`.

---

## 3. Operational Usage

```bash
# Reconcile a specific Central organization on DENTRA
php artisan tenants:reconcile-central --org-uuid=99f1e287-7898-4941-9782-d9e66ca1a245

# Dry-run verification without database mutations
php artisan tenants:reconcile-central --org-uuid=99f1e287-7898-4941-9782-d9e66ca1a245 --dry-run
```

