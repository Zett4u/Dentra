# XOFTWARE CLINIC — CROSS-CUTTING RUNTIME ARCHITECTURE
## Real-Time, Async, PWA, Queue, Worker & Offline Architecture

**Gate:** Cross-Cutting Runtime (Pre-Phase 3 Gate)
**Status:** DRAFT v6 — AWAITING HUMAN REVIEW
**Produced by:** Antigravity (Architecture role — acting as Claude Sonnet 4.6 High per human directive)
**Date:** 2026-10-04
**Based on:**
- Gate 0 Architecture: LOCKED, Human Approval APPROVED
- Gate 1 Foundation: APPROVED, Independently Audited, Commit `03cc66b`
- Gate 2 Architecture: LOCKED v6, Human Approval APPROVED
- Gate 2 Phase 1 (Migrations/Models): APPROVED
- Gate 2 Phase 2 (Core Services): APPROVED
**Runtime Stack Contract:** Laravel 11 / React / MySQL 8.4 / InnoDB / Redis
**Canonical Authority Rule:** MySQL is the authoritative business state. Redis is cache, queue infrastructure, and transient coordination — **never the business source of truth.**

---

## 0. SCOPE OF THIS DOCUMENT

This architecture governs **all cross-cutting runtime concerns** that span every Gate from Gate 3 onward. It is separate from domain-specific architecture documents because these concerns apply uniformly to:

- Appointments (Gate 3)
- Queue + Visits (Gate 4)
- Clinical Records (Gate 5)
- Billing (Gate 6)
- Communications (Gate 7)
- OIDC Auth (Gate 8)

### What This Document Covers

| Area | Decision Level |
|---|---|
| Delivery Classification & Orchestration Layer | Full design |
| Explicit Persistence (In-App + Push Subscriptions) | Full design |
| SSE (Server-Sent Events) realtime delivery | Full design |
| Transactional Outbox Pattern + Leases | Full design |
| PWA (Progressive Web App) manifest + service worker | Full design |
| Web Push / OS Notifications | Full design |
| Interactive Reminder Workflow (Confirm/Reschedule) | Full design |
| Redis roles, namespacing, data categories | Full design |
| Laravel Queue + Worker configuration | Full design |
| Scheduler / Cron jobs | Full design |
| Retry, Idempotency, and Durable Delivery | Full design |
| SSE Reconnect + Missed-Event Reconciliation | Full design |
| Tenant/Branch/Role Realtime Isolation | Full design |
| Subscription/Entitlement Realtime Updates | Full design |

---

## 1. ARCHITECTURE DECISION RECORD — ADR-RUNTIME-001: REST + SSE ONLY (NO REVERB)

**Decision:** REST + SSE is adopted as the exclusive communication architecture. Laravel Reverb (WebSocket) is completely removed from the architecture.
**Rationale:** Client → Server mutations use standard REST. Server → Client realtime updates use SSE. This fulfills all requirements (including future messaging) without the complexity of a WebSocket daemon.

---

## 2. ARCHITECTURE DECISION RECORD — ADR-RUNTIME-002: DEDICATED SSE RUNTIME

**Decision:** Laravel Octane (Swoole/FrankenPHP) is selected as the canonical SSE runtime.
**Rationale:** Standard PHP-FPM workers MUST NOT hold long-lived SSE connections, as this causes worker exhaustion. A dedicated Octane runtime behind Nginx strictly handles the `/api/v1/sse` route while staying entirely within the Laravel ecosystem.

---

## 3. NOTIFICATION & REMINDER ORCHESTRATION

To prevent duplicate noise and domain entanglement (e.g., domains manually calling `sendEmail()` or `sendPush()`), the architecture introduces a central **Orchestration Layer**.

### 3.1 Three Distinct Delivery Classes

There are exactly three delivery destinations in the architecture. They are functionally distinct and must not be conflated:

