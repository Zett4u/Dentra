# M5 — Email Pipeline Architecture & Delivery Lifecycle

**Project:** DENTRA V2  
**Milestone:** M5 — Universal Email Delivery Recovery, End-to-End Verification & Staging Certification  
**Author:** Principal Software Architect & DevOps Lead  
**Audit Date:** November 29, 2026  
**Status:** ARCHITECTURAL SPECIFICATION & LIFECYCLE MODEL  

---

## 1. System Pipeline Architecture

The DENTRA V2 email delivery subsystem is structured around a resilient, multi-tiered asynchronous outbox pattern:

```mermaid
flowchart TD
    UserAction["Clinic Staff Action / Scheduled Trigger"] --> Transaction["Database Transaction (MySQL)"]
    Transaction --> CreateOutbox["Create NotificationDelivery<br/>(status: pending, lease_expires_at: +5min)"]
    Transaction --> Commit["DB::commit()"]
    Commit --> AfterCommit["DB::afterCommit() Hook"]
    AfterCommit --> EncryptJob["Encrypt Job Payload (AES-256-CBC)"]
    EncryptJob --> PushRedis["Push to Redis Queue<br/>(high / default / clinical / billing / notifications)"]
    PushRedis --> FastResponse["Fast HTTP Response to User (< 50ms)"]
    
    subgraph QueueWorker["Asynchronous Queue Worker (Docker)"]
        PopRedis["Worker Pops Encrypted Job"] --> DecryptJob["Decrypt Payload in Memory"]
        DecryptJob --> CheckLease["Refresh Lease & Mark Status: processing"]
        CheckLease --> SmtpDispatch["Dispatch via SMTP (mail5009.site4now.net:587)"]
        SmtpDispatch --> SmtpSuccess{"SMTP Success?"}
        SmtpSuccess -- Yes --> MarkDelivered["Mark Delivery: sent & delivered<br/>Record provider_message_id"]
        SmtpSuccess -- No / Timeout --> RetryPolicy{"Attempts < 3?"}
        RetryPolicy -- Yes --> Backoff["Release to Queue with Exponential Backoff"]
        RetryPolicy -- No --> MarkFailedTerminal["Mark Delivery: failed_terminal<br/>Record last_error"]
    end
    
    subgraph SweeperProcess["Fail-Safe Delivery Sweeper (Scheduler: Every 1m)"]
        ScanDeliveries["Scan Deliveries where<br/>lease_expires_at <= now() AND status in ('pending', 'failed_retryable')"]
        ScanDeliveries --> Reconcile["Reconcile Stalled Records or Escalate"]
    end
```

---

## 2. Key Pipeline Guarantees

### 1. Zero Blocking UI Latency
All SMTP network connections are decoupled from the user-facing request cycle via `DB::afterCommit()`. Controller execution benchmarks confirm user action latency remains under 50ms regardless of external SMTP connection latency or provider throttling.

### 2. Tenant Isolation & Scoping
Every `NotificationDelivery` row is partitioned by `tenant_id` and optional `branch_id`. Global scopes (`TenantScope`) prevent cross-tenant record leakage. Queue workers operate with tenant context established per job.

### 3. Payload Cryptography
Redis queue payloads are protected with Laravel's `ShouldBeEncrypted` interface using application APP_KEY (AES-256-CBC). Sensitive patient names, medical chart numbers, appointment details, and temporary security tokens are never visible in plaintext within Redis storage.

### 4. Deterministic Lease Protection
A 5-minute lease lock (`lease_expires_at = now()->addMinutes(5)`) isolates newly created delivery records from the background delivery sweeper, preventing race conditions where sweepers might prematurely mark deliveries before worker completion.
