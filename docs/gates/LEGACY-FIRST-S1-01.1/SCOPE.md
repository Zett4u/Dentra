# S1-01.1 SCOPE: Foundation Closure & Sprint 1 Readiness

**Document ID:** GATE-S1-01.1-SCOPE  
**Date:** 2026-10-28  
**Status:** IMPLEMENTED & VERIFIED  
**Working Repository:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Branch:** `sprint0/audit-and-foundation`  

---

## 1. Objectives

1. Verify source preservation and repository integrity:
   - Prove Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) and Xoftware X (`/home/zendrick/projects/Xoftware_X`) are untouched.
   - Confirm full 335-line `DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md` directive is active and on disk.
   - Verify restorable, private Git bundle and working tree checkpoints.
2. Strengthen test database isolation beyond hostname allowlists:
   - Enforce designated disposable test database naming patterns (`*_testing` or `*_test`).
   - Block production/administrative credential execution (`prod`, `clinic_admin`, `master`, `admin`, `db_owner`).
   - Implement live over-the-wire PDO verification (`SELECT DATABASE()`, `CURRENT_USER()`) before migrations, wipes, or test refreshes.
   - Guard concurrent and background worker processes (`concurrent_chart_worker.php`).
   - Add negative safety tests verifying fail-closed behavior for unapproved hosts, usernames, and mismatched active databases.
3. Validate CI workflow configuration:
   - Verify `.github/workflows/ci.yml` alignment with isolated MySQL service and testing database.
   - Accurately assess GitHub Actions verification status.
4. Execute full reproducibility tests:
   - Safety guard unit tests.
   - Dedicated tenant and branch isolation tests.
   - Full application PHPUnit test suite against clean MySQL 8.4 container.
   - Dependency security audit (`composer audit`).
   - Linting check (`pint --test`).
5. Track and reconcile all open Gate 0 findings (G0-01, G0-02, G0-05, G0-07, G0-09).
6. Prepare bounded transition plans for S1-02 (Laravel 12 Modernization) and S1-03 (5-Role Capability Foundation).

---

## 2. In Scope vs. Out of Scope

| In Scope | Out of Scope |
|---|---|
| Verification of repository backups and reference working trees | Modifying Legacy V1 or Xoftware X |
| Hardening `tests/TestCase.php` with live PDO verification and credential controls | Implementing new clinical features (appointments, odontogram, billing) |
| Adding unit tests to `tests/Unit/Security/TestDatabaseSafetyGuardTest.php` | Beginning Xoftware OIDC integration |
| Guarding `tests/Feature/Patient/concurrent_chart_worker.php` | Destructive database migrations or running tests against non-test DBs |
| CI alignment in `.github/workflows/ci.yml` and `phpunit.xml` | Performing live framework upgrade (Laravel 12 deferred to S1-02) |
| Flexzone-style gate documentation in `docs/gates/LEGACY-FIRST-S1-01.1/` | Unsanitized display or handling of legacy patient data |

---

## 3. Prerequisite Approvals & Exit Criteria

- **Approval:** DevSecOps / Lead Software Architect approval of database safety guard.
- **Exit Criteria:**
  - Zero test failures across all 176 PHPUnit tests.
  - Zero database safety guard bypasses.
  - 100% untouched reference repositories.
  - Clear, bounded implementation specifications for S1-02 and S1-03.
