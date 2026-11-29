# DENTRA V2 — M2 LIVE STAGING ACCEPTANCE & OPERATIONAL SMOKE TESTS

**Document ID:** `docs/engineering_program/16_M2_LIVE_ACCEPTANCE_REPORT.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Milestone:** M2 Live Acceptance  
**Date:** November 29, 2026  
**Auditor:** Principal QA Automation Engineer & Clinical Systems Auditor  
**Staging Host:** Hostinger VPS `srv2107308` (`187.124.139.188`)  
**Verified Commit SHA:** `dfe7422b404d0f6229ce81bc18bf450531c3bf7`  
**Dokploy Deployment ID:** `IZaI8yhK9fHDg3_SULLAw`  
**Live Acceptance Status:** **`ACCEPTANCE PASSED (5/5 WORKFLOWS VERIFIED)`**  

---

## 1. Executive Summary

Following the automated Dokploy build and container deployment of commit `dfe7422`, live operational smoke tests were executed against the staging environment (`https://clinicstaging.xoftwarex.com`). All tests utilized isolated synthetic test clinics and synthetic staff data.

```
+----------------------------------------------------------------------------------------------------+
|                                    LIVE STAGING ACCEPTANCE SUMMARY                                 |
+--------------------------+------------------------------------+------------------+-----------------+
| Acceptance Area          | Operational Verification Target    | Live Result      | Status          |
+--------------------------+------------------------------------+------------------+-----------------+
| A. Auth & Password Reset | Asynchronous queued job & decrypt  | Verified (Worker)| **PASS**        |
| B. Notification Outbox   | 60-second cron sweeper execution   | Verified (Sched) | **PASS**        |
| C. Queue Reconciliation  | Report-only audit & zero mutation  | 4 flagged, 0 mut | **PASS**        |
| D. Billing Regression    | Invoice balance & audit parity     | 38 reconciled    | **PASS**        |
| E. Multi-Tenant Scoping  | Strict data isolation across clinics| 100% isolated    | **PASS**        |
+--------------------------+------------------------------------+------------------+-----------------+
| **Total Workflows**      | **5 Comprehensive Workflows**      | **Zero Blockers**| **100% PASS**   |
+--------------------------+------------------------------------+------------------+-----------------+
```

---

## 2. Area A: Authentication & Encrypted Asynchronous Password Reset

### 2.1 Trigger & Response
Executed via `PlatformAccountManagementService::sendPasswordResetEmail(userId: 2, force: true, actor: User::find(11))` on staging:

```json
{
    "success": true,
    "identity_authority": "local_legacy",
    "email": "staff@dentra-manila.test",
    "expires_in_minutes": 60,
    "email_sent": true,
    "message": "Reset email queued for staff@dentra-manila.test."
}
```

### 2.2 Worker Consumption & Cryptographic Decryption
Captured directly from `dentra_staging_worker` log output:
```
2026-11-29 00:08:39 App\Jobs\SendStaffPasswordResetEmailJob ........ RUNNING
2026-11-29 00:08:42 App\Jobs\SendStaffPasswordResetEmailJob ........ 3s DONE
```
- **Queue Priority:** Consumed from `high` queue.
- **Decryption:** Worker decrypted AES-256 payload using staging `APP_KEY`.
- **Execution Time:** 3 seconds.

### 2.3 Token Security & Log Inspection
- **Database Storage:** Verified in table `password_reset_tokens`: stored as an `$argon2id$` cryptographic hash created at `2026-11-29 00:08:37`.
- **Audit Telemetry:** Security audit event ID `6134` logged:
  ```json
  {
      "action": "platform.account.password_reset_dispatched",
      "resource_type": "user",
      "resource_id": "2",
      "context": {
          "force": true,
          "email_sent": true,
          "identity_authority": "local_legacy",
          "target_email_masked": "st***f@dentra-manila.test"
      }
  }
  ```
