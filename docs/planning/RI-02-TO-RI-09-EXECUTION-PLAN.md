# Reference Integration Execution Plan: RI-02 through RI-09 — DENTRA

**Document ID:** PLAN-RI-02-09-2026-10-28  
**Author:** Technical Delivery Lead & Principal Systems Architect  
**Status:** READY FOR REVIEW / PHASED IMPLEMENTATION  
**Prerequisites Completed:** RI-01 Security Remediation & Test Database Isolation Verified  

---

## 1. Roadmap Overview

```
+-------------------------------------------------------------------------------+
| PHASE 1: FOUNDATION (COMPLETED)                                               |
|   [x] RI-01: Security Remediation & Test Isolation Verification               |
+-------------------------------------------------------------------------------+
                                        |
+-------------------------------------------------------------------------------+
| PHASE 2: AUTHENTICATION & IDENTITY INTEGRATION                                |
|   [ ] RI-02: Standards-Compliant OIDC Relying Party (PKCE + EdDSA JWS)        |
|   [ ] RI-04: Cryptographic Tenant Bootstrap Provisioning Grant Workflow       |
|   [ ] RI-05: Patient Portal Local Authentication & Guardian Delegation        |
+-------------------------------------------------------------------------------+
                                        |
+-------------------------------------------------------------------------------+
| PHASE 3: SUBSCRIPTION ENTITLEMENT & RESTRICTED ACCESS                         |
|   [ ] RI-03: Signed Subscription Entitlement Client & Mirror Sync             |
|   [ ] RI-06: Bounded Grace Period & Read-Only / Export State Machine          |
|   [ ] RI-07: Domain Capability Resolver & Quota Enforcement (Branch/Staff/AI) |
+-------------------------------------------------------------------------------+
                                        |
+-------------------------------------------------------------------------------+
| PHASE 4: ASYNC SYNCHRONIZATION & SYSTEM CERTIFICATION                         |
|   [ ] RI-08: Durable Webhook Synchronization Reconciler                       |
|   [ ] RI-09: End-to-End Security Audit, Interoperability Verification & Signoff|
+-------------------------------------------------------------------------------+
```

---

## 2. Phase-by-Phase Execution Details

### Ticket RI-02: Standards-Compliant OIDC Relying Party Implementation
- **Objective:** Replace the superseded `/v1/token` exchange with a full, standards-compliant OIDC Relying Party (RP) integration with Xoftware X.
- **Governing Decisions:** OD-ID-1, OD-ORG-1, OD-X-1.
- **Key Deliverables:**
  1. **PKCE & State/Nonce Management:** Generate cryptographically secure `code_verifier` (43–128 chars), compute SHA-256 `code_challenge`, store `state` and single-use `nonce` in temporary session/cache with 5-minute TTL.
  2. **EdDSA Signature Verification:** Use a maintained JOSE library (e.g., `web-token/jwt-framework` or `lcobucci/jwt` with sodium extension) to verify EdDSA (Ed25519) signatures on ID tokens. Hand-rolled crypto is strictly prohibited.
  3. **JWKS Dynamic Fetch & Key Rotation:** Fetch Xoftware X public keys via `/.well-known/jwks.json`, cache keys for 1 hour with stale-while-revalidate, and dynamically refresh once on encountering an unknown `kid`.
  4. **Strict Claim Validation:** Fail closed on `iss` mismatch, `aud` mismatch, expired `exp`, or clock skew > 60 seconds.
  5. **No Auto-Linking:** Enforce `ACCOUNT_LINKING_REQUIRED` on email collisions (TI-29).
  6. **Local Role Binding:** Authorize access solely based on existing `tenant_memberships` (TI-50, TI-51).
- **Target Test Cases:** TI-20 through TI-34.
- **Rollback:** Preserve current `XoftwareOAuthController` behind a feature flag until RI-02 passes all Gate 6 criteria.

---

### Ticket RI-03: Signed Subscription Entitlement Client
- **Objective:** Implement server-to-server signed entitlement assertion verification per `SUBSCRIPTION_ENTITLEMENT_DESIGN.md`.
- **Governing Decisions:** OD-SUB-1, OD-X-1.
- **Key Deliverables:**
  1. **Server-to-Server Mutual Authentication:** Authenticate DENTRA against Xoftware X's internal entitlement endpoint using signed client assertion credentials.
  2. **Assertion Token Parser:** Verify Ed25519 signature, `token_use=entitlement_assertion`, tenant organization UUID match, expiration, and unique `jti`.
  3. **Local Entitlement Mirror:** Atomically refresh `tenant_subscriptions` with verified `plan_code`, `status`, `expires_at`, `grace_period_ends_at`, and `entitlements` JSON.
  4. **Offline Lease Support:** Cache valid assertions locally with bounded offline lease (max 24 hours) to survive upstream network partitions.
- **Target Test Cases:** TI-40 through TI-43.

---

### Ticket RI-04: Cryptographic Tenant Bootstrap Provisioning Grant
- **Objective:** Implement secure clinic tenant creation via one-time verified bootstrap grants (OD-ID-2).
- **Governing Decisions:** OD-ID-2.
- **Key Deliverables:**
  1. **Bootstrap Grant Verification:** Consume signed, single-use bootstrap tokens issued by Xoftware X upon clinic purchase.
  2. **Atomic Onboarding Transaction:** Create clinic `Tenant`, default `Branch` ("Main Clinic"), and assign initial `admin` membership to the verified clinic owner in a single database transaction.
  3. **Grant Invalidation:** Single-use token replay defense via `jti` caching and durable database storage.
  4. **Audit Log:** Log onboarding event with organization UUID, issuer IP, and owner ID.
