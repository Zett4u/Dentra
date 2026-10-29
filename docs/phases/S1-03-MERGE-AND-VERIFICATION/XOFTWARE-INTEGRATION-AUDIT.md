# DENTRA V2 — S1-03 Controlled Merge, Post-Merge Verification and Legacy-First Handoff: Xoftware X Integration Audit

**Phase Document ID:** `PHASE-S1-03-MERGE-XOFTWARE-INTEGRATION-AUDIT`  
**Date:** 2026-10-29  
**Author:** Principal Software Architect, Application Security Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Reference Repositories (Strictly Read-Only):** `/home/zendrick/projects/Xoftware_X`, `/home/zendrick/projects/ProjectClinic - Copy`  
**Merged Branch:** `sprint0/audit-and-foundation` (`6339dd8`)  

---

## 1. Fixed Three-System Boundary & Development Sequence (Section 10)

The merged `sprint0/audit-and-foundation` baseline (`6339dd8`) strictly preserves the mandated three-stage development order:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  STAGE 1 (CURRENT): Legacy-First Clinic Functionality (DENTRA V2 Standalone) │
│  - S1-01.1 CI/DB Guard (Merged)                                              │
│  - S1-02   Laravel 12.70.2 Modernization (Merged)                            │
│  - S1-03   Clinic Roles, Dentist Credentialing, & Capabilities (Merged)      │
│  - S1-06   Patient Registry & Profile Management (Next Vertical Slice)       │
│  - S1-07/08 Scheduling, Queue, Visits, Odontogram, Billing                   │
├──────────────────────────────────────────────────────────────────────────────┤
│  STAGE 2 (DEFERRED): Xoftware X Multi-Tenant SaaS Integration                │
│  - OIDC Staff SSO & JWKS Verification                                        │
│  - Subscription Webhook Reconciliation (G0-02 reserved for Stage 2)          │
├──────────────────────────────────────────────────────────────────────────────┤
│  STAGE 3 (DEFERRED): Patient Self-Service, Smart Recommendations & Smile     │
│  - Patient Portal Self-Service & Guardian Delegations                        │
│  - AI Safety Scenarios & Smile Studio                                        │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Verified Xoftware X Boundary Invariants on Merged HEAD (`6339dd8`)

1. **OIDC Claim Non-Elevation (`L1` vs. `L2/L3/L4`):** External `ExternalIdentity` claims from Xoftware X never grant local tenant roles, branch access, or verified dentist clinical standing.
2. **Patient Portal Segregation from Staff SSO (`L5` vs. `L1`):** [`ExternalIdentityService::handleXoftwareLogin()`](file:///home/zendrick/projects/Clinic/app/Domains/Identity/Services/ExternalIdentityService.php) blocks `users.role === 'patient'` (`PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO`).
3. **Subscription Webhook Boundary (`G0-02`):** `/api/v1/webhooks/xoftware` was not modified in S1-03 and remains reserved for Stage 2.
4. **Reference Repositories Untouched:** Zero files were modified in `/home/zendrick/projects/Xoftware_X` or `/home/zendrick/projects/ProjectClinic - Copy`.
