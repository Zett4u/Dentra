# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Security and Privacy

**Phase Document ID:** `PHASE-S1-03.1-SECURITY-AND-PRIVACY`  
**Date:** 2026-10-28  
**Author:** Application Security Engineer, Clinical Privacy Engineering Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Six-Layer Security Architecture Assessment

DENTRA V2 enforces a 6-layer defense-in-depth model:

```
┌────────────────────────────────────────────────────────────────────────┐
│                      6-LAYER AUTHORIZATION ARCHITECTURE                │
├────────────────────────────────────────────────────────────────────────┤
│  L1: Central Identity (Xoftware X OIDC) - Authentication only           │
│  L2: Tenant Standing (TenantMembership) - Clinic isolation             │
│  L3: Branch Scope (BranchMembership) - Multi-branch physical isolation │
│  L4: Practice Profile (DentistProfile) - Licensure credentialing       │
│  L5: Portal Identity (Patient user / portal) - External patient plane  │
│  L6: Resource & Delegation (Policy + Delegations) - Granular resource  │
└────────────────────────────────────────────────────────────────────────┘
```

### Verification Findings:
1. **L1 Central OIDC Token Isolation:** Validated in test `test_external_identity_claims_cannot_elevate_privileges`. OIDC claims (`xoftware:role`, `is_superadmin`) cannot elevate local user authorization.
2. **L2 Tenant Isolation:** Validated in `test_cross_tenant_access_is_strictly_denied`. Forged `X-Tenant-ID` headers are checked against database `TenantMembership` records; unassociated users fail closed.
3. **L3 Branch Scoping:** Validated in `test_same_branch_vs_cross_branch_access_for_doctor_and_staff`. Branch context restricts clinical access to patients assigned to the active branch.
4. **L4 Professional Licensure:** Validated in `test_doctor_without_verified_dentist_profile_is_denied_clinical_capabilities`. Doctors without a verified `DentistProfile` cannot open visits or write clinical records.
5. **L5/L6 Resource & Delegation:** Validated in `test_guardian_delegation_grants_access_and_fails_closed_on_revocation_or_expiry`. Guardian access requires an active, unexpired delegation.

---

## 2. Clinical Privacy & Legal Compliance (RA 10173 & DOH Guidelines)

### 2.1 Sensitive Personal Information (SPI) Classification
Under Philippine Republic Act 10173 (Data Privacy Act of 2012), Section 3(l):
- Health records, medical alerts, and allergies are classified as **Sensitive Personal Information**.
- Processing of SPI is prohibited except under specific statutory exceptions (Section 13), including medical treatment by a physician or protection of life/health.
- Front-desk staff capability `clinical_records.read_limited` is justified strictly under the emergency and physical safety exception (e.g., severe anaphylactic drug allergies, latex allergies). All clinical narratives and diagnostic charts remain strictly redacted from front-desk views.

### 2.2 Data Retention Policy Qualification
- The 7-year retention rule in `DataRetentionService.php` is documented as an **unconfirmed engineering design policy** from Gate 4.
- Department of Health (DOH) Administrative Orders and PRC Board of Dentistry standards typically mandate retaining primary dental clinical records for **at least 10 years** from last encounter.
- The 7-year rule is formally flagged in architecture documentation as requiring legal counsel review and clinic owner confirmation prior to clinical data migration in Phase 2.

---

## 3. Backup Manifest Security Audit

### Findings:
- Inspection of archive manifests revealed that earlier worktree tarballs (`pre-merge-worktree-20261028-102505.tgz`, `pre-s1-03-worktree-20261028-103422.tgz`, `pre-s1-03-worktree-20261028-103429.tgz`) contained `./.env` (3,048 bytes) and `./database/local.sql` (40,032 bytes).
- **Remediation:**
  - Created mode 600 sanitized checkpoint `pre-s1-03.1-worktree-sanitized-20261028-112040.tgz` strictly excluding `.env*` and `*.sql` files.
  - Verified manifest: 0 sensitive credentials or dumps included.
  - Manifest inspection performed with `tar -ztvf` without extracting or disclosing sensitive file contents.
  - Flagged prior tarballs for restricted handling and owner-approved remediation.
