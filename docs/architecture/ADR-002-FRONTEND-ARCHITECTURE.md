# ADR-002: Frontend Architecture & UI Integration Decision (Inertia v2 + React 19 + TypeScript + Tailwind CSS v4)

**Status:** **PROPOSED — Awaiting Owner Sign-Off Before S1-05 / S1-06 UI Scaffold Installation**  
**Date:** 2026-10-29  
**Context Milestone:** Post-S1-03 Controlled Merge (`sprint0/audit-and-foundation`) / Pre-S1-06 Patient Registry Vertical Slice  
**Refines:** [`ADR-001-STACK-DECISION.md`](file:///home/zendrick/projects/Clinic/docs/architecture/ADR-001-STACK-DECISION.md), [`STACK-MODERNIZATION-ADR.md`](file:///home/zendrick/projects/Clinic/docs/architecture/STACK-MODERNIZATION-ADR.md)  

---

## 1. Context & Problem Statement

Following the completion of S1-01.1 (CI & Test DB Guard), S1-02 (Laravel `12.70.2` Modernization), and S1-03 / S1-03.1 / S1-03.2 (Six-Layer Clinic Role, Credentialing, & Capability Foundation), the next operational milestone is **S1-06 — Legacy-First Patient Registry and Profile Management**.

As observed in [`package.json`](file:///home/zendrick/projects/Clinic/package.json), the DENTRA V2 repository currently contains:
- `vite: ^7.0.7`
- `laravel-vite-plugin: ^2.0.0`
- `tailwindcss: ^4.0.0` and `@tailwindcss/vite: ^4.0.0`
- `axios: ^1.11.0`
- A single Blade view (`resources/views/welcome.blade.php`)
- **No frontend component framework (`react`, `react-dom`, `@inertiajs/react`, `typescript`) installed yet, no `package-lock.json`, and no `inertiajs/inertia-laravel` Composer package.**

Per Section 9 of the S1-03 Merge & Handoff directive:
1. S1-06 must deliver a **usable clinic patient registry interface** (registration drawer/modal, instant search bar, patient profile view with tabs, duplicate warning banner, and masked/authorized contact & medical alert display), not merely internal JSON API endpoints.
2. No new frontend framework may be installed during the S1-03 merge itself.
3. Because **React 19 + TypeScript + Inertia v2** remains `PROPOSED` in [`STACK-MODERNIZATION-ADR.md`](file:///home/zendrick/projects/Clinic/docs/architecture/STACK-MODERNIZATION-ADR.md#L12), this ADR specifies the architectural decision, security trade-offs, compatibility matrix, and bounded proof-of-concept (PoC) gate required before S1-06 UI implementation.

---

## 2. Evaluated Options

| Criterion | Option A: Inertia v2 + React 19 + TypeScript (Recommended) | Option B: Standalone React 19 SPA + Sanctum Cookie API | Option C: Server-Rendered Blade + Alpine.js / Livewire |
|---|---|---|---|
| **Authentication & Session Security** | Uses standard Laravel `web` session + HTTP-only, `SameSite=Lax/Strict` cookies and CSRF tokens; zero bearer tokens stored in `localStorage`/`sessionStorage`. Fits both Xoftware OIDC callback (`web.auth.xoftware.callback`) and local patient portal sessions. | Requires separate CORS/cookie preflight orchestration or Sanctum SPA stateful domain configuration; higher risk of auth state drift between API and router. | Uses standard Laravel session cookies, but struggles with rich interactive clinical workspaces (interactive odontogram SVG, real-time queue board, Smile Studio canvas). |
| **Multi-Tenant & Branch Context Propagation** | `HandleInertiaRequests` middleware shares `TenantContext`, `BranchContext`, and `CapabilityResolver::resolveCapabilities()` props automatically on every page visit and partial reload. | Requires manual client-side state synchronization (`Zustand`/`React Query`) for `/api/tenant`, `/api/navigation`, and `X-Branch-Id` headers on every fetch. | Requires repetitive Blade `@can` directives and ad-hoc AJAX endpoints (repeating Legacy V1's fragmented `ajax_*.php` pattern). |
| **PHI / RA 10173 Privacy Control** | Server-side Inertia Resource/Prop DTOs control exact field serialization per capability (`patients.view` vs `clinical_records.read_limited` vs `clinical_records.read`) before data leaves Laravel; supports `Cache-Control: no-store` on Inertia responses. | Separate API endpoints must be maintained in parallel with client router guards; higher risk of over-fetching PHI in generic JSON payloads. | Server-rendered HTML mixes markup and PHI in a single payload; harder to unit-test prop-level redaction contracts. |
| **Clinical UI Ergonomics (Odontogram, Queue, Registry Drawer)** | Full React 19 component model with strict TypeScript contracts for complex stateful clinical views (Legacy V1 slide-over patient record drawer, treatment card, 32-tooth odontogram, SSE queue board). | Full React 19 component model, but duplicates routing, validation error mapping, and form state boilerplate. | Poor fit for complex client-side canvas/SVG state (odontogram charting and Stage 3 Smile Studio). |

---

## 3. Decision (Proposed for Owner Approval)

Adopt **Option A: Inertia.js v2 (`inertiajs/inertia-laravel: ^2.0`, `@inertiajs/react: ^2.0`) + React 19 (`react: ^19.0`, `react-dom: ^19.0`) + TypeScript (`^5.7`) + Tailwind CSS v4 (`@tailwindcss/vite: ^4.0`)**, while preserving versioned `/api/v1/*` JSON endpoints where headless/SSE/webhook or automated API integration tests require them.

### Architectural Rules for Inertia + React in DENTRA V2
1. **Server Remains the Sole Authorization & Privacy Authority:**
   - Client-side capability flags (`auth.capabilities` shared via `CapabilityResolverService::resolveCapabilities()`) are used **strictly for UI ergonomics** (hiding/disabling unauthorized buttons or tabs).
   - Every Inertia controller action (`GET`, `POST`, `PATCH`, `DELETE`) MUST enforce `ResolveTenantContext`, `ResolveBranchContext`, `EnforceOperationalAccess`, and `PatientPolicy` / `CapabilityResolver::can()` on the server.
2. **Zero Plaintext PHI Leakage in Shared Props or Browser History:**
   - Global shared props (`HandleInertiaRequests::share()`) may include only:
     - Authenticated user ID, display name, role, and verified dentist badge boolean (`is_verified_dentist`).
     - Active `tenant` summary (`id`, `name`, `slug`, `timezone`, `currency`, `subscription_state`).
     - Active `branch` summary (`id`, `name`) and the user's authorized branch switcher list.
     - Boolean capability map (`capabilities: Record<string, boolean>`).
   - **Never** place patient records, decrypted emails/phones, or medical alerts in global shared props.
   - Use Inertia v2 `encryptHistory()` / history clearing on logout or branch switch so browser back-button history cannot expose decrypted PHI after session termination.
3. **Dual-Mode Controller Support or Dedicated Action Services for S1-06:**
   - All S1-06 domain logic (patient registration, normalization, `PatientCryptoService` encryption + HMAC blind indexing, `ChartNumberService` generation, duplicate detection, and audit logging) MUST live in dedicated domain services/actions (`App\Domains\Patient\Services\*` / `Actions\*`) so both Inertia UI requests and JSON API feature tests exercise the exact same domain code path.

---

## 4. Compatibility & Proof-of-Concept (PoC) Requirements (Ticket S1-05 Gate Before S1-06 UI)

Before building the S1-06 Patient Registry UI in React, a bounded frontend foundation ticket (**S1-05**, or Phase 0 of **S1-06**) must verify the following on a single non-clinical health/shell page:

| # | PoC Verification Gate | Target Package / Command | Acceptance Criteria |
|---|---|---|---|
| 1 | **Composer & NPM Compatibility** | `inertiajs/inertia-laravel: ^2.0`, `react: ^19.0.0`, `react-dom: ^19.0.0`, `@inertiajs/react: ^2.0.0`, `@vitejs/plugin-react: ^4.3.0`, `typescript: ^5.7.0` | Compatible with Laravel `12.70.2`, PHP `8.2.35`, and Vite `^7.0.7` (`composer audit` = 0 advisories, `npm audit --omit=dev` = 0 high/critical advisories). |
| 2 | **Deterministic Lockfile & Build** | `npm ci && npm run build` | `package-lock.json` committed; Vite production bundle compiles cleanly with exit code `0`. |
| 3 | **Strict TypeScript Check** | `npx tsc --noEmit` | Zero TypeScript errors across `resources/js/**/*.tsx` with `"strict": true`. |
| 4 | **Linting & Formatting** | `npx eslint resources/js` | Zero lint errors. |
| 5 | **Tenant/Branch/Capability Shell PoC** | `GET /app/health` (or `/patients` shell) | Renders authenticated clinic header showing active Tenant, active Branch switcher (`X-Branch-Id` / session branch binding), and role-filtered navigation items from `NavigationCapabilityModel` without exposing PHI. |

---

## 5. Fallback Strategy (If Owner Defers React/Inertia Installation for S1-06)

If the owner chooses to execute **S1-06** before approving NPM/Composer installation for Inertia v2 + React 19:
- **Phase A (Immediate, Zero New Dependencies):** Deliver S1-06's complete domain services, validation, duplicate detection, field-level privacy redaction DTOs, audit logging, `/api/v1/patients` JSON controllers, and a lightweight server-rendered Blade + Tailwind v4 + vanilla JS/Fetch clinic registry view using the already-installed Vite + Tailwind v4 pipeline.
- **Phase B (Post-ADR-002 Approval):** Mount the React 19 + TypeScript Patient Registry component tree onto the identical S1-06 domain services and DTO contracts with zero backend rewrite.

---

## 6. Approval Sign-Off Checklist

- [ ] **Owner Approval:** Authorize installation of `inertiajs/inertia-laravel` (`composer.json`) and `react`, `react-dom`, `@inertiajs/react`, `typescript`, `@vitejs/plugin-react`, `vitest` (`package.json`) in ticket S1-05 / S1-06.
- [ ] **Branch Selection Rule Confirmation:** Confirm whether branch selection in the browser UI should persist in the authenticated user's server session (validated by `ResolveBranchContext`) in addition to the `X-Branch-Id` request header.
