# WS1 ↔ WS2 Authoritative Clinic Subscription to Owner Access Contract

**Workstreams:** WS2 (Xoftware X Central Identity & Commercial Authority) ↔ WS1 (DENTRA V2 Clinical Platform)
**Date:** 2026-11-14
**Status:** Enforced in Staging & Production

---

## 1. Division of Authority

| Domain | Authoritative System | Responsibility |
| :--- | :--- | :--- |
| **User Identity & OIDC Subject** | **Xoftware X (WS2)** | Issues canonical `sub` (`usr_<uuid>`), authenticates credentials/MFA, and signs EdDSA OIDC ID tokens. |
| **Organization Identity & Ownership** | **Xoftware X (WS2)** | Maintains canonical organization UUID (`xoftware_org_id`), organization slug, and `owner` membership standing in `organization_users`. |
| **Commercial Subscriptions & Entitlements** | **Xoftware X (WS2)** | Settles billing/payments or approves legacy grandfathered commercial contracts, binds organizations to `satellite_deployment_tenants`, and signs Ed25519 M2M entitlement assertions (`token_use = entitlement_assertion`). |
| **Clinic Operational Tenant & Branches** | **DENTRA V2 (WS1)** | Provisions and operates local `tenants`, `branches`, `tenant_subscriptions`, and `tenant_memberships`. |
| **Clinical Workforce & Patient Records** | **DENTRA V2 (WS1)** | Governs branch-level staff assignments, dentist PRC credentials, schedules, appointments, EMR, and billing records under strict tenant isolation. |

---

## 2. Core Business Invariant

> **When an Xoftware X organization holds an authorized Clinic X subscription or approved legacy grandfathered contract, the authoritative organization owner must be able to access and initialize their DENTRA clinic via Central SSO without creating a second independent identity, registering a separate local password, or requiring an invitation from a clinic administrator who does not exist yet.**

- **Fail-Closed Verification:** Creating a checkout session is never proof of entitlement. Provisioning occurs strictly when Xoftware X asserts an authorized commercial state (`active`, `trial`, or `past_due` within grace period) via a cryptographically signed server-to-server assertion or verified webhook.
- **Strict Privilege Segregation:** Bootstrapped organization owners receive tenant-level `org_owner` membership (`users.role = 'admin'`, `tenant_memberships.role = 'org_owner'`, `staff_category = 'clinic_owner'`) and **never** receive `is_platform_operator = true` or `super_admin` privileges.

---

## 3. Server-to-Server Entitlement Assertion Protocol

### 3.1 Request (DENTRA → Xoftware X)
- **Endpoint:** `GET /api/v1/satellite/entitlements/assert?organization_uuid={org_uuid}`
- **Authentication Headers:**
  - `X-Satellite-Deployment: {deployment_uuid}`
  - `X-Satellite-Timestamp: {unix_timestamp}`
  - `X-Satellite-Nonce: {random_32_char_nonce}`
  - `X-Satellite-Signature: {base64_ed25519_detached_signature}`
- **Canonical Signing Payload:**
  ```text
  GET
  /api/v1/satellite/entitlements/assert?organization_uuid={org_uuid}
  {timestamp}
  {nonce}
  e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
  ```
  *(Note: The trailing line is `hash('sha256', '')` for empty GET bodies, matching Central's `AuthenticateSatelliteM2M` verifier).*

### 3.2 Response & JWS Validation (Xoftware X → DENTRA)
- Central returns HTTP 200 with a signed EdDSA JWS (`data.token`).
- DENTRA's `CentralEntitlementClient` validates the JWS via `XoftwareJwtValidator` against Central's JWKS public key:
  - `iss`: Central issuer URL (`https://staging.xoftwarex.com`)
  - `aud`: `satellite:{deployment_uuid}`
  - `token_use`: `entitlement_assertion`
  - `x_organization_uuid`: Must match requested `{org_uuid}`
  - `x_ent.is_authorized`: `true`
  - `x_ent.commercial_status`: `active` | `trial` | `past_due`
  - `x_ent.plan_code`: `clinic-starter` | `clinic-pro` | `clinic-enterprise`

---

## 4. Provisioning & Access Flows

1. **Webhook Push (`POST /api/v1/webhooks/xoftware`):**
   - On `tenant.provisioned` or `subscription.created` / `subscription.updated`, if the `tenant` does not yet exist locally for `xoftware_org_id`, `WebhookController` idempotently creates the `Tenant` and synchronizes `TenantSubscription`.
2. **JIT OAuth Callback Bootstrap (`GET /auth/xoftware-callback`):**
   - If an authenticated user carries `role = owner` (or `org_owner`) for an organization in their verified OIDC `organizations` claim, and no local `Tenant` exists yet (or the owner's `TenantMembership` is not yet linked), `XoftwareOAuthController::resolveTenantAndRole()` invokes `CentralEntitlementClient::assertEntitlements($orgUuid)` and `TenantProvisioningService::provisionFromCentralAssertion()` inside a database transaction.
3. **CLI Reconciliation (`php artisan tenants:reconcile-central`):**
   - Supports on-demand or scheduled reconciliation by querying Central's entitlement assertion endpoint and provisioning/updating the local tenant, subscription, and owner membership.

