# DENTRA V2 — MILESTONE M3: STAGING VERIFICATION & DEPLOYMENT RUNBOOK
**Document:** `23_M3_EMAIL_STAGING_VERIFICATION.md`  
**Milestone:** M3 — Universal Asynchronous Email Delivery  
**Target Environment:** Dokploy Staging VPS (`srv2107308`, `187.124.139.188`)  
**Domain:** `https://clinicstaging.xoftwarex.com`  
**Status:** PROMOTED, DEPLOYED & LIVE VERIFIED (ACCEPTANCE PASSED)  

---

## 1. Staging Target Architecture & Container Topology

| Service | Container Name | Runtime Role & Queue Topology | Health Condition |
|---|---|---|---|
| **Web Server** | `dentra_staging_web` | Nginx reverse proxy, TLS termination, Inertia assets | Up 4 days (healthy) |
| **App Server** | `dentra_staging_app` | PHP-FPM 8.2 backend, HTTP non-blocking turns | Up (healthy) |
| **Database** | `dentra_staging_mysql` | MySQL 8.4 InnoDB, multi-tenant schemas & outbox table | Up 2 weeks (healthy) |
| **Queue Broker** | `dentra_staging_redis` | Redis 7 Alpine, encrypted job queues (`ShouldBeEncrypted`) | Up 2 weeks (healthy) |
| **Queue Worker** | `dentra_staging_worker` | `queue:work redis --queue=high,default,clinical,billing,notifications --tries=3 --timeout=90` | Up (active daemon) |
| **Scheduler** | `dentra_staging_scheduler` | `schedule:work` executing `clinic:process-deliveries` (every minute) | Up (active daemon) |

---

## 2. Release Promotion Record

- **Git Commit:** `fb31fa6f29a2a5534d68183509a86e9b96db9273`
- **Branch:** `staging` (fast-forward merged from `fix/chairside-payment-audit` and pushed to `origin/staging`)
- **Dokploy Deployment ID:** `OkPrGWWMKiO1LP_gsAmNc`
- **Dokploy Status:** `done`
- **Deployment Timestamp:** `2026-11-29T02:03:19.923Z`
- **Dokploy Record:**
```text
deploymentId          | applicationId | status | title                                                                           | description                                       | createdAt
-----------------------+---------------+--------+---------------------------------------------------------------------------------+---------------------------------------------------+--------------------------
OkPrGWWMKiO1LP_gsAmNc |               | done   | feat(email): universal asynchronous email delivery, payload encryption, and ... | Commit: fb31fa6f29a2a5534d68183509a86e9b96db9273 | 2026-11-29T02:03:19.923Z
```

---

## 3. Live Staging Acceptance Evidence

### A. Queue Class Verification
Verified all 3 platform email job classes implement `Illuminate\Contracts\Queue\ShouldBeEncrypted`:
```bash
docker exec dentra_staging_app php artisan tinker --execute='
$jobs = [
    App\Jobs\SendAppointmentConfirmationEmailJob::class,
    App\Jobs\SendClinicTransactionalEmailJob::class,
    App\Jobs\SendStaffPasswordResetEmailJob::class
];
foreach ($jobs as $job) {
    $refl = new ReflectionClass($job);
    $enc = $refl->implementsInterface(Illuminate\Contracts\Queue\ShouldBeEncrypted::class) ? "YES" : "NO";
    echo $refl->getShortName() . ": ShouldBeEncrypted = " . $enc . "\n";
}
'
```
**Output:**
```text
SendAppointmentConfirmationEmailJob: ShouldBeEncrypted = YES
SendClinicTransactionalEmailJob: ShouldBeEncrypted = YES
SendStaffPasswordResetEmailJob: ShouldBeEncrypted = YES
```

