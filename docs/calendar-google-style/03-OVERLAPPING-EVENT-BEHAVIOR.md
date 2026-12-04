# Overlapping Event Behavior Proof (`docs/calendar-google-style`)

All overlap scenarios were implemented cleanly with native FullCalendar v7 `slotEventOverlap={true}` and `eventOrder="start,-duration,allDay,title"` rules and verified against rendered pixel geometry in Chromium (`1440×900`, `1366×768`, `768×1024`, `390×844`, `375×812`) plus JSDOM unit tests (`GoogleCalendarOverlap.test.tsx`).

## Combination Matrix Verified

| Scenario | Seeded Date (`http://localhost:8000`) | Appointments Included | Verified Rendering Behavior |
|---|---|---|---|
| **A — Same Starting Time** | `2026-12-05` | `3–6 PM` (3h), `3–4 PM` (1h), `3–4 PM` (1h) | All 3 render at exact `y=579px` across 3 distinct columns (`x=412, 746, 1080` at `1440px`), with `3h` block spanning `192px` (`3×` `64px`) |
| **B — Long + Sequential Overlaps** | `2026-12-07` | `3–6 PM` (3h), `4–5 PM` (1h), `5–6 PM` (1h) + Noon `11 AM–2 PM` & `12–1 PM` | Continuous 3h span (`192px`) remains intact on left; sequential `4–5 PM` and `5–6 PM` stack cleanly in right lane (`y=643`, `y=707`) |
| **C — Nested Intervals (incl. 30m)** | `2026-12-08` | `3–6 PM` (3h), `4–5 PM` (1h), `4:15–4:45 PM` (30m) + Open-Time (`Mendoza, Sofia`) | Outer 3h (`192px`), middle 1h (`64px` at `y=643`), inner 30m (`32px` at `y=659`) all visible simultaneously across 3 cascading columns |
| **D — Partial Staggered Overlaps** | `2026-12-09` | `3–5 PM` (2h), `4–6 PM` (2h), `4:30–5:30 PM` (1h) + Morning `10 AM–12 PM` (2h) | Three cascading columns at `y=579` (`128px`), `y=643` (`128px`), `y=675` (`64px`) with accurate staggered vertical offsets |
| **E — Mixed Cascade + Extended Hours** | `2026-12-10` | `3–4 PM` (1h), `3–5 PM` (2h), `4–7 PM` (3h), `5–6 PM` (1h), `6–8 PM` (2h) | Re-uses freed left columns after shorter events end; dynamically extends slot end bound to display full `6–8 PM` (`128px`) evening block |
| **F — High Concurrency (5 Simultaneous)** | `2026-12-11` | 5 simultaneous `10 AM` blocks: `3h`, `2h`, `90m`, `1h`, `30m` | Desktop shows all 5 columns (`x=412, 612, 813, 1013, 1213`); heights `192, 128, 96, 64, 32` px. Zero `+N more` hiding |
| **G — Adjacent Sequential Slots** | `2026-12-05` & `2026-12-11` | `9–10 AM`, `10–11 AM`, `11–12 PM` and `2–3 PM`, `3–4 PM`, `4–5 PM` | All adjacent appointments expand to full available width with identical left `x` coordinate and flush top/bottom transitions |

## Duration Proportional Scaling (64px/hour baseline)

- **30 minutes** -> `~32px` (`eventMinHeight={24}`)
- **60 minutes (1 hr)** -> `~64px`
- **90 minutes (1.5 hr)** -> `~96px`
- **120 minutes (2 hrs)** -> `~128px`
- **180 minutes (3 hrs)** -> `~192px`

## Interaction Verification

- Zero `+N more` popovers appear in Day View across any concurrency tier (`0` matched `.fc-more-link` / `+\d+ more` buttons).
- Clicking or tapping any primary, nested, or edge overlapping event block directly opens `AppointmentQuickView` (`[data-testid="appointmentQuickViewModal"]`) showing exact patient, persisted duration badge, time range, practitioner, and clinical actions.
