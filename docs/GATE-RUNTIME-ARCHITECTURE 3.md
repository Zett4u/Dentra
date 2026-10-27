# XOFTWARE CLINIC — CROSS-CUTTING RUNTIME ARCHITECTURE
## Real-Time, Async, PWA, Queue, Worker & Offline Architecture

**Gate:** Cross-Cutting Runtime (Pre-Phase 3 Gate)
**Status:** DRAFT v3 — AWAITING HUMAN REVIEW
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
| SSE (Server-Sent Events) realtime delivery | Full design |
| Transactional Outbox Pattern | Full design |
| PWA (Progressive Web App) manifest + service worker | Full design |
| Redis roles, namespacing, data categories | Full design |
| Laravel Queue + Worker configuration | Full design |
| Scheduler / Cron jobs | Full design |
| Background Email, SMS, Webhooks, Data Exports | Full design |
| Generic Automated Reminder Engine | Full design |
| Retry + Durable Delivery Records (MySQL) | Full design |
| Failed Job Handling | Full design |
| SSE Reconnect + Missed-Event Reconciliation | Full design |
| Tenant/Branch/Role Realtime Isolation | Full design |
| PWA Online/Offline Behavior | Full design |
| Subscription/Entitlement Realtime Updates | Full design |

---

## 1. ARCHITECTURE DECISION RECORD — ADR-RUNTIME-001: REST + SSE ONLY (NO REVERB)

### 1.1 Context

Gate 0 Architecture (Part 12) specified **Laravel Reverb (WebSocket)** as the realtime technology. However, for a clinic management system, the interaction model is predominantly client-driven actions (REST) and server-driven notifications (Realtime). 

### 1.2 Decision

**REST + SSE is adopted as the exclusive communication architecture.** Laravel Reverb (WebSocket) is **completely removed** from the architecture.

**Rationale:**
1. **Simplicity:** SSE works over standard HTTP/2. We eliminate the need for a dedicated WebSocket daemon (Reverb).
2. **Sufficiency:** Even for "bidirectional" features like staff chat consoles or internal messaging, the architecture will use:
   - Client → Server: standard REST POST (`POST /api/v1/messages`)
   - Server → Client: SSE push notification
   This achieves realtime bidirectional communication without the transport complexity of WebSockets.
3. **Reconciliation:** SSE has native `Last-Event-ID` recovery protocols.

### 1.3 Gate 0 Impact

Gate 9 (Realtime + WebSocket) is redefined: The WebSocket/Reverb requirement is dropped. All realtime capabilities (Queue updates, Notifications, Chat) are fulfilled via the SSE architecture defined in this document.

---

## 2. ARCHITECTURE DECISION RECORD — ADR-RUNTIME-002: DEDICATED SSE RUNTIME

### 2.1 Context

Standard PHP-FPM workers MUST NOT be used for long-lived SSE connections. If every connected browser occupies a PHP-FPM worker, normal API requests will be starved, leading to a denial of service. The architecture requires a Dedicated SSE Runtime behind Nginx specifically for the `/api/v1/sse` route.

### 2.2 Options Evaluated

- **Option A: Laravel Octane (Swoole or FrankenPHP)**
  - Pros: Native Laravel compatibility, shares the same codebase, high performance for long-lived connections.
  - Cons: Requires installing an Octane server dependency.
- **Option B: Dedicated Node.js / Go Microservice**
  - Pros: Very lightweight, excellent at holding thousands of idle connections.
  - Cons: Splits the codebase, requires duplicating the auth/tenant resolution logic, complicates deployment.
- **Option C: Standard PHP-FPM (Rejected)**
  - Cons: Exhausts worker pools, causes catastrophic failure at scale.

### 2.3 Decision

**Laravel Octane is selected as the canonical SSE runtime.** 

```text
Nginx
 ├── /api → PHP-FPM (Standard Laravel HTTP workers)
 │
 └── /api/v1/sse → Laravel Octane (Dedicated SSE Runtime for long-lived connections)
```

By leveraging Octane, Xoftware Clinic stays entirely within the Laravel ecosystem, sharing the exact same models, capabilities, and authorization logic, while safely offloading long-lived connections away from PHP-FPM.

---

## 3. SSE ARCHITECTURE & TRANSACTIONAL OUTBOX

