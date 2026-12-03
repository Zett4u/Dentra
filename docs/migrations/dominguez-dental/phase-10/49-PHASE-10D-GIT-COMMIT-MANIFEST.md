# Phase 10D — 49: Git Commit Manifest & Workspace Curation

- **Repository:** `/home/zendrick/projects/Clinic`
- **Current Branch & `HEAD`:** `staging` @ `56c3e6c7ab2264199dd1866c522d1d765c8f266d` (`docs(migration): publish Phase 8 Dominguez Dental evidence package & harden staff /app/dcc intended guard`)
- **Workspace Curation Policy:** Commit **ONLY** curated Phase 10B / 10C / 10D clinical & financial reconciliation code, migrations, tests, and Phase 10B/10C/10D docs (`22–50`). **Never** stage, commit, discard, reset, or overwrite unrelated dirty workspace files.

---

## 1. Curated Proposed Commit Contents (`54` Files Total)

### A. Schema Migration, Models & Console Commands (`6` files)
1. `database/migrations/2026_12_03_000001_create_treatment_plan_items_table.php` — Creates `treatment_plan_items` schema required by Phase 10C/10D plan recovery (`up()` / `down()`).
2. `app/Models/TreatmentPlanItem.php` — Tenant-scoped Eloquent model (`BelongsToTenant`) for imported Legacy V1 `treatment_plan_items`.
3. `app/Models/Invoice.php` — Adds canonical payment resolution helpers (`resolvedVerifiedPaid()`, `resolveCanonicalPaymentStatus()`, `canonicalPaymentStatus()`).
4. `app/Models/VisitTreatmentLedger.php` — Defines `NON_COLLECTIBLE_STATUSES` (`cancelled`, `planned`, `scheduled`, `archived`) and `isNonCollectibleStatus()`.
5. `app/Console/Commands/ReconcilePhase10CDataCommand.php` — Idempotent, tenant-scoped, fail-closed dry-run/apply/rollback CLI recovery for card-only procedures, FDI tooth records, ledger paid backfills, and treatment plan items.
6. `app/Console/Commands/ReconcileInvoiceStatusesCommand.php` — Tenant-scoped, invoice-scoped reversible CLI reconciliation for stale `invoices.payment_status` / blank transaction metadata (hardened in Phase 10D to default dry-run unless `--apply`).

### B. Backend Domain Services, Actions & Controllers (`10` files)
7. `app/Domains/Billing/Services/PatientFinancialSummaryService.php` — Canonical cent-safe patient summary excluding draft/void package payments, separating non-collectible/planned charges, eliminating false `'CREDIT'`, and deduplicating `visit_id = NULL` ledger/invoice payments.
8. `app/Domains/Billing/Actions/RecordPaymentTransactionAction.php` — Uses canonical invoice status resolution and blocks duplicate payment on `$0` balance.
9. `app/Domains/Admin/Services/ClinicAdminWorkspaceService.php` — Computes dashboard & branch reports using `resolvedVerifiedPaid()` minus refunds/voids/reversals.
10. `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php` — Synchronizes encounter financial summary, historical ledger exclusion, and verified invoice sums.
11. `app/Domains/Export/Services/TenantDataExportService.php` — Exports canonical invoice `payment_status` with eager-loaded payments.
12. `app/Domains/Migration/Services/LegacyMigrationService.php` — Exposes `SOURCE_SYSTEM`, preserves valid-card unlinked `treatment_sessions` (`visit_id = null`), classifies `treatment_plan_items`, and derives canonical invoice statuses on future imports.
13. `app/Domains/Patient/Services/PatientProfileService.php` — Wires canonical invoice statuses, `PatientFinancialSummaryService`, `financial_status`, and `treatment_plan_items` payload into Patient Workspace *(contains benign pre-existing lines 127–141 `ClinicTimezone::wallClockToIso8601` helper call whose class already exists in `HEAD` `56c3e6c`)*.
14. `app/Domains/Workspace/Repositories/DigitalIndexCardRepository.php` — Uses cent-safe `sumLedgerRows` excluding non-collectible statuses from visit/lifetime balances.
15. `app/Http/Controllers/Web/BillingInvoiceController.php` — Unifies `index()`, `patientCheckout()` (via `PatientFinancialSummaryService::forPatient`), CSV export, and `transformInvoice()` on canonical verified paid math.
16. `app/Http/Controllers/Web/FollowUpCenterController.php` — Excludes `NON_COLLECTIBLE_STATUSES` from debtor ledger balance queries.

