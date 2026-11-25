# DENTRA V2 — Module 2.6.4 Regression Evidence Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_4_REGRESSION_EVIDENCE_REPORT.md`
**Phase:** Module 2.6.4 — Phase 5 & 6 (Complete Post-Edit Local Regression & Forensic Verification)
**Branch / Local `HEAD`:** `staging` @ `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`
**Date:** `2026-11-25`

---

## 1. Latest Post-Edit Verification Results (`0` Failures, `0` Skips)

*(Latest post-edit runs supersede historical `893`, `900`, and `903` PHPUnit checkpoints.)*

| Suite / Command | Exact Scope | Result & Counts | Exit Code |
|---|---|---|---|
| **PHP Lint (`php -l`)** | All `7` edited/new auth & concurrency PHP files (`User`, `ExternalIdentity`, `XoftwareOAuthController`, `FrontendFoundationController`, `PasswordResetController`, `DirectLoginAndLogoutTest`, `InvitationConcurrencyTest`) | `7/7` clean (`0` syntax errors) | `0` |
| **Parallel Concurrency Proof (`InvitationConcurrencyTest`)** | `docker exec dentra-web php artisan test tests/Feature/Auth/InvitationConcurrencyTest.php` | **`1 passed (13 assertions)` in `1.35s`** | `0` |
| **Full Backend PHPUnit (`php artisan test`)** | `docker exec dentra-web php artisan test` *(all `114` suites)* | **`904 passed, 0 failed` (`6825` assertions) in `235.71s`** | `0` |
| **TypeScript (`npx tsc --noEmit`)** | Full repository inside `flexzone-chromium:test` | **PASS** (`0` errors) | `0` |
| **Vite Build (`npm run build`)** | Full production bundle inside `flexzone-chromium:test` | **PASS** (`3588` modules, `public/build/manifest.json` `71.83 kB`) | `0` |
| **Vitest (`20` Suites)** | `14` stabilization suites (`103` tests) + `6` Patient suites (`29` tests) | **`20/20` suites — `132/132` passed** | `0` |
| **Playwright E2E (`01` + `02`)** | All `6` viewports (`360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1440x900`, scratch evidence mount) | **`10/10` passed in `4.3m`** | `0` |

---

## 2. Forensic DB, Evidence & Git Diff Integrity (`Phase 6`)

- **Protected Forensic Records (`clinic_v2_testing`, Read-Only):** All `7` records (`invoices:5` [`INV-20261124-0001|30.00|30.00|0.00|paid|finalized|tx=1`], `invoice_items:3`, `payment_transactions:3`, `package_payments:3`, `patient_packages:1`, `patient_visits:25`, `security_audit_events:4451`) match baseline SHA-256 digests and `2026-11-24 07:29:18/19` timestamps.
- **Screenshot Manifest:** `MANIFEST_ENTRIES=98 MISSING=0 MISMATCHES=0`.
- **Reconciled Release Package Counts (`STAGED=0`, `0` commits/pushes, `git diff --check` exit `0`):**
  - **Group 4a (`12` app/infra files):** `ExternalIdentityService.php`, `RedisStreamService.php`, `PasswordResetController.php`, `XoftwareOAuthController.php`, `FrontendFoundationController.php`, `ExternalIdentity.php`, `User.php`, `InvoiceShow.tsx`, `FollowUp/Index.tsx`, `docker/nginx/default.conf`, `docker/php/entrypoint.sh`, `config/cors.php`.
  - **Group 4b (`15` test files):** `InvitationConcurrencyTest.php` (new), `DirectLoginAndLogoutTest.php`, `RedisStreamFallbackLoggingTest.php` (new), `InvoiceShow.test.tsx`, `Stage6HardeningRegression.test.tsx`, `FlexibleOperationsModeAndAllInOneDoctorTest.php`, `SecurityHeadersTest.php`, and `8` reconciled PHPUnit suites.
  - **Group 4c (`70` Markdown docs):** `69` untracked `.md` reports (`64` pre-2.6.4 + `5` Module 2.6.4) + updated [`DENTRA_MODULE_EXECUTION_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md).
