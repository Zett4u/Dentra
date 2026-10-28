# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Implementation

**Phase Document ID:** `PHASE-S1-03.1-IMPLEMENTATION`  
**Date:** 2026-10-28  
**Author:** Principal Software Architect, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Schema & Migration Changes

### Migration 34 (`database/migrations/2026_01_01_000034_create_dentist_profiles_table.php`)
Enhanced `dentist_profiles` table definition to include non-repudiable credential revocation audit metadata:
```php
$table->timestamp('revoked_at')->nullable()->after('verified_by_user_id');
$table->foreignId('revoked_by_user_id')->nullable()->after('revoked_at')->constrained('users')->nullOnDelete();
```

---

## 2. Model Security Hardening

### 2.1 `app/Models/DentistProfile.php`
- **Mass-Assignment Guard:** Removed `verification_status`, `verified_at`, `verified_by_user_id`, `revoked_at`, `revoked_by_user_id`, and `status` from `$fillable`.
- **Domain Invariants on `verify(User $verifier)`:**
  ```php
  public function verify(User $verifier): void
  {
      if ((int) $verifier->id === (int) $this->user_id) {
          throw new DomainException('DENTIST_CANNOT_SELF_VERIFY');
      }

      if ($verifier->role === 'system') {
          throw new DomainException('PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST');
      }

      $membership = $verifier->getActiveTenantMembership((int) $this->tenant_id);
      if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
          throw new DomainException('UNAUTHORIZED_CREDENTIALER');
      }

      $this->forceFill([
          'verification_status' => 'verified',
          'verified_at' => now(),
          'verified_by_user_id' => $verifier->id,
          'revoked_at' => null,
          'revoked_by_user_id' => null,
          'status' => 'active',
      ])->save();
  }
  ```
- **Domain Invariants on `revoke(User $revoker)`:**
  ```php
  public function revoke(User $revoker): void
  {
      $this->forceFill([
          'verification_status' => 'revoked',
          'revoked_at' => now(),
          'revoked_by_user_id' => $revoker->id,
          'status' => 'inactive',
      ])->save();
  }
  ```
- **Strict Clinical Standing Evaluation:**
  ```php
  public function isVerified(): bool
  {
      return $this->verification_status === 'verified'
          && $this->status === 'active'
          && $this->verified_at !== null
          && $this->revoked_at === null;
  }
  ```

---

## 3. Automatic Capability Cache Invalidation Hooks

Automatic cache eviction was wired into model lifecycle events (`saved` and `deleted`), invoking `invalidateUser` and `invalidateTenant` on `CapabilityResolver`:

1. **`DentistProfile`:**
   ```php
   protected static function booted(): void
   {
       static::saved(function (DentistProfile $profile) {
           $resolver = app(CapabilityResolver::class);
           $resolver->invalidateUser((int) $profile->user_id);
           $resolver->invalidateTenant((int) $profile->tenant_id);
       });
       static::deleted(function (DentistProfile $profile) {
           $resolver = app(CapabilityResolver::class);
           $resolver->invalidateUser((int) $profile->user_id);
           $resolver->invalidateTenant((int) $profile->tenant_id);
       });
   }
   ```
2. **`TenantMembership`:** Evicts user and tenant versions on membership changes or role reassignment.
3. **`BranchMembership`:** Evicts user and tenant versions on branch assignment revocation or transfer.
4. **`PatientPortalDelegation`:** Evicts guardian user capability cache on delegation grant, revocation, or expiry.
5. **`TenantSubscription`:** Evicts tenant-wide capability cache on plan upgrade, cancellation, or expiration.

---

## 4. Capability Resolver Service Hardening

### `app/Domains/Subscription/Services/CapabilityResolverService.php`
- **Branch Membership Verification:** Updated Factor 3 logic to evaluate `BranchMembership::withoutGlobalScopes()->where('tenant_id', $tenantCtx->getTenantId())->exists()`. If a tenant configures branch memberships, removing a doctor or staff member's branch membership fails closed immediately rather than bypassing checks.
- **Tenant Membership Verification:** Checks persisted user memberships against `$user->tenantMemberships()->exists()` and fails closed if the user attempts cross-tenant access.
- **Global Scope Isolation:** Wrapped internal queries on `Branch`, `PatientBranchAssignment`, and `PatientPortalDelegation` with `withoutGlobalScopes()` to operate deterministically regardless of whether global `TenantContext` is statically bound.
