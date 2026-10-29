# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Xoftware X Integration Audit

**Phase Document ID:** `PHASE-S1-03.1-XOFTWARE-INTEGRATION-AUDIT`  
**Date:** 2026-10-29  
**Author:** Multi-Tenant SaaS Architect, Application Security Engineer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Reference Repository:** `/home/zendrick/projects/Xoftware_X` (Strictly Read-Only)  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Central Identity vs. Local Clinical Authority (L1 vs. L2/L4/L5)

```
┌─────────────────────────────────┐        OIDC / OAuth2       ┌─────────────────────────────────┐
│           XOFTWARE X            │───────────────────────────▶│            DENTRA V2            │
│       Central Identity IdP      │      Claims / Tokens       │     Local Clinic Application    │
│  - Staff SSO & MFA (L1)         │                            │  - Tenant memberships (L2)      │
│  - Platform subscription state  │                            │  - Branch scoping (L3)          │
│  - Operator plane management    │                            │  - Dentist licensure / PRC (L4) │
│  - Organization directory       │                            │  - Patient portal & records(L5/6│
└─────────────────────────────────┘                            └─────────────────────────────────┘
```

---

## 2. S1-03.1 Verification Findings

1. **OIDC Claim Elevation Immunity:**
   - External JWT/OIDC claims (`role: "admin"`, `is_superadmin: true`, `dentist_license: "..."`) never grant local tenant roles or clinical capabilities.
   - `CapabilityResolverService` resolves standing strictly from local `tenant_memberships`, `branch_memberships`, and `dentist_profiles`.
   - Verified in `ClinicRoleAndCapabilityTest::test_external_identity_claims_cannot_elevate_privileges`.
2. **Patient Portal Segregation from Staff SSO (`L5` vs. `L1`):**
   - `App\Domains\Identity\Services\ExternalIdentityService::handleXoftwareLogin()` explicitly rejects any external identity mapped to a user with `role === 'patient'`, throwing `DomainException('PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO')`.
   - Verified in `ClinicRoleAndCapabilityTest::test_guardian_delegation_scope_boundaries_and_patient_portal_sso_segregation`.
3. **Subscription Entitlement Non-Elevation:**
   - Central subscription plans and entitlements (`TenantEffectiveAccess`) gate write availability when a subscription expires, but never grant clinical capabilities (`CLINICAL_CAPABILITIES`) to unverified doctors, receptionists, or administrators.
4. **Reference Repository Preservation:**
   - `/home/zendrick/projects/Xoftware_X` and `/home/zendrick/projects/ProjectClinic - Copy` remained strictly read-only with zero modifications.
