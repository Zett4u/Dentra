# XOFTWARE CLINIC — CROSS-CUTTING RUNTIME ARCHITECTURE
## Real-Time, Async, PWA, Queue, Worker & Offline Architecture

**Gate:** Cross-Cutting Runtime (Pre-Phase 3 Gate)
**Status:** DRAFT — AWAITING HUMAN REVIEW AND APPROVAL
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
| PWA (Progressive Web App) manifest + service worker | Full design |
| Redis roles, namespacing, data categories | Full design |
| Laravel Queue + Worker configuration | Full design |
| Scheduler / Cron jobs | Full design |
| Background Email | Full design |
| Background SMS | Full design |
| Background Webhooks (inbound + outbound) | Full design |
| Background Data Exports | Full design |
| Retry + Idempotency | Full design |
| Failed Job Handling | Full design |
| SSE Reconnect + Missed-Event Reconciliation | Full design |
| Tenant/Branch/Role Realtime Isolation | Full design |
| PWA Online/Offline Behavior | Full design |
| Subscription/Entitlement Realtime Updates | Full design |

### What This Document Does NOT Cover

- REST API contract design (Phase 3 scope, per gate)
- Domain-specific business logic
- Legacy migration (Gate 13)
- Full OIDC implementation (Gate 8)
- Laravel Reverb / WebSocket (deferred — see ADR-RUNTIME-001)

---

## 1. ARCHITECTURE DECISION RECORD — ADR-RUNTIME-001: SSE vs WebSocket

### 1.1 Context

Gate 0 Architecture (Part 12) specified **Laravel Reverb (WebSocket)** as the realtime technology. The Cross-Cutting Runtime Architecture explicitly names **SSE** as the chosen realtime mechanism. These two specifications must be reconciled before implementation begins.

### 1.2 Comparison

| Dimension | SSE (Server-Sent Events) | Reverb (WebSocket) |
|---|---|---|
| Protocol | HTTP/1.1 or HTTP/2 | WS / WSS upgrade |
| Direction | **Server → Client only** | Bidirectional |
| Infra complexity | Standard PHP-FPM + Nginx | Requires Reverb daemon (separate process) |
| XAMPP local compatibility | ✅ Works natively | ⚠️ Requires separate `php artisan reverb:start` |
| Connection model | Long-lived HTTP response | Persistent WS upgrade |
| Browser support | Universal (EventSource API) | Universal |
| Redis dependency | Optional (used for event buffer) | Required (pub/sub) |
| TLS/Proxy | Standard Nginx passthrough | Requires WSS proxy config |
| Auth at connect time | Session cookie (standard HTTP auth) | Session or token |
| Missed event recovery | ✅ Last-Event-ID header (native protocol) | ❌ Custom implementation required |
| Appropriate for clinic use cases | ✅ All notifications, queue events, subscription alerts | ✅ + bidirectional chat (SMS console future) |

### 1.3 Decision

**For Xoftware Clinic at this architectural stage:**

**SSE is adopted as the primary realtime delivery mechanism.** Reverb (WebSocket) is **deferred to Gate 9** exactly as the Gate 0 roadmap specifies, but is now narrowed in scope: Reverb's future role is **bidirectional features only** (e.g., live SMS chat console, doctor–staff collaborative queue notes). All server-push notification use cases are served by SSE.

**Rationale:**
1. SSE is sufficient for 95% of the clinic's realtime requirements (queue updates, appointment state changes, subscription alerts, notification bell pushes).
2. SSE works without a dedicated daemon — it runs through standard PHP-FPM + Nginx, simplifying XAMPP local development and shared hosting production.
3. SSE's native `Last-Event-ID` / missed-event reconciliation is superior to Reverb's custom recovery approach.
4. Gate 0's Gate 9 Reverb entry remains intact — this ADR does not delete it. It narrows it to bidirectional chat only.

**This decision requires human approval before Phase 3 implementation.**

### 1.4 Gate 0 Impact

The following Gate 0 items are amended by this ADR:

| Gate 0 Section | Original | Amendment |
|---|---|---|
| Part 12.1 Technology | "Laravel Reverb + Redis pub/sub" | "SSE (Phase 3+) + Laravel Reverb deferred to Gate 9 bidirectional use cases only" |
| Part 13.1 Network Topology | `Laravel Reverb (WebSocket)` in topology | SSE runs through PHP-FPM (standard); Reverb topology diagram applies when Gate 9 is implemented |
| Gate 9 Deliverables | "Laravel Reverb integration, Queue realtime events, notification bell realtime, channel authorization" | Gate 9 scope is narrowed: Reverb is for bidirectional chat only. Notification bell + queue events are implemented via SSE in earlier gates. |

---

## 2. SSE ARCHITECTURE

### 2.1 Core Design Principles

1. **Authorization is not relaxed for SSE.** The server determines exactly what events a connected user can receive. Connecting does not grant access to a channel; authorization runs at connection time and is re-evaluated on reconnect.
2. **SSE carries event IDs only, never PHI or clinical data.** Clients fetch actual resource data via authenticated REST API calls upon receiving an SSE event. The SSE payload is a signal, not a payload.
3. **SSE connections are tenant-scoped and branch-scoped.** A user can only receive events for the tenant they are currently operating in, filtered to the branches they have membership in.
4. **Redis is the event buffer** — not the source of truth. MySQL records the event. Redis holds a short-lived buffer for reconnect reconciliation.

### 2.2 Connection Endpoint

```
GET /api/v1/sse/stream
```

**Authentication:** Laravel session cookie (standard HTTP auth — no special token needed).
**Authorization:** Evaluated at connection time: tenant membership, branch membership, role. Connection is rejected with 401/403 if authorization fails.
**Content-Type:** `text/event-stream; charset=utf-8`
**Cache-Control:** `no-cache`
**X-Accel-Buffering:** `no` (required for Nginx to not buffer the stream)

### 2.3 SSE Connection Authorization Flow

```
Client connects to GET /api/v1/sse/stream
    │
    ├─► Session resolved? NO → 401 Unauthorized (close connection)
    │
    ├─► Tenant context resolved? NO → 403 Tenant membership required
    │
    ├─► Branch context resolved (if applicable)?
    │
    ├─► Authorization passed → connection accepted
    │
    ├─► Server reads Last-Event-ID header (if present)
    │       └─► Replay missed events from Redis buffer (see §2.7)
    │
    └─► Server begins streaming events filtered to:
            - tenant_id = resolved tenant
            - branch_id ∈ user's branch memberships
            - role filter = user's capabilities
```

