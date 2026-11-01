# S1-07.3 Cloudflare & Edge Network Audit

## 1. Edge Caching & Route Classification
- **Mutating Endpoints**:
  - `POST /app/appointments/{id}/confirm`
  - `POST /app/appointments/{id}/cancel`
  - `POST /app/appointments/{id}/no-show`
- **Cache-Control Headers**:
  All lifecycle status mutation routes emit `Cache-Control: no-cache, no-store, must-revalidate, private` and `Pragma: no-cache`. Cloudflare Edge caches are explicitly bypassed (`CF-Cache-Status: BYPASS`).

## 2. Server-Sent Events (SSE) Edge Compatibility
- `GET /app/calendar/events-stream`:
  - Uses `X-Accel-Buffering: no` to prevent proxy buffering.
  - Periodic heartbeat ping (`: heartbeat\n\n`) every 15 seconds prevents Cloudflare 100-second idle connection timeouts.
  - SSE events trigger client-side calendar refetch via Inertia partial reloads or direct event invalidation without requiring edge cache purge requests.

## 3. Web Application Firewall (WAF) & Rate Limiting
- Lifecycle mutation routes require valid CSRF tokens (`X-XSRF-TOKEN`) and session cookies.
- Rate limiting policy: Standard clinic staff operations are capped at 60 requests/minute per authenticated user IP, preventing automated status manipulation scripts.
