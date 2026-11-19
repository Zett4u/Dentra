# 08 — Missing Features, Broken Checks, Conflicts & Defect Register

**Classification Rules:**
- **P0:** Patient safety, data corruption, unauthorized PHI/financial access, or complete loss of an essential clinic workflow. *(0 open P0 items found.)*
- **P1:** Major role-workflow interruption or conflict blocking a manual-documented daily operator capability. *(1 open P1 item: `GAP-01`.)*
- **P2:** Missing secondary manual tables/filters, minor UX/mobile polish gaps, validation rule conflicts, or test drift. *(7 open P2 items + 1 failing E2E assertion `DEF-AUDIT-01`.)*

---

## 1. Open Gap & Defect Register (`9` Verified Findings)

### `GAP-01` — P1 (`CONFLICT` / `PARTIALLY IMPLEMENTED`): Staff Treatment Ledger Payment Entry Blocked by Clinical Workspace Gate & Read-Only Profile Table
- **Authoritative Source:** Staff Manual pp. 60–61 (`Treatment Ledger` `[NOTE: Staff are only allowed to input payments or process payment inside the treatment ledger and the staff cannot edit the other text fields]`).
- **Observed Code Locations:**
  - `app/Http/Controllers/Web/ClinicalLedgerController.php:150-245` explicitly implements `$canCollectPayment` (`! $canClinicalWrite && $canCollectPayment`) allowing staff payment-only updates while blocking fee/procedure modifications (`403 UNAUTHORIZED_CLINICAL_MODIFICATION`).
  - `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php:60-66` (commit `0445096` in `WS1-019`) rejects non-dentist `staff` on `GET /app/clinical/encounters/{visit}` with `403 UNAUTHORIZED_CLINICAL_WORKSPACE_ACCESS`.
  - `resources/js/Pages/Patients/RegistryShell.tsx:2351-2380` (Profile Tab 4 `Treatment Ledger`) renders only a static 7-column read-only index card table without editable `Paid` inputs, `Save`, `TDY`, `Disc`, `Status`, or `Act` controls.
- **Impact:** Although reception/cashier staff can collect full/partial payments via the Billing Hub (`/app/billing` POS modal) or `PatientPackageTab`, they cannot enter line-item payments inside the Patient Profile's `Treatment Ledger` tab as shown in the Staff Manual.

---

### `DEF-AUDIT-01` — P2 (`BROKEN` Automated E2E Regression): `legacy_button_interaction_parity.spec.ts` Fails After WS1-019 Timeline Heading Rename
- **Observed Execution Failure (`2026-11-18`):** `tests/e2e/legacy_button_interaction_parity.spec.ts:592` failed with `TimeoutError: getByText('Encounter Session Timeline') not found` (`test-failed-1.png`).
- **Root Cause:** `resources/js/Pages/Clinical/Workspace.tsx:841-847` (`WS1-019` commit `1061309`) renders `Past Consultations & Encounter History (N)` instead of `Encounter Session Timeline` when `btnCwNotesHistory` ("Notes") is clicked. The UI switch to the Timeline & History tab works properly, while the E2E spec assertion (`L592`) was left referencing the old heading, aborting the final 25 lines (`L593–L616` `Close` dirty-state confirm & `390x844` mobile toolbar check in that spec).

---

### `GAP-02` — P2 (`BACKEND ONLY`): Missing `Treatment Audit History` (`LedgerEditLog`) Modal Inside Digital Index Card
- **Authoritative Source:** Staff Manual pp. 62–63 & Doctor Manual pp. 63–64 (`History` button opens `Treatment Audit History` modal with columns `Date & Time`, `Action`, `Change Summary`, `Recorded By`).
- **Observed Code Locations:**
  - Backend: `ClinicalLedgerController.php:263,338,356` writes immutable `LedgerEditLog` records to `ledger_edit_logs`, and `AuditTrailController.php:212` queries them for Patient Timeline (`/app/patients/{id}/activity`).
  - Frontend: `resources/js/Components/Clinical/TreatmentLedger.tsx` has no modal querying/rendering `ledger_edit_logs`; its `showHistory` toggle shows previous completed visit rows (`patientHistory`) rather than the edit-diff audit table.

---

