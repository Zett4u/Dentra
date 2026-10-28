# S1-01.1 TEST REPORT: Verification Evidence & Execution Metrics

**Document ID:** GATE-S1-01.1-TEST-REPORT  
**Date:** 2026-10-28  
**Harness:** `dentra-s0-php82` (PHP 8.2.35) + ephemeral `dentra-s0-mysql` (MySQL 8.4)  
**Network:** Isolated Docker bridge `dentra-s0`  

---

## 1. Test Execution Ledger

| Test Suite | Exact Command | Tests | Passed | Failed | Assertions | Duration | Exit Code | Verified Status |
|---|---|---|---|---|---|---|---|---|
| **Safety Guard Unit Suite** | `docker run --rm -v $PWD:/app -w /app dentra-s0-php82 php vendor/bin/phpunit tests/Unit/Security/TestDatabaseSafetyGuardTest.php` | 14 | 14 | 0 | 59 | 0.04s | `0` | **PASS** |
| **Tenant Isolation Suite** | `docker run --rm --network dentra-s0 -v $PWD:/app -w /app -e DB_HOST=dentra-s0-mysql -e DB_PORT=3306 -e DB_USERNAME=root -e DB_PASSWORD=s0test -e DB_DATABASE=clinic_v2_testing dentra-s0-php82 php vendor/bin/phpunit tests/Feature/TenantIsolationTest.php tests/Feature/BranchIsolationTest.php tests/Feature/Patient/PatientTenantIsolationTest.php tests/Feature/Security/QueueWorkerTenantIsolationTest.php tests/Feature/Runtime/PushSubscriptionTenantIsolationTest.php` | 19 | 19 | 0 | 55 | 11.43s | `0` | **PASS** |
| **Chart Number Concurrency Suite** | `docker run --rm --network dentra-s0 -v $PWD:/app -w /app -e DB_HOST=dentra-s0-mysql -e DB_PORT=3306 -e DB_USERNAME=root -e DB_PASSWORD=s0test -e DB_DATABASE=clinic_v2_testing dentra-s0-php82 php vendor/bin/phpunit tests/Feature/Patient/ChartNumberTest.php` | 5 | 5 | 0 | 56 | 20.01s | `0` | **PASS** |
| **Full Application Test Suite** | `docker run --rm --network dentra-s0 -v $PWD:/app -w /app -e DB_HOST=dentra-s0-mysql -e DB_PORT=3306 -e DB_USERNAME=root -e DB_PASSWORD=s0test -e DB_DATABASE=clinic_v2_testing dentra-s0-php82 php vendor/bin/phpunit` | **176** | **176** | **0** | **731** | 22.60s | `0` | **PASS** |
| **Dependency Security Audit** | `docker run --rm -v $PWD:/app -w /app dentra-s0-php82 composer audit --no-interaction` | N/A | 0 | 5 advisories | N/A | 3.12s | `1` | **FAIL (Expected G0-01)** |
| **Code Style Lint (Pint)** | `docker run --rm -v $PWD:/app -w /app dentra-s0-php82 php vendor/bin/pint --test` | 241 files | 169 files | 72 files | N/A | 8.89s | `1` | **FAIL (Scheduled S1-05)** |
| **GitHub Actions CI** | Remote workflow trigger | N/A | N/A | N/A | N/A | N/A | N/A | **NOT VERIFIED** |

---

## 2. Key Observations

1. **Safety Guard Verification:**
   - 14/14 unit tests pass, verifying positive allowlist (`127.0.0.1`, `localhost`, `::1`, `mysql`, `dentra-s0-mysql`), rejection of unknown hosts, rejection of prohibited usernames, and live PDO database verification (`SELECT DATABASE()`, `CURRENT_USER()`).
2. **Chart Number Worker Verification:**
   - `concurrent_chart_worker.php` invoked 20 concurrent background workers with `TestCase::enforceSafeTestDatabase()` active. All 20 spawned workers safely executed without collisions, deadlocks, or safety guard violations.
3. **Pint Code Style:**
   - 72 style issues detected across legacy and generated test files. S1-05 (Frontend & Tooling Foundation) is scheduled to run Pint automatic formatting.
4. **CI Status Statement:**
   - Local CI-equivalent checks pass against MySQL 8.4. Live GitHub Actions workflow execution cannot be verified due to lack of `gh` CLI credentials in the local environment and is truthfully recorded as **NOT VERIFIED**.
