# DENTRA V2 — MILESTONE M3: STAGING VERIFICATION & DEPLOYMENT RUNBOOK
**Document:** `23_M3_EMAIL_STAGING_VERIFICATION.md`  
**Milestone:** M3 — Universal Asynchronous Email Delivery  
**Target Environment:** Dokploy Staging VPS (`srv2107308`, `187.124.139.188`)  
**Domain:** `https://clinicstaging.xoftwarex.com`  
**Status:** READY FOR CONTROLLED STAGING PROMOTION  

---

## 1. Staging Target Architecture & Container Topology

| Service | Container Name | Runtime Role & Queue Topology | Health Condition |
|---|---|---|---|
| **Web Server** | `dentra_staging_web` | Nginx reverse proxy, TLS termination, Inertia assets | Healthy (Port 80/443 mapped) |
| **App Server** | `dentra_staging_app` | PHP-FPM 8.2 backend, HTTP non-blocking turns | Healthy (Port 9000 internal) |
| **Database** | `dentra_staging_mysql` | MySQL 8.4 InnoDB, multi-tenant schemas & outbox table | Healthy (Port 3306 internal) |
| **Queue Broker** | `dentra_staging_redis` | Redis 7 Alpine, encrypted job queues (`ShouldBeEncrypted`) | Healthy (Port 6379 internal) |
| **Queue Worker** | `dentra_staging_worker` | `queue:work redis --queue=high,default,clinical,billing,notifications --tries=3 --timeout=90` | Active daemon |
| **Scheduler** | `dentra_staging_scheduler` | `schedule:work` executing `clinic:process-deliveries` (every minute) | Active daemon |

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