### `GAP-03` — P2 (`PARTIALLY IMPLEMENTED`): Follow-Up Center Missing Per-Row Checkboxes, `Date` Filter, and Appointment-Less `With Balance` Patients
- **Authoritative Source:** Staff Manual pp. 26–27 & 30.
- **Observed Code Locations:**
  - `resources/js/Pages/FollowUp/Index.tsx:740-813`: Filter toolbar includes Search, Doctor filter, Email Status, `Apply`, `Reset`, and `Bulk Resend Confirmation Emails`, but omits the documented `Date` filter control (`REQ-MODC-059`).
  - `resources/js/Pages/FollowUp/Index.tsx:853-928`: `legacy-followup-table` lacks per-row selection checkboxes (`REQ-MODC-063`); `bulkResendPendingConfirmations` operates across all pending branch confirmations rather than selected rows.
  - `app/Http/Controllers/Web/FollowUpCenterController.php:118-130,207-215`: Computes `With Balance` (`tabCounts['with_balance']`) by filtering `$allBranchAppointments` (`limit(250)`), missing patients who carry unpaid clinical invoices or active `patient_packages` balances without a recent appointment row (`REQ-MODC-057`).

---

### `GAP-04` — P2 (`MISSING` View): Clinic-Wide Enrolled Patient Package Contracts Summary on Billing Hub (`Staff Manual pp. 86–88`)
- **Authoritative Source:** Staff Manual pp. 86–88 (`BILLING -> CLINIC PACKAGES` summary showing `Showing Items`, `Active Balance`, and clinic-wide enrolled `patient_packages` rows with `Patient`, `Package`, `Contract`, `Paid`, `Remaining`, `Status`, `Last Payment`, `Record Payment`, `Details`).
- **Observed Code Locations:** `BillingInvoiceController@index` and `Pages/Billing/Index.tsx` implement `Billing Source = Package` filtering over generated `invoices`, while package templates live at `/app/billing/packages` and per-patient package amortization lives inside Patient Record Tab 3 (`PatientPackageTab.tsx`). There is no clinic-wide enrolled `patient_packages` summary section on `/app/billing`.

---

### `GAP-05` — P2 (`CONFLICT`): Patient Registration Email vs Gender Requiredness Rules
- **Authoritative Source:** Staff Manual pp. 34–35 & Doctor Manual pp. 34–35 (`Email Address` Required; `Gender` Optional).
- **Observed Code Locations:** `app/Http/Requests/StorePatientRequest.php:60,62` enforces `'gender' => ['required', ...]` and `'email' => ['nullable', ...]`, and `RegistryShell.tsx:1568-1575` labels Email as `(Optional)`. *(Intentional clinic walk-in accommodation in V2 vs stricter manual spec — needs owner confirmation.)*

---

### `GAP-06` — P2 (`CONFLICT`): Patient Release Reason Optional (Manual) vs Required (Dentra V2)
- **Authoritative Source:** Staff Manual p. 46 & Doctor Manual p. 47 (`Release Reason (Optional)`).
- **Observed Code Location:** `app/Http/Controllers/Web/PatientDirectoryController.php:334` validates `'reason' => ['required', 'string', 'min:3', 'max:500']` for clinical governance and `patient_release_logs` auditing.

---

### `GAP-07` — P2 (`PARTIALLY IMPLEMENTED`): Clinical Workspace Sticky `Save` / `Docs`, DCC `Full Modal List` `Open Workspace`, and Mobile Ledger Accordion
- **Observed Code Locations:**
  1. `resources/js/Pages/Clinical/Workspace.tsx:263-267`: Sticky `Save` (`handleSaveWorkspace`) invokes `ledgerRef.current?.saveLedger()` only and does not force-flush pending unsaved draft text inside `SoapNotesEditor.tsx` (which relies on its own autosave/Sign action).
  2. `resources/js/Pages/Clinical/Workspace.tsx:279-284`: Sticky `Docs` (`handleScrollToDocs`) calls `scrollIntoView()` on `#cwAttachmentsContainer` without switching `activeTab` back to `'clinical'` if triggered while viewing `'overview'` or `'timeline'`.
  3. `resources/js/Pages/DCC/CommandCenter.tsx:1817-1824`: Inside `Today's Appointments Full Modal List`, row button `Open Workspace` sets `isWorkspaceOpen(true)` (summary modal) instead of navigating directly to `/app/clinical/encounters/{visit_id}` like the main Hero and dashboard table (`REQ-MODE-118`).
  4. `resources/js/Components/Clinical/TreatmentLedger.tsx` + `Doctor Command Center Dashboard MOBILE.pdf` p. 6: Mobile `390px` uses horizontal table scroll rather than a collapsible card-per-procedure accordion.

---

### `GAP-08` — P2 (`PARTIALLY IMPLEMENTED`): Automated Elapsed Appointment No-Show Cron Command
- **Authoritative Source:** Legacy `mark_no_show.php` / cron specification.
- **Observed Code Location:** `routes/console.php:1-21` schedules `clinic:evaluate-reminders`, `calendar:prune-changes`, and `exports:prune-expired`, without an automated end-of-day command marking past unarrived appointments as `no_show`. Manual `No Show` buttons on Calendar, Staff Dashboard, DCC, and Workspace work completely.
