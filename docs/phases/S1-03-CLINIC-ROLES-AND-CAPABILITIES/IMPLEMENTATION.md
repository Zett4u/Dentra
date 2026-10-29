# S1-03 IMPLEMENTATION: Clinic Role and Capability Foundation

**Document ID:** PHASE-S1-03-IMPLEMENTATION  
**Date:** 2026-10-28  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Working Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f`  

---

## 1. Summary of Code & Schema Changes

| File | Change Type | Purpose |
|---|---|---|
| `database/migrations/2026_01_01_000034_create_dentist_profiles_table.php` | **Created** | Establishes `dentist_profiles` schema for local clinic licensure, prescribing/supervisory flags, and verification lifecycle. |
| `app/Models/DentistProfile.php` | **Created** | Eloquent model for dentist practice profiles with verification methods (`isVerified`, `verify`, `revoke`, `suspend`). |
| `app/Models/User.php` | **Modified** | Added `dentistProfiles()` relationship and `getDentistProfile(int $tenantId)`, `isVerifiedDentist(int $tenantId)` helper methods. |
| `app/Domains/Subscription/Contracts/CapabilityResolver.php` | **Modified** | Added cache invalidation contract methods (`invalidateUser`, `invalidateTenant`, `clearCache`). |
| `app/Domains/Subscription/Services/CapabilityResolverService.php` | **Modified** | Hardened 7-factor engine: platform admin segregation, dentist profile requirement, branch context isolation, cache versioning, and clinic approval safeguards. |
| `app/Policies/PatientPolicy.php` | **Modified** | Added policy methods: `viewClinicalRecords`, `writeClinicalRecords`, `viewOdontogram`, `writeOdontogram`, `viewXrays`, `uploadXrays`. |
| `tests/Feature/CapabilityResolverTest.php` | **Modified** | Updated existing doctor test fixture to instantiate verified `DentistProfile`. |
| `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` | **Created** | Comprehensive 14-test security suite verifying all positive and negative permission permutations. |
| `docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md` | **Updated** | Formally documented implemented, tested, proposed, pending, and blocked capabilities. |

---

## 2. Key Architectural Decisions & Invariants

### 1. Dedicated Practice Profile Layer (L4)
Clinical authorization cannot be derived from a simple role string `'doctor'`. A user holding a tenant membership with role `'doctor'` must possess an active, verified `DentistProfile` within that specific clinic tenant:
```php
if (in_array($capability, self::CLINICAL_CAPABILITIES, true)) {
    if (! $user->isVerifiedDentist($tenantCtx->getTenantId())) {
        return false;
    }
}
```
If the profile is missing, unverified, suspended, or revoked, all clinical capabilities immediately fail closed.

### 2. Platform Administrator Segregation
Platform system administrators (`users.role === 'system'`) operate purely on infrastructure and have zero default access to clinical or patient data:
```php
if ($user->role === 'system') {
    if (
        str_starts_with($capability, 'clinical_') ||
        str_starts_with($capability, 'clinical_notes.') ||
        str_starts_with($capability, 'odontogram.') ||
        str_starts_with($capability, 'xrays.') ||
        str_starts_with($capability, 'treatment_plans.') ||
        str_starts_with($capability, 'visits.') ||
        str_starts_with($capability, 'patients.') ||
        str_starts_with($capability, 'patient_portal.') ||
        str_starts_with($capability, 'appointments.') ||
        str_starts_with($capability, 'households.')
    ) {
        return false;
    }
}
```

### 3. Clinic Administrator Confidentiality Safeguard
Clinic administrators (`admin`, `org_owner`) possess organizational authority over staff, branches, catalog, settings, and billing adjustments, but are strictly excluded from:
- `clinical_records.read` & `clinical_records.write`
- `clinical_notes.read` & `clinical_notes.write`
- `odontogram.read` & `odontogram.write`
- `xrays.view` & `xrays.upload`
- `treatment_plans.create` & `treatment_plans.approve`
- `visits.open` & `visits.complete`

### 4. Reception Least-Privilege Safeguards
Front-desk staff have operational permissions for appointments, check-in, queue, cashiering, and limited non-confidential medical alerts (`clinical_records.read_limited`). Unresolved capabilities are safely bounded:
- `billing.void_invoice` is denied to staff (reserved for clinic administrators).
- `xrays.view` and `xrays.upload` are denied to staff pending explicit clinic governance approval (D-05).

### 5. Multi-Tenant Branch Isolation
Doctors and receptionists assigned to Branch A cannot operate on patients assigned exclusively to Branch B. Cross-branch operations return `false` unless the caller has an active branch membership in the target branch or an authorized organization administrator bypass (`isOrgAdminBypass`).

### 6. Central Claim Isolation (OIDC Elevation Immunity)
External tokens and central claims (such as simulated `role: admin` or `is_dentist: true` claims in `external_identities`) are completely ignored by the authorization engine. Standing is resolved exclusively against DENTRA local tables (`tenant_memberships`, `branch_memberships`, and `dentist_profiles`).

### 7. Deterministic Capability Cache Invalidation
Capability evaluations are cached for request efficiency using versioned keys:
`user_caps:t{tenantId}_u{userId}_b{branchId}:tv{tVer}_uv{uVer}`.
Calling `invalidateUser($userId)` increments `cap_u_ver:{$userId}`, and `invalidateTenant($tenantId)` increments `cap_t_ver:{$tenantId}`. This guarantees instant cache invalidation without requiring Redis cache tags, ensuring full compatibility across all cache drivers (array, database, redis, memcached).

---

## 3. Database Migration Execution Log

Disposable MySQL 8.4 instance: `dentra-s0-mysql`, user: `dentra_tester`, database: `clinic_v2_testing`.
```
   INFO  Preparing database.  
  Creating migration table ...................................... 29.46ms DONE

   INFO  Running migrations.  
  2026_01_01_000001_create_tenants_table ........................ 95.04ms DONE
  ...
  2026_01_01_000033_create_personal_access_tokens_table ......... 64.03ms DONE
  2026_01_01_000034_create_dentist_profiles_table .............. 309.81ms DONE
```
Total: 34 migrations executed with exit code `0`.
