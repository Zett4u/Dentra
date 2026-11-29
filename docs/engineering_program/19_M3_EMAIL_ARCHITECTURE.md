# DENTRA V2 — MILESTONE M3: UNIVERSAL ASYNCHRONOUS EMAIL ARCHITECTURE
**Document:** `19_M3_EMAIL_ARCHITECTURE.md`  
**Milestone:** M3 — Asynchronous Processing, Outbox Pattern & PHI Encryption  
**Scale Target:** 1,000 Clinics (10,000 Concurrent Clinic Staff)  
**Security Standard:** Zero Plaintext PHI in Redis / At-Rest Encryption (AES-256-CBC)  

---

## 1. System Architecture Diagram

```mermaid
flowchart TD
    subgraph ClientLayer ["Clinic User Interaction Layer"]
        UserReq["HTTP Request (Staff / Dentist / Patient)"]
        Resp["HTTP Response (< 200ms)"]
    end

    subgraph AppBoundary ["DENTRA Application Boundary (PHP-FPM)"]
        Controller["HTTP Controller / Domain Action"]
        DBTx["Database Transaction (InnoDB)"]
        Outbox["notification_deliveries (Status: pending)"]
        AfterCommit["DB::afterCommit Hook"]
    end

    subgraph QueueTransport ["Encrypted Asynchronous Transport"]
        Crypt["AES-256 Payload Encryption (ShouldBeEncrypted)"]
        RedisQueue["Redis Queue Broker"]
        QHigh["Queue: high (Priority 1)"]
        QClinical["Queue: clinical (Priority 2)"]
        QBilling["Queue: billing (Priority 3)"]
        QNotif["Queue: notifications (Priority 4)"]
        QDefault["Queue: default (Priority 5)"]
    end

    subgraph WorkerDaemon ["Asynchronous Processing Daemons"]
        Worker["Dokploy Queue Worker (queue:work redis)"]
        Sweeper["Outbox Sweeper Daemon (clinic:process-deliveries)"]
    end

    subgraph ExternalDelivery ["External Transport & Audit"]
        SMTP["Clinic / Platform SMTP Server"]
        Audit["SecurityAuditService (Audit Event Logged)"]
    end

    UserReq --> Controller
    Controller --> DBTx
    DBTx --> Outbox
    DBTx --> AfterCommit
    DBTx -. Commit .-> Resp
    AfterCommit --> Crypt
    Crypt --> RedisQueue
    RedisQueue --> QHigh
    RedisQueue --> QClinical
    RedisQueue --> QBilling
    RedisQueue --> QNotif
    RedisQueue --> QDefault

    QHigh --> Worker
    QClinical --> Worker
    QBilling --> Worker
    QNotif --> Worker
    QDefault --> Worker

    Worker --> SMTP
    Worker --> Outbox
    Worker --> Audit

    Sweeper -.->|Every 1m Sweep of Dropped / Unclaimed Deliveries| Outbox
    Sweeper -.-> SMTP
```

---

## 2. Core Architectural Principles

### 2.1. Strict Request-Response Isolation (Non-Blocking Latency)
In standard monolithic applications, sending emails synchronously during HTTP request processing couples user response times directly to external SMTP round-trips. When SMTP providers experience socket throttling or network timeouts (e.g. 10–30 seconds), web server worker pools become saturated, leading to catastrophic 504 Gateway Timeouts across all clinics.

Under DENTRA V2 M3 architecture:
1. **Zero SMTP in HTTP Context:** No web request ever touches a network socket for SMTP or mail transport.
2. **Sub-200ms Enforcement:** Domain operations perform database writes, create outbox delivery records, register post-commit queue dispatches, and return immediate HTTP 200/201 responses.
3. **Database-Queue Decoupling:** Even if the queue broker (Redis) is momentarily unreachable during job dispatch, the delivery intent is already safely recorded in MySQL InnoDB `notification_deliveries`.

---

## 3. Transactional Outbox Pattern Specification

Every transactional email follows the Outbox Pattern via the `notification_deliveries` model.

### 3.1. Delivery Lifecycle State Machine

```
              ┌──────────────┐
              │   pending    │ (Created pre-commit, attempt_count: 0)
              └──────┬───────┘
                     │ (Worker pops job OR Outbox Sweeper claims batch)
                     ▼
              ┌──────────────┐
              │  processing  │ (Lease set for 60s - 300s, claim_token issued)
              └──────┬───────┘
                     │
         ┌───────────┴───────────┐
         ▼                       ▼
    [SMTP Success]          [SMTP Failure]
         │                       │
         ▼                       ▼
  ┌─────────────┐         ┌───────────────────┐
  │  delivered  │         │ failed_retryable  │ (Backoff 60s, lease extended)
  └─────────────┘         └─────────┬─────────┘
                                    │ (If attempt_count >= 3)
                                    ▼
                          ┌───────────────────┐
                          │  failed_terminal  │ (Logged to audit, alert flagged)
                          └───────────────────┘
```

