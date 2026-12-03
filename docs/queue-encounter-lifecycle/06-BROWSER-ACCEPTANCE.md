# 06 — Multi-Viewport Local Browser Acceptance

Executed via headless Chromium (`verify_overnight_lifecycle.mjs`) against local `http://127.0.0.1:8000` using synthetic patient `DEV-0002` (no production PII).

## End-to-End Verification Checklist
1. **Same-Day Active Flow:** Checked in synthetic patient walk-in -> called from DCC -> navigated to `/app/clinical/encounters/{visitId}` (`In Chair / Active`), DCC `NOW SERVING` populated, Patient Record header displayed `In Chair · Open DCC` -> **PASS**
2. **Overnight Unfinished Encounter Recovery:** Backdated only the synthetic QA encounter/ticket/notes/chair session by 2 days -> ran `php artisan clinic:reconcile-queue` (`Interrupted Visits=1, Reconciled Tickets=1, Released Chairs=1, Protected Midnight Active=0`) -> ran a second time (`No queue discrepancies or stale operatory sessions detected. All queues clean.`) -> **PASS**
3. **Next-Day Consistency Across Screens:**
   - `/app/dcc`: `NOW SERVING` cleared (`Queue is empty`, no prior-day hold) -> **PASS**
   - `/app/patients/{id}`: header badge reads `Not In Chair` (no `In Chair · Open DCC`), encounter row labeled `Incomplete / Interrupted` -> **PASS**
   - `/app/clinical/encounters/{visitId}`: historical encounter accessible and intact with `[data-testid="cw-interrupted-banner"]` (`Incomplete / Interrupted encounter from a prior session. Clinical notes and records remain preserved (Patient is not In Chair).`) -> **PASS**
4. **Next-Day Check-In & Call:** Checked in same patient next clinic day and called via DCC -> created distinct `visitId2 !== visitId1` cleanly -> **PASS**

## 4-Viewport Zero-Overflow & Console Cleanliness Audit
- `desktop-1440` (`1440×900`): Patient Record `scrollWidth=1440`, Clinical Workspace `scrollWidth=1440`, DCC `scrollWidth=1440` (`hasOverflow: false`)
- `laptop-1366` (`1366×768`): Patient Record `scrollWidth=1366`, Clinical Workspace `scrollWidth=1366`, DCC `scrollWidth=1366` (`hasOverflow: false`)
- `tablet-768` (`768×1024`): Patient Record `scrollWidth=768`, Clinical Workspace `scrollWidth=768`, DCC `scrollWidth=768` (`hasOverflow: false`)
- `mobile-390` (`390×844`): Patient Record `scrollWidth=390`, Clinical Workspace `scrollWidth=390`, DCC `scrollWidth=390` (`hasOverflow: false`)
- `consoleErrors`: `[]` (`0` errors)
- `pageErrors`: `[]` (`0` uncaught page errors)

## Screenshots Captured (`docs/queue-encounter-lifecycle/screenshots/`)
- `01-day1-active-workspace-1440.png`
- `02-day1-dcc-now-serving-1440.png`
- `03-day1-patient-record-in-chair-1440.png`
- `04-day2-dcc-clean-1440.png`
- `05-day2-patient-record-not-in-chair-1440.png`
- `06-day2-interrupted-encounter-1440.png`
- `07-patient-record-tablet-768.png`
- `07-patient-record-mobile-390.png`
- `08-interrupted-encounter-mobile-390.png`
