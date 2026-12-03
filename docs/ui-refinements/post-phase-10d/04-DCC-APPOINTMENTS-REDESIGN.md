# 04 — Doctor Command Center (DCC) Appointments & Layout Redesign

**Utilities:** `resources/js/lib/formatPatientName.ts`  
**Controller:** `app/Http/Controllers/Web/DoctorCommandCenterController.php`  
**Page:** `resources/js/Pages/DCC/CommandCenter.tsx`

---

## 1. Display-Only Patient Name Formatting (`formatDccPatientName`)

Implemented and exported `formatDccPatientName(fullName, firstName, lastName)` in `resources/js/lib/formatPatientName.ts`:

- Formats display names to uppercase **`LAST NAME, FIRST-NAME INITIAL`**:
  - `"Franchesca Venus Mendoza"` → `"MENDOZA, F."`
  - `"CJ Villanueva"` → `"VILLANUEVA, C."`
  - `"Analyn Bautista"` → `"BAUTISTA, A."`
- Prefers structured `patient_first_name` and `patient_last_name` sent from `DoctorCommandCenterController::buildSummary()` (preserves compound last names such as `Dela Cruz, Juan` → `DELA CRUZ, J.`) while handling comma-separated, single-word, and empty inputs safely without mutating stored patient records.
- Applied across DCC Appointments rows (omitting full-name `title` tooltips for privacy), Pending Walk-ins, Next in Queue, mobile cards, Today's Appointments Full Modal List, and the Reschedule drawer. Appointment search (`apptSearch`) matches both underlying `patient_name` and formatted display string.

---

## 2. Unified `TYPE · TIME` Column (`formatDccTypeTime`)

Merged separate `Time` and `Type` columns in `dccAppointmentColumns` into one **`Type · Time`** column (yielding 4 clean columns: `Patient`, `Type · Time`, `Status`, `Action`):

- `fixed_slot` / `fixed_one_hour`: **`FIXED · 10:00 AM–11:00 AM`**
- `open_time`: **`OPEN TIME · Anytime`**
- `walk_in`: **`WALK-IN · 10:15 AM`**

Mobile appointment cards render the unified `formatDccTypeTime(...).combined` label cleanly above the formatted patient name.

---

## 3. Rebalanced Two-Column Grid (`8 / 4`)

Updated the desktop operations grid in `CommandCenter.tsx`:

- **Today's Appointments (`data-testid="dcc-appointments-column"`):** Expanded from `lg:col-span-7 xl:col-span-7` to **`lg:col-span-8`** (~66.7%).
- **Pending Walk-ins (`data-testid="dcc-walkins-column"`):** Tightened from `lg:col-span-5 xl:col-span-5` to **`lg:col-span-4`** (~33.3%), and streamlined `walkInColumns` to 4 compact columns (`#`, `Patient` + assignment pill, `Check-In`, `Action`) so the narrow panel renders cleanly at `1024px`, `1366px`, and `1440px` without horizontal scroll, while stacking full-width below `lg` on tablet/mobile (`768x1024`, `390x844`).
