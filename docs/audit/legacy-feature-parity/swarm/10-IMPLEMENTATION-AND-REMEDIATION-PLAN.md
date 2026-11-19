# 10 — Stage 3 Implementation & Remediation Plan (Disjoint Ownership & Contracts)

- **Audit Agent:** `cross-verifier` (Agent 04 — Legacy ↔ DENTRA Cross-Verification Auditor)
- **Swarm Phase:** Stage 2 — Read-Only Reconciliation & Stage 3 Engineering Blueprint
- **Target Repository:** `/home/zendrick/projects/Clinic` (Branch: `feat/ws1-019-role3-doctor-dcc-finalization`, HEAD: `92af1ed`)
- **Architectural Guardrails:**
  1. **Surgical In-Place Remediation:** All changes occur strictly inside existing DENTRA V2 controllers, domain services/actions, console commands, and React/Inertia components. **Zero duplicate routes/pages** and **zero weakening of existing DENTRA V2 security controls** (AES-256-GCM PII/PHI encryption, HMAC blind-index search, verified `DentistProfile` clinician gate, Zero-PHI Public TV, SHA-256 single-use tokens, admin-only invoice voiding, private disk attachment streaming).
  2. **Strict Disjoint File Ownership (`backend-dev` vs `frontend-dev`):** No file is assigned to both workers. Shared API/Inertia payload contracts are specified below so `backend-dev` and `frontend-dev` can execute in parallel without merge conflicts.
  3. **Actionable vs Owner-Decision Separation:** Only verified non-conflicting tickets (`DEF-AUDIT-01`, `GAP-02`, `GAP-03`, `GAP-04`, `GAP-07`, `GAP-08`, and non-conflicting `NEW-BE-*`/`NEW-FE-*`/`SEC-*` defects) are scheduled for immediate Stage 3 execution. Policy-conflicting items (`CONF-01`/`GAP-01`, `CONF-02`/`GAP-05`, `CONF-03`/`GAP-06`, `CONF-06`, `CONF-09`) remain gated behind explicit Owner Sign-Off (`DEC-01`..`DEC-09`).

---

## 1. Strict Disjoint File Ownership Partition (Zero Overlap)

| Swarm Engineer | Exclusive Directory & File Ownership | Prohibited Paths (Must NOT Edit) |
| :--- | :--- | :--- |
| **`backend-dev`** | - `app/Http/Controllers/Web/ClinicalLedgerController.php`<br>- `app/Http/Controllers/Web/AuditTrailController.php`<br>- `app/Http/Controllers/Web/FollowUpCenterController.php`<br>- `app/Http/Controllers/Web/BillingInvoiceController.php`<br>- `app/Http/Controllers/Web/ClinicPackageController.php`<br>- `app/Http/Controllers/Web/PatientPackageController.php`<br>- `app/Http/Controllers/Web/ClinicalAttachmentController.php`<br>- `app/Http/Controllers/Web/ClinicalWorkspaceController.php`<br>- `app/Http/Controllers/Web/ClinicalOdontogramController.php`<br>- `app/Http/Controllers/Web/StaffDashboardController.php`<br>- `app/Http/Controllers/Web/DoctorCommandCenterController.php`<br>- `app/Http/Controllers/Web/Platform/PlatformMonitoringController.php`<br>- `app/Http/Controllers/Api/V1/WebhookController.php`<br>- `app/Http/Controllers/Auth/XoftwareOAuthController.php`<br>- `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php`<br>- `app/Domains/Patient/Services/PatientProfileService.php`<br>- `app/Domains/Admin/Services/ClinicAdminWorkspaceService.php`<br>- `app/Domains/Navigation/Services/NavigationCapabilityModel.php`<br>- `app/Console/Commands/MarkElapsedAppointmentsNoShowCommand.php` *(new)*<br>- `routes/console.php`<br>- `tests/Feature/**` & `tests/Unit/**` | `resources/js/**`, `tests/e2e/**`, `/home/zendrick/projects/ProjectClinic - Copy/**`, `/home/zendrick/projects/Xoftware_X/**` |
| **`frontend-dev`** | - `tests/e2e/legacy_button_interaction_parity.spec.ts`<br>- `resources/js/Components/Clinical/TreatmentLedger.tsx`<br>- `resources/js/Components/Clinical/SoapNotesEditor.tsx`<br>- `resources/js/Components/Clinical/PatientPackageTab.tsx`<br>- `resources/js/Pages/Clinical/Workspace.tsx`<br>- `resources/js/Pages/DCC/CommandCenter.tsx`<br>- `resources/js/Pages/FollowUp/Index.tsx`<br>- `resources/js/Pages/Billing/Index.tsx`<br>- `resources/js/Pages/Staff/Dashboard.tsx`<br>- `resources/js/Pages/Patients/RegistryShell.tsx`<br>- `resources/js/__tests__/*.test.tsx` | `app/**`, `routes/**`, `database/**`, `tests/Feature/**`, `tests/Unit/**`, `/home/zendrick/projects/ProjectClinic - Copy/**`, `/home/zendrick/projects/Xoftware_X/**` |

