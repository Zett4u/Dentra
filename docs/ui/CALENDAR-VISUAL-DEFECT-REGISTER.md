# DENTRA V2 — S1-07.1B Calendar Visual, Responsive & Accessibility Defect Register

**Phase:** `S1-07.1B` — Master Responsive Visual QA & Security Containment Gate  
**Branch:** `feature/s1-07-1b-responsive-visual-quality`  
**Target Stack:** FullCalendar Standard v7 (`@fullcalendar/react` `7.1.3`), React 19, TypeScript, Tailwind CSS v4, Laravel 12.70.2

---

## Summary Statistics

| Severity | Discovered | Fixed & Verified | Open / Deferred |
| :--- | :---: | :---: | :---: |
| **High (Blocker / Visual / Privacy)** | 5 | 5 | 0 |
| **Medium (UX / A11y / Error State / CSP)** | 5 | 5 | 0 |
| **Low (Polish)** | 0 | 0 | 0 |
| **Total** | **10** | **10** | **0** |

---

## Detailed Defect Register

### 1. `SEC-V1-001` — Legacy V1 Ad-Hoc Runtime & Database Import Isolation
- **Severity:** High (Data Safety & Privacy Gate)
- **Component:** Local Docker Environment (`projectclinic_legacy_web`, `dentra-s0-mysql` schema `clinic_db`) & Worktree Artifacts
- **Symptom:** Prior ad-hoc visual inspection started `projectclinic_legacy_web` on `127.0.0.1:8090`, imported `clinic_db (1).sql` into `clinic_db`, granted `dentra_tester` privileges, modified two user password hashes in `clinic_db`, and saved Legacy V1 screenshots in the worktree and artifact folder. Metadata-only classification showed `31` user rows (`0` RFC 2606 safe domains) and `111` appointment rows.
- **Resolution:**
  1. Stopped `projectclinic_legacy_web` (`127.0.0.1:8090` closed; container preserved in stopped state for audit).
  2. Revoked all `dentra_tester` privileges on `clinic_db.*` (`SHOW GRANTS` verified access strictly limited to `clinic_v2_testing.*`).
  3. Quarantined all Legacy V1 screenshots, scripts, and markdown outside the Git repository into `chmod 700` quarantine directory.
  4. Documented full sanitized audit in `docs/security/LEGACY-V1-VISUAL-INSPECTION-DATA-SAFETY.md`.
- **Verification:** `PASS` — Verified via `docker ps -a`, `SHOW GRANTS FOR 'dentra_tester'@'%'`, and `git status`.

---

### 2. `CAL-UI-001` — Severe Vertical Clipping of 1-Hour Appointment Cards in Week & Day Views
- **Severity:** High (Visual Blocker)
- **Component:** `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`, `resources/css/clinic-calendar.css`
- **Viewport / View:** All viewports (`320×568` through `2560×1440`) in `timeGridWeek` and `timeGridDay`
- **Symptom:** FullCalendar v7 defaulted 1-hour slots (`slotDuration="01:00:00"`) to `24.98px` total height (`17.98px` inner event box). Because each clinical event card renders 3 lines (Time + Status dot, Patient Name, Dentist Name), lines 2 and 3 were completely clipped (`scrollHeight: 45px` inside `clientHeight: 18px`).
- **Root Cause:** Missing `slotMinHeight` and `eventMinHeight` props on `<FullCalendar />` in `ClinicCalendar.tsx`, plus FullCalendar v7 classic theme outer event padding/border chrome shrinking the inner container.
- **Resolution:** Configured `slotMinHeight={64}`, `eventMinHeight={52}`, and `expandRows={true}` in `ClinicCalendar.tsx`, and stripped outer `.fc-dentra-event` padding/borders in `resources/css/clinic-calendar.css` so `AppointmentEvent` fills 100% of the `64px` slot height.
- **Verification:** `PASS` — Measured `minEventHeight = 61px` across Week and Day views (`>= 48px` threshold) with all 3 lines of clinical metadata legible.

---

