# Stage 7 — Full Frontend Architecture & UX Review

**Project:** DENTRA V2 Clinical Platform (`/home/zendrick/projects/Clinic`)  
**Scope:** Stage 7 Phase A & B Read-Only Audit (`s7-fe-public-audit`)  
**Stack Audited:** React `^19.3.1`, `@inertiajs/react` `^2.3.29`, Tailwind CSS `^4.0.0`, TypeScript `^5.9.3`, FullCalendar `^7.1.3`, Bootstrap Icons `^1.13.2` (`package.json`)  
**Date:** 2026-11-18  

---

## 1. Executive Summary

Across the authenticated application shell (`Admin/*`, `Foundation`, `Staff`, `Appointments`, `FollowUp`, `Patients`, `DCC`, `Clinical`, `Billing`, `Platform`, `Errors/RestrictedAccess`), DENTRA V2 demonstrates solid foundational architecture in its tenant-isolated Inertia prop model (`HandleInertiaRequests.php`), error boundary (`resources/js/app.tsx`), and shared UI utilities (`resources/js/lib/httpErrors.ts`, `Components/ui/*`).

However, systematic code inspection identified **critical UX, data-honesty, accessibility, and lifecycle regressions**:

1. **Unreadable Text & Broken Modal Stacking in Platform Pages:** `Platform/Support/Index.tsx:162` and orphaned `Platform/Audit.tsx:81` render white headings (`text-white`) directly onto `AppShellLayout`'s light `#f7fafc` canvas (`L512`), while modal overlays in `Platform/Accounts.tsx:402,505`, `Platform/Monitoring.tsx:2153`, and `Platform/Support/Index.tsx:343` use `z-50` below `AppShellLayout`'s `z-[1020]` top bar.
2. **Fabricated Fallback Telemetry in Platform Control Center:** `Platform/Overview.tsx:87-133` and `Platform/Monitoring.tsx:240-256, 662` substitute hardcoded numbers and static strings (`"11 of 11 Services Operating Nominally"`) when fields omit or degrade.
3. **Clinical Data-Loss & Misleading Feedback Risks:** `Clinical/Workspace.tsx:307-335` lacks `beforeunload` and Inertia router navigation guards for `hasUnsavedChanges`, silently skips unmounted tab editors on sticky Save, and `VisitReceiptModal.tsx:79,228-232` always renders green emerald styling even when receipt dispatch fails.
4. **Dead Shell Affordance & Tab-Focus Leak:** `AppShellLayout.tsx` renders an inert notification bell with a hardcoded `"3"` badge (`L713-725`) on every authenticated route, and keeps hidden user-menu controls tab-reachable when closed (`L747-755`).
5. **Real-Time SSE Resource Leaks:** `Appointments/hooks/useRealtimeCalendar.ts:250-261,309-321` fails to close the failed `EventSource` before launching fallback polling and leaks listeners via `connectionStatus` deps; `hooks/useClinicRealtime.ts:84-88,182` schedules duplicate reconnect timers and churns connections on inline callbacks.

---

## 2. Shell Architecture, Primitives & Library Consistency

### 2.1 `Components/ui/AppShellLayout.tsx`

- **Dead Notification Trigger (`L713-725`):** Every authenticated page renders a header bell button displaying a hardcoded red `"3"` badge (`L723`) with zero `onClick`, zero popover/drawer state, and zero `aria-expanded` or `aria-controls`. Users clicking notifications experience a complete no-op.
- **Hidden User-Menu Focus Leak (`L747-755`):** When closed, `user-menu-panel` uses CSS `sr-only pointer-events-none` without `hidden`, `inert`, or `aria-hidden="true"`. Keyboard users tabbing through the top bar focus invisible interactive elements (`switch-tenant-select`, `switch-branch-select`, `menu-clinic-admin-link`, `menu-logout-button`).
- **Z-Index Hierarchy Conflict (`L523, 537, 681, 752`):** Top header runs at `z-[1020]`, dropdown at `z-[1070]`, backdrop at `z-[1070]`, and mobile sidebar at `z-[1080]`. Any modal using Tailwind's default `z-50` renders visually underneath the sticky header.
- **Global Shell Background (`L512`):** Outer canvas explicitly sets `bg-[#f7fafc] text-[#122a50]`, making any unwrapped dark-mode page element (`text-white` / `text-slate-400`) invisible or low-contrast.

