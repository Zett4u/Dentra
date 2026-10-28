# S1-01.1 SECURITY AND PRIVACY: Assessment & Controls

**Document ID:** GATE-S1-01.1-SEC-PRIV  
**Date:** 2026-10-28  
**Status:** AUDITED  

---

## 1. Test Database Safety & Isolation Controls

The database safety architecture was significantly strengthened in S1-01.1:

1. **Strict Positive Host Allowlist:**
   - Denylists alone cannot protect against arbitrary private IP or unpredicted domain bindings.
   - The test harness now only connects to explicitly allowlisted test hosts: `127.0.0.1`, `localhost`, `::1`, `mysql`, `dentra-s0-mysql`.
   - Dynamic extension is permitted solely via the explicit environment variable `TEST_DB_ALLOWED_HOSTS`.
2. **Dedicated Credential Restriction:**
   - Any database user containing administrative or production terms (`prod`, `production`, `live`, `clinic_admin`, `master`, `admin`, `db_owner`) fails closed immediately.
   - Tests must run under dedicated test user accounts or local container root.
3. **Live Over-the-Wire PDO Verification:**
   - Configuration-only checks can be circumvented by runtime proxying or environment variable misconfiguration.
   - The method `TestCase::verifyConnectedDatabaseInstance()` queries the live database over the connection via `SELECT DATABASE() AS current_db, CURRENT_USER() AS connected_user`.
   - Before any destructive action (migration, refresh, rollback), the live connected database is verified to end strictly in `_testing` or `_test`. Mismatches abort instantly with a `RuntimeException`.
4. **Sub-process & Worker Inheritance:**
   - Child processes spawned during concurrent testing (`concurrent_chart_worker.php`) invoke `TestCase::enforceSafeTestDatabase()` before opening database transactions.

---

## 2. Privacy & Patient Data Safeguards

1. **Legacy V1 Containment:**
   - `ProjectClinic - Copy` remains strictly read-only.
   - No SQL dumps or data tables (`database/*.sql`) were imported, modified, or scanned with context output during this phase.
2. **G0-09 Incident Sanitization:**
   - All discussion and assessment of previous data output during Gate 0 are maintained within the restricted document `docs/security/LEGACY-DATA-EXPOSURE-ASSESSMENT.md`.
   - Zero patient records, names, or diagnosis snippets have been recorded in gate documents or Git logs.
3. **No Patient Information in Test Suites:**
   - All tests run against synthetic mock fixtures. No real clinical records or identifiable patient data exist in V2 test factories.
