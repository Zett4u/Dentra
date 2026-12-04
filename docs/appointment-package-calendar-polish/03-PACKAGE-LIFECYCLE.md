# Patient Package Membership Lifecycle Specification (`docs/appointment-package-calendar-polish`)

## Semantic Distinction: Cancel vs. Void

| Dimension | Cancel Membership (`POST /app/patients/packages/{id}/cancel`) | Void Membership (`POST /app/patients/packages/{id}/void`) |
|---|---|---|
| **Operational Purpose** | Terminate a valid enrolled package early (patient relocation, treatment discontinuation, package switch) | Invalidate a mistaken, duplicate, or accidental test enrollment |
| **Authorization Capability** | `billing.write` (requires active operational subscription; blocks read-only & cross-branch/tenant) | `billing.void_invoice` (restricted to org owner / clinic admin / void-authorized role) |
| **Allowed Source Status** | `ACTIVE` only | `ACTIVE` or `COMPLETED` |
| **Target Status** | `CANCELLED` | `VOIDED` |
| **Mandatory Reason** | Required (`string|min:3|max:500`) stored in `cancellation_reason` | Required (`string|min:3|max:500`) stored in `void_reason` |
| **Actor & Timestamp** | `cancelled_by_user_id`, `cancelled_at` | `voided_by_user_id`, `voided_at` |
| **Security Audit Action** | `billing.patient_package.cancelled` | `billing.patient_package.voided` |

## Financial Integrity Invariants

- Historical `PackagePayment`, `Invoice`, `InvoiceItem`, `PaymentTransaction`, and clinical `VisitTreatmentLedger` rows are **never deleted or zeroed**.
- Historical `contract_amount`, `discount_percent`, `discount_amount`, `total_payable`, `amount_paid`, and `remaining_balance` remain intact on the `patient_packages` record for audit trace clarity.
- Neither cancellation nor voiding issues an automatic refund (`refund_issued: false`). Any refund remains a separate authorized financial transaction workflow.
- Future installment payments against `CANCELLED`, `VOIDED`, or `EXPIRED` packages are blocked inside `RecordPackagePaymentAction` (`422` validation failure under `lockForUpdate()`).
- `PatientFinancialSummaryService::forPatients()` excludes `['CANCELLED', 'VOIDED', 'EXPIRED']` from active installment `Subscription Due` (`package_remaining_balance`) calculations.

## Membership Status Lifecycle

Supported statuses on `App\Models\PatientPackage`:
- `ACTIVE` -> collectable active installment/full-payment membership
- `COMPLETED` -> balance settled (`<= ₱0.001`)
- `CANCELLED` -> terminated early or replaced (`EnrollPatientPackageAction` / `Cancel`)
- `VOIDED` -> mistaken/duplicate enrollment voided by authorized admin/owner
- `EXPIRED` -> mapped cleanly for badge display & financial exclusion

## Auditable Membership History Feed

`PatientPackageLifecycleService::buildMembershipHistory()` aggregates relational timestamps and actors into an ordered chronological feed per patient covering:
1. Package enrollments (`enrolled`, contract & payable totals, notes, enrolling actor)
2. Package installment payments (`payment`, method, invoice #, receipt #, post-payment remaining balance, cashier)
3. Linked payment voids (`payment_voided`, reason, void actor)
4. Package completions (`completed`)
5. Package replacements / cancellations (`cancelled`, actor, reason, preserved paid sum, non-refund note)
6. Package voiding (`voided`, actor, reason, preserved financial trail)
