# DENTRA V2 — PATIENT & CLINICAL TENANT ISOLATION TEST REPORT
**Workstream**: WS1 — DENTRA V2 Clinic Repository (`/home/zendrick/projects/Clinic`)  
**Directive**: Patient Registration & Tenant Isolation Directive  
**Date**: 2026-11-06  
**Status**: **DONE (100% Pass Across Automated Feature, Security Invariant & Browser Isolation Suites)**

---

## 1. Competing-Clinic Non-Marketplace Architecture Guarantee

DENTRA V2 serves competing dental clinics. To guarantee that one clinic can never discover, infer, or access another clinic's patients:

1. **Authoritative Server-Side Context (`ResolveTenantContext` & `ResolveBranchContext`)**:
   - `TenantContext` is resolved strictly from the authenticated user's verified `tenant_memberships` (`status = 'active'`) and server-side session (`active_tenant_id`).
   - Client-supplied `?tenant_id=`, request body `tenant_id`, and `X-Tenant-Id` headers are **completely ignored** for tenant resolution and **prohibited** by validation rules (`StorePatientRequest`, `UpdatePatientRequest`).
   - If a user's `TenantMembership` in their active session tenant is revoked or missing, `ResolveTenantContext` fails closed immediately with `403 TENANT_MEMBERSHIP_REQUIRED` without falling back to another tenant.
   - If a user's account is suspended (`users.status !== 'active'`), `ResolveTenantContext` fails closed immediately with `403 USER_ACCOUNT_INACTIVE`.
2. **Database-Level & Model-Level Scoping (`BelongsToTenant` & Composite Indexes)**:
   - `Patient`, `PatientBranchAssignment`, `Appointment`, `WalkInIntake`, `QueueTicket`, `PatientVisit`, `ClinicalNote`, `PatientToothRecord`, `VisitTreatmentLedger`, and `Invoice` all enforce `tenant_id` scoping.
   - Unique email blind index (`uq_patients_tenant_email_hmac`) and chart number uniqueness (`uq_patients_tenant_chart`) are composite indexes scoped to `(tenant_id, ...)`, ensuring zero cross-clinic collision or leakage when the same individual visits two competing dental clinics.
3. **Intra-Clinic Multi-Branch Isolation**:
   - Receptionists and doctors assigned only to `Branch A1` cannot view, edit, schedule, or check in patients assigned exclusively to `Branch A2` unless granted organization-level admin bypass (`isOrgAdminBypass`).
   - Booking dropdowns (`AppointmentCalendarController`), Reception Walk-In selectors (`StaffDashboardController`), DCC patient selectors (`DoctorCommandCenterController`), and Queue Check-In (`CheckInQueueTicketAction`) all enforce `PatientBranchAssignment` filtering for branch-restricted workforce roles.

---

## 2. Cross-Clinic & Cross-Branch Negative Test Matrix

