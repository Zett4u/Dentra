# S1-07.2 Open-Time Appointments & Walk-In Intake — Cloudflare Edge Audit

## 1. Edge & Proxy Compatibility Assessment

The deployment of real Open-Time and Walk-In intake endpoints was audited against Cloudflare Edge proxy and caching configurations.

---

## 2. Findings & Header Verification

1. **No-Store Dynamic Endpoints**:
   - `POST /app/walk-ins`: Returns `Cache-Control: no-cache, private`, preventing intermediate proxy caching of intake transactions.
   - `GET /app/walk-ins/today`: Dynamic real-time count endpoint enforcing `no-cache, private`.
   - `GET /app/calendar/events`: Explicitly invalidates stale calendar caches upon mutation.

2. **Server-Sent Events (SSE) Buffering**:
   - `GET /api/v1/sse/calendar` enforces `X-Accel-Buffering: no` and `Content-Type: text/event-stream; charset=utf-8`.
   - Cloudflare proxy configurations preserve streaming responses without premature chunk truncation or proxy timeout disconnects (heartbeats dispatched every 15 seconds).

3. **WAF & Security Headers**:
   - All responses include `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and strict Content Security Policy (`CSP`).
   - Idempotency key headers and JSON payload payloads conform to standard WAF rules without triggering false positive rate limits.
