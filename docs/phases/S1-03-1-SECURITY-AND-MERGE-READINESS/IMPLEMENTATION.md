# DENTRA V2 — S1-03.1 / S1-03.2 Security Review, Corrections and Merge Readiness: Implementation

**Phase Document ID:** `PHASE-S1-03.1-IMPLEMENTATION`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Application Security Engineer, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Dentist Credentialing & Schema Hardening (S1-03.1)

### 1.1 Migration 34 ([`2026_01_01_000034_create_dentist_profiles_table.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_01_01_000034_create_dentist_profiles_table.php))
- Added `expires_at` (`timestamp`, nullable) and `'expired'` enum value on `verification_status`.
- Added `revoked_at` (`timestamp`, nullable) and `revoked_by_user_id` (`foreignId` referencing `users.id`, `nullOnDelete`).
- Enforced unique index `uq_tenant_dentist_user` (`tenant_id`, `user_id`) and composite lookup index `idx_dentist_profile_lookup` (`tenant_id`, `verification_status`, `status`).

### 1.2 [`app/Models/DentistProfile.php`](file:///home/zendrick/projects/Clinic/app/Models/DentistProfile.php)
- **Mass-Assignment Guard:** Restricted `$fillable` to `['tenant_id', 'user_id', 'license_number', 'specialization', 'can_prescribe', 'can_supervise', 'expires_at']`.
- **Unauthorized Model Update Guard (`static::saving`):** Tracked authorized transitions via `private bool $isAuthorizedDomainMutation = false`. Any attempt to create a pre-verified profile or mutate `verification_status`, `verified_at`, `verified_by_user_id`, `revoked_at`, `revoked_by_user_id`, or `status` via direct attribute assignment or external `forceFill()` throws `DomainException('UNAUTHORIZED_CREDENTIAL_MUTATION')`.
- **Strict Verification & Expiration Check (`isVerified()`):**
  - Fails closed (`false`) if `expires_at !== null && $this->expires_at->isPast()`.
  - Requires `verification_status === 'verified'`, `status === 'active'`, `verified_at !== null`, `verified_by_user_id !== null`, `(int) $verified_by_user_id !== (int) $user_id`, `revoked_at === null`, and non-empty `license_number`.
- **Credentialing Invariants in `verify(User $verifier, ?\DateTimeInterface $expiresAt = null)`:**
  1. Self-verification throws `DomainException('DENTIST_CANNOT_SELF_VERIFY')`.
  2. Platform admin (`role === 'system'`) throws `DomainException('PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST')`.
  3. Verifier lacking active `org_owner` or `admin` membership in `$this->tenant_id` throws `DomainException('UNAUTHORIZED_CREDENTIALER')`.
  4. Target dentist user lacking active `doctor` membership in `$this->tenant_id` (or holding `patient` role) throws `DomainException('DENTIST_TENANT_MEMBERSHIP_REQUIRED')` / `DomainException('INVALID_DENTIST_USER')`.
  5. Empty `license_number` throws `DomainException('DENTIST_LICENSE_NUMBER_REQUIRED')`.
  6. Past `expires_at` throws `DomainException('DENTIST_CREDENTIAL_EXPIRED')`.

---

## 2. Versioned Capability Cache, Bulk-Update, & Transaction Rollback Engineering (S1-03.1 & S1-03.2)

### 2.1 [`app/Domains/Subscription/Services/CapabilityResolverService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php)
- **Fixed `tv1_uv1` First-Increment Collision & `DatabaseStore` Missing-Key Defect:**
  - Implemented `incrementVersionKeyNow(string $key)`: uses `Cache::add($key, 2, 86400 * 30)` when the version key is absent (immediately advancing the effective version from default `1` to `2` and creating the row in `DatabaseStore`/`RedisStore`/`ArrayStore`), and `Cache::increment($key)` (with `Cache::put` fallback) on subsequent invalidations.
- **Transaction-Aware Invalidation & Authoritative Standing Fingerprint (`S1-03.2`):**
  - `incrementVersionKey(string $key)` increments immediately AND registers a `DB::afterCommit()` callback when `DB::transactionLevel() > 0` so post-commit readers always advance past any in-transaction version.
  - Implemented `computeStandingFingerprint(User $user, TenantContext $tenantCtx, ?BranchContext $branchCtx)` and embedded `_sf{$standingHash}` into the cache key (`user_caps:t{tenantId}_u{userId}_b{branchId}:tv{tVer}_uv{uVer}_sf{standingHash}`).
  - `computeStandingFingerprint()` evaluates a lightweight SHA-256 prefix over the live database state of `users` (`status`, `role`, `deleted_at`), `tenants` (`status`), `tenant_memberships` (`role`, `status`), `branches` (`status`), `branch_memberships` (`role`, `status`, tenant branch-tracking state), `user->isVerifiedDentist($tenantId)`, `entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()`, and `DB::transactionLevel()`.
  - Consequently:
    1. **Query-builder bulk updates** (`BranchMembership::where(...)->update(...)`, `TenantMembership::where(...)->update(...)`, `DentistProfile::where(...)->update(...)`, `TenantSubscription::where(...)->update(...)`, `User::where(...)->update(...)`) that bypass Eloquent model events immediately alter the standing fingerprint and invalidate cached capability maps.
    2. **Uncommitted / rolled-back transactions** that temporarily verify a profile or elevate membership inside `DB::transaction(...)` cannot poison the post-rollback capability cache.
