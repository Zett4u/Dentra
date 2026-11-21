# 07 — FINANCIAL INTEGRITY, PAYMENT ALLOCATION & AUDIT TRAIL
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Financial Formulas, Controlled Payment Allocations, and Immutable Audit Logging  
**Date:** November 21, 2026  

---

## 1. Financial Invariants & Calculation Engine

All calculations across Patient Records and DCC derive from the canonical formulas:

$$\text{Net Fee} = \max(0, \text{Gross Fee} - \text{Discount Amount})$$
$$\text{Remaining Balance} = \max(0, \text{Net Fee} - \text{Allocated Payment})$$
$$\text{Visit Net} = \sum \text{Row Net Fee}, \quad \text{Visit Balance} = \sum \text{Row Remaining Balance}$$
$$\text{Lifetime Running Balance} = \sum_{\text{all rows}} \text{Net Fee} - \sum_{\text{all rows}} \text{Allocated Payment}$$

*Key Integrity Controls:*
- **Read-Only Net & Balance:** Net and Balance can never be manually entered or overwritten by users.
- **Overpayment Guard:** Allocated payment cannot exceed Net Fee ($\text{Paid} \le \text{Net}$). Submitting an amount exceeding the net fee triggers HTTP 422 `OVERPAYMENT_NOT_ALLOWED`.
- **Package Discount Integration:** When an active treatment package is present, discounts are validated against package limits.

---

## 2. Controlled Payment Allocation Workflow

Rather than allowing arbitrary direct table cell overwriting of the `PAID` column (which risks silent ledger corruption), editing `PAID` follows an authorized allocation workflow:
1. Clicking the **Paid** action on a row opens the **Payment Allocation Modal** (`data-testid="modal-row-payment"`).
2. The modal displays:
   - Procedure name and tooth number.
   - Net Fee, current Amount Paid, and remaining Balance Due.
   - Input for Amount to Pay ($\le$ remaining balance).
   - Payment Method selector (`cash`, `gcash`, `card`, `bank_transfer`, `maya`).
   - Transaction notes / reference.
3. Upon submission:
   - Validated server-side within a locked database transaction (`lockForUpdate`).
   - Increments `paid_amount` on `visit_treatment_ledgers`.
   - Records an immutable audit log entry in `ledger_edit_logs`.
   - Recalculates visit and lifetime running balances.

---

## 3. Row Cancellation & Soft-Deletion Protocol

When an authorized user cancels a row:
1. The UI prompts for explicit confirmation with an optional cancellation reason.
2. The backend soft-deletes the entry:
   ```php
   $row->is_deleted = true;
   $row->deleted_at = now();
   $row->deleted_by_user_id = $actor->id;
   $row->save();
   ```
3. A `procedure_deleted` audit entry is created in `ledger_edit_logs` recording the snapshot of all values.
4. **Financial Lock Protection:** If a row already has allocated payments ($\text{Paid} > 0$) or is part of a finalized invoice, cancellation is blocked unless an authorized payment refund/reversal is processed first.

---

## 4. Immutable Audit Trail Integration

Every modification to any treatment ledger entry is logged in `ledger_edit_logs`:
- `field_changed`: e.g. `fee`, `discount_amount`, `paid_amount`, `procedure_updated`, `procedure_deleted`.
- `old_value` and `new_value`: Full JSON snapshot or specific scalar transition.
- `edit_reason`: Mandatory for completed encounters or locked rows.
- `edited_by_user_id`: Authenticated user ID.
- `created_at`: Authoritative server timestamp.

Clinicians can view the audit log at any time via the **Treatment Audit History** modal or the row-level **Audit Diff** button.