| Delivery Class | Destination | Transport | Persistence Contract |
|---|---|---|---|
| **In-App Notification** | Clinic PWA UI (Staff/Doctor) | MySQL → Outbox → SSE | `notifications` table |
| **Push Notification** | Browser/OS (Staff/Doctor) | Web Push Provider | `push_subscriptions` table |
| **External Reminder** | Patient | Messenger / SMS / Email | `reminder_instances` / `notification_deliveries` |

**SSE vs Web Push Distinction:**
- **SSE:** Delivers realtime signals to a currently connected/open PWA browser tab.
- **Web Push:** Delivers OS-level notifications to the user even when the PWA is closed/in the background. They are complementary, not competing.

### 3.2 In-App Notifications Persistence Contract

SSE is **NOT** the notification source of truth. The durable notification history lives in MySQL.

```sql
CREATE TABLE notifications (
    id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id      BIGINT UNSIGNED NOT NULL,
    user_id        BIGINT UNSIGNED NOT NULL,
    type           VARCHAR(100) NOT NULL,
    reference_type VARCHAR(100) NULL,      -- e.g., 'appointment'
    reference_id   BIGINT UNSIGNED NULL,   -- e.g., 892
    data           JSON NOT NULL,
    read_at        DATETIME NULL,
    created_at     DATETIME NOT NULL,
    INDEX idx_user_read (user_id, read_at)
) ENGINE=InnoDB;
```

**Flow:** Domain Event → Orchestrator → `notifications` INSERT → `sse_events` outbox → SSE signal → React invalidates and refetches notification history.

### 3.3 Web Push Subscriptions Contract

A single user can have multiple devices (Desktop Chrome, Android, iPad). The system cannot assume a 1:1 user-to-device mapping.

```sql
CREATE TABLE push_subscriptions (
    id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id        BIGINT UNSIGNED NOT NULL,
    device_name    VARCHAR(255) NULL,
    endpoint       TEXT NOT NULL,
    public_key     VARCHAR(255) NOT NULL,
    auth_token     VARCHAR(255) NOT NULL,
    status         ENUM('active', 'failing', 'revoked') NOT NULL DEFAULT 'active',
    last_seen_at   DATETIME NOT NULL,
    created_at     DATETIME NOT NULL,
    INDEX idx_user_status (user_id, status)
) ENGINE=InnoDB;
```

### 3.4 Push Policy Constraints

Web Push delivery MUST NOT rely on SSE connection presence (e.g., "Is the user offline?") as its authoritative rule, because a user might have a minimized browser on Desktop while expecting a push on their mobile device.

**Push Dispatch Policy:**
```text
Should Push be sent?
  = User Notification Preference
  + Active Device Subscription exists (`push_subscriptions`)
  + Tenant Policy
  + Entitlement limits
  + Quiet Hours / Do Not Disturb
  + Privacy Policy
```
*Note: Connection presence (SSE active) may be used as an optimization, but is NOT the authoritative rule.*

---

## 4. SSE ARCHITECTURE & TRANSACTIONAL OUTBOX

### 4.1 The Canonical Outbox Schema with Leases

To support safe multi-worker execution, the outbox utilizes explicit claim states.

```sql
CREATE TABLE sse_events (
    id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id          BIGINT UNSIGNED NOT NULL,
    branch_id          BIGINT UNSIGNED NULL,
    user_id            BIGINT UNSIGNED NULL,
    event_type         VARCHAR(100) NOT NULL,
    payload            JSON NOT NULL,
    created_at         DATETIME(3) NOT NULL,
    -- Claim / Lease State
    claimed_at         DATETIME(3) NULL,
    claim_token        VARCHAR(64) NULL,
    claim_expires_at   DATETIME(3) NULL,
    -- Resolution
    published_at       DATETIME(3) NULL,
    publish_attempts   INT NOT NULL DEFAULT 0,
    last_publish_error TEXT NULL,
    INDEX idx_sse_relay (published_at, claim_expires_at)
) ENGINE=InnoDB;
```

**Canonical Cursor Invariant:** `sse_events.id` is globally generated and monotonically increasing. It is NOT tenant-scoped. Tenant/branch authorization determines *visibility* during queries, not the event ID sequence.

