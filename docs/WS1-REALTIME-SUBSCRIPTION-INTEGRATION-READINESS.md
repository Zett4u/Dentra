# WS1 — Real-Time Subscription Synchronization Integration Readiness Report

**Workstream:** WS1 — DENTRA V2  
**Target Counterpart:** WS2 — Xoftware X Central Platform  
**Specification Reference:** `XOFTWARE-X-INT-CONTRACT-v2.1-independent` & `WS1-WS2-CLINIC-SUBSCRIPTION-TO-OWNER-ACCESS-CONTRACT`  
**Current Date:** 2026-11-15  
**Readiness Status:** ARCHITECTURAL AUDIT & READINESS PREPARATION COMPLETE (ZERO SOURCE MUTATIONS PENDING WS2 CONTRACT FINALIZATION)  

---

## 1. Executive Summary & Objective

Xoftware X (Central) is currently implementing an authoritative, versioned Server-Sent Events (SSE) and signed subscription-event architecture to broadcast commercial lifecycle changes (activations, plan upgrades, seat changes, grace periods, suspensions, and expirations) to connected satellite deployments.

This document prepares DENTRA V2 (WS1) to seamlessly ingest versioned subscription events, persist them with durable idempotency, update local capability caches, and broadcast clinic-scoped SSE updates to connected practice clients in real time.

In strict compliance with governance rules:
- **Zero code, migration, or staging modifications** are made during this readiness phase.
- Existing Central pairing keys, cryptographic trust, OIDC SSO authority, and tenant identity mappings are fully preserved.
- Existing clinical EMR records, appointment workflows, Doctor Command Center (DCC), walk-in reception, billing ledgers, and branch structures remain completely untouched.

---

## 2. DENTRA V2 Existing Architecture & Reusable Assets

An inspection of DENTRA's existing codebase reveals that approximately **85% of the required real-time subscription infrastructure already exists** and can be reused directly without modifying clinic workflows.

### 2.1 Existing Ingestion & Security Infrastructure
- **`WebhookController` (`app/Http/Controllers/Api/V1/WebhookController.php`):**
  - **CloudEvents v1.0 Compliance:** Natively accepts both CloudEvents v1.0 envelopes (`specversion`, `id`, `type`, `time`, `data`) and legacy flat payloads.
  - **Durable MySQL Idempotency:** Implements a two-tier claim mechanism via `claimDurableWebhook()` against the `processed_webhook_events` table (`claimed_at`, `status: claimed/processed/failed`, unique index on `webhook_id`).
  - **Redis Replay Filter:** Fast-path cache filter (`WebhookSecurityService::checkRedisReplayFilter()`) to drop rapid duplicate deliveries with immediate HTTP 200 responses.
  - **Pessimistic Row Locking:** Acquires exclusive `lockForUpdate()` on `Tenant` and `TenantSubscription` rows inside a database transaction to prevent concurrent race conditions.
  - **Monotonic Version Governance:** Automatically validates incoming versions against `TenantSubscription::subscription_version`. Discards stale or retrograde versions (`$incomingVersion <= (int) $existingSub->subscription_version`).
  - **Anti-Bypass & Subscription Identity:** Enforces strict matching between incoming `subscription_uuid` and the tenant's established `external_subscription_id`.

- **`WebhookSecurityService` & `ValidateWebhookSecurity` Middleware:**
  - **Multi-Algorithm Signature Verification:** Supports dual cryptographic verification:
    1. RFC 7515 Compact JWS signed by Central Ed25519 private key (`X-Signature-Ed25519` / `X-Xoftware-JWS-Signature`).
    2. HMAC-SHA256 with timestamped payloads (`X-Webhook-Signature: t={timestamp},v1={hash}`).
  - **Timestamp Anti-Drift Guard:** Enforces `MAX_TIMESTAMP_DRIFT_SECONDS = 300` (5 minutes) to prevent replay attacks.
  - **Authoritative Issuer Validation:** Validates `X-Webhook-Issuer` against Central's authoritative identity (`xoftware_x`).

