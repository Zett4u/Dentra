# DENTRA V2 — Development Log

## Stabilization Milestone — P0 Access Control, P1 Patients, P2 Clinical/DCC, P3 Billing & P4 Regression

- **Branch:** `development/module-3` (created cleanly from frozen baseline `91e4961e410dc4adb951094e8484337cd9cb7f68`, local working tree, not pushed/merged/deployed)
- **Frozen release `staging` / `origin/staging`:** Untouched at `91e4961e410dc4adb951094e8484337cd9cb7f68`.

### Summary of Stabilization Work Completed
1. **P0 — Role-Based & Team-Based Access Control (`DEF-P0-01` .. `DEF-P0-07`):**
   - Hardened `ClinicalWorkspaceController::resolvePatientWorkspace()` against unauthorized/unverified `GET` visit creation.
   - Redacted clinical PHI for non-clinical staff on `PatientProfileService::getProfile()`, `LedgerEditLogPresenter`, and `ClinicalLedgerController::index()`.
   - Enforced `CapabilityResolver` + active practitioner membership on `DentistStatusController`, `QueueTicketController`, `CallQueuePatientAction`, `ClaimNextQueuePatientAction`, `ClinicalOdontogramController`, `ClinicalAttachmentController`, `ClinicalWorkspaceController`, and `FollowUpCenterController` (also aligning bulk reminder/payment capabilities and `dental_assistant` boundaries).
   - Replaced all `?? 'solo_practice'` fallbacks with `?? 'team_based'` across 14 backend files and added missing `Branch`/`Tenant` imports in 6 controllers.
   - Scoped `AuditTrailController::index()` `SecurityAuditEvent` queries for non-admins.
2. **P1 — Patient Records Integrity (`DEF-P1-01` .. `DEF-P1-03`):**
   - Wired 7 canonical tabs + `effectiveAccess` read-only logic in `resources/js/Pages/Patients/Workspace.tsx`.
   - Fixed `EditPatientDrawer.tsx` (removed prohibited `status` field from `PATCH` payload, added `updated_at`, read `duplicate_candidate_hash` from validation errors) and `RegistryShell.tsx` (edit candidate-hash capture; blocked `SYNTHETIC_PATIENTS` fallback outside explicit `isSyntheticShell: true`).
   - Enforced mandatory candidate-hash verification on `StorePatientRequest`, soft-delete/archived guards on patient endpoints, historical document read continuity on `PatientDocumentController::show()`, and clinical-write authorization for deleting clinical imaging (`PatientDocumentController::destroy()`).
3. **P2 — DCC & Clinical Records Stability (`DEF-P2-01` .. `DEF-P2-02`):**
   - Fixed MySQL `VARCHAR(20)` column overflow by canonicalizing FDI surface names in `SaveToothConditionAction` and mapping long/short surface codes in `GetPatientOdontogramAction`, added row locking and completed-visit/archived-patient/patient-match checks.
   - Fixed post-completion `ClinicalNote` initialization & concurrency locking in `ClinicalWorkspaceController::addAmendment()`.
   - Prevented completed/locked ledger status downgrades without an `edit_reason` in `ClinicalLedgerController::save()`.
   - Enforced practitioner membership/queue-status checks on solo-practice queue actions.
4. **P3 — Billing & Financial Integrity (`DEF-P3-01`):**
   - Wired & enforced `idempotency_key` (`ESCAPE '!'`) in `PatientPackageController` + `RecordPackagePaymentAction` along with cent-rounded balance comparisons.
   - Isolated package-only vs clinical visit invoices during `BillingInvoiceController::voidInvoice()`, synced `PatientVisit` financial totals across POS settlements and voids, and enforced strict cent overpayment bounds in `RecordPaymentTransactionAction`.

### Verification Evidence (Executed after final code edit, 2026-11-25)
- **Full PHPUnit Suite (`docker exec dentra-web php artisan test`):** **920 passed (6,960 assertions)** (`265.37s`)
- **TypeScript (`./node_modules/.bin/tsc --noEmit`):** **0 errors**
- **Full Vitest Suite (`./node_modules/.bin/vitest run --no-cache`):** **41/41 files, 294/294 tests passed** (`100.64s`)
- **Vite Production Build (`./node_modules/.bin/vite build --outDir /tmp/dentra-vite-build`):** **Built cleanly** (`25.54s`)
- **Independent Code Review Subagents:** P0 review (`30e514e7`) + Full P0–P3 review (`f89e4482`); all surfaced High, Medium, and Low findings resolved and re-verified.
- **Playwright Browser Acceptance:** Not run locally (WSL environment missing Chromium system shared libraries `libnspr4.so` / `libnss3.so`).

### P6 — Patient Workspace, Digital Index Card & Billing Sync Stabilization (2026-11-25)
- Fixed `CreateInvoiceFromVisitAction` to filter for clinical `source_type = 'service'` invoices so mid-visit package-only invoices do not suppress encounter-completion clinical invoicing.
- Fixed `ClinicalLedgerController::index()` and `save()` to clamp `discount_amount <= fee`, compute per-row net/balance consistently with `PatientFinancialSummaryService`, and atomically sync `PatientVisit`, `Invoice`, and `PaymentTransaction` (including `payment_method`) on row payments and completed-visit amendments.
- Fixed `BillingInvoiceController::voidInvoice()` to adjust `PatientVisit.total_billed` and `balance_due` when voiding package-linked invoices.
- Fixed `AppointmentCalendarController::startVisit()` to record `VISIT_STARTED` history when `CallPatientAction` transitions the appointment to `seated` within the same transaction.
- Fixed `TreatmentLedger.tsx`, `LedgerTab.tsx`, `Patients/Workspace.tsx`, `CompleteVisitModal.tsx`, and `inertia.ts` for prop hydration (without render loops), status preservation, row payment visit guards, cancellation reason persistence, live net fee display, and `CompleteVisitModal` wiring.
- Verified with `tests/Feature/Clinical/PatientWorkspaceBillingSyncTest.php` (`3/3` passed), full PHPUnit (`933` passed, `7,059` assertions), `tsc --noEmit` (`0` errors), Vitest (`42/42` files, `297/297` tests passed), and `vite build` (`13.93s`).

### P6 Final Acceptance & Independent Audit (2026-11-25)
- Independent code audit verified discount clamping gaps in `CreateInvoiceFromVisitAction`, `CompleteClinicalEncounterAction`, `PatientFinancialSummaryService`, and `ClinicalLedgerController::transformRow`, missing `->lockForUpdate()` on `CompleteClinicalEncounterAction` ledger fetch, `BillingInvoiceController::index()`/`voidInvoice()` `source_type = 'service'` precision, `patient_email` on `VisitReceiptModal`, and 5-image cap UI notice on `NotesAndDocsPanel`. All resolved and re-verified.
- Post-final-edit regression: PHPUnit `933 passed (7,059 assertions)`, `tsc --noEmit` `0` errors, Vitest `42/42` files (`297/297` tests), Vite build `16.72s`.
- Live browser E2E remains blocked (`chrome_devtools` MCP unavailable; WSL missing `libnspr4.so`/`libnss3.so`). Final status: **ACCEPTED WITH DOCUMENTED LIMITATIONS**.
