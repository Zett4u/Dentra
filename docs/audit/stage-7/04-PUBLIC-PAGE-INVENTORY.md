# Stage 7 — Public Page Inventory & Public Healthcare SaaS Design System

**Project:** DENTRA V2 Clinical Platform (`/home/zendrick/projects/Clinic`)  
**Scope:** Stage 7 Phase A & B Read-Only Audit (`s7-fe-public-audit`)  
**Date:** 2026-11-18  
**Live Server Audited:** `http://127.0.0.1:8000`  

---

## 1. Executive Summary

DENTRA V2 possesses a mature authenticated clinical platform across scheduling, reception queue operations, chairside encounters, interactive odontograms, invoicing/packages, and tenant administration, yet its **public surface lacks a unified gateway and design system**:

1. **No Public Root Gateway:** Unauthenticated requests to `GET /` immediately `302` redirect to `/login` (`app/Http/Controllers/Web/FrontendFoundationController.php:54-58`), while `resources/views/welcome.blade.php` sits orphaned as unmodified stock Laravel boilerplate referencing `laravel.com/docs`, `laracasts.com`, and `cloud.laravel.com`.
2. **Broken Invitation & Password-Reset Feedback Contracts:** `FrontendFoundationController::loginNotice()` (`L89-102`) drops `session('success')` (redirected from `PasswordResetController::resetPassword()` at `L86`) and `$request->query('login_hint')` (redirected from `showWorkforceInvitation()` at `L1387-1390`). `LoginNotice.tsx` lacks `success`, `loginHint`, `workforce_invitation_ready` banner handling, and friendly error mappings for `INVITATION_*` and `UNAUTHORIZED_ROLE` — verified live via headless Playwright.
3. **`— Laravel` Browser Title Leakage & Missing Assets:** `.env:1,95` and `.env.example:1,76` define `APP_NAME=Laravel` and `VITE_APP_NAME="${APP_NAME}"`, causing `resources/js/app.tsx:6,75` to append `— Laravel` to every browser tab `<title>`. `public/favicon.ico` is `0` bytes, `Inter` font files are not loaded despite `--font-sans: 'Inter', ...`, and `public/images/brand/dominguez-logo-full.png` remains in shared brand assets.
4. **Fragmented Public Auth & Patient Portal Styling:** `LoginNotice.tsx`, `ResetPassword.tsx`, and `PatientConfirmation.tsx` do not share a layout, heading hierarchy (`ResetPassword.tsx:32` starts at `<h2>` with no `<h1>`), palette (`PatientConfirmation.tsx:222` uses `bg-blue-600`, `ResetPassword.tsx` uses `#122a50`, `LoginNotice.tsx` uses `#0f766e`), or form accessibility conventions (`htmlFor`/`id`, `role="alert"`).
5. **Operational Kiosk Display Requires Dedicated Handling:** `Queue/PublicDisplay.tsx` is intentionally a dark waiting-room TV screen (`#071120`/`#0b192e`) and must **not** receive SaaS marketing chrome, though it exhibits a real timezone bug (declared `branchTimezone` prop unused in `L40-47, 72-79`), silent poll-error masking (`L141-175, 415-418`), and tablet `overflow-hidden` clipping risk (`L256`).

---

## 2. Blade, Asset Pipeline, CSS & Brand Asset Inventory

### 2.1 Blade Templates (`resources/views/`)

| File | Lines | Purpose | Findings |
| :--- | :---: | :--- | :--- |
| `resources/views/app.blade.php` | 1–22 | Root Inertia HTML shell | Loads `manifest.json`, `/images/brand/logo-192.png`, `theme-color="#122a50"`, `@vite(['resources/css/app.css', 'resources/js/app.tsx'])`, `@inertiaHead`. Missing `<link rel="icon">` pointing to a populated icon (`public/favicon.ico` is `0` bytes) and does not load any `@fontsource/inter` or stylesheet for `Inter`. |
| `resources/views/welcome.blade.php` | 1–277 | Orphaned Laravel starter page | Completely unused stock Laravel Blade view linking to `/dashboard`, `laravel.com/docs`, `laracasts.com`, and `cloud.laravel.com` (`Instrument Sans` font). Should be removed or replaced cleanly by Inertia/public architecture. |
| `resources/views/emails/appointment_confirmation.blade.php` | 1–82 | Patient appointment confirmation email | Uses `#122a50` navy header (`L12`) and `#2563eb` bright-blue CTA button (`L58`) instead of clinical teal (`#0d9488`/`#0f766e`), creating visual drift with `LoginNotice` and `AppShellLayout`. |
| `resources/views/emails/clinic_transactional.blade.php` | 1–69 | Generic clinic transactional email | Same `#122a50` navy header (`L11`) + `#2563eb` CTA button (`L50`) pattern. |