### 2.2 Under-Adopted Shared Utilities & UI Primitives

Shared helpers in `resources/js/lib/httpErrors.ts` (`safeJson`, `extractAxiosError`), `lib/csrf.ts`, `lib/formatPeso.ts`, and primitives (`Button`, `InputField`, `SearchInput`, `Drawer`, `DataTable`, `PageHeader`, `Pagination`, `StateFeedback`) exist cleanly, yet multiple modules bypass them:

| Pattern | Shared Standard | Divergent Files Observed |
| :--- | :--- | :--- |
| Safe JSON parsing | `safeJson()` (`lib/httpErrors.ts:75`) | `Appointments/Calendar.tsx:263,762`, `AppointmentQuickView.tsx:207,332,374,416,454,498,542`, `CreateAppointmentModal.tsx:261,310,364,477,567`, `useRealtimeCalendar.ts:115`, `Platform/Monitoring.tsx:404`, `Platform/Settings.tsx:129,159,189,215,244`, `XoftwareConnection.tsx:101,161,190,217,245` |
| Axios validation error formatting | `extractAxiosError()` (`lib/httpErrors.ts`) | `Admin/Staff.tsx:100,118,136`, `Admin/Doctors.tsx:58,81,99`, `Admin/Branches.tsx:48`, `Admin/Preferences.tsx:84,105,132,159`, `Admin/Reports.tsx:67`, `Admin/Exports.tsx:42`, `Admin/Invitations.tsx:53,71`, `Admin/StaffMatrix.tsx:46`, `Components/Admin/InviteTeamModal.tsx:65`, `BranchFormModal.tsx:81` |
| Accessible modal shell | `z-[1100]`, `role="dialog"`, `aria-modal`, `Escape` handler | `Platform/Accounts.tsx:402,505`, `Platform/Monitoring.tsx:2153`, `Platform/Support/Index.tsx:343`, plus 7 `role="dialog"` components missing `Escape` handling (Section 5.3) |

---

## 3. Functional Bugs, Data Integrity & Misleading States

### 3.1 Fabricated Fallback Metrics in Platform Dashboards
- **`Pages/Platform/Overview.tsx:87-133`:** If `metrics.kpis` or `charts` properties are omitted/undefined, the dashboard renders fabricated defaults (`appointments_24h ?? 28`, `waiting_queue ?? 4`), hardcoded 6-month Jun–Nov growth/workforce series, and a static subscription distribution (`1/3/1/0`). Operators cannot tell live zero/unloaded telemetry from placeholder numbers.
- **`Pages/Platform/Monitoring.tsx:240-256, 662`:** Hardcodes operational fallbacks (`total_volume_24h || 480`, `462`, `14`, `4`, `42`, `14.2`, `48.6`, `92.1`) and unconditionally prints `"11 of 11 Services Operating Nominally"` (`L662`) inside the Platform Ecosystem summary card regardless of actual service state.

### 3.2 Clinical Workspace Dirty-State Loss & Tab Unmount Hazard
- **`Pages/Clinical/Workspace.tsx:307-335`:**
  1. `hasUnsavedChanges` only intercepts `btnCwClose` via `window.confirm()`. Leaving via any `AppShellLayout` sidebar link (`Link`), browser back button, or closing the tab drops unsaved SOAP notes or ledger items silently (`window.beforeunload` and Inertia `router.on('before', ...)` are absent).
  2. When a clinician switches to `Overview` or `Billing` (`TreatmentLedger` / `SoapNotesEditor` unmount) and clicks the sticky `Save` button (`L307-325`), `hasSoapMounted` / `hasLedgerMounted` evaluate false and skip persisting those tabs instead of warning or preserving drafts in lifted parent state.