> [!IMPORTANT]
> **Parallel Test Rule (Per Coordinator `#8`):** Neither `backend-dev` nor `frontend-dev` should run full parallel `php artisan test` suites concurrently during Stage 3 (`qa-engineer` will execute the full sequential PHPUnit, Vitest, and Playwright verification in Stage 4). `frontend-dev` may run read-only `./node_modules/.bin/tsc --noEmit` to validate TypeScript compilation.

---

## 2. Shared Backend ↔ Frontend Payload Contracts (`GAP-02`, `GAP-03`, `GAP-04`)

To guarantee seamless integration between `backend-dev` and `frontend-dev`, both engineers must adhere to the exact field names below:

### 2.1 Contract 1 — `GAP-02`: `Treatment Audit History` (`edit_logs`)
- **Backend Endpoints Updated by `backend-dev`:**
  1. `GET /app/clinical/encounters/{visit}/ledger` (`ClinicalLedgerController::index`) and `POST /app/clinical/encounters/{visit}/ledger` (`save` response, which delegates to `index()`)
  2. `InitializeClinicalEncounterAction::execute()` (`ledger.edit_logs` initial Inertia prop passed to `Pages/Clinical/Workspace.tsx`)
- **Exact JSON Shape of `edit_logs` Array:**
  ```ts
  interface LedgerEditLogItem {
      id: number;
      visit_id: number | null;
      ledger_id: number | null;
      occurred_at: string;        // Formatted e.g. 'YYYY-MM-DD HH:mm' or ISO-8601
      action: string;             // e.g. 'PROCEDURE ADDED' | 'PROCEDURE UPDATED' | 'PAYMENT RECORDED' | 'ROWS REPLACED'
      field_changed: string;      // raw field_changed value
      change_summary: string;     // Human-readable diff e.g. "Updated 'Oral Prophylaxis' (Tooth 11): Fee ₱1,000.00, Paid ₱500.00 (Reason: ...)"
      edit_reason: string | null;
      recorded_by: string;        // Editor display name (e.g. 'Dr. Chebed Dominguez')
  }
  ```
- **Frontend Consumption by `frontend-dev`:**
  - `Workspace.tsx` passes `initialEditLogs={ledger?.edit_logs || []}` into `<TreatmentLedger />`.
  - `TreatmentLedger.tsx` updates its `editLogs` state when `saveLedger()` receives `res.data.edit_logs`, and renders a dedicated **`Treatment Audit History`** modal (`data-testid="treatment-audit-history-modal"`) with columns `Date & Time`, `Action`, `Change Summary`, and `Recorded By` when the `Audit History` / `History` modal trigger is clicked (while keeping the existing `Legacy Digital Index Card — Patient Treatment History` collapsible section intact so no existing Vitest/E2E test breaks).

