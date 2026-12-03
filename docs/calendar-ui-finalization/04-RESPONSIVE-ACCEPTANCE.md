# 04 — Responsive Acceptance Report

## Target Viewports Verified
Live Chromium (`Playwright`) inspection against the built local application (`http://127.0.0.1:8000/app/calendar`) verified all required viewports with **0 horizontal page overflow** (`document.documentElement.scrollWidth - document.documentElement.clientWidth === 0`) and **0 console or uncaught page errors**:

| Viewport | Mode Verified | Row Count | Max Row Height | Horizontal Overflow | Screenshot Evidence |
|---|---|---:|---:|---:|---|
| `1440 × 900` (Desktop) | General Card View | 5 | — | `0px` | `screenshots/01_general_desktop_card_1440.png` |
| `1440 × 900` (Desktop) | General List View (`Date \| Time \| Patient \| Status \| Action`) | 5 | `47px` | `0px` | `screenshots/02_general_desktop_list_1440.png` |
| `1440 × 900` (Desktop) | Sort Asc (`Oldest first ↑`) vs Desc (`Newest first ↓`) | 2 | `47px` | `0px` | `screenshots/03_desktop_sort_asc.png`, `screenshots/04_desktop_sort_desc.png` |
| `1366 × 768` (Laptop) | General List View | 5 | `47px` | `0px` | `screenshots/05_laptop_list_1366.png` |
| `768 × 1024` (Tablet) | General List View | 5 | `47px` | `0px` | `screenshots/06_tablet_list_768.png` |
| `1440 × 900` (Desktop) | Patient-Filtered List View | 5 | `47px` | `0px` | `screenshots/07_patient_desktop_list_1440.png` |
| `1440 × 900` (Desktop) | Patient-Filtered Card View | 5 | — | `0px` | `screenshots/08_patient_desktop_card_1440.png` |
| `393 × 852` (Mobile) | General Card & Compact List View | 5 | `59px` | `0px` | `screenshots/09_mobile_393_card.png`, `screenshots/10_mobile_393_list.png` |
| `390 × 844` (Mobile) | General Card & Compact List View | 5 | `59px` | `0px` | `screenshots/09_mobile_390_card.png`, `screenshots/10_mobile_390_list.png` |

## Acceptance Checklist Results
- Zero horizontal page overflow at all 5 target viewports.
- No clipped sorting controls or filter buttons (compact horizontally scrollable filter strip on narrow mobile screens).
- Status labels unclipped across Card and List views (`Pending`, `Confirmed`, `Checked In`, `Completed`, `Cancelled`).
- No duplicated patient info between selected-patient summary and cards; List View displays only Date, Time, Patient, Status, Details.
- `390 × 844` (Mobile) | Clean Calendar Header (`No List toggle`) | — | — | `0px` | `screenshots/11_mobile_390_calendar_clean.png`
- Zero horizontal overflow on the 4-tab status strip (`All`, `Upcoming`, `Past`, `Cancelled`) at `393px` and `390px` (`filter tab overflow: 0`).
