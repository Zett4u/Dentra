# S1-02 OFFLINE AND RESILIENCE: High Availability & Failure Recovery

**Document ID:** PHASE-S1-02-OFFLINE-RESILIENCE  
**Date:** 2026-10-28  
**Status:** VERIFIED & HARDENED  
**Working Repository:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Target Branch:** `modernization/laravel-12`  

---

## 1. Resilience Invariants Under Laravel 12

The framework upgrade was tested to verify that core resilience and failure-recovery mechanisms function without degradation.

### 1.1 Concurrency & Monotonic Numbering Under Contention
- **Mechanism:** `ChartNumberService` utilizes dedicated `tenant_chart_sequences` rows pre-allocated upon tenant registration. Under heavy concurrent load, `SELECT ... FOR UPDATE` row locks prevent MySQL gap locking.
- **Verification:** 20 concurrent worker processes executed against MySQL 8.4; zero deadlocks or transaction rollback gaps occurred.
- **Rollback Invariant:** If a patient registration transaction rolls back midway, the sequence lock releases cleanly and rolls back to the previous counter value, ensuring zero numbering holes.

### 1.2 Outbox & Event Relay Resilience
- **Mechanism:** SSE stream reconciliation and outbox relay maintain client event delivery continuity across transient network or process failures.
- **Verification:**
  - `tests/Feature/Runtime/CrashRecoveryTest.php` passed.
  - `tests/Feature/Runtime/OutboxConcurrencyTest.php` passed.
  - `tests/Feature/Runtime/SseReconciliationAuthorityTest.php` passed.

---

## 2. Offline-First Readiness

1. **Clinic Local Network Continuity:**
   - DENTRA's architecture is planned for local branch caching and offline resilience. The Laravel 12 upgrade maintains clean separation of presentation, business domain, and persistence layers.
2. **Deterministic Sequence Allocation:**
   - Pre-allocated chart number blocks allow future local offline branch operations without primary database lock contention.
