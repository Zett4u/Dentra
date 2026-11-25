# DENTRA V2 — Module 2.4 Subscription & Entitlement Readiness (`BLK-STG-03`)

**Document ID:** `docs/testing/DENTRA_MODULE2_4_SUBSCRIPTION_ENTITLEMENT_READINESS.md`
**Phase:** Module 2.4 — Phase C (`BLK-STG-03`)
**Date:** `2026-11-25`
**Classification:** Local code & contract logic **VERIFIED PASS** | Live staging & Central (`staging.xoftwarex.com`) sync **NOT VERIFIED — REQUIRES EXTERNAL ACCESS**

---

## 1. Local Code & Contract Verification Inventory

Verified directly in repository source and PHPUnit runtime tests:

| Component | Source Inspected | Verified Behavior | Status |
|---|---|---|---|
| **Database Entitlement Resolver** | [`DatabaseEntitlementResolver.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Providers/DatabaseEntitlementResolver.php) | Fail-closed when unpaid/missing record (`14d` bounded trial -> `EXPIRED`); preserves `SUSPENDED` distinct from `EXPIRED`/`CANCELLED`; handles `grace_period_ends_at`; fails closed to `EXPIRED` when `last_synced_at > 14d` (`line 151-154`); memoizes only on safe GET/HEAD routed requests. | **VERIFIED** |
| **Effective Access & Plan Normalization** | [`TenantEffectiveAccess.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Models/TenantEffectiveAccess.php) | Normalizes `enterprise` / `pro` / `starter` / `trial` / `trial_expired`; explicitly denies `emr`, `clinic_billing`, `billing`, `queue` on `starter` plans (`lines 95-97`). | **VERIFIED** |
| **Pro EMR Plan Gate** | [`ClinicalPlanGate.php`](file:///home/zendrick/projects/Clinic/app/Domains/Clinical/Support/ClinicalPlanGate.php) | Enforces `403 PLAN_UPGRADE_REQUIRED` when plan is `clinic-starter` or missing `emr`, and `403 READ_ONLY_MODE` when subscription is read-only. | **VERIFIED** |
| **Central M2M Entitlement Assertion** | [`CentralEntitlementClient.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CentralEntitlementClient.php) | Signs requests with Ed25519 (`sodium_crypto_sign_detached`), validates RS256/JWKS JWS token (`satellite:{depUuid}`), denies `unpaid`/`pending_payment`/`incomplete`/`payment_failed`/`none`/`free`, never fabricates active status on error, caches cleanly up to 5 min / `valid_until`. | **VERIFIED** |
| **Webhook Ingestion & Version Ordering** | [`WebhookController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php) | Resolves tenant by `xoftware_org_id` -> `tenant_id` -> bound `external_subscription_id`; enforces Redis fast-path + durable MySQL idempotency + monotonic `subscription_version` ordering (10 version-ordering PHPUnit tests + 15 webhook security PHPUnit tests passed). | **VERIFIED** |
| **Capability & Role Resolver** | [`CapabilityResolverService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php) | Separates `CLINICAL_CAPABILITIES` (verified dentists in `team_based` mode) from `DELEGABLE_CAPABILITIES`; intersects subscription entitlements with membership role & overrides. | **VERIFIED** |

---

## 2. Three-Clinic QA Contract & Stale Date Audit (`SeedThreeClinicStagingCommand.php`)

Inspected [`SeedThreeClinicStagingCommand.php:98-243`](file:///home/zendrick/projects/Clinic/app/Console/Commands/SeedThreeClinicStagingCommand.php#L98-L243) and lines `343-364`, and verified `ThreeClinicAuthoritativeIntegrationTest` (**6/6 passed** locally):

| Scenario | Plan Code | Contract State | Feature Entitlements | Staging Concern / Open Item |
|---|---|---|---|---|
| **QA-CLINIC-A** | `clinic-pro` | `SubscriptionState::ACTIVE` | `appointments`, `clinic_billing`, `emr`, `patients` | Live `tenant_subscriptions.expires_at` / `last_synced_at` in staging may be stale if seeded `2026-11-06` (`+15d = 2026-11-21`). Must inspect live staging & sync via Central `staging.xoftwarex.com`. |
| **QA-CLINIC-B** | `clinic-pro` | `SubscriptionState::EXPIRED` (`expires_at = 2026-10-17`, `grace_period = 2026-10-31`) | `[]` | Intentionally read-only; verified to block mutations (`403`) while allowing reads & exports. |
| **QA-CLINIC-C** | `clinic-starter` | `SubscriptionState::ACTIVE` | `appointments`, `patients` | Starter plan blocks EMR/Clinical (`PLAN_UPGRADE_REQUIRED`) and Billing/Packages (`403`). Live expiry in staging must also be verified active via Central before UAT. |

---

## 3. External Live Checks Required Before Staging UAT (`WS1` / `WS2` Coordination)

- **Zero live/Xoftware X mutations executed in Module 2.4** (strictly prohibited by task scope).
- Before staging Owner UAT, authorized operators must:
  1. Read-only inspect `tenant_subscriptions` on `clinicstaging.xoftwarex.com` for `QA-CLINIC-A`, `QA-CLINIC-B`, and `QA-CLINIC-C`.
  2. Verify `QA-CLINIC-A` and `QA-CLINIC-C` active subscriptions in Central (`staging.xoftwarex.com`) and dispatch an authorized Central subscription renewal/sync webhook (`subscription.updated` / `reconcile`) if expired.
  3. Confirm `DENTRA_MODULES` / `CentralEntitlementClient` live JWKS + M2M assertion succeeds cleanly between staging DENTRA and staging Xoftware X.
