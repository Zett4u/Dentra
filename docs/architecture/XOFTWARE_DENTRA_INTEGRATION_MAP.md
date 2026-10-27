# Xoftware X ↔ DENTRA Integration Map

**Status:** DRAFT, awaiting approval. **[V]** verified · **[P]** proposed.

## 1. System context

```mermaid
flowchart TB
  subgraph XX[Xoftware X - Control Plane]
    ID[Identity OP<br/>OIDC, MFA, JWKS]
    ORG[Organizations + members]
    SUB[Subscriptions + Catalog]
    ENT[Entitlement authority<br/>signed assertions + leases]
    SAT[Satellite registry<br/>pairing, bootstrap grants]
    WH[Webhook outbox]
    BILL[SaaS billing<br/>Stripe/Xendit/Maya]
  end
  subgraph DT[DENTRA - Satellite]
    RP[OIDC RP]
    TEN[Tenants + Branches]
    MEM[Local memberships + RBAC]
    SYNC[Subscription sync + resolver]
    CLIN[Patients, scheduling, EDR,<br/>clinic billing, portal, AI Smile Studio]
  end
  ID -- code+PKCE, EdDSA ID token --> RP
  ENT -- M2M signed assertion --> SYNC
  WH -- signed webhook (hint) --> SYNC
  SAT -- bootstrap grant --> TEN
  RP --> MEM
  MEM --> CLIN
  SYNC --> CLIN
```

## 2. Responsibility matrix

| Function | Owner | Basis | Notes |
|---|---|---|---|
| Authenticate human, MFA, password reset, social login | **Xoftware** | **[V]** OIDC OP + TOTP | DENTRA never sees passwords or Google secrets |
| Stable global identity (`sub`) | **Xoftware** | **[V]** `usr_{uuid}` | Mapped locally in `external_identities` |
| Subscriber organization registry | **Xoftware** | **[V]** `Organization` | Link by `xoftware_org_uuid` **[P]** |
| Satellite pairing, trust, M2M credentials | **Xoftware** issues, DENTRA stores | **[V]** `SatelliteConnectionService` | |
| Plans, trial, billing, invoices, refunds (SaaS) | **Xoftware** | **[V]** | Never replicated to DENTRA |
| Subscription lifecycle + entitlement computation | **Xoftware** | **[V]** | DENTRA only enforces |
| Entitlement **enforcement** at request time | **DENTRA** | **[V]** `CapabilityResolverService`, `EnforceOperationalAccess` | Fed by verified mirror |
| Dental tenant data, branches | **DENTRA** | **[V]** | Xoftware has no branches |
| Tenant membership and role (`org_owner, admin, doctor, staff, patient`) | **DENTRA** | **[V]** `tenant_memberships` | Not derived from claims |
| Patient accounts (portal) | **DENTRA** | – | Patients are **not** Xoftware subscribers. Decision OD-PAT-1 (below) |
| Patients, appointments, treatment, EDR, imaging | **DENTRA** | | PHI stays in DENTRA, never sent to Xoftware |
| Clinic billing and payments (M5) | **DENTRA** | | Separate gateway credentials per tenant |
| AI Smile Studio | **DENTRA**, gated by entitlement feature `ai_smile_studio` **[P]** | | |
| Support access to tenant PHI | **DENTRA** (`TenantSupportAccessGrant`) | **[V]** | Xoftware support roles get **no implicit** DENTRA access |
| Audit | Both, separate stores, shared `X-Correlation-ID` | | |

**OD-PAT-1 (decision needed):** patients authenticate how? Recommended: **local patient accounts in DENTRA** (not Xoftware identities), so patient PHI and portal logins stay out of the SaaS control plane and the tenant's subscription seats do not apply to patients. Staff authenticate through Xoftware.

## 3. Interface contracts

| # | Direction | Interface | Auth | Status |
|---|---|---|---|---|
| I1 | Browser→DENTRA→X | OIDC code + PKCE; `/oauth/authorize`, `/oauth/token`, discovery, JWKS, userinfo | PKCE, client auth | **[V]** OP; DENTRA RP **[P]** |
| I2 | DENTRA→X | `GET /api/v1/satellite/entitlements/assert` | `AuthenticateSatelliteM2M` (EdDSA JWS bearer or Passport token) | **[V]** OP; client **[P]** |
| I3 | DENTRA→X | `GET .../entitlements/lease` | same | **[V]** |
| I4 | DENTRA→X | `POST .../heartbeat` | same | **[V]** route |
| I5 | X→DENTRA | `POST /api/v1/webhooks/xoftware` | `X-Xoftware-Signature` HMAC (+JWS) | Sender **[V]**; receiver must be rewritten **[P]** |
| I6 | X→DENTRA | Bootstrap grant (one-time, Ed25519) | signature + one-time consume | **[V]** issuer; consumer **[P]** |
| I7 | DENTRA→X | userinfo revalidation | Bearer access token | **[V]** |

Contract changes needed on the DENTRA side only. No Xoftware code change is requested except possibly the confirmations in `OIDC_INTEGRATION_DESIGN.md` §7.

## 4. Data ownership

| Data | System of record | DENTRA copy | Sync |
|---|---|---|---|
| User identity (`sub`, email, name) | Xoftware | minimal profile at first login | refreshed at login |
| Org identity (uuid, name, status) | Xoftware | `tenants.xoftware_org_uuid`, name | webhook-triggered refresh |
| Subscription / entitlements | Xoftware | verified mirror `tenant_subscriptions` | assertion pull + reconcile |
| Roles, branch access | DENTRA | – | – |
| Clinical + patient data | DENTRA | – | **never** exported to Xoftware |

## 5. Conflicts to resolve (from the audit)

1. Replace `XoftwareOAuthController` and `XoftwareJwtValidator` (protocol mismatch).
2. Remove duplicate `ExternalIdentityService`.
3. Rewrite webhook receiver for the real signature/header/payload scheme; reprocess failed events.
4. Remove client-supplied `tenant_id` and webhook-driven tenant creation.
5. Replace rolling-default-trial resolver by deny-by-default resolver.
6. Add `config/services.php` `xoftware_x` section with no fallbacks.

## 6. Dependencies and order

`Pairing/trust (I2,I3,I6 prerequisites)` → `OIDC RP (I1)` → `Tenant link + bootstrap (I6)` → `Entitlement sync (I2,I3)` → `Webhook receiver (I5)` → `Limit enforcement` → `Feature gating (portal, AI)`. Detailed tickets in `docs/planning/REFERENCE_INTEGRATION_BACKLOG.md`.

## 7. Security risks

| Risk | Mitigation |
|---|---|
| Token/claim trust confusion (identity ≠ entitlement) | Separate channels, tests TI-12, TI-20 |
| Org/tenant mix-up | Unique link, reject unmapped org, test TI-10 |
| Stale org membership claims (P2-01) | Local membership authoritative + revalidation |
| Webhook forgery/replay | Verify HMAC and timestamp; treat as hint; idempotent |
| Secrets in code | No fallbacks; boot validation; secret scanning in CI |
| Control-plane compromise | DENTRA still authorizes locally; assertion `aud` pinned to its deployment; no PHI to Xoftware |
| JWKS poisoning/unavailability | Pinned trust at pairing, fail closed |