### 4.2 Outbox Relay Locking & Recovery

The Outbox Relay Worker safely claims unpublished events using lease logic, allowing for concurrent worker execution without duplicate claims.

**Execution Flow:**
1. **Claim:** 
   ```sql
   UPDATE sse_events 
   SET claimed_at = NOW(), claim_token = ?, claim_expires_at = DATE_ADD(NOW(), INTERVAL 1 MINUTE)
   WHERE published_at IS NULL 
   AND (claimed_at IS NULL OR claim_expires_at < NOW())
   LIMIT 100;
   ```
2. **Read & Publish:** Read the claimed rows, publish them to Redis Streams outside the DB lock.
3. **Mark Published:** `UPDATE sse_events SET published_at = NOW() WHERE claim_token = ?`.

**AT-LEAST-ONCE Delivery:** If the worker crashes after publishing to Redis but before updating `published_at`, the lease expires and the event is re-claimed and re-published. Duplicate SSE events are harmless because the payload contains IDs only, triggering authoritative REST refetches.

### 4.3 Unidirectional Heartbeat

SSE is strictly Server → Client. The SSE runtime periodically sends an empty comment line (`: heartbeat\n\n`). **No client ACK is expected or required.**

---

## 5. SSE RECONCILIATION

When a client reconnects, it provides `Last-Event-ID = {sse_events.id}`.

### 5.1 Global Cursor vs Tenant Redis Streams

While `sse_events.id` is a global monotonically increasing ID, Redis streams (`sse:{tenant_id}:stream`) are tenant-scoped. Redis acts ONLY as an acceleration layer.

**Reconciliation Rule:** 
The server uses Redis to attempt a fast replay. If Redis cannot confidently reconstruct the requested cursor range for the authorized scope, the server MUST fall back to MySQL or force reconciliation.

### 5.2 Replay Protocol

```text
Client reconnects with Last-Event-ID
      │
      ├─► Query Redis tenant stream for events > Last-Event-ID
      │     ├── YES (Confident reconstruction) → Replay from Redis, switch to live
      │     │
      │     └── NO (Events expired, gap too large, or uncertainty)
      │           │
      │           └─► Query MySQL `sse_events` fallback (Max 200 events)
      │                 │
      │                 ├── Gap ≤ 200 → Replay from MySQL, switch to live stream
      │                 │
      │                 └── Gap > 200 → Send `reconciliation_required` event
```

When `reconciliation_required` is sent, the server bails out of replaying thousands of events. The React PWA invalidates its query cache and performs an authoritative REST refetch to sync state, then resumes live SSE.

---

## 6. EXTERNAL PATIENT REMINDERS (INTERACTIVE WORKFLOW)

An external patient reminder is an automated appointment communication and action workflow, fundamentally distinct from an internal staff notification.

### 6.1 Durable Reminder Instance Model & Versioning

To prevent duplicate reminders for the same logical event—even if that event is rescheduled—the architecture relies on **Appointment Versions** (or Occurrence IDs) combined with Reminder Rules.

```text
reminder_rules          (Tenant configuration: "Send 24h before appointment")
       ↓
reminder_instances      (Logical occurrence: "24h reminder for Appointment #892, Version 2")
       ↓
notification_deliveries (Execution attempts: "SMS sent via Gateway X")
```

**Uniqueness Invariant:** `UNIQUE(appointment_id, appointment_version, rule_id)`.
If Appointment #892 is rescheduled to a new day, its version increments. The engine safely evaluates and sends a new 24h reminder for the new version, avoiding infinite loops while cleanly handling rescheduling.

### 6.2 Interactive Action Links (Confirm / Reschedule)

Reminders contain actionable patient response actions. These actions must be universally resolvable regardless of the channel.

**Action Links MUST:**
- Use opaque, cryptographically signed, short-lived, single-purpose tokens stored server-side.
- Be single-use.
- Be firmly bound to the specific appointment and action.
- **NEVER** expose PHI or predictable appointment IDs in the URL.
- NEVER trust action parameters from the client; the server resolves the token, revalidates the appointment state, applies the business action, creates an audit event, and pushes an SSE update to the clinic UI.

