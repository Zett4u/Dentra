# S1-03 XOFTWARE INTEGRATION AUDIT: Clinic Role and Capability Foundation

**Document ID:** PHASE-S1-03-XOFTWARE-AUDIT  
**Date:** 2026-10-28  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Working Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f`  
**Reference Repository:** `/home/zendrick/projects/Xoftware_X` (STRICTLY READ-ONLY)  

---

## 1. System Boundaries & Ownership Map

```
┌───────────────────────────────────────────────┐
│              XOFTWARE X (SaaS Core)           │
│  - Central Staff Identity & Credentials       │
│  - OIDC Provider (OAuth 2.0 / OpenID Connect) │
│  - SaaS Billing, Plans & Product Subscriptions│
│  - Global Satellite Tenant Provisioning       │
└───────────────────────┬───────────────────────┘
                        │ OIDC Auth / Webhooks
                        ▼
┌───────────────────────────────────────────────┐
│               DENTRA V2 (Clinic App)          │
│  - Local Tenant Membership (Standing)         │
│  - Multi-Branch Assignment (L3)               │
│  - Practice Profiles & Licensure (L4)         │
│  - Clinical Capabilities & Odontograms        │
│  - Local Patient Portal & Delegations (L5)    │
│  - Care Relationship Authorization (L6)       │
└───────────────────────────────────────────────┘
```

---

## 2. Boundary Verification in S1-03

1. **Reference Repository Immutability:**  
   The reference repository `/home/zendrick/projects/Xoftware_X` was inspected in read-only mode. Zero files or git trees in Xoftware X were modified.
2. **Central Claim Isolation (OIDC Elevation Immunity):**  
   Xoftware X issues central identity tokens. However, DENTRA V2 strictly forbids central claims or attributes from elevating permissions or granting clinical capabilities:
   - Having an active account in Xoftware X does not grant tenant access without an explicit local `TenantMembership`.
   - Central roles (e.g. `superadmin`, `org_admin`) do not grant clinical access (`clinical_records.*`, `odontogram.*`, `xrays.*`).
   - Clinical access requires an active, local, verified `DentistProfile`.
3. **Webhook Mutation Safeguard (G0-02):**  
   Defect G0-02 (direct webhook subscription mutation) remains open and deferred to Stage 2. In S1-03, we verified that incoming webhooks and subscription state transitions can only affect subscription-level write gates (e.g. `allowsOperationalWrites()`); they **cannot** alter `DentistProfile` verification statuses or grant unearned clinical capabilities.
4. **Patient Portal Independence:**  
   Patient portal users and guardians authenticate against DENTRA-local credentials and delegations. They are completely separated from Xoftware staff identities and directories.
