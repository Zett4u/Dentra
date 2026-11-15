# WS1-020: Server-Sent Events (SSE) Security, Reconciliation & Resilience Architecture

**Document Reference:** `docs/WS1-020-SSE-SECURITY-AND-RECONCILIATION.md`  
**Workstream:** WS1 — DENTRA V2  
**Target Services:** `GET /api/v1/sse`, `useClinicRealtime.ts`, `SseReconciliationService`, `RedisStreamService`  
**Security Standard:** RA 10173 (Data Privacy Act of 2012) & Enterprise Multi-Tenant Boundary  

---

## 1. Security & Isolation Model

### 1.1 Authentication & Session Protection
The SSE streaming endpoint (`GET /api/v1/sse`) is protected through layered authentication:
1. **Cookie-Based Web Session:** Authenticated Inertia application sessions utilize encrypted HTTP-only session cookies (`dentra-v2-staging-session`) over TLS.
2. **Bearer Token Fallback:** API and automated agents can pass `Authorization: Bearer <token>` or `?token=<personal_access_token>`.
3. **Explicit 401 Disconnection:** Unauthenticated connection attempts are rejected immediately before output buffering starts.

### 1.2 Tenant-Scoped Authorization Boundary
Events are strictly isolated by tenant identity:
- Monitored Redis Stream: `dentra:events:tenant:{tenant_id}`.
- Reconciled Database Table: `sse_events` where `tenant_id = :tenant_id`.
- Branch Filtering: Non-admin workforce users (e.g. branch doctors, reception staff) only receive events matching their active authorized `branch_id` assignments. Administrative and clinic-wide events (`branch_id = null`) are visible to authorized tenant workforce.
- Cross-Tenant Poisoning Defense: A client cannot request or listen to another tenant's event stream.

### 1.3 PHI-Free Event Invariant
Under Philippine RA 10173 and clinical privacy compliance:
- **Zero Patient Health Information (PHI) in Streams:** Event payloads never carry patient names, phone numbers, treatment descriptions, medical notes, or tooth diagnostic records.
- **Reference-Only Payloads:** Events transmit only lifecycle triggers (e.g., `subscription_state`, `version`, `plan_code`, or entity IDs `appointment_id`, `ticket_id`).
- When a client receives a signal, the client refetches authoritative data through authenticated, authorized REST endpoints.

---

## 2. Gap Detection, Cursor Tracking & Event Replay

### 2.1 Reconnection with `Last-Event-ID`
When a browser disconnects (due to network glitch, laptop lid close, or bounded cycle timeout):
1. Native `EventSource` automatically attempts reconnection after 1500ms (`retry: 1500`).
2. The browser automatically includes the HTTP request header:
   ```http
   Last-Event-ID: 4
   ```
3. `SseReconciliationService` checks:
   - **Fast Path (Redis Stream):** Reads `xrange` on `dentra:events:tenant:{tenantId}` for entries after `4`.
   - **Authoritative Fallback (MySQL `sse_events`):** If Redis stream is expired or empty, queries `sse_events` where `tenant_id = ? AND id > 4 ORDER BY id ASC`.

### 2.2 Buffer Overflow & Forced Full Refetch
If a client has been disconnected for hours and the missed event count exceeds `200` (`MAX_REPLAY_LIMIT`):
1. The server emits:
   ```text
   event: reconciliation_required
   data: {"action":"reconciliation_required","last_event_id":4,"message":"Event gap exceeds buffer limit (200). Refetch authoritative state via REST."}
   ```
2. The frontend hook `useClinicRealtime` catches `reconciliation_required` and immediately triggers a full Inertia partial reload:
   ```typescript
   router.reload({ only: ['effectiveAccess', 'navigation', 'capabilities', 'tenant'] });
   ```

---

## 3. Resilience & Worker Protection in PHP-FPM / Octane

In PHP runtime environments (FrankenPHP, Octane, PHP-FPM), long-lived SSE connections can exhaust worker pools if left open indefinitely.

### 3.1 25-Second Bounded Connection Lifecycle
Each connection runs for a maximum of 25 seconds before gracefully completing:
```text
: cycle_reconnect cursor: 5
```
Because the server issued `retry: 1500\n` upon opening:
1. The browser closes the completed connection cleanly.
2. In 1.5 seconds, the browser transparently reconnects with `Last-Event-ID: 5`.
3. Worker execution time is strictly bounded, memory leaks are eliminated, and proxy timeouts (such as Cloudflare's 100-second idle limit) are avoided.

### 3.2 15-Second Heartbeat (`: heartbeat\n\n`)
Every 15 seconds, the server sends an SSE comment (`: heartbeat\n\n`). This maintains TCP keep-alive through intermediate load balancers (Traefik, Nginx, Dokploy reverse proxies) and prevents connection reset errors.
