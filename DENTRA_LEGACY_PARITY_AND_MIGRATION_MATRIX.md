# DENTRA V2 — LEGACY V1 PARITY & MIGRATION MATRIX

**Date**: November 6, 2026
**Read-Only Legacy Source**: `/home/zendrick/projects/ProjectClinic - Copy`
**Target V2 Repository**: `/home/zendrick/projects/Clinic`

---

## 1. Legacy V1 to DENTRA V2 Functional Parity Mapping

| Legacy V1 Module / Manual Reference | Legacy V1 Implementation | DENTRA V2 Modernized Implementation | Security & Multi-Tenant Upgrade | Parity Status |
|---|---|---|---|---|
| **6-Tab Follow-Up Center** (`All`, `Pending Confirmation`, `Confirmed`, `Inactive`, `With Balance`, `Ready to Schedule`) | Legacy PHP `follow_up_center.php` | [`FollowUpCenterController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FollowUpCenterController.php) + [`FollowUp/Index.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/FollowUp/Index.tsx) | Strict `tenant_id` & `branch_id` scoping + Clinical Follow-Ups & Recalls (`clinical_follow_ups`) | **100% Parity + Enhanced** |
| **Digital Index Card** (Date, Tooth, Procedure/Finding, Dentist, Fee, Discount, Paid, Balance, Previous Balance, Remarks, Status) | Legacy `patient_visits` & `visit_ledger` | [`TreatmentLedger.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/Clinical/TreatmentLedger.tsx) + [`ClinicalLedgerController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalLedgerController.php) | Immutable `LedgerEditLog` audit trail, row duplication, print layout, bi-directional Odontogram sync | **100% Parity + Enhanced** |
| **Interactive 5-Surface Odontogram** (Permanent `11–48` & Primary `51–85` Dentition, Surfaces `M, D, O/I, B/F, L/P`) | Legacy JS canvas/SVG tooth chart | [`OdontogramChart.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/Clinical/Odontogram/OdontogramChart.tsx) + [`SaveToothConditionAction.php`](file:///home/zendrick/projects/Clinic/app/Domains/Clinical/Actions/SaveToothConditionAction.php) | Per-tooth revision history, clinical status classification (`existing`, `proposed`, `in_progress`, `completed`), optional Index Card sync | **100% Parity + Enhanced** |
| **Clinic-Selectable Default Chart** (`digital_index_card`, `odontogram`, `split`) | Legacy clinic preference | [`FrontendFoundationController::updateClinicalPreferences`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php) + [`Workspace.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Clinical/Workspace.tsx) | Tenant-scoped preference with per-visit clinician view switcher | **100% Parity** |
| **Queue Ticket Numbering & 3-Tier Call Next** (`Q-XXX`, `WI-YYYYMMDD-XXX`, `DR{id}-YYYYMMDD-XXX`) | Legacy queue counter & reception board | [`QueueTicketService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Queue/Services/QueueTicketService.php) + [`CallNextPatientAction.php`](file:///home/zendrick/projects/Clinic/app/Domains/Queue/Actions/CallNextPatientAction.php) | `SELECT ... FOR UPDATE` row locking prevents two doctors from claiming the same patient simultaneously | **100% Parity + Hardened** |
| **Page 119 Contractual Package Edit-Lock & Installments** | Legacy `2026_10_package_payment_void.sql` | [`ClinicPackageController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicPackageController.php) + [`PatientPackageController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/PatientPackageController.php) | Blocks destructive price/session mutations once patients are enrolled (`422 Unprocessable Entity`) | **100% Parity** |
| **Doctor & Staff POS Billing, Receipts & Admin Void/Refund** | Legacy invoice & payment tables | [`BillingInvoiceController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/BillingInvoiceController.php) + [`Billing/Index.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/Index.tsx) | Idempotency keys, reference uniqueness, Index Card balance sync, admin-only void/refund with mandatory reason | **100% Parity + Hardened** |

---

## 2. Deterministic Migration & Reconciliation (`dentra:migrate-legacy`)

- **Command**: `php artisan dentra:migrate-legacy {--dry-run} {--sanitize} {--tenant=} {--branch=} {--json}`
- **Service**: [`LegacyMigrationService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Migration/Services/LegacyMigrationService.php)
- **Safety Guarantees**:
  - `--dry-run` performs **zero database writes** while validating deterministic IDs and calculating exact financial reconciliation (`source_total_fees` vs `migrated_total_fees`, `source_total_paid` vs `migrated_total_paid`, `source_total_balance` vs `migrated_total_balance`).
  - Live execution is strictly **idempotent**: re-running the migration updates existing records by deterministic keys (`chart_number`, `invoice_number`, `payment_number`) without creating duplicate patients, visits, invoices, or payments.
  - Real Legacy patient production data import into general shared staging remains **BLOCKED** by governance policy until explicit owner authorization; `--sanitize` is used for synthetic staging verification.