### 2.2 Existing Subscription State & Entitlement Engine
- **`TenantSubscription` Model (`app/Models/TenantSubscription.php`):**
  - Schema stores: `tenant_id`, `plan_code`, `status`, `effective_from`, `expires_at`, `grace_period_ends_at`, `entitlements`, `subscription_version`, `external_subscription_id`, and `last_synced_at`.
  - **Automatic Cache Invalidation:** `booted()` model observer automatically calls `CapabilityResolver::invalidateTenant($sub->tenant_id)` upon `saved` and `deleted` events.
- **`SubscriptionState` Enum (`app/Domains/Subscription/Enums/SubscriptionState.php`):**
  - Defines authoritative states: `TRIAL`, `ACTIVE`, `EXPIRING`, `GRACE_PERIOD`, `EXPIRED`, `SUSPENDED`, `CANCELLED`.
  - Enforces operational write boundaries (`allowsOperationalWrites()`), read-only modes (`isReadOnlyMode()`), and data export guarantees (`allowsDataExport()`).
- **`EnforceOperationalAccess` Middleware (`app/Http/Middleware/EnforceOperationalAccess.php`):**
  - Automatically intercepts non-whitelisted HTTP write operations (POST, PUT, PATCH, DELETE) when a subscription enters `EXPIRED`, `SUSPENDED`, or `CANCELLED` status, returning HTTP 403 `SUBSCRIPTION_EXPIRED_READ_ONLY`.
  - Whitelists cryptographic data export and authenticated logout.

### 2.3 Existing SSE & Outbox Infrastructure
- **`OutboxRelayService` (`app/Domains/Realtime/Services/OutboxRelayService.php`):**
  - Provides `record(tenantId, eventType, payload, branchId, userId)` to atomically write events to the `sse_events` outbox within a database transaction.
  - Generates unique claim tokens, manages leases, and publishes batches to Redis Streams outside DB transactions.
- **`SseReconciliationService` (`app/Domains/Realtime/Services/SseReconciliationService.php`):**
  - Reconciles missed events across client reconnections using `Last-Event-ID`.
  - Reads from Redis stream (fast path) with fallback to MySQL `sse_events` (durable path).
  - Triggers `reconciliation_required` if the event gap exceeds buffer limit (200 events).
- **`SseStreamController` (`app/Http/Controllers/Api/V1/SseStreamController.php`):**
  - Streamed response endpoint at `GET /api/v1/sse` configured with `text/event-stream`, `X-Accel-Buffering: no`, and periodic heartbeats.

---

## 3. Xoftware X (Central) Event Contract Analysis

Inspection of Xoftware X in read-only mode (`docs/schemas/v1/subscription-lifecycle-event.schema.json` and `app/Domains/Webhook/Jobs/DeliverWebhookJob.php`) confirms the authoritative event contract:

```json
{
  "specversion": "1.0",
  "id": "evt_9c12b7a4-8f43-4c91-b328-98f623e10091",
  "type": "com.xoftware.subscription.updated",
  "source": "https://staging.xoftwarex.com",
  "time": "2026-11-15T01:30:00.000000Z",
  "datacontenttype": "application/json",
  "data": {
    "organization_uuid": "cb7e4da2-5666-43b6-b35f-a0a47abea835",
    "subscription_uuid": "sub_4109f83a-8402-4011-9a71-667788990011",
    "product_code": "clinic-pro",
    "status": "active",
    "version": 7,
    "effective_until": "2026-12-29T23:59:59Z",
    "grace_period_ends_at": null,
    "capabilities": [
      "emr",
      "odontogram",
      "clinic_billing",
      "multi_branch",
      "staff_governance"
    ],
    "quotas": {
      "max_users": 15,
      "max_doctors": 5,
      "max_branches": 5
    }
  }
}
```

### 3.1 Contract Observations:
1. **Event Type Names:** Central emits `com.xoftware.subscription.*` (as well as shorthand `subscription.*`):
   - `subscription.created`
   - `subscription.updated`
   - `subscription.suspended`
   - `subscription.expired`
   - `subscription.cancelled`