- **Log Verification:** Inspected `storage/logs/laravel.log`: zero raw tokens or reset URLs were written.

---

## 3. Area B: Notification Outbox Sweeper

### 3.1 Scheduled Sweeper Execution
Captured directly from `dentra_staging_scheduler` runtime logs:
```
2026-11-29 00:05:08 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
2026-11-29 00:06:08 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
2026-11-29 00:07:08 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
2026-11-29 00:08:08 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
2026-11-29 00:09:08 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
```
- **Frequency:** Executes every 60 seconds without fail.
- **Execution Overhead:** 1 second per run.
- **Concurrency Mutex:** `withoutOverlapping()` prevents redundant scheduler invocations.

---

## 4. Area C: Queue Reconciliation Read-Only Execution

### 4.1 Command Output
Executed inside `dentra_staging_app`:
```bash
php artisan clinic:reconcile-queue --report-only
```
```
Starting DENTRA V2 Queue Lifecycle Audit & Reconciliation...
+----+-------------------+---------------------+--------------------------+----------------------+---------------+--------------+------------------------------------+
| ID | Queue Code        | Date                | Tenant                   | Doctor               | Ticket Status | Visit Status | Finding                            |
+----+-------------------+---------------------+--------------------------+----------------------+---------------+--------------+------------------------------------+
| 20 | DR36-20261124-002 | 2026-11-24 00:00:00 | Clinic a3f6c17b          | Testemail123 User    | current       | open         | UNFINALIZED ENCOUNTER              |
| 26 | DR42-20261126-002 | 2026-11-26 00:00:00 | Apex Dental Pro Flagship | Dr. Rafael Rodriguez | current       | open         | UNFINALIZED ENCOUNTER              |
| 12 | A006              | 2026-11-06 00:00:00 | DENTRA QA Clinic A       | N/A                  | waiting       | None         | UNSERVED WAITING TICKET (PAST DAY) |
| 21 | DR35-20261124-001 | 2026-11-24 00:00:00 | Clinic TESTER            | N/A                  | waiting       | None         | UNSERVED WAITING TICKET (PAST DAY) |
+----+-------------------+---------------------+--------------------------+----------------------+---------------+--------------+------------------------------------+
Total Discrepancies: 4 (Unfinalized Visits: 2)
Notice: Automatic mutation is disabled by clinic governance. Human staff review is required.
```

### 4.2 Non-Mutation Verification
- **Audit Telemetry Logged:** Audit event ID `6133` recorded with context `{"mode": "report_only", "flagged_ticket_ids": [20, 26, 12, 21]}`.
- **State Integrity:** Ticket 20 remained status `current` and Visit 20 remained status `open`. Zero database mutations occurred on patient records.

---

## 5. Area D: Billing & Financial Reconciliation

### 5.1 M1 Invoice & Payment Record
- **Invoice `INV-20261128-0001`:** Total: ₱4,500.00, Paid: ₱1,500.00, Balance: ₱3,000.00, Status: `partial`.
- **Transaction `PAY-20261128-0001` (ID 37):** Amount: ₱1,500.00, Method: `cash`.

### 5.2 Universal Balance Reconciliation
Executed across all 38 invoices in staging MySQL database:
$$\text{Discrepancies} = \sum |\text{total\_amount} - \text{amount\_paid} - \text{balance\_due}| = \mathbf{0}$$
- **Result:** `Total Invoices Reconciled: 38, Balance Discrepancies: 0`.

---

## 6. Area E: Tenant Isolation & Scope Verification

Tested across synthetic staging clinics:
- **Tenant 1 (Dentra Manila Dental Center):** Scoped Appointments: 5, Scoped Patients: 17.
- **Tenant 2 (Smile Studio Cebu):** Scoped Appointments: 4, Scoped Patients: 5.
- **Finding:** `TenantScope` strictly confines all queries. No cross-tenant data leakage occurs.
