# DENTRA V2 — S1-03 Controlled Merge, Post-Merge Verification and Legacy-First Handoff: Test Report

**Phase Document ID:** `PHASE-S1-03-MERGE-TEST-REPORT`  
**Date:** 2026-10-29  
**Author:** QA Lead, Laravel Release Engineer, Application Security Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Target Branch:** `sprint0/audit-and-foundation`  
**Pre-Merge Base Commit:** `4e2770f`  
**Feature Branch HEAD Merged:** `8b692ad` (`feature/s1-03-clinic-capabilities`)  
**Merge Commit Executed & Tested:** `6339dd8` (`6339dd8b7ebd5d82e70b15b2d67f9606aad803ed`)  
**Runtime Environment:** `dentra-s0-php82` (`PHP 8.2.35`, `Laravel 12.70.2`, `PHPUnit 11.5.56`, `symfony/mime v7.4.22`, `symfony/polyfill-mbstring v1.43.3`)  
**Database & Cache Harness:** Disposable MySQL 8.4 (`dentra-s0-mysql`, database `clinic_v2_testing`, non-root user `dentra_tester`) & Disposable Redis 7 (`dentra-s0-redis`)  

---

## 1. Post-Merge Verification Battery Results on Merged HEAD (`6339dd8`)

| Verification Check / Suite | Command Executed | Scope / Count | Execution Time | Exit Code | Status |
|---|---|---|---|---|---|
| **Composer Manifest Validation** | `composer validate --no-check-all --strict` | `composer.json` & `composer.lock` | < 1.0s | **`0`** | **PASS (`./composer.json is valid`)** |
| **Composer Security Audit** | `composer audit` | All locked packages (`symfony/mime v7.4.22`) | ~1.5s | **`0`** | **PASS (`0` security advisories)** |
| **Full PHPUnit Regression Suite** | `php vendor/bin/phpunit` | **210 tests, 963 assertions** | `42.898s` | **`0`** | **PASS (100% — 0 failures, 0 errors)** |
| **Complete S1-03 Authorization Security Suite** | `php vendor/bin/phpunit tests/Feature/Security/ClinicRoleAndCapabilityTest.php` | **34 tests, 232 assertions** | `32.019s` | **`0`** | **PASS (100%)** |
| **Combined Security, Patient Policy, Tenant/Branch Isolation, & Resolver Suites** | `php vendor/bin/phpunit tests/Feature/Security/ tests/Feature/Patient/ tests/Feature/TenantIsolationTest.php tests/Feature/BranchIsolationTest.php tests/Feature/CapabilityResolverTest.php` | **122 tests, 605 assertions** | `37.584s` | **`0`** | **PASS (100%)** |
| **Route Registration Check** | `php artisan route:list` | **16 routes** | ~1.2s | **`0`** | **PASS (`Showing [16] routes`)** |
| **Pint Code Style on Changed PHP Files** | `php vendor/bin/pint --test <19_changed_files>` | **19 files, 0 style issues** | ~2.1s | **`0`** | **PASS (`0` issues)** |
| **Pint Code Style Full Repository (Reported Separately)** | `php vendor/bin/pint --test` | **244 files, 66 pre-existing legacy style issues** | ~6.4s | **`1`** | **DOCUMENTED BASELINE (Improved from 73 in S1-02 and 70 in S1-03 to 66; 0 new violations)** |
| **Remote GitHub Actions CI** | N/A (Local merge only; no remote push authorized) | N/A | N/A | N/A | **NOT VERIFIED** |

---

## 2. Historical Milestone Progression Matrix

| Milestone / Gate | Branch | Commit | Total Tests | Total Assertions | S1-03 Security Suite (`ClinicRoleAndCapabilityTest`) | Composer Advisories | Full-Repo Pre-Existing Pint Issues | Status |
|---|---|---|---|---|---|---|---|---|
| **S1-01.1 CI & DB Guard** | `sprint0/audit-and-foundation` | `03cc66b` | 176 | 731 | 0 / 0 | 5 (Laravel 11) | 73 | PASS |
| **S1-02 Laravel 12.70.2 Merge** | `sprint0/audit-and-foundation` | `4e2770f` | 176 | 731 | 0 / 0 | 0 | 73 | PASS |
| **S1-03 Initial Implementation** *(Historical Docs)* | `feature/s1-03-clinic-capabilities` | `76b3b79` | **190** | **846** | **14 / 115** | 0 (at run time) | 70 | PASS |
| **S1-03.1 Security Audit & Hardening** | `feature/s1-03-clinic-capabilities` | `9b5dce1` | **207** | **939** | **31 / 208** | 1 (`CVE-2026-45070`) | 66 | CONDITIONAL PASS |
| **S1-03.2 Final Security Closure** | `feature/s1-03-clinic-capabilities` | `8b692ad` | **210** | **963** | **34 / 232** | **0 (`v7.4.22`)** | 66 | PASS |
| **S1-03 Controlled Merge into Baseline** | **`sprint0/audit-and-foundation`** | **`6339dd8`** | **210** | **963** | **34 / 232** | **0 (`v7.4.22`)** | **66 (-7 vs S1-02)** | **PASS** |

---

## 3. Verified Security & Authorization Coverage on Merged HEAD (`6339dd8`)

All 34 tests (`232` assertions) in [`tests/Feature/Security/ClinicRoleAndCapabilityTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Security/ClinicRoleAndCapabilityTest.php) passed on the merged HEAD:
1. **Tenant & Branch Isolation (4 tests):** Cross-tenant denial, same-branch vs cross-branch access for doctors/staff, unassigned staff & null `BranchContext` denial, and forged `X-Tenant-ID` / `X-Branch-Id` HTTP header immunity.
2. **Role & Capability Boundaries (7 tests):** Verified dentist clinical access vs reception denial, reception operational access, unapproved reception capabilities (`xrays.view`, `xrays.upload`, `billing.void_invoice`) blocked (`G0-05` / `D-05`), clinic admin denied clinical records & blocked from org-admin branch bypass on `/api/documents/download`, and platform admin (`system`) denied all clinical/patient records.
3. **Dentist Credentialing Invariants (7 tests):** Unverified/suspended/revoked profile denial, expired credential (`expires_at`) fail-closed denial, self-verification blocked (`DENTIST_CANNOT_SELF_VERIFY`), reception verification blocked (`UNAUTHORIZED_CREDENTIALER`), platform-admin verification blocked (`PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST`), cross-tenant verification blocked, and mass-assignment / direct model mutation blocked (`UNAUTHORIZED_CREDENTIAL_MUTATION`).
4. **Patient, Guardian, & OIDC Identity Boundaries (4 tests):** Patient self-view vs cross-patient denial, guardian delegation scope enforcement (`read_profile` vs `read_appointments`) and expiry/revocation fail-closed behavior, OIDC claim non-elevation, and patient portal segregation from staff SSO (`PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO`).
5. **Versioned Cache, Bulk Updates, Rolled-Back Transactions, Redis, & Outages (12 tests):** Eloquent invalidation hooks across all 10 models + `PatientPortalService::unlinkUser()`, first-increment `tv1_uv1` collision fix, `database` and `redis` driver cross-process invalidation, query-builder bulk updates bypassing Eloquent events, rolled-back `DB::transaction` non-persistence, concurrent authorization/revocation consistency, and fail-closed cache outage handling.
