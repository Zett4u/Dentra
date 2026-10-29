# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Plan

**Phase Document ID:** `PHASE-S1-03.1-PLAN`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Application Security Engineer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Execution Plan Overview

```
┌────────────────────────────────────────────────────────────────────────┐
│                        S1-03.1 EXECUTION PLAN                          │
├────────────────────────────────────────────────────────────────────────┤
│  Step 1: Source Preservation & Backup Archive Manifest Audit           │
│  Step 2: Dentist Credentialing Audit & Model Mutation Hardening        │
│  Step 3: Versioned Cache Invalidation & Fail-Closed Outage Engineering │
│  Step 4: Six-Layer Authorization & Live HTTP Endpoint Hardening        │
│  Step 5: Role/Capability Matrix & Governance Status Corrections        │
│  Step 6: Privacy, RA 10173 SPI, & 7-Year Retention Qualification       │
│  Step 7: Disposable MySQL 8.4 Regression & Multi-Driver Verification   │
│  Step 8: 10-File Documentation Package, Gate Report, & S1-06 Spec      │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Step-by-Step Audit & Remediation Plan

### Step 1 — Source Preservation & Backup Manifest Audit
- Verify branch (`feature/s1-03-clinic-capabilities`), base commit (`4e2770f`), S1-03 commit (`76b3b79`), and working tree integrity without resetting or discarding existing work.
- Inspect archive manifests (`tar -ztvf`) across all `.tgz` backups in `.gemini` scratch directories and `/home/zendrick/backups` without reading or extracting file contents.
- Classify risk of prior archives containing `.env`, `database/local.sql`, `database/database.sqlite`, and `storage/logs/laravel.log`.
- Create a fully sanitized `0600` checkpoint (`pre-s1-03.1-audit-worktree-sanitized-20261029.tgz` and `pre-s1-03.1-audit-20261029.bundle`) excluding all `.env*`, `*.sql`, `*.sqlite`, and `*.log` files.

### Step 2 — Dentist Credentialing Security Audit & Hardening
- Audit `DentistProfile`, `User::isVerifiedDentist()`, migration `2026_01_01_000034_create_dentist_profiles_table.php`, `CapabilityResolverService`, and `PatientPolicy`.
- Add `expires_at` timestamp and `'expired'` enum state to `dentist_profiles`.
- Enforce in `DentistProfile::booted()` (`static::saving`) that `verification_status`, `verified_at`, `verified_by_user_id`, `revoked_at`, `revoked_by_user_id`, and `status` cannot be altered through mass assignment, direct property assignment, or `forceFill()` outside the authorized domain methods (`verify()`, `revoke()`, `suspend()`).
- Require in `verify()` that the verifier is an active `org_owner` or `admin` in the target tenant, is not the dentist themselves, is not a `system` operator, that the dentist holds an active `doctor` membership in the tenant, that `license_number` is non-empty, and that `expires_at` is not in the past.

### Step 3 — Capability Cache & Revocation Audit
- Fix the `tv1_uv1` first-increment version collision and `DatabaseStore` missing-key increment failure by implementing atomic `incrementVersionKey()` (`Cache::add($key, 2, ...)` followed by `Cache::increment($key)` with `Cache::put` fallback).
- Wire Eloquent `saved` and `deleted` cache invalidation hooks across `User`, `Tenant`, `Branch`, `TenantMembership`, `BranchMembership`, `DentistProfile`, `PatientBranchAssignment`, `Patient`, `PatientPortalDelegation`, `TenantSubscription`, and `PatientPortalService::unlinkUser()`.
- Enforce fail-closed behavior in `resolveCapabilities()` during cache outages (denying all `CLINICAL_CAPABILITIES` and `WRITE_CAPABILITIES` when the cache store throws an exception) and verify live dentist standing on `CLINICAL_CAPABILITIES`.

### Step 4 — Six-Layer Authorization Review & Endpoint Hardening
- Block unassigned staff and null `BranchContext` calls from accessing branch-assigned patients in `CapabilityResolverService`.
- Enforce explicit `->where('tenant_id', $tenantId)` on all `withoutGlobalScopes()` queries.
- Enforce `hasScope('read_profile') || hasScope('full_portal')` and dependent patient tenant ownership in `resolveDelegatedView()`.
- Segregate `patient` portal accounts from `xoftware_x` staff SSO (`PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO`) and non-patient roles.
- Add `'branch.context'` middleware to the authenticated API route group in `routes/api.php` and enforce `CapabilityResolver` + organization-admin branch-bypass rejection on `GET /api/documents/download`.

### Step 5 — Matrix, Privacy, Regression, and Gate Hand-off
- Update `docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md` with all six required statuses and explicit workflow status separation.
- Run targeted and full PHPUnit suites on disposable MySQL 8.4 (`dentra-s0-mysql`, non-root user `dentra_tester`), Pint check on modified files, `composer audit`, and `php artisan route:list`.
- Complete the 10-file `docs/phases/S1-03-1-SECURITY-AND-MERGE-READINESS/` package and prepare the S1-06 specification.
