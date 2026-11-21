# Quality Control: Test Execution Results
**Module:** Unified Workforce Management Console  
**Workspace:** WS1 — DENTRA V2  
**Date:** 2026-11-21

---

## 1. Automated Test Suites Summary

| Test Suite | Environment | Tests | Status | Assertions | Duration |
|---|---|---|---|---|---|
| `UnifiedWorkforceManagementTest.php` | PHPUnit / Docker (`dentra-web`) | 6 | **PASS** | 37 | 17.45s |
| `BranchSourceOfTruthTest.php` | PHPUnit / Docker (`dentra-web`) | 5 | **PASS** | 98 | 17.80s |
| `ClinicAdminConsolidationAndTimezoneTest.php` | PHPUnit / Docker (`dentra-web`) | 4 | **PASS** | 42 | 0.54s |
| `ClinicAdminModularDashboardTest.php` | PHPUnit / Docker (`dentra-web`) | 6 | **PASS** | 120 | 1.55s |
| `ClinicOnboardingAndBrandingTest.php` | PHPUnit / Docker (`dentra-web`) | 14 | **PASS** | 180 | 0.44s |
| `OperationsModeAndSubscriptionPortabilityTest.php` | PHPUnit / Docker (`dentra-web`) | 7 | **PASS** | 218 | 0.53s |
| **Total Admin Feature Tests** | **PHPUnit** | **42** | **PASS** | **695** | **21.31s** |
| `ClinicWorkforceManagementTest.php` | PHPUnit / Docker (`dentra-web`) | 12 | **PASS** | 102 | 17.90s |
| `FlexibleOperationsModeAndAllInOneDoctorTest.php` | PHPUnit / Docker (`dentra-web`) | 7 | **PASS** | 65 | 0.66s |
| **Total Workforce Feature Tests** | **PHPUnit** | **19** | **PASS** | **167** | **18.56s** |
| `UnifiedWorkforceManagement.test.tsx` | Vitest / jsdom | 5 | **PASS** | 22 | 1.63s |
| `AdminDashboard.test.tsx` | Vitest / jsdom | 6 | **PASS** | 45 | 1.73s |
| `ClinicAdminConsolidation.test.tsx` | Vitest / jsdom | 6 | **PASS** | 38 | 1.69s |

---

## 2. Key Test Cases Verified
1. **Unified Workforce Navigation & Layout:**
   - 1 single sidebar item `admin-workforce` (`Workforce Management`, `/app/admin/workforce`) replaces legacy separate items.
   - 5 tabs correctly render: Staff Directory, Doctor Profiles & Verification, Workforce Schedules, Invitations Queue, Branch Assignment Matrix.
2. **Receptionist Shift Scheduling:**
   - Successfully persists 7-day schedule for non-doctor staff members into `dentist_schedules`.
   - Modals automatically hide doctor-only fields for receptionists.
3. **Doctor Credentials & PRC Lifecycle:**
   - Submission of credentials strictly guarded: non-doctors rejected with 403.
   - Verification by admin sets `verification_status = 'verified'` and enables prescribing rights.
   - Revocation sets `verification_status = 'revoked'` and immediately invalidates capabilities.
4. **Read-Only Subscription Safeguards:**
   - Mutation actions (invite, edit, schedule, verify, suspend) disabled in expired read-only mode.