### 3.1 The Transactional Outbox Pattern

MySQL and Redis are separate systems; dual-writes (COMMIT + XADD) are not atomic and will eventually lead to lost events. The architecture mandates the **Transactional Outbox Pattern**:

```text
Business transaction (e.g., AppointmentService)
       │
       ├── 1. Write business data (appointments table)
       │
       └── 2. Write outbox event (sse_events table)
              │
           COMMIT (Atomic MySQL Transaction)
              │
              ▼
       Outbox Relay Worker (Background process)
              │
              ├── Safely claims unpublished events
              ├── Pushes to Redis Streams buffer
              └── Marks events as published_at
              │
              ▼
       Dedicated SSE Runtime (Octane)
              │
              └── Streams to React PWA
```

### 3.2 Outbox Relay Recovery Semantics

To ensure events are published reliably, the Outbox Relay uses a safe claiming pattern:

```sql
SELECT id, payload FROM sse_events
WHERE published_at IS NULL
ORDER BY id ASC
LIMIT 100
FOR UPDATE SKIP LOCKED;
```

**Crash Behavior & At-Least-Once Delivery:**
1. **MySQL commit occurs before relay:** The event waits in `sse_events` until the relay worker claims it.
2. **Redis publish succeeds but MySQL `published_at` update fails (Relay crash):** The transaction rolls back. Another relay worker will claim the event and publish it to Redis again.
3. **Redis is unavailable:** The relay worker fails gracefully and retries. Events pile up safely in MySQL.
4. **Relay worker crashes during processing:** The `FOR UPDATE SKIP LOCKED` lease is released upon connection drop; another worker takes over.

Because of Scenario 2, **SSE delivery semantics are strictly AT-LEAST-ONCE.**
Duplicate SSE events are **harmless** because SSE events are signals only, and the client refetches authoritative state from REST.

### 3.3 Canonical Event Cursor

The single, canonical cursor for all SSE events is `sse_events.id` (MySQL `BIGINT UNSIGNED AUTO_INCREMENT`).

**CRITICAL INVARIANT:** `sse_events.id` is **globally generated and monotonically increasing**, not tenant-scoped. 

- Redis stream IDs (`1733234567890-0`) are ignored by the client.
- The SSE payload uses `id: {sse_events.id}`.
- Reconnection and reconciliation use `Last-Event-ID: {sse_events.id}`.

Visibility is scoped by tenant/branch/user during the query, not by the ID sequence. For example, a tenant's visible events might be IDs `101, 105, 110`.

### 3.4 SSE Event Format and Privacy

All SSE events follow this format:

```text
id: 1012
event: queue.updated
data: {"type":"queue.updated","id":"892","tenant_id":"1","branch_id":"3","ts":"2026-10-04T14:00:00Z"}
```

**CRITICAL RULES:**
- `data` contains **IDs and metadata only**.
- **NEVER** include PHI, clinical data, financial data, or patient names in SSE payloads.
- The SSE event is merely a signal.

### 3.5 Unidirectional Heartbeat

SSE is strictly Server → Client. 
- The SSE runtime periodically sends an empty comment line (`: heartbeat\n\n`) to prevent load balancers from dropping idle connections.
- **No client ACK is expected or required.**
- Connection failure is detected natively by the browser's `EventSource`, which will automatically attempt to reconnect with the `Last-Event-ID`.

---

## 4. SSE RECONCILIATION

When a client reconnects (e.g., waking from sleep, mobile background), it provides `Last-Event-ID`.

### 4.1 Reconciliation Protocol

```text
Client reconnects
      │
      └─► Last-Event-ID = 105
            │
            ├─► Dedicated SSE Runtime (Octane)
            │
            ├─► Redis Streams buffer contains events 106+?
            │     ├── YES → Replay from Redis, then switch to live stream
            │     │
            │     └── NO (Events expired or gap too large)
            │           │
            │           └─► Query MySQL `sse_events` fallback
            │                 │   SELECT * FROM sse_events 
            │                 │   WHERE id > 105 AND tenant_id = ?
            │                 │   AND (branch_id IN (...) OR user_id = ?)
            │                 │   LIMIT 200
            │                 │
            │                 ├── Returned < 200 rows → Replay from MySQL, then switch to live stream
            │                 │
            │                 └── Returned 200 rows (Gap is too large / Unbounded)
            │                       │
            │                       └─► Send `reconciliation_required` event to client
            │                       └─► React PWA invalidates cache and performs authoritative REST refetch
            │                       └─► Live SSE stream resumes normally
```