### 6.3 Reminder Invalidation & Cancellation

Reminders must be invalidated to prevent patients from confirming stale data.
Invalidation MUST occur when:
- The appointment is cancelled or rescheduled.
- The reminder rule is disabled.
- The patient opts out of the communication channel.
- The token expiration is reached.

When an appointment is rescheduled, old action tokens instantly become invalid.

---

## 7. DURABLE DELIVERY & CHANNEL FALLBACK SEMANTICS

Redis is insufficient for critical delivery tracking. MySQL is the durable delivery authority.

### 7.1 Delivery State Machine

```sql
CREATE TABLE notification_deliveries (
    id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    reminder_instance_id  BIGINT UNSIGNED NULL, -- Links to the logical reminder (if external reminder)
    notification_id       BIGINT UNSIGNED NULL, -- Links to internal notification (if push)
    channel               ENUM('messenger', 'email', 'sms', 'push', 'webhook') NOT NULL,
    recipient_reference   VARCHAR(255) NOT NULL,
    idempotency_key       VARCHAR(64) NOT NULL,
    status                ENUM('pending', 'processing', 'sent', 'failed_retryable', 'failed_terminal') NOT NULL DEFAULT 'pending',
    -- Lease tracking for crash recovery
    processing_started_at DATETIME NULL,
    lease_expires_at      DATETIME NULL,
    attempt_count         INT NOT NULL DEFAULT 0,
    last_error            TEXT NULL,
    UNIQUE KEY uq_delivery_idempotency (idempotency_key)
) ENGINE=InnoDB;
```

Workers atomically claim deliveries using an `UPDATE ... WHERE status = 'pending' OR (status = 'processing' AND lease_expires_at < NOW())` pattern. If a worker crashes, the lease expires and the delivery is safely reclaimed.

### 7.2 Channel Fallback Semantics

A temporary failure must NOT immediately trigger a fallback channel.

**Required Behavior:**
1. **Primary Channel:** Messenger.
2. **Retryable Failure:** (e.g., timeout). Retry Messenger according to its backoff policy.
3. **Terminal Failure / Exhaustion:** The Messenger delivery is marked `failed_terminal`.
4. **Fallback Evaluated:** The Rule Engine evaluates the next channel (e.g., SMS) and creates a *separate* `notification_deliveries` record with a distinct idempotency key.

---

## 8. COMMUNICATION POLICY & ENTITLEMENT LAYERS

The orchestrator evaluates multiple constraints before dispatching a message:

```text
    Tenant Reminder Policy
  + Patient Communication Preferences (Consent/Opt-out)
  + Channel Configuration / Availability
  + Reminder Rule (e.g., 24h offset)
  + Effective Subscription Entitlement (e.g., can('reminders.messenger'))
  + Quiet Hours / Timezone Constraints
  = Final Channel Dispatch
```

Features and channels are guarded by capability checks, **not hardcoded plan names**.

---

## 9. PWA & OFFLINE ARCHITECTURE

The PWA service worker provides an offline shell, but **clinical writes are strictly online-required.**

| Action | Offline Allowed? | Behavior |
|---|---|---|
| View app shell / navigation | ✅ Yes | Served from cache |
| View subscription status | ✅ Yes | Cached locally (marked as offline) |
| Clinical records | ❌ No | Blocked; online-required |
| Patient editing | ❌ No | Blocked; online-required |
| Billing/payment | ❌ No | Blocked; online-required |
| Queue operations | ❌ No | Blocked; online-required |
| Appointment mutation | ❌ No | Blocked; online-required |

**PHI Cache Prohibition:** Patient PII, clinical notes, and billing history are NEVER stored in the service worker cache or IndexedDB.

---

## 10. REDIS ARCHITECTURE & TTL ENFORCEMENT

```text
MySQL (InnoDB)          →  Authoritative business state
Redis                   →  Cache, queue infrastructure, transient coordination
```

