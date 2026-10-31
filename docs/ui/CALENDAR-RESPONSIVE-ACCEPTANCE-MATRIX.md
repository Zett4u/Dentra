# DENTRA V2 — S1-07.1B Calendar Responsive & Visual Acceptance Matrix

**Phase:** `S1-07.1B` — Master Responsive Visual QA & Security Containment Gate  
**Branch:** `feature/s1-07-1b-responsive-visual-quality`  
**Automated QA Gate Status:** `AUTOMATED QA PASS`  
**Owner Visual Acceptance Status:** `PENDING OWNER SIGN-OFF`

---

## 1. Viewport & Breakpoint Verification Matrix

Every viewport was tested against real `/app/calendar` rendering in Playwright Chromium (`1248`) with synthetic clinical data (`SYNTH-QA-01` through `SYNTH-QA-05`), verifying:
- `document.documentElement.scrollWidth <= document.documentElement.clientWidth` (`hasHorizontalOverflow === false`)
- `[data-testid="calendar-header-title"]` bounding width `>= 110px` and `headerTitleClipped === false`
- Zero bounding-box overlap between `[data-testid="calendar-header-title"]` and `[data-testid="btnNewAppointment"]`
- `minEventHeight >= 48px` in Week/Day views (`61px` measured) and `100%` row width in Agenda view

| Viewport Name | Dimensions (`W×H`) | Device Class | Views Verified | Page Overflow | Header Title Width | Automated QA Verdict | Owner Visual Sign-Off |
| :--- | :---: | :--- | :--- | :---: | :---: | :---: | :---: |
| `mobile-320x568-iphone-se` | `320×568` | Narrow Mobile (iPhone SE) | Month, Week, Day, Agenda, Modals | `false` (`320/320`) | `284px` | `AUTOMATED QA PASS` | `PENDING` |
| `mobile-360x800-android` | `360×800` | Small Android | Month | `false` (`360/360`) | `324px` | `AUTOMATED QA PASS` | `PENDING` |
| `mobile-375x667-iphone-se2` | `375×667` | iPhone SE 2nd/3rd Gen | Month | `false` (`375/375`) | `339px` | `AUTOMATED QA PASS` | `PENDING` |
| `mobile-390x844-iphone14` | `390×844` | iPhone 13/14 Standard | Month, Week, Day, Agenda, Drawer | `false` (`390/390`) | `354px` | `AUTOMATED QA PASS` | `PENDING` |
| `mobile-412x915-pixel7` | `412×915` | Pixel 7 / Large Android | Month | `false` (`412/412`) | `376px` | `AUTOMATED QA PASS` | `PENDING` |
| `mobile-430x932-iphone-promax` | `430×932` | iPhone Pro Max | Month | `false` (`430/430`) | `394px` | `AUTOMATED QA PASS` | `PENDING` |
| `landscape-568x320` | `568×320` | Short Mobile Landscape | Month, Create Modal | `false` (`568/568`) | `532px` | `AUTOMATED QA PASS` | `PENDING` |
| `landscape-667x375` | `667×375` | iPhone SE Landscape | Month | `false` (`667/667`) | `611px` | `AUTOMATED QA PASS` | `PENDING` |
| `tablet-600x960-small` | `600×960` | Small Tablet / Phablet | Month | `false` (`600/600`) | `564px` | `AUTOMATED QA PASS` | `PENDING` |
| `tablet-768x1024-ipad-portrait` | `768×1024` | iPad Portrait | Month, Week, Day, Agenda | `false` (`768/768`) | `392px` | `AUTOMATED QA PASS` | `PENDING` |
| `tablet-820x1180-ipad-air` | `820×1180` | iPad Air Portrait | Month | `false` (`820/820`) | `444px` | `AUTOMATED QA PASS` | `PENDING` |
| `tablet-1024x768-ipad-landscape` | `1024×768` | iPad Landscape | Month, Week, Day, Agenda | `false` (`1024/1024`) | `222px` | `AUTOMATED QA PASS` | `PENDING` |
| `desktop-1280x720-compact` | `1280×720` | Compact Clinic Laptop | Month | `false` (`1280/1280`) | `478px` | `AUTOMATED QA PASS` | `PENDING` |
| `desktop-1366x768-clinic-laptop` | `1366×768` | Common Reception Laptop | Month, Week, Day, Agenda | `false` (`1366/1366`) | `564px` | `AUTOMATED QA PASS` | `PENDING` |
| `desktop-1440x900-standard` | `1440×900` | Standard Desktop | Month, Week, Day, Agenda, Filter, Modals | `false` (`1440/1440`) | `638px` | `AUTOMATED QA PASS` | `PENDING` |
| `desktop-1920x1080-fhd` | `1920×1080` | Full HD Desktop | Month, Week, Day, Agenda | `false` (`1920/1920`) | `1118px` | `AUTOMATED QA PASS` | `PENDING` |
| `desktop-2560x1440-qhd` | `2560×1440` | Wide QHD Monitor | Month | `false` (`2560/2560`) | `1758px` | `AUTOMATED QA PASS` | `PENDING` |

---

## 2. Breakpoint Boundary Sweep Matrix (`800px` Height)