### 3.3 Misleading Receipt Dispatch Confirmation
- **`Components/Clinical/VisitReceiptModal.tsx:79, 228-232`:** `emailStatus` feedback unconditionally renders emerald success styling (`text-emerald-700 bg-emerald-50 border-emerald-200`) whether the email queued cleanly, `visitId` was missing, or `axios.post` rejected with an error.

### 3.4 Entitlement / Capability Gating Inconsistencies
- **`Pages/Billing/Index.tsx:437-442`:** Renders a direct navigation link to `/app/billing/packages` without checking `effectiveAccess?.modules?.packages`.
- **`Pages/Clinical/Workspace.tsx:103-105, 491-505, 1107`:** Always displays the `cw-tab-packages` tab button even when `!canUsePackagesModule`, requiring users to click into the tab only to discover an unavailable/restricted alert.

### 3.5 Residual Clinic-Specific Branding in Shared Clinical Components
- **`Components/Clinical/VisitReceiptModal.tsx:101`:** Fallback defaults to `{clinicName || 'Dominguez Dental Aesthetics'}` instead of tenant-neutral `'Dental Clinic'`.
- **`Pages/Appointments/PatientConfirmation.tsx:95` & `PatientAppointmentConfirmationController.php:36,54,310`:** Fallback uses `'Dental Care & Aesthetics'`, `'Dentra Dental Aesthetics'`, and `'Dominguez Dental Aesthetics'` (in Google Calendar event builder).

### 3.6 Blocking Native Browser Dialogs (`alert()` / `confirm()`)
24 native `window.alert()` / `window.confirm()` calls bypass app focus management, keyboard styling, and accessibility:

| Type | File & Lines | Context |
| :--- | :--- | :--- |
| `alert()` | `VisitAttachments.tsx:127, 131` | Attachment delete failure |
| `alert()` | `Platform/Accounts.tsx:105, 124, 148` | User status update & invite errors |
| `alert()` | `Platform/Clinics/Index.tsx:59` | Clinic status update failure |
| `alert()` | `Platform/Monitoring.tsx:540, 564` | Incident create/update failure |
| `alert()` | `Platform/Support/Show.tsx:74` | Ticket reply failure |
| `confirm()` | `SoapNotesEditor.tsx:321`, `VisitAttachments.tsx:116`, `Clinical/Workspace.tsx:267,290,330`, `Admin/Branches.tsx:195`, `Platform/Accounts.tsx:98`, `Platform/Clinics/Index.tsx:52`, `Platform/Settings.tsx:230`, `XoftwareConnection.tsx:204,232`, `UserAccessManagementDrawer.tsx:257,306` | Destructive / lock / status actions |

---

## 4. Accessibility, Contrast, Landmarks & Keyboard UX

### 4.1 Invisible Headings & Theme Contrast Breakdown (`Platform/*`)
`AppShellLayout.tsx:512` sets the content background to light `#f7fafc`, yet two active Platform Support views and an orphaned Platform Audit view use dark-mode typography colors directly without a dark parent container:

- **`Pages/Platform/Support/Index.tsx:162, 167`:** `<h1 className="text-2xl font-bold text-white ...">Support & Messages</h1>` and `text-slate-400` subtitle render directly onto `#f7fafc` (white-on-light contrast ~`1.03:1`), while KPI tab strips render translucent dark pills (`L184-195`) and modal opens at `z-50` (`L343`).
- **`Pages/Platform/Support/Show.tsx:121`:** Back navigation uses `text-slate-400 hover:text-white` over `#f7fafc` (invisible text on hover).
- **`Pages/Platform/Audit.tsx:81, 86`:** Same `text-white` `<h1>` directly on `#f7fafc` (note `routes/web.php:279` now redirects `/app/platform/audit` to `/app/platform/monitoring?tab=audit`, making `Audit.tsx` and `Integrations/XoftwareConnection.tsx` orphaned artifacts on disk that should be retired cleanly).

### 4.2 Nested `<main>` Landmark Violations
`AppShellLayout.tsx:939` already wraps `{children}` in `<main>`. Two authenticated pages wrap their body inside a **second nested `<main>`**, violating HTML5 / ARIA landmark rules:
- `Pages/Billing/Packages.tsx:354` (`<main className="max-w-7xl ...">`)
- `Pages/Clinical/Workspace.tsx:511` (`<main className="max-w-7xl ...">`)

