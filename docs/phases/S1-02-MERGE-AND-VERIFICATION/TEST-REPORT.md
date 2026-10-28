# S1-02 MERGE AND VERIFICATION: TEST REPORT

**Document ID:** PHASE-S1-02-MERGE-TEST-REPORT  
**Date:** 2026-10-28  
**Status:** ALL TESTS PASSED (100% REPRODUCIBILITY)  
**Working Repository:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Target Branch:** `sprint0/audit-and-foundation`  
**Merge Commit:** `c868df8`  
**Runtime:** Docker `dentra-s0-php82` (PHP 8.2.35)  
**Database:** Disposable MySQL 8.4 (`dentra-s0-mysql`)  
**Test Account:** `dentra_tester` (Grants restricted solely to `clinic_v2_testing.*`)  

---

## 1. Post-Merge Test Execution Battery

| Check / Test Suite | Command | Exit Code | Tests | Assertions | Time | Result |
|---|---|---|---|---|---|---|
| **Lockfile Validation** | `composer validate --no-check-all --strict` | **`0`** | 1 manifest | N/A | 0.8s | **PASS** |
| **Dependency Security Audit** | `composer audit` | **`0`** | 1 package | N/A | 3.2s | **PASS (0 advisories)** |
| **Safety Guard Unit Suite** | `phpunit tests/Unit/Security/TestDatabaseSafetyGuardTest.php` | **`0`** | 14 | 59 | 0.12s | **PASS (100%)** |
| **Targeted Isolation Suite** | `phpunit PatientTenantIsolationTest.php PatientAuthorizationTest.php QueueWorkerTenantIsolationTest.php ChartNumberTest.php` | **`0`** | 35 | 165 | 9.68s | **PASS (100%)** |
| **Full PHPUnit Test Suite** | `phpunit` | **`0`** | **176** | **731** | **14.30s** | **PASS (100%)** |
| **Route Registration & Boot** | `artisan route:list` | **`0`** | 16 routes | N/A | 2.1s | **PASS** |
| **Code Style Check** | `vendor/bin/pint --test` | **`1`** | 241 files | 73 issues | 11.2s | **FAIL (Documented Baseline)** |

---

## 2. Regression Baseline Verification

| Metric | S1-01.1 Baseline | S1-02 Branch Review | S1-02 Post-Merge Foundation | Delta vs S1-01.1 |
|---|---|---|---|---|
| **Framework Version** | 11.57.0 | 12.70.2 | **12.70.2** | +1 major (modernized) |
| **Total Tests** | 176 | 176 | **176** | 0 (Zero lost tests) |
| **Passing Tests** | 176 | 176 | **176** | 0 failures |
| **Total Assertions** | 731 | 731 | **731** | Equal coverage confirmed |
| **Composer Advisories** | 5 | 0 | **0** | **-5 (100% remediated)** |
| **Pint Violations** | 74 | 73 | **73** | **-1 (Worker file cleaned; 0 new violations)** |
| **Active Routes** | 16 | 16 | **16** | Identical route table |
| **Database Migrations** | 33 | 33 | **33** | All 33 clean on MySQL 8.4 |

---

## 3. Detailed Pint Violation Analysis

- **Pint Exit Code:** **`1` (FAIL)**
- **Total Scanned Files:** 241
- **Total Reported Issues:** 73 style issues across 73 pre-existing files.
- **Common File Violations:** 71 files from Sprint 0 baseline + 2 files from S1-01.1 guard hardening (`tests/TestCase.php`, `tests/Unit/Security/TestDatabaseSafetyGuardTest.php`).
- **Newly Introduced Violations:** **Zero (0)**. The only PHP file modified in the S1-02 changeset (`tests/Feature/Patient/concurrent_chart_worker.php`) was formatted strictly and passes Pint with zero issues.
- **Integrity Rule:** Pre-existing files were not batch-reformatted in order to prevent obscuring git blame history across unrelated modules.

---

## 4. Concurrency & High Contention Validation

- **Test:** `ChartNumberTest.php::test_20_concurrent_transactions_generate_strictly_unique_monotonic_numbers`
- **Execution:** 20 simultaneous CLI sub-processes (`proc_open`) executing `concurrent_chart_worker.php`.
- **Pre-execution Verification:** Each worker executed `TestCase::enforceSafeTestDatabase()` and `TestCase::verifyConnectedDatabaseInstance()` via `SELECT DATABASE()`.
- **Outcome:** 20 of 20 workers exited with code `0`. Exactly 20 distinct sequential chart numbers generated (`2026-00001` through `2026-00020`). Zero gaps, zero deadlocks.
