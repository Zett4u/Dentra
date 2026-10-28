# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Offline and Resilience

**Phase Document ID:** `PHASE-S1-03.1-OFFLINE-AND-RESILIENCE`  
**Date:** 2026-10-28  
**Author:** Principal Software Architect, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Local Database Autonomy & Standalone Operation

DENTRA V2's authorization architecture is designed for local clinic resilience:
1. **Zero External Latency on Evaluation:** Role, capability, and credential evaluations execute entirely against local MySQL tables (`tenant_memberships`, `branch_memberships`, `dentist_profiles`, `patient_portal_delegations`).
2. **Disconnected Clinical Operations:** If the external identity provider (Xoftware X) or Cloudflare edge is unreachable, established clinic sessions continue operating locally without degradation.
3. **Fail-Closed Default:** If a local database connection is interrupted, the system denies all clinical access (`fail-closed`), preventing unauthorized operations during failure modes.

---

## 2. Capability Cache Architecture & Driver Independence

To satisfy high-performance throughput without compromising instant revocations:
- **Cache Key Design:**
  ```
  user_caps:t{tenantId}_u{userId}_b{branchId}:tv{tenantVersion}_uv{userVersion}
  ```
- **Driver Agnostic:** Uses integer version counters (`cap_t_ver:{tenantId}` and `cap_u_ver:{userId}`) incremented via `Cache::increment()`.
  - Works seamlessly across `array` (testing), `file`, `redis`, and `memcached`.
  - Does not rely on cache tags (which are unsupported on file and database drivers).
- **Eviction Triggers:**
  - Automated Eloquent model lifecycle hooks on `DentistProfile`, `TenantMembership`, `BranchMembership`, `PatientPortalDelegation`, and `TenantSubscription` increment version counters immediately upon write, instantly invalidating stale capability sets across all worker nodes.