### 2.4 SSE Event Format

All SSE events follow this format:

```
id: {event_id}
event: {event_type}
data: {"type":"{event_type}","id":"{resource_id}","tenant_id":"{tenant_id}","branch_id":"{branch_id}","ts":"{iso8601}"}
retry: 5000

```

**Rules:**
- `data` contains only IDs, type, and metadata — **never PHI, clinical data, financial data, or patient names.**
- `event_id` is a monotonically increasing, tenant-scoped cursor.
- `ts` is the server-side UTC timestamp of when the event was written.
- `retry` is the client reconnect hint (5000ms default; may be adjusted per deployment).

**Example events:**

```
id: 1012
event: queue.updated
data: {"type":"queue.updated","branch_id":"3","tenant_id":"1","ts":"2026-10-04T14:00:00Z"}

id: 1013
event: appointment.created
data: {"type":"appointment.created","appointment_id":"892","branch_id":"3","tenant_id":"1","ts":"2026-10-04T14:00:05Z"}

id: 1014
event: subscription.state_changed
data: {"type":"subscription.state_changed","tenant_id":"1","new_state":"EXPIRED","ts":"2026-10-04T14:00:10Z"}

id: 1015
event: notification.new
data: {"type":"notification.new","notification_id":"4421","user_id":"27","ts":"2026-10-04T14:00:12Z"}
```

### 2.5 Event Type Registry

All SSE event types must be registered here before any gate references them:

| Event Type | Scope | Consumer | Payload Fields |
|---|---|---|---|
| `queue.updated` | tenant + branch | Staff, doctors | `branch_id`, `tenant_id` |
| `queue.ticket.called` | tenant + branch + doctor | Doctor | `branch_id`, `tenant_id`, `doctor_id` |
| `appointment.created` | tenant + branch | Staff | `appointment_id`, `branch_id` |
| `appointment.status_changed` | tenant + branch | Staff, patient | `appointment_id`, `branch_id` |
| `notification.new` | user | Individual user | `notification_id`, `user_id` |
| `sms.inbound` | tenant + branch | Staff | `conversation_id`, `branch_id` |
| `patient.portal_linked` | tenant | Staff | `patient_id`, `tenant_id` |
| `subscription.state_changed` | tenant | All tenant users | `tenant_id`, `new_state` |
| `data_export.ready` | user | Requesting user | `export_id`, `user_id` |
| `heartbeat` | connection | Client | _(empty data — keep-alive)_ |

### 2.6 Server-Side Event Publication

Business services publish events by writing to the `sse_events` table and the Redis buffer atomically:

```
Business Service (e.g., AppointmentService::create())
    │
    ├─► MySQL transaction commits
    │
    └─► (in the same transaction scope, before commit)
            SseEventPublisher::publish(SseEventDTO)
                ├─► INSERT INTO sse_events (...) [MySQL — durable log]
                └─► Redis::xadd('sse:{tenant_id}:stream', ...) [Redis Streams — transient buffer]
```

**`sse_events` table** (MySQL — durable, tenant-scoped):

```sql
CREATE TABLE sse_events (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id       BIGINT UNSIGNED NOT NULL,
    branch_id       BIGINT UNSIGNED NULL,           -- NULL for tenant-wide events
    user_id         BIGINT UNSIGNED NULL,           -- NULL for broadcast; set for user-specific events
    event_type      VARCHAR(100) NOT NULL,
    payload         JSON NOT NULL,                  -- IDs and metadata only, no PHI
    created_at      DATETIME(3) NOT NULL,
    INDEX idx_sse_tenant_created (tenant_id, created_at),
    INDEX idx_sse_user (user_id, created_at),
    CONSTRAINT fk_sse_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 2.7 SSE Worker Architecture (PHP-FPM Streaming)

The SSE endpoint runs as a long-lived streaming PHP-FPM response:

```php
// Conceptual structure — not implementation
// GET /api/v1/sse/stream → SseController::stream()

