# Gate Runtime Remediation Architecture
**Status:** DRAFT — Awaiting Human Review Before Locking  
**Audit Source:** Gemini Pro High Independent Audit — 🔴 FAIL  
**Scope:** Two critical findings only. No other runtime changes.

---

## 1. Background: What the Audit Found

The runtime v6 implementation correctly built:
- Transactional outbox with durable claim leases (`sse_events`)
- `NotificationDelivery` schema: `pending → processing → sent/failed_retryable/failed_terminal`
- `scopeClaimable()` on the model (correctly handles expired leases)
- `handleDeliveryResult()` and `triggerChannelFallback()` in `ReminderEngineService`
- `markSent()`, `markFailedRetryable()`, `markFailedTerminal()` on the model

**What was entirely missing:**
1. **No worker** exists to claim `pending` delivery rows and execute the external provider calls.
2. **`push_subscriptions` has no `tenant_id`**, creating a cross-tenant device exposure risk.

This document defines the remediation architecture for both findings.

---

## 2. Finding 1 — Missing Delivery Execution Worker

### 2.1 The Problem

The delivery lifecycle was designed but not executed. The state machine exists:

```
pending → [WORKER MISSING] → sent / failed_retryable / failed_terminal
```

### 2.2 The Crash Boundary Problem

The audit correctly identified the critical constraint: a database `UNIQUE(idempotency_key)` **cannot guarantee exactly-once delivery to an external provider**.

The dangerous sequence is:

```
DB = processing (lease held)
        ↓
HTTP call to SMS/Messenger/Email provider
        ↓
Provider ACCEPTS the message (HTTP 200)
        ↓
Worker crashes BEFORE updating DB to 'sent'
        ↓
Lease expires → another worker picks it up
        ↓
HTTP call to provider AGAIN
        ↓
Patient receives TWO messages
```

### 2.3 Delivery Guarantee Model

The implementation must explicitly adopt and document this delivery model:

- **Database processing:** Exactly-once ownership transition via atomic claim token.
- **Provider delivery:** At-least-once unless the provider supports idempotency.
- **Provider-supported idempotency:** Duplicate-safe retry achieved by passing the delivery's stable `idempotency_key` directly to the provider (if supported).
- **`provider_message_id`:** Records the resulting provider reference. It is NOT the idempotency mechanism itself.

### 2.4 New Schema Requirements

The existing `notification_deliveries` table must gain two new columns:

```sql
ALTER TABLE notification_deliveries
    ADD COLUMN claim_token VARCHAR(64) NULL AFTER status,
    ADD COLUMN provider_message_id VARCHAR(255) NULL
        COMMENT 'External provider message reference ID. Recorded after successful handoff.';
```

This ensures we use the exact same durable ownership model locked for the SSE outbox.

### 2.5 New Migration

Create `2026_01_01_000023_add_claim_and_provider_fields_to_notification_deliveries_table.php`.

### 2.6 The Delivery Worker Architecture

#### A. Command: `clinic:process-deliveries`

A new long-running command, analogous to `realtime:relay-outbox`, with `--once`, `--batch`, and `--lease` options.

#### B. Atomic Claiming Strategy & Ownership Token

Must use a raw `UPDATE ... LIMIT` query to claim rows atomically with an opaque token:

```sql
UPDATE notification_deliveries
SET status = 'processing',
    claim_token = ?,
    processing_started_at = NOW(),
    lease_expires_at = NOW() + INTERVAL ? SECOND
WHERE status IN ('pending', 'failed_retryable')
   OR (status = 'processing' AND lease_expires_at < NOW())
ORDER BY id ASC
LIMIT ?
```

Then read back only the rows matching `claim_token = ?`.
**Crucially, every worker state mutation (markSent, markFailed) must verify `WHERE id = ? AND claim_token = ?`.** If Worker A's lease expires and Worker B takes over (new claim token), Worker A's late completion will fail safely and won't overwrite Worker B's state.

#### C. Channel Provider Abstraction Contract

The worker must resolve the provider from the delivery's `channel` field using a `ChannelProviderInterface`. We need a real provider abstraction contract, not fake implementations that silently report success.

```php
interface ChannelProviderInterface {
    public function send(NotificationDelivery $delivery): ProviderResult;
}
```

The `ProviderResult` must clearly define the outcome:
- `success(string $providerMessageId)`
- `retryable_failure(string $reason)`
- `terminal_failure(string $reason)`

Supported channels at this stage (`messenger`, `sms`, `email`, `push`) must implement this contract with **stub implementations** that simulate these three outcomes for testing. The real HTTP provider logic is a Gate 3 concern.

#### D. Idempotency Handling on Retry

1. **Provider Supports Idempotency:** The worker passes the existing `notification_deliveries.idempotency_key` to the `ChannelProviderInterface`. If the provider supports idempotency headers (e.g., Stripe, Twilio in some APIs), it will deduplicate on its end and return success safely.
2. **Provider Does Not Support Idempotency:** The worker calls the provider. If the crash happened after a previous success, the patient receives a duplicate. The provider returns a new `provider_message_id` which the worker persists. The audit trail explicitly records ambiguity/duplicates.

#### E. Attempt Limits & Terminal Failure

