# S1-03 PLAN: Clinic Role and Capability Foundation

**Document ID:** PHASE-S1-03-PLAN  
**Date:** 2026-10-28  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Working Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f`  

---

## 1. Execution Strategy & Phased Milestones

```mermaid
flowchart TD
    M1[Pre-Implementation Verification & Source Checkpoints] --> M2[Schema Migration: Dentist Profiles]
    M2 --> M3[Domain Models & User Relationship Extension]
    M3 --> M4[Capability Resolver Hardening & Cache Versioning]
    M4 --> M5[Patient Policy Clinical Method Integration]
    M5 --> M6[Comprehensive Security Test Suite Execution]
    M6 --> M7[Full Application Regression & Pint Verification]
    M7 --> M8[Ten-File Documentation Package & Gate Closeout]
```

### Milestone 1: Pre-Implementation Verification & Source Checkpoints
- Verify clean working tree on `sprint0/audit-and-foundation` at commit `4e2770f`.
- Create feature branch: `feature/s1-03-clinic-capabilities`.
- Create source checkpoints (`pre-s1-03-20261028-103422.bundle`, `pre-s1-03-worktree-20261028-103429.tgz`).
- Inspect repository archives and flag any sensitive dumps (`database/local.sql`).

### Milestone 2: Schema Migration
- Create migration `2026_01_01_000034_create_dentist_profiles_table.php`.
- Enforce strict foreign keys: `tenant_id` references `tenants(id)` on delete restrict, `user_id` references `users(id)` on delete cascade, `verified_by_user_id` references `users(id)` on delete set null.
- Unique index: `uq_tenant_dentist_user` on `['tenant_id', 'user_id']`.
- Verification statuses: `unverified`, `verified`, `rejected`, `suspended`, `revoked`.

### Milestone 3: Domain Models & Helpers
- Implement `DentistProfile` model with casted booleans and datetimes.
- Implement helper methods: `isVerified()`, `verify(User $verifier)`, `revoke(User $revoker)`, `suspend()`.
- Add `dentistProfiles()`, `getDentistProfile(int $tenantId)`, `isVerifiedDentist(int $tenantId)` to `User`.

### Milestone 4: Capability Resolver Hardening
- Separate platform admin (`system`) to operator plane; deny all clinical/patient data.
- Remove `admin` from `clinical_records.read`.
- Enforce verified dentist profile for all clinical capabilities.
- Enforce branch membership and patient branch assignment matching for doctors and receptionists.
- Deny unapproved front-desk capabilities (`billing.void_invoice`, `xrays.*`) by default pending clinic decision.
- Implement versioned cache invalidation (`invalidateUser`, `invalidateTenant`, `clearCache`).

### Milestone 5: Policy Integration
- Add clinical gate methods to `PatientPolicy`: `viewClinicalRecords`, `writeClinicalRecords`, `viewOdontogram`, `writeOdontogram`, `viewXrays`, `uploadXrays`.

### Milestone 6: Verification Battery
- Launch disposable MySQL 8.4 container on `dentra-s0` network with dedicated non-root credentials `dentra_tester`.
- Execute migration 34 and run new 14-test security suite `ClinicRoleAndCapabilityTest.php`.
- Execute full test suite (190 tests) to ensure zero regressions.
- Verify Composer dependencies (`composer audit`) and code style (`pint`).

### Milestone 7: Closeout & Gate Decision
- Document 10-file phase package in `docs/phases/S1-03-CLINIC-ROLES-AND-CAPABILITIES/`.
- Prepare S1-06 Patient Registry roadmap notes.
