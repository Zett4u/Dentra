# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Defects and Remediation

**Phase Document ID:** `PHASE-S1-03.1-DEFECTS`  
**Date:** 2026-10-28  
**Author:** Application Security Lead, QA Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Summary of Identified Defects & Root Causes

During the S1-03.1 security audit, six defects and security risks were identified, diagnosed, and remediated:

| Defect ID | Severity | Category | Description | Remediation Applied |
|---|---|---|---|---|
| **SEC-01** | **High** | Privilege Escalation | Dentist self-verification: dentists could verify their own credentials by calling `$profile->verify($dentist)`. | Enforced `DENTIST_CANNOT_SELF_VERIFY` check throwing `DomainException`. |
| **SEC-02** | **High** | Privilege Escalation | Platform operator bypass: platform admins (`role = 'system'`) could directly credential dentists. | Enforced `PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST` throwing `DomainException`. |
| **SEC-03** | **Medium** | Authorization Bypass | Cross-tenant credentialing: clinic admins from Tenant B could credential dentists in Tenant A. | Enforced `UNAUTHORIZED_CREDENTIALER` verifying verifier holds active admin standing in the target tenant. |
| **SEC-04** | **High** | Mass-Assignment | `DentistProfile::$fillable` contained `verification_status` and audit fields, enabling parameter tampering via HTTP requests. | Removed sensitive attributes from `$fillable`; enforced `forceFill()` inside domain methods only. |
| **SEC-05** | **Medium** | Audit Deficit | Dentist credential revocation did not record audit timestamps or revoker foreign keys. | Added `revoked_at` and `revoked_by_user_id` to schema and model; updated `revoke()` method. |
| **SEC-06** | **High** | Authorization Flaw | Branch membership bypass: when a staff member's only branch membership was deleted, `$user->branchMemberships()->exists()` evaluated to `false`, causing branch scoping checks to be skipped and incorrectly granting access. | Updated check to evaluate whether the tenant tracks branch memberships (`BranchMembership::where('tenant_id', ...)->exists()`), failing closed if the user has no active branch membership. |

---

## 2. Invalidation & Cache Synchronization Defect Analysis

### Root Cause of SEC-06 (Branch Membership Bypass)
In initial S1-03 implementation:
```php
if ($user->branchMemberships()->exists()) {
    $branchMembership = $user->getActiveBranchMembership($tenantCtx->getTenantId(), $branchCtx->getBranchId());
    if ($branchMembership === null) {
        return false;
    }
}
```
If a user was assigned to Branch 1 and subsequently had that membership revoked/deleted:
1. The user now had 0 branch memberships in the database.
2. `$user->branchMemberships()->exists()` evaluated to `false`.
3. The branch scoping block was completely bypassed.
4. The resolver evaluated the general role permission (`queue.manage`), granting full access to Branch 1.

### Corrective Resolution
```php
if (BranchMembership::withoutGlobalScopes()->where('tenant_id', $tenantCtx->getTenantId())->exists()) {
    $branchMembership = $user->getActiveBranchMembership($tenantCtx->getTenantId(), $branchCtx->getBranchId());
    if ($branchMembership === null) {
        return false;
    }
}
```
If the clinic configures branch memberships, any user lacking an active membership in the target branch is immediately rejected (`fail-closed`).
