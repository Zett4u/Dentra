# Legacy V1 ↔ DENTRA V2 Independent Cross-Verification Report (Stage 2)

- **Audit Agent:** `cross-verifier` (Agent 04 — Legacy ↔ DENTRA Cross-Verification Auditor)
- **Swarm Phase:** Stage 2 — Read-Only Reconciliation & Independent Verification
- **Audit Date:** `2026-11-18`
- **Target System (DENTRA V2):** `/home/zendrick/projects/Clinic` (Branch: `feat/ws1-019-role3-doctor-dcc-finalization`, HEAD: `92af1ed4227013f95ec21b554a5d257c14d656d8`)
- **Reference Legacy System (DENTRA V1, Read-Only):** `/home/zendrick/projects/ProjectClinic - Copy` (Branch: `gate1-implementation`, HEAD: `411c5bf05c84a3a015d57d2602cec43dd765d4af`)
- **Control Plane Reference (Xoftware X, Read-Only):** `/home/zendrick/projects/Xoftware_X` (Branch: `feat/ws2-028-enterprise-ui-roles-settings-demographics`, HEAD: `6b61d214f0fdbf3e099c1acb125db6c58469e96c`)
- **Source Code Integrity:** Strictly Read-Only (`0` application source, migration, config, or test files modified).

---

## 1. Stage 1 Deliverables Verification & Reconciliation Gate

All four Stage 1 specialist agents completed their read-only audits (`#9`, `#10`, `#11`, `#12`) and delivered all **10 required Stage 1 markdown reports** under `/home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/`. Each deliverable was independently cross-checked against live source files, database migrations, legacy PHP/JS/SQL scripts, and the three authoritative functional manuals:

| Stage 1 Agent | Board Post | Verified Deliverables in `docs/audit/legacy-feature-parity/swarm/` | Cross-Verification Outcome |
| :--- | :---: | :--- | :--- |
| **`researcher`** (Agent 01) | `#11` `[done]` | 1. [`01-SOURCE-AND-REPOSITORY-INVENTORY.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/01-SOURCE-AND-REPOSITORY-INVENTORY.md) (`15,444 B`)<br>2. [`RESEARCH-REQUIREMENTS-REGISTER.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/RESEARCH-REQUIREMENTS-REGISTER.md) (`170,067 B`) | **Verified & Reconciled.** Confirmed `180` canonical requirements (`REQ-MODA-001`..`REQ-MODJ-180`) + `10` newly extracted atomic requirements (`REQ-MODA-181`..`REQ-MODJ-190` = `190` total), `8` baseline citation/inventory corrections, `3` new conflicts (`CONF-06`..`08`), `4` manual ambiguities (`AMB-01`..`04`), and `8` cross-module overlap groups (`OVL-01`..`08`). |
| **`legacy-rev`** (Agent 02) | `#10` `[done]` | 1. [`LEGACY-BEHAVIOR-AND-DATA-REFERENCE.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/LEGACY-BEHAVIOR-AND-DATA-REFERENCE.md) (`61,986 B`)<br>2. [`03-LEGACY-TO-DENTRA-CROSSWALK.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/03-LEGACY-TO-DENTRA-CROSSWALK.md) (`44,617 B`) | **Verified & Reconciled.** Confirmed `732` non-vendor `.php`/`.js`/`.sql` files (`534` runtime + `198` scratch/test) and `1,063` total non-vendor/non-git files in `ProjectClinic - Copy`, `65` DDL tables (`54` populated / `11` empty, `5,547` rows) in `clinic_db.sql`, dual legacy ledger split-brain (`treatment_plan_items` vs `visit_treatment_ledger`), broken `AuditLogger.php:20`, and legacy role-split release rules (`doctor_release_patient.php:89` vs `staff_assign_patient.php:121`). |
| **`dentra-auditor`** (Agent 03) | `#9` `[done]` | 1. [`DENTRA-ACTUAL-IMPLEMENTATION-REGISTER.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/DENTRA-ACTUAL-IMPLEMENTATION-REGISTER.md) (`27,171 B`)<br>2. [`04-BACKEND-AND-DATABASE-FINDINGS.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/04-BACKEND-AND-DATABASE-FINDINGS.md) (`18,200 B`)<br>3. [`05-FRONTEND-AND-UI-FINDINGS.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/05-FRONTEND-AND-UI-FINDINGS.md) (`14,375 B`) | **Verified & Reconciled.** Confirmed exact DENTRA V2 layer counts (`41` controllers, `11` requests, `131` domain classes, `67` models, `75` migrations -> `78` tables, `48` files in `Pages/` [`47` `.tsx` + `1` `.ts`], `27` files in `Components/` [`26` `.tsx` + `1` `.ts`]), verified `GAP-01..08` & `DEF-AUDIT-01` (noting `GAP-07c` is already resolved for `currentPatient?.visit_id` at `DCC/CommandCenter.tsx:1812-1818`), and confirmed `10` newly discovered defects (`NEW-BE-01`..`06`, `NEW-FE-01`..`04`). |
| **`sec-auditor`** (Agent 08) | `#12` `[done]` | 1. [`SECURITY-AND-PERMISSION-REVIEW.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/SECURITY-AND-PERMISSION-REVIEW.md) (`39,706 B`)<br>2. [`06-ROLE-AND-PERMISSION-AUDIT.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/06-ROLE-AND-PERMISSION-AUDIT.md) (`18,576 B`)<br>3. [`09-DOCUMENT-CONFLICT-AND-OWNER-DECISIONS.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/09-DOCUMENT-CONFLICT-AND-OWNER-DECISIONS.md) (`26,989 B`) | **Verified & Reconciled.** Confirmed `8` security & permission findings (`SEC-CLIN-01`..`03`, `SEC-FIN-01`..`02`, `SEC-ENT-01`..`02`, `SEC-AUTH-01`) and `9` conflict/owner decision boundaries (`CONF-01`..`09` / `DEC-01`..`09`) with strict non-weakening security guardrails. |

---

## 2. Exact Mathematical Parity Reconciliation (`180` Canonical & `190` Expanded Atomic Requirements)

Every atomic requirement from [`RESEARCH-REQUIREMENTS-REGISTER.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/RESEARCH-REQUIREMENTS-REGISTER.md) is traced in [`02-REQUIREMENTS-TRACEABILITY-MATRIX.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/02-REQUIREMENTS-TRACEABILITY-MATRIX.md). Both the **Canonical `180` Baseline** (`REQ-MODA-001`..`REQ-MODJ-180`) and the **Expanded `190` Register** (adding `REQ-MODA-181`..`REQ-MODJ-190`) reconcile with zero arithmetic variance:

| Classification | Canonical Baseline (`001`..`180`) | Canonical % (`N / 180`) | Newly Extracted (`181`..`190`) | Expanded Total (`001`..`190`) | Expanded % (`N / 190`) | Exact Requirement IDs in Non-Complete Classifications |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **`VERIFIED COMPLETE`** | **163** | **90.56%** (`90.6%`) | **6** | **169** | **88.95%** (`88.9%`) | All remaining 163 canonical + `REQ-MODB-182`, `REQ-MODC-183`, `REQ-MODE-186`, `REQ-MODF-187`, `REQ-MODI-189`, `REQ-MODJ-190` |
| **`PARTIALLY IMPLEMENTED`** | **9** | **5.00%** (`5.0%`) | **4** | **13** | **6.84%** (`6.8%`) | Canonical (9): `REQ-MODB-052`, `REQ-MODC-057`, `REQ-MODC-059`, `REQ-MODC-063`, `REQ-MODD-098`, `REQ-MODE-118`, `REQ-MODF-132`, `REQ-MODF-133`, `REQ-MODF-140`<br>Newly Extracted (4): `REQ-MODA-181`, `REQ-MODC-184`, `REQ-MODD-185`, `REQ-MODG-188` |
| **`FRONTEND ONLY`** | **0** | **0.00%** (`0.0%`) | **0** | **0** | **0.00%** (`0.0%`) | None (`0` unwired/mock UI controls remain in DENTRA V2) |
| **`BACKEND ONLY`** | **2** | **1.11%** (`1.1%`) | **0** | **2** | **1.05%** (`1.1%`) | `REQ-MODG-146`, `REQ-MODG-147` (`GAP-02` `Treatment Audit History` modal for `LedgerEditLog`) |
| **`BROKEN`** | **1** | **0.56%** (`0.6%`) | **0** | **1** | **0.53%** (`0.5%`) | `REQ-MODF-134` (`DEF-AUDIT-01` Playwright assertion at `legacy_button_interaction_parity.spec.ts:592`) |
| **`MISSING`** | **1** | **0.56%** (`0.6%`) | **0** | **1** | **0.53%** (`0.5%`) | `REQ-MODI-170` (`GAP-04` Billing Hub bottom `Clinic Packages` summary table, Staff Manual pp. 86–88) |
| **`BLOCKED`** | **0** | **0.00%** (`0.0%`) | **0** | **0** | **0.00%** (`0.0%`) | None locally (staging human UAT `WS1-012` tracked separately) |
| **`CONFLICT`** | **4** | **2.22%** (`2.2%`) | **0** | **4** | **2.11%** (`2.1%`) | `REQ-MODD-080` (`CONF-02`), `REQ-MODD-083` (`CONF-02`), `REQ-MODD-090` (`CONF-03`), `REQ-MODG-144` (`CONF-01` / `GAP-01`) |
| **`NOT APPLICABLE`** | **0** | **0.00%** (`0.0%`) | **0** | **0** | **0.00%** (`0.0%`) | None |
| **TOTAL** | **180** | **100.00%** | **10** | **190** | **100.00%** | `163 + 9 + 0 + 2 + 1 + 1 + 0 + 4 + 0 = 180` \| `169 + 13 + 0 + 2 + 1 + 1 + 0 + 4 + 0 = 190` |

### 2.1 Per-Module Breakdown Across All 190 Atomic Requirements

| Module | Total Reqs (`Canonical` + `New`) | `VERIFIED COMPLETE` | `PARTIALLY IMPLEMENTED` | `BACKEND ONLY` | `BROKEN` | `MISSING` | `CONFLICT` | Row Sum Check |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Module A — Staff Command Center** | **25** (`24 + 1`) | 24 | 1 (`181`) | 0 | 0 | 0 | 0 | `24 + 1 = 25` |
| **Module B — Calendar & Scheduling** | **29** (`28 + 1`) | 28 | 1 (`052`) | 0 | 0 | 0 | 0 | `28 + 1 = 29` |
| **Module C — Follow-Up Center** | **22** (`20 + 2`) | 18 | 4 (`057, 059, 063, 184`) | 0 | 0 | 0 | 0 | `18 + 4 = 22` |
| **Module D — Patient Records & 7-Tab Profile** | **33** (`32 + 1`) | 28 | 2 (`098, 185`) | 0 | 0 | 0 | 3 (`080, 083, 090`) | `28 + 2 + 3 = 33` |
| **Module E — Doctor Command Center (DCC)** | **19** (`18 + 1`) | 18 | 1 (`118`) | 0 | 0 | 0 | 0 | `18 + 1 = 19` |
| **Module F — Doctor Patient Workspace** | **19** (`18 + 1`) | 15 | 3 (`132, 133, 140`) | 0 | 1 (`134`) | 0 | 0 | `15 + 3 + 1 = 19` |
| **Module G — Treatment Ledger (Index Card)** | **13** (`12 + 1`) | 9 | 1 (`188`) | 2 (`146, 147`) | 0 | 0 | 1 (`144`) | `9 + 1 + 2 + 1 = 13` |
| **Module H — Clinical Notes, Docs & History** | **9** (`9 + 0`) | 9 | 0 | 0 | 0 | 0 | 0 | `9 = 9` |
| **Module I — Clinic Packages & Installments** | **11** (`10 + 1`) | 10 | 0 | 0 | 0 | 1 (`170`) | 0 | `10 + 1 = 11` |
| **Module J — Billing, Invoices & POS** | **10** (`9 + 1`) | 10 | 0 | 0 | 0 | 0 | 0 | `10 = 10` |
| **ALL MODULES TOTAL** | **190** (`180 + 10`) | **169** (`163 + 6`) | **13** (`9 + 4`) | **2** | **1** | **1** | **4** | **`169+13+2+1+1+4 = 190`** |

---

## 3. Independent Code & Baseline Test Verification

During Stage 2 cross-verification, `cross-verifier` independently executed read-only TypeScript and Vitest checks and inspected the exact source lines of every reported gap, defect, and security finding:

1. **TypeScript Typecheck (`PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/tsc --noEmit`):**
   - **Exit Code:** `0` (**0 TypeScript errors** across all `90` JS/TS files).
2. **Vitest Component & Parity Suite (`CI=true PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/vitest run --pool=forks`):**
   - **Exit Code:** `0` (**`9/9` test files passed, `58/58` tests passed** in `9.97s`: `FrontendFoundation.test.tsx` [13], `AdminDashboard.test.tsx` [6], `OdontogramParity.test.tsx` [5], `ClinicalWorkspaceParity.test.tsx` [6], `ClinicPackagesAndInstallmentsParity.test.tsx` [5], `AppointmentCalendar.test.tsx` [16], `ProcedureCatalogAndDccModalParity.test.tsx` [2], `PublicDisplay.test.tsx` [2], `InvoiceShow.test.tsx` [3]).
3. **PHPUnit & Playwright E2E Verification Note:**
   - Per coordinator directive `#8`, parallel PHPUnit runs against shared `clinic_v2_phpunit_test` were halted during Stage 1–2 to prevent `RefreshDatabase` table-drop collisions, and full sequential PHPUnit (`10` feature suites, `78` tests) + Playwright E2E runs are scheduled for `qa-engineer` in Stage 4 after Stage 3 code fixes land.

---

## 4. Independent Cross-Verification corrections & High-Value Findings

Cross-checking the baseline audit (`docs/audit/legacy-feature-parity/00`..`11`) against the 4 Stage 1 specialist reports and live code yielded **7 critical corrections and discoveries**:

### 4.1 Baseline Audit Corrections Verified in Source Code
1. **`GAP-02` (`LedgerEditLog` Scope & Query Correction):**
   - Baseline `04-BACKEND-AND-DATABASE-AUDIT.md:47` and `08-MISSING-FEATURES-AND-DEFECTS.md:31` claimed `AuditTrailController::patientActivity` (`/app/patients/{id}/activity`) already queries `LedgerEditLog`.
   - **Verified Reality:** [`AuditTrailController.php:212-244`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/AuditTrailController.php#L212-L244) queries `LedgerEditLog` only in `index()` (`/app/audit-logs`), whereas `patientActivity()` (`L335-622`) queries `VisitTreatmentLedger` (`L485-502`), **not** `LedgerEditLog`. Furthermore, [`ClinicalLedgerController.php:262, 337, 355`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalLedgerController.php#L262) only inserts `LedgerEditLog` rows when `$isCompleted` (`$patientVisit->status === 'completed'`) is true, and `ClinicalLedgerController::index()` (`L26-112`) does not return `edit_logs` to `TreatmentLedger.tsx`.
   - **Stage 3 Impact:** `backend-dev` must record `LedgerEditLog` entries on ledger mutations and return `edit_logs` in `ClinicalLedgerController::index()` (and `PatientProfileService`), while `frontend-dev` renders the `Treatment Audit History` modal (`Date & Time`, `Action`, `Change Summary`, `Recorded By`) in `TreatmentLedger.tsx`.
2. **`GAP-07c` (`DCC/CommandCenter.tsx` Full Modal List `Open Workspace`):**
   - Baseline `08-MISSING-FEATURES-AND-DEFECTS.md:67` claimed `Open Workspace` inside `Today's Appointments Full Modal List` (`CommandCenter.tsx:1817-1824`) still called `setIsWorkspaceOpen(true)`.
   - **Verified Reality:** [`DCC/CommandCenter.tsx:1811-1830`](file:///home/zendrick/projects/Clinic/resources/js/Pages/DCC/CommandCenter.tsx#L1811-L1830) **already** renders `<Link href={\`/app/clinical/encounters/${currentPatient.visit_id}\`}>📁 Open Workspace</Link>` when `currentPatient?.visit_id` is truthy! Only two minor defects remain in that modal:
     - `L1812` checks `currentPatient?.visit_id` instead of `appt.visit_id || currentPatient?.visit_id` (unlike the main table at `L1167`).
     - **`NEW-FE-02` (`L1729, 1747`):** The modal checks `appt.status === 'scheduled'` (omitting `'confirmed'`), which hides confirmed appointments under the modal's `Scheduled` filter tab and hides their `Check In` button!
3. **`CONF-02` & `CONF-03` Legacy V1 PHP vs Manual Nuances:**
   - **Patient Registration (`CONF-02` / `GAP-05`):** While Staff/Doctor Manuals pp. 34–35 mark `Email Address` Required and `Gender` Optional, Legacy V1 [`staff_create_patient.php:205, 245`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_create_patient.php#L205) actually allowed **both `email` and `gender` to be optional/nullable**.
   - **Patient Release Reason (`CONF-03` / `GAP-06`):** While Manuals pp. 46–47 label `Release Reason (Optional)`, Legacy V1 [`doctor_release_patient.php:89-95`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/doctor_release_patient.php#L89-L95) actually **required** `$reason !== ''` (`422 missing_reason`) for Doctors, while [`staff_assign_patient.php:121`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_assign_patient.php#L121) defaulted blank Staff release reasons to `'Patient Released'`.
4. **Phantom Legacy Filenames Corrected:**
   - Baseline `01` and `03` referenced 8 non-existent files in `ProjectClinic - Copy` (`walk_in_intake.php`, `cancel_appointment.php`, `patient_registration.php`, `packages.php`, `billing.php`, `enroll_package.php`, `workspace.php`, `sticky_toolbar.php`). All mappings in [`03-LEGACY-TO-DENTRA-CROSSWALK.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/03-LEGACY-TO-DENTRA-CROSSWALK.md) and [`02-REQUIREMENTS-TRACEABILITY-MATRIX.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/02-REQUIREMENTS-TRACEABILITY-MATRIX.md) now cite verified files on disk.

### 4.2 Newly Discovered Non-Conflicting Code & Security Defects Included for Stage 3
Beyond `DEF-AUDIT-01` and `GAP-02`, `GAP-03`, `GAP-04`, `GAP-07`, `GAP-08`, Stage 1 agents (`dentra-auditor` and `sec-auditor`) uncovered **14 concrete code/security bugs** that do **not** conflict with any Owner policy and can be safely remediated in Stage 3:
- **Backend & Security (`backend-dev`):**
  - `SEC-CLIN-01` (`High`): [`ClinicalAttachmentController.php:169-170, 198`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalAttachmentController.php#L169-L170) — `|| in_array(..., ['org_owner', 'admin', 'doctor'], true)` bypasses `CapabilityResolverService` (allowing non-practitioner admins, unverified doctors, and starter tenants to stream attachments) + unsanitized `$record->file_name` in `Content-Disposition`. *(Note: Preserveexisting tests expecting verified doctor `200`, staff `403`, cross-tenant `404` in `Slice7LegacySqlMigrationParityTest` and `Role3DoctorDccAndClinicalSecurityTest`!)*
  - `SEC-CLIN-02` / `NEW-BE-06` (`High`): [`ClinicalWorkspaceController.php:280-309`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalWorkspaceController.php#L280-L309) — `sendReceipt()` lacks branch match, clinician/billing capability check, and `NotificationDelivery` logging.
  - `SEC-FIN-01` / `NEW-BE-04` (`High`): [`ClinicPackageController.php:50, 177`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicPackageController.php#L50) — checks `'billing.view'` instead of `'billing.write'`, allowing `dental_assistant` and standard `doctor` roles to create/edit/archive packages.
  - `SEC-FIN-02` / `NEW-BE-03` (`Medium`): [`ClinicalLedgerController.php:163-164, 255`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalLedgerController.php#L163-L164) — checks non-existent `'invoices.collect_payment'` instead of `'billing.process_payment'` + overpayment ceiling check + branch isolation in `BillingInvoiceController` & `PatientPackageController`.
  - `NEW-BE-01` (`P2 Bug`): [`PatientProfileService.php:250, 383`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/PatientProfileService.php#L250) — checks `invoice_status !== 'voided'` instead of `'void'`, inflating patient billing totals with voided invoices.
  - `NEW-BE-02` (`P2 Bug`): [`StaffDashboardController.php:115, 150, 175`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/StaffDashboardController.php#L115) & [`DoctorCommandCenterController.php:255, 283, 307`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/DoctorCommandCenterController.php#L255) — reads `$patient?->phone_number` (non-existent) instead of `$patient?->phone`.
  - `NEW-BE-05` / `SEC-ENT-02` (`Medium`): [`ClinicalOdontogramController.php:29-63`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalOdontogramController.php#L29-L63) & [`ClinicalLedgerController.php:26-112`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicalLedgerController.php#L26-L112) — missing capability/clinician/entitlement check on GET.
  - `SEC-ENT-01` (`Medium`): [`WebhookController.php:415-430`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php#L415-L430), [`ClinicAdminWorkspaceService.php:122`](file:///home/zendrick/projects/Clinic/app/Domains/Admin/Services/ClinicAdminWorkspaceService.php#L122), [`NavigationCapabilityModel.php:256`](file:///home/zendrick/projects/Clinic/app/Domains/Navigation/Services/NavigationCapabilityModel.php#L256) — mixed list/associative `$entitlements` array handling when quota keys are merged.
  - `SEC-AUTH-01` (`Low`): [`XoftwareOAuthController.php:187`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L187) (`nonce` fail-closed when expected) & [`PlatformMonitoringController.php:128-146`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/Platform/PlatformMonitoringController.php#L128-L146) (CSV formula-injection guard).
- **Frontend (`frontend-dev`):**
  - `NEW-FE-01` (`P2 Bug`): [`PatientPackageTab.tsx:158-169, 492-496`](file:///home/zendrick/projects/Clinic/resources/js/Components/Clinical/PatientPackageTab.tsx#L158-L169) — when replacing an active package, UI does not pass `replace_active: true` and `replacement_reason` required by `EnrollPatientPackageAction.php:46-59`.
  - `NEW-FE-02` (`P2 Bug`): [`DCC/CommandCenter.tsx:1729, 1747, 1812`](file:///home/zendrick/projects/Clinic/resources/js/Pages/DCC/CommandCenter.tsx#L1729) — `Today's Appointments` Full Modal List excludes `'confirmed'` appointments from `'scheduled'` filter & `Check In` button, and checks `currentPatient?.visit_id` instead of `appt.visit_id || currentPatient?.visit_id`.
  - `NEW-FE-03` (`P3 Bug`): Hardcoded `"Dominguez Dental Aesthetics"` in [`DCC/CommandCenter.tsx:2105`](file:///home/zendrick/projects/Clinic/resources/js/Pages/DCC/CommandCenter.tsx#L2105), [`Staff/Dashboard.tsx:1212`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Staff/Dashboard.tsx#L1212), and [`Patients/RegistryShell.tsx:785`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Patients/RegistryShell.tsx#L785) instead of `tenant?.name`.
  - `NEW-FE-04` (`P3 Bug`): [`DCC/CommandCenter.tsx:883-889`](file:///home/zendrick/projects/Clinic/resources/js/Pages/DCC/CommandCenter.tsx#L883-L889) — Live Queue `Refresh` button calls `handleCallTicket(currentPatient.id)` instead of `router.reload()`.

---

## 5. Separation of Actionable Non-Conflicting Tickets vs Owner Decision Items

Per swarm governance rules, Stage 3 engineering is strictly partitioned into:
1. **Verified Non-Conflicting Actionable Implementation Tickets** (authorized for immediate Stage 3 implementation by `backend-dev` and `frontend-dev` with strictly disjoint file ownership):
   - `DEF-AUDIT-01` (E2E Timeline heading assertion alignment)
   - `GAP-02` (`LedgerEditLog` backend query/payload + `TreatmentLedger.tsx` `Treatment Audit History` modal)
   - `GAP-03` (Follow-Up Center `Date` filter, per-row selection checkboxes for selective `Bulk Resend`, and non-appointment `With Balance` debtors + `Ledger`/`Package` balance breakdown pills)
   - `GAP-04` (Billing Hub `/app/billing` bottom `Clinic Packages` summary section with `Showing Items`, `Active Balance`, `Record Payment`, `Details`)
   - `GAP-07` (`Workspace.tsx` sticky `Save` flushing `SoapNotesEditor` draft via ref, sticky `Docs` switching `setActiveTab('clinical')`, `DCC/CommandCenter.tsx` Full Modal List `Confirmed`/`Check In`/`visit_id` fixes, and `TreatmentLedger.tsx` mobile `< md` collapsible card accordion)
   - `GAP-08` (`appointments:mark-elapsed-no-show` idempotent Artisan command + `routes/console.php` daily schedule)
   - `BUG-BE-BUNDLE` (`NEW-BE-01`, `NEW-BE-02`, `SEC-CLIN-01`, `SEC-CLIN-02`/`NEW-BE-06`, `SEC-FIN-01`/`NEW-BE-04`, `SEC-FIN-02`/`NEW-BE-03`, `SEC-ENT-01`, `SEC-ENT-02`/`NEW-BE-05`, `SEC-AUTH-01`)
   - `BUG-FE-BUNDLE` (`NEW-FE-01` package replacement reason input, `NEW-FE-02` DCC modal confirmed check-in, `NEW-FE-03` dynamic `tenant?.name`, `NEW-FE-04` DCC Live Queue refresh reload, `RegistryShell.tsx` hiding clinician-only `Open Clinical Workspace` links from `staff`)
2. **Owner Decision / Policy-Gated Items (Held for Explicit Owner Sign-Off — Do NOT Unilaterally Mutate Policy):**
   - `CONF-01` / `GAP-01` (`DEC-01`): Staff payment-only inline `Paid` input in Patient Profile Tab 4 (`RegistryShell.tsx`) vs Billing Hub POS (`/app/billing`), while keeping `/app/clinical/encounters/{visit}` strictly `403` for non-dentists.
   - `CONF-02` / `GAP-05` (`DEC-02`): Patient registration `email` (optional vs required) and `gender` (required vs optional) in `StorePatientRequest.php` & `RegistryShell.tsx`.
   - `CONF-03` / `GAP-06` (`DEC-03`): Patient `Release Reason` mandatory for all roles vs mandatory for Doctors only (`PatientDirectoryController::releaseDoctor`).
   - `CONF-04` (`DEC-04`): Permanent retention of Zero-PHI Public TV display & SHA-256 single-use tokens + Messenger-First roadmap gate.
   - `CONF-05` (`DEC-05`): Clinical & Accounting sign-off on `EX-01`..`EX-13` historical SQL migration quarantine (`₱0.00` financial drift).
   - `CONF-06` (`DEC-06`): Package payment `remarks` required vs optional in `PatientPackageController::recordPayment`.
   - `CONF-07` (`DEC-07`): Keeping clinical attachments strictly `403` for `staff` vs Staff Manual pp. 69–70.
   - `CONF-08` (`DEC-08`): Keeping `Void Invoice` strictly admin-only (`org_owner`/`admin`/`branch_admin`) vs Staff Manual p. 85.
   - `CONF-09` / `SEC-CLIN-03` (`DEC-09`): Dual-hat practicing `org_owner`/`admin` holding a verified `DentistProfile` and active `BranchMembership`.
