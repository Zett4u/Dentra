# Approved Xoftware X ↔ DENTRA Architectural Boundaries

**Document ID:** ARCH-BOUNDARIES-2026-10-28  
**Status:** APPROVED ARCHITECTURAL BASELINE  
**Authority:** Principal Systems Architect & Lead Software Architect  
**Governing Decisions:** OD-ID-1, OD-ID-2, OD-PAT-1, OD-SUB-1, OD-SUB-2, OD-ORG-1, OD-X-1  

---

## 1. System Roles and Relationship Model

DENTRA is officially designated as a **multi-tenant, multi-branch dental practice management satellite application**, utilizing **Xoftware X** as its central identity, commercial billing, and subscription entitlement authority.

```
+-----------------------------------------------------------------------------------+
|                                  XOFTWARE X                                       |
|                   (Central Identity & Commercial Authority)                       |
+-----------------------------------------------------------------------------------+
|  * OIDC Provider (Passport OAuth2, PKCE, EdDSA JWS Discovery & JWKS)              |
|  * Central Organization & Customer Billing Authority                             |
|  * Signed Entitlement Assertion Issuer (Ed25519)                                  |
|  * Provisioning Bootstrap Grant Authority                                         |
+-----------------------------------------+-----------------------------------------+
                                          |
                      Server-to-Server    | Signed Entitlement Pulls
                      OIDC PKCE Code      | Webhook Sync Notifications
                      Exchange            | One-Time Bootstrap Token
                                          v
+-----------------------------------------------------------------------------------+
|                                    DENTRA                                         |
|                    (Multi-Tenant Clinical SaaS Satellite)                         |
+-----------------------------------------------------------------------------------+
|  * Authoritative Local Clinical Role & Permission Model                           |
|  * Strict Fail-Closed Tenant & Branch Scoping (TenantScope, BelongsToTenant)      |
|  * Multi-Branch Operational Isolation (BranchContext)                             |
|  * Electronic Medical Records (EMR), Dental Charting, Appointments                |
|  * Local Patient Portal & Delegated Guardian Authentication (OD-PAT-1)            |
|  * Local Patient Billing & Invoicing (Completely Isolated from SaaS Subscription) |
|  * Verified Local Entitlement Mirror & Capability Resolution                      |
+-----------------------------------------------------------------------------------+
```

---

## 2. Approved Architectural Decisions

### OD-ID-1: Standards-Compliant OIDC Authorization Code Flow
- **Approved Policy:** DENTRA must use Xoftware X's real OIDC Authorization Code flow with **PKCE (S256)**, cryptographic **`state`**, single-use **`nonce`**, and **EdDSA (Ed25519)** signature verification.
- **Superseded Code:** The legacy, non-standard custom `/v1/token` exchange is superseded.
- **Security Criteria (Gate 6 Compliance):**
  - Ephemeral single-use authorization codes.
  - Strict PKCE code verification.
  - Verification of issuer (`iss`), audience (`aud`), authorization party (`azp`), expiration (`exp`), and single-use `jti`.
  - Dynamic discovery via `/.well-known/openid-configuration` and `/.well-known/jwks.json`.
  - Key rotation handling without server reboot.
  - EdDSA verification implemented using a maintained JOSE library (no hand-rolled cryptographic routines).

### OD-ID-2: Authoritative Tenant Provisioning Boundary
- **Approved Policy:** DENTRA tenants are provisioned **exclusively** through:
  1. A cryptographically verified, one-time Xoftware bootstrap grant token presented during onboarding, OR
  2. An explicitly authorized and audited administrative provisioning action.
- **Prohibited Behavior:** Webhook events (e.g. `tenant.provisioned`) **must never** create clinic tenants directly from untrusted slugs or payloads. Webhooks are synchronization signals, not tenant creation calls.

### OD-PAT-1: Patient Portal vs. Staff Identity Separation
- **Approved Policy:**
  - **Clinic Staff (Dentists, Hygienists, Clinic Admins, Receptionists):** Authenticate through Xoftware X via OIDC.
  - **Patients & Guardians:** Authenticate via DENTRA's **local patient portal** authentication system (email/phone with MFA, passwordless tokens, and cryptographic guardian delegation).
- **Rationale:** Patient records are subject to strict Philippine Data Privacy Act (DPA) and clinical privacy boundaries. Patients are not members of the Xoftware organization and must not be provisioned in the central commercial directory.

### OD-SUB-1: Enforced Subscription Entitlement
- **Approved Policy:** Verified subscription entitlement is **strictly required** for ordinary clinical write operations.
- **Prohibited Behavior:** The rolling default trial mechanism (which granted indefinite access in the absence of valid entitlement) is permanently abolished.
- **Enforcement:** DENTRA verifies signed entitlement assertions retrieved via server-to-server TLS calls and mirrors them locally. In the absence of a valid, unexpired entitlement, clinical writes fail closed.

