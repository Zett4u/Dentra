# DENTRA ↔ Xoftware X: Subscription and Entitlement Design

**Status:** DRAFT, awaiting approval. **[V]** verified in code · **[D]** documented only · **[P]** proposed.

> OIDC proves who the user is. It does **not** prove the clinic has paid. DENTRA must obtain entitlement from a separate, signed, server-to-server channel.

## 1. What Xoftware actually provides

| Capability | Mechanism | Evidence | Status |
|---|---|---|---|
| Subscription lifecycle | State machine `pending_payment, trial, active, past_due, suspended, scheduled_cancel, canceled, expired` | `SubscriptionService::ALLOWED_TRANSITIONS` | **[V]** |
| Guard against free activation | Paid plan → `active` requires verified paid invoice, resumption of paid period, or super-admin authority | `SubscriptionService::transition` L235-243 | **[V]** |
| Concurrency | Optimistic locking inside `DB::transaction` | `transition` | **[V]** |
| Time credits | `SubscriptionTimeCreditService` | file exists | **[V]** exists, not read |
| Entitlement snapshot | `EntitlementService::resolveForOrganization(org, bypassCache)` → `EntitlementSnapshot` {schema_version, organization_uuid, subscription_uuid, plan_code, plan_version, commercial_status, isAuthorized, authorizationReason, validFrom, validUntil, remainingDays, isExpired, products[] (features, limits), evaluatedAt, isLegacy, requiresReconciliation} | `Data/EntitlementSnapshot.php` | **[V]** |
| Cache safety | Redis `entitlements:org:{uuid}:snapshot`; stale cache rejected if `valid_until` passed; trial expiry re-evaluated | `EntitlementService` L34-98 | **[V]** |
| Feature/limit checks | `canUseFeature`, `evaluateLimit`, `resolveProduct`; limits support unlimited (`-1`/`is_unlimited`) | `EntitlementService` | **[V]** |
| User-facing API | `GET /api/v1/organizations/{uuid}/entitlements[/snapshot|/products...]` for authenticated org members | `EntitlementController`, `routes/api.php` L163-166 | **[V]** |
| **Satellite signed assertion** | `GET /api/v1/satellite/entitlements/assert` (M2M). Ed25519 JWT: `iss, sub=org_{uuid}, aud=satellite:{deployment_uuid}, jti, iat, nbf, exp=+300s, token_use=entitlement_assertion, x_organization_uuid, x_product_code, x_schema_version, x_contract_version, x_ent=snapshot` | `SatelliteConnectionService::issueSignedEntitlementAssertion`; `routes/api.php` L48-49 | **[V]** |
| **Offline lease** | `GET .../entitlements/lease`; separately signed, `token_use=offline_lease`, lifetime = min(requested ≤72 h default, time to `valid_until`); refuses unauthorized orgs | `issueSignedOfflineLease` | **[V]** |
| Heartbeat | `POST .../heartbeat` | route | **[V]** exists |
| Public keys | JWKS via `getPublicJwks()` | `SatelliteConnectionService` | **[V]** |
| Lifecycle webhooks | Outbound outbox; events include `subscription.activated`, `subscription.resumed`, `subscription.renewed`, `subscription.*` on transition; action map `suspend/resume/provision/update/deprovision` | `SubscriptionService` L327-335, L382; `Webhook/*` | **[V]** partial; full catalog **[D]** (`INTEGRATION-CONTRACT.md` §5) |
| Webhook auth | HMAC `t=<ts>,v<keyver>=<hmac(ts.body)>` + optional JWS header; delivery id `X-Xoftware-Delivery` | `DeliverWebhookJob` L78-129 | **[V]** (grep lines only) |
| Billing events from providers | Stripe/Xendit/Maya processors, `BillingEvent` idempotency, `lockForUpdate` | `BillingWebhookController::processWebhook` | **[V]** |
| Quotas | Product limits in snapshot. **No tenant "branch limit" concept verified** | – | Branch limit must be defined as a catalog limit **[P]** |

**Answer to the evaluation question:** the reference uses **signed entitlements (Ed25519 JWT) fetched by API, plus HMAC/JWS-signed webhooks as change notifications**. Token claims in the *OIDC ID token* carry **no** subscription data (verified: `OidcTokenService` includes only identity, `acr/amr`, and org memberships). Do not use OIDC claims for entitlement.

## 2. DENTRA today (verified)

- `EntitlementResolver::resolveForTenant(int $tenantId): EffectiveAccess` is the seam. Bound implementation is `MockSubscriptionProvider` (reads `tenant_subscriptions`; default TRIAL with rolling 14 days if no row). **[V]** binding in `AppServiceProvider` not re-verified.
- `CapabilityResolverService::can()` consumes `SubscriptionState` for write blocking, `patients.list` blocking at `EXPIRED/CANCELLED`, and `data.export` allowance.
- `EnforceOperationalAccess` blocks non-GET writes when `!allowsOperationalWrites()`, with export/renew/logout exceptions.
- `WebhookController` writes raw payload status into `tenant_subscriptions` (F7) and ignores failed-event retries (F6).

## 3. State mapping **[P]**

