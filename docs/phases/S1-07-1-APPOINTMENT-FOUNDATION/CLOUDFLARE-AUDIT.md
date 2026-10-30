# S1-07.1 Appointment Foundation — Cloudflare Edge & Network Audit

## 1. Edge Security Review

- **CSRF Token Protection**: All mutating appointment requests (POST `/app/appointments`) require valid CSRF tokens verified via Laravel middleware.
- **Cache-Control & PHI Protection**: Calendar endpoints `/app/calendar` and `/app/calendar/slots` are served with `Cache-Control: no-store, no-cache, must-revalidate, private` to prevent intermediary proxy or edge caching of clinic schedule data.
- **Header Forgery Immunity**: Tenant and branch contexts are determined strictly server-side from authenticated session state and database memberships. Client-supplied headers (e.g. `X-Branch-Id`) are validated against database memberships, rejecting forged branch identifiers with 403.
- **WAF Rules**: Rate limiting and standard OWASP core rule sets apply to scheduling endpoints to protect against automated slot-scraping and brute-force booking attacks.