Attempt limits are defined by how many attempts have already started.
- `MAX_ATTEMPTS = 3` (configurable via config)
- Semantics:
  - `attempt_count = 0` → Perform attempt #1 (sets count to 1)
  - `attempt_count = 1` → Perform attempt #2 (sets count to 2)
  - `attempt_count = 2` → Perform attempt #3 (sets count to 3)
  - `attempt_count = 3` → Terminal / no new attempt. Call `ReminderEngineService::triggerChannelFallback()`.

#### F. Channel Fallback Integration

The worker calls the existing `ReminderEngineService::triggerChannelFallback(NotificationDelivery $delivery)`. The worker must NOT re-implement fallback logic. It delegates.

#### G. Tenant/Recipient Authorization & Invalidation

Before executing any delivery:
1. Verify `notification_deliveries.tenant_id` matches the resolved context.
2. Verify the `reminder_instance` is not in `cancelled` or `invalidated` status.
3. If the instance has been invalidated since the delivery was created: mark delivery `failed_terminal` with reason `'reminder_invalidated'`. Do not send.

#### H. PHI Prohibition

Queue job payloads must contain **IDs only** — no patient names, appointment details, phone numbers, or message content. The worker resolves all sensitive data at execution time from the database.

---

## 3. Finding 2 — `push_subscriptions` Tenant Isolation

### 3.1 The Problem

The identity architecture confirms:
- `users` is a **global table** with no `tenant_id`.
- A single `user_id` can belong to **multiple tenants** via `tenant_memberships`.
- `push_subscriptions` is currently scoped to `user_id` only.

This means: if User A belongs to Tenant 1 and Tenant 2, a push subscription registered while using Tenant 1's context is silently accessible when sending notifications in Tenant 2's context.

### 3.2 Required Schema Change

Add `tenant_id` to `push_subscriptions`:

```sql
ALTER TABLE push_subscriptions
    ADD COLUMN tenant_id BIGINT UNSIGNED NOT NULL
        AFTER id,
    ADD CONSTRAINT fk_push_sub_tenant
        FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE;
```

Also update the unique/index strategy:
- Replace `idx_user_status` index with `idx_tenant_user_status` on `(tenant_id, user_id, status)`.
- Consider a `UNIQUE(tenant_id, user_id, endpoint)` constraint to prevent duplicate subscriptions per device per tenant.

New migration: `2026_01_01_000024_add_tenant_id_to_push_subscriptions_table.php`.

### 3.3 Model & Service Changes

Every read, update, revoke, and delivery operation against `push_subscriptions` must be scoped to `tenant_id`:

- `PushSubscription` model: add a `scopeForTenant(Builder $query, int $tenantId)` scope.
- `NotificationOrchestratorService::dispatchPush()`: must be corrected to:
  ```php
  PushSubscription::where('tenant_id', $tenantId)
      ->whereIn('user_id', $userIds)
      ->where('status', 'active')
      ->get();
  ```

### 3.4 Subscription Registration

The registration endpoint (Gate 3 concern, but the schema must be correct now) must capture the **active tenant context** at the moment of registration, binding the device to that tenant explicitly. A user registering a PWA device while on Tenant 1 must not have that device receive Tenant 2 notifications.

---

## 4. Scope Enforcement

This remediation is **strictly limited** to:

| Item | Included |
|---|---|
| `ProcessDeliveriesCommand` (new artisan command) | ✅ |
| `ProcessDeliveriesWorker`/Service (claiming, delegation, crash recovery) | ✅ |
| `ChannelProviderInterface`, `ProviderResult`, and stub implementations | ✅ |
| `claim_token` and `provider_message_id` migration | ✅ |
| `tenant_id` on `push_subscriptions` migration | ✅ |
| `PushSubscription` model scope updates (registration/revoke/delivery bounds) | ✅ |
| `NotificationOrchestratorService::dispatchPush()` tenant fix | ✅ |
| Updated tests for the above | ✅ |
| Implementing real SMS/Email/Messenger/Push HTTP calls | ❌ Gate 3+ |
| Any Appointment, Patient, or Gate 3 domain logic | ❌ Out of scope |
| Changes to `ReminderEngineService` fallback logic | ❌ Already implemented correctly |
| Changes to SSE, outbox, or any other runtime component | ❌ Correct, no changes needed |

---

## 5. Test Requirements

The remediation implementation must add tests proving:

1. **Claiming atomicity & ownership** — two concurrent workers cannot claim the same delivery row, and late completion by a worker with an expired claim token fails safely.
2. **Crash recovery** — a delivery stuck in `processing` with an expired lease is reclaimable.
3. **Provider-supported idempotency loop** — verify the worker passes `idempotency_key` down to the provider abstraction correctly.
4. **Tenant isolation** — `dispatchPush()` does not return subscriptions belonging to a different tenant, and revocation logic is strictly tenant-bound.
5. **Invalidation enforcement** — a delivery whose reminder_instance is `invalidated` or `cancelled` is not dispatched to the provider.
6. **Terminal fallback & attempts** — after exactly 3 attempts (count=3), `triggerChannelFallback()` is called.

---

## 6. Gate Status After Remediation

| Gate | Target Status |
|---|---|
| Runtime Architecture v6 | 🔒 LOCKED (unchanged) |
| Runtime Remediation Architecture | 🔒 LOCKED (after human review) |
| Remediation Implementation (Flash) | ⏳ Not started |
| Gemini Pro Re-audit | ⏳ Not started |
| Gate 3 | 🚫 BLOCKED |