This ensures the server is never forced to replay an unbounded number of events, protecting database resources.

---

## 5. DURABLE DELIVERY & IDEMPOTENCY (MYSQL AUTHORITY)

Redis is insufficient for critical delivery tracking (Email, SMS, Webhooks, Messenger) because a worker crash after Redis confirmation but before external API dispatch results in permanently lost messages. 

### 5.1 Durable Delivery State Machine

MySQL is the durable idempotency and delivery authority.

```sql
CREATE TABLE notification_deliveries (
    id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id             BIGINT UNSIGNED NOT NULL,
    event_id              BIGINT UNSIGNED NULL,
    channel               ENUM('email', 'sms', 'webhook', 'messenger') NOT NULL,
    recipient_reference   VARCHAR(255) NOT NULL,
    idempotency_key       VARCHAR(64) NOT NULL,
    status                ENUM('pending', 'processing', 'sent', 'failed_retryable', 'failed_terminal') NOT NULL DEFAULT 'pending',
    provider_message_id   VARCHAR(255) NULL,
    processing_started_at DATETIME NULL,
    lease_expires_at      DATETIME NULL,
    attempt_count         INT NOT NULL DEFAULT 0,
    last_error            TEXT NULL,
    sent_at               DATETIME NULL,
    UNIQUE KEY uq_tenant_idempotency (tenant_id, idempotency_key),
    CONSTRAINT fk_notification_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
```

### 5.2 Atomic Claim and Reclaim Semantics

1. **Queue Dispatch:** The system inserts a `pending` record into `notification_deliveries`. If a duplicate `idempotency_key` is encountered, the job is ignored.
2. **Worker Claim:** The worker atomically claims the delivery:
   ```sql
   UPDATE notification_deliveries 
   SET status = 'processing', processing_started_at = NOW(), lease_expires_at = DATE_ADD(NOW(), INTERVAL 5 MINUTE), attempt_count = attempt_count + 1
   WHERE id = ? AND (status = 'pending' OR (status = 'processing' AND lease_expires_at < NOW()) OR status = 'failed_retryable')
   ```
3. **Execution:** Worker calls the external API.
4. **Resolution:**
   - **Success:** Status updated to `sent`.
   - **Failure:** Status updated to `failed_retryable` or `failed_terminal`, depending on error type.
5. **Crash Recovery:** If a worker dies while `processing`, the `lease_expires_at` timer will eventually lapse. Another worker (or a cleanup scheduler job) will safely reclaim the delivery and attempt it again.

---

## 6. GENERIC AUTOMATED REMINDER ENGINE

The system utilizes a generic Automated Reminder Engine for all patient communications, replacing hardcoded notification endpoints.

### 6.1 Reminder Lifecycle

```text
Appointment / Follow-up / Trigger Event
                ↓
       Reminder Scheduler
                ↓
       Reminder Rule Engine (Tenant Configuration)
                ↓
       Channel Selection
       ┌────────┼─────────┐
       ↓        ↓         ↓
   Messenger   SMS      Email
       │        │         │
       └────────┼─────────┘
                ↓
       Durable Delivery (notification_deliveries)
                ↓
          Delivery Status
```

### 6.2 Channel Independence and Fallbacks

Reminders are channel-configurable by the tenant. Code MUST NOT hardcode `sendSms()` or `sendEmail()`. Instead, a generic `Reminder` is dispatched.

**Fallback Example:**
If a tenant configures Messenger as the primary channel and SMS as a fallback:
1. `MessengerJob` is dispatched.
2. If Messenger delivery fails (`failed_retryable` / `failed_terminal`), the Rule Engine evaluates fallbacks.
3. An `SmsJob` is subsequently queued with a new idempotency key linked to the same reminder context.

### 6.3 Messenger vs SSE

- **Messenger (Generic):** A first-class external delivery channel used to communicate with the patient (e.g., Facebook Messenger, WhatsApp, Line — implementation details deferred to Gate 7).
- **SSE:** Strictly used for server-to-browser realtime UI updates for internal clinic staff and doctors.