### 3. `CAL-UI-002` — Agenda View (`listWeek`) Event Cards Crushed to `152px` Width
- **Severity:** High (Visual Blocker)
- **Component:** `resources/js/Pages/Appointments/Components/AppointmentEvent.tsx`, `resources/css/clinic-calendar.css`
- **Viewport / View:** All viewports in `listWeek` (Agenda view)
- **Symptom:** In `listWeek`, FullCalendar v7 wraps custom `eventContent` inside a flex container where `.fc-dentra-event-inner` defaulted to `fit-content` (`152px` wide inside a `1042px` container), leaving `85%` of each Agenda row blank and truncating patient names inside a tiny vertical Month-style chip.
- **Root Cause:** `AppointmentEvent.tsx` used the same vertical compact chip for `dayGridMonth` and `listWeek`, and `.fc-dentra-event-inner` lacked `flex: 1 1 0%` and `width: 100%`.
- **Resolution:** Added a dedicated `viewType === 'listWeek'` full-width horizontal clinical row layout in `AppointmentEvent.tsx` (displaying time badge, full patient name, chart number, dentist name, scheduling type badge, and status pill) and enforced `.fc-dentra-event-inner { flex: 1 1 0% !important; width: 100% !important; }` in `resources/css/clinic-calendar.css`.
- **Verification:** `PASS` — Measured `minEventWidth = 1094px` on `1440×900` Agenda view (`100%` row width).

---

### 4. `CAL-UI-003` — Mobile & Narrow Landscape Toolbar Title Crushed (`21.7px` / `88.5px`) & Duplicate Test IDs
- **Severity:** High (Responsive Blocker)
- **Component:** `resources/js/Pages/Appointments/Components/CalendarToolbar.tsx`, `resources/js/Components/ui/AppShellLayout.tsx`
- **Viewport / View:** `320×568`, `360×800`, `375×667`, `568×320`, `667×375`
- **Symptom:** On `320×568`, `[data-testid="calendar-header-title"]` (`October 2026`) was crushed to `21.73px` width (`scrollWidth: 165px`, `clientWidth: 22px`, showing only `...`) because `Today`, `<`, `>`, `h2`, and `+ New` were forced onto a single flex row. On `667×375`, an inline branch badge squeezed `October 2026` to `88.5px` (`Octob...`). Additionally, two `data-testid="btnNewAppointment"` buttons existed in the DOM simultaneously.
- **Resolution:** Refactored `CalendarToolbar.tsx` top row using `flex-wrap` and responsive `order-*` classes (`order-3 md:order-2 w-full md:w-auto md:flex-1`) so a single `btnNewAppointment` and single `calendar-header-title` exist in the DOM, giving the period title 100% row width on `<768px` (`>= 280px` on `320×568` and `>= 600px` on `667×375`). Also hid `role-context-badge` on `<640px` in `AppShellLayout.tsx` so the topbar heading is never crushed on `320px`.
- **Verification:** `PASS` — `[data-testid="calendar-header-title"]` width verified `>= 220px` across all 17 viewports and all 9 breakpoint boundary sweeps with zero truncation and zero button overlap.

---

### 5. `CAL-UI-004` — FullCalendar v7 CSS Selector Mismatch & Invalid `--fc-classic-border` Variable
- **Severity:** High (Visual Styling Defect)
- **Component:** `resources/css/clinic-calendar.css`, `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`
- **Viewport / View:** All viewports & views
- **Symptom:** `resources/css/clinic-calendar.css` targeted FullCalendar v6 HTML table tags (`table`, `td`, `th`, `.fc-daygrid-day`, `.fc-timegrid-slot`, `.fc-button`), which matched `0` DOM elements in FullCalendar v7 (`role="table"` `<div>` architecture). Additionally, `--fc-classic-border: 1px solid #e2e8f0` passed a border shorthand to `border-color: var(--fc-classic-border)`, causing the browser to reject the rule and render harsh `#1e293b` black grid borders.
- **Resolution:** Bound FullCalendar v7's deterministic class-injection props (`viewClass`, `tableClass`, `dayHeaderClass`, `dayCellClass`, `slotHeaderClass`, `eventClass`, `eventInnerClass`, `moreLinkClass`, `popoverClass`, `listDayHeaderClass`, `noEventsClass`) in `ClinicCalendar.tsx` and updated `--fc-classic-border: #e2e8f0` and `--fc-classic-strong-border: #cbd5e1` in `resources/css/clinic-calendar.css`.
- **Verification:** `PASS` — Verified subtle `#e2e8f0` slate grid borders, navy Today circle pill, and clean month/week/day cell heights across all views.

---

