# S1-03 SECURITY & PRIVACY: Clinic Role and Capability Foundation

**Document ID:** PHASE-S1-03-SECURITY-AND-PRIVACY  
**Date:** 2026-10-28  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Working Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f`  

---

## 1. Security Architecture & Boundary Analysis

### 1. Multi-Tenant Isolation
- Tenant context is strictly enforced at all layers.
- Resource authorization validates that every queried resource belongs to the caller's active tenant (`$resource->tenant_id === $tenantCtx->getTenantId()`).
- Cross-tenant requests are unconditionally denied (tested in `test_cross_tenant_access_is_strictly_denied`).

### 2. Multi-Branch Isolation
- Branch isolation restricts staff and dentists to their assigned branches (`branch_memberships`).
- Cross-branch access to patient records assigned to a different branch is denied unless the caller holds an explicit membership in the target branch or an authorized organization administrator bypass (`isOrgAdminBypass`).

### 3. Separation of Concerns (Operator vs. Clinic vs. Clinical)
- **Operator Plane:** Users with role `system` operate on infrastructure and migrations only. Platform administrators have zero routine access to clinical records, notes, odontograms, radiographs, or patient profiles (tested in `test_platform_administrator_is_strictly_denied_all_clinical_and_patient_records`).
- **Clinic Administration Plane:** Clinic owners and administrators manage business operations, staff onboarding, branch configuration, service fees, and billing adjustments. They are systematically blocked from reading or altering confidential clinical records, dentist SOAP notes, odontograms, or radiographs (tested in `test_clinic_administrator_has_operational_powers_but_denied_clinical_records`).
- **Clinical Practice Plane:** Reserved strictly for dentists who hold both an active tenant membership and an active, verified `DentistProfile`.

### 4. Credentialing & Practice Profile Verification (L4)
- A role string `'doctor'` in `tenant_memberships` does not grant clinical authority.
- The authorization engine verifies that the dentist has an active practice profile in `dentist_profiles` with `verification_status === 'verified'` and `status === 'active'`.
- Unverified, suspended, or revoked profiles immediately lose clinical capabilities.

### 5. Front-Desk Least-Privilege & Default Denials
- Reception staff are authorized for patient intake, scheduling, waiting queue management, cashiering, and non-confidential medical safety alerts (`clinical_records.read_limited`).
- Sensitive and unapproved capabilities are denied by default:
  - `billing.void_invoice`: Denied to reception (clinic confirmation pending).
  - `xrays.view` & `xrays.upload`: Denied to reception (clinic confirmation pending).

### 6. External Identity Elevation Immunity
- Central OIDC claims, external identity provider roles, or client-supplied assertion headers cannot grant clinical standing or elevate roles in DENTRA.
- DENTRA resolves authorization solely against verified local database records (`tenant_memberships`, `branch_memberships`, `dentist_profiles`).

### 7. Patient Portal & Guardian Privacy
- Local patient accounts (`patient`) are scoped strictly to own records.
- Cross-patient record access returns 403 / denied.
- Guardian access is permitted strictly via active, unexpired, non-revoked `PatientPortalDelegation` records. If expired or revoked, access immediately terminates.

---

## 2. Privacy Compliance & Data Protection

| Standard / Law | Control Implemented in S1-03 | Verification |
|---|---|---|
| **RA 10173 (Data Privacy Act of 2012)** | Role-based least privilege: clinic administrators and platform operators cannot access sensitive clinical and health data without medical necessity. | Automated negative tests verify denial of clinical records to admin and platform roles. |
| **HIPAA Security Rule (45 CFR § 164.312)** | Minimum necessary standard; clinical notes and radiographs restricted exclusively to treating dental practitioners. | Verified in `test_verified_dentist_has_clinical_capabilities_while_reception_is_denied`. |
| **ISO 27001:2022 (A.8.2 / A.8.3)** | Privileged access management: platform administrators cannot access tenant customer health information. | Verified in `test_platform_administrator_is_strictly_denied_all_clinical_and_patient_records`. |
| **Fail-Closed Default** | Any unverified credential, expired delegation, revoked profile, or unconfirmed permission defaults to immediate access denial. | Automated negative tests confirm 100% fail-closed behavior across all scenarios. |
