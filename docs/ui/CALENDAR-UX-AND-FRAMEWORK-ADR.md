# Architecture Decision Record (ADR): Clinical Calendar UX & FullCalendar Framework Selection

## 1. Context and Problem Statement
DENTRA V2 completed the initial appointment scheduling domain slice (S1-07.1), which provided database schemas, availability calculations, and transactional booking actions. However, the initial presentation layer relied on a custom HTML grid that lacked multi-view navigation (Month, Week, Day, Agenda), smooth hourly time grids, and Google Calendar-style interaction quality.

The clinic operations require a premium, intuitive scheduling workspace matching modern Google Calendar usability, while strictly maintaining Legacy V1 visual identity tokens (`#0e2238`, `#122a50`, `#c5a059`, `#2897b3`) and DENTRA V2 multi-tenant security invariants.

---

## 2. Framework Selection: FullCalendar Standard v7
The engineering team evaluated potential calendar frameworks:
1. **Custom React Hand-Rolled Time Grid:** High maintenance overhead, prone to layout bugs across mobile viewports, complex virtual scrolling for 24-hour grids.
2. **React Big Calendar:** Limited active maintenance, lacks modern theme system and native time-grid animations.
3. **FullCalendar Standard v7 React:** Mature, industry-standard, fully responsive, officially supports React 19, modular plugin architecture, MIT licensed.

### Package & License Details
- **Package:** `@fullcalendar/react` v7.1.3
- **Peer Dependency:** `temporal-polyfill` v1.0.6
- **License:** **MIT License** (Free open-source commercial use permitted without restrictions).
- **Installed Plugins:**
  - `classicThemePlugin` (`@fullcalendar/react/themes/classic`)
  - `dayGridPlugin` (`@fullcalendar/react/daygrid`)
  - `timeGridPlugin` (`@fullcalendar/react/timegrid`)
  - `listPlugin` (`@fullcalendar/react/list`)
  - `interactionPlugin` (`@fullcalendar/react/interaction`)

---

## 3. Standard vs. Premium Licensing Boundary
FullCalendar offers a commercial add-on ("FullCalendar Premium Scheduler") which provides multi-resource timeline columns (e.g. side-by-side vertical columns for 10 doctors simultaneously on a single day view).

- **Strict Boundary:** FullCalendar Premium is **NOT installed** and **NOT activated**.
- **MIT Standard Implementation:** In FullCalendar Standard, multi-practitioner scheduling is delivered through:
  - Practitioner filter dropdown (`All Practitioners` or specific practitioner).
  - Combined multi-doctor color-coded event chips in a shared calendar grid.
  - Quick-view popover displaying the assigned doctor's PRC credentials and specialization.
- **Future Commercial Consideration:** If the clinic leadership later requests simultaneous parallel practitioner columns in day view, FullCalendar Premium Scheduler can be evaluated under an owner-approved commercial license without altering the underlying appointment domain or database.

---

## 4. Visual Identity & Design-Token Mapping

| Token Name | Hex Code | Usage in FullCalendar Workspace |
| :--- | :--- | :--- |
| **Deep Navy** | `#0e2238` | Page headings, active toolbar navigation text, quick-view modal header. |
| **Brand Navy** | `#122a50` | Active view switcher pill background (`[Month]`), current-day calendar circle pill. |
| **Gold Accent** | `#c5a059` | "+ New Appointment" CTA button, current-time indicator line, in-progress appointment chip stripe. |
| **Cyan Accent** | `#2897b3` | Confirmed appointment chip stripe, patient link highlight. |
| **Slate Blue** | `#354a78` | Scheduled appointment chip stripe, legend indicator. |
| **Page Background** | `#f4f7fb` | Outer application workspace background. |
| **Card Border** | `#dfe6e8` / `#e2e8f0` | Calendar grid borders, toolbar dividing lines. |
| **Typography** | Inter | All date headers, hourly axis labels, and event titles. |

---

## 5. Google Calendar-Style Interactions Implemented

1. **Segmented View Switcher:**
   - Google Calendar pill control: `[ Month | Week | Day | Agenda ]`.
   - Smooth client-side switching between monthly overview, 7-day hourly grid, daily hourly timeline, and accessible chronological agenda.
2. **Date Navigation:**
   - Single-click "Today" jump button.
   - Previous (`<`) and Next (`>`) navigation buttons.
   - Dynamic localized date title (e.g. "October 2026", "Nov 1 – 7, 2026").
3. **Appointment Quick-View Popover:**
   - Clicking any appointment opens a Google Calendar-style detail modal.
   - Shows patient name, allocated chart number, practitioner with PRC license, branch, date/time, and a direct action to view the patient profile.
4. **Click-to-Book:**
   - Clicking an empty date or hourly time slot pre-populates the booking modal with the selected date and triggers real-time availability checks from the Laravel backend.

---

## 6. Features Intentionally Disabled (Security & Phase Boundary)

- **Drag-and-Drop Rescheduling:** Strictly disabled (`editable={false}`, `eventStartEditable={false}`). Unvalidated drag interactions could bypass double-booking locks and audit requirements.
- **Event Resizing:** Strictly disabled (`eventDurationEditable={false}`). Duration changes require medical review.
- **External Google Calendar Sync:** No outbound network calls to Google APIs; all clinical data remains on premise in DENTRA V2.

---

## 7. Status of Clinic Scheduling Rules

The following scheduling parameters are currently implemented as **Legacy-Derived Development Defaults** awaiting formal clinic operational sign-off:
- Working days: Monday–Saturday, Sunday closed.
- Working hours: 09:00–17:00.
- Mandatory lunch break: 12:00–13:00.
- Standard slot duration: 60 minutes.
- Single active appointment per patient per calendar day.

These remain flexible in the database schema (`dentist_schedules` table) and will be configurable per branch upon clinic approval.

---

## 8. Verification Evidence

- **PHPUnit Feature & Cumulative:** 291 passed, 1,347 assertions.
- **Vitest Component Tests:** 20 passed.
- **Playwright Browser E2E:** 6 passed (full suite).
- **Screenshots Captured:** 12 high-resolution screenshots covering desktop (1440x900), tablet (768x1024), mobile (390x844), quick-view, time grid, agenda, and conflict rejection.
- **Security Audits:** 0 npm vulnerabilities, 0 composer advisories.
