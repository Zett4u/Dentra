# S1-03 OFFLINE & RESILIENCE: Clinic Role and Capability Foundation

**Document ID:** PHASE-S1-03-OFFLINE-AND-RESILIENCE  
**Date:** 2026-10-28  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Working Branch:** `feature/s1-03-clinic-capabilities`  
**Base Commit:** `4e2770f`  

---

## 1. Resilience Architecture & High-Performance Decision Caching

The DENTRA V2 capability resolution engine evaluates a complex multi-factor authorization equation (Identity + Tenant Standing + Branch Scope + Practice Profile + Role Permissions + Resource Ownership + Subscription State).

To maintain sub-millisecond request throughput without sacrificing security:

```
[Incoming Request]
       │
       ▼
[Check Local Versioned Cache]
  Key: user_caps:t{tenantId}_u{userId}_b{branchId}:tv{tVer}_uv{uVer}
       │
       ├─► (Cache Hit)  ──► Return Resolved Permitted Capabilities (O(1))
       │
       └─► (Cache Miss) ──► Execute 7-Factor Equation
                              │
                              ├── Verify Database Active Tenant Membership
                              ├── Verify Database Verified Dentist Profile (L4)
                              ├── Evaluate Local Branch Scope & Invariants
                              └── Cache Decision (TTL: 300s)
```

### 1. Zero External Dependency (Local Autonomy)
The capability resolver operates entirely within the local DENTRA database. It does not issue network calls to Xoftware X, external IdPs, or remote verification services during request evaluation. If an external connection drops, local clinic operations continue uninterrupted.

### 2. Deterministic Cache Invalidation Without Driver Lock-In
Rather than relying on Redis cache tags (which fail on standard database, file, or array cache stores), DENTRA V2 implements integer versioning:
- User-level cache version: `cap_u_ver:{$userId}`
- Tenant-level cache version: `cap_t_ver:{$tenantId}`

When a clinic administrator revokes a staff membership, suspends a dentist's profile, or changes branch assignments:
1. `CapabilityResolverService::invalidateUser($userId)` increments `cap_u_ver:{$userId}`.
2. The user's cached capabilities are instantly bypassed on the next request.
3. When subscription or clinic-wide policies change, `invalidateTenant($tenantId)` instantly evicts cached decisions for all users within that tenant.

### 3. Fail-Closed Invariants Under Fault Conditions
- **Missing or Closed Context:** If tenant context cannot be verified or is closed, operations immediately fail closed (return `false`).
- **Database Connection Failure:** Unhandled connection errors fail closed; no fallback grant is ever permitted.
- **Cache Eviction Guarantee:** If cache storage is wiped or flushed, the system safely re-computes standing directly from database state without granting unearned capabilities.