2. **Monotonic Versioning:** `data.version` increments strictly monotonically for every commercial mutation (plan change, quota increase, payment renewal, suspension).
3. **Payload Sanitization:** The event contains zero PHI; it strictly conveys commercial licensing and entitlement parameters.
4. **Delivery Headers:** Central supplies dual signature headers:
   - `X-Webhook-ID`: Unique delivery attempt UUID.
   - `X-Webhook-Timestamp`: Unix epoch timestamp.
   - `X-Webhook-Signature`: `t={time},v1={hmac}` (HMAC-SHA256).
   - `X-Signature-Ed25519` / `X-Xoftware-JWS-Signature`: Asymmetric Libsodium Ed25519 compact token.
   - `X-Webhook-Issuer`: Central issuer URL.

---

## 4. Required WS1 Implementation Changes

To bridge incoming Central subscription events with live DENTRA browser sessions, the following targeted changes will be implemented upon contract finalization:

### 4.1 Backend Services
1. **Outbox Event Generation in `WebhookController`:**
   - In `WebhookController::processBusinessEvent()`, immediately after updating `TenantSubscription`, record a clinic-scoped event to `OutboxRelayService`:
     ```php
     app(OutboxRelayService::class)->record(
         tenantId: $tenantId,
         eventType: 'subscription.updated',
         payload: [
             'subscription_state' => $state->value,
             'plan_code' => $planCode,
             'version' => $finalVersion,
             'expires_at' => $expiresAt ? Carbon::parse($expiresAt)->toIso8601String() : null,
             'grace_period_ends_at' => $graceEndsAt ? Carbon::parse($graceEndsAt)->toIso8601String() : null,
             'quotas' => [
                 'max_users' => $entitlements['max_users'] ?? null,
                 'max_doctors' => $entitlements['max_doctors'] ?? null,
                 'max_branches' => $entitlements['max_branches'] ?? null,
             ],
             'allows_write' => $state->allowsOperationalWrites(),
             'is_read_only' => $state->isReadOnlyMode(),
             'updated_at' => now()->toIso8601String(),
         ],
         branchId: null, // Applies clinic-wide across all branches
         userId: null    // Broadcast to all active tenant members
     );
     ```
2. **Live Event Stream Emission in `SseStreamController`:**
   - Currently, `SseStreamController::stream()` reconciles missed events upon connection, but during the active loop (`usleep(500000)`), it only transmits heartbeats.
   - Add active stream subscription: Poll Redis Stream (or `sse_events` using cursor) during the active connection loop to push new `subscription.updated` events immediately to open browser connections.
3. **Structured Webhook Acknowledgment:**
   - Standardize HTTP 200 response payload:
     ```json
     {
       "status": "processed",
       "webhook_id": "evt_9c12b7a4-8f43-4c91-b328-98f623e10091",
       "event_type": "com.xoftware.subscription.updated",
       "tenant_id": 6,
       "persisted_version": 7,
       "acknowledged_at": "2026-11-15T01:30:00.125Z"
     }
     ```

### 4.2 Database Considerations
- The `tenant_subscriptions` table already contains all required columns: `subscription_version`, `status`, `plan_code`, `expires_at`, `grace_period_ends_at`, `entitlements`, `last_synced_at`, `external_subscription_id`.
- The `sse_events` table already contains `tenant_id`, `branch_id`, `event_type`, `payload`, `created_at`, `published_at`.
- **Recommended Index Optimization:** Verify compound index on `sse_events(tenant_id, id)` to optimize fallback replay queries during client reconnections.
- Zero breaking migration changes required.

### 4.3 SSE Protocol & Client Reconnection
- **Event Name:** `subscription.updated`
- **Scope:** Tenant-level (`branch_id = null`). Delivered to all authenticated sessions associated with `tenant_id`.
- **Reconnection Handling:**
  - Client sends `Last-Event-ID` header upon reconnect.
  - If gap ≤ 200 events: Server replays missed events in chronological order.
  - If gap > 200 events: Server emits `event: reconciliation_required`, prompting the frontend to reload authoritative Inertia props.
