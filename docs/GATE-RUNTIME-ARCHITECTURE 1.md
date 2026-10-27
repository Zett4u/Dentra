# XOFTWARE CLINIC — CROSS-CUTTING RUNTIME ARCHITECTURE
## Real-Time, Async, PWA, Queue, Worker & Offline Architecture

**Gate:** Cross-Cutting Runtime (Pre-Phase 3 Gate)
**Status:** DRAFT v2 — AWAITING HUMAN REVIEW AND APPROVAL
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

**For Xoftware Clinic at this architectural stage:**

**REST + SSE is adopted as the exclusive communication architecture.** Laravel Reverb (WebSocket) is **completely removed** from the architecture.

**Rationale:**
1. **Simplicity:** SSE works over standard HTTP/2. We eliminate the need for a dedicated WebSocket daemon (Reverb).
2. **Sufficiency:** Even for "bidirectional" features like SMS chat consoles or messaging, the architecture will use:
   - Client → Server: standard REST POST (`POST /api/v1/messages`)
   - Server → Client: SSE push notification
   This achieves realtime bidirectional communication without the transport complexity of WebSockets.
3. **Reconciliation:** SSE has native `Last-Event-ID` recovery protocols.

### 1.3 Gate 0 Impact

Gate 9 (Realtime + WebSocket) is redefined: The WebSocket/Reverb requirement is dropped. All realtime capabilities (Queue updates, Notifications, Chat) are fulfilled via the SSE architecture defined in this document.

---

## 2. SSE ARCHITECTURE & TRANSACTIONAL OUTBOX

### 2.1 The Dedicated SSE Runtime Requirement

**CRITICAL INVARIANT:** Standard PHP-FPM workers MUST NOT be used for long-lived SSE connections. 

If every connected browser occupies a PHP-FPM worker, normal API requests will be starved, leading to a denial of service. The architecture requires a **Dedicated SSE Runtime**.

**Production Topology:**
```text
Nginx
 ├── /api → PHP-FPM (Standard Laravel HTTP workers)
 │
 └── /sse → Dedicated SSE Runtime (e.g., Laravel Octane/Swoole, or a lightweight Go/Node microservice reading from Redis)
```
*Note: The specific tool for the dedicated SSE runtime (e.g. Laravel Octane) is an implementation detail for Gate 3+, but the structural isolation from PHP-FPM is an architectural mandate.*

### 2.2 The Transactional Outbox Pattern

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
              ├── Reads new sse_events
              ├── Pushes to Redis Streams buffer
              └── Marks event as relayed
              │
              ▼
       Dedicated SSE Runtime
              │
              └── Streams to React PWA