### 2.2 CSS, Build Config & Brand Assets

- **`package.json` (`L1–43`):** React `^19.3.1`, `@inertiajs/react` `^2.3.29`, Tailwind CSS v4 (`tailwindcss` `^4.0.0`, `@tailwindcss/vite` `^4.0.0`), `bootstrap-icons` `^1.13.2`, `@fullcalendar/react` `^7.1.3`, `axios` `^1.11.0`, TypeScript `^5.9.3`, Vite `^7.0.7`, Vitest `^5.0.5`, Playwright `^1.64.1`.
- **`vite.config.js` (`L1–25`):** Compiles `resources/css/app.css`, `resources/js/app.js`, and `resources/js/app.tsx`; `@` alias maps to `/resources/js`.
- **`resources/css/app.css` (`L1–19`):** Imports Tailwind v4, `bootstrap-icons`, FullCalendar classic theme stylesheets, `./legacy-theme.css`, `./clinic-calendar.css`. Defines `@theme { --font-sans: 'Inter', ui-sans-serif, system-ui, ... }` (`L16–18`), **without bundling Inter** (`@fontsource/inter` absent from `package.json`), falling back silently to OS system fonts.
- **`resources/css/legacy-theme.css` (`L1–95`):** Defines authoritative DENTRA clinical palette tokens:
  - Navy scale: `--legacy-navy-950: #0e2238`, `--legacy-navy-900: #122a50`, `--legacy-navy-850: #16304d`, `--legacy-navy-800: #1a365d`, `--legacy-navy-700: #354a78`
  - Accents: `--legacy-gold-500: #c5a059`, `--legacy-gold-600: #b08c46`, `--legacy-cyan-600: #2897b3`
  - Surfaces & statuses: `--legacy-page-bg: #f4f7fb`, `--legacy-card-border: #dfe6e8`, `--legacy-success: #198754`, `--legacy-warning: #f59e0b`, `--legacy-danger: #dc3545`
- **`resources/js/app.tsx` (`L1–95`):**
  - `L6`: `const appName = import.meta.env.VITE_APP_NAME || 'DENTRA V2 Clinical Platform';`
  - `L75`: `title: (title) => (title ? `${title} — ${appName}` : appName)`
  - `.env:1,95` & `.env.example:1,76`: `APP_NAME=Laravel`, `VITE_APP_NAME="${APP_NAME}"` -> causes `"— Laravel"` to appear on every Inertia browser tab `<title>`.
  - `L90–93`: Progress bar uses `#0f766e` (`teal-700`).
- **Public static assets:**
  - `/home/zendrick/projects/Clinic/public/favicon.ico`: **`0` bytes** (verified via `ls -la`).
  - `/home/zendrick/projects/Clinic/public/manifest.json`: `"name": "DENTRA Clinical Platform"`, `"start_url": "/app/calendar"`, `"theme_color": "#122a50"`, icons `/images/brand/logo-192.png`, `logo-512.png`, `logo-wbg.png`. Note description still cites `"Dentra Manila Dental Clinic Management and Appointment System"`.
  - `/home/zendrick/projects/Clinic/public/images/brand/`: Contains `logo-192.png`, `logo-512.png`, `logo-wbg.png`, plus `dominguez-logo-full.png` (`603,164` bytes — residual practice-specific branding artifact).

---

## 3. Unauthenticated & Public Route Inventory (`routes/web.php:40–73`)