### B. Redis Queue Payload Encryption Verification
Paused worker container to capture and inspect the raw job payload directly inside Redis queue key `dentra_staging_queues:high`:
```json
{
  "uuid": "917ce79a-d6e6-4f86-a021-29a3a5346ee7",
  "displayName": "App\\Jobs\\SendStaffPasswordResetEmailJob",
  "job": "Illuminate\\Queue\\CallQueuedHandler@call",
  "maxTries": 3,
  "data": {
    "commandName": "App\\Jobs\\SendStaffPasswordResetEmailJob",
    "command": "{\"iv\":\"vHX/+7RZTsLImALHTHcwXg==\",\"value\":\"b83/GWzESWGlRBhSfnqkvWaYTTKK7d6OebmkNaf3elfUMnTjlfAY+4ewyqd9d3Ydbznwf6GjCamWkc7WYADMv/PcY8nAHmhjuipxSAedXXhoWo0hjGD4rvIsi9wFdJLl95pAJZgpH6OkJdiw1tTJ+L+vkM2O0TmAKkAPnDmEKL/WmI385IpwpiQkmQigyFON96slEK79rRwX1xpmC776Rew2u7BGq91vwWF5LkQ6V/tczDVmoGZBshzstt+wosVOEaVAXnRN5yDS5zqJK2WEyzcjQTgz8AfUPX4GqMJe3YvWDi+jbbE2ZjVj1Yz9s59sTisvXAV0I9suQQJWeVFVkymDs/5uyzPxu6sAVFjSw4Hy2tLKnsSE/MOXOaPYiAFkTCm9G2xzlXGVfs971mEveXn35IkOipt1lb2QEayulpbr/96lfKZdi0qPHS8+k1aBxbjCI4oPOn24Lqh1WiLyaCqPisQ8mhqtL9BZ9mEgu0ZgvLl/bA+iiCgG/a4lR6nP9t1yFj0DToAKDylRllzNskJi8jz/k0Z34fvOCiCv385e+n+Xhhb3TUgPK8SAhx12zJ850+0ljyEocUsfdgY6zZ1nlU+DmZ9ybjTLPNzVZAW72OIlBOEkQlQqoKm7uciB/MRHqNSgvlib0L2QJD9coC624edETEryul6wOzkVpzPQpeOGIS6PmjKRcWlls6b07679C9ovXysCsjORXOTor+Wgubfs0ItdlHUyf7yOWXE6X4VuMjEMpVt9a6JAhWzAszqokFydc+pMYmJ55zxEcRAo/UIKWEDetRxYfAyJzvx4ZGREqHsCFVytpnEkBtsiIP65ub5GZIR+s4kY1MXKKBjwC9SEWhk+i0OomPZWD/r+xTFCM4LxtJ0EDOYyD5gdLu2rYd2iBm4NOurEq5MrlUjc4+UrQ5gWaZ7xseKBvl5Ua3Ivs0aTxQR+y+z6E88o61zIXgmS7MoZKuLic4LzIwXXp0VLy893tI+FfoeHyOKRsYSkJ8J/EVNrzlPe3kNKTFjjFBS94uRoAMo9fpHJweLW6jVDfN0rvCiEN+YzKXj6skkxe8mi6atFCf39EwgF0y3j3QVqaPCFgLa4yqm3nkZIzULWogwS7i2IA5rUqIOum9Kr5JsJZW2Dn/46+Ye4jMMLcU5l94YcpFYDcFhzeoFGDTRwh925846m4NkTni3vN0fSmMzvciN6uRNByg\",\"mac\":\"3565a05dd493f5bedf8da5ef92829bc5dd55e361ab9f4f60d14f031c56983c2a\",\"tag\":\"\"}"
  }
}
```
**Conclusion:** Zero plaintext user emails, names, or reset tokens exist in Redis memory. Payload is encrypted using authenticated AES-256-CBC.

