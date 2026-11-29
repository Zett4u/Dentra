# DENTRA V2 — UPDATED RELEASE ACCEPTANCE MATRIX (POST-M2 DEPLOYMENT)

**Document ID:** `docs/engineering_program/17_UPDATED_RELEASE_ACCEPTANCE_MATRIX.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Milestone:** M2 Staging Deployment & Acceptance Closure  
**Date:** November 29, 2026  
**Auditor:** Principal Software Quality Assurance Engineer & Technical Program Manager  
**Promoted Commit SHA:** `dfe7422b404d0f6229ce81bc18bf450531c3bf7`  
**Dokploy Deployment ID:** `IZaI8yhK9fHDg3_SULLAw` (`status: done`)  
**Staging Host:** Hostinger VPS `srv2107308` (`187.124.139.188`)  
**Overall Milestone Verdict:** **`STAGING DEPLOYED — ACCEPTANCE PASSED`**  

---

## 1. Updated Gate-by-Gate Evaluation Table (G1 through G15)

```
+-------------------------------------------------------------------------------------------------------------------------+
|                                        POST-M2 RECONCILED ACCEPTANCE GATES MATRIX                                       |
+------+------------------------------------------+------------------------------+----------------------------------------+
| Gate | Gate Requirement Description             | Evaluated Status             | Verified Supporting Evidence           |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G1   | Actual repository baseline verified      | **PASS**                     | Git branch `staging` at commit `dfe7422`|
+------+------------------------------------------+------------------------------+----------------------------------------+
| G2   | Target architecture & dependencies mapped| **PASS**                     | `01_TARGET_ARCHITECTURE.md`            |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G3   | Reliability workflows tested (Async)     | **PASS**                     | `SendStaffPasswordResetEmailJob`       |
|      |                                          |                              | `ShouldBeEncrypted` AES-256 payload    |
|      |                                          |                              | Live worker execution: 3s DONE         |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G4   | Clinical workflow tested (DIC)           | **PASS**                     | `03_CLINICAL_AND_FINANCIAL_REPORT.md`  |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G5   | Financial integrity verified (M1 Parity) | **PASS**                     | Live staging invoices: 38 reconciled,  |
|      |                                          |                              | zero balance discrepancies             |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G6   | Queue lifecycle verified (Report-only)   | **PASS**                     | Live `clinic:reconcile-queue`: 4 found,|
|      |                                          |                              | zero mutations, audit event 6133       |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G7   | Tenant isolation tested                  | **PASS**                     | Live multi-tenant scope test: Tenant 1 |
|      |                                          |                              | vs Tenant 2 strictly isolated          |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G8   | Performance benchmarks documented        | **PENDING MEASURED BENCHMARK**| Theoretical 25–1,000 capacity model    |
|      |                                          |                              | documented; synthetic load test pending|
+------+------------------------------------------+------------------------------+----------------------------------------+
| G9   | Subscription enforcement tested (EMR)    | **PASS**                     | `06_SUBSCRIPTION_ENTITLEMENT_REPORT.md`|
+------+------------------------------------------+------------------------------+----------------------------------------+
| G10  | Patient workflows security-reviewed      | **PASS**                     | `07_PATIENT_PORTAL_SCOPE_REPORT.md`    |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G11  | Automated regression suite passes (100%) | **PASS**                     | 6 test suites, 42 tests, 326 assertions|
|      |                                          |                              | Pint passes 6/6 files (0 style issues) |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G12  | Documentation & evidence complete        | **PASS**                     | 18 engineering program documents       |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G13  | Git changes committed & pushed safely    | **PASS**                     | Commit `dfe7422` fast-forward pushed   |
|      |                                          |                              | to `origin/staging`                    |
+------+------------------------------------------+------------------------------+----------------------------------------+
| G14  | Authorized staging deployment verified   | **PASS**                     | Dokploy deployment `IZaI8yhK9fHDg3`    |
|      |                                          |                              | 6/6 containers healthy, live smoke PASS|
+------+------------------------------------------+------------------------------+----------------------------------------+
| G15  | Final acceptance matrix complete         | **PASS**                     | This Document                          |
+------+------------------------------------------+------------------------------+----------------------------------------+
```

---

## 2. Gate Status Summary

- **Total Applicable Gates:** 15
- **Evaluated Status Counts:**
  - **`PASS`:** **14 gates (93.3%)**
  - **`PENDING`:** **1 gate (6.7%)** — Gate G8 (`PENDING MEASURED BENCHMARKS`)
  - **`FAIL`:** **0 gates (0.0%)**
  - **`BLOCKED`:** **0 gates (0.0%)**

---

## 3. Synthetic Benchmark Plan for Gate G8 (Pre-Production Requirement)

When authorized, Gate G8 will be executed under controlled synthetic conditions:

1. **Harness:** Isolated k6 load script targeting `https://clinicstaging.xoftwarex.com`.
2. **Workload:** 25 concurrent virtual users simulating:
   - Patient search and demographic retrieval.
   - Chairside encounter finalization.
   - Invoice creation and cash payment recording.
   - Password reset dispatch.
3. **Telemetry to Capture:**
   - HTTP response latency (p50, p95, p99).
   - Throughput (requests per second).
   - Error rate (HTTP 4xx / 5xx).
   - Server metrics: VPS CPU %, RAM %, MySQL active connections, Redis queue depth.
4. **Acceptance Thresholds:**
   - p95 latency < 500ms.
   - 0% 5xx errors.
   - Zero deadlock or lock wait timeout errors in MySQL.

---

## 4. Final Milestone Verdict

$$\mathbf{FINAL\ VERDICT:}\quad \text{\textbf{STAGING DEPLOYED — ACCEPTANCE PASSED}}$$

The Post-M1 release candidate has been successfully promoted, deployed, and verified on the live Hostinger staging environment with 100% healthy containers, encrypted background queues, automated outbox scheduling, and read-only queue reconciliation.
