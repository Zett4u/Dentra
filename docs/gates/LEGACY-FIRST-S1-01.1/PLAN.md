# S1-01.1 PLAN: Execution Methodology & Safety Gates

**Document ID:** GATE-S1-01.1-PLAN  
**Date:** 2026-10-28  
**Status:** EXECUTED  

---

## 1. Execution Steps

1. **Safety Checkpoint:**
   - Execute `git bundle create` and `tar` archive without `vendor`, `.env`, or `.git` to private scratch location (`~/.gemini/antigravity-ide/brain/5958595e-550b-406c-8834-5db8099300f4/scratch/`).
   - Secure file permissions with `chmod 600`.
2. **Reference Tree Integrity Inspection:**
   - Query git status and HEAD commit of `/home/zendrick/projects/ProjectClinic - Copy`.
   - Query git status and HEAD commit of `/home/zendrick/projects/Xoftware_X`.
   - Confirm zero uncommitted or modified files introduced by DENTRA operations.
3. **Database Test Isolation Hardening:**
   - Modify `tests/TestCase.php`:
     - Positive host allowlist (`127.0.0.1`, `localhost`, `::1`, `mysql`, `dentra-s0-mysql`, `TEST_DB_ALLOWED_HOSTS`).
     - Prohibited username filter (`prod`, `production`, `live`, `clinic_admin`, `master`, `admin`, `db_owner`).
     - Live over-the-wire PDO verification method `verifyConnectedDatabaseInstance()` executing `SELECT DATABASE() AS current_db, CURRENT_USER() AS connected_user`.
     - Integrated into `beforeRefreshingDatabase()` and `setUp()`.
   - Update `tests/Feature/Patient/concurrent_chart_worker.php` to invoke `TestCase::enforceSafeTestDatabase()`.
   - Expand `tests/Unit/Security/TestDatabaseSafetyGuardTest.php` with positive and negative unit test cases covering hosts, usernames, custom env hosts, and live PDO verification.
4. **CI Workflow Alignment:**
   - Update `.github/workflows/ci.yml`:
     - MySQL database service set to `clinic_v2_testing`.
     - Explicit step credentials: `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_DATABASE=clinic_v2_testing`, `DB_USERNAME=root`, `DB_PASSWORD=root`.
     - Prefix Pint invocation with `php ./vendor/bin/pint --test`.
   - Update `phpunit.xml` with explicit connection configuration (`127.0.0.1:3306`, `clinic_v2_testing`, `root`).
5. **Test Execution & Reproducibility Verification:**
   - Launch ephemeral isolated container `dentra-s0-mysql` (`mysql:8.4`) on private network `dentra-s0`.
   - Execute safety guard unit test suite.
   - Execute dedicated tenant isolation test suite.
   - Execute full test suite (176 tests).
   - Execute `composer audit` and `pint --test`.
   - Teardown all containers and network.
6. **Flexzone Phase Documentation Authoring:**
   - Author complete 10-file audit suite under `docs/gates/LEGACY-FIRST-S1-01.1/`.
   - Formulate bounded specifications for S1-02 and S1-03.

---

## 2. Safety Rollback Path

If any regression occurs during test execution:
```bash
git checkout tests/TestCase.php tests/Unit/Security/TestDatabaseSafetyGuardTest.php phpunit.xml .github/workflows/ci.yml tests/Feature/Patient/concurrent_chart_worker.php
docker rm -f dentra-s0-mysql
docker network rm dentra-s0
```
Restoration from scratch bundle:
```bash
git bundle verify ~/.gemini/antigravity-ide/brain/5958595e-550b-406c-8834-5db8099300f4/scratch/clinic-s1-01.1-*.bundle
```
