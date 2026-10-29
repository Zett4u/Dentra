# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Scope

**Phase Document ID:** `PHASE-S1-03.1-SCOPE`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Application Security Engineer, Multi-Tenant SaaS Architect, QA Lead, Clinical Privacy Engineering Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f` (`sprint0/audit-and-foundation`)  
**Target Ticket:** S1-03.1 (Security Review, Corrections and Merge Readiness)  

---

## 1. Executive Mission

Ticket **S1-03.1** performs a bounded, adversarial security review and targeted defect remediation on the multi-tenant role and capability foundation introduced in S1-03 (`76b3b79`).

The audit and corrections span eight technical and governance domains:
1. **Source Preservation & Backup Manifest Security Audit:** Verifying branch/commit identity and inspecting backup archive manifests (`.tgz` and `.bundle` checkpoints) without extracting or displaying sensitive file contents. Identifying unredacted `.env`, `database/local.sql`, `database/database.sqlite`, and `storage/logs/laravel.log` files included in prior checkpoints and producing a verified clean `0600` checkpoint.
2. **Dentist Credentialing Security Hardening:** Enforcing non-bypassable domain invariants on [`DentistProfile`](file:///home/zendrick/projects/Clinic/app/Models/DentistProfile.php) (preventing self-verification, reception verification, platform-admin verification, cross-tenant credentialing, mass-assignment tampering, unauthorized direct model attribute updates, missing license numbers, and expired credentials via `expires_at`).
3. **Capability Cache & Revocation Consistency:** Eliminating the first-increment version collision (`tv1_uv1` / `DatabaseStore` missing-key bug), wiring automatic cache invalidation across all 10 authorization-relevant write paths (`User`, `Tenant`, `Branch`, `TenantMembership`, `BranchMembership`, `DentistProfile`, `PatientBranchAssignment`, `Patient`, `PatientPortalDelegation`, `TenantSubscription`, plus `PatientPortalService::unlinkUser()`), and enforcing fail-closed behavior for high-risk clinical and write capabilities during cache outages or cross-worker revocations.
4. **Six-Layer Authorization Verification (L1–L6):** Hardening `CapabilityResolverService`, `ExternalIdentityService`, and `/api/documents/download` so that unassigned staff and null `BranchContext` calls cannot bypass patient branch isolation, `withoutGlobalScopes()` queries explicitly bind `tenant_id`, guardian delegations enforce `read_profile`/`full_portal` scope, patient portal users are barred from staff SSO (`PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO`), subscription entitlements never replace clinical authorization, and organization administrators cannot use branch bypasses to download confidential clinical media.
5. **Role & Capability Matrix Correction:** Updating [`ROLE-AND-CAPABILITY-MATRIX.md`](file:///home/zendrick/projects/Clinic/docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md) with all six distinct statuses (`IMPLEMENTED`, `UNIT/INTEGRATION TESTED`, `END-TO-END VERIFIED`, `PROPOSED`, `CLINIC APPROVAL PENDING`, `BLOCKED`) so future clinical workflows (odontogram, billing, visits, treatment plans, S1-06 patient registry) are not misrepresented as fully implemented.
6. **Clinical Governance Separation (`G0-05` vs. `D-05`):** Separating technical fail-closed enforcement (`G0-05`) from open clinic governance decisions (`D-05` for reception X-ray handling, reception invoice voiding, and clinic licensure verification SOP).
7. **Privacy & Legal Qualification:** Documenting `clinical_records.read_limited` (allergies and medical alerts) as Sensitive Personal Information (SPI) under Philippine RA 10173, recording the 7-year retention period in `DataRetentionService.php` as an unconfirmed engineering policy pending legal confirmation, treating HIPAA and ISO/IEC 27001 as engineering references only, and keeping the legacy-data exposure assessment open.
8. **Regression & End-to-End Verification:** Executing 31 security/authorization tests and the full 207-test PHPUnit suite against a disposable MySQL 8.4 container (`dentra-s0-mysql`) with dedicated non-root credentials (`dentra_tester`).

---

## 2. In-Scope Files Modified in S1-03 / S1-03.1

- [`database/migrations/2026_01_01_000034_create_dentist_profiles_table.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_01_01_000034_create_dentist_profiles_table.php)
- [`app/Models/DentistProfile.php`](file:///home/zendrick/projects/Clinic/app/Models/DentistProfile.php)
- [`app/Models/User.php`](file:///home/zendrick/projects/Clinic/app/Models/User.php)
- [`app/Models/Tenant.php`](file:///home/zendrick/projects/Clinic/app/Models/Tenant.php)
- [`app/Models/Branch.php`](file:///home/zendrick/projects/Clinic/app/Models/Branch.php)
- [`app/Models/TenantMembership.php`](file:///home/zendrick/projects/Clinic/app/Models/TenantMembership.php)
- [`app/Models/BranchMembership.php`](file:///home/zendrick/projects/Clinic/app/Models/BranchMembership.php)
- [`app/Models/Patient.php`](file:///home/zendrick/projects/Clinic/app/Models/Patient.php)
- [`app/Models/PatientBranchAssignment.php`](file:///home/zendrick/projects/Clinic/app/Models/PatientBranchAssignment.php)
- [`app/Models/PatientPortalDelegation.php`](file:///home/zendrick/projects/Clinic/app/Models/PatientPortalDelegation.php)
- [`app/Models/TenantSubscription.php`](file:///home/zendrick/projects/Clinic/app/Models/TenantSubscription.php)
- [`app/Domains/Subscription/Contracts/CapabilityResolver.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Contracts/CapabilityResolver.php)
- [`app/Domains/Subscription/Services/CapabilityResolverService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php)
- [`app/Domains/Patient/Services/PatientPortalService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Patient/Services/PatientPortalService.php)
- [`app/Domains/Identity/Services/ExternalIdentityService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Identity/Services/ExternalIdentityService.php)
- [`app/Policies/PatientPolicy.php`](file:///home/zendrick/projects/Clinic/app/Policies/PatientPolicy.php)
- [`routes/api.php`](file:///home/zendrick/projects/Clinic/routes/api.php)
- [`tests/Feature/CapabilityResolverTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/CapabilityResolverTest.php)
- [`tests/Feature/Security/ClinicRoleAndCapabilityTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Security/ClinicRoleAndCapabilityTest.php)
- [`docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md`](file:///home/zendrick/projects/Clinic/docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md)

---

## 3. Explicit Out-of-Scope Boundaries

- **Reference Repositories (Strictly Read-Only):** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) and Xoftware X (`/home/zendrick/projects/Xoftware_X`) were not modified.
- **No Unreviewed Dependencies or Framework Upgrades:** `composer.json` and `composer.lock` were preserved untouched.
- **No New Clinical Workflow Implementation:** Patient Registry (S1-06), Odontogram, Visits, Treatment Plans, and Billing workflows were not implemented.
- **No Automated Merge, Push, or Deletion:** Backup archives were not automatically deleted, and `feature/s1-03-clinic-capabilities` has not been merged or pushed.