The 300-second retention for SSE event buffers (`sse:{tenant_id}:stream`) must be explicitly enforced via scheduled `EXPIRE` and `MAXLEN ~ 1000` on `XADD`.

---

## 11. QUEUE + WORKER & SCHEDULER ARCHITECTURE

1. **ID-Only Constructors:** Queue jobs accept IDs only (e.g., `appointment_id`, `reminder_instance_id`), never model instances or PHI strings.
2. **Scheduler as Dispatcher:** Scheduled tasks dispatch jobs to the queue; they do not process heavy data loops directly (e.g., `EvaluateReminders` runs every 15 mins).

---

## 12. TENANT / BRANCH / ROLE REALTIME ISOLATION

Event authorization happens **server-side** during the SSE stream evaluation. A client cannot simply specify a `tenant_id` to subscribe to.

```text
Tenant context resolved from session
 ↓
Branch memberships evaluated
 ↓
Role/capability evaluated
 ↓
Server streams ONLY authorized events
```

---

## 13. SUBSCRIPTION / ENTITLEMENT REALTIME UPDATES

Subscription changes rely on the exact same architecture, utilizing the outbox pattern to ensure guaranteed delivery to connected clients.

```text
Xoftware X
    ↓
Webhook POST to Clinic API
    ↓
Queue Job validates and updates MySQL (tenants table)
    ↓
Job writes to sse_events (Outbox)
    ↓
Outbox Relay -> Redis Streams
    ↓
Dedicated SSE Runtime (Octane) pushes `subscription.state_changed`
    ↓
React PWA invalidates cache -> fetches new REST access state -> re-renders UI
```

---

## 14. ARCHITECTURAL INVARIANTS (CROSS-CUTTING)

| # | Invariant |
|---|---|
| R-1 | **REST + SSE Only:** WebSockets/Reverb are explicitly prohibited. All realtime is server-push via SSE. |
| R-2 | **Dedicated SSE Runtime:** Laravel Octane is the mandated SSE runtime. PHP-FPM workers MUST NOT hold long-lived SSE connections. |
| R-3 | **Transactional Outbox:** MySQL is the durable event authority. SSE delivery is AT-LEAST-ONCE. Outbox relays use durable leases (`claimed_at`) rather than blocking DB locks. |
| R-4 | **Canonical Cursor:** `sse_events.id` is the globally monotonic event cursor. Redis is strictly a replay acceleration layer. |
| R-5 | **PHI-Free SSE:** SSE payloads contain IDs and metadata only. Never PHI. |
| R-6 | **Durable Idempotency:** Notification delivery tracking MUST use MySQL with strict atomic lease/claim states (`pending`, `processing`, `sent`, `failed`). |
| R-7 | **Interactive Reminders:** Reminders are an automated action workflow. Action links must use secure, single-use, opaque tokens. |
| R-8 | **Instance vs Delivery:** A `reminder_instance` represents the logical occurrence (unique by appointment version). A `notification_delivery` represents the execution attempt. |
| R-9 | **Fallback Semantics:** Fallbacks are only triggered on terminal failure or retry exhaustion, never on retryable temporary failures. |
| R-10 | **Entitlement Checks:** Features and communication channels are guarded by capability checks (e.g., `can('reminders.sms')`), not hardcoded plan names. |
| R-11 | **Orchestration Layer:** Domains emit events; a central Orchestration layer determines delivery to In-App, Push, or External Reminder destinations based on policy. |
| R-12 | **SSE vs Push Distinction:** SSE provides realtime signals to active sessions. Web Push provides OS-level alerts when the app is backgrounded. They are not interchangeable. |
| R-13 | **Privacy-Safe Push:** Web Push payloads MUST NOT contain PHI, clinical information, patient names, diagnoses, appointment details, or other sensitive medical information. They contain only a notification identifier/type. |

---

*Document Status: DRAFT v6 — AWAITING HUMAN REVIEW.*
*Next step: Human approves or requests changes → Architecture locked → Gemini 3.8 Flash implements → Gemini Pro audits.*