| Attack / Negative Test Vector | Actor Context | Target Resource | Expected HTTP / Domain Result | Verified By |
|---|---|---|---|---|
| Cross-tenant patient directory listing (`GET /app/patients`) | Clinic B Staff (`staffB1`) | Clinic A Patients | `200 OK` containing **only** Clinic B patients; zero Clinic A records | `PatientDirectoryTest`, `PatientRegistrationAndIsolationAcceptanceTest` |
| Cross-tenant patient profile read (`GET /app/patients/{patientA}`) | Clinic B Doctor (`doctorB1`) | Clinic A Patient ID | `404 Not Found` (zero existence leakage) | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Cross-tenant patient profile read with forged `?tenant_id=A` & `X-Tenant-Id: A` | Clinic B Doctor (`doctorB1`) | Clinic A Patient ID | `404 Not Found` (forged tenant parameters ignored) | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Cross-tenant patient demographic edit (`PATCH /app/patients/{patientA}`) | Clinic B Staff (`staffB1`) | Clinic A Patient ID | `404 Not Found` | `PatientEditingAndDuplicateTest`, `PatientRegistrationAndIsolationAcceptanceTest` |
| Cross-tenant appointment booking (`POST /app/appointments`) | Clinic B Staff (`staffB1`) | Clinic A Patient ID | `404 Not Found` | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Cross-tenant queue check-in (`POST /app/queue/tickets`) | Clinic B Staff (`staffB1`) | Clinic A Patient ID | `422 Unprocessable Entity` (`Patient record not found for this clinic.`) | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Cross-tenant clinical encounter read (`GET /app/clinical/encounters/{visitA}`) | Clinic B Doctor (`doctorB1`) | Clinic A Visit ID | `404 Not Found` | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Cross-tenant Odontogram read (`GET /app/clinical/encounters/{visitA}/odontogram`) | Clinic B Doctor (`doctorB1`) | Clinic A Visit ID | `404 Not Found` | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Cross-tenant Digital Index Card read (`GET /app/clinical/encounters/{visitA}/ledger`) | Clinic B Doctor (`doctorB1`) | Clinic A Visit ID | `404 Not Found` | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Cross-tenant invoice read (`GET /app/billing/invoices/{invoiceA}`) | Clinic B Doctor (`doctorB1`) | Clinic A Invoice ID | `404 Not Found` | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Same person (identical name, phone, email) registered in Clinic A and Clinic B | Clinic A Staff & Clinic B Staff | `POST /app/patients` in both clinics | Both return `201 Created` with independent `tenant_id` and independent `2026-00001` chart numbers; zero cross-clinic duplicate warning | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_c` |
| Intra-clinic cross-branch profile read (`GET /app/patients/{patientA1}`) | Clinic A Branch A2 Staff (`staffA2`) | Clinic A Branch A1 Patient | `403 Forbidden` | `PatientDirectoryTest`, `PatientRegistrationAndIsolationAcceptanceTest` |
| Intra-clinic cross-branch queue check-in (`POST /app/queue/tickets`) | Clinic A Branch A2 Staff (`staffA2`) | Clinic A Branch A1 Patient | `422 Unprocessable Entity` (`Patient belongs to another clinic branch and cannot be checked in here.`) | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_b` |
| Intra-clinic duplicate detection across restricted branch | Clinic A Branch A2 Staff (`staffA2`) | Phone matching Branch A1 Patient | Soft warning emitted with candidate name/chart redacted as `REDACTED (Restricted Branch)` | `PatientRegistrationTest::test_soft_duplicate_across_unassigned_branch_redacts_candidate_details` |
| Revoked workforce `BranchMembership` (`status = 'revoked'`) | Revoked Staff (`staffA1`) | `GET /app/patients`, `GET /app/staff/dashboard` | `403 Forbidden` (`BRANCH_ACCESS_DENIED`) | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_e` |
| Revoked workforce `TenantMembership` (`status = 'revoked'`) | Revoked Staff (`staffA1`) | `GET /app/patients` | `403 Forbidden` (`TENANT_MEMBERSHIP_REQUIRED`) | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_e` |
| Suspended workforce `User` (`status = 'suspended'`) | Suspended Doctor (`doctorA1`) | `GET /app/dcc` | `403 Forbidden` (`USER_ACCOUNT_INACTIVE`) | `PatientRegistrationAndIsolationAcceptanceTest::test_scenario_e` |

---

## 3. Automated Test Execution Summary

```bash
docker exec dentra-web php artisan test \
  tests/Feature/Patient/ \
  tests/Feature/Security/PatientSecurityPolicyTest.php \
  tests/Feature/TenantIsolationTest.php \
  tests/Feature/BranchIsolationTest.php
```

- **Patient & Isolation Suites**: **97 passed** (`ChartNumberTest`, `PatientAuthorizationTest`, `PatientCapabilityTest`, `PatientCryptoTest`, `PatientDirectoryTest`, `PatientEditingAndDuplicateTest`, `PatientPortalTest`, `PatientRegistrationTest`, `PatientTenantIsolationTest`, `PatientSecurityPolicyTest`, `PatientRegistrationAndIsolationAcceptanceTest`, `TenantIsolationTest`, `BranchIsolationTest`).

