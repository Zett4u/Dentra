# Phase 10C — 34: Remediation Changelog, Categorized Matrix & Rollback Guide

---

## 1. Categorized Remediation Matrix

| # | Finding | Category | Affected Records | Fix / Action | Risk | Approval Required? |
|---|---|---|---|---|---|---|
| 1 | `LegacyMigrationService` dropped `18` card-only `treatment_sessions` (`visit_id=null`) | Cat 1 (Code) + Cat 2 (Data) | `34` items (`16` patients, `₱52,025` net, `16` FDI teeth) | Fixed importer + added idempotent backfill in `dentra:reconcile-phase10c` (`visit_id=null`) | Low | Yes (for staging `--apply`) |
| 2 | `LegacyMigrationService` hardcoded `paid_amount = 0.00` on `55` migrated items | Cat 1 (Code) + Cat 2 (Data) | `46` settled rows (`23` patients, `+₱67,675` phantom balance) | Fixed importer (`plan_item.paid`) + reversible backfill in `dentra:reconcile-phase10c` | Low | Yes (for staging `--apply`) |
| 3 | Missing V2 `treatment_plan_items` table & importer mapping (`0/220` imported) | Cat 1 (Code) + Cat 2 (Data) | `220` rows across `47` patients (`100 pending`, `18 scheduled`, `88 completed`, `13 cancelled`, `1 blank`) | Created `treatment_plan_items` migration/model + importer + `dentra:reconcile-phase10c` + `LedgerTab`/`OverviewTab` display | Low | Yes (for staging `migrate` + `--apply`) |
| 4 | `PatientFinancialSummaryService` deducted `draft` package payments (`₱6k`) & failed to exclude `planned`/`scheduled`/`archived` & returned false `'CREDIT'` | Cat 1 (Code) | `2` active pkgs (`#13,#15` `₱6k`), `5` false-`'CREDIT'` patients (`v2_pid 125,126,142,144,195`), plan debt prevention | Fixed `PatientFinancialSummaryService` & `VisitTreatmentLedger::isNonCollectibleStatus()` | Low | Code deploy only |
| 5 | `InitializeClinicalEncounterAction`, `DigitalIndexCardRepository`, `FollowUpCenterController` included `cancelled`/plan rows; DCC flipped `₱0` finalized invoices & read raw `$billingTotals`/`payment_date`; DCC Overview omitted standalone invoices | Cat 1 (Code) + Cat 4 (UI) | All encounters & DCC workspace patients | Fixed shared calculators + injected `financial_summary` into `Clinical/Workspace.tsx` | Low | Code deploy only |
| 6 | `ClinicAdminWorkspaceService` (`Dashboard`/`Reports`) omitted refunds/voids in collections & `BillingInvoiceController::index` KPI read unverified SQL columns | Cat 1 (Code) | Clinic-wide Dashboard, Reports & Billing KPIs | Fixed net `payment - refund/void` and `resolvedVerifiedPaid()` KPI aggregation | Low | Code deploy only |
| 7 | Invoice `#110` (`#56`) & `#58` (`#4`) DB `payment_status='unpaid'` mismatch | Cat 2 (Data) | `2` invoices (`id=58, 110`) | Reversible Phase 10B command `dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110` | Very Low | Yes (for staging execution) |
| 8 | `265` `treatment_history` audit rows, `39` header-only paid invoices, `₱1,000` package variance (`#7`), `12+16` non-FDI tokens, missing attachments `#1`/`#2`, `tpi #93` blank status | Cat 3 (Historical Exception) | Verified in snapshot (`47` patients / `1` pkg) | Preserved verbatim without synthetic edits or deletions; ambiguous `tpi #93` flagged `archived` (`raw_legacy_status=''`) | Zero | Reviewed / Preserved |

---

## 2. Modified & Added Files (Local Repository `/home/zendrick/projects/Clinic`)

- **Database & Models:**
  - `database/migrations/2026_12_03_000001_create_treatment_plan_items_table.php`
  - `app/Models/TreatmentPlanItem.php`
  - `app/Models/VisitTreatmentLedger.php`
- **Services, Actions, Commands & Controllers:**
  - `app/Domains/Migration/Services/LegacyMigrationService.php`
  - `app/Console/Commands/ReconcilePhase10CDataCommand.php`
  - `app/Domains/Billing/Services/PatientFinancialSummaryService.php`
  - `app/Domains/Patient/Services/PatientProfileService.php`
  - `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php`
  - `app/Domains/Workspace/Repositories/DigitalIndexCardRepository.php`
  - `app/Domains/Admin/Services/ClinicAdminWorkspaceService.php`
  - `app/Http/Controllers/Web/BillingInvoiceController.php`
  - `app/Http/Controllers/Web/FollowUpCenterController.php`
- **Frontend:**
  - `resources/js/types/inertia.ts`
  - `resources/js/Components/Clinical/TreatmentLedger.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/OverviewTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/LedgerTab.tsx`
  - `resources/js/Pages/Clinical/Workspace.tsx`
- **Tests:**
  - `tests/Feature/Migration/Phase10CDataIntegrityRecoveryTest.php`

---

## 3. Staging Execution & Deterministic Rollback Commands (Pending Approval)

### Staging Remediation Commands (Execute ONLY after fresh `dentra_staging` DB backup + explicit owner approval + deploy + `php artisan migrate`):
```bash
# 1. Dry-run preview (zero writes)
php artisan dentra:reconcile-phase10c --tenant=27 --branch=29 --source=/path/to/source_dominguez_db.sql.gz --json
php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --dry-run --json

# 2. Authorized execution (records SecurityAuditEvent ID)
php artisan dentra:reconcile-phase10c --tenant=27 --branch=29 --source=/path/to/source_dominguez_db.sql.gz --apply --json
php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --json
```

### Rollback Commands:
```bash
# Exact DB state rollback via recorded audit IDs:
php artisan dentra:reconcile-phase10c --tenant=27 --rollback --audit-id=<PHASE10C_AUDIT_ID>
php artisan dentra:reconcile-invoice-statuses --tenant=27 --rollback --audit-id=<PHASE10B_AUDIT_ID>

# Full schema migration rollback (only if reverting code + data together after data rollback):
php artisan migrate:rollback --path=database/migrations/2026_12_03_000001_create_treatment_plan_items_table.php
```