- **Failover / Degradation:** If SSE connection terminates or returns HTTP 503 (capacity reached), client falls back to bounded jittered polling (every 60 seconds).

### 4.4 RBAC & Authorization Invariants
- **Operational Write Lock:** When status changes to `expired`, `suspended`, or `cancelled`:
  - `EnforceOperationalAccess` immediately blocks all mutations across DCC, reception, patient editing, and appointments with HTTP 403 `SUBSCRIPTION_EXPIRED_READ_ONLY`.
  - Cryptographic data export remains authorized.
- **Practitioner Boundary Preserved:** An administrative subscription upgrade/downgrade **never** alters doctor clinical credentials. Signing SOAP charts, prescriptions, and odontogram procedures strictly requires verified `DentistProfile` standing.
- **Zero-PHI Guarantee:** The SSE payload contains only commercial plan metadata, quotas, version, and status flags. No patient records or sensitive workforce data are broadcast.

### 4.5 Frontend (React / Inertia) Experience
- **Global SSE Listener Hook (`useClinicRealtime`):**
  - Located in `resources/js/hooks/useClinicRealtime.ts` (or mounted inside `AppShellLayout.tsx`).
  - Subscribes to `/api/v1/sse` using native `EventSource`.
  - On `subscription.updated` event:
    - Compares `event.version` with `page.props.navigation.effective_access.version`.
    - If incoming version is newer:
      - Triggers `router.reload({ only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant'] })`.
      - Displays non-intrusive enterprise notification toast (e.g., *"Subscription plan updated to Clinic Professional (Seats: 15, Doctors: 5)"*).
      - If state transitions to `grace_period` or `expired`, updates top-level warning banner immediately without disrupting current form inputs or consultation notes.

---

## 5. Existing Code to Reuse (Zero Workflow Disruption)

| Existing Component | File Path | Reused Functionality |
| :--- | :--- | :--- |
| **`WebhookSecurityService`** | `app/Services/Webhook/WebhookSecurityService.php` | Signature verification (HMAC & Ed25519), timestamp drift (300s), replay detection. |
| **`ValidateWebhookSecurity`** | `app/Http/Middleware/ValidateWebhookSecurity.php` | Header validation, key ID resolution, issuer verification. |
| **`ProcessedWebhookEvent`** | `app/Models/ProcessedWebhookEvent.php` | Durable MySQL idempotency claim and status tracking. |
| **`TenantSubscription`** | `app/Models/TenantSubscription.php` | Subscription attributes, version storage, automatic `invalidateTenant()` cache purge. |
| **`SubscriptionState`** | `app/Domains/Subscription/Enums/SubscriptionState.php` | Authoritative state enum, write access rules, export rules. |
| **`EnforceOperationalAccess`**| `app/Http/Middleware/EnforceOperationalAccess.php` | Immediate route-level write blocking on non-operational subscription states. |
| **`OutboxRelayService`** | `app/Domains/Realtime/Services/OutboxRelayService.php` | Transactional outbox event insertion and Redis stream publishing. |
| **`SseReconciliationService`**| `app/Domains/Realtime/Services/SseReconciliationService.php` | Replay filtering, gap detection, Last-Event-ID catch-up. |
| **`CentralEntitlementClient`** | `app/Domains/Subscription/Services/CentralEntitlementClient.php` | Signed M2M assertion fallback and offline capability checks. |

---

## 6. Central Trust & Identity Preservation

- **Zero Secret Invalidation:** The active `SatellitePairingTrust` record in DENTRA and `SatelliteDeployment` in Central remain active. No re-pairing is needed.
- **Sovereign Keystore:** The satellite private key (`satellite_private_key_ciphertext`) and Central public key remain untouched.
- **Central Identity Authority Boundary:** Passwords, user profiles, MFA credentials, and password recovery links remain authoritatively governed by Xoftware X. DENTRA does not store raw passwords or issue Central password reset links.

