# Stage 6 Phase A — Independent QA Baseline Verification & Test Coverage Audit

- **Specialist Agent:** `s6-qa-verify` (Specialist 8: Automated QA Engineer)
- **Swarm Phase:** Stage 6 Phase A — Read-Only Independent Baseline Test Verification
- **Execution Window:** `2026-11-18 18:57` – `19:09` UTC+8 (`2026-11-18T10:57Z` – `11:09Z`)
- **Target Repository:** `/home/zendrick/projects/Clinic` (Branch: `feat/ws1-019-role3-doctor-dcc-finalization`, Base HEAD: `92af1ed` + Stage 3 Working Tree)
- **Boundary Compliance:** Strictly read-only across all application code, test files, migrations, configs, and historical audit docs (`0` source/test modifications; all verification commands executed **strictly sequentially**, never parallel DB runs).
- **Overall Independent Baseline Verdict:** **`FAIL (FULL REPOSITORY SUITE)` — `826 / 829` executed automated tests passed (`99.64%`), `3` PHPUnit failures (`0` skipped).**
  - **CRITICAL FINDING:** The prior Stage 4 report ([`07-TEST-EXECUTION-REPORT.md`](file:///home/zendrick/projects/Clinic/docs/audit/legacy-feature-parity/swarm/07-TEST-EXECUTION-REPORT.md)) claiming **`145 / 145` (100% PASS)** only executed **`10 / 96` PHPUnit classes (`79 / 763` tests — `10.4%` of the PHPUnit suite)**. When independently executing the **FULL 96-class PHPUnit suite**, all `10` parity suites (`79 / 79`) did pass, **but `3` failures surfaced outside that subset**: **`2` direct Stage 3 regressions** in [`ClinicPackageAndEnrollmentTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php) caused by `SEC-FIN-01`, and **`1` pre-existing contract mismatch** in [`SubscriptionLifecycleReconciliationTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Security/SubscriptionLifecycleReconciliationTest.php).

---

## 1. Execution Environment & Toolchain Verification

| Component | Independently Observed Value |
| :--- | :--- |
| **Host OS / Working Directory** | Linux (WSL2), `bash`, `/home/zendrick/projects/Clinic` |
| **Node.js (Host Linux)** | `v22.21.1` (`/home/zendrick/.local/bin/node`) |
| **TypeScript (`tsc`)** | `Version 5.9.3` (`./node_modules/.bin/tsc`) |
| **Vitest** | `v5.1.0` (`./node_modules/.bin/vitest`, `CI=true`, `--pool=forks`) |
| **Playwright** | `./node_modules/.bin/playwright` (`1` worker, Chromium headless, `LD_LIBRARY_PATH=/home/zendrick/.local/playwright-libs/usr/lib/x86_64-linux-gnu`) |
| **PHP (`dentra-web` container)** | `PHP 8.2.35 (cli) (NTS)` |
| **PHPUnit (`dentra-web` container)** | `php artisan test` on isolated MySQL test DB (`clinic_v2_phpunit_test` via `phpunit.xml`) |
| **Local Runtime Probe Target** | `http://127.0.0.1:8000/health` |
| **Staging Read-Only Probe Target** | `https://clinicstaging.xoftwarex.com/health` |

---

## 2. Complete Repository Test Inventory (`160` Files Across `tests/` and `resources/js/__tests__/`)

Command executed: `find tests resources/js/__tests__ -type f | sort` + deterministic Python categorization.

| Category | File Count | Executed in Stage 4 (`145/145` Report) | Executed in Stage 6 Baseline | Coverage Scope Notes |
| :--- | :---: | :---: | :---: | :--- |
| **PHPUnit Unit Tests** (`tests/Unit/*Test.php`) | **`3`** | `0` (`0%`) | **`3` (`100%`)** | `ExampleTest`, `TestDatabaseSafetyGuardTest`, `UserFormatDoctorNameTest` |
| **PHPUnit Feature Tests** (`tests/Feature/**/*Test.php`) | **`93`** | `10` (`10.8%`) | **`93` (`100%`)** | Stage 4 ran only `10` parity classes (`79` tests); `83` other Feature classes (`+ 3` Unit = `86` classes, `684` tests) were unexecuted |
| **PHPUnit Total Test Classes** | **`96`** | **`10` (`10.4%`)** | **`96` (`100%`)** | **Full suite = `763` tests (`5,126` assertions)** vs Stage 4 subset **`79` tests (`10.4%`)** |
| **Vitest Frontend Test Files** (`resources/js/__tests__/*.test.tsx`) | **`10`** | `10` (`100%`) | **`10` (`100%`)** | Full suite = `64` tests (`+ 1` helper `resources/js/__tests__/setup.ts`) |
| **Playwright E2E Specs** (`tests/e2e/*.spec.ts`) | **`43`** | `2` (`4.7%`) | **`2` (`4.7%`)** | Baseline specs: `integrated_patient_journey.spec.ts`, `legacy_button_interaction_parity.spec.ts` (`41` other `.spec.ts` inventoried in §2.2) |
| **Standalone E2E / UAT Node Scripts** (`tests/e2e/*.mjs`) | **`6`** | `0` | `0` | Phase 8 / UAT / visual capture scripts (inventoried in §2.2) |
| **Test Harness / Fixtures / Workers** | **`5`** | — | — | `tests/TestCase.php`, `tests/Feature/Patient/concurrent_chart_worker.php`, `tests/scripts/synthetic_clinic_operations_acceptance.php`, `tests/fixtures/test_xray.png`, `resources/js/__tests__/setup.ts` |
| **TOTAL FILES** | **`160`** | **`22` test files** | **`108` test files** | `96` PHPUnit + `10` Vitest + `2` Playwright baseline specs executed |

### 2.1 Stage 4 10-Suite Subset vs Full 96-Class PHPUnit Suite Breakdown

- **Previously Reported 10-Suite Subset (`10` classes, `79` tests — all `79 / 79` PASSED inside the full run):**
  1. `Tests\Feature\Patient\PatientDirectoryTest` (`19` tests)
  2. `Tests\Feature\Patient\PatientDoctorAssignmentAndActivityTest` (`7` tests)
  3. `Tests\Feature\Appointment\Slice2CalendarParityTest` (`7` tests)
  4. `Tests\Feature\Queue\Slice3ReceptionAndDccParityTest` (`8` tests)
  5. `Tests\Feature\Clinical\Slice4ClinicalWorkspaceParityTest` (`9` tests)
  6. `Tests\Feature\Clinical\Role3DoctorDccAndClinicalSecurityTest` (`7` tests)
  7. `Tests\Feature\Billing\Slice5PackagesAndBillingParityTest` (`8` tests)
  8. `Tests\Feature\Notification\Slice6FollowUpCenterParityTest` (`4` tests)
  9. `Tests\Feature\Migration\Slice7LegacySqlMigrationParityTest` (`9` tests)
  10. `Tests\Feature\Integration\FullPatientLifecycleIntegrationTest` (`1` test)
- **Remaining `86` PHPUnit Classes (`684` tests — NOT run in Stage 4):**
  - `tests/Unit/` (`3`), `Admin/` (`2`), `Appointment/` (`7`), `Auth/` (`3`), `AuthenticationTest`, `AuthorizationPolicyTest`, `Billing/` (`2` — **contains `2` FAILURES in `ClinicPackageAndEnrollmentTest`**), `BranchIsolationTest`, `CapabilityResolverTest`, `Clinical/` (`7`), `ClinicalDataExportIntegrityTest`, `DataExportTest`, `DentistCredentialGovernanceTest`, `DynamicNavigationTest`, `ExampleTest`, `Frontend/` (`1`), `Gate5CommunicationAndIntegrationTest`, `Notification/SmtpIntegrationAndDynamicSenderTest`, `Operations/` (`1`), `Patient/` (`9`), `Platform/` (`6`), `PosFinancialIntegrityTest`, `QA/` (`1`), `Queue/` (`4`), `Runtime/` (`9`), `Security/` (`11` — **contains `1` FAILURE in `SubscriptionLifecycleReconciliationTest`**), `Staging/` (`2`), `Subscription/` (`2`), `TenantIsolationTest`, `Webhook/` (`1`), `Workforce/` (`2`).

### 2.2 Complete `tests/e2e/` Inventory (`43` `*.spec.ts` + `6` `*.mjs` = `49` Files)

- **Executed Baseline Parity & Integrated Journey Specs (`2`):**
  - [`tests/e2e/integrated_patient_journey.spec.ts`](file:///home/zendrick/projects/Clinic/tests/e2e/integrated_patient_journey.spec.ts)
  - [`tests/e2e/legacy_button_interaction_parity.spec.ts`](file:///home/zendrick/projects/Clinic/tests/e2e/legacy_button_interaction_parity.spec.ts)
- **Other Local Feature / Slice / Component Playwright Specs (`29`):**
  - `admin-dashboard-modular.spec.ts`, `appointment-scheduling.spec.ts`, `appointment_lifecycle.spec.ts`, `calendar-realtime-multiclient.spec.ts`, `clinical_encounter_parity.spec.ts`, `complete-clinic-operations.spec.ts`, `dentra_sso_boundary_security.spec.ts`, `direct_central_login_trace.spec.ts`, `frontend-foundation.spec.ts`, `inspect-agenda.spec.ts`, `open_time_and_walk_in.spec.ts`, `patient-directory.spec.ts`, `patient-editing-duplicates.spec.ts`, `patient-registration.spec.ts`, `phase6_subscription_security.spec.ts`, `reception_and_dcc_queue.spec.ts`, `root-redirect-and-auth.spec.ts`, `satellite_pairing_console.spec.ts`, `slice1_full_parity_local.spec.ts`, `slice2_calendar_parity_local.spec.ts`, `slice3_queue_reception_dcc_local.spec.ts`, `slice4_clinical_workspace_local.spec.ts`, `slice5_billing_packages_local.spec.ts`, `super-admin-platform.spec.ts`, `test-mobile-swipe-gesture.spec.ts`, `test_abandoned_oauth_scenario.spec.ts`, `test_same_tab_direct_login.spec.ts`, `verify-mobile-drawer.spec.ts`, `verify_popover_and_drilldown.spec.ts`, `walkin_ticket_and_public_display.spec.ts`, `workforce-and-logout-ux.spec.ts`, `ws1_012_transactional_acceptance_local.spec.ts` *(32 local specs total including visual/mobile checks; note `calendar-responsive-visual-qa.spec.ts`, `capture_legacy_screenshots.spec.ts`, `capture_refinement_screenshots.spec.ts`, `legacy-v1-visual-mirror.spec.ts` are visual QA / capture specs)*.
- **Staging / Live-Target Acceptance Playwright Specs (`5`):**
  - `live-staging-sso.spec.ts`, `p0_live_staging_acceptance.spec.ts`, `phase5_staging_clinical_acceptance.spec.ts`, `slice1_patient_registration_live_acceptance.spec.ts`, `three_clinic_staging_acceptance.spec.ts`
- **Visual Capture & Comparison Specs (`4`):**
  - `calendar-responsive-visual-qa.spec.ts`, `capture_legacy_screenshots.spec.ts`, `capture_refinement_screenshots.spec.ts`, `legacy-v1-visual-mirror.spec.ts`
- **Standalone Node E2E / UAT Scripts (`6` `*.mjs`):**
  - `master_clinic_uat_suite.mjs`, `phase8_1_real_user_gap_closure.mjs`, `phase8_2_integrity_closure.mjs`, `phase8_3_release_gate_visuals.mjs`, `phase8_ws1_real_user_acceptance.mjs`, `ws1_core_completion_visuals.mjs`

*(Arithmetic check: `2` executed baseline + `32` other local + `5` staging + `4` visual = `43` `*.spec.ts`, plus `6` `*.mjs` = `49` files in `tests/e2e/`.)*

---

## 3. Sequential Baseline Verification Matrix (Unfiltered Results)

| Seq # | Verification Gate | Environment | Exit Code | Wall Duration | Pass / Fail / Skip | Status |
| :---: | :--- | :--- | :---: | :---: | :--- | :---: |
| **1** | PHP Syntax Lint (`php -l`) across all `24` modified/new PHP files (`18` `app/` + `routes/console.php` + `5` tests) | `dentra-web` (`PHP 8.2.35`) | **`0`** | `~2.0s` | **`24 / 24` passed**, `0` failed | **PASS** |
| **2** | TypeScript Static Type Check (`tsc --noEmit`) | Host Linux (`Node v22.21.1`, `TS 5.9.3`) | **`0`** | `36.37s` | **`0` errors** | **PASS** |
| **3** | Full Vitest Suite (`vitest run --pool=forks`) | Host Linux (`CI=true`, `Vitest v5.1.0`) | **`0`** | `16.60s` (`15.35s` Vitest) | **`10 / 10` files, `64 / 64` tests passed**, `0` failed, `0` skipped | **PASS** |
| **4** | **FULL PHPUnit Suite** (`php artisan test`) | `dentra-web` (`clinic_v2_phpunit_test`) | **`1`** | `486.67s` (`483.80s` PHPUnit) | **`94 / 96` classes, `760` passed, `3` FAILED, `0` skipped** (`5,126` assertions) | **FAIL** |
| **5a** | Runtime Health Probe — Local (`http://127.0.0.1:8000/health`) | Host `curl` → `dentra-web` | **`0`** | `0.976s` | HTTP **`200`** (`status: "ok"`) | **PASS** |
| **5b** | Runtime Health Probe — Staging Read-Only (`https://clinicstaging.xoftwarex.com/health`) | Host `curl` → Staging | **`0`** | `0.876s` | HTTP **`200`** (`status: "ok"`) | **PASS** |
| **6a** | Pre-E2E Fixture Seed (`DevHarnessSeeder` + `ProcedureTemplateSeeder`) | `dentra-web` (local DB) | **`0`** | `1.60s` | Seeded cleanly (`ProcedureTemplateSeeder`: `66 ms`) | **PASS** |
| **6b** | Playwright E2E Baseline (`integrated_patient_journey.spec.ts` + `legacy_button_interaction_parity.spec.ts`) | Host Linux → `http://127.0.0.1:8000` (`1` worker) | **`0`** | `63.70s` (`1.0m`) | **`2 / 2` specs passed** (`11.6s` + `48.5s`), `0` failed, `0` skipped | **PASS** |
| **6c** | Post-E2E Fixture Re-Seed (`DevHarnessSeeder` + `ProcedureTemplateSeeder`) | `dentra-web` (local DB) | **`0`** | `3.00s` | Cleanly restored (`ProcedureTemplateSeeder`: `162 ms`) | **PASS** |
| — | **Combined Automated Execution Total** | **Vitest (`64`) + Full PHPUnit (`763`) + Playwright (`2`)** | **Non-Zero (`1`)** | — | **`826` passed, `3` FAILED, `0` skipped (`99.64%`)** | **FAIL** |

---

## 4. Detailed Step-by-Step Execution Logs & Evidence

### Step 1 — PHP Syntax Lint (`php -l`)

- **Command:** `docker exec dentra-web bash -c 'php -l ...'` across all `18` modified/new `app/` PHP files (`17` modified + `app/Console/Commands/MarkElapsedAppointmentsNoShowCommand.php`), `routes/console.php`, and `5` modified `tests/Feature/` files (`24` files total).
- **Environment:** `dentra-web` (`PHP 8.2.35 (cli) (NTS)`).
- **Exit Code:** `0` (`SUMMARY: PASS=24 FAIL=0 TOTAL=24`).

### Step 2 — TypeScript Static Check

- **Command:**
  ```bash
  PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/tsc --noEmit
  ```
- **Environment:** Host Linux, Node `v22.21.1`, TypeScript `Version 5.9.3`.
- **Exit Code:** `0` | **Duration:** `36.37s` | **Result:** `0` type errors.

### Step 3 — Full Vitest Suite

- **Command:**
  ```bash
  CI=true PATH=/home/zendrick/.local/bin:$PATH ./node_modules/.bin/vitest run --pool=forks
  ```
- **Environment:** Host Linux, `CI=true`, Vitest `v5.1.0`, `--pool=forks`.
- **Exit Code:** `0` | **Duration:** `16.60s` wall (`15.35s` Vitest).
- **Counts:** `Test Files 10 passed (10)`, `Tests 64 passed (64)`, `0` failed, `0` skipped:
  - `OdontogramParity.test.tsx` (`5`), `FrontendFoundation.test.tsx` (`13`), `AdminDashboard.test.tsx` (`6`), `LegacyParityRemediationStage3.test.tsx` (`6`), `ClinicPackagesAndInstallmentsParity.test.tsx` (`5`), `AppointmentCalendar.test.tsx` (`16`), `ClinicalWorkspaceParity.test.tsx` (`6`), `ProcedureCatalogAndDccModalParity.test.tsx` (`2`), `InvoiceShow.test.tsx` (`3`), `PublicDisplay.test.tsx` (`2`).
- **Non-Fatal Hygiene Warnings (stderr):** React `act(...)` warnings emitted in `AppointmentCalendar.test.tsx` (`3` occurrences in `CreateAppointmentModal`) and `ProcedureCatalogAndDccModalParity.test.tsx` (`2` occurrences in `TreatmentLedger`).

### Step 4 — FULL PHPUnit Suite (3 Failures Uncovered)

- **Command:**
  ```bash
  docker exec dentra-web php artisan test
  ```
- **Environment:** `dentra-web` (`PHP 8.2.35`), isolated MySQL test DB (`clinic_v2_phpunit_test`).
- **Exit Code:** **`1`** | **Duration:** `486.67s` wall (`483.80s` PHPUnit).
- **Counts:** **`94` PASS classes, `2` FAIL classes, `0` WARN classes — `760 passed, 3 failed, 0 skipped, 0 risky` (`5,126 assertions`)**.
- **Reconciliation vs Stage 4 `145/145` Report:** All `10` parity suites (`79 / 79` tests) from Stage 4 passed inside this run, confirming that Stage 4 did not falsify its subset output, **but its `100% PASS` release conclusion was incomplete because it omitted `86` PHPUnit classes (`684` tests) containing `3` failures**.

#### Exact Failure #1 (Direct Stage 3 Regression — `SEC-FIN-01`)
- **Test:** `Tests\Feature\Billing\ClinicPackageAndEnrollmentTest::test_different_tenants_can_use_same_package_name`
- **Location:** [`tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php:278`](file:///home/zendrick/projects/Clinic/tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php#L260-L281)
- **Failure Output:**
  ```text
  Expected response status code [201] but received 403.
  Failed asserting that 403 is identical to 201.
  ```
- **Root Cause Verified:** In Stage 3 (`SEC-FIN-01`), [`ClinicPackageController::authorizePackageWrite()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/ClinicPackageController.php#L177) was hardened from `billing.view` to `billing.write` (blocking `doctor` accounts from mutating the package catalog). In `ClinicPackageAndEnrollmentTest`, Tenant B's fixture user `$this->dentistB` has `role: 'doctor'` and calls `POST /app/billing/packages` expecting `201`.

#### Exact Failure #2 (Direct Stage 3 Regression — `SEC-FIN-01`)
- **Test:** `Tests\Feature\Billing\ClinicPackageAndEnrollmentTest::test_tenant_isolation_fails_closed_on_packages_and_enrollments`
- **Location:** [`tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php:594`](file:///home/zendrick/projects/Clinic/tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php#L572-L602)
- **Failure Output:**
  ```text
  Expected response status code [404] but received 403.
  Failed asserting that 403 is identical to 404.
  ```
- **Root Cause Verified:** Same `SEC-FIN-01` hardening: Tenant B's `doctor` (`$this->dentistB`) calls `PUT /app/billing/packages/{$packageA->id}` and is rejected with `403` at `authorizePackageWrite()` before reaching the tenant-scoped `404` lookup. **Important QA Note:** Updating this test must use a Tenant B `staff` or `admin` user (who holds `billing.write`) so cross-tenant `404` isolation on `PUT /app/billing/packages/{id}` is genuinely exercised rather than masked by RBAC `403`, while keeping an explicit assertion that `doctor` receives `403`.

#### Exact Failure #3 (Pre-Existing Baseline Contract Mismatch on `HEAD 92af1ed`)
- **Test:** `Tests\Feature\Security\SubscriptionLifecycleReconciliationTest::test_entitlement_updated_enforces_bound_subscription_mismatch_and_stale_timestamp_rejection`
- **Location:** [`tests/Feature/Security/SubscriptionLifecycleReconciliationTest.php:816`](file:///home/zendrick/projects/Clinic/tests/Feature/Security/SubscriptionLifecycleReconciliationTest.php#L791-L819)
- **Failure Output:**
  ```text
  Expected response status code [200] but received 422.
  Failed asserting that 422 is identical to 200.
  ```
- **Root Cause Verified:** Neither [`WebhookController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php#L104-L111) nor [`SubscriptionLifecycleReconciliationTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Security/SubscriptionLifecycleReconciliationTest.php#L809-L816) was touched in Stage 3. At [`WebhookController.php:105-111`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php#L105-L111), an `entitlement.updated` webhook with an unknown `subscription_uuid` and no resolvable tenant intentionally fails closed with HTTP **`422`** (`UNRESOLVED_TENANT_BINDING`), whereas line `816` of the test asserts `->assertStatus(200)`. This contract mismatch must be resolved cleanly (confirm whether `422` fail-closed is the intended webhook contract and align the assertion, or confirm whether Xoftware X retry semantics require `200` no-op ack).

#### PHPUnit Execution Latency Hotspots (Informational)
- `Tests\Feature\Admin\ClinicAdminModularDashboardTest` alone consumed **`~183s`** (`83.22s + 52.43s + 37.08s + 4.63s + 3.13s + 2.44s`), accounting for **`~38%`** of the `483.80s` full PHPUnit runtime.
- Next slowest individual tests: `DoctorHonorificDeduplicationTest::clinical_and_queue_endpoints_never_duplicate_dr_prefix` (`12.37s`), `P0ExpiredReadOnlyAndNavigationStabilityTest::starter_clinic_c_...` (`8.31s`), `ClinicRoleAndCapabilityTest` (`7.86s`, `7.20s`), `Slice2CalendarParityTest` (`7.79s`, `6.73s`).

### Step 5 — Runtime Health Probes

- **Local (`curl -s http://127.0.0.1:8000/health`):**
  - Exit Code `0` | HTTP `200` | Duration `0.976s`
  - Response: `{"status":"ok","service":"dentra-clinic-v2","environment":"local","timestamp":"2026-11-18T11:07:08+00:00","checks":{"database":"ok","migrations":"ok","cache_queue":"ok"},"central_integration":{"enabled":false,"oidc_configured":false,"webhook_verification_configured":false,...}}`
- **Staging Read-Only (`curl -s https://clinicstaging.xoftwarex.com/health`):**
  - Exit Code `0` | HTTP `200` | Duration `0.876s`
  - Response: `{"status":"ok","service":"dentra-clinic-v2","environment":"staging","timestamp":"2026-11-18T11:07:10+00:00","checks":{"database":"ok","migrations":"ok","cache_queue":"ok"},"central_integration":{"enabled":true,"oidc_configured":true,"webhook_verification_configured":true,...}}`

### Step 6 — Playwright E2E Baseline Verification (Pre-Seeded & Post-Seeded)

- **Step 6a (Pre-Seed):** `docker exec dentra-web php artisan db:seed --class=DevHarnessSeeder && docker exec dentra-web php artisan db:seed --class=ProcedureTemplateSeeder` -> Exit Code `0`, `1.60s` (`ProcedureTemplateSeeder`: `66 ms`).
- **Step 6b (Playwright Execution):**
  ```bash
  LD_LIBRARY_PATH=/home/zendrick/.local/playwright-libs/usr/lib/x86_64-linux-gnu \
  PATH=/home/zendrick/.local/bin:$PATH \
  PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 \
  ./node_modules/.bin/playwright test \
    tests/e2e/integrated_patient_journey.spec.ts \
    tests/e2e/legacy_button_interaction_parity.spec.ts
  ```
  - Exit Code `0` | Duration `63.70s` wall (`1.0m` Playwright) | **`2 / 2` passed, `0` failed, `0` skipped**:
    1. `integrated_patient_journey.spec.ts` — **PASS** (`11.6s`)
    2. `legacy_button_interaction_parity.spec.ts` — **PASS** (`48.5s`, confirming `DEF-AUDIT-01` fix, dirty-guard dialog, and `390x844` mobile toolbar check remain green).
- **Step 6c (Post-Seed):** `docker exec dentra-web php artisan db:seed --class=DevHarnessSeeder && docker exec dentra-web php artisan db:seed --class=ProcedureTemplateSeeder` -> Exit Code `0`, `3.00s` (`ProcedureTemplateSeeder`: `162 ms`).

---

## 5. Test Coverage Gaps Identified (Stage 3 Diff & Regression Surface)

Inspecting `git diff tests/Feature/` and [`LegacyParityRemediationStage3.test.tsx`](file:///home/zendrick/projects/Clinic/resources/js/__tests__/LegacyParityRemediationStage3.test.tsx) against all Stage 3 backend/frontend changes (`BE-T1`..`BE-T5`, `FE-T1`..`FE-T6`) reveals concrete coverage gaps that must be closed in Stage 6 remediation:

| Gap ID | Severity | Area / Stage 3 Ticket | Missing Coverage (Negative / Auth / Isolation / Regression) |
| :--- | :---: | :--- | :--- |
| **`QA-GAP-01`** | **P0** | Full Suite Regression (`SEC-FIN-01`) | [`ClinicPackageAndEnrollmentTest.php:278,594`](file:///home/zendrick/projects/Clinic/tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php#L260-L281) fails (`2` tests) after tightening `authorizePackageWrite()` to `billing.write`. Needs Tenant B `billing.write` actor for cross-tenant `404` & duplicate-name tests + explicit `doctor` `403` check. |
| **`QA-GAP-02`** | **P0** | Baseline Suite Failure (Webhooks) | [`SubscriptionLifecycleReconciliationTest.php:816`](file:///home/zendrick/projects/Clinic/tests/Feature/Security/SubscriptionLifecycleReconciliationTest.php#L791-L819) fails (`422` vs expected `200`) against [`WebhookController.php:105-111`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php#L105-L111). Contract decision + test/controller alignment needed so full `php artisan test` exits `0`. |
| **`QA-GAP-03`** | **P1** | `SEC-CLIN-01` (`ClinicalAttachmentController::show`) | Zero regression tests asserting: (a) non-clinician `org_owner`/`admin`/`staff` receive `403` on attachment download, (b) `clinic-starter` plan receives `403 PLAN_UPGRADE_REQUIRED`, and (c) malicious attachment filenames (`../`, quotes, CRLF) are sanitized in `Content-Disposition`. |
| **`QA-GAP-04`** | **P1** | `SEC-CLIN-02` (`ClinicalWorkspaceController::sendReceipt`) | **Zero automated tests** for `POST /app/clinical/encounters/{visit}/send-receipt`: missing positive authorized test, cross-branch `403`, cross-tenant `404`/`403`, unprivileged role `403`, missing email `422`, and `NotificationDelivery` tracking once unified with `TransactionalEmailService`. |
| **`QA-GAP-05`** | **P1** | `SEC-FIN-02` (`BillingInvoiceController` & `PatientPackageController` branch isolation) | Stage 3 only added a `422` overpayment test on `ClinicalLedgerController`. Missing same-tenant **cross-branch `403` isolation tests** on `BillingInvoiceController` (`show`, `recordPayment`, `voidInvoice`, `sendReceipt`, `generateFromVisit`) and `PatientPackageController` (`index`, `enroll`, `recordPayment`). |
| **`QA-GAP-06`** | **P1** | `SEC-ENT-01`, `SEC-ENT-02`, `SEC-AUTH-01` | Zero automated tests for: (a) mixed quota + indexed feature entitlements (`['patients', 'max_users' => 10]`) in `ClinicAdminWorkspaceService`/`NavigationCapabilityModel`, (b) `clinic-starter` `403 PLAN_UPGRADE_REQUIRED` on `GET .../ledger` and `GET .../odontogram`, (c) `XoftwareOAuthController::callback` rejecting missing `nonce` claim when session nonce is set, and (d) `PlatformMonitoringController::exportAuditCsv` CSV formula neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`). |
| **`QA-GAP-07`** | **P1** | `BE-T1` (`ClinicalLedgerController` & `AuditTrailController`) | `Slice4` only tests initial insert (`PROCEDURE ADDED`). Missing tests for `PROCEDURE UPDATED`, `PAYMENT RECORDED`, post-completion edits (`$isCompleted = true`), **deleting a completed/locked row (`COMPLETED_ROW_LOCKED` enforcement)**, concurrent save idempotency, and end-to-end `GET /app/patients/{id}/activity` (currently seeds `LedgerEditLog::create` directly instead of mutating via controller). |
| **`QA-GAP-08`** | **P1** | `BE-T2` (`FollowUpCenterController` — `GAP-03`) | Missing tests for: `date_filter=today`, exact `YYYY-MM-DD`, invalid `date_filter`, `date_from`/`date_to`; `POST /app/follow-ups/bulk-resend` with selective `appointment_ids[]` (verifying unselected rows are skipped, negative synthetic IDs ignored, and cross-branch IDs blocked); appointment-less debtors with **active package balance**; and **cross-branch isolation** of synthetic debtor rows (especially `branch_id IS NULL`). |
| **`QA-GAP-09`** | **P1** | `BE-T3` (`BillingInvoiceController::index` — `GAP-04`) | Missing tests for branch isolation on `enrolledPackages` / `packageSummary` (Branch B packages must not leak into Branch A), `search` filtering over `enrolledPackages`, and exclusion of voided package payments / completed packages from `active_balance`. |
| **`QA-GAP-10`** | **P1** | `BE-T4` (`MarkElapsedAppointmentsNoShowCommand` — `GAP-08`) | Missing tests for: re-run idempotency (zero duplicate `AppointmentStatusHistory` rows), `--dry-run`, open-time appointments (`scheduled_start_at = null`), appointments with active `QueueTicket` (`waiting`/`current`/`pending`) or `interrupted` visits, cross-timezone boundary (`UTC` vs `Asia/Manila`), and running without `--tenant`. |
| **`QA-GAP-11`** | **P2** | `NEW-BE-01` & `NEW-BE-02` | Zero regression tests verifying `'void'` invoices (not only `'voided'`) are excluded from `PatientProfileService` totals, and that `StaffDashboardController` & `DoctorCommandCenterController` return decrypted `$patient?->phone`. |
| **`QA-GAP-12`** | **P2** | Frontend Error-Path & Stage 3 E2E Coverage (`FE-T2`..`FE-T6`) | `LegacyParityRemediationStage3.test.tsx` (`6` tests) tests only mocked happy paths — missing negative/error paths (`422` overpayment alert, failed installment POST, failed bulk resend, synthetic negative `id <= 0` row disabled checkboxes, `RegistryShell` hiding workspace links for `staff` vs `doctor`, `Workspace` sticky `Save`/`Docs` integration). Neither Playwright baseline spec yet exercises the new Stage 3 UI modals/filters in a real browser. |
| **`QA-GAP-13`** | **P3** | Test Suite Hygiene & Speed | (a) `5` non-fatal React `act(...)` stderr warnings in Vitest (`AppointmentCalendar.test.tsx`, `ProcedureCatalogAndDccModalParity.test.tsx`); (b) `ClinicAdminModularDashboardTest` consumes `~38%` (`~183s`) of full PHPUnit runtime; (c) `49` files in `tests/e2e/` lack a CI/local vs live-staging classification tag so teams can run all safe local specs predictably. |

---

## 6. Recommended Stage 6 Remediation & Gate Criteria

1. **Mandatory Gate Rule for Stage 6 Final Verification:** Release sign-off MUST require **`docker exec dentra-web php artisan test` (ALL `96+` classes) exiting `0` with `0` failures and `0` skipped tests** — never again a `10`-suite subset.
2. **Immediate Test Fixes (`QA-GAP-01`, `QA-GAP-02`):** Repair `ClinicPackageAndEnrollmentTest` (`2` failures from `SEC-FIN-01`) and reconcile `SubscriptionLifecycleReconciliationTest:816` vs `WebhookController:105-111` (`422` vs `200`).
3. **Targeted Stage 6 Regression Tests (`QA-GAP-03`..`QA-GAP-12`):** Alongside Stage 6 backend/DB/security fixes (e.g., `ClinicalLedgerController` locking/row-delete guard, `BillingInvoiceController::voidInvoice` double-void lock, `ClinicalWorkspaceController::sendReceipt` `TransactionalEmailService` unification, `MarkElapsedAppointmentsNoShowCommand` enum/timezone hardening, `FollowUpCenterController` synthetic debtor branch isolation), add dedicated PHPUnit feature tests, Vitest negative-path tests, and Playwright E2E assertions covering every newly remediated flow.
