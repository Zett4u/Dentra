# S1-05 — Cloudflare & Edge Caching Audit

## 1. Inertia.js v2 & Cloudflare Proxy Compatibility

- **Content-Hashed Static Assets (`public/build/assets/*`):**
  - Vite 7 (`v7.3.7`) emits content-hashed JavaScript and CSS bundles (`app-CFpWJYGn.css`, `app-Cnv2ohA9.js`, `index-CWqlgEmS.js`) with a manifest at `public/build/manifest.json`. These static assets are safe for immutable edge caching behind Cloudflare CDN.
- **Dynamic Inertia Responses (`X-Inertia: true` & Initial HTML Visit):**
  - `HandleInertiaRequests::handle()` enforces:
    - `Cache-Control: must-revalidate, no-cache, no-store, private`
    - `Pragma: no-cache`
  - Inertia's middleware also manages `Vary: X-Inertia` and asset version hash comparison (`HandleInertiaRequests::version()`), triggering a `409 Conflict` with `X-Inertia-Location` on asset version mismatch so Cloudflare and browsers never serve stale SPA JSON responses as raw JSON documents.

## 2. Browser Security Headers Preservation

- All Inertia web routes pass through [`App\Http\Middleware\SecurityHeaders`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/SecurityHeaders.php) (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`), verified by `SecurityHeadersTest`.
