# DENTRA V2 — S1-03.1 Security Review, Corrections and Merge Readiness: Offline and Resilience

**Phase Document ID:** `PHASE-S1-03.1-OFFLINE-AND-RESILIENCE`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Multi-Tenant SaaS Architect  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Versioned Capability Cache & Cross-Worker Behavior

- **Cache Key Format:**
  `user_caps:t{tenantId}_u{userId}_b{branchId}:tv{tenantVersion}_uv{userVersion}`
- **Atomic Version Counter Increment (`incrementVersionKey`):**
  - Default version when absent is `1`.
  - On first invalidation, `Cache::add($key, 2, 86400 * 30)` atomically initializes the version counter at `2` (preventing the `tv1_uv1` first-increment collision on `ArrayStore`/`RedisStore` and creating the row on `DatabaseStore`).
  - Subsequent invalidations invoke `Cache::increment($key)` (with `Cache::put` fallback).
- **Verified Cache Drivers & Multi-Process Consistency:**
  - Verified on `array` and `database` (MySQL 8.4 `cache` table shared across independent application processes).
  - **Cross-Worker Revocation Guarantee:** Where workers share a centralized `database` or `redis` cache store, incrementing `cap_u_ver:{userId}` or `cap_t_ver:{tenantId}` immediately invalidates prior capability keys across all workers.
  - **Defense-in-Depth for Non-Shared Cache Drivers or Unannounced DB Revocations:**
    - Policy checks (`PatientPolicy`, `BranchPolicy`, `/api/documents/download`, `/api/navigation`) call `CapabilityResolver::can()` directly, which evaluates live against MySQL without reading cached capability maps.
    - Even when `resolveCapabilities()` is called and hits cache, it re-verifies live `$user->isVerifiedDentist($tenantId)` for all 12 `CLINICAL_CAPABILITIES`, ensuring suspended, revoked, or expired credentials fail closed immediately across workers.

---

## 2. Fail-Closed Behavior During Cache Outages

- If the cache store throws any `\Throwable` during `resolveCapabilities()` (e.g., Redis timeout or cache table outage), [`CapabilityResolverService::resolveCapabilities()`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php) catches the failure and **fails closed (`false`) for all `CLINICAL_CAPABILITIES` and `WRITE_CAPABILITIES`**, while allowing non-clinical read-only checks to evaluate live against the database.
- Verified in `ClinicRoleAndCapabilityTest::test_cache_outage_fails_closed_for_high_risk_clinical_and_write_capabilities`.
