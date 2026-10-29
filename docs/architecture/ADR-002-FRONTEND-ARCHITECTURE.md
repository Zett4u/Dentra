# ADR-002: DENTRA V2 Frontend Architecture & Technology Stack

- **Status:** `ADOPTED` (Verified in Ticket **S1-05 — Frontend Foundation and Patient Registry UI Readiness**)
- **Date Proposed:** 2026-10-29
- **Date Adopted:** 2026-10-29
- **Deciders:** Repository Owner, Principal Software Architect, Senior Laravel Developer, React/TypeScript Engineer, Application Security Reviewer
- **Target Phase:** S1-05 (Frontend Foundation & UI Shell) $\rightarrow$ S1-06 (Patient Registry UI & API) $\rightarrow$ S1-07..S1-10 (Legacy V1 Clinical Parity)

---

## 1. Context and Problem Statement

Through Sprint 0, S1-01/S1-02 (Patient Domain Core, Envelope Encryption, Blind Indexing, Chart Numbering), and S1-03 (`cbab5b2` — 7-Factor Clinic Role & Capability Matrix, Dentist Credentialing, Cache Invalidation), **DENTRA V2** established a verified Laravel 12.70.2 backend foundation (`210` passing PHPUnit tests at S1-03 merge, expanded to `217` passing PHPUnit tests in S1-05).

Prior to S1-05, the repository had only a minimal Vite 7 + Tailwind CSS v4 asset pipeline (`resources/js/app.js`, `resources/css/app.css`) with no interactive UI framework installed. Starting with **S1-06 (Patient Registry — Legacy Parity First Module)**, DENTRA V2 requires a high-productivity, accessible, strongly-typed clinical user interface capable of:
1. Rendering complex stateful dental workflows (Patient Registry, Duplicate Detection Override modals, Multi-chair Appointment Queue, Interactive Odontogram / Tooth Charting, Chairside Treatment Notes, Split-Tender Billing).
2. Enforcing server-driven authorization (`NavigationCapabilityModel`, `CapabilityResolverService`, `PatientPolicy`) and strict tenant/branch context boundaries without duplicating security logic on the client.
3. Operating cleanly behind Cloudflare CDN/WAF and alongside Laravel Octane without leaking PHI or storing bearer tokens in `localStorage` or `sessionStorage`.

---

## 2. Options Considered

| Option | Stack | Strengths | Weaknesses / Risks |
| :--- | :--- | :--- | :--- |
| **Option A (Adopted)** | **Laravel 12 + Inertia.js v2 + React 19 + TypeScript (Strict) + Tailwind CSS v4 + Vite 7** | Single-codebase routing and session auth (HttpOnly cookies, zero client token storage); strongly-typed props from Laravel controllers (`HandleInertiaRequests`); ideal for highly interactive 2D SVG Odontogram and real-time SSE queue updates in React. | Requires discipline in `HandleInertiaRequests` to prevent exposing PHI in global shared props (enforced via lazy closures and automated tests in `FrontendFoundationTest`). |
| **Option B** | **Laravel 12 + Livewire 3 + Alpine.js + Blade + Tailwind CSS v4** | Pure PHP templates; minimal JS build step. | High chattiness and DOM-diffing overhead on complex client-side canvas/SVG interactions (interactive dental odontogram, multi-chair drag/drop appointment calendar). |
| **Option C** | **Decoupled Next.js / Standalone SPA + Sanctum Bearer API** | Separate frontend deployment artifact. | Introduces CORS complexity, dual routing tables, token storage risks in browser storage, and duplicated state synchronization. |

---

## 3. Adopted Decision & Installed Package Inventory (S1-05)

We adopt **Option A: Laravel 12.70.2 + Inertia.js v2 + React 19 + TypeScript (Strict) + Tailwind CSS v4 + Vite 7**.

### 3.1 Verified Installed Package Matrix (`composer.lock` & `package-lock.json`)

| Layer | Package | Locked Version | License | Verification Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Backend Adapter** | `inertiajs/inertia-laravel` | `v2.0.28` | `MIT` | `composer validate --strict` (0 errors), `composer audit` (0 advisories) |
| **Frontend Adapter** | `@inertiajs/react` | `2.3.29` | `MIT` | `npm ci` & `vite build` (`0` errors) |
| **UI Runtime** | `react` / `react-dom` | `19.3.1` | `MIT` | React 19 JSX transform (`react-jsx`) verified |
| **Type Checker** | `typescript` | `5.9.3` | `Apache-2.0` | `npx tsc --noEmit` (`strict: true`, `noUncheckedIndexedAccess: true`, exit code `0`) |
| **Bundler** | `vite` / `@vitejs/plugin-react` | `7.3.7` / `5.2.0` | `MIT` | `npm run build` (`792` modules transformed, `public/build/manifest.json` emitted) |
| **Styling** | `tailwindcss` / `@tailwindcss/vite` | `4.0.0` | `MIT` | CSS-first `@import 'tailwindcss'` + `@source` scanning `.blade.php`, `.ts`, `.tsx` |
| **Linting** | `eslint` / `typescript-eslint` / `eslint-plugin-react-hooks` | `9.39.5` / `8.72.1` / `5.2.0` | `MIT` | `npm run lint` (`0` errors, enforces `no-restricted-globals` on `localStorage`/`sessionStorage`) |
| **Component Testing** | `vitest` / `@testing-library/react` / `jsdom` | `5.0.5` / `16.3.3` / `26.1.0` | `MIT` | `npm run test` (`7` passed, `0` failed; `npm audit` = `0` vulnerabilities) |
| **Browser E2E Testing** | `@playwright/test` | `1.64.1` | `Apache-2.0` | `npx playwright test` (`1` passed in real headless Chromium against live server) |