---

## 7. Cross-System Dependencies & Sequencing Matrix

```
+--------------------------------------------------------------------------------+
| STEP 1: WS2 (Central) Finalizes Versioned Subscription Event Contract           |
| - Emits CloudEvents v1.0 with monotonic version integer                        |
| - Dispatches signed payload to DENTRA staging endpoint                         |
+--------------------------------------------------------------------------------+
                                       |
                                       v
+--------------------------------------------------------------------------------+
| STEP 2: WS1 Implements Receiver & Outbox Dispatch (Isolated Branch)            |
| - Connects WebhookController to OutboxRelayService                             |
| - Adds active streaming tick to SseStreamController                            |
| - Builds useClinicRealtime frontend hook in AppShellLayout                     |
+--------------------------------------------------------------------------------+
                                       |
                                       v
+--------------------------------------------------------------------------------+
| STEP 3: Automated Integration Tests                                            |
| - PHPUnit test suite: CloudEvents ingestion, idempotency, version rejection   |
| - Outbox dispatch & SSE streaming payload assertion                            |
+--------------------------------------------------------------------------------+
                                       |
                                       v
+--------------------------------------------------------------------------------+
| STEP 4: Live Staging Cross-System Verification                                 |
| - Central changes Zen subscription plan / seats                                |
| - Webhook delivery verified in Dokploy logs (HTTP 200)                         |
| - Active browser on clinicstaging.xoftwarex.com updates reactively (<2s)       |
+--------------------------------------------------------------------------------+
```

---

## 8. Acceptance Test Plan

### 8.1 Automated Backend & Unit Tests (`tests/Feature/Subscription/`)
1. **`test_accepts_valid_cloudevents_v1_subscription_event`:**
   - Sends valid CloudEvents v1.0 payload with Ed25519 signature.
   - Asserts HTTP 200 with `status: "processed"`.
   - Asserts `TenantSubscription` updated with new plan, version, quotas, and expiration.
   - Asserts `sse_events` outbox contains corresponding `subscription.updated` record.
2. **`test_rejects_duplicate_delivery_idempotently`:**
   - Sends the same `id` twice.
   - Asserts second call returns HTTP 200 with `status: "acknowledged"` without mutating database or dispatching duplicate outbox event.
3. **`test_rejects_stale_or_lower_subscription_version`:**
   - Current subscription version is `7`. Incoming event has version `6`.
   - Asserts event is skipped with warning log and database remains at version `7`.
4. **`test_immediate_write_blocking_on_subscription_suspension`:**
   - Incoming event sets status to `suspended`.
   - Verifies subsequent clinical POST/PATCH requests return HTTP 403 `SUBSCRIPTION_EXPIRED_READ_ONLY`.
   - Verifies data export remains accessible.
5. **`test_sse_reconnection_reconciliation`:**
   - Connects to `/api/v1/sse` with `Last-Event-ID`.
   - Asserts missed `subscription.updated` event is replayed in the stream.

### 8.2 End-to-End Live Staging Acceptance Criteria
- **Scenario 1 (Plan Upgrade):** Central updates Zen organization from `clinic-pro` to `clinic-enterprise` (seats: 30, doctors: 10). Active browser on `/app/admin` receives SSE event and updates breadcrumb quota badge dynamically.
- **Scenario 2 (Grace Period Warning):** Central sets billing status to `past_due`. Active browser receives SSE event and displays grace period banner without disrupting active patient charting.
- **Scenario 3 (Reconnection Catch-Up):** Network tab throttled/disconnected during Central event dispatch. Upon reconnection, browser sends `Last-Event-ID` and catches up without full page reload.

---

## 9. Conclusion & Readiness Sign-Off

WS1 is fully prepared for real-time subscription synchronization. All required interfaces, security layers, database structures, and streaming foundations are documented and mapped to existing components.

Implementation of the receiver bridge and frontend hook will proceed on an isolated branch immediately once WS2 delivers its finalized versioned event schema.
