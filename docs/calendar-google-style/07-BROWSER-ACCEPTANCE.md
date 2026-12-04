# Live Local Browser Acceptance (`http://localhost:8000`)

Executed headless Chromium (Playwright) against the local Docker application (`dentra-web`, `clinic_v2_testing`, Makati Flagship Branch) seeded with **33 `[GCAL-SHOWCASE]` appointments** across 6 showcase dates (`2026-12-05`, `2026-12-07`, `2026-12-08`, `2026-12-09`, `2026-12-10`, `2026-12-11`).

## Summary Verdict

- **Status:** `PLAYWRIGHT_ACCEPTANCE_PASS`
- **Errors Detected:** `0` console errors, `0` uncaught page errors, `0` HTTP `>= 500` responses
- **Day View `+N more` Links:** `0` across all 6 dates and all viewports

## Rendered Pixel Geometry (`1440×900`, `64px/hour`)

- **`2026-12-05` (Morning Adjacent + Scenario A)**: `6` timed events (`9–10`, `10–11`, `11–12` aligned at `x=412, w=1001, h=64`; `3–6 PM` at `x=412, w=648, h=192`; `3–4 PM` Reyes at `x=746, w=648, h=64`; `3–4 PM` Santos at `x=1080, w=334, h=64`)
- **`2026-12-07` (Noon Span + Scenario B)**: `5` timed events (`11 AM–2 PM` `h=192`, `12–1 PM` `h=64`; `3–6 PM` `x=412, h=192`, `4–5 PM` `x=913, h=64`, `5–6 PM` `x=913, h=64`)
- **`2026-12-08` (Open Time + Scenario C)**: Open-Time bar (`Mendoza, Sofia`) + `2h` (`h=128`) + outer `3h` (`y=579, h=192`) + middle `1h` (`y=643, h=64`) + inner `30m` `4:15–4:45 PM` (`y=659, h=32`)
- **`2026-12-09` (Scenario D Partial)**: Morning `2h` (`h=128`) + `3–5 PM` (`x=412, y=579, h=128`) + `4–6 PM` (`x=746, y=643, h=128`) + `4:30–5:30 PM` (`x=1080, y=675, h=64`)
- **`2026-12-10` (Scenario E + Extended 6–8 PM)**: Cascade across left/right lanes + full extended evening block `06:00 PM – 08:00 PM` (`y=771, h=128`)
- **`2026-12-11` (Scenario F 5-Cols + Scenario G)**: 5 simultaneous `10 AM` blocks (`x=412, 612, 813, 1013, 1213`, heights `192, 128, 96, 64, 32`) + 3 afternoon full-width adjacent events (`2–3`, `3–4`, `4–5` at `x=412, w=1001, h=64`)

## Multi-Viewport Evidence Screenshots (`docs/calendar-google-style/evidence/`)

- Desktop `1440×900`:
  - `desktop-1440-day1-scenario-A-and-morning.png`
  - `desktop-1440-day2-scenario-B-sequential.png`
  - `desktop-1440-day3-scenario-C-nested-30m.png`
  - `desktop-1440-day4-scenario-D-partial.png`
  - `desktop-1440-day5-scenario-E-extended-8pm.png`
  - `desktop-1440-day6-scenario-F-5cols-and-G.png`
  - `desktop-1440-week-2026-12-07.png`
  - `desktop-1440-month-2026-12.png`
  - `desktop-1440-quickview-modal.png`
- Laptop `1366×768`: `laptop-1366-day6-scenario-F.png`, `laptop-1366-week-2026-12-08.png`
- Tablet `768×1024`: `tablet-768-day6-scenario-F.png`, `tablet-768-day4-scenario-D.png`
- Mobile `390×844`: `mobile-390-day6-scenario-F-5cols.png` (`data-mobile-day-scroll="true"`, horizontal scroller inside `.fc-dentra-v7`, outer `docScrollWidth <= 392`), `mobile-390-day3-scenario-C.png`, `mobile-390-quickview-modal.png`, `mobile-390-agenda-2026-12-08.png`
- Mobile `375×812`: `mobile-375-day1-scenario-A.png` (`docScrollWidth <= 377`)