---

## 4. Security, Privacy (RA 10173), and Tenancy Guardrails

1. **Authentication & Session Transport:**
   - Browser sessions use Laravel's stateful `web` guard with `HttpOnly`, `SameSite=Lax`, `Secure` (in production) encrypted session cookies.
   - **Strict Prohibition:** OAuth2 access tokens, refresh tokens, or API bearer tokens must **NEVER** be stored in `localStorage` or `sessionStorage`. Enforced statically by ESLint (`no-restricted-globals` / `no-restricted-properties`) and dynamically by Playwright E2E assertions (`window.localStorage.length === 0` and `window.sessionStorage.length === 0`).
2. **Tenant & Branch Context Propagation (`HandleInertiaRequests`):**
   - `HandleInertiaRequests` evaluates shared props via lazy closures **after** `ResolveTenantContext` (`tenant.context`) and `ResolveBranchContext` (`branch.context`) have executed.
   - Unauthenticated or non-tenant requests receive `auth: null`, `tenant: null`, `branch: null`, `capabilities: []`, `navigation: null` (verified by `FrontendFoundationTest::test_public_login_inertia_page_never_exposes_authenticated_or_tenant_props`).
   - Authenticated Inertia responses enforce `Cache-Control: must-revalidate, no-cache, no-store, private` and `Pragma: no-cache`.
3. **Zero PHI in Global Shared Props:**
   - Patient records, encrypted payloads, and blind indexes must **NEVER** be placed in `HandleInertiaRequests::share()`.
   - Patient lists must use masked contact fields (`+63 917 *** **42`) and explicit capability gates (`patients.list` + `patients.view`).
4. **Authoritative Server-Side Authorization:**
   - UI capability flags (`capabilities['patients.create']`, `permissions.canViewMedicalAlerts`) are purely UX conveniences. Every controller action and API endpoint enforces `CapabilityResolver` and `PatientPolicy` server-side (`403 Forbidden`).

---

## 5. Historical Pint Baseline Reconciliation (S1-03 vs S1-03.1 / S1-03.2 / S1-05)

- **S1-03 Initial Closure (`e70c14d`):** Full-repository `./vendor/bin/pint --test` reported **`70` style issues across `197` PHP files** (all in untouched Sprint 0 / S1-01 / S1-02 files).
- **S1-03.1 (`f7e7f91`), S1-03.2 (`8b692ad`), and S1-03 Merge (`cbab5b2`):** During S1-03.1, `4` security test files (`ClinicRoleAndCapabilityTest.php`, `PatientAuthorizationTest.php`, `PatientCapabilityTest.php`, `PatientSecurityPolicyTest.php`) were modified and formatted with Pint, reducing the untouched Sprint 0 style issue count by `4` (`70 - 4 = 66` style issues across `197` files).
- **S1-05 (`feature/s1-05-frontend-foundation`):** Added/modified `5` PHP files (`bootstrap/app.php`, `routes/web.php`, `app/Http/Middleware/HandleInertiaRequests.php`, `app/Http/Controllers/Web/FrontendFoundationController.php`, `tests/Feature/Frontend/FrontendFoundationTest.php`). All `5` changed PHP files pass `./vendor/bin/pint --test` with **`0` issues**, leaving the untouched historical Sprint 0 style count at **`66` style issues across `202` total PHP files**.

---

## 6. S1-05 Reusable Component Catalog for S1-06 Patient Registry

| Component Path | Exported Symbol | S1-06 Patient Registry Reuse Contract |
| :--- | :--- | :--- |
| `resources/js/Components/ui/AppShellLayout.tsx` | `AppShellLayout` | Primary authenticated clinic workspace shell with tenant/branch badges, capability-driven sidebar, and subscription state banner. |
| `resources/js/Components/ui/PageHeader.tsx` | `PageHeader` | Heading bar for `/app/patients` with `+ Register New Patient` action slot. |
| `resources/js/Components/ui/Button.tsx` | `Button` | Accessible button variants (`primary`, `secondary`, `outline`, `danger`, `ghost`) with `isLoading` spinner. |
| `resources/js/Components/ui/InputField.tsx` | `InputField`, `SelectField` | Form fields with linked `aria-invalid` and `aria-describedby` server validation error rendering. |
| `resources/js/Components/ui/SearchInput.tsx` | `SearchInput` | Search bar for deterministic blind-index queries (`chart_number`, `last_name`, `mobile`). |
| `resources/js/Components/ui/DataTable.tsx` | `DataTable` | Typed patient directory table with integrated loading, empty, and error states and keyboard row navigation. |
| `resources/js/Components/ui/Drawer.tsx` | `Drawer` | Slide-over modal dialog used for both the **New Patient Registration Form** and the **Patient Profile Quick-View Drawer**. |
| `resources/js/Components/ui/StateFeedback.tsx` | `AlertBanner`, `EmptyStateCard`, `ErrorStateCard`, `LoadingSkeletonTable` | Standardized feedback banners, including the `POTENTIAL_DUPLICATE_PATIENT` warning and RA 10173 SPI allergy alert banner. |
