# DENTRA V2 — S1-03.1 / S1-03.2 Security Review, Corrections and Merge Readiness: Plan

**Phase Document ID:** `PHASE-S1-03.1-PLAN`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Application Security Engineer, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f` (`sprint0/audit-and-foundation`)  

---

## 1. Execution Plan Overview

```
┌────────────────────────────────────────────────────────────────────────┐
│                  S1-03.1 & S1-03.2 EXECUTION PLAN                      │
├────────────────────────────────────────────────────────────────────────┤
│  Step 1: Source Preservation & Backup Archive Containment (0600/0700)  │
│  Step 2: Symfony MIME Advisory (CVE-2026-45070) Targeted Remediation   │
│  Step 3: Dentist Credentialing Audit & Model Mutation Hardening        │
│  Step 4: Cache Invalidation, Bulk-Update, & Rollback Safety Engineering│
│  Step 5: Six-Layer Authorization & Live HTTP Endpoint Hardening        │
│  Step 6: Role/Capability Matrix & Governance Status Corrections        │
│  Step 7: Privacy, RA 10173 SPI, & 7-Year Retention Qualification       │
│  Step 8: Disposable MySQL 8.4 & Redis 7 Regression Verification        │
│  Step 9: 10-File Documentation Package, Merge Proposal, & Gate Report  │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Step-by-Step Audit & Closure Plan

### Step 1 — Source Preservation & Backup Archive Containment
- Verify branch (`feature/s1-03-clinic-capabilities`), base commit (`4e2770f`), S1-03 commit (`76b3b79`), and S1-03.1 commit (`9b5dce1`) without resetting or discarding existing work.
- Inspect archive manifests (`tar -ztvf`) across all `.tgz` backups in `.gemini` scratch directories and `/home/zendrick/backups` without reading or extracting file contents.
- Immediately contain historical scratch archives by setting `chmod 700` on parent brain/scratch directories and `chmod 600` on `worktree-backup-pre-sprint0.tgz` and all `.tgz`/`.bundle` files.
- Verify via `git log --all --full-history` that no `.tgz`, `.bundle`, `.env`, or `.sql` files were ever committed to Git.
- Create sanitized `0600` checkpoints (`pre-s1-03.2-20261029.bundle` and `pre-s1-03.2-worktree-sanitized-20261029.tgz`) verified to contain zero `.env*`, `*.sql`, `*.sqlite`, or `*.log` files.

### Step 2 — Targeted Symfony MIME Advisory (`CVE-2026-45070`) Remediation
- Inspect `composer.json` constraints and run a targeted `composer update symfony/mime --with-all-dependencies` on the Symfony 7.4 branch (`v7.4.19 -> v7.4.22`, with `symfony/polyfill-mbstring v1.43.0 -> v1.43.3`).
- Inspect the complete `composer.lock` diff to verify zero unrelated upgrades and confirm Laravel remains at `v12.70.2`.
- Verify `composer validate --no-check-all --strict` and `composer audit` exit `0` with `0` security advisories.

### Step 3 — Dentist Credentialing Security Audit & Hardening
- Enforce in `DentistProfile` and migration `2026_01_01_000034_create_dentist_profiles_table.php` (`expires_at`, `'expired'`, `revoked_at`, `revoked_by_user_id`) that `verification_status`, `verified_at`, `verified_by_user_id`, `revoked_at`, `revoked_by_user_id`, and `status` cannot be altered through mass assignment, direct property assignment, or external `forceFill()` (`UNAUTHORIZED_CREDENTIAL_MUTATION`).
- Enforce in `verify()` that the verifier is an active `org_owner` or `admin` in the target tenant, is not the dentist themselves, is not a `system` operator, that the dentist holds an active `doctor` membership in the tenant, that `license_number` is non-empty, and that `expires_at` is not in the past.

### Step 4 — Capability Cache, Bulk-Update, & Transaction Rollback Integrity
- Fix the `tv1_uv1` first-increment version collision and `DatabaseStore` missing-key increment failure via `incrementVersionKeyNow()`.
- Register `DB::afterCommit()` version increments in `incrementVersionKey()` when `DB::transactionLevel() > 0`.
- Compute a lightweight authoritative database standing fingerprint (`computeStandingFingerprint()`) in `resolveCapabilities()` covering live `users`, `tenants`, `branches`, `tenant_memberships`, `branch_memberships`, `dentist_profiles`, `tenant_subscriptions`, and `DB::transactionLevel()`, ensuring both **query-builder bulk updates** (which bypass Eloquent events) and **rolled-back transactions** never serve stale or uncommitted privileges.
- Enforce fail-closed behavior in `resolveCapabilities()` during cache outages (denying all `CLINICAL_CAPABILITIES` and `WRITE_CAPABILITIES` when the cache store throws an exception).

### Step 5 — Six-Layer Authorization Review, Matrix, Regression, & Gate Hand-off
- Block unassigned staff and null `BranchContext` calls from accessing branch-assigned patients; enforce explicit `->where('tenant_id', $tenantId)` on all `withoutGlobalScopes()` queries; enforce `read_profile`/`full_portal` delegation scope; segregate `patient` portal accounts from `xoftware_x` staff SSO; enforce `'branch.context'` and `CapabilityResolver` on `GET /api/documents/download`.
- Update `docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md` and all 10 files in `docs/phases/S1-03-1-SECURITY-AND-MERGE-READINESS/` (preserving `docs/phases/S1-03-CLINIC-ROLES-AND-CAPABILITIES/` untouched).
- Run full PHPUnit suite (`210` tests, `963` assertions), security/policy/isolation suites, `composer validate`, `composer audit`, Pint check on all 19 modified PHP files, and `php artisan route:list`.
