# DENTRA V2 — S1-03.1 / S1-03.2 Security Review, Corrections and Merge Readiness: Scope

**Phase Document ID:** `PHASE-S1-03.1-SCOPE`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Application Security Engineer, DevSecOps Lead, QA Lead, Clinical Privacy Engineering Reviewer  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f` (`sprint0/audit-and-foundation`)  
**Milestone Lineage:** S1-03 (`76b3b79`, 190 tests / 846 assertions) → S1-03.1 (`9b5dce1`, 207 tests / 939 assertions) → S1-03.2 Final Security Closure (210 tests / 963 assertions)  

---

## 1. Executive Mission

Tickets **S1-03.1** and **S1-03.2** perform a bounded, adversarial security review, targeted defect remediation, upstream dependency closure, and backup archive containment on the multi-tenant role and capability foundation introduced in S1-03 (`76b3b79`).

The audit and closure span nine technical and governance domains:
1. **Source Preservation & Backup Manifest Containment:** Verifying branch/commit identity (`76b3b79` → `9b5dce1` → S1-03.2 HEAD), inspecting backup archive manifests (`tar -ztvf`) without reading or extracting sensitive file contents, restricting permissions (`chmod 700` on scratch directories and `chmod 600` on `worktree-backup-pre-sprint0.tgz` and all `.tgz`/`.bundle` checkpoints), and producing sanitized `0600` checkpoints (`pre-s1-03.1-audit-worktree-sanitized-20261029.tgz` and `pre-s1-03.2-worktree-sanitized-20261029.tgz`).
2. **Upstream Symfony MIME Advisory Remediation (`CVE-2026-45070`):** Performing an owner-authorized targeted update of `symfony/mime` (`v7.4.19 -> v7.4.22`) and `symfony/polyfill-mbstring` (`v1.43.0 -> v1.43.3`) on the Symfony 7.4 / Laravel 12.70.2 branch, achieving **0 Composer security advisories**.
3. **Dentist Credentialing Security Hardening:** Enforcing non-bypassable domain invariants on [`DentistProfile`](file:///home/zendrick/projects/Clinic/app/Models/DentistProfile.php) (preventing self-verification, reception verification, platform-admin verification, cross-tenant credentialing, mass-assignment tampering, unauthorized direct model attribute updates, missing license numbers, and expired credentials via `expires_at`).
4. **Capability Cache, Bulk-Update, & Transaction Rollback Integrity:**
   - Eliminating the first-increment version collision (`tv1_uv1` / `DatabaseStore` missing-key bug) via `incrementVersionKeyNow()`.
   - Wiring automatic `saved` and `deleted` invalidation hooks across all 10 authorization-relevant models (`User`, `Tenant`, `Branch`, `TenantMembership`, `BranchMembership`, `DentistProfile`, `PatientBranchAssignment`, `Patient`, `PatientPortalDelegation`, `TenantSubscription`) plus `PatientPortalService::unlinkUser()`.
   - Computing an authoritative live database standing fingerprint (`computeStandingFingerprint()`) and registering `DB::afterCommit()` version increments so **query-builder bulk updates** (bypassing Eloquent events) and **uncommitted / rolled-back database transactions** never serve stale or uncommitted privileges.
   - Enforcing fail-closed behavior for all `CLINICAL_CAPABILITIES` and `WRITE_CAPABILITIES` during cache outages.
5. **Six-Layer Authorization Verification (L1–L6):** Hardening `CapabilityResolverService`, `ExternalIdentityService`, and `/api/documents/download` so that unassigned staff and null `BranchContext` calls cannot bypass patient branch isolation, `withoutGlobalScopes()` queries explicitly bind `tenant_id`, guardian delegations enforce `read_profile`/`full_portal` scope, patient portal users are barred from staff SSO (`PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO`), subscription entitlements never replace clinical authorization, and organization administrators cannot use branch bypasses to download confidential clinical media.
6. **Role & Capability Matrix Correction:** Updating [`ROLE-AND-CAPABILITY-MATRIX.md`](file:///home/zendrick/projects/Clinic/docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md) with all six distinct statuses (`IMPLEMENTED`, `UNIT/INTEGRATION TESTED`, `END-TO-END VERIFIED`, `PROPOSED`, `CLINIC APPROVAL PENDING`, `BLOCKED`).
7. **Clinical Governance Separation (`G0-05` vs. `D-05`):** Separating technical fail-closed enforcement (`G0-05`) from open clinic governance decisions (`D-05` for reception X-ray handling, reception invoice voiding, and clinic licensure verification SOP).
8. **Privacy & Legal Qualification:** Documenting `clinical_records.read_limited` (allergies and medical alerts) as Sensitive Personal Information (SPI) under Philippine RA 10173, recording the 7-year retention period in `DataRetentionService.php` as an unconfirmed engineering policy pending legal confirmation, treating HIPAA and ISO/IEC 27001 as engineering references only, and keeping the legacy-data exposure assessment open.
9. **Regression & End-to-End Verification:** Executing 34 dedicated security/authorization tests (`232` assertions) and the full `210`-test PHPUnit suite (`963` assertions) against a disposable MySQL 8.4 container (`dentra-s0-mysql`) with dedicated non-root credentials (`dentra_tester`) and disposable Redis 7 (`dentra-s0-redis`).

---

## 2. In-Scope Files Modified Across S1-03 / S1-03.1 / S1-03.2

- [`composer.lock`](file:///home/zendrick/projects/Clinic/composer.lock) (targeted S1-03.2 security patch: `symfony/mime v7.4.19 -> v7.4.22`, `symfony/polyfill-mbstring v1.43.0 -> v1.43.3`)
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
- **No Unrelated Framework Upgrades:** Laravel remains on `12.70.2` (no upgrade to Laravel 13); Xoftware subscription webhooks remain untouched.
- **Historical S1-03 Evidence Preserved:** `docs/phases/S1-03-CLINIC-ROLES-AND-CAPABILITIES/` was not overwritten.
- **No Automated Merge, Push, or Deletion:** Backup archives were contained via `chmod` (`0600`/`0700`) and not automatically deleted; `feature/s1-03-clinic-capabilities` has not been merged or pushed.
