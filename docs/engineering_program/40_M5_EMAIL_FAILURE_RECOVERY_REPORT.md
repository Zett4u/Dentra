# M5 — Email Failure Modes, Resilience & Automated Recovery Report

**Project:** DENTRA V2  
**Milestone:** M5 — Universal Email Delivery Recovery, End-to-End Verification & Staging Certification  
**Author:** Backend Reliability Engineer & DevOps Lead  
**Audit Date:** November 29, 2026  
**Status:** COMPLETED & VERIFIED  

---

## 1. Executive Summary

This report documents the failure mode analysis, resilience testing, and automated recovery mechanisms across the DENTRA V2 email delivery pipeline. Every operational failure scenario has a defined automated mitigation and recovery path.

---

## 2. Failure Mode & Recovery Matrix

| Failure Mode | Trigger Scenario | System Behavior & Mitigation | Recovery Path |
|--------------|------------------|------------------------------|---------------|
| **FM-01: Worker Crash / OOM** | Docker container terminates while processing a job. | The job is not acknowledged in Redis. When the 5-minute lease (`lease_expires_at`) expires, the delivery record becomes eligible for re-evaluation. | Queue worker restart or scheduler reconciles delivery. |
| **FM-02: Transient SMTP Outage** | External SMTP server (`mail5009.site4now.net`) times out or returns 421. | Worker catches `Throwable`, updates `status => 'failed_retryable'`, increments `attempt_count`, and releases the job back to Redis with exponential backoff. | Automated retry on attempts 2 and 3; recovers as soon as network connectivity is restored. |
| **FM-03: Permanent SMTP Rejection** | Downstream mailer rejects invalid address with 550 or max attempts (3) exceeded. | Worker catches terminal failure, sets `status => 'failed_terminal'`, `delivery_outcome => 'confirmed_failed'`, and logs sanitized error. | Operational alert logged. No infinite retry loops. |
| **FM-04: Patient Missing / Corrupted Email** | Patient has null email, malformed syntax, or encryption decryption error. | `TransactionalEmailService::resolvePatientEmailStatus()` catches issue pre-dispatch. Creates `failed_terminal` outbox row immediately. | Outbox row populated with precise error message for clinic staff. Zero wasteful queue jobs dispatched. |
| **FM-05: Premature Sweeper Claim Collision** | Delivery sweeper runs immediately after delivery record insertion. | 5-minute lease (`lease_expires_at = now()->addMinutes(5)`) excludes the record from sweeper queries (`lease_expires_at <= now()`). | Queue worker maintains exclusive execution window. Zero phantom deliveries or premature state mutations. |
| **FM-06: Redis Queue Reservation Race** | Long-running job exceeds queue worker timeout. | Redis `retry_after` set to 120s (exceeding worker timeout of 90s). | Redis will never release reserved job back to other workers while original worker is processing. Zero duplicate emails. |

---

## 3. Automated Resilience Proofs

All failure recovery mechanisms are continuously validated in automated regression testing:
- `test_g_worker_unavailable_leaves_outbox_recoverable_by_sweeper`: Proves that stalled pending records are recoverable.
- `test_h_smtp_unavailable_triggers_retry_backoff_and_recovers_when_restored`: Proves exponential backoff and recovery upon connection restoration.
- `test_o_outbox_lease_expires_at_protects_queued_deliveries_from_premature_sweeper_claims`: Proves 5-minute lease protection prevents race conditions.
