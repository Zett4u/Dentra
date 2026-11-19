# 10 — Prioritized Remediation Roadmap (Surgical In-Place Stabilization)

**Principle:** Every item below must be implemented strictly inside existing DENTRA V2 controllers, domain actions, and React components — **zero duplicate pages, zero parallel patient/billing modules, and zero removal of existing DENTRA security guarantees.** Implementation requires explicit phase approval after review of this audit.

---

## Phase R1 — Immediate E2E Fix & P1 Role Conflict Resolution

| Priority | Item ID | Target Component(s) | Exact Surgical Fix | Verification Criteria |
| :-: | :--- | :--- | :--- | :--- |
| **1 (Immediate)** | **`DEF-AUDIT-01`** | `tests/e2e/legacy_button_interaction_parity.spec.ts:592` | Update the `Notes` sticky button assertion to verify the active `Past Consultations & Encounter History` heading rendered by `Workspace.tsx:846` (`WS1-019` `1061309`), allowing lines `593–616` (`btnCwClose` dirty-state confirm + mobile `390x844` toolbar check) to execute completely. | `playwright test tests/e2e/legacy_button_interaction_parity.spec.ts` exits `0` cleanly (`1440x900` & `390x844`). |
| **2 (P1)** | **`GAP-01`** | `resources/js/Pages/Patients/RegistryShell.tsx` Tab 4 (`Treatment Ledger`) *(and/or `PatientProfileService.php`)* | Pending Owner Decision (`CONF-01`): Enable **payment-only (`Paid`)** collection per pending/unpaid treatment ledger row directly inside Patient Record Tab 4 (`RegistryShell.tsx`) for authorized `staff`/`billing.process_payment` roles posting to `POST /app/clinical/encounters/{visit}/ledger` (preserving `InitializeClinicalEncounterAction`'s `403` clinician lock on clinical SOAP/Odontogram workspace). | Staff can enter a payment inside Patient Record `Treatment Ledger` (`200`), fees/procedures remain server-locked (`403`), and DB `visit_treatment_ledgers.paid_amount` + `ledger_edit_logs` persist. |

---

## Phase R2 — Legacy UI & Query Completeness (P2)

| Priority | Item ID | Target Component(s) | Exact Surgical Fix | Verification Criteria |
| :-: | :--- | :--- | :--- | :--- |
| **3 (P2)** | **`GAP-02`** | `resources/js/Components/Clinical/TreatmentLedger.tsx` + `InitializeClinicalEncounterAction.php` *(or fetch endpoint)* | Add a dedicated **`Treatment Audit History` modal** (`Date & Time`, `Action`, `Change Summary`, `Recorded By`) triggered from the Digital Index Card `History` button displaying real `ledger_edit_logs` rows alongside past visits. | Doctor/Admin clicks `History` on a modified ledger -> modal renders persisted `LedgerEditLog` entries with exact pre/post diff values. |
| **4 (P2)** | **`GAP-03`** | `app/Http/Controllers/Web/FollowUpCenterController.php` & `resources/js/Pages/FollowUp/Index.tsx` | 1. Add **`Date`** filter input/preset (`date_from`/`date_to`/`All Pending`) to Follow-Up filter bar.<br>2. Add **per-row selection checkboxes** to `legacy-followup-table` passing selected `appointment_ids[]` to `POST /app/follow-ups/bulk-resend`.<br>3. Expand `With Balance` (`tabCounts['with_balance']`) query to include all branch patients with `invoices.balance_due > 0` or `patient_packages.remaining_balance > 0` even if they have no appointment in the last 250 bookings. | `Slice6FollowUpCenterParityTest` covers date filtering, selective checkbox bulk resend, and walk-in-only balance patients. |
| **5 (P2)** | **`GAP-04`** | `app/Http/Controllers/Web/BillingInvoiceController.php` & `resources/js/Pages/Billing/Index.tsx` | Add the collapsible/tabbed **Enrolled Clinic Packages** summary section (`Showing Items`, `Active Balance`, rows with `Patient`, `Package`, `Contract`, `Paid`, `Remaining`, `Status`, `Last Payment`, `Record Payment`, `Details`) at the bottom of `/app/billing` per Staff Manual pp. 86–88. | Billing Staff can view total clinic active package receivables & record an installment directly from `/app/billing` with existing `PatientPackageController` endpoints. |

---

## Phase R3 — Validation Alignment, Mobile Accordion & Cron Polish (P2)

| Priority | Item ID | Target Component(s) | Exact Surgical Fix | Verification Criteria |
| :-: | :--- | :--- | :--- | :--- |
| **6 (P2)** | **`GAP-07`** | `resources/js/Pages/Clinical/Workspace.tsx`, `DCC/CommandCenter.tsx`, `TreatmentLedger.tsx` | 1. Make sticky `Save` trigger both `ledgerRef.saveLedger()` and pending SOAP draft save.<br>2. Make sticky `Docs` switch `setActiveTab('clinical')` before scrolling `#cwAttachmentsContainer`.<br>3. Update `Full Modal List` `Open Workspace` button (`CommandCenter.tsx:1817`) to navigate directly to `/app/clinical/encounters/{visit_id}` when `visit_id` exists.<br>4. Optional mobile accordion card layout (`< md`) on `TreatmentLedger.tsx` matching `Mobile PDF p. 6`. | Full E2E + `390x844` responsive check passes with `0` overflow. |
| **7 (P2)** | **`GAP-08`** | `app/Console/Commands/` & `routes/console.php` | Add an idempotent Artisan command (`appointments:mark-elapsed-no-show`) scheduled daily to mark past-date unarrived (`pending_confirmation` / `confirmed`) appointments as `no_show` with `appointment_status_histories` audit entries. | PHPUnit feature test proves prior-day unarrived fixed slots transition cleanly while today/future/checked-in bookings remain untouched. |
| **8 (P2)** | **`GAP-05` & `GAP-06`** | `StorePatientRequest.php`, `PatientDirectoryController.php` | Apply Owner Decisions from `09-DOCUMENT-CONFLICTS-AND-UNKNOWNS.md` (`CONF-02` Email/Gender rules, `CONF-03` Release Reason optional vs required). | Updated request validation unit/feature tests pass cleanly. |

---

## Pre-Release Cutover Prerequisites (External to Feature Parity Code)
1. Complete **WS1-012 Human Operator UAT Sign-Off** (`docs/legacy-migration/10-CLINIC-OPERATOR-UAT-PACK.md`) on staging (`https://clinicstaging.xoftwarex.com`).
2. Complete **Clinical & Accounting Sign-Off on `EX-01`..`EX-13`** (`WS1-011` / `WS1-015`) prior to any production legacy SQL import.
3. Keep **`WS1-016` (Messenger-First Meta Integration)** gated until legacy parity stabilization closes.