- **Target Test Cases:** TI-10, TI-11, TI-14.

---

### Ticket RI-05: Patient Portal Local Authentication & Guardian Delegation
- **Objective:** Separate patient and guardian identity from staff identity (OD-PAT-1).
- **Governing Decisions:** OD-PAT-1.
- **Key Deliverables:**
  1. **Local Authentication:** Passwordless magic link / OTP SMS verification for patients using encrypted phone/email lookup HMACs.
  2. **Guardian Delegation Engine:** Cryptographic delegation grants allowing parents/guardians to access dependent child charts.
  3. **Delegation Expiry & Revocation:** Instant fail-closed access upon delegation expiry or legal revocation.
  4. **Strict Boundary:** Prevent portal accounts from accessing staff API routes or tenant administration.
- **Target Test Cases:** Patient security policy suite, intra-tenant BOLA prevention tests.

---

### Ticket RI-06: Bounded Grace Period & Restricted-Access State Machine
- **Objective:** Enforce clinical continuity policies for delinquent or expired subscriptions (OD-SUB-2).
- **Governing Decisions:** OD-SUB-2.
- **Key Deliverables:**
  1. **Grace Period State Machine:** On `past_due`, initiate a 14-day grace period where writes remain operational but warning banners are broadcast.
  2. **Restricted-Access Mode (`suspended` / `expired`):**
     - Block operational writes (creating appointments, updating dental charts, issuing prescriptions).
     - Permit read-only chart viewing for patient safety.
     - Permit full patient data export (JSON/CSV) to prevent vendor lock-in and patient data hostage scenarios.
  3. **Middleware Enforcement:** Enforce in `EnforceOperationalAccess` middleware.
- **Target Test Cases:** TI-31, `SubscriptionEffectiveAccessTest`.

---

### Ticket RI-07: Clinical Domain Capability & Quota Enforcer
- **Objective:** Enforce subscription feature gates and resource quotas across branches and staff seats.
- **Governing Decisions:** OD-SUB-1, OD-ORG-1.
- **Key Deliverables:**
  1. **Branch Limit Enforcement:** Check max branch count before branch creation with row locks preventing race conditions.
  2. **Staff Seat Enforcement:** Check active staff count against plan seat allowance.
  3. **Feature Gating:** Restrict AI Smile Studio (educational & illustrative visualization only, requiring dentist review; autonomous cavity detection, automated diagnosis, and autonomous treatment recommendations are strictly excluded from clinical scope), electronic prescription integration, and SMS reminders based on plan tier entitlements.
  4. **CapabilityResolverService Integration:** Authoritative domain evaluation combining role permissions and active entitlements.
- **Target Test Cases:** TI-48, `CapabilityResolverTest`.

---

### Ticket RI-08: Durable Webhook Synchronization Reconciler
- **Objective:** Solidify asynchronous event synchronization between Xoftware X and DENTRA.
- **Governing Decisions:** OD-SUB-1, OD-ID-2.
- **Key Deliverables:**
  1. **Event Pull Reconciler:** On receiving a `subscription.updated` webhook, schedule an immediate background job to pull the authoritative signed entitlement assertion from Xoftware X.
  2. **Out-of-Order Handling:** Use assertion timestamp rather than webhook delivery order to prevent stale overwrite.
  3. **Dead Letter Queue (DLQ):** Persist unresolvable delivery errors with administrator alert dispatching after 5 failed retries.
- **Target Test Cases:** TI-44, TI-45, TI-46, TI-47.

---

### Ticket RI-09: End-to-End Interoperability, Cross-Repo Verification & Audit Closeout
- **Objective:** Perform holistic penetration testing, cross-repository verification against real Xoftware X endpoints, and finalize project documentation.
- **Governing Decisions:** All.
- **Key Deliverables:**
  1. **End-to-End Test Execution:** Run full test suite covering all 54 tenant isolation scenarios in `TENANT_ISOLATION_TEST_PLAN.md`.
  2. **Interoperability Verification:** Test against staging instance of Xoftware X without altering Xoftware X repository code.
  3. **Security Audit Closeout:** Issue final Penetration Test and Audit Closeout Report with zero open high/critical vulnerabilities.
  4. **Documentation Delivery:** Final architecture handbook, operational runbooks, and disaster recovery procedures.

---

## 3. Risk Matrix and Contingency Controls

| Risk | Impact | Probability | Mitigation Strategy |
|---|---|---|---|
| Upstream Xoftware JWKS endpoint downtime | High | Low | Implement 24-hour cached JWKS fallback with stale-while-revalidate; deny logins if key is unknown and JWKS is unreachable. |
| Clock drift between Xoftware and DENTRA servers | Medium | Medium | Standardize NTP synchronization on all hosts; permit bounded 60s clock skew window in JWT verification. |
| Network partition during emergency patient visit | Critical | Low | Bounded offline entitlement lease (24h) allows operational access to continue during transient WAN outages. |
| Inadvertent cross-tenant data leakage in background jobs | Critical | Low | `ReResolveTenantStateMiddleware` strictly enforces tenant context in all queued jobs, clearing context in `finally` blocks. |