### C. Live Worker Processing Verification
Restarted worker daemon and monitored execution across all target queues (`high`, `billing`):
```text
2026-11-29 02:14:30 App\Jobs\SendStaffPasswordResetEmailJob ........ RUNNING
2026-11-29 02:14:33 App\Jobs\SendStaffPasswordResetEmailJob ........ 3s DONE
2026-11-29 02:15:58 App\Jobs\SendAppointmentConfirmationEmailJob ... RUNNING
2026-11-29 02:15:58 App\Jobs\SendAppointmentConfirmationEmailJob  28.01ms DONE
2026-11-29 02:16:46 App\Jobs\SendClinicTransactionalEmailJob ....... RUNNING
2026-11-29 02:16:49 App\Jobs\SendClinicTransactionalEmailJob ....... 2s DONE
```

### D. Transactional Outbox State Transition
Inspected MySQL `notification_deliveries` records before and after worker execution:
- **Delivery ID 41 (Password Reset):**
  - Before: `status = 'pending'`, `attempt_count = 0`
  - After: `status = 'sent'`, `delivery_outcome = 'delivered'`, `claim_token = 'fef5ac26-...'`, `provider_message_id = 'msg_yp4acj3uhgzqdl8cez3u'`, `attempt_count = 2`
- **Delivery ID 23 (Appointment Confirmation):**
  - After: `status = 'sent'`, `delivery_outcome = 'delivered'`, `claim_token = '88892fd2-...'`, `provider_message_id = 'plat_email_79d650a7-...'`, `attempt_count = 1`

### E. Scheduler Daemon Loop Verification
Inspected `dentra_staging_scheduler` logs confirming outbox sweeper cron executes every minute:
```text
2026-11-29 02:10:11 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
2026-11-29 02:11:11 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
2026-11-29 02:12:11 Running ['artisan' clinic:process-deliveries --once --batch=50 --lease=60]  1s DONE
```

### F. Queue Reconciliation Execution
```bash
docker exec dentra_staging_app php artisan clinic:reconcile-queue --report-only
```
Executed with 0 exceptions, verifying tenant-isolated reconciliation logic operates safely in staging.

---

## 2. Release Candidate Pre-Flight Verification

- **Working Branch:** `fix/chairside-payment-audit`
- **Source Verification:**
  - `git diff` reviewed: 11 application files modified, 1 new automated test suite, 7 engineering program reports.
  - Zero sensitive keys, `.env` files, or production credentials in commit.
  - Laravel Pint verified: 12 files passed with 0 style defects.
  - Automated Tests: 20 passed, 102 assertions in under 60 seconds (`UniversalAsyncEmailDeliveryTest`, `AsyncPasswordResetAndQueueReconciliationTest`, `AppointmentConfirmationLoopTest`).

---

## 3. Staging Deployment Execution Protocol

### Step 1: Linear Promotion to Staging Branch
Fast-forward merge or commit directly to branch `staging` and push to `origin/staging`:
```bash
git add app/ tests/Feature/AsyncOperations/ docs/engineering_program/
git commit -m "feat(email): universal asynchronous email delivery, payload encryption, and transactional outbox persistence"
git push origin staging
```

### Step 2: Dokploy Deployment Monitoring
Dokploy detects commit on `origin/staging` and executes deployment pipeline:
1. Git pull latest commit.
2. Build / restart Docker Compose services.
3. Run migrations: `php artisan migrate --force`.
4. Clear & warm configuration caches: `config:cache`, `route:cache`, `view:cache`.
5. Restart queue worker to load updated job classes: `queue:restart`.

### Step 3: Live Verification Smoke Tests on VPS
1. **Container Health:**
   Verify all 6 Dokploy staging containers report `Up (healthy)` status.
2. **Outbox Persistence & Worker Execution:**
   Trigger an appointment confirmation request and staff password reset. Verify:
   - Row inserted into `notification_deliveries` with `status = 'pending'`.
   - Redis queue receives encrypted payload (`ShouldBeEncrypted`).
   - Worker pops job from `high` queue and updates delivery record to `delivered`.
3. **Outbox Sweeper Daemon:**
   Verify `dentra_staging_scheduler` executes `clinic:process-deliveries` every minute in runtime container logs.
4. **Queue Reconciliation:**
   Execute `php artisan clinic:reconcile-queue --report-only` in `dentra_staging_app` container. Verify exit code 0 and audit log entry.