### 4.3 Modals Missing ARIA Semantics, Z-Index, or `Escape` Key Handling
1. **Backdrop `fixed inset-0` without `role="dialog"`, `aria-modal="true"`, or `Escape` (`z-50` hidden under shell header):**
   - `Pages/Platform/Accounts.tsx:402` (Super Admin invite) & `L505` (Workforce invite)
   - `Pages/Platform/Monitoring.tsx:2153` (Report Platform Incident)
   - `Pages/Platform/Support/Index.tsx:343` (Open Support Ticket)
2. **`role="dialog"` modals lacking `Escape` key handler (`✕` close icon often lacks `aria-label` too):**
   - `Components/Admin/BranchFormModal.tsx:92`
   - `Components/Admin/DentistCredentialsModal.tsx:77`
   - `Components/Admin/DentistScheduleModal.tsx:100`
   - `Components/Admin/InviteTeamModal.tsx:76`
   - `Components/Clinical/Odontogram/OdontogramChart.tsx:693, 902`
   - `Pages/Admin/AuditLogs.tsx:260`
   - `Pages/Admin/Doctors.tsx:406`
   *(Contrast positive: `Patients/RegistryShell.tsx:540` implements consolidated `Escape` handling across all 6 registry dialogs.)*

### 4.4 Non-Focusable Interactive Elements & Hover-Only Actions
- **`Components/Clinical/Odontogram/OdontogramChart.tsx:258-369`:** Tooth selection cards and SVG tooth surfaces attach `onClick` directly to `<div>` / `<polygon>` / `<rect>` without `<button>` wrappers, `tabIndex={0}`, or `Enter`/`Space` keyboard handlers — making dental charting unusable via keyboard or assistive tech.
- **`Components/Clinical/VisitAttachments.tsx:303-336, 418-473`:** Attachment thumbnails use `<div onClick>`, the delete control hides behind `opacity-0 group-hover:opacity-100` (invisible/unreachable on touchscreens and keyboard focus), and lightbox `Close`/`Prev`/`Next` icon buttons lack explicit `aria-label`s.

---

## 5. Responsiveness, Visual Consistency & Client Security/Lifecycle

### 5.1 Responsive & Visual Consistency Gaps
- **Mobile (`360px`–`390px`) Width Constraints:** `Components/Clinical/CompleteVisitModal.tsx:459` applies fixed `w-1/2` to the follow-up time input instead of `w-full sm:w-1/2`. `Platform/Clinics/Index.tsx:87` sets `w-72` on the search box inside a flex row (`w-full sm:w-72` needed on `360px`).
- **Color Palette Drift (`bg-blue-600` & Mixed Themes):** Despite `legacy-theme.css` navy `#122a50` and `App.tsx` / `LoginNotice` teal `#0f766e` / `#0d9488`, several primary buttons use raw `bg-blue-600`: `Billing/Packages.tsx:416,668,793`, `Clinical/Workspace.tsx:968,1141`, `DCC/CommandCenter.tsx:967,998,1007,1058,1123,1168`, `OdontogramChart.tsx:284,471,788,891`, `PatientPackageTab.tsx:638`, `SoapNotesEditor.tsx:274`, `TreatmentLedger.tsx:491,1594`, `Platform/Overview.tsx:377,434`, and `PatientConfirmation.tsx:222`. Meanwhile `Billing/Packages.tsx` drops a dark `bg-slate-900` banner into a light workspace, and `Platform/*` alternates inconsistently between crisp light cards (`Overview`, `Clinics/*`, `Accounts`) and dark slate cards (`Support/*`).

### 5.2 Raw HTML Injection (`dangerouslySetInnerHTML`)
- **`Pages/Patients/RegistryShell.tsx:1408, 1425`:** Renders Laravel paginator `link.label` via `dangerouslySetInnerHTML={{ __html: link.label }}`. Even though Laravel emits safe entities by default (`&laquo; Previous`, `Next &raquo;`), rendering server strings as raw HTML violates strict React XSS hygiene when safe plain-text label mapping (as used in `Components/ui/Pagination.tsx`) achieves identical output without `dangerouslySetInnerHTML`.

