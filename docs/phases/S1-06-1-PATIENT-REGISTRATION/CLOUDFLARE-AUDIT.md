# S1-06.1 — Cloudflare Edge & Proxy Configuration Audit

## 1. Edge Security Profile

| Security Control | Cloudflare Setting | DENTRA V2 Application Enforcement |
| :--- | :--- | :--- |
| **HTTPS Strict Transport Security (HSTS)** | Max-Age: 31,536,000s (1 year), includeSubDomains, preload. | Enforced in `SecurityHeaders` middleware. Non-TLS traffic redirected automatically. |
| **WAF Managed Rules** | OWASP Top 10 + Cloudflare Managed Ruleset (Block on anomaly score $\ge 25$). | Application-level regex validation in `StorePatientRequest` rejects unescaped tags and control characters. |
| **Cache Rules for Application Routes** | Bypass Cache for `/app/*`, `/api/*`, `/dev/*`, and `/login`. | Enforced via `HandleInertiaRequests` headers: `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache`. |
| **Cloudflare Turnstile (Bot Management)** | Gated on public endpoints. | Public login gateway is ready for Turnstile token verification in production. |
| **Content Security Policy (CSP)** | Enforced via HTTP response headers. | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self';` |
| **Origin Cloaking** | Authenticated Origin Pulls (mTLS). | Direct origin IP access blocked. All traffic must ingress through Cloudflare edge proxy. |
