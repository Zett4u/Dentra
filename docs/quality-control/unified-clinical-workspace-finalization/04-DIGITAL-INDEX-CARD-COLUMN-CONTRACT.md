# 04 — DIGITAL INDEX CARD STANDARDIZED COLUMN CONTRACT
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Strict Table Column Structure, Editing Governance, and Calculation Formulas  
**Date:** November 21, 2026  

---

## 1. The Standardized 11-Column Specification

The Digital Index Card table in both DCC and Patient Records must render **exactly** the following 11 columns in this precise sequence:

| # | Header Label | Width / Align | Editability | Source / Calculation |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `DATE` | `w-28 text-left` | **Editable** | Date picker / ISO YYYY-MM-DD string. Preserves timestamp separately. |
| **2** | `TOOTH` | `w-16 text-center` | **Editable** | Tooth selector or input. Supports FDI permanent (11–48) and primary (51–85). |
| **3** | `PROCEDURE / CLINICAL FINDING` | `min-w-[200px] text-left` | **Editable** | Text input or populated via Procedure Catalog. |
| **4** | `DENTIST` | `w-28 text-left` | **System-Assigned** | Formatted name of attending/signing clinician (`formatDoctorLastNameInitial`). |
| **5** | `STATUS` | `w-24 text-center` | **System-Controlled** | Clinical status pill (`COMPLETED`, `PARTIAL`, `PENDING`, `SCHEDULED`). Zero `LOCKED`. |
| **6** | `FEE` | `w-24 text-right` | **Editable** | Numeric currency input. Recalculates Net and Balance. |
| **7** | `DISC` | `w-20 text-right` | **Editable** | Numeric discount amount. Capped at gross fee. Recalculates Net and Balance. |
| **8** | `NET` | `w-24 text-right` | **System-Calculated** | `Math.max(0, Fee - Discount)`. Direct manual overwrite strictly forbidden. |
| **9** | `PAID` | `w-24 text-right` | **Workflow-Editable** | Controlled payment allocation workflow. Cannot exceed Net. Direct raw overwrite forbidden. |
| **10** | `BAL` | `w-24 text-right` | **System-Calculated** | `Math.max(0, Net - Paid)`. Direct manual overwrite strictly forbidden. |
| **11** | `ACTIONS` | `w-28 text-center` | **Authorized Actions** | Inline Save/Edit, Payment Allocation trigger, Cancel X, and Audit Diff viewer. |

---

## 2. Explicit Column Omissions

1. **Zero ENCOUNTER Column:** The encounter identifier is elevated to the group header in `Group by Visit` mode (e.g., `Encounter #42 · 2026-11-21 · Dr. Santos · 3 items · Net ₱3,500.00`). In `Chronological` mode, rows are sorted purely by date with zero redundant encounter column cluttering the table.
2. **Zero REMARKS Column:** Treatment rows represent clinical and financial ledger entries. General encounter remarks belong in the visit's SOAP notes or expanded row details, not in an oversized table column.

---

## 3. Financial Invariants & Row Cancellation Rules

1. **Net Calculation:** $\text{Net} = \max(0, \text{Fee} - \text{Discount})$.
2. **Balance Calculation:** $\text{Balance} = \max(0, \text{Net} - \text{Paid})$.
3. **No Overpayment on Ledger Rows:** Paid amount cannot exceed Net ($\text{Paid} \le \text{Net}$).
4. **Row Cancellation Workflow:**
   - Clicking Cancel (**✕**) displays a confirmation dialog.
   - The row is **never hard-deleted**. It is soft-deleted (`is_deleted = true`, `deleted_at = now()`, `deleted_by_user_id = actor->id`) and logged in `ledger_edit_logs` with `field_changed = 'procedure_deleted'` and `edit_reason`.
   - Cancelled rows with allocated payments cannot be deleted without an authorized payment reversal transaction.
