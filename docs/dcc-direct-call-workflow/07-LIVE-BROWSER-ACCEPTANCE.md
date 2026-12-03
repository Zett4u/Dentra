# 07 — Live Local Browser Acceptance & Multi-Viewport Verification

**Environment:** Local Docker stack (`http://127.0.0.1:8000`, database `clinic_v2_testing`, synthetic clinic data only).  
**Script:** Verified via Playwright headless Chromium after final Vite build (`consoleErrors: []`, `pageErrors: []`, `httpErrors: []`).

## 1. Global Collapsed Sidebar Default Across Roles
- `org_owner` (`/app/foundation`): `initialOpen = "false"`, manual toggle `"true"` -> `"false"`
- `admin` (`/app/admin`): `initialOpen = "false"`, manual toggle `"true"` -> `"false"`
- `doctor` (`/app/dcc`): `initialOpen = "false"`, manual toggle `"true"` -> `"false"`
- `staff` (`/app/staff/dashboard`): `initialOpen = "false"`, manual toggle `"true"` -> `"false"`

## 2. Responsive Layout Check (Zero Horizontal Overflow)
| Viewport | DCC (`scrollWidth / innerWidth`) | Reception (`scrollWidth / innerWidth`) | Horizontal Overflow |
| :--- | :---: | :---: | :---: |
| `desktop-1440` (`1440x900`) | `1440 / 1440` | `1440 / 1440` | None |
| `laptop-1366` (`1366x768`) | `1366 / 1366` | `1366 / 768` | None |
| `tablet-768` (`768x1024`) | `768 / 768` | `768 / 768` | None |
| `mobile-390` (`390x844`) | `390 / 390` | `390 / 390` | None |

## 3. Direct Call-to-Now-Serving & Workspace Auto-Open
- Confirmed zero intermediate `Seat Patient` / `Start Consultation` / `dcc-called-queue-list` elements on DCC.
- **Scheduled Appointment `Call` (`DR2-20261203-001`):** `POST /app/queue/tickets/17/call` -> HTTP 200 -> immediately opened `/app/clinical/encounters/22`; returning to `/app/dcc` and reloading confirmed `Maria Santos` persisted in `NOW SERVING` (`Workspace` link `/app/clinical/encounters/22`) and removed from `NEXT IN QUEUE`.
- **Single-Click `Next Patient`:** `POST /app/queue/call-next` -> HTTP 200 -> immediately opened `/app/clinical/encounters/23`.
- **Walk-In `Call` (`DR1-20261203-002`):** `POST /app/queue/tickets/18/call` -> HTTP 200 -> immediately opened `/app/clinical/encounters/24`.
- **Encounter Follow-Up Modal:** Selecting `Schedule Follow-Up` inside `#cwCompleteVisitModal` launched `#staffCreateAppointmentModal` with `hasInlineTimeInput: false` and prefilled purpose `"Follow-Up Consultation"`.
- **Reception Walk-In Unassign Option:** Opened `Reassign or Unassign Dentist` on Walk-In `DR1-20261203-002` -> verified `option[value="__unassign__"]` present.

## 4. Sanitized Screenshot Evidence
- `screenshots/qa-owner-collapsed-1440.png`
- `screenshots/qa-dcc-before-call-1440.png`
- `screenshots/qa-clinical-workspace-opened-1440.png`
- `screenshots/qa-dcc-now-serving-1440.png`
- `screenshots/qa-encounter-followup-create-appt.png`
- `screenshots/qa-staff-walkin-reassign-unassign.png`
- `screenshots/qa-dcc-mobile-390.png`
