# WS1-020: DENTRA V2 Real-Time Subscription Synchronization Implementation Report

**Document Reference:** `docs/WS1-020-REALTIME-SUBSCRIPTION-INTEGRATION-IMPLEMENTATION.md`  
**Workstream:** WS1 — DENTRA V2 / Clinic X  
**Integration Partner:** WS2 — Xoftware X (Authoritative Central Control Plane)  
**Primary Repository:** `/home/zendrick/projects/Clinic`  
**Integration Branch:** `feat/ws1-020-realtime-subscription-sync`  
**Committed SHA:** `ed6cc3b` (merged & deployed on staging at `ad9ed9ba`)  
**Staging Host:** `https://clinicstaging.xoftwarex.com`  
**Status:** IMPLEMENTED, TESTED & VERIFIED ON STAGING  

---

## 1. Executive Summary

This engineering task fulfills **Directive WS1-020**, establishing seamless, sub-second real-time subscription synchronization between **Xoftware X Central** (authoritative commercial control plane) and **DENTRA V2** (practice management satellite).

Prior to this implementation, subscription updates from Central were safely persisted in MySQL, but were disconnected from DENTRA's real-time streaming infrastructure:
1. `WebhookController` mutated `tenant_subscriptions` but did not register events in the `sse_events` transactional outbox.
2. `SseStreamController` only dispatched heartbeats in its daemon loop, failing to stream new database/Redis events to active browser sessions without client reconnection.
3. The frontend lacked a continuous real-time hook to subscribe to `/api/v1/sse` and trigger non-disruptive Inertia partial reloads.

With WS1-020, every signed Central CloudEvent propagates through a strictly ordered pipeline:
$$\text{Central Mutation} \xrightarrow{\text{Signed Webhook}} \text{DENTRA Webhook Gate} \xrightarrow{\text{DB Tx + Outbox}} \text{Redis Stream} \xrightarrow{\text{SSE Streaming}} \text{Browser Realtime Hook} \xrightarrow{\text{Inertia Reload (< 2s)}}$$

---

## 2. Architecture & Data Flow

```
+-----------------------------------------------------------------------------------------+
|                                    XOFTWARE X CENTRAL                                   |
|  - Commercial Authority: SubscriptionOverrideService / SubscriptionService              |
|  - Transactional Outbox: DeliverWebhookJob (Dual HMAC-SHA256 + Ed25519 signatures)       |
+--------------------------------------------+--------------------------------------------+
                                             |
                  POST /api/v1/webhooks/xoftware (CloudEvents v1.0)
                                             |
                                             v
+-----------------------------------------------------------------------------------------+
|                                      DENTRA V2                                          |
|                                                                                         |
|  1. Inbound Webhook Security Gate (ValidateWebhookSecurity)                             |
|     - Max 300s timestamp drift guard                                                    |
|     - Dual cryptographic verification: HMAC-SHA256 (`t=...,v1=...`) / Ed25519 JWS       |
|     - Verified issuer (`xoftware_x` / authoritative URL)                                |
|                                                                                         |
|  2. Replay Defense & Durable Idempotency (WebhookController)                            |
|     - Fast path: Redis replay filter (`checkRedisReplayFilter`)                         |
|     - Authoritative path: MySQL `processed_webhook_events` claim (`claimDurableWebhook`)|
|                                                                                         |
|  3. Monotonic Version Ordering & Pessimistic Locks                                      |
|     - Locks: `Tenant::lockForUpdate()`, `TenantSubscription::lockForUpdate()`           |
|     - Gate: `v_incoming > v_current` (stale/equal versions safely acknowledged)         |
|     - Fail-Closed: Unresolvable tenant returns HTTP 422                                 |
|                                                                                         |
|  4. Transactional Outbox Integration                                                   |
|     - `TenantSubscription` updated inside atomic MySQL transaction                      |
|     - `OutboxRelayService::record()` writes `subscription.updated` to `sse_events`      |
|     - `DB::afterCommit`: Immediate `RedisStreamService::publish()` to Redis stream       |
|                                                                                         |
|  5. SSE Streaming Engine (GET /api/v1/sse)                                               |
|     - StreamedResponse with `retry: 1500`, initial heartbeat & reconnection replay      |
|     - Active streaming loop (500ms tick) checks for new events via cursor               |
|     - 25s bounded lifecycle triggers graceful browser reconnection                      |
|                                                                                         |
|  6. Frontend Real-Time Client (`useClinicRealtime.ts` mounted in `AppShellLayout.tsx`)   |
|     - Native EventSource listening to `/api/v1/sse`                                     |
|     - Detects `subscription.updated`, verifies version advancement                      |
|     - Triggers Inertia partial reload: `['effectiveAccess', 'navigation', ...]`         |
|     - Displays non-disruptive feedback banner                                           |
+-----------------------------------------------------------------------------------------+
```

---

## 3. Modified & Created Artifacts

| Component | Path | Purpose |
| :--- | :--- | :--- |
| **Contracts** | `app/Domains/Subscription/Contracts/EffectiveAccess.php` | Added `getVersion(): ?int` to the contract |
| **Domain Model** | `app/Domains/Subscription/Models/TenantEffectiveAccess.php` | Implemented version storage and getter |
| **Entitlement Resolver** | `app/Domains/Subscription/Providers/DatabaseEntitlementResolver.php` | Passes `subscription_version` to effective access projection |
| **Navigation Model** | `app/Domains/Navigation/Services/NavigationCapabilityModel.php` | Exposes `version` in shared `effectiveAccess` Inertia props |
| **Webhook Controller** | `app/Http/Controllers/Api/V1/WebhookController.php` | Integrated transactional outbox, monotonic gates, 422 unresolved tenant handling, and structured response |
| **SSE Stream Controller** | `app/Http/Controllers/Api/V1/SseStreamController.php` | Implemented live stream loop, 25s bounded lifecycle, `retry: 1500`, test mode buffer compatibility |
| **Routes** | `routes/api.php` | Bound `web` middleware group to `GET /api/v1/sse` for browser cookie session auth |
| **TypeScript Types** | `resources/js/types/inertia.ts` | Added `version?: number` to `EffectiveAccessProjection` |
| **Frontend Hook** | `resources/js/hooks/useClinicRealtime.ts` | EventSource consumer, version evaluation, Inertia partial reload trigger, alert banner state |
| **Shell Layout** | `resources/js/Components/ui/AppShellLayout.tsx` | Mounted `useClinicRealtime` hook, added real-time alert banner rendering |
| **Test Suite** | `tests/Feature/Subscription/RealtimeSubscriptionSyncTest.php` | Comprehensive feature tests for version ordering, outbox generation, replay, suspension, and reactivation |

---

## 4. Invariant Verification

1. **Monotonic Version Ordering:** Stale or replayed lower versions cannot overwrite newer state. Verified by automated tests and live staging injection.
2. **Transactional Outbox Durability:** An SSE event is recorded if and only if the MySQL transaction updating `tenant_subscriptions` successfully commits.
3. **PHI-Free Streaming:** SSE event payloads contain only metadata (`subscription_state`, `plan_code`, `version`, `quotas`, `allows_write`, `is_read_only`), with zero patient or clinical data.
4. **Clinical Data Integrity:** Expiration or suspension blocks new operational writes (`allows_write = false`) while strictly preserving medical records in read-only mode (`is_read_only = true`).
5. **No Full Page Reload:** Client state synchronization updates Inertia props (`effectiveAccess`, `navigation`, `capabilities`, `tenant`) without reloading DOM assets or disrupting user form inputs.