### OD-SUB-2: Subscription Grace and Suspension Policy
- **Approved Policy:**
  - **`past_due`:** Triggers a bounded grace period (default 14 days) retaining operational access while warning administrators.
  - **`expired` / `suspended`:** Drops the clinic into a restricted-access mode. Operational writes (appointments, charting, prescribing) are blocked. Authorized staff retain read-only access and data-export capabilities to prevent clinical data hostage scenarios.
  - Final grace periods and clinical continuity exceptions require explicit clinic and policy approval.

### OD-ORG-1: Authoritative Local Authorization Boundary
- **Approved Policy:** Local DENTRA roles and memberships stored in `tenant_memberships` are the **sole authoritative source** for application permissions.
- **Rule of Least Privilege:** OIDC identity claims establish *who the user is* (authentication); they **never** grant clinical privileges (e.g., prescribing, chart editing, patient record access).
- Even an `owner` or `superadmin` at Xoftware X possesses zero clinical permissions in DENTRA unless explicitly granted a local role by the clinic owner.

### OD-X-1: Contract Verification Prerequisite
- **Approved Policy:** DENTRA engineers must verify the real Xoftware X Passport endpoint contracts and payload formats before implementing client-side integrations, ensuring contract alignment.

---

## 3. Preserved DENTRA Infrastructure vs. Rejected Xoftware Patterns

DENTRA contains battle-tested multi-tenant isolation mechanisms that must be strictly preserved:

| Component | Purpose in DENTRA | Rule |
|---|---|---|
| `TenantScope` | Global Eloquent model scoping by `tenant_id` | **PRESERVE.** Never bypass with unscoped queries. |
| `BelongsToTenant` | Trait automatically setting `tenant_id` and blocking cross-tenant creation | **PRESERVE.** Must be on every tenant-owned model. |
| `TenantContext` | Thread-safe / Octane-safe context holding current active tenant ID | **PRESERVE.** Reset in queue worker and Octane request loops. |
| `BranchContext` | Multi-branch routing and operational filtering | **PRESERVE.** Enforces intra-tenant multi-location privacy. |
| `CapabilityResolverService` | Evaluates local roles + subscription entitlements to determine UI and API capabilities | **PRESERVE.** Authoritative domain service. |

### Explicitly Rejected Patterns from Xoftware
- **Do NOT import Xoftware's tenant-filtering shortcuts:** Xoftware permits certain administrative queries to run across organizations. DENTRA enforces strict, fail-closed isolation where queries without an active `TenantContext` throw a `RuntimeException`.
- **Do NOT permit client-supplied `tenant_id`:** Client requests must never choose their tenant membership via request headers, parameters, or body payloads during login.

---

## 4. Separation of SaaS Billing vs. Patient Billing

```
+-------------------------------------------------------------+
| Xoftware X Billing Domain:                                  |
|   * Clinic subscription plans (Standard, Pro, Enterprise)   |
|   * Branch count, staff seat limits, storage allowances     |
|   * Add-on AI features (e.g., caries detection quota)       |
|   * Handled strictly via Xoftware SaaS invoices & Stripe    |
+-------------------------------------------------------------+
                              |
                     ISOLATION BOUNDARY
                              |
+-------------------------------------------------------------+
| DENTRA Clinical Billing Domain:                             |
|   * Patient treatment charges (cleanings, implants, crowns) |
|   * PhilHealth / HMO insurance claims                       |
|   * Patient payment receipts, deposits, and installments    |
|   * Handled strictly inside DENTRA tenant database          |
+-------------------------------------------------------------+
```

Under no circumstances should patient billing records leak into Xoftware X, nor should Xoftware SaaS subscription charges be intermingled with clinical accounts receivable.

---

## 5. Webhook Operational Boundary

- **Nature of Webhooks:** Webhooks delivered from Xoftware X to DENTRA (`POST /api/v1/webhooks/xoftware`) are **synchronization notifications**, not authoritative billing instructions.
- **Idempotency Contract:**
  1. Must present `X-Webhook-ID`, `X-Webhook-Timestamp`, and `X-Webhook-Signature`.
  2. Verified via HMAC-SHA256 against `services.xoftware.webhook_secret` with a maximum timestamp drift of 300 seconds.
  3. Claimed atomically via `processed_webhook_events` MySQL unique constraint.
  4. Transient failures are retryable without duplicate domain mutations.
- **Action upon Webhook:**
  - `subscription.updated`: Triggers an asynchronous server-to-server re-verification of the signed entitlement assertion from Xoftware X, updating the local mirror.
  - `tenant.provisioned`: Informational notice only; rejected from creating database tenants.
