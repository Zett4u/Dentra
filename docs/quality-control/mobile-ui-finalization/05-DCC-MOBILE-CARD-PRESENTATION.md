# DENTRA V2 — DCC & Digital Index Card Mobile Card Presentation

**Milestone:** Mobile UI Finalization  
**Component:** `resources/js/Components/Clinical/TreatmentLedger.tsx`  
**Locations:** Doctor Command Center (`/app/dcc`), Patient Profile Ledger Tab (`/app/patients/:id`)

---

## 1. Architectural Mandate & Problem Statement

The Digital Index Card (DIC) is the clinical source of truth in DENTRA V2. On desktop monitors, it presents an 11-column tabular ledger displaying:
`Date | Tooth | Procedure / Finding | Dentist | Status | Fee | Disc | Net | Paid | Bal | Actions`

Forcing this 11-column table onto mobile screens (< 768px) degraded readability, created accidental horizontal scroll overflow, and made clinical edits error-prone.

The user's core requirement:
> *DCC means Digital Index Card. It remains the canonical clinical ledger and source of truth. We want to preserve its actual functions while adapting its presentation for mobile... On mobile, do not force the desktop ledger table into a narrow viewport. Present each existing DIC treatment entry as a structured treatment card.*

---

## 2. Implemented Mobile Treatment Card Architecture

### A. Dual-Mode Viewport Presentation
- **Desktop (`hidden md:block`)**: Renders the complete, unchanged 11-column standardized table with inline table cell editing, visit footer totals, and print styling.
- **Mobile (`md:hidden`)**: Renders the **Mobile Treatment Card System**:
  - `data-testid="ledger-mobile-cards-list"`
  - `data-testid="ledger-mobile-card-${index}"`
  - `data-testid="ledger-mobile-toggle-${index}"`

### B. Treatment Card Visual & Data Structure
Each procedure entry is displayed as a structured, elevated touch card:
1. **Header Row**:
   - Treatment Date (`font-mono font-semibold text-slate-700 bg-slate-100`)
   - Tooth notation badge (e.g. `T#16` or `Full Arch`)
   - Clinical status pill (`COMPLETE`, `PARTIAL`, `PENDING`, `SCHEDULED`, `LOCKED`)
   - Expand/collapse chevron
2. **Body**:
   - Finding / Procedure Description (`text-sm font-bold text-slate-900`)
   - Assigned Dentist / Clinician name
3. **Four-Pillar Financial Summary**:
   - **Fee**: Gross procedure fee in PHP
   - **Disc**: Applied clinical discount
   - **Paid**: Cumulative paid amount (emerald)
   - **Due / Bal**: Remaining procedure balance (rose if > 0, emerald if ₱0.00)

### C. Touch-Friendly Mobile Actions & Inline Editing
When expanded, the card provides:
- **Record Payment (`+ Pay`)**: Triggers `handleOpenRowPayment(row)` opening the row-level payment modal with amount, payment method (Cash, GCash, Maya, Card), and real-time receipt generation.
- **Inline Mobile Edit**: Tapping `Edit` opens a dedicated mobile form with labeled inputs for Date, Tooth number, Finding, Fee, and Discount. Changes update the state immediately via `handleUpdateAnyRow` with automatic recalculation of Net, Paid, and Balance.
- **Audit History (`Audit`)**: Direct access to the immutable clinical audit trail for that procedure row.
- **Delete / Void (`Delete Row`)**: Safe removal or cancellation according to permissions.

### D. Group by Visit & Chronological Parity
- **Group by Visit (`recordGrouping === 'visit'`)**:
  - Encounters are grouped in collapsible accordions with date, doctor, procedure count, and balance pill.
  - Tapping toggles expansion using the shared `recordCollapsedVisits` state.
  - Each encounter concludes with a compact **Visit Subtotals Card**.
- **Chronological Mode (`recordGrouping === 'flat'`)**:
  - Displays all procedures chronologically with active search queries and status filter pills applied.

### E. Quick Add & Procedure Catalog
- Horizontal touch-scrollable quick add chips (+ Prophy, + Restoration, etc.).
- Procedure Catalog modal opens cleanly on mobile with category search and selection.
