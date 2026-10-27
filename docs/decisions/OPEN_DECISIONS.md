# Open Decisions

| ID | Conflict / question | Source | Proposed resolution | Owner |
|---|---|---|---|---|
| D-01 | Repo is multi-tenant/branch SaaS with Xoftware OAuth and subscriptions; DENTRA is single-clinic. | code vs AGENTS.md section 2 | Confirm whether tenancy is intended; if not, plan expand-contract removal ADR. Do not delete now. | Team/adviser |
| D-02 | No React frontend exists; Blade+Vite only. Choose SPA vs Inertia. | `package.json` | ADR-002 after upgrade stage 1. | Developers |
| D-03 | Uncommitted tree downgrades Laravel ^12 to ^11 and adds Octane/Sanctum. Why? | `git diff HEAD -- composer.json` | Author confirms; commit working tree on a WIP branch. | Author |
| D-04 | Keep or drop Octane. | composer.json | Decide in ADR-001 review. | Developers |
| D-05 | Role set and X-ray/photo access rules. | AGENTS.md section 7 | Clinic confirms permission matrix. | Dentist/clinic |
| D-06 | Manuscript says 4-6 months, plan says 12; versions differ on pp. 11 and 25. | AGENTS.md section 1 | Adviser approval required. | Adviser |
| D-07 | X-ray formats/DICOM, storage provider, retention, privacy notice/consent. | AGENTS.md section 5 | Clinic privacy owner. | Clinic |

---

# Approved Architecture Baseline Decisions

The following architectural decisions have been officially approved by the Lead Architect and User as the implementation baseline:

| Decision ID | Summary | Approved Direction | Status |
|---|---|---|---|
| **OD-ID-1** | OIDC Authorization Code Flow Baseline | Use Xoftware X's real OIDC Authorization Code flow with PKCE, state, nonce, and EdDSA signature verification. Supersede the incompatible custom `/v1/token` exchange while retaining Gate 6 security criteria. | **APPROVED** |
| **OD-ID-2** | Tenant Provisioning Authority | Provision DENTRA tenants only through a verified, one-time Xoftware bootstrap grant or an explicitly authorized and audited administrative migration. Webhooks must never auto-create tenants from untrusted slugs. | **APPROVED** |
| **OD-PAT-1** | Patient Portal Authentication | Use local DENTRA patient portal authentication initially. Clinic staff authenticate through Xoftware X. | **APPROVED** |
| **OD-SUB-1** | Subscription Entitlement Enforcement | Require verified subscription entitlement for ordinary clinic operations. Remove rolling default trial behavior. | **APPROVED** |
| **OD-SUB-2** | Subscription Grace and Suspension Policy | Design bounded grace period for `past_due`, followed by restricted-access policy. For `suspended`, allow only authorized read-only and data-export functions. | **APPROVED** |
| **OD-ORG-1** | Authoritative Authorization Source | Maintain local DENTRA roles and memberships as the authoritative source for application permissions. Never grant clinical privileges from OIDC claims alone. | **APPROVED** |
| **OD-X-1** | Reference Contract Verification | Verify actual Xoftware X contracts before writing client integrations. | **APPROVED** |