| Method & URI | Route Name | Controller / Action | Inertia Component / Response | Auth / Middleware |
| :--- | :--- | :--- | :--- | :--- |
| `GET /` | `home` | `FrontendFoundationController::root` (`L54–83`) | Unauth: `302` redirect to `/login`; Auth: role dispatch (`foundation`, `dcc.index`, `staff.dashboard`) or `login?error=UNAUTHORIZED_ROLE` | Public entry |
| `GET /health` | `web.health` | `HealthCheckController::__invoke` | JSON readiness check (`status`, `checks`, `central_integration`) | Public telemetry |
| `GET /auth/xoftware-redirect` | `web.auth.xoftware.redirect` | `XoftwareOAuthController::redirect` | `302` redirect to Xoftware X OIDC `/oauth/authorize` with PKCE S256 (`?provider=` forwarded if provided) | Public OAuth |
| `GET /auth/xoftware-callback` | `web.auth.xoftware.callback.get` | `XoftwareOAuthController::callback` | Exchanges authorization code + verifies ID token / nonce, establishes clinic session | Public OAuth |
| `POST /auth/xoftware-callback` | `web.auth.xoftware.callback` | `XoftwareOAuthController::exchangeCode` | Code exchange handler | Public, `throttle:10,1` |
| `GET\|POST /logout` | `logout` | `XoftwareOAuthController::logout` | `POST` invalidates session; `GET` safely redirects to `home` without CSRF-less logout | Mixed |
| `GET /login` | `login` | `FrontendFoundationController::loginNotice` (`L89–102`) | `Auth/LoginNotice` | Public UI |
| `POST /login` | `login.post` | `XoftwareOAuthController::directLogin` | Password verification via Xoftware Central (`SEC-S6-01` hardened) | Public submit |
| `GET /reset-password/{token}` | `password.reset` | `PasswordResetController::showResetForm` | `Auth/ResetPassword` (`token`, `email`) | Public UI |
| `POST /reset-password` | `password.update` | `PasswordResetController::resetPassword` | Resets Central/local password, redirects to `login` with `with('success', ...)` | Public, `throttle:10,1` |
| `GET /confirm-appointment` | `web.appointment.confirm.view` | `PatientAppointmentConfirmationController::show` | `Appointments/PatientConfirmation` (`viewState`, `appointment`, `message`, `canConfirm`, `googleCalUrl`) | Public token UI |
| `POST /confirm-appointment` | `web.appointment.confirm.submit` | `PatientAppointmentConfirmationController::confirm` | Replay-safe idempotent JSON API | Public, `throttle:20,1` |
| `GET /display/{tenantSlug}/{branchSlug}` | `web.queue.display` | `PublicQueueDisplayController::display` | `Queue/PublicDisplay` (Zero-PHI waiting room display) | Public kiosk UI |
| `GET /display/{tenantSlug}/{branchSlug}/state` | `web.queue.display.state` | `PublicQueueDisplayController::publicState` | Zero-PHI JSON polling feed | Public kiosk API |
| `GET /invitations/workforce/{token}` | `web.invitations.workforce.show` | `FrontendFoundationController::showWorkforceInvitation` (`L1349–1391`) | Redirects to `login` with `error=INVITATION_*` or `notice=workforce_invitation_ready&login_hint=...` | Public token |
| `POST /invitations/workforce/{token}/accept` | `web.invitations.workforce.accept` | `FrontendFoundationController::acceptWorkforceInvitation` | JSON/Redirect acceptance | `auth` middleware |
| `POST /dev/session-login` | `dev.session.login` | `FrontendFoundationController::establishDevSession` | Hard-blocked `404` outside `local`/`testing` | Dev/test only |

**Unauthenticated Inertia Shared Props Check (`HandleInertiaRequests.php:1–276`):**  
Verified via live Playwright inspection on `/login`, `/reset-password/sample-token`, and `/confirm-appointment?token=invalid`: unauthenticated requests strictly receive `auth: null`, `tenant: null`, `branch: null`, `capabilities: []` (0 items), `navigation: null`, `effectiveAccess: null`. Zero tenant or clinical PHI leaks on public pages.

---

## 4. Before-Redesign Baseline Screenshots & Live Telemetry

All 7 baseline screenshots were captured cleanly via headless Chromium / Playwright against `http://127.0.0.1:8000` into `docs/audit/stage-7/screenshots/before/`:

| Screenshot File | Route & Query Tested | Viewport | HTTP | Console / Network Errors | `scrollWidth / innerWidth` | Overflow | Observed `<title>` & Top Heading |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| [before-login-1440.png](file:///home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/before/before-login-1440.png) | `/login` | `1440x900` | `200` | `0` / `0` | `1440 / 1440` (`h: 1174`) | `false` | `"Sign In — DENTRA V2 Clinical Platform — Laravel"`, `<h1>` `30px / 900` |
| [before-login-768.png](file:///home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/before/before-login-768.png) | `/login` | `768x1024` | `200` | `0` / `0` | `768 / 768` (`h: 1174`) | `false` | Same as above |
| [before-login-390.png](file:///home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/before/before-login-390.png) | `/login` | `390x844` | `200` | `0` / `0` | `390 / 390` (`h: 1240`) | `false` | Same (`<h1>` `24px / 900`) |
| [before-reset-1440.png](file:///home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/before/before-reset-1440.png) | `/reset-password/sample-token?email=doctor@clinic.com` | `1440x900` | `200` | `0` / `0` | `1440 / 1440` (`h: 900`) | `false` | `"Reset Password — DENTRA V2 — Laravel"`, `h2` (`24px / 700`, **no `<h1>`**) |
| [before-reset-390.png](file:///home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/before/before-reset-390.png) | `/reset-password/sample-token?email=doctor@clinic.com` | `390x844` | `200` | `0` / `0` | `390 / 390` (`h: 844`) | `false` | Same (`<h2>` only, no `<h1>`) |
| [before-confirm-1440.png](file:///home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/before/before-confirm-1440.png) | `/confirm-appointment?token=invalid` | `1440x900` | `200` | `0` / `0` | `1440 / 1440` (`h: 900`) | `false` | `"Appointment Confirmation — Dentra Dental Aesthetics — Laravel"`, `<h1>` `24px / 900` |
| [before-confirm-390.png](file:///home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/before/before-confirm-390.png) | `/confirm-appointment?token=invalid` | `390x844` | `200` | `0` / `0` | `390 / 390` (`h: 844`) | `false` | Same (`<h1>` `20px / 900`) |

### Additional Live Playwright Flow Probes

1. **`GET /` Unauthenticated Redirect:** Navigating to `http://127.0.0.1:8000/` resulted in HTTP `200` on final URL `http://127.0.0.1:8000/login`. No landing overview is reachable before authentication.
2. **Workforce Invitation Redirect Loss:** Navigating to `/login?notice=workforce_invitation_ready&login_hint=doctor@clinic.com` rendered an **empty** `[data-testid="workforce-email-input"]` (`value === ""`) and **no** invitation notice banner. Inspected Inertia page props confirmed keys `success` and `loginHint` were absent.
3. **Invitation Error Mapping Fallthrough:** Navigating to `/login?error=INVITATION_EXPIRED&error_description=This+workforce+invitation+is+expired.` rendered generic title `"Authentication Error"` instead of a tailored invitation-expired state and recovery path.
4. **Visual Observations from Baseline Screenshots:**
   - `/login` displays a split left/right card on desktop (`1440px`) sitting vertically high with substantial whitespace above/below on a `1174px` tall canvas; Google SSO button uses high visual weight alongside direct credentials; the `"Development & Testing Access"` box stands out sharply in bright amber/indigo with muted `text-indigo-400` Super Admin badge (`L348`).
   - `/reset-password/...` renders an isolated centered box with a generic Heroicons lock icon, navy `#122a50` CTA, no clinic/DENTRA wordmark header, no password rules guidance, and no navigation link back to `/login`.
   - `/confirm-appointment?token=invalid` renders a bare `#122a50` header reading `"Dental Care & Aesthetics"`, an amber `"Notice"` card (`bg-amber-50`), and no clinic help/contact context or clear recovery instructions when a token is invalid/expired.

---

## 5. Page-by-Page Audit & Prop Contract Verification

### 5.1 `Auth/LoginNotice.tsx` & `FrontendFoundationController::loginNotice`

- **Contract Defect — Dropped Redirect State (`FrontendFoundationController.php:89-102` + `LoginNotice.tsx:6-25, 146-169`):**
  - `PasswordResetController::resetPassword()` (`L86`) redirects to `route('login')->with('success', ...)` after resetting a password. `loginNotice()` never forwards `session('success')` (though `HandleInertiaRequests` exposes `flash.success`, `LoginNotice.tsx` neither declares nor reads `success` or `flash.success`).
  - `showWorkforceInvitation()` (`L1387-1390`) redirects to `route('login', ['notice' => 'workforce_invitation_ready', 'login_hint' => $invitation->email])`. `loginNotice()` omits `login_hint` from Inertia props (`L92-101`), `LoginNotice.tsx` omits `loginHint` from `LoginNoticeProps` (`L6-12`), initializes `email` to `useState('')` (`L16`), and has no conditional branch for `notice === 'workforce_invitation_ready'`.
- **Contract Defect — Unmapped Auth & Invitation Error Codes (`LoginNotice.tsx:55-121`):**
  - `getFriendlyErrorMessage()` handles `ERR_NO_CLINIC_ENTITLEMENT`, `ERR_SUBSCRIPTION_EXPIRED`, `ERR_TENANT_PROVISIONING_PENDING`, `UNAUTHORIZED_TENANT`, `INVALID_OAUTH_STATE`, `MISSING_AUTHORIZATION_CODE`, `TOKEN_EXCHANGE_FAILED` / `IDP_UNREACHABLE`, `ACCOUNT_LINKING_REQUIRED`, and `access_denied`.
  - It falls back to generic `"Authentication Error"` for: `INVITATION_NOT_FOUND`, `INVITATION_EXPIRED`, `INVITATION_REVOKED`, `INVITATION_ACCEPTED`, `UNAUTHORIZED_ROLE` (emitted by `FrontendFoundationController::root()` at `L80`), plus OIDC codes `XOFTWARE_INTEGRATION_DISABLED`, `MISCONFIGURED_INTEGRATION`, `MISSING_ID_TOKEN`, `INVALID_TOKEN`, `NONCE_MISMATCH`, `IDENTITY_RESOLUTION_FAILED`, `PLATFORM_AUTHORIZATION_DENIED`.
- **Accessibility & Contrast (`LoginNotice.tsx:146-185, 345-352`):**
  - `<label>` elements (`L174-185`, password label) lack `htmlFor` linked to input `id`s.
  - Error and notice boxes lack `role="alert"` / `role="status"` live announcements for screen readers.
  - `dev-login-superadmin` (`L348`) places `text-indigo-400` on `bg-amber-50/60`, failing WCAG AA normal-text contrast (`< 3.0:1`).

### 5.2 `Auth/ResetPassword.tsx` & `PasswordResetController`

- **Heading & Landmark Structure (`ResetPassword.tsx:32`):** Uses `<h2>Establish New Password</h2>` with no `<h1>` anywhere in the document (observed `h1: null` in Playwright metrics; `h1Font` matched `<h2>`).
- **Validation & Feedback Mismatch (`ResetPassword.tsx:10-22, 44-101` + `PasswordResetController.php:41`):**
  - Backend enforces `PasswordRule::min(8)->letters()->mixedCase()->numbers()`. `ResetPassword.tsx` exposes zero inline requirements checklist, zero password-match indicator (`password === password_confirmation`), no show/hide toggle, and no summary `role="alert"` for `errors.token` or network failure.
  - Form inputs lack `htmlFor` / `id` pairings and `autoComplete="new-password"` verification.
- **Visual Drift & Dead-End Navigation (`ResetPassword.tsx`):** Uses `#122a50` primary button (`LoginNotice` uses `#0f766e` teal), generic lock SVG instead of DENTRA V2 wordmark/logo, and omits a `"Back to Sign In"` `<Link href="/login">` if a user arrives with an expired token.

### 5.3 `Appointments/PatientConfirmation.tsx` & `PatientAppointmentConfirmationController`

- **Palette & Brand Drift (`PatientConfirmation.tsx:94-95, 222` + `PatientAppointmentConfirmationController.php:36, 54, 310`):**
  - Controller falls back to `'Dentra Dental Aesthetics'` (`L36, 54`) and hardcodes `'Dominguez Dental Aesthetics'` in `buildGoogleCalendarUrl()` (`L310`) when clinic name is missing!
  - `PatientConfirmation.tsx:95` falls back to `'Dental Care & Aesthetics'`, and `L222` renders the confirm CTA in `bg-blue-600 hover:bg-blue-700` instead of DENTRA clinical navy `#122a50` / teal `#0d9488`, alongside mixed blue/emerald/purple icon wells (`L158-213`).
- **State, A11y & Submit Safety (`PatientConfirmation.tsx:43, 146-150, 224-225, 260-270`):**
  - `handleConfirm` (`L43`) lacks an immediate `if (isSubmitting) return;` guard before awaiting `fetch()`, and shows plain text `"Confirming..."` without spinner feedback.
  - Error alert (`L146-150`) lacks `role="alert"`.
  - When `viewState === 'notice'` (invalid/expired/missing token), the page shows only `"Notice"` + fallback message with no helpful clinic contact prompt or recovery cue.
  - Positive finding: Google Calendar `<a href={googleCalUrl} target="_blank" rel="noopener noreferrer">` (`L260-270`) is properly sanitized.

### 5.4 Operational Screen Evaluation — `Queue/PublicDisplay.tsx` (Non-Marketing TV Screen)

`Queue/PublicDisplay.tsx` renders an operational waiting-room television display (`/display/{tenantSlug}/{branchSlug}` and `/app/queue/public-display`). **Wave 2 MUST NOT wrap this route in SaaS marketing navigation or footers.** Keep its high-legibility dark waiting-room aesthetic (`#071120` canvas, `#0b192e` cards, zero PHI, large typography) while remediating 4 verified operational defects:

1. **Unused `branchTimezone` Prop (`L29, 40-47, 72-79`):** `PublicDisplayProps` declares `branchTimezone?: string`, yet the component never destructures it (`L40-47`) and calls `now.toLocaleTimeString('en-US', ...)` (`L72-79`) using the browser OS timezone instead of `{ timeZone: branchTimezone }`. Kiosk monitors configured in UTC/different timezones can show mismatched clock time vs server `todayDate`.
2. **Silent Poll Failure Masking (`L141-175, 415-418`):** `refreshQueue()` silently catches network errors while the footer persistently displays `"Real-Time Stream Active"` (`L415-418`) — giving waiting-room staff zero visual indication if TV connectivity drops! Additionally, the label `"Stream Active"` inaccurately describes a `5000ms` JSON polling interval (`L173-175`); Wave 2 should report `"Live Polling Active"` vs `"Connection Interrupted — Retrying"` based on actual last-success state.
3. **Tablet Viewport Clipping (`L256`):** `<main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 overflow-hidden">` places `overflow-hidden` on `main`, which can clip ticket cards cleanly below `lg` viewports when vertical space exceeds 100vh without inner scroll constraints.
4. **Accessibility & TV Contrast (`L223, 243, 351, 411`):** Audio chime (`L223`) and fullscreen (`L243`) toggle buttons rely on `title` without `aria-pressed={audioEnabled}` / `aria-pressed={isFullscreen}`. `text-slate-500` on `#071120` (`L351, 411`) yields low distance readability (~3.8:1) compared to `text-slate-400` (`#94a3b8`, ~6.9:1).

---

## 6. Wave 2 Design System & Public Information Architecture

Wave 2 transforms `/` from a blind redirect into an authoritative **DENTRA V2 Public Healthcare SaaS Gateway**, anchored in unified clinical tokens shared seamlessly across `/`, `/login`, `/reset-password/{token}`, and `/confirm-appointment`.

### 6.1 Authoritative Design Tokens (`resources/css/app.css` & `legacy-theme.css`)

| Token Category | Value / Specification | Usage Rule |
| :--- | :--- | :--- |
| **Primary Brand Navy** | `#122a50` (`--legacy-navy-900`), Deep `#0e2238` (`--legacy-navy-950`) | Authority headings, primary surface anchors, clinic header cards, secondary outline borders |
| **Clinical Action Teal** | `#0d9488` (hover `#0f766e`), Light Mint `#f0fdfa` (`border-[#99f6e4]`) | Primary interactive CTAs (`Clinic Sign In`, `Establish Password`, `Confirm Appointment`), focus rings (`focus:ring-teal-600`), active indicators |
| **Precision Gold Accent** | `#c5a059` (`--legacy-gold-500`), Highlight `#fef9c3` | Minimal heritage monogram highlight, text selection (`selection:bg-[#C5A059]`), subtle rule accents |
| **Surfaces & Borders** | Canvas `#f8fafc` (`slate-50`), Card `#ffffff`, Muted `#f1f5f9`, Border `#dfe6e8` / `#e2e8f0` | Clean clinical daylight hierarchy with generous breathing room (`py-16 lg:py-24` sections, `p-6 sm:p-8` cards) |
| **Semantic Status** | Success `#15803d` / `#ecfdf5`, Warning `#b45309` / `#fffbeb`, Danger `#b91c1c` / `#fef2f2`, Info `#0369a1` / `#f0f9ff` | WCAG AA (`>= 4.5:1`) contrast verified for every badge and `role="alert"` banner |
| **Typography** | Self-hosted `@fontsource/inter` (weights `400, 500, 600, 700, 800`) + `JetBrains Mono` / monospace for chart codes, ticket numbers, timestamps | Eliminates missing local `Inter` fallback; crisp clinical tabular numerals (`tabular-nums`) |
| **Browser Metadata** | `.env` / `.env.example` `APP_NAME="DENTRA Clinical Platform"`, `app.tsx` fallback `'DENTRA Clinical Platform'`, valid vector/ICO `favicon.ico` + PNG icons | Removes `— Laravel` suffix from every public and authenticated `<title>` |

### 6.2 Shared Public Shell (`resources/js/Layouts/PublicSiteLayout.tsx`)

Used by `/` (`Landing.tsx`), `/login` (`LoginNotice.tsx`), `/reset-password/{token}` (`ResetPassword.tsx`), and an adapted compact clinic-trust header on `/confirm-appointment` (`PatientConfirmation.tsx`).

- **Sticky Header (`h-16`, `bg-white/90 backdrop-blur-md border-b border-slate-200/80`):**
  - Left: DENTRA V2 architectural monogram (`DV2` `#122a50` + `#c5a059` trim or `/images/brand/logo-192.png`) + `DENTRA` wordmark + subtle `"Clinical Platform"` subtitle (`<Link href="/">`).
  - Desktop Center Nav (rendered on gateway routes): `"Platform Capabilities"` (`/#capabilities`), `"Clinical Workflow"` (`/#workflow`), `"Security & Sovereignty"` (`/#security`), `"System Health"` (`/health` or status badge — real endpoint).
  - Right CTA: Primary button `"Clinic Sign In"` (`bg-[#0d9488] hover:bg-[#0f766e] text-white`, `<Link href="/login">`); on `/login`, swaps gracefully to `"← Platform Overview"` (`<Link href="/">`).
  - Mobile (`< md`): Accessible hamburger toggle (`aria-expanded`, `aria-controls="public-mobile-drawer"`) opening a full-height slide-down/right drawer with `Escape` key dismissal, backdrop click close, and `44px` minimum touch targets.
- **Footer (`bg-[#0e2238] text-slate-300`):**
  - Brand column: DENTRA V2 identity summary + multi-tenant dental clinic clinical operations statement (no fabricated clinic counts).
  - Navigation columns containing **strictly real destinations only**: Platform Overview (`/`), Workforce Sign In (`/login`), System Readiness (`/health`), and operational architecture notes (Xoftware X Identity Federation, Zero-PHI Public Surface). **Zero dead `#` links, zero fake social buttons, zero placeholder `"Demo"` or `"Pricing"` dead-ends.**

### 6.3 Public Root Gateway (`/` -> `Pages/Public/Landing.tsx`)

**Routing Behavior (`FrontendFoundationController::root`):**
- When `!Auth::check()`: renders `Inertia::render('Public/Landing', ['ssoUrl' => route('web.auth.xoftware.redirect'), 'loginUrl' => route('login')])` (`200 OK` on `/`) instead of redirecting unauthenticated visitors straight to `/login`.
- When `Auth::check()`: preserves 100% of existing role-based redirects (`foundation`, `dcc.index`, `staff.dashboard`, or `UNAUTHORIZED_ROLE`). Zero regression for authenticated flows or role tests.

**Landing Page Information Architecture (Strict Anti-Fabrication Policy Enforced):**
Every section below describes **only verified live capabilities** implemented in `routes/web.php`:

1. **Above-the-Fold Clinical Hero:**
   - Eyebrow pill: `Multi-Branch Dental Practice Operations`
   - `<h1>`: `Unified Clinical Operations & Chairside Governance for Dental Practices`
   - Lead copy explaining real DENTRA architecture: scheduling, waiting-room triage, structured chairside charting, treatment invoicing, and central identity federation in one tenant-isolated workspace.
   - Real CTAs ONLY: `"Sign In to Clinic Workspace"` (`/login`) and `"Explore Platform Architecture"` (`#capabilities`). **No `"Book Demo"` modal or `"Start Free Trial"` dead button.**
   - Right-side **Structural Architecture Preview Card** (clean vector/CSS UI illustration of DENTRA's real 3-step clinic flow: `1. Intake & Live Calendar` -> `2. Chairside Encounter & Odontogram` -> `3. POS Settlement & Follow-Up` — clearly structured UI schematic without fake patient PHI or invented metrics!).
2. **Real Platform Capabilities Grid (`#capabilities`, 6 Cards grounded 1:1 in `routes/web.php`):**
   - *Live Scheduling & Calendar Stream:* Month/week/day/agenda FullCalendar views synchronized via Server-Sent Events (`/app/calendar/stream`), drag-and-drop conflict protection, and patient email confirmation tokens (`/confirm-appointment`).
   - *Walk-In Triage & Waiting Room Display:* Reception queue ticketing, thermal slip printing, Doctor Command Center call-next orchestration (`/app/dcc`), and Zero-PHI waiting room TV displays (`/display/{tenant}/{branch}`).
   - *Chairside Workspace & Interactive Odontogram:* Structured SOAP notes with sign-and-lock amendment history, clinical file attachments, 32-tooth adult/pediatric interactive odontogram, and procedure templates (`/app/clinical/encounters/{visit}`).
   - *Invoicing, Multi-Tender POS & Clinic Packages:* Visit-linked invoice generation, multi-tender counter payment recording, void authorization controls, and bundled care packages with installment tracking (`/app/billing`, `/app/billing/packages`).
   - *Follow-Up Center & Transactional Delivery Logs:* Post-visit recall workflows, appointment confirmation resend controls, and email delivery retry tracking (`/app/follow-ups`).
   - *Multi-Branch Admin & Delegated RBAC:* Branch hours governance, workforce invitations (`/invitations/workforce/{token}`), dentist PRC credential & schedule verification, and role-boundary controls (`/app/admin/*`).
3. **End-to-End Clinical Workflow Strip (`#workflow`):**
   - Deterministic role handoff visualization (`Clinic Admin` setup -> `Reception / Staff` triage & queue -> `Doctor` chairside workspace -> `Billing` settlement) mirroring real `EffectiveAccessProjection` role boundaries.
4. **Security, Sovereignty & Trust Architecture (`#security`):**
   - Strictly factual architectural guarantees verified in the codebase:
     * **Central Identity Federation:** OIDC Authorization Code + PKCE S256 via Xoftware X (`/auth/xoftware-redirect`).
     * **Cryptographic Satellite Trust:** Libsodium Ed25519 signed service-to-service handshakes and key rotation governance.
     * **Strict Tenant & Branch Isolation:** Database-scoped `tenant_id` and `branch_id` middleware guards (`tenant.context`, `branch.context`, `operational.access`) separating clinic operations from PHI-free platform administration.
     * **Tamper-Evident Audit Logging & Zero-PHI TV Displays:** Append-only security audit trails and unauthenticated kiosk feeds stripped of patient names and clinical data.
5. **Anti-Fabrication Verification Checklist (Mandatory for Wave 2):**
   - **NO** fake clinic counts (e.g., `"500+ Clinics"`), fake uptime SLA percentages, or invented patient statistics.
   - **NO** fabricated doctor/clinic testimonials or invented clinic logos.
   - **NO** broken/no-op `"Schedule Demo"`, `"Watch Video"`, or `"Subscribe"` controls.

### 6.4 Wave 2 Upgrades for Auth & Patient Portal Pages

1. **`Auth/LoginNotice.tsx` + `FrontendFoundationController::loginNotice`:**
   - Forward `success` (`$request->session()->get('success')`) and `loginHint` (`$request->query('login_hint')`) from controller; pre-fill email input on mount when `loginHint` is present.
   - Render distinct semantic banners (`role="status"` for `success` / `notice === 'workforce_invitation_ready'`; `role="alert"` for errors) and map all invitation (`INVITATION_NOT_FOUND`, `INVITATION_EXPIRED`, `INVITATION_REVOKED`, `INVITATION_ACCEPTED`, `UNAUTHORIZED_ROLE`) and OIDC errors cleanly.
   - Link every `<label>` via `htmlFor`/`id`, upgrade password visibility toggle accessibility, add `"Back to Platform Overview"` nav via `PublicSiteLayout`, and replace low-contrast `text-indigo-400` dev badge with `>= 4.5:1` contrast.
2. **`Auth/ResetPassword.tsx`:**
   - Wrap inside compact `PublicSiteLayout` variant with valid `<h1>` (`"Set Your Clinic Account Password"`), paired `<label htmlFor>` fields, show/hide toggles, live client rule checklist synchronized with `PasswordRule::min(8)->letters()->mixedCase()->numbers()`, password match feedback, prominent `role="alert"` error summary (including `errors.token`), clinical teal `#0d9488` submit button with loading spinner + double-submit guard, and explicit `"Return to Sign In"` link.
3. **`Appointments/PatientConfirmation.tsx` + `PatientAppointmentConfirmationController`:**
   - Adopt cohesive clinic header (`#122a50` navy + tenant clinic monogram/name, removing `'Dominguez Dental Aesthetics'` from `buildGoogleCalendarUrl()` `L310` and genericizing fallback to `'Dental Clinic'`), clinical teal `#0d9488` primary confirm CTA, accessible `role="alert"` error container, submit spinner + re-entry guard, and clear invalid/expired token assistance panel.