| Xoftware `commercial_status` | DENTRA `SubscriptionState` | Operational writes | Reads | Export |
|---|---|---|---|---|
| `trial` (not past `trial_ends_at`) | TRIAL | yes | yes | yes |
| `active` | ACTIVE | yes | yes | yes |
| `scheduled_cancel` (before period end) | ACTIVE | yes | yes | yes |
| `past_due` | GRACE_PERIOD | yes until grace end, then no | yes | yes |
| `suspended` | READ-ONLY (maps to EXPIRED semantics today) | **no** | yes | yes |
| `pending_payment` | not provisioned | no | no | no |
| `canceled`, `expired` | CANCELLED / EXPIRED | no | no (`patients.list` blocked) | yes |
| any unknown value | **deny** and raise alert | no | no | yes (admins) |

Notes: DENTRA enum was not read in full. If it lacks a state for `suspended` or `pending_payment`, add enum cases additively. Final policy per OD-SUB-2.

## 4. Proposed architecture **[P]**

```mermaid
flowchart LR
  X[Xoftware X<br/>Subscription + EntitlementService] -- signed assertion 300s --> A[DENTRA SubscriptionSyncService]
  X -- webhook subscription.* / entitlement.changed --> W[Webhook receiver<br/>HMAC verify + idempotent]
  W --> A
  A --> T[(tenant_subscriptions<br/>verified mirror)]
  T --> R[XoftwareEntitlementResolver<br/>implements EntitlementResolver]
  R --> C[CapabilityResolverService / EnforceOperationalAccess]
  J[Reconcile job every N min] --> A
```

1. **Pull is the source of truth.** `SubscriptionSyncService::refresh(tenant)` calls the M2M assertion endpoint, verifies signature against pinned/pairing-trusted JWKS, validates `iss`, `aud=satellite:{deployment}`, `exp`, `nbf`, `token_use`, `x_organization_uuid == tenant.xoftware_org_uuid`, `x_contract_version`, `jti` single-use, then stores the verified snapshot in `tenant_subscriptions`.
2. **Webhooks are hints.** A valid webhook only schedules `refresh(tenant)`; DENTRA does **not** copy status from the webhook body. This removes F7 (raw status writes, out-of-order events) and keeps one verified path.
3. **Reconcile job** refreshes every active tenant on a schedule and on login/switch when snapshot older than TTL.
4. **Resolver:** `XoftwareEntitlementResolver::resolveForTenant()` reads only the local verified mirror (no network on hot path), returning `EffectiveAccess`. Rules:
   - mirror older than `max_staleness` → apply bounded offline lease if present, else degrade to read-only, never to "full access";
   - no mirror row → **not entitled** (replaces rolling default trial; OD-SUB-1);
   - `valid_until` is evaluated at request time, not only at sync time.
5. **Offline lease:** store the signed lease (`token_use=offline_lease`), honor until `exp`, never beyond `valid_until`.
6. **Idempotency:** `processed_webhook_events` keyed by Xoftware delivery id; duplicate returns 200 only when the stored status is `processed`; `failed`/stale `processing` is **re-processed** (fixes F6).
7. **Limits:** plan limits (users, branches, storage, AI Smile Studio flag) come from `x_ent.products[product=clinic].limits/features`. DENTRA enforces them in the domain layer (e.g. refuse `Branch` create when limit reached) with tenant row lock to avoid races.

## 5. Entitlement keys needed from the catalog **[P]**

Product code `clinic` (the reference uses `x_product_code` default `'clinic'`). Features/limits to define in Xoftware catalog: `max_branches`, `max_staff_users`, `max_active_patients` (optional), `patient_portal`, `ai_smile_studio`, `online_payments`, `data_export`. These do not exist today **[V: none found in DENTRA; catalog content in Xoftware DB not inspected]**.

## 6. Separation from DENTRA clinic billing

| | Xoftware SaaS billing | DENTRA clinic billing (M5) |
|---|---|---|
| Payer | Clinic organization | Patient |
| Payee | Xoftware | Clinic |
| Objects | Plan, Subscription, Invoice (`Domains/Billing`) | Treatment charge, invoice, partial payment, installment |
| Gateways | Platform Stripe/Xendit/Maya configs | Tenant's own provider config (`tenant_provider_configs/credentials`) |
| Tables | `XX: subscriptions, invoices, payments` | `DT:` billing tables (to be built in M5) |

Rules: no shared tables, no shared gateway credentials, no cross-DB queries. DENTRA reads only the **entitlement snapshot**; it never sees Xoftware invoices (the `invoices` API is org-owner scoped for humans, not for the satellite).

## 7. Suspension / reactivation behavior

Driven entirely by the next verified snapshot: suspension arrives by webhook → forced refresh → `commercial_status=suspended` → mirror updated → capability checks degrade. Reactivation is symmetric. Webhook loss is covered by the reconcile job and TTL.

## 8. Open points

1. OD-SUB-1, OD-SUB-2 (see audit §8).
2. Confirm DENTRA is registered as a `SatelliteDeployment` with pairing and M2M credentials; none exists today.
3. Confirm the final webhook payload schema (audit D2) by reading `DeliverWebhookJob` and the reference `WebhookReceiver` in full before coding the receiver.
4. Pinned trust: store Xoftware JWKS at pairing; on `kid` miss, refresh through the paired channel only.
