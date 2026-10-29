# DENTRA V2 — S1-03.1 / S1-03.2 Security Review, Corrections and Merge Readiness: Offline and Resilience

**Phase Document ID:** `PHASE-S1-03.1-OFFLINE-AND-RESILIENCE`  
**Date:** 2026-10-29  
**Author:** Principal Laravel Architect, Multi-Tenant SaaS Architect  
**Working Repository:** `/home/zendrick/projects/Clinic`  
**Feature Branch:** `feature/s1-03-clinic-capabilities`  

---

## 1. Versioned Capability Cache, Standing Fingerprint, & Cross-Worker Behavior

- **Cache Key Format (S1-03.2):**
  `user_caps:t{tenantId}_u{userId}_b{branchId}:tv{tenantVersion}_uv{userVersion}_sf{standingHash}`
- **Atomic Version Counter Increment (`incrementVersionKey` & `incrementVersionKeyNow`):**
  - Default version when absent is `1`.
  - On first invalidation, `Cache::add($key, 2, 86400 * 30)` atomically initializes the version counter at `2` (preventing the `tv1_uv1` first-increment collision on `ArrayStore`/`RedisStore` and creating the row on `DatabaseStore`).
  - Subsequent invalidations invoke `Cache::increment($key)` (with `Cache::put` fallback).
  - When `DB::transactionLevel() > 0`, `incrementVersionKey()` increments immediately AND registers a `DB::afterCommit()` callback to increment again upon transaction commit.
- **Authoritative Standing Fingerprint (`computeStandingFingerprint`):**
  - Computes a 16-hex-char SHA-256 digest of the caller's live database standing across `users`, `tenants`, `tenant_memberships`, `branches`, `branch_memberships`, `user->isVerifiedDentist($tenantId)`, `entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()`, and `DB::transactionLevel()`.
  - Guarantees that **query-builder bulk updates** (which bypass Eloquent `saved`/`deleted` events) and **uncommitted / rolled-back database transactions** immediately miss any stale cache key and re-evaluate live authorization rules.
- **Verified Cache Drivers & Multi-Process Consistency:**
  - Verified on `array`, `database` (MySQL 8.4 `cache` table shared across independent application processes), and versioned TTL (`300` seconds) / Redis connectivity in `ClinicRoleAndCapabilityTest`.
  - Policy checks (`PatientPolicy`, `BranchPolicy`, `/api/documents/download`, `/api/navigation`) call `CapabilityResolver::can()` directly, evaluating live against MySQL without reading cached capability maps.
  - Even when `resolveCapabilities()` hits cache, it re-verifies live `$user->isVerifiedDentist($tenantId)` for all 12 `CLINICAL_CAPABILITIES`.

---

## 2. Fail-Closed Behavior During Cache Outages

- If the cache store throws any `\Throwable` during `resolveCapabilities()` (e.g., Redis timeout or cache table outage), [`CapabilityResolverService::resolveCapabilities()`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php) catches the failure and **fails closed (`false`) for all `CLINICAL_CAPABILITIES` and `WRITE_CAPABILITIES`**, while allowing non-clinical read-only checks to evaluate live against the database.
- Verified in `ClinicRoleAndCapabilityTest::test_cache_outage_fails_closed_for_high_risk_clinical_and_write_capabilities`.