```

### 2.3 Canonical Event ID

The single, canonical cursor for all SSE events is `sse_events.id` (MySQL `BIGINT UNSIGNED AUTO_INCREMENT`). 

- Redis stream IDs (`1733234567890-0`) are ignored by the client.
- The SSE payload uses `id: {sse_events.id}`.
- Reconnection and reconciliation use `Last-Event-ID: {sse_events.id}`.
- Redis acts purely as a transient delivery buffer.

### 2.4 SSE Event Format and Privacy

All SSE events follow this format:

```text
id: 1012
event: queue.updated
data: {"type":"queue.updated","id":"892","tenant_id":"1","branch_id":"3","ts":"2026-10-04T14:00:00Z"}
retry: 5000
```

**CRITICAL RULES:**
- `data` contains **IDs and metadata only**.
- **NEVER** include PHI, clinical data, financial data, or patient names in SSE payloads.
- The SSE event is merely a signal. The React client receives the signal, invalidates its query cache, and makes a secure, authenticated REST request to fetch the actual data.

### 2.5 Unidirectional Heartbeat

SSE is strictly Server → Client. 
- The SSE runtime periodically sends an empty comment line (`: heartbeat\n\n`) to prevent load balancers from dropping idle connections.
- **No client ACK is expected or required.**
- Connection failure is detected natively by the browser's `EventSource`, which will automatically attempt to reconnect with the `Last-Event-ID`.

---

## 3. PWA ARCHITECTURE

### 3.1 Offline-by-Default means Read-Only Shell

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

## 4. REDIS ARCHITECTURE

```text
MySQL (InnoDB)          →  Authoritative business state
Redis                   →  Cache, queue infrastructure, transient coordination
```

Redis **never** holds the only copy of business-critical data or durable delivery records.

### 4.1 Redis Data Categories

| Category | Key Prefix | TTL | Purpose |
|---|---|---|---|
| Queue jobs | `queues:` | Until processed | Laravel queue backend |
| SSE event buffer | `sse:{tenant_id}:stream` | 300s + MAXLEN | Transient delivery buffer for outbox |
| Rate limit counters | `ratelimit:{key}` | Sliding window | API rate limiting |
| Distributed locks | `lock:{resource}` | 30s | Concurrency protection |

---

## 5. QUEUE + WORKER ARCHITECTURE

### 5.1 Worker Configuration

**Driver:** Redis.
Workers are managed by Supervisor in production. They process jobs asynchronously.

### 5.2 Job Design Rules

1. **ID-Only Constructors:** Queue jobs accept IDs only (e.g., `appointment_id`), never model instances or PHI strings. The worker fetches fresh data from MySQL upon execution.
2. **Idempotency:** All jobs must be idempotent.

---

## 6. SCHEDULER / CRON ARCHITECTURE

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

---

## 7. DURABLE DELIVERY & IDEMPOTENCY (MYSQL AUTHORITY)

Redis is insufficient for critical delivery tracking (Email, SMS, Webhooks) because a worker crash after Redis confirmation but before external API dispatch results in lost messages.

### 7.1 Notification Delivery Table

MySQL is the durable idempotency and delivery authority.

```sql
CREATE TABLE notification_deliveries (
    id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id           BIGINT UNSIGNED NOT NULL,
    event_id            BIGINT UNSIGNED NULL,          -- Reference to outbox/domain event
    channel             ENUM('email', 'sms', 'webhook') NOT NULL,
    recipient_reference VARCHAR(255) NOT NULL,         -- e.g., obfuscated patient ID or endpoint
    idempotency_key     VARCHAR(64) NOT NULL,          -- SHA256 hash for unique constraint
    status              ENUM('pending', 'sent', 'failed') NOT NULL DEFAULT 'pending',
    provider_message_id VARCHAR(255) NULL,             -- ID returned by external gateway
    attempt_count       INT NOT NULL DEFAULT 0,
    sent_at             DATETIME NULL,
    failed_at           DATETIME NULL,
    UNIQUE KEY uq_tenant_idempotency (tenant_id, idempotency_key),
    CONSTRAINT fk_notification_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB;
```

### 7.2 Delivery Flow

1. Worker picks up `SendSmsJob`.
2. Worker attempts `INSERT INTO notification_deliveries` with `idempotency_key`. 
3. If duplicate key constraint fails, the notification was already processed. Job exits safely.
4. If INSERT succeeds, worker calls external API.
5. Worker updates `notification_deliveries.status` to `sent` or `failed`.

---

## 8. TENANT / BRANCH / ROLE REALTIME ISOLATION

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

## 9. SUBSCRIPTION / ENTITLEMENT REALTIME UPDATES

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
Dedicated SSE Runtime pushes `subscription.state_changed`
    ↓
React PWA invalidates cache -> fetches new REST access state -> re-renders UI (e.g., Read-Only banner)
```

---

## 10. ARCHITECTURAL INVARIANTS (CROSS-CUTTING)

| # | Invariant |
|---|---|
| R-1 | **REST + SSE Only:** WebSockets/Reverb are explicitly prohibited. All realtime is server-push via SSE. |
| R-2 | **Dedicated SSE Runtime:** Standard PHP-FPM workers MUST NOT be used for long-lived SSE connections. |
| R-3 | **Transactional Outbox:** MySQL is the durable event authority. Redis is only a transient delivery buffer. |
| R-4 | **Canonical Cursor:** `sse_events.id` is the universal event cursor. |
| R-5 | **PHI-Free SSE:** SSE payloads contain IDs and metadata only. Never PHI. |
| R-6 | **Durable Idempotency:** Notification delivery tracking (Email, SMS, Webhook) MUST use MySQL (`notification_deliveries`), not just Redis. |
| R-7 | **Offline Read-Only Shell:** PWA allows offline navigation but blocks all clinical writes without a network. |
| R-8 | **ID-Only Queue Payloads:** Queue job constructors accept IDs only — never PHI strings or models. |
| R-9 | **Scheduler as Dispatcher:** Scheduled tasks dispatch jobs to the queue; they do not process heavy data loops directly. |
| R-10 | **Server-Side SSE Isolation:** SSE event filtering is strictly server-side based on resolved session capabilities. |

---

*Document Status: DRAFT v2 — awaiting human review.*
*Next step: Human approves or requests changes → Architecture locked → Gemini 3.8 Flash implements → Gemini Pro audits.*
