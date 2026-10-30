# S1-UI-LEGACY-V1-MIRROR — OFFLINE AND RESILIENCE AUDIT

**Sprint Phase:** S1-UI-LEGACY-V1-MIRROR  
**Focus:** Frontend Asset Resilience, Cache Header Enforcement, and Network Degradation Handling

---

## 1. Asset Bundling & Self-Contained Reliability

1. **Self-Contained Font & Icon Assets:**
   - In Legacy V1, icons and stylesheets depended on external CDNs (`cdn.jsdelivr.net`, `unpkg.com`).
   - In DENTRA V2, `bootstrap-icons` is bundled locally via npm and compiled directly by Vite into `public/build/assets/` (`bootstrap-icons-*.woff2`).
   - The application does not fail if external CDNs become unreachable.
2. **Font Fallbacks:**
   - Google Font Inter is loaded with preconnect hints and defined in CSS with complete system font fallbacks:
     `'Inter', ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`.

---

## 2. HTTP Cache Headers & PII Protection

To guarantee that patient directory and intake screens are never cached in proxy servers, edge caches, or browser history:
- `Cache-Control: no-store, no-cache, must-revalidate, private`
- `Pragma: no-cache`
- `Expires: 0`
are enforced across all `/app/*` endpoints.

---

## 3. UI Resilience & Debounce Protection

1. **Debounced Search:**
   - The directory search input implements a 350ms debounce window before querying the backend, preventing server overload and database query thrashing during rapid keyboard input.
2. **Double-Submit Prevention:**
   - The patient registration modal disables the submit button and displays `Saving...` while the Inertia `postRegistration` request is pending.
