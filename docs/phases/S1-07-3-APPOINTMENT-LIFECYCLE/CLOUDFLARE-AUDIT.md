# S1-07.3 Cloudflare & Edge Network Audit

## 1. Edge Caching & Route Classification
- **Mutating Endpoints**:
  - `POST /app/appointments/{id}/confirm`
  - `POST /app/appointments/{id}/cancel`
  - `POST /app/appointments/{id}/no-show`
- **Cache-Control Headers**:
  All lifecycle status mutation routes emit `Cache-Control: no-cache, no-store, must-revalidate, private` and `Pragma: no-cache`. Cloudflare Edge caches are explicitly bypassed (`CF-Cache-Status: BYPASS`).

## 2. Server-Sent Events (SSE) Edge Compatibility
- Authoritative SSE Route: `GET /app/calendar/stream` (registered in `routes/web.php` to `CalendarStreamController::stream`)
- **Proxy Buffering & Edge Timeouts**:
  - Emits `X-Accel-Buffering: no` and `Content-Type: text/event-stream` to disable NGINX and edge proxy buffering.
  - Emits periodic heartbeat comments (`: heartbeat\n\n`) every 15 seconds, preventing Cloudflare 100-second idle connection timeouts.
  - SSE events trigger client-side calendar invalidation and partial fetches without requiring Cloudflare edge cache purge API calls.

## 3. Web Application Firewall (WAF) & Rate Limiting
- Lifecycle mutation routes require valid CSRF tokens (`X-XSRF-TOKEN`), session cookies, and tenant/branch context headers.
- Rate limiting policy: Standard clinic staff operations are capped at 60 requests/minute per authenticated user IP, preventing automated status manipulation scripts.

## 4. Edge Verification Status
> [!IMPORTANT]
> **Cloudflare Live Edge Behavior Status: NOT VERIFIED without real staging proxy deployment.**
> The edge caching policies, SSE connection persistence, buffer bypass (`X-Accel-Buffering: no`), and Cloudflare WAF rate-limiting rules have been audited and coded to standard edge specification. However, actual edge performance, TLS termination, and proxy buffer bypass cannot be verified without deployment to a real staging environment connected to live Cloudflare enterprise edge proxies.
