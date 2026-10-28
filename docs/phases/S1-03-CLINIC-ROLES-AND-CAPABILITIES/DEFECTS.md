# S1-03 DEFECTS: Clinic Role and Capability Foundation

**Document ID:** PHASE-S1-03-DEFECTS  
**Date:** 2026-10-28  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Working Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f`  

---

## 1. Defect Log & Remediation Register

| Defect ID | Severity | Component | Summary | Remediation / Resolution | Status |
|---|---|---|---|---|---|
| **S1-03-D01** | High | `CapabilityResolverService` | `clinical_records.read` previously authorized `admin` in `ROLE_PERMISSIONS:73`, violating confidential clinical records isolation. | Removed `admin` from `clinical_records.read` in `ROLE_PERMISSIONS`. Clinic administrators are now strictly denied access to clinical records, notes, odontograms, and radiographs. | **RESOLVED** |
| **S1-03-D02** | High | `CapabilityResolverService` | Clinical capabilities were previously executable by any user with role string `doctor` without requiring verified licensure or practice credentials. | Introduced L4 practice profile check: all `CLINICAL_CAPABILITIES` require an active, verified `DentistProfile` (`isVerifiedDentist($tenantId)`). Unverified, suspended, or revoked profiles immediately fail closed. | **RESOLVED** |
| **S1-03-D03** | Medium | `CapabilityResolverService` | `authorizeResource` fell through and returned `true` for patient-scoped resources when `user_id` was `null` due to `isset()` check on unset/null properties. | Hardened check: explicitly require `isset($resource->user_id) && (int) $resource->user_id === (int) $user->id`. If `user_id` is null or does not match, return `false`. | **RESOLVED** |
| **S1-03-D04** | High | `CapabilityResolverService` | Querying `PatientBranchAssignment` and `PatientPortalDelegation` within capability resolution invoked `TenantScope` when `TenantContext::set()` was not called globally. | Added `withoutGlobalScopes()` to internal relationship queries while explicitly filtering by `tenant_id` to guarantee fail-closed evaluation regardless of caller invocation mode. | **RESOLVED** |
| **S1-03-D05** | Medium | `CapabilityResolverService` | No cache invalidation mechanism existed to evict resolved capabilities upon role revocation, profile suspension, or subscription status changes. | Implemented versioned cache keys (`cap_u_ver:{$userId}`, `cap_t_ver:{$tenantId}`) and added `invalidateUser()`, `invalidateTenant()`, and `clearCache()`. | **RESOLVED** |
| **G0-05** | Medium | Governance / Architecture | 5-Role DENTRA model was previously unverified and not implemented in code. Tenant memberships held only generic roles. | Formally resolved via S1-03: Layered 6-tier architecture implemented and verified across Platform Admin, Clinic Admin, Dentist, Reception/Billing, and Patient/Guardian. | **RESOLVED** |
| **G0-02** | High | Subscription Authority | Webhook controller allows direct subscription state mutations without Xoftware source verification. | Deferred to Stage 2 per project roadmap. In S1-03, verified that webhook mutations cannot grant clinical capabilities or bypass verified dentist credentialing. | **OPEN (Deferred Stage 2)** |
| **D-05** | Low | Clinical Approval | Sensitive field visibility, reception X-ray upload/view, and front-desk invoice voiding remain unconfirmed by clinic governance. | Safely bounded: voiding invoices and viewing/uploading X-rays are denied by default for reception staff until explicit clinic sign-off. | **OPEN (Awaiting Clinic Sign-Off)** |

---

## 2. Archive Manifest & Sensitive File Disclosure

During pre-implementation verification, the backup archive manifests were inspected:
- File `database/local.sql` (40KB legacy database dump) was flagged in Sprint 0.
- Manifest confirmed to contain legacy schema structure and sample data.
- **Handling:** File was left intact without extracting, viewing, or publishing sensitive contents. Flagged for owner-approved remediation. Zero secrets or real patient records were accessed or committed.