| Breakpoint Transition | Tested Widths (`px`) | Overflow Detected | Header Title Width (`px`) | Automated QA Verdict |
| :--- | :---: | :---: | :---: | :---: |
| `sm` (`640px`) Boundary | `639`, `640`, `641` | `false` | `603px`, `584px`, `585px` | `AUTOMATED QA PASS` |
| `md` (`768px`) Boundary | `767`, `768`, `769` | `false` | `711px`, `392px`, `393px` | `AUTOMATED QA PASS` |
| `lg` (`1024px`) Boundary | `1023`, `1024`, `1025` | `false` | `647px`, `222px`, `223px` | `AUTOMATED QA PASS` |

---

## 3. Reflow, DPR, Motion & Input Mode Matrix

| Condition Category | Tested Configuration | Evidence / Result | Verdict |
| :--- | :--- | :--- | :---: |
| **Browser Zoom / Reflow** | `100%`, `125%`, `150%`, `200%` on `1280×800` | Captured `zoom-100pct` through `zoom-200pct-1280x800.png`; controls wrap and remain clickable | `AUTOMATED QA PASS` |
| **Device Pixel Ratio (DPR)** | `DPR 1`, `DPR 2`, `DPR 3` on `390×844` | Verified via `browser.newContext({ deviceScaleFactor: 1|2|3 })` with zero overflow | `AUTOMATED QA PASS` |
| **Reduced Motion** | `prefers-reduced-motion: reduce` | Verified via `reducedMotion: 'reduce'` context | `AUTOMATED QA PASS` |
| **Touch Emulation** | `hasTouch: true, isMobile: true` (`390×844`) | Verified touch targets `>= 36×36px` (`w-9 h-9` / `min-h-9`) | `AUTOMATED QA PASS` |
| **Keyboard Navigation** | `Tab`, `Enter`, `Space`, `Escape` | Focus ring visible; `Escape` closes Quick View, Create Modal, and mobile drawer; focus returns to trigger | `AUTOMATED QA PASS` |
| **Browser Engine: Chromium** | Playwright `chromium_headless_shell-1248` | Full E2E + visual matrix executed | `AUTOMATED QA PASS` |
| **Browser Engine: Firefox** | Playwright Firefox | Binary not installed in `/home/zendrick/.cache/ms-playwright/` (offline sandbox) | `NOT VERIFIED` |
| **Browser Engine: WebKit** | Playwright WebKit | Binary not installed in `/home/zendrick/.cache/ms-playwright/` (offline sandbox) | `NOT VERIFIED` |

---

## 4. Calendar View & Interactive State Matrix

| View / Component | State / Scenario | Automated Verification | Screenshot Evidence | Verdict |
| :--- | :--- | :--- | :--- | :---: |
| **Month (`dayGridMonth`)** | Busy day (`>3` events) + `+1 more` link & popover | 3 chips + `+1 more` rendered on Oct 30; clicking opens `.fc-dentra-popover` | `desktop-1440x900-month-overflow-popover.png` | `AUTOMATED QA PASS` |
| **Month (`dayGridMonth`)** | Sparse day, Today navy pill, cross-month boundary dates | Verified Oct 15 (`1` event), Oct 30 (Today pill), Oct 31 (`1` event), Sep 27–Nov 7 boundaries | `desktop-1440x900-month.png` | `AUTOMATED QA PASS` |
| **Week (`timeGridWeek`)** | 64px 1-hour slots, 3 adjacent morning blocks + afternoon block | `minEventHeight = 61px`; all 3 lines (Time, Patient, Dentist) unclipped | `desktop-1440x900-week.png` | `AUTOMATED QA PASS` |
| **Week (`timeGridWeek`)** | Mobile `<640px` internal horizontal scroll | `.fc-dentra-view-timeGridWeek` (`min-width: 580px`) scrolls inside container without page overflow | `mobile-320x568-iphone-se-week.png` | `AUTOMATED QA PASS` |
| **Day (`timeGridDay`)** | Single-day schedule & click-to-book slot pre-selection | Clicking timed slot pre-selects `HH:mm:ss` in `CreateAppointmentModal` | `desktop-1440x900-day.png` | `AUTOMATED QA PASS` |
| **Agenda (`listWeek`)** | Full-width chronological clinical rows & status pills | `minEventWidth = 1094px` on `1440×900`; renders chart #, dentist, `FIXED 1-HR`, status pill | `desktop-1440x900-agenda.png` | `AUTOMATED QA PASS` |
| **Agenda (`listWeek`)** | Empty schedule state | Navigating to empty week renders `"No events to display"` cleanly | `desktop-1440x900-agenda-empty.png` | `AUTOMATED QA PASS` |
| **Create Appointment Modal** | Desktop `1440×900`, Mobile `320×568`, Landscape `568×320` | Scrollable body (`max-h-[calc(100dvh-1.25rem)]`), sticky header/footer, Escape closes | `modal-create-appointment-*.png` | `AUTOMATED QA PASS` |
| **Create Appointment Modal** | HTTP `409` Conflict Alert & HTTP `500` Slot Error Alert | Renders `staffCreateAppointmentConflictWarning` and `staffCreateAppointmentModalError` | `modal-conflict-409-warning.png`, `failure-slot-endpoint-500.png` | `AUTOMATED QA PASS` |
| **Appointment Quick View** | Desktop `1440×900` & Mobile `320×568` | Displays full clinical metadata, patient record link, closes on Escape / button / backdrop | `modal-quick-view-desktop.png`, `modal-quick-view-mobile-320x568.png` | `AUTOMATED QA PASS` |
| **Events Feed Error Banner** | HTTP `500` on `/app/calendar/events` during navigation | Displays dismissible `calendarFeedErrorBanner` (`role="alert"`) | `failure-events-feed-500.png` | `AUTOMATED QA PASS` |