### 2.2 Contract 2 — `GAP-03`: Follow-Up Center `Date` Filter, Selective `Bulk Resend`, and `With Balance` Debtors
- **Backend Endpoints Updated by `backend-dev` (`FollowUpCenterController.php`):**
  1. `GET /app/follow-ups`:
     - Accepts optional query parameters:
       - `date_filter`: `'all'` (default, `All Pending` / `All Dates`), `'today'`, `'upcoming'`, `'past_due'`, or specific `'YYYY-MM-DD'` (plus optional `date_from` / `date_to`).
     - Returns `filters.date_filter` (default `'all'`) in Inertia props.
     - Expands `$appointmentRows` / `with_balance` tab so branch patients who have `invoiceBalances[$patientId] > 0` or `packageBalances[$patientId] > 0` **without** an appointment in `$allBranchAppointments` are appended as synthetic follow-up rows (`id: -patientId` or `0`, `patient_id`, `patient_name`, `patient_chart_number`, `patient_email`, `patient_phone`, `dentist_user_id`, `dentist_name`, `scheduling_type: 'walk_in'`, `appointment_day: 'No Upcoming Appt'`, `time_label: 'Balance Only'`, `status: 'completed'`, `outstanding_balance`, `invoice_balance`, `package_balance`, `is_missed_or_inactive: false`, `ready_to_schedule: false`, `email_status`, etc.).
     - Every row in `appointmentFollowUps` includes:
       - `invoice_balance`: `number` (unpaid finalized invoice balance due)
       - `package_balance`: `number` (active `patient_packages` remaining balance)
       - `outstanding_balance`: `number` (`round(invoice_balance + package_balance, 2)`)
  2. `POST /app/follow-ups/bulk-resend` (`bulkResendPendingConfirmations`):
     - Accepts optional `appointment_ids` (`int[]`). When `appointment_ids` is a non-empty array, restricts `$query->whereIn('id', $appointmentIds)` (still scoped strictly to `$tenantId`, `$branchId`, and `status = 'pending_confirmation'`). When omitted or empty, preserves existing branch-wide behavior (so existing `Slice6FollowUpCenterParityTest` and `integrated_patient_journey.spec.ts` continue to pass 100%).
- **Frontend Consumption by `frontend-dev` (`Pages/FollowUp/Index.tsx`):**
  - Adds `Date` filter `<select data-testid="followup-date-filter">` (`All Pending / All Dates`, `Today`, `Upcoming`, `Overdue / Past`) wired to `applyFilters` and `Reset`.
  - Adds header select-all checkbox (`data-testid="followup-select-all"`) and per-row checkbox (`data-testid="followup-select-row-{id}"`) in `legacy-followup-table`; passes `appointment_ids: selectedIds` when `selectedIds.length > 0` in `handleBulkResendConfirmations`.
  - Under the `Balance Due` column (especially in `With Balance`), displays separate `Ledger: ₱...` and `Package: ₱...` breakdown badges when `invoice_balance > 0` or `package_balance > 0`.

### 2.3 Contract 3 — `GAP-04`: Billing Hub Bottom `Clinic Packages` Summary Table (`/app/billing`)
- **Backend Endpoint Updated by `backend-dev` (`BillingInvoiceController::index`):**
  - Queries branch-scoped `PatientPackage` enrollments (for patients in `$resolvedBranchId` or tenant-wide within branch context, eager-loading `patient`, `package`, and `payments`) and passes two additional props to `Inertia::render('Billing/Index', ...)` (and JSON response):
    ```ts
    interface BillingPackageSummary {
        showing_count: number;
        active_balance: number; // SUM(remaining_balance) for status === 'ACTIVE'
    }
    interface BillingEnrolledPackageRow {
        id: number;                  // patient_packages.id
        patient_id: number;
        patient_name: string;
        patient_chart_number: string;
        package_name: string;
        discount_percent: number;
        contract_amount: number;
        paid_total: number;          // max(0, contract_amount - remaining_balance)
        remaining_balance: number;
        status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | string;
        last_payment_date: string | null;
    }
    ```
    Props: `enrolledPackages: BillingEnrolledPackageRow[]` and `packageSummary: BillingPackageSummary`.