### C. Frontend Workspace Views & TypeScript Definitions (`6` files)
17. `resources/js/Components/Clinical/TreatmentLedger.tsx` — Excludes `planned`/`scheduled`/`archived`/`cancelled` from collectible clinical ledger balance math.
18. `resources/js/Pages/Billing/InvoiceShow.tsx` — Handles finalized `$0` invoices as `Paid`, guards `isCreditBalance` cleanly, and hides `Record Payment` when settled.
19. `resources/js/Pages/Clinical/Workspace.tsx` — Reads canonical `financial_summary` (`total_outstanding`, `package_remaining_balance`) on Clinical Command Center Overview.
20. `resources/js/Pages/Patients/Components/Tabs/LedgerTab.tsx` — Renders `treatment_plan_items` & status badges (`pending`, `scheduled`, `completed`, `cancelled`, `archived`) alongside executed procedures.
21. `resources/js/Pages/Patients/Components/Tabs/OverviewTab.tsx` — Separates `treatment_plan_totals.active_estimate` banner from collectible debt *(carries benign pre-existing lines 48–50 V2 upcoming appointment status filter)*.
22. `resources/js/types/inertia.ts` — Adds `treatment_plan_items`, `treatment_plan_totals`, and `financial_status` TypeScript definitions.

### D. Automated Regression Tests (`3` files)
23. `tests/Feature/Billing/Phase10BLedgerStatusConsistencyTest.php` — Verifies canonical invoice status parity, duplicate-payment rejection, cross-tenant `404` isolation, fail-closed dry-run default, `--apply`, and `--rollback`.
24. `tests/Feature/Migration/Phase10CDataIntegrityRecoveryTest.php` — Verifies full Phase 10C/10D reconciliation, idempotency, rollback, anti-double-counting (`visit_id=null` + standalone invoices), draft package exclusion, and HTTP Inertia/JSON parity across all 9 routes.
25. `resources/js/__tests__/InvoiceShow.test.tsx` — Vitest regression test for finalized zero-value invoice `Paid` badge and hidden payment action.

### E. Phase 10B / 10C / 10D Acceptance & Audit Evidence Docs (`29` files)
26–54. `docs/migrations/dominguez-dental/phase-10/22` through `50` (specifically docs `22`–`26` Phase 10B, `27`–`36` Phase 10C, and `37`–`50` Phase 10D backup, dry-run, rehearsal, code review, commit manifest, and deployment readiness evidence).

---

## 2. Explicitly Excluded Unrelated Workspace Files (Do NOT Stage / Commit / Discard)

All pre-existing dirty/untracked files below remain untouched in the working tree:
- **Branch-Aware Email & Appointment UX Workstream:** `app/Domains/Appointment/Actions/RescheduleAppointmentAction.php`, `app/Domains/Notification/Services/ClinicEmailIdentityResolver.php`, `TransactionalEmailService.php`, `app/Jobs/SendAppointmentConfirmationEmailJob.php`, `SendStaffPasswordResetEmailJob.php`, `app/Mail/*`, `app/Providers/AppServiceProvider.php`, `config/mail.php`, `resources/views/emails/*`, `resources/js/Pages/Patients/Components/Tabs/AppointmentsTab.tsx`, `resources/js/__tests__/AppointmentsTabUX.test.tsx`, `tests/Feature/Notification/BranchReplyToAndEmailWorkflowsTest.php`, `docs/acceptance/branch-aware-email-repair/`.
- **UI Polish / Branding / Marketing / Screenshots:** `ClinicalActionToolbar.tsx`, `Patients/Workspace.tsx`, `RestrictedAccess.tsx`, `public/favicon*`, `public/icon-*`, `public/apple-touch-icon.png`, `public/manifest.json`, `public/images/screenshots/*`, `resources/img/*`, `resources/views/app.blade.php`, `resources/views/welcome.blade.php`, `tests/e2e/*`, `scripts/*`.
- **Prior Phase Docs, Design/Audit Docs & Local Agent Skills:** `AGENTS.md`, `.agents/skills/*`, `docs/migrations/dominguez-dental/phase-8/*`, `phase-8.6/*`, `phase-9/*`, `data-recovery/*`, `docs/migrations/dominguez-dental/phase-10/13`–`21`, `tests/Feature/Auth/Phase86OwnerAccountLinkingTest.php`, `docs/design/*`, `docs/ui-ux/*`, `docs/onboarding_and_acceptance/*`, `docs/post_m1*`, `docs/releases/*`.

---

## 3. Proposed Commit Message

```text
fix(billing,clinical,migration): complete Phase 10D data integrity repair & reconciliation readiness

- Add treatment_plan_items migration, model, and idempotent reversible dentra:reconcile-phase10c command
- Harden dentra:reconcile-invoice-statuses to fail closed to dry-run unless --apply is specified
- Unify invoice verified-paid math and PatientFinancialSummaryService across Billing, Workspace, DCC, Admin, and Exports
- Fix visit_id=NULL card-only paid deduplication and draft package exclusion while preserving source exceptions
- Add Phase 10B/10C/10D PHPUnit & Vitest regression coverage and audit/readiness evidence docs (22-50)
```