### 5.3 Real-Time SSE & Timer Lifecycle Hygiene
- **`Pages/Appointments/hooks/useRealtimeCalendar.ts:250-261, 309-321`:**
  1. When `consecutiveErrorsRef.current >= 4` (`L254-257`), the error handler triggers `startFallbackPolling()` **without closing `eventSourceRef.current`**, leaving the failing `EventSource` retrying in parallel with interval polling.
  2. `streamUrl` omits `branch_id` query context (unlike `DCC/CommandCenter.tsx:309` and `Staff/Dashboard.tsx`), and `connectionStatus` appears in the `useEffect` dependency array (`L309`), tearing down and re-registering listeners unnecessarily on status transitions.
- **`hooks/useClinicRealtime.ts:84-88, 182`:**
  1. `onSubscriptionUpdated` in the effect dependency array forces `EventSource` teardown/reconnect whenever a parent passes an inline callback.
  2. `onerror` schedules `reconnectTimer = setTimeout(...)` without calling `clearTimeout(reconnectTimer)` first if an error re-fires before cleanup.
- *Positive Reference Implementations:* `DCC/CommandCenter.tsx:295-419` and `Staff/Dashboard.tsx:220-289` cleanly bind `branch_id`, call `cleanupSource()` on error/unmount, track `isMounted`, and clear both `reconnectTimer` and `reloadDebounceTimer`.

---

## 6. Prioritized Wave 2 Remediation Summary by Module

| Module | Priority Action Items |
| :--- | :--- |
| **App Shell (`AppShellLayout.tsx`)** | Implement working notification popover or remove dead `"3"` bell button (`L713-725`); add `hidden` / `inert` + `aria-hidden` to closed user menu (`L747-755`); extract reusable `<Modal>` wrapper with `z-[1100]`, `role="dialog"`, `Escape` key, and accessible toast/confirm system to eliminate `alert()`/`confirm()`. |
| **Platform Control Center (`Platform/*`)** | Fix white-on-light invisible headings in `Support/Index.tsx:162` & `Support/Show.tsx:121`; raise modals from `z-50` to `z-[1100]` (`Accounts.tsx`, `Monitoring.tsx`, `Support/Index.tsx`); remove fabricated fallback KPIs/charts (`Overview.tsx`, `Monitoring.tsx`); delete or clearly archive orphaned `Audit.tsx` & `Integrations/XoftwareConnection.tsx`. |
| **Clinical Workspace & Odontogram** | Add `beforeunload` + Inertia navigation dirty-state guard (`Workspace.tsx`); preserve tab draft edits across tab switches; remove nested `<main>` (`L511`); make Odontogram teeth & attachment thumbnails keyboard-accessible (`<button>`) and show delete controls cleanly on touch/focus; fix `VisitReceiptModal` error styling & remove `'Dominguez Dental Aesthetics'` fallback (`L101`). |
| **Billing & Packages** | Remove nested `<main>` (`Packages.tsx:354`); gate `Packages` link in `Billing/Index.tsx:437-442` via `effectiveAccess.modules.packages`; normalize `bg-blue-600` CTAs to clinical navy/teal. |
| **Scheduling & Realtime Hooks** | Close `EventSource` before starting fallback polling in `useRealtimeCalendar.ts`; stabilize `useClinicRealtime.ts` callback refs + clear existing timers; migrate remaining unguarded `res.json()` calls to `safeJson()` from `@/lib/httpErrors`. |
| **Patients & Admin Modules** | Replace `dangerouslySetInnerHTML` pagination labels (`RegistryShell.tsx:1408,1425`) with plain React label parser; add `Escape` key handling across Admin modals (`InviteTeamModal`, `BranchFormModal`, `DentistCredentialsModal`, `DentistScheduleModal`, `AuditLogs`, `Doctors`); standardize Axios error parsing via `extractAxiosError`. |