- **Frontend Consumption by `frontend-dev` (`Pages/Billing/Index.tsx`):**
  - Renders the **Clinic Packages (`Enrolled Patient Package Contracts`)** section at the bottom of `/app/billing` (`data-testid="billing-clinic-packages-section"`) displaying:
    - Header badges: `Showing {enrolledPackages.length} Items` and `Active Balance: ₱{packageSummary.active_balance}`
    - Table columns (`Staff Manual pp. 86–88`): `Patient` (name + chart #), `Package` (name + discount %), `Contract`, `Paid`, `Remaining`, `Status`, `Last Payment`, `Actions` (`Record Payment` button for `ACTIVE` rows with `remaining_balance > 0` opening an inline package installment modal posting to `POST /app/patients/packages/{id}/payments`, and `Details` `<Link href="/app/patients?patient_id={patient_id}&tab=package">`).

---

## 3. Detailed Stage 3 Actionable Tickets (Non-Conflicting)

### 3.1 `backend-dev` Actionable Work Package (`5` Tickets)

| Ticket ID | Linked Gaps / Defects | Target Files (`backend-dev` Exclusive) | Exact Implementation Steps |
| :--- | :--- | :--- | :--- |
| **`BE-T1`** | **`GAP-02`** (`REQ-MODG-146`, `147`, `152`) | `app/Http/Controllers/Web/ClinicalLedgerController.php`, `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php`, `app/Http/Controllers/Web/AuditTrailController.php` | 1. In `ClinicalLedgerController::save`, record `LedgerEditLog` entries on procedure creations/updates/payment edits (not only when `$isCompleted` is true) with clear `field_changed` (`procedure_added`, `procedure_updated`, `paid_amount`, `rows_replaced`) and human-readable diff context.<br>2. In `ClinicalLedgerController::index` and `InitializeClinicalEncounterAction::execute`, return `edit_logs` for the patient (`LedgerEditLog::where('tenant_id', $tenantId)->where('patient_id', $patientId)->with('editor')->orderByDesc('id')->limit(50)->get()`).<br>3. In `AuditTrailController::patientActivity`, include `LedgerEditLog` records for the patient under the `services` / `clinical` activity stream. |
| **`BE-T2`** | **`GAP-03`** (`REQ-MODC-057`, `059`, `063`, `184`) | `app/Http/Controllers/Web/FollowUpCenterController.php` | 1. Accept `date_filter` (`all`, `today`, `upcoming`, `past_due`, or `YYYY-MM-DD`) + `date_from`/`date_to` in `index()` and filter `$filteredAppointmentRows` accordingly; return `date_filter` in `filters` prop.<br>2. Include `invoice_balance` and `package_balance` on every row in `$appointmentRows`, and append synthetic rows for branch patients who have `invoiceBalances > 0` or `packageBalances > 0` but no row in `$allBranchAppointments` so `tabCounts['with_balance']` and the `with_balance` tab include appointment-less debtors.<br>3. In `bulkResendPendingConfirmations`, accept optional `appointment_ids` array (`$request->input('appointment_ids', [])`) and apply `->whereIn('id', $appointmentIds)` when non-empty. |
| **`BE-T3`** | **`GAP-04`** (`REQ-MODI-170`) | `app/Http/Controllers/Web/BillingInvoiceController.php` | In `BillingInvoiceController::index`, query `PatientPackage::where('tenant_id', $tenantId)->with(['patient', 'package', 'payments'])` (scoped to branch patients when branch-scoped, filtered by `$searchQuery` when set), compute `packageSummary` (`showing_count`, `active_balance`), and pass `enrolledPackages` + `packageSummary` to `Inertia::render('Billing/Index', ...)` and JSON response. |
| **`BE-T4`** | **`GAP-08`** (`REQ-MODB-052`) | `app/Console/Commands/MarkElapsedAppointmentsNoShowCommand.php` *(new)*, `routes/console.php`, `tests/Feature/Appointment/Slice2CalendarParityTest.php` | 1. Create `MarkElapsedAppointmentsNoShowCommand` (`appointments:mark-elapsed-no-show`) that finds appointments with `appointment_day < $today` (per branch timezone) and `status IN ('scheduled', 'pending_confirmation', 'confirmed')` without a completed/active visit, transitions `status = 'no_show'`, `no_show_at = now()`, and writes `AppointmentStatusHistory`.<br>2. Schedule `Schedule::command('appointments:mark-elapsed-no-show')->dailyAt('23:55')->withoutOverlapping();` in `routes/console.php`.<br>3. Add feature test assertion in `Slice2CalendarParityTest.php`. |
| **`BE-T5`** | **`BUG-BE-BUNDLE`** (`NEW-BE-01`, `NEW-BE-02`, `SEC-CLIN-01`, `SEC-CLIN-02`, `SEC-FIN-01`, `SEC-FIN-02`, `SEC-ENT-01`, `SEC-ENT-02`, `SEC-AUTH-01`) | `PatientProfileService.php`, `StaffDashboardController.php`, `DoctorCommandCenterController.php`, `ClinicalAttachmentController.php`, `ClinicalWorkspaceController.php`, `ClinicPackageController.php`, `ClinicalLedgerController.php`, `ClinicalOdontogramController.php`, `InitializeClinicalEncounterAction.php`, `WebhookController.php`, `ClinicAdminWorkspaceService.php`, `NavigationCapabilityModel.php`, `XoftwareOAuthController.php`, `PlatformMonitoringController.php` | 1. **`NEW-BE-01`:** In `PatientProfileService.php:250, 383`, check `! in_array($inv->invoice_status, ['void', 'voided'], true)`.<br>2. **`NEW-BE-02`:** In `StaffDashboardController.php:115, 150, 175` and `DoctorCommandCenterController.php:255, 283, 307`, change `$patient?->phone_number` to `$patient?->phone`.<br>3. **`SEC-CLIN-01`:** In `ClinicalAttachmentController.php:167-174`, replace raw role-array bypass with verified clinician / `clinical_records.read` check (preserving verified doctor `200`, staff `403`, cross-tenant `404` in `Slice7` & `Role3` tests) and sanitize `$record->file_name` in `Content-Disposition` at `L198`.<br>4. **`SEC-CLIN-02`:** In `ClinicalWorkspaceController::sendReceipt` (`L280-309`), enforce branch isolation and verified clinician or `billing.process_payment` check.<br>5. **`SEC-FIN-01`:** In `ClinicPackageController.php:50, 177`, check `'billing.write'` instead of `'billing.view'` (while keeping `index` viewable by `'billing.view'`).<br>6. **`SEC-FIN-02`:** In `ClinicalLedgerController::save` (`L163-164`), check `'billing.process_payment'` via `CapabilityResolver` (preserving receptionist `staff` payment-only access while blocking `dental_assistant` and enforcing `paid_amount <= max(0, $fee - $discount)`).<br>7. **`SEC-ENT-01` & `SEC-ENT-02`:** Normalize mixed `$entitlements` array checks in `ClinicAdminWorkspaceService.php:122` & `NavigationCapabilityModel.php:256`, and enforce `clinic-starter` (`PLAN_UPGRADE_REQUIRED`) in `InitializeClinicalEncounterAction.php`.<br>8. **`SEC-AUTH-01`:** Fail closed on missing `claims['nonce']` when `$expectedNonce` is present in `XoftwareOAuthController.php:187`, and apply CSV formula prefix neutralization in `PlatformMonitoringController.php:128-146`. |

---

### 3.2 `frontend-dev` Actionable Work Package (`6` Tickets)

| Ticket ID | Linked Gaps / Defects | Target Files (`frontend-dev` Exclusive) | Exact Implementation Steps |
| :--- | :--- | :--- | :--- |
| **`FE-T1`** | **`DEF-AUDIT-01`** (`REQ-MODF-134`) | `tests/e2e/legacy_button_interaction_parity.spec.ts` | At line `592`, update `await expect(page.getByText('Encounter Session Timeline')).toBeVisible();` to match `/Past Consultations & Encounter History|Encounter Session Timeline/` so lines `593–617` (`btnCwClose` dirty-state confirm & `390x844` mobile toolbar check) execute and pass cleanly. |
| **`FE-T2`** | **`GAP-02`** (`REQ-MODG-146`, `147`) | `resources/js/Components/Clinical/TreatmentLedger.tsx`, `resources/js/Pages/Clinical/Workspace.tsx` | 1. Accept `initialEditLogs?: LedgerEditLogItem[]` in `TreatmentLedger.tsx` (passed from `Workspace.tsx` `ledger?.edit_logs || []`) and update from `res.data?.edit_logs` on save.<br>2. Add a **`Treatment Audit History`** button (`data-testid="btn-treatment-audit-history"`) & modal (`data-testid="treatment-audit-history-modal"`) displaying `Patient Reference` and a 4-column table (`Date & Time`, `Action`, `Change Summary`, `Recorded By`) while keeping the existing `History (N)` collapsible past-visits section intact. |
| **`FE-T3`** | **`GAP-03`** (`REQ-MODC-057`, `059`, `063`, `184`) | `resources/js/Pages/FollowUp/Index.tsx` | 1. Add `Date` filter `<select data-testid="followup-date-filter">` (`All Pending`, `Today`, `Upcoming`, `Past Due`) to the filter bar (`L740-813`), wired to `applyFilters` and `Reset`.<br>2. Add header select-all (`data-testid="followup-select-all"`) and per-row selection checkboxes (`data-testid="followup-select-row-{id}"`) to `legacy-followup-table`, passing `appointment_ids: selectedIds` in `handleBulkResendConfirmations`.<br>3. Render `Ledger: ₱...` and `Package: ₱...` breakdown badges in the `Balance Due` column when `row.invoice_balance` or `row.package_balance` is present. |
| **`FE-T4`** | **`GAP-04`** (`REQ-MODI-170`) | `resources/js/Pages/Billing/Index.tsx` | Add the **`Clinic Packages`** summary section (`data-testid="billing-clinic-packages-section"`) at the bottom of `/app/billing` rendering `Showing {enrolledPackages.length} Items`, `Active Balance: ₱{packageSummary.active_balance}`, and rows with `Patient`, `Package`, `Contract`, `Paid`, `Remaining`, `Status`, `Last Payment`, `Record Payment` (modal posting to `/app/patients/packages/{id}/payments`), and `Details` (`/app/patients?patient_id={patient_id}&tab=package`). |
| **`FE-T5`** | **`GAP-07`** (`GAP-07a, 7b, 7c, 7d`, `NEW-FE-02`, `NEW-FE-04`) | `resources/js/Components/Clinical/SoapNotesEditor.tsx`, `resources/js/Pages/Clinical/Workspace.tsx`, `resources/js/Pages/DCC/CommandCenter.tsx`, `resources/js/Components/Clinical/TreatmentLedger.tsx` | 1. **`GAP-07a`:** Wrap `SoapNotesEditor` in `forwardRef` exposing `saveDraft: () => Promise<void>` (calling `persistNotes(false)` if dirty) and invoke `await soapNotesRef.current?.saveDraft()` inside `Workspace.tsx` `handleSaveWorkspace` alongside `ledgerRef.current?.saveLedger()`.<br>2. **`GAP-07b`:** In `Workspace.tsx` `handleScrollToDocs`, call `setActiveTab('clinical')` and use `setTimeout(..., 50)` so `#cwAttachmentsContainer` mounts before calling `scrollIntoView({ behavior: 'smooth' })`.<br>3. **`GAP-07c` + `NEW-FE-02` + `NEW-FE-04`:** In `DCC/CommandCenter.tsx`, update `Today's Appointments` modal (`L1729, 1747`) to check `['scheduled', 'confirmed'].includes(appt.status)`, use `appt.visit_id || currentPatient?.visit_id` at `L1812`, and change Live Queue `Refresh` (`L883-889`) to call `router.reload()`.<br>4. **`GAP-07d`:** In `TreatmentLedger.tsx`, add a responsive mobile `< md` (`md:hidden`) collapsible procedure card accordion view matching `Mobile PDF p. 6` (`Date & TDY`, `Procedure`, `Tooth`, `Fee`, `Paid`, `Disc`, `Total`, `Balance`, `Delete Row`) while keeping the desktop `<table>` (`hidden md:block` or responsive wrapper) intact. |
| **`FE-T6`** | **`BUG-FE-BUNDLE`** (`NEW-FE-01`, `NEW-FE-03`, `REQ-MODA-181`, `REQ-MODD-185`) | `resources/js/Components/Clinical/PatientPackageTab.tsx`, `resources/js/Pages/Patients/RegistryShell.tsx`, `resources/js/Pages/Staff/Dashboard.tsx`, `resources/js/Pages/DCC/CommandCenter.tsx` | 1. **`NEW-FE-01`:** In `PatientPackageTab.tsx`, when `activePackage && activePackage.status === 'ACTIVE'`, render a required `Replacement Reason` input in the Enroll modal and send `replace_active: true, replacement_reason` in `handleEnrollSubmit`.<br>2. **`NEW-FE-03`:** Replace hardcoded `"Dominguez Dental Aesthetics"` in `DCC/CommandCenter.tsx:2105`, `Staff/Dashboard.tsx:1212`, and `RegistryShell.tsx:785` with `tenant?.name || 'Dominguez Dental Aesthetics'`.<br>3. **Staff 403 Link Guard (`GAP-01` UI safety):** In `RegistryShell.tsx:2285-2316`, only render `Open Clinical Workspace` / `Open Encounter` links when `effectiveRole === 'doctor'` (or verified clinician), preventing `staff` from clicking into a `403` error page.<br>4. **`REQ-MODD-185`:** In `RegistryShell.tsx` Patient Header (`L1770-1784`), when `selectedLiveProfile?.active_package` is present, render a `Record Package Payment` shortcut button switching to `activeProfileTab = 'package'`, and in Overview (`L2185`), add a `View Full Timeline →` button switching to `activeProfileTab = 'timeline'`. |

---

## 4. Owner-Gated Items (Do NOT Execute Until Owner Sign-Off on `DEC-01`..`DEC-09`)

The following items involve specification-vs-governance conflicts and are **excluded from unilateral Stage 3 modification** pending Owner Decisions (`09-DOCUMENT-CONFLICT-AND-OWNER-DECISIONS.md`):

1. **`CONF-01` / `GAP-01` (`DEC-01`):** Enabling inline Staff payment-only (`Paid`) inputs inside Patient Profile Tab 4 (`RegistryShell.tsx`) vs keeping Billing Hub POS (`/app/billing`) as the sole Staff collection surface. *(Note: `BE-T5` already fixes `SEC-FIN-02` capability & ceiling checks in `ClinicalLedgerController::save`, and `FE-T6` hides broken `Open Clinical Workspace` links from `staff` in `RegistryShell.tsx`.)*
2. **`CONF-02` / `GAP-05` (`DEC-02`):** Changing `email` (currently `nullable`) or `gender` (currently `required`) in `StorePatientRequest.php` and `RegistryShell.tsx`.
3. **`CONF-03` / `GAP-06` (`DEC-03`):** Changing `reason` (`required|string|min:3`) on `PatientDirectoryController::releaseDoctor` to optional for Staff/Admin.
4. **`CONF-06` (`DEC-06`):** Changing `remarks` (`required|string|max:255`) on `PatientPackageController::recordPayment` to `nullable`.
5. **`CONF-09` / `SEC-CLIN-03` (`DEC-09`):** Granting `/app/dcc` and `clinical_records.*` in `CapabilityResolverService` to dual-hat `org_owner`/`admin` users who hold a verified `DentistProfile` and active `BranchMembership`.

---

## 5. Stage 4 Sequential Verification Gate (`qa-engineer`)

Once `backend-dev` and `frontend-dev` complete `BE-T1`..`BE-T5` and `FE-T1`..`FE-T6` and post `[done]`, `qa-engineer` will execute the full sequential verification suite:
1. `PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/tsc --noEmit` -> Exit `0` (`0` errors).
2. `CI=true PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/vitest run --pool=forks` -> Exit `0` (`9/9` suites passed).
3. Sequential PHPUnit feature & security verification in `dentra-web` (`PatientDirectoryTest`, `PatientDoctorAssignmentAndActivityTest`, `Slice2CalendarParityTest`, `Slice3ReceptionAndDccParityTest`, `Slice4ClinicalWorkspaceParityTest`, `Role3DoctorDccAndClinicalSecurityTest`, `Slice5PackagesAndBillingParityTest`, `Slice6FollowUpCenterParityTest`, `Slice7LegacySqlMigrationParityTest`, `FullPatientLifecycleIntegrationTest`) -> Exit `0` (`100%` pass).
4. Playwright E2E browser verification (`integrated_patient_journey.spec.ts` and `legacy_button_interaction_parity.spec.ts` across `1440x900` desktop and `390x844` mobile) -> Exit `0` (`DEF-AUDIT-01` resolved, lines `592–617` passing).