**Rule:** These are completely different mechanisms. Messenger delivers business notifications to patients; SSE delivers application state changes to internal staff.

---

## 7. PWA ARCHITECTURE

### 7.1 Offline-by-Default means Read-Only Shell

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

## 8. REDIS ARCHITECTURE

```text
MySQL (InnoDB)          →  Authoritative business state
Redis                   →  Cache, queue infrastructure, transient coordination
```

### 8.1 Redis Data Categories

| Category | Key Prefix | TTL | Purpose |
|---|---|---|---|
| Queue jobs | `queues:` | Until processed | Laravel queue backend |
| SSE event buffer | `sse:{tenant_id}:stream` | 300s + MAXLEN | Transient delivery buffer for outbox |
| Rate limit counters | `ratelimit:{key}` | Sliding window | API rate limiting |
| Distributed locks | `lock:{resource}` | 30s | Concurrency protection |

---

## 9. QUEUE + WORKER ARCHITECTURE

### 9.1 Job Design Rules

1. **ID-Only Constructors:** Queue jobs accept IDs only (e.g., `appointment_id`), never model instances or PHI strings. The worker fetches fresh data from MySQL upon execution.
2. **Idempotency:** All jobs must be idempotent.

---

## 10. SCHEDULER / CRON ARCHITECTURE

**Rule:** The Scheduler does not perform heavy data processing directly. It acts only as a dispatcher.

```text
Scheduler (Cron)
   │
   └── Dispatches recurring jobs
          │
          ▼
        Queue
          │
          ▼
       Workers (execute the actual logic)
```

**Key Scheduled Jobs:**
- `EvaluateReminders`: Runs every 15 minutes. Scans for due triggers (appointments, follow-ups), evaluates tenant reminder rules, creates durable delivery records (`notification_deliveries`), and dispatches channel-specific jobs (`MessengerJob`, `SmsJob`, `EmailJob`).
- `SyncSubscriptionState`: Runs every 5 minutes to poll Xoftware X API as a fallback to webhooks.

---

## 11. TENANT / BRANCH / ROLE REALTIME ISOLATION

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

## 12. SUBSCRIPTION / ENTITLEMENT REALTIME UPDATES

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
React PWA invalidates cache -> fetches new REST access state -> re-renders UI (e.g., Read-Only banner)
```

---

## 13. ARCHITECTURAL INVARIANTS (CROSS-CUTTING)

| # | Invariant |
|---|---|
| R-1 | **REST + SSE Only:** WebSockets/Reverb are explicitly prohibited. All realtime is server-push via SSE. |
| R-2 | **Dedicated SSE Runtime:** Standard PHP-FPM workers MUST NOT be used for long-lived SSE connections. Laravel Octane is the mandated SSE runtime. |
| R-3 | **Transactional Outbox:** MySQL is the durable event authority. Redis is only a transient delivery buffer. SSE delivery is AT-LEAST-ONCE. |
| R-4 | **Canonical Cursor:** `sse_events.id` is the universal, globally monotonic event cursor. |
| R-5 | **PHI-Free SSE:** SSE payloads contain IDs and metadata only. Never PHI. |
| R-6 | **Durable Idempotency:** Notification delivery tracking MUST use MySQL (`notification_deliveries`) with strict atomic lease/claim states (`pending`, `processing`, `sent`, `failed`). |
| R-7 | **Offline Read-Only Shell:** PWA allows offline navigation but blocks all clinical writes without a network. |
| R-8 | **ID-Only Queue Payloads:** Queue job constructors accept IDs only — never PHI strings or models. |
| R-9 | **Scheduler as Dispatcher:** Scheduled tasks dispatch jobs to the queue; they do not process heavy data loops directly. |
| R-10 | **Server-Side SSE Isolation:** SSE event filtering is strictly server-side based on resolved session capabilities. |
| R-11 | **Generic Reminders:** Reminders are managed by a channel-configurable Rule Engine. Code must not hardcode specific communication methods. Messenger is a distinct external channel, not SSE. |

---

*Document Status: DRAFT v3 — AWAITING HUMAN REVIEW.*
*Next step: Human approves or requests changes → Architecture locked → Gemini 3.8 Flash implements → Gemini Pro audits.*