### 3.2. Outbox Table Schema & Field Purpose

| Column | Type | Index | Architectural Purpose |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | Primary | Unique sequence identifier |
| `tenant_id` | `BIGINT UNSIGNED` | Indexed | Multi-tenant isolation boundary |
| `branch_id` | `BIGINT UNSIGNED` | Indexed | Branch-level delivery resolution |
| `patient_id` | `BIGINT UNSIGNED` | Indexed | Clinical record linkage |
| `channel` | `VARCHAR(32)` | Indexed | Channel identifier (`email`, `sms`, `messenger`) |
| `event_type` | `VARCHAR(64)` | Indexed | Business event (`appointment.confirmed`, `billing.receipt`, etc.) |
| `recipient_reference` | `VARCHAR(255)` | - | Masked email for safe audit (e.g., `do***r@dentra.local`) |
| `subject_summary` | `VARCHAR(255)` | - | Sanitized human-readable subject line |
| `resource_type` | `VARCHAR(64)` | Indexed | Polymorphic link (`appointment`, `invoice`, `user`) |
| `resource_id` | `BIGINT UNSIGNED` | Indexed | Resource primary key |
| `idempotency_key` | `VARCHAR(64)` | Unique | SHA-256 deduplication key preventing duplicate sends |
| `status` | `VARCHAR(32)` | Indexed | `pending`, `processing`, `delivered`, `failed_retryable`, `failed_terminal` |
| `claim_token` | `VARCHAR(64)` | - | Worker lease token preventing double processing across daemons |
| `provider_message_id` | `VARCHAR(255)` | - | Upstream SMTP Message-ID for deliverability verification |
| `delivery_outcome` | `VARCHAR(64)` | - | `delivered`, `confirmed_failed`, etc. |
| `processing_started_at`| `TIMESTAMP` | - | Execution timestamp |
| `lease_expires_at` | `TIMESTAMP` | Indexed | Lease window for crash detection and sweeper pickup |
| `attempt_count` | `INTEGER` | - | Incremented on every attempt (terminal at 3) |
| `last_error` | `VARCHAR(500)` | - | Redacted error description (zero raw credentials or PII) |

---

## 4. Multi-Queue Priority Topology

The Dokploy staging worker daemon executes:
```bash
php artisan queue:work redis \
    --queue=high,default,clinical,billing,notifications \
    --sleep=3 \
    --tries=3 \
    --max-time=3600 \
    --timeout=90
```

### Queue Mapping & Allocation

| Queue | Priority | Traffic Class | Assigned Events | Latency SLA |
|---|---|---|---|---|
| `high` | 1 | Real-Time Access & Security | `auth.password_reset`<br>`workforce.invitation`<br>`appointment.confirmation_requested` | < 5 seconds |
| `default` | 2 | General System Operations | Infrastructure tasks, sync tasks | < 15 seconds |
| `clinical` | 3 | Clinical Encounter Workflows | `followup.reminder`<br>`clinical.visit_receipt` | < 30 seconds |
| `billing` | 4 | Financial & Transactional | `billing.receipt`<br>`billing.payment_reminder` | < 30 seconds |
| `notifications`| 5 | Scheduled Reminders & Availability | `appointment.created`<br>`appointment.confirmed`<br>`appointment.rescheduled`<br>`appointment.reminder` | < 60 seconds |

---

## 5. Security & Cryptographic Protection

### 5.1. Payload-Level Encryption (`ShouldBeEncrypted`)
Redis is an in-memory datastore. Under default Laravel serialization, job parameters (including patient names, email addresses, medical notes, appointment times, invoice amounts, and password-reset tokens) are stored in plaintext JSON/PHP serialized format in Redis keys and the `failed_jobs` table.

By implementing `Illuminate\Contracts\Queue\ShouldBeEncrypted` across:
1. `SendClinicTransactionalEmailJob`
2. `SendStaffPasswordResetEmailJob`
3. `SendAppointmentConfirmationEmailJob`

Laravel encrypts the entire serialized job payload using `APP_KEY` with `AES-256-CBC` before publishing to Redis. Even with direct `redis-cli` access or a memory dump, zero Protected Health Information (PHI) or authentication tokens can be inspected.

### 5.2. PII-Safe Error Redaction
All job exception handlers sanitize error strings before writing to `NotificationDelivery::last_error` or `SecurityAuditService`:
```php
$sanitizedError = substr(preg_replace(
    '/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/',
    '[REDACTED_EMAIL]',
    $e->getMessage()
) ?? 'Delivery error', 0, 240);
```
No plaintext recipient email address is ever logged in unencrypted error logs or audit tables.
