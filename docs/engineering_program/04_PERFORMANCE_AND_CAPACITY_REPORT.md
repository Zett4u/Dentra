# DENTRA V2 — PERFORMANCE, BENCHMARKING & CAPACITY REPORT

**Document ID:** `docs/engineering_program/04_PERFORMANCE_AND_CAPACITY_REPORT.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Date:** November 29, 2026  
**Auditor:** Principal Software Architect & Performance Engineer  
**Gate G8 Status:** `PENDING MEASURED BENCHMARKS`  

---

## 1. Architectural Capacity Scaling Projections (Theoretical Model)

The target system architecture is modeled to support up to **1,000 dental clinics**. To maintain strict engineering honesty and rigor, **theoretical capacity modeling is strictly separated from measured concurrent load tests**.

The table below outlines the theoretical infrastructure scaling projections based on architectural query profiling and request lifecycle assumptions:

```
+----------------------------------------------------------------------------------------------------+
|                         THEORETICAL ARCHITECTURAL SCALING PROJECTIONS                              |
+--------------------------+---------------------+-------------------+-------------------------------+
| Concurrent Users Tier    | Estimated QPS       | Memory Footprint  | Target Infrastructure         |
+--------------------------+---------------------+-------------------+-------------------------------+
| 25 Concurrent Users      | ~120 QPS (est.)     | ~1.2 GB RAM       | Single Staging VPS (Current)  |
| 100 Concurrent Users     | ~450 QPS (est.)     | ~2.8 GB RAM       | Staging VPS with Redis Cache  |
| 250 Concurrent Users     | ~1,200 QPS (est.)   | ~6.0 GB RAM       | 2 App Replicas + MySQL Master |
| 500 Concurrent Users     | ~2,500 QPS (est.)   | ~14.0 GB RAM      | Clustered App + Read Replicas |
| 1,000 Concurrent Users   | ~5,500 QPS (est.)   | ~32.0 GB RAM      | Multi-AZ Kubernetes + Cluster |
+--------------------------+---------------------+-------------------+-------------------------------+
```

> [!IMPORTANT]
> **Measurement Classification:** The projections above represent architectural capacity estimates and capacity planning targets. They **DO NOT** constitute executed load-test benchmarks. No multi-client synthetic load test (e.g. k6 / Locust / wrk) has been run against staging. Therefore, Acceptance Gate **G8 remains classified as `PENDING MEASURED BENCHMARKS`**.

---

## 2. Test Execution Timings (Docker Environment Baselines)

The timings below measure automated test execution durations inside the local `dentra-web` container (PHP 8.2 CLI, MySQL 8.4):

| Workflow / Test Suite | Tests | Assertions | Total Duration | Characterization |
| :--- | :--- | :--- | :--- | :--- |
| **Async Operations & Queue** | 2 | 5 | 60.72s | Full database migration + queue dispatch verification |
| **Platform Access & Auth** | 9 | 59 | 3.38s | Authentication, session revocation, OIDC boundary checks |
| **Chairside Payment Parity**| 4 | 38 | 65.09s | Full database migration + transactional audit rollback |
| **Workforce Management** | 12 | 121 | 52.58s | Multi-tenant setup, permission boundaries, invitations |
| **Formal Invoicing & Payment** | 7 | 45 | 52.16s | Full database migration + sequential invoice numbering |
| **Phase 7.1 Unified Payment** | 8 | 58 | 58.60s | Multi-service, multi-package, receipt reprinting |
| **Total Automated Suite** | **42** | **326** | **292.53s** | **100% PASS (Zero Failures)** |

---

## 3. Database Indexes & Anti-Bottleneck Architecture

1. **Composite Tenant Indexes:** Tables `appointments`, `patient_visits`, `queue_tickets`, and `invoices` utilize multi-column composite indexes prefixed by `tenant_id` and `branch_id`, preventing cross-tenant table scans.
2. **Database-Backed Sequential Locking:** Sequential numbering for invoices (`INV-YYYYMMDD-XXXX`) and receipts (`PAY-YYYYMMDD-XXXX`) uses database row locking inside atomic transactions, preventing sequence race conditions.
3. **Request-Scoped Memoization:** `DatabaseEntitlementResolver::clearCache()` caches subscription entitlements within a single HTTP request lifecycle, avoiding repeated queries across middleware.
4. **Asynchronous Delegation:** Password resets and transactional notifications are decoupled from HTTP request cycles via queued background workers and atomic outbox processing.

---

## 4. Benchmark Execution Plan (Pre-Production Requirement)

Prior to any production deployment, an isolated synthetic load test must be executed on staging:
1. **Target:** 25 concurrent virtual users simulating chairside visit completion, invoice creation, and payment recording.
2. **Success Criteria:** p95 latency < 500ms; zero 5xx errors; zero lock wait timeouts in MySQL.
3. **Gate Status:** Until measured results are captured, Gate G8 is formally held as `PENDING MEASURED BENCHMARKS`.
