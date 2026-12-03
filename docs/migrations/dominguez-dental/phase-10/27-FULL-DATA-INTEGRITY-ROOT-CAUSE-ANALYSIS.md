# Phase 10C — 27: Full Data Integrity Root-Cause Analysis

- **Initiative:** DENTRA Phase 10C — Full Clinical & Financial Data Integrity Recovery (`WS1 Only`)
- **Snapshot Baseline:** `PHASE9-DOMINGUEZ-20261203T080000Z` | **Import Batch:** `PHASE9-DOMINGUEZ-20261203T081000Z`
- **Target Clinic:** `dentra_staging` `Tenant #27` (`Dominguez Dental Aesthetic`, `Branch #29`)
- **Inspection Method:** Read-only comparison of frozen Legacy V1 SQL snapshot (`source_dominguez_db.sql.gz`), live `dentra_staging` tables, and full PHP/TypeScript codebase architecture.

---

## 1. End-to-End Dependency Map

```text
Legacy V1 (`dominguez-dental-db` / Snapshot PHASE9-DOMINGUEZ-20261203T080000Z)
  ├─ users (207), patient_visits (65), medical_records (44), appointments (231), queue_tickets (81)
  ├─ treatment_cards (47) -> treatment_sessions (52) -> treatment_session_items (89)
  ├─ treatment_plan_items (220), treatment_history (265 audit rows)
  ├─ invoices (100), invoice_items (120), payment_transactions (58)
  └─ clinic_packages (9), patient_packages (22), package_payments (37)
        │
        ▼
Migration Importer (`LegacyMigrationService::migrateFromSqlDump`)
  ├─ BUG 1: Skipped 18 `treatment_sessions` where `visit_id IS NULL` (dropped 34 completed procedures / ₱52,025 net!)
  ├─ BUG 2: Hardcoded `paid_amount = 0.00` on all 55 imported `visit_treatment_ledgers` (threw away `plan_item.paid` = ₱67,675!)
  ├─ BUG 3: No `treatment_plan_items` V2 table existed -> dropped all 220 treatment plan items (`47` patients)
  └─ BUG 4: Persisted raw V1 blank/unpaid `invoices.payment_status` on `#110` (`#56`) and `#58` (`#4`)
        │
        ▼
Destination Database (`dentra_staging` Tenant #27)
        │
        ▼
Domain Services & API Controllers
  ├─ PatientFinancialSummaryService
  │    ├─ BUG 5: Counted `status = 'draft'` package_payments (`₱6,000`), lowering active package balance (`₱535,200` vs `₱541,200`)
  │    ├─ BUG 6: Did not exclude `planned` / `scheduled` / `archived` ledger rows from collectible debt
  │    └─ BUG 7: `resolveFinancialStatus($totalNet + $allPkgNet, $totalCollected)` returned false `'CREDIT'` on 5 patients owing up to ₱23,800
  ├─ InitializeClinicalEncounterAction (DCC)
  │    ├─ BUG 8: Inline status check flipped `₱0.00` finalized invoices to `'unpaid'` & summed raw invoice columns instead of `resolvedVerifiedPaid()`
  │    ├─ BUG 9: `$previousBalance` included `'cancelled'` rows and used float math; `$tx->payment_date` read nonexistent column (`recorded_at`)
  ├─ DigitalIndexCardRepository & FollowUpCenterController
  │    └─ BUG 10: Summed `'cancelled'` / `'planned'` rows inside clinical balance calculations
  ├─ ClinicAdminWorkspaceService (Dashboard & Reports)
  │    └─ BUG 11: Summed `action = 'payment'` without subtracting `'refund'` / `'void'` transactions; read unverified cached `balance_due`
  └─ BillingInvoiceController::index KPI Summary
       └─ BUG 12: Summed raw DB `invoices.payment_status` / `balance_due` columns instead of `PaymentTransaction` verified math
        │
        ▼
Frontend Views (`Patients/Workspace`, `OverviewTab`, `LedgerTab`, `TreatmentLedger`, `Clinical/Workspace`, `Billing/Index`, `Reports`)
```

---

## 2. Verified Systemic Root Causes

1. **Category 1 — Migration Importer Omissions (`LegacyMigrationService.php`):**
   - `treatment_sessions` with `visit_id IS NULL` (`18` valid-card locked sessions = `34` procedures totaling `₱52,025.00` net) were discarded solely because V1 allowed Treatment Card sessions without creating a `patient_visits` row.
   - `visit_treatment_ledgers.paid_amount` was hardcoded to `0.00` across all `55` migrated items despite `84/89` `treatment_session_items` having exact source `paid` on their linked `treatment_plan_items` (and verified `paid` service invoices). This caused `₱67,675.00` of **phantom outstanding ledger debt** across `23` patients (`total_outstanding = ₱606,015.00` instead of `₱544,340.00`).
   - All `220` `treatment_plan_items` (`100 pending`, `18 scheduled`, `88 completed`, `13 cancelled`, `1 blank=''`) across `47` patients had zero V2 destination rows.
2. **Category 1 — Financial Aggregation & Cross-Screen Calculators:**
   - `PatientFinancialSummaryService` deducted `draft` package payments (`₱6,000` across `patient_packages` `#13` and `#15`), treated `planned`/`scheduled` ledger rows as collectible debt, and miscomputed `financial_status` as `'CREDIT'` when standalone/package invoice collections exceeded incomplete `index_card_totals.net`.
   - `InitializeClinicalEncounterAction`, `DigitalIndexCardRepository`, `FollowUpCenterController`, `ClinicAdminWorkspaceService`, and `BillingInvoiceController` independently computed totals with divergent rules on cancelled/planned rows, `₱0.00` finalized invoices, refunds/voids, and `recorded_at`.
3. **Category 3 — Preserved Source Anomalies:**
   - All `11` Phase 9 documented exceptions were re-verified against `source_dominguez_db.sql.gz`: `39` header-only paid invoices (`₱169,625`), `₱1,000` package overpayment (`patient_packages.id=7`, `3` completed payments totaling `₱21,000` vs `₱20,000` contract), `265` `treatment_history` card audit rows (`220` `procedure_added`, `32` `procedure_updated`, `13` `procedure_cancelled`), `12+16` non-FDI tooth tokens, and missing attachments `#1`/`#2` are genuine V1 source characteristics that must be preserved without fabricating data.
