# DENTRA V2 — S1-03 Controlled Merge, Post-Merge Verification and Legacy-First Handoff: Offline, Cache, and Resilience

**Phase Document ID:** `PHASE-S1-03-MERGE-OFFLINE-AND-RESILIENCE`  
**Date:** 2026-10-29  
**Author:** Principal Software Architect, DevSecOps Lead  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Merged Branch:** `sprint0/audit-and-foundation` (`6339dd8`)  

---

## 1. Merged Capability Cache & Revocation Architecture

On merged `sprint0/audit-and-foundation` (`6339dd8`), [`CapabilityResolverService`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php) enforces four resilience layers:

1. **Atomic Version Counter Initialization & Increment (`incrementVersionKeyNow`):**
   - Uses `Cache::add($key, 2, 86400 * 30)` when a version key (`cap_t_ver:{tenantId}` or `cap_u_ver:{userId}`) is absent, advancing immediately from default version `1` to `2` across `array`, `database`, and `redis` stores, and `Cache::increment($key)` on subsequent mutations.
2. **Transaction-Rollback Isolation (`DB::afterCommit` & `DB::transactionLevel`):**
   - `incrementVersionKey()` registers a `DB::afterCommit()` callback whenever `DB::transactionLevel() > 0`, and `computeStandingFingerprint()` includes `txLevel` and live database standing so uncommitted or rolled-back transactions never leave elevated capabilities in cache.
3. **Query-Builder Bulk-Update Resilience (`computeStandingFingerprint`):**
   - Appends `_sf{$standingHash}` to `user_caps:t{tenantId}_u{userId}_b{branchId}:tv{tVer}_uv{uVer}_sf{standingHash}`, ensuring raw query-builder updates on `users`, `tenants`, `tenant_memberships`, `branches`, `branch_memberships`, `dentist_profiles`, or `tenant_subscriptions` invalidate stale cached capabilities immediately even when Eloquent model events are bypassed.
4. **Fail-Closed Outage Handling:**
   - If the cache store throws any `\Throwable`, `resolveCapabilities()` catches the exception and forces all 12 `CLINICAL_CAPABILITIES` and all 28 `WRITE_CAPABILITIES` to `false`.

---

## 2. Authorization Performance Checkpoint (Section 6)

- `computeStandingFingerprint()` performs targeted scalar lookups on primary/indexed keys during `resolveCapabilities()`.
- These checks operate strictly as a cache-key freshness guard and **never** weaken or bypass `CapabilityResolverService::can()`, `TenantContext`, `BranchContext`, or `PatientPolicy`.
- No sub-millisecond performance claims are made in the absence of dedicated load benchmarks, and no premature optimization sprint is opened. Any future caching optimization must retain immediate bulk-update revocation, transaction-rollback safety, and fail-closed outage behavior.
