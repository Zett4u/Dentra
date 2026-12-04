# 08 — Local Browser Verification & Staging Readiness

## Visual Evidence Captured (`docs/appointment-capacity-engine/evidence/`)
1. `laptop-1366-create-3h-capacity.png` — Create Appointment (`1366×768`) showing `03:00 PM - 06:00 PM`, `3 hrs (180 min)`, and `3 / 3 remaining` per hourly slot.
2. `desktop-1440-3h-calendar.png` — Desktop Monthly Calendar (`1440×900`) after reload confirming persisted booking on Dec 22.
3. `desktop-1440-quickview-3h.png` — Appointment Details drawer (`1440×900`) showing `03:00 PM – 06:00 PM` and `3 hrs (180 min)`.
4. `tablet-768-reschedule-3h.png` — Reschedule modal (`768×1024`) moved to `2026-12-23` preserving `03:00 PM - 06:00 PM` and `3 hrs (180 min)`.
5. `mobile-390-agenda-fixed-3h.png` — Mobile Agenda (`390×844`) displaying `03:00 PM – 06:00 PM` and **`FIXED 3H`** (eliminating hardcoded `Fixed 1h`).
6. `mobile-390-open-time-saved.png` — Mobile Agenda (`390×844`) displaying `Open Time` booking confirmation banner after HTTP `201` creation.

## Staging Push / Deploy Status
- **Status:** **HELD LOCALLY** per explicit user instruction (*"also dont push the changes yet i still have one prompt then push it"*).
- **Target when authorized:** Commit scoped changes to `staging`, push `origin staging`, deploy Dokploy compose `dentra-staging-cr3whh` on `hostinger-dokploy`, and verify live `https://clinicstaging.xoftwarex.com`.