- **Fail-Closed Cache Outage Handling & Live Clinical Standing Verification:**
  - In `resolveCapabilities()`, wrapped cache reads/writes in `try / catch (\Throwable)`. If the cache backend experiences an outage, all `CLINICAL_CAPABILITIES` and `WRITE_CAPABILITIES` immediately fail closed (`false`).
  - Even on a cache hit, `resolveCapabilities()` re-verifies live `$user->isVerifiedDentist($tenantId)` for all `CLINICAL_CAPABILITIES`.

### 2.2 Write-Path Cache Invalidation Hooks
Automatic `saved` and `deleted` invalidation hooks are wired across all 10 authorization models plus `PatientPortalService::unlinkUser()`:
1. [`DentistProfile`](file:///home/zendrick/projects/Clinic/app/Models/DentistProfile.php) (`invalidateUser` + `invalidateTenant`)
2. [`TenantMembership`](file:///home/zendrick/projects/Clinic/app/Models/TenantMembership.php) (`invalidateUser` + `invalidateTenant`)
3. [`BranchMembership`](file:///home/zendrick/projects/Clinic/app/Models/BranchMembership.php) (`invalidateUser` + `invalidateTenant`)
4. [`PatientBranchAssignment`](file:///home/zendrick/projects/Clinic/app/Models/PatientBranchAssignment.php) (`invalidateTenant`)
5. [`Patient`](file:///home/zendrick/projects/Clinic/app/Models/Patient.php) (`invalidateTenant` + `invalidateUser` for current and previous `user_id`)
6. [`PatientPortalDelegation`](file:///home/zendrick/projects/Clinic/app/Models/PatientPortalDelegation.php) (`invalidateUser` + `invalidateTenant`)
7. [`TenantSubscription`](file:///home/zendrick/projects/Clinic/app/Models/TenantSubscription.php) (`invalidateTenant`)
8. [`User`](file:///home/zendrick/projects/Clinic/app/Models/User.php) (`invalidateUser`)
9. [`Tenant`](file:///home/zendrick/projects/Clinic/app/Models/Tenant.php) (`invalidateTenant`)
10. [`Branch`](file:///home/zendrick/projects/Clinic/app/Models/Branch.php) (`invalidateTenant`)
11. [`PatientPortalService::unlinkUser()`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/PatientPortalService.php) (explicitly invalidates tenant, unlinked patient user, and all revoked guardian users after mass query update).

---

## 3. Six-Layer Authorization & Endpoint Hardening (S1-03.1)

- **Unassigned Staff & Null `BranchContext` Protection ([`CapabilityResolverService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php)):**
  - When a tenant tracks branch memberships, `doctor` and `staff` callers with zero active branch memberships fail closed even when `BranchContext` is `null`.
  - When authorizing a `Patient` resource with branch assignments, `doctor` and `staff` callers must hold an active `BranchMembership` matching the patient's assigned branch(es), even when `BranchContext` is `null`.
  - All `withoutGlobalScopes()` queries explicitly include `->where('tenant_id', $tenantId)`.
- **Guardian Delegation Scope & Tenant Ownership:** `resolveDelegatedView()` verifies dependent patient existence in `$tenantId` and requires `$delegation->hasScope('read_profile') || $delegation->hasScope('full_portal')`.
- **Patient Portal & Staff SSO Segregation ([`ExternalIdentityService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Identity/Services/ExternalIdentityService.php)):** `handleXoftwareLogin()` rejects `users.role === 'patient'` with `DomainException('PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO')`, and `CapabilityResolverService` blocks `patient` users from assuming non-patient tenant roles.
- **Confidential Clinical Media Endpoint ([`routes/api.php`](file:///home/zendrick/projects/Clinic/routes/api.php)):** Added `'branch.context'` to the authenticated API middleware group and updated `GET /api/documents/download` to reject `$branchCtx->isOrgAdminBypass()` and require `CapabilityResolver` authorization (`clinical_records.read`, `xrays.view`, or `clinical_records.read_own`).

---

## 4. Targeted Dependency Remediation (`CVE-2026-45070` in S1-03.2)

- Executed `composer update symfony/mime --with-all-dependencies` on Laravel `12.70.2`.
- Complete [`composer.lock`](file:///home/zendrick/projects/Clinic/composer.lock) diff is bounded to two packages:
  - `symfony/mime`: `v7.4.19` (`deebefdc7b2da2fd4499b5ef1bb633be0a9bf798`) → `v7.4.22` (`002cefc4e577cdff85ab92fb862998de2538748c`)
  - `symfony/polyfill-mbstring`: `v1.43.0` (`a6d7b9b2325f5829090b9b49297e91c52d27591d`) → `v1.43.3` (`122889ed24dc000165bcbfd77ec412f15cbdfc6a`)
- `composer audit` returns **0 security vulnerability advisories** (Exit Code `0`).