### 6. `CAL-UI-005` — Clicking a Specific Time Slot in Week/Day View Did Not Pre-Select the Clicked Hour
- **Severity:** Medium (Functional Workflow Defect)
- **Component:** `resources/js/Pages/Appointments/Calendar.tsx`, `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`
- **Viewport / View:** `timeGridWeek` and `timeGridDay`
- **Symptom:** Clicking a timed slot (e.g., `2026-10-30T14:00:00`) extracted only `2026-10-30` and always defaulted the modal time dropdown to the first morning slot (`09:00:00`) instead of `14:00:00`.
- **Resolution:** Extracted the `HH:mm:ss` time component in `Calendar.tsx` (`modalDefaultSlot`) when `dateStr` contains `'T'` and passed `defaultSlot={modalDefaultSlot}` to `CreateAppointmentModal.tsx` to pre-select the clicked slot when available.
- **Verification:** `PASS` — Verified via Vitest unit test and Playwright E2E test.

---

### 7. `CAL-UI-006` — Missing `Escape` Key Dismissal, Focus Return & Scrollbar Suppression
- **Severity:** Medium (Accessibility / Keyboard QA)
- **Component:** `AppointmentQuickView.tsx`, `CreateAppointmentModal.tsx`, `AppShellLayout.tsx`, `clinic-calendar.css`
- **Symptom:** Pressing `Escape` did not close `AppointmentQuickView`, `CreateAppointmentModal`, or the mobile navigation drawer; focus was not restored to the trigger element on modal close; and `scrollbar-width: none !important` hid scrollbars on scrollable calendar containers.
- **Resolution:** Added `Escape` key listeners, backdrop click dismissal, initial focus placement, and `previousFocusRef` focus restoration to `AppointmentQuickView.tsx`, `CreateAppointmentModal.tsx`, and `AppShellLayout.tsx`. Removed `scrollbar-width: none !important` from `clinic-calendar.css`.
- **Verification:** `PASS` — Verified in Vitest and Playwright E2E suite.

---

### 8. `CAL-UI-007` — Silent Slot-Loading Error State & Date-Range Feed Synchronization
- **Severity:** Medium (Resilience / Failure Handling)
- **Component:** `CreateAppointmentModal.tsx`, `Calendar.tsx`, `AppointmentCalendarController.php`
- **Symptom:** If `/app/calendar/slots` returned HTTP `500`/`401`/`403` or network failure, `CreateAppointmentModal` silently showed `"No available 1-hour slots"` instead of an explicit error alert. Navigating Prev/Next across months did not fetch `/app/calendar/events` for the new range, and `store()` JSON response omitted `patient_name` and `dentist_name`.
- **Resolution:** Added explicit HTTP `401`/`403`/`500`/network error handling (`data-testid="staffCreateAppointmentModalError"`, `role="alert"`) in `CreateAppointmentModal.tsx`, wired dynamic range fetching from `/app/calendar/events` with a dismissible `calendarFeedErrorBanner` (`role="alert"`) in `Calendar.tsx`, and enriched `AppointmentCalendarController::store()` and `events()` responses.
- **Verification:** `PASS` — Verified in Journey 4 (Failure Journey) of Playwright E2E suite and Vitest unit tests.

---

### 9. `CAL-UI-008` — WCAG AA Contrast Ratios on Gold Primary Button & Muted Labels
- **Severity:** Medium (Accessibility Contrast)
- **Component:** `CalendarToolbar.tsx`, `CreateAppointmentModal.tsx`, `AppointmentEvent.tsx`, `Calendar.tsx`
- **Symptom:** White text (`#ffffff`) on `#c5a059` gold button background had a `2.47:1` contrast ratio (below WCAG AA `4.5:1`), and `text-slate-400` / `opacity-60` form notes had `2.53:1`–`3.09:1` contrast.
- **Resolution:** Updated `btnNewAppointment` text to `text-slate-950` (`#020617`) on `#c5a059` (`7.8:1` WCAG AAA contrast) and replaced `text-slate-400`/`opacity-60` with `text-slate-600`/`text-slate-700` (`>= 4.8:1` contrast).
- **Verification:** `PASS` — Verified `0` WCAG AA contrast violations across all calendar states.

---

### 10. `CAL-UI-009` — External Google Fonts Stylesheet Violated Content Security Policy (`style-src 'self'`)
- **Severity:** Medium (CSP / Offline Resilience / Console Hygiene)
- **Component:** `resources/views/app.blade.php`
- **Symptom:** Automated console-error inspection caught browser CSP errors blocking `https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap` under `SecurityHeadersMiddleware` (`style-src 'self' 'unsafe-inline'`).
- **Resolution:** Removed the external Google Fonts `<link>` tags from `resources/views/app.blade.php` so all assets load strictly from `'self'` (local Vite bundle + Bootstrap Icons WOFF2) with zero external CDN requests.
- **Verification:** `PASS` — Verified `consoleErrors === []` and `pageErrors === []` across all Playwright test runs.

