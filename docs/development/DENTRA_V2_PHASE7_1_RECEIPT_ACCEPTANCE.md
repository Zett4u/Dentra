# DENTRA V2 — Phase 7.1 Receipt Acceptance

## Canonical Receipt Contract (`PaymentReceiptPayloadBuilder`)
Every non-zero payment (service-only, package-only, single-invoice, DCC chair checkout, or combined multi-service + multi-package checkout) emits:
- `receipt_number` / `payment_number`
- `receipt_date`, `patient_name`, `patient_email`, `doctor_name`, `payment_method`, `reference_number`
- `payment_status` (`PAID IN FULL` | `PARTIALLY PAID` | `UNPAID`)
- `service_allocations[]`: `{ invoice_id, invoice_number, tooth_number, procedure_name, net_fee, paid_amount, remaining_balance }`
- `package_allocations[]`: `{ patient_package_id, package_name, remarks, amount_paid, previous_balance, remaining_balance }`
- `total_collected`, `remaining_service_balance`, `remaining_package_balance`, `balance_due`
- Backward-compatible `items[]`

## UI Receipt Rendering (`VisitReceiptModal.tsx`)
- Renders distinct **Service Allocations** and **Package Allocations** tables when allocation arrays are present.
- Displays **Amount Paid Today** (`data-testid="receipt-total-collected"`), **Remaining Service Balance**, and **Remaining Package Balance**.
- Supports **Print** (`window.print()`) and **Email Receipt** (routes to `/app/clinical/encounters/{visitId}/receipt/send` when `visit_id` is present, or `/app/billing/invoices/{invoiceId}/email-receipt` for standalone invoice receipts).
- Mounted in:
  - `Clinical/Workspace.tsx` (DCC)
  - `Patients/Workspace.tsx` (Patient Records active visit completion)
  - `Patients/Components/Tabs/BillingTab.tsx` (single invoice & combined checkout)
  - `Components/Clinical/PatientPackageTab.tsx` (DCC & Patient Records package installments)
