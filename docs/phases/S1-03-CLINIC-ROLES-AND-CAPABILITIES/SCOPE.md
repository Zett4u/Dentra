# S1-03 SCOPE: Clinic Role and Capability Foundation

**Document ID:** PHASE-S1-03-SCOPE  
**Date:** 2026-10-28  
**Phase Target:** Stage 1, Ticket S1-03  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Working Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f` (Post-Merge S1-02 Modernization on `sprint0/audit-and-foundation`)  

---

## 1. Ticket Objective & Authorization

Implement a bounded, layered role and capability authorization foundation for DENTRA V2, adhering strictly to multi-tenant practice boundaries, clinical confidentiality safeguards, and identity tier segregation.

The implementation strictly rejects flat five-value role enums and enforces the separation of concerns across:
1. **Platform System Administration:** Infrastructure and operational maintenance; strictly denied default access to patient clinical records.
2. **Clinic Administration (`org_owner`, `admin`):** Practice configuration, staff management, branch setup, operational reporting; strictly denied access to private clinical notes, odontograms, and radiographs.
3. **Dentist (`doctor`):** Clinical capabilities attached to a verified local dentist practice profile (`dentist_profiles`) and authorized branch relationship.
4. **Reception & Billing Staff (`staff`):** Patient intake, appointments, check-in, queue, and cashiering; denied access to confidential clinical records and radiographs by default.
5. **Patient Portal & Guardian (`patient`):** Segregated DENTRA-local portal identity, own-record scope, and explicit, revocable guardian delegations.

---

## 2. In-Scope Deliverables

1. **Schema & Migration:**
   - Create migration `2026_01_01_000034_create_dentist_profiles_table.php` establishing local practice credentialing fields (`tenant_id`, `user_id`, `license_number`, `verification_status`, `specialization`, `can_prescribe`, `can_supervise`, `verified_at`, `verified_by_user_id`, `status`).
2. **Eloquent Domain Models:**
   - Create `app/Models/DentistProfile.php` with verification lifecycle helpers (`isVerified`, `verify`, `revoke`, `suspend`).
   - Extend `app/Models/User.php` with `dentistProfiles()`, `getDentistProfile(int $tenantId)`, and `isVerifiedDentist(int $tenantId)` helper methods.
3. **Capability Resolution Hardening:**
   - Update `app/Domains/Subscription/Contracts/CapabilityResolver.php` with cache invalidation methods (`invalidateUser`, `invalidateTenant`, `clearCache`).
   - Enhance `app/Domains/Subscription/Services/CapabilityResolverService.php`:
     - Remove `admin` from `clinical_records.read`.
     - Introduce explicit clinical capabilities: `clinical_notes.read`, `clinical_notes.write`, `odontogram.read`, `odontogram.write`, `xrays.view`, `xrays.upload`, `treatment_plans.create`, `treatment_plans.approve`.
     - Introduce reception least-privilege boundaries: `billing.write`, `billing.process_payment`, `clinical_records.read_limited`; block `billing.void_invoice` and `xrays.*` pending clinic confirmation.
     - Enforce platform administrator isolation: `$user->role === 'system'` denied all clinical and patient data.
     - Enforce dentist credentialing: all clinical capabilities require an active, verified `DentistProfile`.
     - Enforce branch membership and patient branch assignment matching for doctors and receptionists.
     - Implement deterministic capability caching and versioned invalidation.
4. **Policy Hardening:**
   - Extend `app/Policies/PatientPolicy.php` with clinical gates: `viewClinicalRecords`, `writeClinicalRecords`, `viewOdontogram`, `writeOdontogram`, `viewXrays`, `uploadXrays`.
5. **Automated Verification:**
   - Develop dedicated feature suite `tests/Feature/Security/ClinicRoleAndCapabilityTest.php` covering positive and negative authorization matrices.
   - Execute full regression test suite (190 tests) against disposable MySQL 8.4 container with dedicated non-root test credentials (`dentra_tester`).
   - Verify zero Composer vulnerability advisories and Pint formatting compliance on all changed files.
6. **Documentation & Traceability:**
   - Update `docs/architecture/ROLE-AND-CAPABILITY-MATRIX.md`.
   - Provide complete 10-file documentation package in `docs/phases/S1-03-CLINIC-ROLES-AND-CAPABILITIES/`.

---

## 3. Out-of-Scope & Prohibited Actions

- **Reference Repositories:** No changes to Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`) or Xoftware X (`/home/zendrick/projects/Xoftware_X`). Both remain strictly read-only.
- **Frontend Frameworks:** No React, Inertia, or frontend UI scaffolding in this ticket.
- **Unapproved Workflows:** Do not build appointments, queue engines, odontogram canvases, payment gateways, or Smile Studio.
- **Live Xoftware Integrations:** No live network calls or OIDC server cutover.
- **Subscription Authority:** No modification to subscription mutation authority; G0-02 remains open and deferred to Stage 2.
- **Dependency Changes:** No new third-party packages or composer modifications.
- **Production Action:** No pushing to remote repositories or production deployments.
