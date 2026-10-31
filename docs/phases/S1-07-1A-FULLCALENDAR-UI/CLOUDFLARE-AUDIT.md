# DENTRA V2 — Phase S1-07.1A Cloudflare Architecture Audit

### 1. Edge & Origin Policy
- All calendar web routes (`/app/calendar`, `/app/calendar/events`, `/app/calendar/slots`, `/app/appointments`) are designated as sensitive clinical endpoints.
- Cloudflare CDN caching is disabled for calendar API responses via `Cache-Control: no-store, private` headers.
- Web Application Firewall (WAF) rules apply to POST `/app/appointments` with CSRF protection and rate-limiting against automated brute-force slot booking.

### 2. Edge Governance Compliance
- Governance Invariant **G0-09** (Cloudflare zero-trust origin rules) and **G0-07** (edge token validation) are maintained pending staging deployment.
- No third-party calendar connections (such as Google Calendar API or external webhook sinks) are active or authorized.