response()->stream(function () use ($user, $tenant, $lastEventId) {
    // 1. Auth validated by middleware before this point
    // 2. Replay missed events (see §2.7)
    // 3. Poll Redis Streams for new events in a loop
    //    - Check for new events every 500ms
    //    - Write SSE frames to output buffer
    //    - Flush after each frame
    //    - Send heartbeat every 30 seconds
    //    - Abort if connection dropped (connection_aborted())
    //    - Enforce max connection lifetime (600 seconds)
    //    - After max lifetime: send "retry" event and close gracefully
    //      Client will reconnect automatically via EventSource
}, 200, [
    'Content-Type'      => 'text/event-stream',
    'Cache-Control'     => 'no-cache',
    'X-Accel-Buffering' => 'no',
]);
```

**Connection lifecycle constraints:**

| Parameter | Value | Rationale |
|---|---|---|
| Max connection lifetime | 600 seconds | PHP-FPM limits; prevents resource exhaustion |
| Heartbeat interval | 30 seconds | Keeps connection alive; detects dead connections |
| Poll interval (Redis) | 500ms | Balances latency vs CPU |
| Max connections per user | 3 | Prevents tab-multiplied connection storms |
| Max connections per tenant | 500 | Prevents tenant-level DoS |
| Reconnect retry hint | 5000ms | Sent in SSE `retry:` field |

### 2.8 Redis Streams as Event Buffer

Events are written to **Redis Streams** (`XADD`) keyed by tenant:

```
Key: sse:{tenant_id}:stream
TTL: 300 seconds (5 minutes)
Max length: MAXLEN ~1000 (approximate trim)
```

SSE workers poll with `XREAD COUNT 50 BLOCK 500 STREAMS sse:{tenant_id}:stream {last_seen_id}`.

Redis Streams provide:
- O(1) append
- Range queries for missed events (reconnect reconciliation)
- Automatic trimming via MAXLEN
- Consumer group patterns (for future multi-worker SSE)

**Authority note:** If Redis is unavailable, the SSE stream degrades gracefully: workers fall back to polling `sse_events` (MySQL) directly. MySQL remains the source of truth.

---

## 3. SSE RECONNECT AND MISSED-EVENT RECONCILIATION

### 3.1 The Problem

When a client disconnects (network drop, mobile background, tab hidden), it may miss events. The `EventSource` API automatically reconnects with `Last-Event-ID` set to the last received event ID.

### 3.2 Reconciliation Protocol

```
Client disconnects at event_id = 1012
    │
    Client reconnects with:
        GET /api/v1/sse/stream
        Last-Event-ID: 1012
    │
    Server:
        ├─► Re-validate auth (session still valid? tenant still active?)
        │
        ├─► Query Redis Streams: XRANGE sse:{tenant_id}:stream {1012+1} +
        │       └─► Found? → Replay events 1013...N before opening live stream
        │
        └─► Redis buffer expired (events older than 5 min)?
                └─► Query sse_events (MySQL):
                    SELECT * FROM sse_events
                    WHERE tenant_id = ? AND id > 1012
                    AND branch_id IN (user's branches)
                    ORDER BY id ASC
                    LIMIT 200
                    └─► Replay, then switch to live Redis stream
```

### 3.3 Reconciliation Security Rules

1. **Re-authorization is mandatory on every reconnect.** The fact that a user was previously authorized does not carry over.
2. **Missed events are filtered by current authorization** — if the user's role changed during disconnect, they do not receive events they are no longer entitled to.
3. **No cross-tenant events are replayed** regardless of `Last-Event-ID`. Tenant isolation applies to the replay query, not just the live stream.
4. **`Last-Event-ID` is a client hint only, not a trust input.** The server uses it to index into its own tenant-scoped table — a fabricated ID cannot surface another tenant's events.

### 3.4 Client-Side EventSource Pattern

```javascript
// Conceptual — React client implementation
const eventSource = new EventSource('/api/v1/sse/stream', {
    withCredentials: true  // send session cookie
});

eventSource.addEventListener('queue.updated', (e) => {
    const { branch_id } = JSON.parse(e.data);
    // Fetch fresh queue data via REST API — do NOT trust SSE payload as data
    queryClient.invalidateQueries(['queue', branch_id]);
});

eventSource.onerror = () => {
    // EventSource reconnects automatically with Last-Event-ID
    // No custom reconnect logic needed in the browser
};
```

---

## 4. PWA ARCHITECTURE

### 4.1 Design Principles

1. **PWA improves perceived performance and installability — it does not change the authorization model.**
2. **Writes are online-required by default.** An offline PWA may read cached UI data, but any state-changing operation that is not explicitly in the offline-approved list MUST require connectivity before proceeding.
3. **Patient PHI must not be cached in the service worker cache or IndexedDB** unless explicitly approved with a documented security rationale per field.
4. **The service worker does not bypass authentication.** Cached responses are only served for public assets and approved read-only views. Session validation still runs on the server.

### 4.2 Web App Manifest

```json
{
    "name": "Xoftware Clinic",
    "short_name": "Clinic",
    "description": "Clinic management system by Xoftware X",
    "start_url": "/",
    "display": "standalone",
    "orientation": "any",
    "theme_color": "#1a1a2e",
    "background_color": "#1a1a2e",
    "icons": [
        { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
        { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
        { "src": "/icons/icon-512-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
    ],
    "categories": ["medical", "business"],
    "id": "xoftware-clinic"
}
```

### 4.3 Service Worker Caching Strategy

Service worker uses a **layered caching strategy** per asset type:

| Asset Category | Strategy | Cache Duration | PHI Allowed? |
|---|---|---|---|
| App shell (HTML, CSS, JS bundles) | Cache-first | 7 days (version-busted on deploy) | ❌ No |
| Static icons, fonts, images | Cache-first | 30 days | ❌ No |
| REST API responses (read-only, non-PHI) | Network-first with stale fallback | 5 minutes | ❌ No |
| REST API responses containing PHI | Network-only | N/A | ❌ Never cached |
| SSE stream | Network-only | N/A | ❌ Never cached |
| Authentication endpoints | Network-only | N/A | ❌ Never cached |

**PHI Cache Prohibition:** The following API response categories must NEVER be stored in service worker cache or IndexedDB:
- Patient PII (names, contact info, addresses)
- Clinical records (diagnoses, treatment notes, prescriptions)
- Medical history
- Billing/financial records
- Household membership details
- Any field classified as HIGHLY_SENSITIVE in Gate 0 data classification

### 4.4 Offline-Approved Behaviors

| Action | Offline Allowed? | Behavior |
|---|---|---|
| View app shell / navigation structure | ✅ Yes | Served from cache |
| View previously cached non-PHI dashboard data | ✅ Yes | Stale data with offline indicator in UI |
| Search patients | ❌ No | Blocked; show "Connect to continue" |
| View patient profile | ❌ No | Not cached; blocked offline |
| Create/edit patient | ❌ No | Blocked; online-required |
| View appointment list | ⚠️ Limited | Cached appointment IDs only (no PHI); age indicator shown |
| Create/reschedule appointment | ❌ No | Blocked; online-required |
| Queue operations | ❌ No | Blocked; real-time accuracy required |
| View billing history (non-PHI summary) | ⚠️ Limited | Summary counts only if cached |
| Create invoice / record payment | ❌ No | Blocked; online-required |
| Send notifications / SMS | ❌ No | Blocked; online-required |
| Download data export | ❌ No | Blocked; session required |
| View subscription status | ✅ Yes | Cached locally (last known state); clearly marked as cached |

**Default rule:** If an action is not explicitly listed as offline-allowed above, it is **online-required**. Future gates must submit a written rationale to add any item to the offline-allowed list.

### 4.5 Offline Sync Queue (Deferred — Requires Explicit Approval Per Gate)

An offline sync queue (queuing mutations made while offline for retry when connection restores) is **NOT approved by default.** The risk of replaying stale patient data writes is too high for a medical system. If a specific gate proposes an offline mutation (e.g., doctor voice notes), it must:

1. Submit a gate-specific ADR.
2. Define the exact mutation types permitted.
3. Define conflict resolution strategy.
4. Define PHI treatment of the locally queued data.
5. Receive explicit human approval before implementation.

### 4.6 Push Notification Integration

Web Push (VAPID) notifications are the PWA's offline notification mechanism. These are distinct from SSE (which requires an active browser session):

| Mechanism | Requires Open Tab? | Session Required? | Use Case |
|---|---|---|---|
| SSE | ✅ Yes | ✅ Yes | Live queue updates, realtime UI |
| Web Push (VAPID) | ❌ No | ❌ No (service worker handles) | Appointment reminders while app closed |

Web Push is implemented in **Gate 7** per the Gate 0 roadmap.

---

## 5. REDIS ARCHITECTURE

### 5.1 Redis Role in the System

```
MySQL (InnoDB)          →  Authoritative business state
Redis                   →  Cache, queue infrastructure, transient coordination
```

**Redis must never hold:**
- The only copy of business-critical data
- Patient PHI that is not also in MySQL (encrypted)
- Session data that is not backed by MySQL or a durable session store
- Queue job payloads containing raw PHI — job payloads reference IDs only

### 5.2 Redis Data Categories

| Category | Key Prefix | TTL | Purpose |
|---|---|---|---|
| Session store | `laravel_session:` | 8h (configurable) | PHP session storage |
| Queue jobs | `queues:` | Until processed | Laravel queue backend |
| SSE event buffer | `sse:{tenant_id}:stream` | 300s + MAXLEN 1000 | Reconnect reconciliation |
| Subscription state cache | `sub:{tenant_id}:state` | 60s | Fast entitlement checks |
| Rate limit counters | `ratelimit:{key}` | Sliding window | API/endpoint rate limiting |
| Chart sequence cache | `chart:{tenant_id}:seq` | None (evict on demand) | Temporary during chart generation |
| Idempotency keys | `idempotent:{key}` | 24h | Duplicate request detection |
| Failed job tombstones | `failed_job:{id}` | 24h | Deduplication for retry |
| Webhook replay protection | `webhook:{event_id}` | 1h | Prevents webhook replay attacks |
| Lock keys (concurrency) | `lock:{resource}` | 30s (auto-expire) | Distributed locking |

### 5.3 Redis Security Requirements

| Requirement | Control |
|---|---|
| Not publicly exposed | Bound to 127.0.0.1 (XAMPP) or private Docker network (production) |
| No AUTH bypass | Redis must require password (requirepass) in production |
| TLS in production | Redis TLS enabled when Redis is on a separate host |
| No PHI in queue payloads | Job classes receive IDs; they load data from MySQL at execution time |
| Key namespace isolation | All keys prefixed with Laravel's configured `REDIS_PREFIX` |
| Tenant-scoped SSE streams | `sse:{tenant_id}:stream` — tenant_id is never derived from client input |

### 5.4 Redis Failure Handling

| Redis State | Impact | Behavior |
|---|---|---|
| Redis unavailable (queue) | Queue jobs cannot be dispatched | Fallback to `sync` driver for critical jobs (configurable per environment); alert fires |
| Redis unavailable (SSE buffer) | SSE stream falls back to MySQL `sse_events` polling | Transparent to client; latency increases |
| Redis unavailable (rate limiting) | Rate limit checks cannot run | Fail-open with logging (rate limit bypass alert) OR fail-closed (configurable) |
| Redis unavailable (session) | Sessions unavailable | Users cannot log in; session driver must be configured to fall back to database driver |
| Redis unavailable (idempotency) | Duplicate request protection degraded | Log warning; allow request (fail-open for idempotency only) |

---

## 6. QUEUE + WORKER ARCHITECTURE

### 6.1 Queue Configuration

**Driver:** Redis (not database, not sync in production).

**Queue Names and Priority:**

| Queue Name | Priority | Workers | Description |
|---|---|---|---|
| `critical` | HIGHEST | Dedicated worker(s) | Security events, audit writes, session invalidation |
| `high` | HIGH | 2 workers | Email (transactional), SMS (outbound), webhook dispatch |
| `default` | NORMAL | 2–4 workers | Notifications, appointment events, SSE event publication |
| `low` | LOW | 1 worker | Data exports, report generation, bulk jobs |
| `failed` | N/A | N/A | Failed jobs are written to `failed_jobs` table (MySQL) |

**Worker startup command (production):**
```
php artisan queue:work redis --queue=critical,high,default,low --sleep=3 --tries=3 --max-time=3600
```

**Worker startup (Supervisor):**

```ini
[program:clinic-worker-critical]
command=php /var/www/clinic/artisan queue:work redis --queue=critical --sleep=1 --tries=5 --max-time=3600
user=www-data
numprocs=2
autostart=true
autorestart=true
redirect_stderr=true
stdout_logfile=/var/log/supervisor/clinic-worker-critical.log

[program:clinic-worker-high]
command=php /var/www/clinic/artisan queue:work redis --queue=high,default --sleep=3 --tries=3 --max-time=3600
user=www-data
numprocs=2
autostart=true
autorestart=true

[program:clinic-worker-low]
command=php /var/www/clinic/artisan queue:work redis --queue=low --sleep=5 --tries=2 --max-time=7200
user=www-data
numprocs=1
autostart=true
autorestart=true
```

### 6.2 Queue Job Design Rules

**All queue jobs MUST:**
1. Accept **IDs only** in their constructor — never raw model instances or PHI strings.
2. Implement `ShouldBeUnique` interface where duplicate dispatch would cause business harm.
3. Define an explicit `$tries` and `$backoff` or `$retryAfter`.
4. Implement `failed(Throwable $e)` method to handle terminal failure.
5. Be **idempotent** — running the same job twice must produce the same result as running it once.
6. Use `$this->middleware([WithoutOverlapping::class])` for jobs that must not run concurrently.

**Job payload example (correct pattern):**

```php
class SendAppointmentConfirmationEmail implements ShouldQueue, ShouldBeUnique
{
    public int $tries = 3;
    public array $backoff = [60, 300, 900]; // 1min, 5min, 15min

    public function __construct(
        public readonly int $appointmentId,  // ID only, not model
        public readonly string $idempotencyKey
    ) {}

    public function uniqueId(): string
    {
        return $this->idempotencyKey;
    }

    public function handle(AppointmentRepository $repo, EmailChannelAdapter $email): void
    {
        // Load from MySQL at execution time — never from constructor payload
        $appointment = $repo->findOrFail($this->appointmentId);
        // ... send email
    }

    public function failed(Throwable $e): void
    {
        Log::critical('Appointment email failed permanently', [
            'appointment_id' => $this->appointmentId,
            'error' => $e->getMessage(),
        ]);
        // Write to failed_job_alerts table for operator review
    }
}
```

### 6.3 XAMPP Local Development

On XAMPP (no Supervisor), workers run manually:

```bash
php artisan queue:work --queue=critical,high,default,low --verbose
```

Or for specific queues during debugging:
```bash
php artisan queue:work --queue=high --once  # Process one job and exit
```

The test environment uses the `sync` driver (`QUEUE_CONNECTION=sync` in `.env.testing`) so jobs execute immediately in tests without a running worker.

---

## 7. SCHEDULER / CRON ARCHITECTURE

### 7.1 Entry Point

Laravel Scheduler is invoked by a single OS-level cron:

```cron
* * * * * cd /var/www/clinic && php artisan schedule:run >> /dev/null 2>&1
```

On XAMPP (Windows), the Windows Task Scheduler runs this every minute.

### 7.2 Scheduled Job Registry

All scheduled jobs must be registered here before implementation:

| Job | Frequency | Queue | Description |
|---|---|---|---|
| `SyncSubscriptionState` | Every 5 minutes | `high` | Pull subscription/entitlement state from Xoftware X API |
| `PruneExpiredSseEvents` | Daily at 02:00 | `low` | Delete `sse_events` older than 7 days |
| `PruneFailedJobs` | Daily at 03:00 | `low` | Archive + delete `failed_jobs` older than 30 days |
| `PruneExpiredWebhookIdempotencyKeys` | Hourly | `low` | Delete `processed_webhook_events` older than 48h |
| `PruneExpiredDataExports` | Daily at 04:00 | `low` | Delete expired export files (24h after generation) |
| `SendAppointmentReminders` | Every 15 minutes | `high` | Dispatch email/SMS for upcoming appointments |
| `SendQueueSummaryReports` | Daily at 20:00 | `low` | Generate end-of-day queue summary for tenant admins |
| `RenewSseConnections` | N/A | N/A | Not a cron — handled via SSE `retry:` field and max lifetime |
| `PruneStaleIdempotencyKeys` | Hourly | `low` | Remove Redis idempotency keys past TTL |
| `HeartbeatHealthCheck` | Every minute | `critical` | Write heartbeat to health table; alert if missed |

### 7.3 Scheduler Security Rules

1. Scheduled jobs run as the application user — they have the same database and file permissions as the web process.
2. Scheduled jobs are tenant-unaware by default. When a job processes tenant data, it MUST query per-tenant and enforce tenant isolation in the same way as web requests.
3. No scheduled job writes audit log entries as "system" without a specific audit actor identified (e.g., `actor_type = 'scheduler'`, `actor_id = null`, `job = 'SyncSubscriptionState'`).

---

## 8. BACKGROUND JOBS — EMAIL

### 8.1 Design

Email sending is always asynchronous — it is NEVER synchronous in the web request lifecycle.

```
Web Request (e.g., appointment created)
    │
    └─► NotificationService::send(NotificationDTO)
            │
            └─► ChannelResolver → EmailChannelAdapter
                    │
                    └─► Dispatch: SendEmailJob → queue: 'high'
                            │
                            └─► [Queue Worker]
                                    ├─► Load appointment from MySQL (not from job payload)
                                    ├─► Render email template (Mailable)
                                    ├─► Send via SMTP (config/mail.php)
                                    ├─► Write outbound_emails log (MySQL)
                                    └─► Write audit event
```

### 8.2 Idempotency

Every `SendEmailJob` carries an `idempotency_key`. Before dispatching:

1. Check Redis: `GET idempotent:email:{idempotency_key}` → if found, skip dispatch.
2. If not found: dispatch job, set Redis key `SET idempotent:email:{key} 1 EX 86400`.

The idempotency key is derived from: `hash('sha256', "email:{type}:{recipient_id}:{context_id}:{date}")`.

### 8.3 Email Content Privacy Rules (Inherited from Gate 0 §11.4)

| Channel | Allowed | Prohibited |
|---|---|---|
| Email | Date/time, doctor name, confirmation link | Diagnosis, PHI, billing amounts |

Email templates must be reviewed per gate against this policy before merging.

### 8.4 SMTP Configuration (from Production .env)

The production SMTP configuration (Gmail SMTP, App Password) is already established. The queue worker picks this up from `config/mail.php` → `env('MAIL_HOST')` etc. **No hardcoded credentials anywhere in code.**

### 8.5 Retry and Failure

| Attempt | Backoff | On Final Failure |
|---|---|---|
| 1 | Immediate | — |
| 2 | 60 seconds | — |
| 3 | 300 seconds | Write to `failed_jobs`; trigger alert; no further attempts |

A failed transactional email (e.g., appointment confirmation) does not roll back the appointment. The business operation succeeds; the notification is tracked as failed for operator review.

---

## 9. BACKGROUND JOBS — SMS

### 9.1 Design

SMS sending follows the same async pattern as Email:

```
SmsChannelAdapter::send()
    │
    └─► Dispatch: SendSmsJob → queue: 'high'
            │
            └─► [Queue Worker]
                    ├─► Load recipient from MySQL (phone_ciphertext → decrypt → normalize E.164)
                    ├─► Select gateway (per tenant channel config)
                    ├─► Send via gateway HTTP API
                    ├─► Write to sms_messages log (MySQL)
                    ├─► Update delivery_status
                    └─► Write audit event
```

### 9.2 Phone Number Handling in Job

Phone numbers are **never stored in the job payload**. The job receives `patient_id`. At execution time, it decrypts `phone_ciphertext` from MySQL. This ensures that even if a queue job payload is logged or inspected, no PHI is exposed.

### 9.3 Inbound SMS Webhook Processing

```
POST /api/v1/webhooks/sms/{gateway_id}
    │
    ├─► Middleware: ValidateWebhookSignature (HMAC)
    ├─► Middleware: ValidateWebhookTimestamp (reject > 5 min old)
    ├─► Middleware: WebhookIdempotency (check processed_webhook_events)
    │
    └─► Dispatch: ProcessInboundSmsJob → queue: 'high'
            │
            └─► [Queue Worker]
                    ├─► Normalize inbound phone (E.164)
                    ├─► Match to patient (HMAC lookup on phone_lookup_hmac)
                    ├─► Thread to sms_conversation
                    ├─► Publish SSE event: sms.inbound
                    └─► Write audit event
```

**Invariant:** Tenant is NEVER derived from the webhook payload. It is resolved from the `gateway_id` → `tenant_channel_configs` mapping, server-side only.

---

## 10. BACKGROUND JOBS — WEBHOOKS (OUTBOUND)

### 10.1 Design

Outbound webhooks (e.g., notifying a third-party system of patient registration or appointment events) are dispatched asynchronously:

```
Business Event (e.g., appointment.confirmed)
    │
    └─► WebhookDispatcher::dispatch(WebhookEventDTO)
            │
            └─► Dispatch: SendWebhookJob → queue: 'default'
                    │
                    └─► [Queue Worker]
                            ├─► Load webhook endpoint from tenant config
                            ├─► Build payload (IDs + metadata only, no PHI unless explicitly approved)
                            ├─► Sign payload with HMAC-SHA256 (Clinic private key per tenant)
                            ├─► POST to endpoint
                            ├─► Log delivery result (webhook_delivery_log)
                            └─► Retry on failure (see §10.2)
```

### 10.2 Outbound Webhook Retry

| Attempt | Backoff | On Final Failure |
|---|---|---|
| 1 | Immediate | — |
| 2 | 60 seconds | — |
| 3 | 5 minutes | — |
| 4 | 30 minutes | — |
| 5 | 2 hours | Mark endpoint as `FAILING`; alert tenant admin |

After 5 failures, the webhook endpoint is marked `FAILING`. New events are still queued but deliveries are suspended until the endpoint recovers (health check job runs every 15 minutes on failing endpoints).

### 10.3 Webhook Payload Privacy

All outbound webhook payloads must be reviewed against Gate 0 §11.4 content policy. PHI inclusion in outbound webhook payloads requires explicit human approval per use case.

---

## 11. BACKGROUND JOBS — DATA EXPORTS

### 11.1 Design (Gate 0 §20.4 Formalized)

```
Authorized Tenant Admin → POST /api/v1/exports
    │
    ├─► CapabilityResolver: data.export capability check
    ├─► Validate: no active export already queued for this tenant+user
    │
    └─► Dispatch: TenantDataExportJob → queue: 'low'
            │
            └─► [Queue Worker]
                    ├─► TenantContext set to requesting tenant (server-side)
                    ├─► Gather data:
                    │       ├─► patients (all tenant-scoped, with PII decrypted for export)
                    │       ├─► appointments
                    │       ├─► clinical records (encrypted PHI decrypted for authorized export)
                    │       ├─► billing history
                    │       └─► (as authorized by user's role)
                    │
                    ├─► Write to temporary file (outside web root)
                    ├─► Encrypt zip with password derived from tenant export key
                    ├─► Generate signed one-time download URL (24h TTL)
                    ├─► Write record to data_exports table (MySQL)
                    ├─► Publish SSE event: data_export.ready (user-scoped)
                    └─► Write audit event
```

### 11.2 Data Export Security Rules

1. Export is strictly tenant-scoped. `TenantContext::require()` is called inside the job.
2. Export files are stored outside the web root and are never directly accessible by URL.
3. Download links are signed, one-time-use, and expire after 24 hours.
4. Export files are deleted by the `PruneExpiredDataExports` scheduler job after 24 hours regardless of download status.
5. Expired tenants CAN request and download exports (Gate 0 §20.4: "zero data hostage").
6. The export job decrypts PHI fields from MySQL and writes them in clear text inside the encrypted export ZIP. The ZIP password is generated per-export and communicated to the user via a separate channel (in-app notification only — not via SMS or email).

---

## 12. RETRY AND IDEMPOTENCY ARCHITECTURE

### 12.1 Idempotency Levels

| Level | Mechanism | Scope |
|---|---|---|
| Queue job dispatch | Redis key (`idempotent:{type}:{key}`) | Prevents duplicate job dispatch |
| Queue job execution | `ShouldBeUnique` interface | Prevents concurrent duplicate execution |
| REST API mutations | `Idempotency-Key` header (client-supplied, validated) | Prevents duplicate write from client retry |
| Webhook receipt | `processed_webhook_events` table | Prevents duplicate webhook processing |
| Outbound webhook delivery | `webhook_delivery_log` | Tracks delivery; prevents duplicate send |

### 12.2 REST API Idempotency

For state-changing endpoints that clients may retry (e.g., appointment booking, payment recording):

```
Client → POST /api/v1/appointments
         Idempotency-Key: {uuid}
    │
    ├─► Middleware: IdempotencyMiddleware
    │       ├─► Check idempotency_requests table (MySQL) for existing key
    │       │       └─► Found + status = 'completed': return cached response (HTTP 200 with original body)
    │       │       └─► Found + status = 'processing': return 409 Conflict (in-flight)
    │       │       └─► Not found: proceed; write key with status = 'processing'
    │       │
    │       └─► (After handler completes): update key to status = 'completed'; cache response body
    │
    └─► Business handler executes normally
```

**`idempotency_requests` table:**

```sql
CREATE TABLE idempotency_requests (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id       BIGINT UNSIGNED NOT NULL,
    user_id         BIGINT UNSIGNED NOT NULL,
    idempotency_key VARCHAR(255) NOT NULL,
    endpoint        VARCHAR(255) NOT NULL,
    status          ENUM('processing', 'completed', 'failed') NOT NULL DEFAULT 'processing',
    response_status SMALLINT NULL,
    response_body   JSON NULL,
    created_at      DATETIME NOT NULL,
    expires_at      DATETIME NOT NULL,    -- 24 hours from creation
    UNIQUE KEY uq_tenant_user_key (tenant_id, user_id, idempotency_key),
    INDEX idx_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 12.3 Idempotency Key Rules

1. Idempotency keys are scoped to `(tenant_id, user_id, idempotency_key)` — a key from one user cannot collide with another user's key.
2. Keys expire after 24 hours; `PruneExpiredIdempotencyKeys` deletes them on schedule.
3. The idempotency key is optional for GET requests (they are naturally idempotent).
4. If a client sends a request with the same key but a different endpoint or body hash, it is rejected with 422 `IDEMPOTENCY_KEY_REUSED`.

---

## 13. FAILED JOB HANDLING

### 13.1 Failed Job Pipeline

```
Job fails (all retries exhausted)
    │
    ├─► Laravel writes to failed_jobs table (MySQL)
    │
    ├─► Job's failed(Throwable $e) method executes:
    │       ├─► Write to failed_job_alerts table
    │       ├─► Log::critical() with structured fields
    │       └─► (for critical jobs) Trigger immediate alert (in-app + email to system admin)
    │
    └─► FailedJobMonitor (scheduled — runs every 5 min):
            ├─► Count failed jobs in last 15 minutes
            ├─► If count > threshold → alert system admin
            └─► Write to health_checks table
```

### 13.2 Failed Job Recovery

| Recovery Path | When | How |
|---|---|---|
| Manual retry (single job) | Job failed due to transient error | `php artisan queue:retry {id}` |
| Bulk retry | Multiple jobs failed (e.g., SMTP outage) | `php artisan queue:retry all --queue=high` |
| Purge | Stale failed jobs after investigation | `php artisan queue:flush` or scheduled `PruneFailedJobs` |
| Investigation | PHI-adjacent job failure | Read `failed_jobs.payload` (contains only IDs, not PHI) |

### 13.3 Failed Job Security

1. `failed_jobs.payload` must never contain PHI. Job constructors are ID-only (see §6.2).
2. Access to `failed_jobs` table is restricted to the `clinic_app` database user with SELECT only. Purge operations use a dedicated DB user.
3. Failed job logs are audited: each failure writes an audit event with `actor_type = 'system'`, `event_type = 'job.failed'`.

### 13.4 Circuit Breaker for External Services

For jobs that call external APIs (email SMTP, SMS gateways, Xoftware X API):

```
External API call failure rate > 50% in last 60 seconds
    │
    └─► CircuitBreaker::open(service_name)
            ├─► New jobs for this service: fail fast (do not call external API)
            ├─► Schedule health check probe every 30 seconds
            └─► On successful probe: CircuitBreaker::halfOpen() → test one real request → if OK: close()
```

Circuit breaker state is stored in Redis (`circuit:{service}:state`). Redis failure = circuit state unknown = treat as closed (fail-safe for circuit breaker).

---

## 14. TENANT / BRANCH / ROLE REALTIME ISOLATION

### 14.1 SSE Authorization Matrix

| User Role | Receives Events For |
|---|---|
| Tenant Admin | All branches within their tenant |
| Branch Staff | Only branches they are a member of |
| Doctor | Their own doctor-specific events + branches they serve |
| Patient (portal) | Only their own user-scoped notifications |
| Unauthenticated | Rejected at connection — no events |

### 14.2 Event Routing Logic

When `SseEventPublisher::publish()` is called, it writes to the `sse_events` table with appropriate scoping:

```
Event scope = TENANT_WIDE
    └─► user_id = NULL, branch_id = NULL
    └─► All connected users in the tenant receive this event
    └─► Example: subscription.state_changed

Event scope = BRANCH_SCOPED
    └─► user_id = NULL, branch_id = {branch_id}
    └─► Only connected users with membership in this branch receive this event
    └─► Example: queue.updated, appointment.created, sms.inbound

Event scope = DOCTOR_SCOPED
    └─► user_id = NULL, branch_id = {branch_id}, doctor_id = {doctor_id}
    └─► Only the specific doctor (filtered server-side) receives this event
    └─► Example: queue.ticket.called

Event scope = USER_SCOPED
    └─► user_id = {user_id}
    └─► Only the specific user's SSE connection receives this event
    └─► Example: notification.new, data_export.ready
```

### 14.3 SSE Worker Filtering

The SSE stream endpoint filters events from the Redis stream before sending:

```php
// Pseudocode for event filtering in SSE worker
foreach ($events as $event) {
    // Tenant isolation — always first check
    if ($event['tenant_id'] !== $resolvedTenantId) continue;

    // Branch isolation
    if ($event['branch_id'] !== null && !in_array($event['branch_id'], $userBranchIds)) continue;

    // Doctor isolation
    if ($event['doctor_id'] !== null && $event['doctor_id'] !== $userDoctorId) continue;

    // User isolation
    if ($event['user_id'] !== null && $event['user_id'] !== $authenticatedUserId) continue;

    // Role filter (capability check)
    if (!$capabilityResolver->canReceiveEvent($user, $event['event_type'])) continue;

    yield $event;
}
```

**Invariant:** Filtering is done server-side. The client receives only the events it is authorized to receive. Broadcasting event IDs to unauthorized clients — even without PHI in the payload — is a security violation.

### 14.4 Subscription State and SSE

When a subscription state changes (`subscription.state_changed` event):

1. Xoftware X fires a webhook → `ProcessSubscriptionWebhookJob` dispatches.
2. Job updates `tenant_subscription_state` in MySQL.
3. Job invalidates Redis subscription cache: `DEL sub:{tenant_id}:state`.
4. Job publishes `subscription.state_changed` SSE event (tenant-scoped).
5. All connected users in the tenant receive the event.
6. React client receives event → calls `GET /api/v1/subscription/status` → updates UI state (subscription banner, read-only mode, capability guards).

**No client needs to poll subscription state.** The SSE push + REST fetch pattern replaces all polling loops.

---

## 15. SUBSCRIPTION / ENTITLEMENT REALTIME UPDATES

### 15.1 Subscription State Propagation Path

```
Xoftware X
    │
    │  POST /api/v1/webhooks/xoftware/subscription
    │  (HMAC-signed, timestamp-validated, idempotent)
    ▼
Xoftware Clinic API
    │
    ├─► ValidateWebhookSignature middleware
    ├─► ValidateWebhookTimestamp middleware
    ├─► WebhookIdempotency middleware
    │
    └─► Dispatch: ProcessSubscriptionWebhookJob → queue: 'critical'
            │
            └─► [Critical Queue Worker]
                    ├─► Update MySQL: tenants.subscription_state, entitlement snapshot
                    ├─► Invalidate Redis: sub:{tenant_id}:state
                    ├─► Publish SSE event: subscription.state_changed
                    ├─► Publish in-app notification to all tenant admins
                    └─► Write audit event: subscription.webhook_processed
```

### 15.2 Subscription Sync Fallback (Scheduled)

When Xoftware X webhooks fail to deliver, the `SyncSubscriptionState` scheduler job (every 5 minutes) polls Xoftware X API for updated subscription state. This prevents the local state from going stale.

If **both** the webhook and the API poll fail, the system retains the last known local subscription state (Gate 0 §20.5). The following rules apply:

| Scenario | Read Operations | Write Operations |
|---|---|---|
| State = ACTIVE (locally cached) | ✅ Allowed | ✅ Allowed |
| State = EXPIRED (locally cached) | ✅ Allowed | ❌ Blocked |
| State = unknown (Xoftware X unreachable, no local cache) | ✅ Read-only (conservative) | ❌ Blocked |

### 15.3 Effective Access After SSE Push

When the React client receives a `subscription.state_changed` event:

1. Client calls `GET /api/v1/auth/me` or `GET /api/v1/subscription/status` to get the new effective access state.
2. Client updates the global access context (React Context or Zustand store).
3. Navigation items, action buttons, and form fields are re-evaluated against new capabilities.
4. Users on EXPIRED tenants see a read-only banner and all write actions are disabled.
5. No page reload is required.

---

## 16. SECURITY CROSS-CUTTING RULES

### 16.1 SSE Endpoint Security

| Rule | Enforcement |
|---|---|
| Auth required | Middleware: `auth` runs before SSE handler |
| Tenant context required | Middleware: `ResolveTenantContext` runs before SSE handler |
| Connection rate limiting | Max 10 new connections per user per minute |
| Heartbeat timeout | Server closes if client does not receive heartbeat ACK within 60 seconds |
| No PHI in stream payload | Verified at `SseEventPublisher::publish()` — payload JSON is validated against a schema allowlist |
| CORS for SSE | `withCredentials: true` requires explicit CORS origin matching; wildcard `*` is prohibited |

### 16.2 Queue Worker Security

| Rule | Enforcement |
|---|---|
| Workers run as non-root | OS user `www-data` (Linux) or equivalent |
| Workers have DB access | Same credentials as web process; not elevated |
| No secrets in job payloads | Job constructors accept only IDs |
| Worker restart on code deploy | Supervisor restarts workers; `php artisan queue:restart` signals graceful restart |
| Worker isolation | Workers do not share memory with web requests; each job is a fresh PHP process |

### 16.3 Scheduled Job Security

| Rule | Enforcement |
|---|---|
| Scheduler runs as non-root | OS-level cron user is the application user |
| No manual input accepted | Scheduler jobs do not read from `$_GET`, `$_POST`, or `$_SERVER` |
| Tenant isolation in jobs | Every data-processing scheduled job calls `TenantContext::require()` or iterates tenants explicitly |
| Audit actor type | Scheduler jobs write audit events with `actor_type = 'scheduler'` |

---

## 17. IMPLEMENTATION GATE MAPPING

This cross-cutting runtime architecture spans multiple implementation gates. Each gate is responsible for implementing the portion of this architecture it uses:

| Gate | Components Used | Notes |
|---|---|---|
| Gate 3 (Appointments) | Queue (appointment emails/SMS), SSE (appointment.created/status_changed), Idempotency (booking) | First live use of SSE + queue |
| Gate 4 (Queue + Visits) | SSE (queue.updated, ticket.called), Redis Streams (SSE buffer) | Real-time queue display |
| Gate 7 (Communications) | Full Email/SMS queue design, Channel adapters, Web Push | Notification bell + all channels |
| Gate 8 (OIDC) | Session security, session invalidation on SSE connection | SSE connections invalidated on logout |
| Gate 9 (Reverb) | Laravel Reverb for bidirectional SMS chat console only | Reverb is narrowed to this use case |
| Gate 11 (Data Exports) | `TenantDataExportJob`, export SSE event, secure download | Full export flow |
| Gate 12 (Xoftware X Integration) | Subscription webhook, `ProcessSubscriptionWebhookJob`, SSE subscription.state_changed | Live subscription realtime updates |
| Gate 14 (Security Hardening) | Rate limiting on SSE, webhook validation hardening, circuit breaker | Cross-gate hardening |

**Phases before Gate 3:** PWA manifest, service worker skeleton, Redis configuration, and worker Supervisor configuration must be put in place. These are infrastructure prerequisites, not domain features.

---

## 18. OPEN HUMAN DECISIONS — REQUIRED BEFORE APPROVAL

The following decisions require explicit human input before this architecture is locked:

| # | Decision | Options | Impact |
|---|---|---|---|
| D-1 | **SSE vs WebSocket adoption** | (a) Adopt SSE as specified here; (b) Keep Reverb for all realtime; (c) Hybrid from the start | Core realtime implementation path |
| D-2 | **SSE max connection lifetime** | (a) 600 seconds (recommended); (b) 300 seconds; (c) 900 seconds | PHP-FPM resource allocation |
| D-3 | **Redis availability failure mode for rate limiting** | (a) Fail-open (allow requests, log bypass); (b) Fail-closed (reject requests) | Availability vs security tradeoff |
| D-4 | **Session driver** | (a) Redis (recommended for performance); (b) MySQL database driver (simpler); (c) Both supported (configurable) | Session durability and performance |
| D-5 | **Subscription webhook source** | (a) Xoftware X fires webhooks directly; (b) Clinic polls Xoftware X API only; (c) Both (webhook primary, poll fallback — recommended) | Subscription realtime accuracy |
| D-6 | **Data export ZIP password delivery** | (a) In-app notification only (recommended — safest); (b) Sent via email; (c) Shown once in browser at request time | Export security vs usability |
| D-7 | **Offline appointment list caching** | (a) Cache appointment IDs + non-PHI summary (recommended — limited); (b) No caching at all; (c) Cache full detail (not recommended) | PWA offline UX vs PHI risk |
| D-8 | **PWA installability scope** | (a) Staff + doctor web app (recommended for Gate 3); (b) Patient portal also installable; (c) Staff only | Who can install the PWA |
| D-9 | **Queue backend in production** | (a) Redis (recommended — matches stack); (b) MySQL database driver (simpler, lower ops); (c) Horizon (Redis with dashboard) | Queue observability and ops |
| D-10 | **Laravel Horizon** | (a) Use Horizon for Redis queue monitoring (recommended for production visibility); (b) Skip Horizon, use basic Supervisor only | Operational queue observability |

---

## 19. ARCHITECTURAL INVARIANTS (CROSS-CUTTING)

The following invariants apply to every gate and every implementation from Gate 3 onward:

| # | Invariant |
|---|---|
| R-1 | SSE payloads contain IDs and metadata only — never PHI, clinical data, financial data, or patient names. |
| R-2 | Authorization is re-evaluated on every SSE reconnect. Previous authorization does not carry over. |
| R-3 | Queue job constructors accept IDs only — never model instances, PHI strings, or raw ciphertext. |
| R-4 | All queue jobs are idempotent by design. Running a job twice must produce the same result as running it once. |
| R-5 | Redis is never the authoritative source of business state. Every Redis entry has a MySQL source of truth. |
| R-6 | Writes are online-required unless explicitly approved and documented per gate. |
| R-7 | PHI must not be stored in service worker cache, IndexedDB, or browser storage without explicit human approval. |
| R-8 | Tenant context in queue jobs and scheduled jobs must be derived server-side — never from job payload. |
| R-9 | Scheduled jobs that process tenant data must enforce tenant isolation identically to web requests. |
| R-10 | Failed jobs must not expose PHI via their payload. Job payload inspection must be safe for operators. |
| R-11 | The circuit breaker state is advisory — a closed circuit does not bypass authorization or business rules. |
| R-12 | SSE and WebSocket (Reverb) are complementary, not competing. SSE handles server-push. Reverb (Gate 9) handles bidirectional chat. |
| R-13 | Subscription state changes propagate via SSE within seconds of the webhook being processed. No client polling loop is needed or permitted for subscription state. |
| R-14 | An expired tenant retains read and export capability. SSE connections for expired tenants remain active but receive only read-compatible events. |

---

*Document Status: DRAFT — awaiting human review.*
*Next step: Human approves or requests changes → Architecture locked → Gemini 3.8 Flash implements → Gemini Pro audits.*
