# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Plan

**Phase Document ID:** `PHASE-S1-03.1-PLAN`  
**Date:** 2026-10-28  
**Author:** Principal Software Architect, Application Security Engineer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Plan Overview & Objectives

The S1-03.1 plan establishes a systematic methodology for verifying, hardening, and packaging the role and capability foundation:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        S1-03.1 EXECUTION PLAN                          │
├────────────────────────────────────────────────────────────────────────┤
│  Phase 1: Source & Checkpoint Preservation (Git bundle & sanitized tgz)│
│  Phase 2: Security Architecture Audit (L1-L6, credentialing, bypasses) │
│  Phase 3: Defect Remediation & Invariant Hardening                     │
│  Phase 4: Automatic Capability Cache Invalidation Integration          │
│  Phase 5: Matrix Classification & Statutory Privacy Documentation     │
│  Phase 6: Multi-Tenant Verification on Disposable MySQL 8.4 Harness    │
│  Phase 7: Code Style & Static Security Audits (Pint, Composer Audit)   │
│  Phase 8: 10-File Phase Documentation Package Generation               │
│  Phase 9: Merge Readiness Evaluation & S1-06 Specification Hand-off    │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Phase-by-Phase Execution Schedule

### Phase 1 — Source & Checkpoint Preservation
- Verify Git branch (`feature/s1-03-clinic-capabilities`) and commit base (`4e2770f`).
- Create mode 600 Git bundle: `pre-s1-03.1-20261028-112040.bundle`.
- Inspect archive manifests; confirm previous tarballs contained unredacted `.env` and `local.sql`; create sanitized mode 600 worktree checkpoint `pre-s1-03.1-worktree-sanitized-20261028-112040.tgz` strictly excluding sensitive assets.

### Phase 2 — Security Architecture Audit
- Audit `DentistProfile` lifecycle methods for mass-assignment and authorization flaws.
- Audit cache key lifecycle and eviction consistency during status transitions.
- Validate that L1 central OIDC claims cannot elevate local roles.
- Validate that L2 tenant headers cannot be forged.
- Validate that L3 branch context isolates patient record access.
- Validate that platform administrators are denied clinical records and patient demographics.

### Phase 3 — Defect Remediation & Invariant Hardening
- Add `revoked_at` and `revoked_by_user_id` to `database/migrations/2026_01_01_000034_create_dentist_profiles_table.php`.
- Restrict `DentistProfile::$fillable` to remove sensitive verification and audit attributes.
- Enforce domain checks in `verify()`: prevent self-verification, operator plane verification, and cross-tenant credentialing.
- Add audit tracking to `revoke()`: record revoker ID and timestamp.
- Harden `CapabilityResolverService` branch verification: ensure branch membership removal fails closed.

### Phase 4 — Automatic Capability Cache Invalidation
- Register Eloquent `saved` and `deleted` model events on:
  - `DentistProfile` -> evict user and tenant capability cache.
  - `TenantMembership` -> evict user and tenant capability cache.
  - `BranchMembership` -> evict user and tenant capability cache.
  - `PatientPortalDelegation` -> evict guardian user capability cache.
  - `TenantSubscription` -> evict tenant capability cache.

### Phase 5 — Matrix Classification & Statutory Privacy Documentation
- Refactor `ROLE-AND-CAPABILITY-MATRIX.md` with explicit statuses.
- Formally document allergy and medical alert data as sensitive personal information (SPI) under RA 10173.
- Document 7-year data retention as an unconfirmed engineering policy awaiting Philippine legal confirmation.

### Phase 6 — Multi-Tenant Verification on Disposable MySQL 8.4 Harness
- Execute migration battery on disposable MySQL 8.4 container with dedicated non-root credentials.
- Run dedicated security test suite: 23 tests, 136 assertions.
- Run full regression suite: 199 tests, 867 assertions.

### Phase 7 — Code Style & Security Audits
- Format modified PHP code with Laravel Pint (0 style violations).
- Run `composer audit` (0 vulnerabilities).
- Verify route list (16 routes).

### Phase 8 — Documentation & Hand-off
- Produce 10 Flexzone markdown phase documents.
- Provide definitive Gate Decision (`PASS`).
- Detail S1-06 Patient Registry roadmap specification.
