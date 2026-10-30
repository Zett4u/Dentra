# S1-07.1B — Cloudflare Edge & Caching Audit

## 1. Dynamic Clinical Endpoints (`Cache-Control: no-store, private`)
- `/app/calendar`, `/app/calendar/slots`, `/app/calendar/events`, and `/app/appointments` are authenticated, tenant- and branch-scoped routes protected by `SecurityHeadersMiddleware`, preventing edge or shared proxy caching of clinical schedule data.

## 2. Static Assets
- Vite production assets (`public/build/assets/*`) use content-hashed filenames (`app-t4DF_ixE.css`, `app-L_4D7EnY.js`) suitable for immutable static asset delivery without stale bundle collisions.

## 3. Content Security Policy Compatibility
- Removed external `fonts.googleapis.com` stylesheet references from `resources/views/app.blade.php` so all stylesheets and fonts satisfy strict `'self'` CSP directives.

