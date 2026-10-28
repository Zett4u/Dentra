# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Scope

**Phase Document ID:** `PHASE-S1-03.1-SCOPE`  
**Date:** 2026-10-28  
**Author:** Principal Software Architect, Application Security Engineer, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f` (`sprint0/audit-and-foundation`)  
**Target Ticket:** S1-03.1 (Security Review, Hardening & Merge Readiness)  

---

## 1. Executive Mission

Ticket **S1-03.1** conducts an exhaustive technical security review, defect remediation, and merge readiness audit on the newly implemented multi-tenant role and capability engine delivered in ticket S1-03.

The authorization system was reviewed across six operational security dimensions:
1. **Dentist Practice Credentialing Integrity:** Eliminating privilege escalation vulnerabilities, mass-assignment bypasses, self-verification loopholes, and un-audited credential revocations in `DentistProfile`.
2. **Capability Cache Invalidation Consistency:** Enforcing automatic write-path eviction hooks across all lifecycle events of `DentistProfile`, `TenantMembership`, `BranchMembership`, `PatientPortalDelegation`, and `TenantSubscription`.
3. **Six-Layer Authorization Review (L1–L6):** Verifying strict separation of identity, tenant standing, branch scoping, clinical licensure, portal access, and resource ownership.
4. **Backup Archive Privacy & Secret Manifest Audit:** Inspecting backup archive manifests to identify unredacted `.env` files and database dumps without disclosing or extracting sensitive material.
5. **Medical Data Classification & Statutory Retention Audit:** Formally classifying allergy and medical alert data under RA 10173 and qualifying the 7-year retention rule as an unconfirmed engineering policy.
6. **Clinical Governance Boundary (D-05 / G0-05):** Maintaining fail-closed runtime security on contested reception permissions (X-rays and billing voiding) while keeping clinical governance confirmation open.

---

## 2. In-Scope Components & Changes

- **Core Models & Invariants:**
  - `app/Models/DentistProfile.php`: Mass-assignment guards on credentialing fields; domain enforcement preventing self-verification, operator-plane verification, and cross-tenant credentialing; complete revocation audit trail (`revoked_at`, `revoked_by_user_id`); automatic capability cache eviction on save/delete.
  - `app/Models/TenantMembership.php`: Automatic user and tenant capability cache invalidation on save/delete.
  - `app/Models/BranchMembership.php`: Automatic user and tenant capability cache invalidation on save/delete.
  - `app/Models/PatientPortalDelegation.php`: Automatic user capability cache invalidation on save/delete.
  - `app/Models/TenantSubscription.php`: Automatic tenant capability cache invalidation on save/delete.
- **Service Layer:**
  - `app/Domains/Subscription/Services/CapabilityResolverService.php`: Fail-closed branch membership checks that verify branch-level tracking rather than user-level count; fail-closed tenant membership verification for persisted users; explicit `withoutGlobalScopes()` usage on internal model queries.
- **Database Schema:**
  - `database/migrations/2026_01_01_000034_create_dentist_profiles_table.php`: Added nullable `revoked_at` timestamp and nullable foreign key `revoked_by_user_id` referencing `users(id)`.
- **Test Harness:**
  - `tests/Feature/Security/ClinicRoleAndCapabilityTest.php`: Expanded from 14 to 23 comprehensive security tests (136 assertions) covering credentialing integrity, privilege escalation, cross-tenant isolation, cache eviction, and mass-assignment protection.
  - `tests/Feature/CapabilityResolverTest.php`: Hardened with `forceFill` to respect mass-assignment guards.
- **Architecture Documentation:**
  - `docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md`: Updated with rigorous lifecycle classification statuses (`UNIT/INTEGRATION TESTED`, `END-TO-END VERIFIED`, `CLINIC APPROVAL PENDING`, `PROPOSED`, `BLOCKED`), RA 10173 SPI classification, and 7-year retention policy disclaimer.

---

## 3. Explicit Out-of-Scope Boundaries

- **Reference Repositories (Strictly Read-Only):**
  - Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) was not modified.
  - Xoftware X (`/home/zendrick/projects/Xoftware_X`) was not modified.
- **Clinical Feature Work:**
  - No patient registration UI, odontogram SVG canvas, Smile Studio, or billing payment processing workflows were implemented (reserved for S1-06 and later sprints).
- **Environment & Git Actions:**
  - No remote `git push` or automated merge to `sprint0/audit-and-foundation` was executed. Merge is subject to owner authorization.
