# S1-02 MERGE AND VERIFICATION: OFFLINE AND RESILIENCE

**Document ID:** PHASE-S1-02-MERGE-OFFLINE-RESILIENCE  
**Date:** 2026-10-28  
**Status:** VERIFIED & HARDENED  
**Working Repository:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Target Branch:** `sprint0/audit-and-foundation`  

---

## 1. Concurrency Invariants on Integrated Foundation

The post-merge test run confirmed that high-contention database concurrency invariants hold under Laravel 12 on the integrated foundation branch:
1. **Pre-allocated Sequence Blocks:** Tenant chart sequences avoid gap locks by updating existing rows via row-level locks (`SELECT ... FOR UPDATE`).
2. **20-Worker Concurrency Pass:** 20 concurrent child CLI worker processes executed simultaneously on `clinic_v2_testing`, producing 20 unique, strictly monotonic numbers without deadlocks or timeouts.
3. **Transaction Rollback Invariant:** Rolling back an uncommitted patient registration transaction cleanly rolls back the chart number sequence counter, preventing sequence gaps.

---

## 2. Event Relay & Stream Reconciliation

- **SSE Outbox Pattern:** Outbox table relay resilience verified via `tests/Feature/Runtime/OutboxConcurrencyTest.php`.
- **Stream Reconnection:** Event re-delivery and cursor reconciliation verified via `tests/Feature/Runtime/SseReconciliationAuthorityTest.php`.
- **Crash Recovery:** Job worker transaction rollbacks verified via `tests/Feature/Runtime/CrashRecoveryTest.php`.
