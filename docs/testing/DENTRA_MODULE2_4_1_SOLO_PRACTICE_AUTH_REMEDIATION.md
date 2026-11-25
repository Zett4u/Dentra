# DENTRA V2 — Module 2.4.1 Solo-Practice Authorization Remediation

**Document ID:** `docs/testing/DENTRA_MODULE2_4_1_SOLO_PRACTICE_AUTH_REMEDIATION.md`
**Phase:** Module 2.4.1 — Priority 1
**Date:** `2026-11-25`
**Status:** **RESOLVED AND LOCALLY VERIFIED (OPTION A — TEST FIXTURES ALIGNED TO APPROVED POLICY)**

---

## 1. Root Cause Analysis

`Tests\Feature\Workforce\FlexibleOperationsModeAndAllInOneDoctorTest` exhibited 3 failures (`lines 223, 376, 617`):

1. **`lines 223 & 376` (`$resolver->can($doctor, 'queue.manage')` returned `false`):**
   - `createSoloClinicFixture()` (`lines 44-56`) seeded the synthetic clinic with `'plan_code' => 'dentra_starter'` and quota-only `'entitlements'`.
   - Commit `45c9916` enforced Starter vs. Pro commercial tier gates in [`TenantEffectiveAccess.php:95-97`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Models/TenantEffectiveAccess.php#L95-L97) (denying `emr`, `clinic_billing`, `billing`, `queue` on Starter plans) and [`CapabilityResolverService.php:541-545`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php#L541-L545) (requiring `queue` or `emr` feature for `queue.*`).
   - Because All-in-One Solo Practice clinical/queue/billing workflows (`queue.manage`, `visits.open`, `clinical_records.write`, `billing.write`) require a Pro subscription, the application entitlement boundary was working **as designed** and the pre-`45c9916` test fixture was outdated.
2. **`line 617` (Receptionist `POST /app/queue/call-next` returned `403` instead of `200`):**
   - Commit `32cb574` intentionally hardened [`QueueTicketController.php:78-83`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/QueueTicketController.php#L78-L83):
     `// In All-in-One (Solo Practice) mode, standing requirements are waived for authorized clinicians/admins (never for staff/patients)` — restricting chair-call standing waivers to `['org_owner', 'admin', 'branch_admin', 'doctor']` and blocking `staff` / `receptionist` (`403 UNVERIFIED_DENTIST`), consistent with [`CapabilityResolverService.php:343,410,769`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php#L343).
   - Meanwhile, the older test `test_solo_practice_mode_allows_receptionist_or_admin_to_call_next_without_verified_standing` (from `e8baf85`) still asserted that a `staff` receptionist could invoke `/app/queue/call-next`.

---

## 2. Role & Security Matrix Preserved

| Role | Team-Based Mode | Solo-Practice Mode | Security Invariant Preserved |
|---|---|---|---|
| **Verified Doctor** | Full clinical (own chair) + delegated | All-in-One operational + clinical (`Pro`) | Branch + Tenant isolation preserved |
| **Unverified Doctor** | **Blocked (`403`)** from DCC & clinical writes | Clinical/chair permitted on Pro clinic | Team-based verification strictly preserved |
| **Staff / Receptionist** | Reception/Billing only (`403` chair call/clinical) | **Blocked (`403`)** from chair-call (`call-next`) & clinical writes | `"never for staff/patients"` preserved |
| **Org Owner / Admin** | Governance + operational (`403` clinical) | Admin/Owner solo operational + clinical override | Cross-tenant bypass still blocked on non-solo clinical |

---

## 3. Affected Files & Correction Applied

- **No production authorization files altered** (zero weakening of `QueueTicketController` or `CapabilityResolverService`).
- Updated [`tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php):
  - Updated `createSoloClinicFixture()` (`lines 46-55`) from `dentra_starter` to `'plan_code' => 'clinic-pro'` with Pro entitlements (`['appointments', 'patients', 'emr', 'clinic_billing', 'queue', ...]`).
  - Updated line `563+` (`test_solo_practice_mode_allows_admin_without_verified_standing_and_denies_staff_from_calling_next`) to explicitly assert **both**: `$receptionist` (`staff`) is **denied (`403`)** and ticket remains `'waiting'`, while `$owner` (`org_owner`) without a verified `DentistProfile` succeeds (`200`) and claims the patient.

---

## 4. Verification & Evidence

- **Exact Command:** `docker exec dentra-web php artisan test tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php ...` (`task-64259`)
- **Result:** **`8 passed (8)`** (`0` failed), exit code `0`.
- **Remaining Risks:** None locally; full `php artisan test` re-verification tracked in `DENTRA_MODULE2_4_1_FULL_REGRESSION_REPORT.md`.
