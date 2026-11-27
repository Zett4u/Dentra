# DENTRA V2 — Final Browser Acceptance (Phase B & C)

**Date:** 2026-11-25  
**Target:** `http://127.0.0.1:8000` (`dentra-web`, isolated local `clinic_v2_testing` DB)  
**Runtime:** `browser-use==1.0.8` (`browser-harness==0.1.13`, Python `3.11.18`, local Playwright Chromium `1255`)  
**Status:** **PASS (LOCAL ISOLATED BROWSER ACCEPTANCE COMPLETE)**

---

## 1. Phase B — Browser Runtime Resolution
- `browser-use --doctor`: `Chrome running: yes`, `own Chromium: open`.
- Navigated to `http://127.0.0.1:8000/login` (`title: Workforce Sign In & Platform Overview — DENTRA Clinical Platform`).

---

## 2. Phase C — Scenarios A–F Results (Synthetic Data Only)
- **Synthetic Patient:** `id=9`, `chart_number=2026-00002` (`P6Synthetic Patient596195`, `p6.synthetic.596195@example.test`)
- **Synthetic Walk-In Ticket & Visit:** `ticket_id=16` (`WI-20261125-002`), `visit_id=30`, `invoice=INV-20261125-0001`
- **Screenshots Directory:** `/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/p6-browser-acceptance/`

| Scenario | Objective & Steps Executed | Expected vs. Actual Result | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **Scenario A — Auth & Authorization** | `POST /dev/session-login` as `staff` (`/app/staff/dashboard`), `doctor` (`/app/dcc`), unauthorized `/app/admin/overview` check, `POST /logout`. | Staff landed on `/app/staff/dashboard`; Doctor landed on `/app/dcc`; unauthorized `/app/admin/overview` denied (`404`); `POST /logout` returned `200`. | **PASS** | `01-login.png`, `02-scenario-a-staff-reception.png`, `03-scenario-a-doctor-dcc.png` |
| **Scenario B — Reception & DCC Shared Workflow** | Created synthetic patient (`201`), created walk-in ticket `WI-20261125-002` (`201`) on Reception, switched to `doctor` on `/app/dcc`, verified `P6Synthetic` visible in DCC, called next (`POST /app/queue/call-next`). | DCC displayed Reception's walk-in immediately; `call-next` returned `200`, transitioned ticket `16` to `current`, and created `visit_id=30` without duplicates. | **PASS** | `04-scenario-b-reception-walkin.png`, `05-scenario-b-dcc-shared-queue.png` |
| **Scenario C — Clinical Workspace & Patient Record** | Opened `/app/clinical/encounters/30`, saved procedure (`Oral Prophylaxis`, Tooth `11`, Fee `1500`, Disc `300`, Paid `500`), saved SOAP notes (`200`), reloaded workspace, opened `/app/patients/9`. | Workspace & Patient Record loaded with all 7 tabs (`Overview`, `Appointments`, `Workspace`, `Packages`, `Invoices`, `Documents`, `History`) and displayed `Oral Prophylaxis`. | **PASS** | `06-scenario-c-clinical-workspace.png`, `07-scenario-c-workspace-reloaded.png`, `08-scenario-d-patient-record.png` |
| **Scenario D — Financial Workflow** | Verified `visitTotals` (`fee: 1500, discount: 300, net: 1200, paid: 500, balance: 700`), tested overpayment (`paid_amount: 1500` -> `422`), completed visit (`payment_amount: 700` -> `200`), checked `/app/patients/9?tab=billing`. | Overpayment rejected (`422`); completion returned `show_receipt: true`, `INV-20261125-0001`, `patient_email`, `total_billed: 1200`, `total_paid: 1200`, `balance_due: 0`; `Invoices` tab showed `INV-20261125-0001`. | **PASS** | `11-scenario-d-patient-invoices.png` |
| **Scenario E — Appointment Lifecycle** | Opened `/app/calendar`, fetched available slots (`2026-11-30 10:00`, `2026-12-01 11:00`), created `fixed_one_hour` appointment (`POST /app/appointments` -> `201`, `apptId: 5`), rescheduled (`PATCH /app/appointments/5/reschedule` -> `200`, `revision: 2`), verified `1` matching event in `/app/calendar/events` on `2026-12-01`, verified cancel without reason rejected (`422`), cancelled with `cancellation_reason: 'patient_request'` (`POST /app/appointments/5/cancel` -> `200`, `status: cancelled`, `revision: 3`), and verified MySQL (`appt_count: 1`, `queue_count: 0`). | Full create -> reschedule -> calendar verify -> reason-enforced cancel lifecycle passed with zero duplicate appointment or queue records. | **PASS** | `09-scenario-e-calendar.png`, `16-scenario-e-lifecycle-verified.png` |
| **Scenario F — Responsive Interface** | Tested `390x844`, `768x1024`, `1024x768`, and `1440x900` on `/app/dcc`, `/app/patients/9`, and `/app/clinical/encounters/30` (after mobile header & KPI strip fixes). | `scrollWidth <= innerWidth` (`overflow: false`) across all viewports; `kpiVisible: true` on `390x844` workspace. | **PASS** | `10-scenario-f-dcc-mobile-390.png`, `14-dcc-desktop-1440-v2.png`, `15-workspace-mobile-390-v2.png` |
