# 06 — GROUPING, SEARCH AND STATUS FILTERS
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Search Bar Consistency, Status Filtering, and Presentation Modes  
**Date:** November 21, 2026  

---

## 1. Unified Search Bar

Both DCC and Patient Records share an identical, high-performance search input (`data-testid="input-ledger-search"`):
- **Debounced Input:** 250ms debounce prevents UI lockups on large patient histories.
- **Multi-Field Matching:** Matches case-insensitively against:
  - Procedure Description / Clinical Finding (`row.finding`)
  - Tooth Number (`row.tooth_number` or `#16`)
  - Date (`row.ledger_date`)
  - Attending / Signing Dentist (`row.doctor_name`, `row.signed_by_name`)

---

## 2. Standardized Status Filters

The status filter pill group provides 5 mutually exclusive options:
- `ALL`: Displays all active procedures regardless of payment or completion status.
- `COMPLETED`: Shows fully paid, finalized, or completed procedures.
- `PARTIAL`: Shows procedures with partial payments ($0 < \text{Paid} < \text{Net}$).
- `PENDING`: Shows active or unpaid procedures ($\text{Paid} = 0$).
- `SCHEDULED`: Shows planned procedures slated for future appointments.

*Note:* `LOCKED` is strictly removed from ordinary status filtering per Section 5 of the contract. Transaction protection and audit locks are system-level financial controls, not clinical treatment statuses.

---

## 3. Presentation Mode A — Group by Visit (Default)

- **Encounter Header Elevation:** Every visit is grouped inside an expandable/collapsible card (`data-testid="ledger-visit-group-{visitId}"`).
- **Header Summary Data:**
  1. Encounter Identifier: `Encounter #{visitId}` (or `Historical Procedures` for unlinked pre-existing entries).
  2. Visit Date: `YYYY-MM-DD`.
  3. Dentist: `Dr. Attending`.
  4. Procedure Count: e.g. `3 items`.
  5. Visit-Level Financial Totals: `Net`, `Paid`, and `Bal` (in rose if balance $> 0$, emerald if zero).
- **Expand / Collapse Control:** Single-click `+` / `−` toggle (`aria-expanded`) with animated accordion.
- **Table Interior:** Standardized 11 columns rendered inside each visit card.

---

## 4. Presentation Mode B — Chronological

- **Flat Chronological Sorting:** Displays all patient procedures in a single unified table sorted by date.
- **Direction Toggle:** Clinicians can sort ascending or descending by date.
- **Strict Column Purity:**
  - Zero `ENCOUNTER` column in table rows.
  - Zero `REMARKS` column in table rows.
  - The exact same 11 standardized columns as Group by Visit.
- **Pure Presentation Invariant:** Toggling between Group by Visit and Chronological only changes the visual rendering; it never alters, duplicates, or deletes underlying ledger rows.
