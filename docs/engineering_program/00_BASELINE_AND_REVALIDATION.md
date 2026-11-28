# DENTRA V2 — BASELINE REVALIDATION & SYSTEM ARCHITECTURE AUDIT

**Document ID:** `docs/engineering_program/00_BASELINE_AND_REVALIDATION.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Clinic:** Dominguez Dental Aesthetic — Silang, Cavite, Philippines  
**Audit Date:** November 29, 2026  
**Auditor:** Principal Software Architect & Release Engineer  
**Verified Baseline Commit:** `57bebc1ca9d4edbe8f532db0fc90e3516f4f662b`  
**Parent Release Baseline:** `878f3cc82fab387349d032eadf7452772e5bcc67`  
**Staging Host:** Hostinger VPS `srv2107308` (`187.124.139.188`)  
**Staging URL:** [https://clinicstaging.xoftwarex.com](https://clinicstaging.xoftwarex.com)  
**Dokploy Staging Deployment:** `fllRg0Vp-Z1dGtX871TRk` (`status: done`)  

---

## 1. Verified Git Repository & Branch State

| Parameter | Observed Value | Verification Method |
| :--- | :--- | :--- |
| **Working Directory** | `/home/zendrick/projects/Clinic` | `pwd` |
| **Active Branch** | `fix/chairside-payment-audit` | `git rev-parse --abbrev-ref HEAD` |
| **Active HEAD SHA** | `57bebc1ca9d4edbe8f532db0fc90e3516f4f662b` | `git rev-parse HEAD` |
| **Parent Release Commit** | `878f3cc82fab387349d032eadf7452772e5bcc67` | `git log -n 2` |
| **Ancestry Relationship** | `57bebc1` is direct child of `878f3cc` | `git merge-base --is-ancestor 878f3cc 57bebc1` (code 0) |
| **Tracked Working Tree** | **100% Clean** (0 unstaged, 0 staged) | `git status -s` |
| **Remote Staging Ref** | `57bebc1ca9d4edbe8f532db0fc90e3516f4f662b` | `git ls-remote origin refs/heads/staging` |

---

## 2. Technology Stack & Runtime Configuration

```
+----------------------------------------------------------------------------------------------------+
|                                    TECHNOLOGY STACK VERIFICATION                                   |
+-------------------+-----------------------------------+--------------------------------------------+
| Layer / Service   | Local Environment (Docker)        | Staging Runtime (Dokploy)                  |
+-------------------+-----------------------------------+--------------------------------------------+
| PHP Runtime       | PHP 8.2.35 (cli) (Zend OPcache)   | PHP 8.3 FPM (Linux Alpine container)       |
| Laravel Framework | Laravel 12.70.2                   | Laravel 12.70.2                            |
| Frontend Engine   | React 18.3.1, Inertia.js 2.0.0    | Built via Vite 6.0 in Dokploy Dockerfile   |
| Styling & UI      | Tailwind CSS 3.4.15, Lucide-React | Compiled CSS bundled in public/build       |
| Database Engine   | MySQL 8.4 (`dentra-s0-mysql:3306`)| MySQL 8.4 (`dentra_staging_mysql`)         |
| Database State    | 83 migrations applied, 0 pending  | 83 migrations applied, 0 pending           |
| Cache Store       | `database`                        | `redis` (`dentra_staging_redis:6379`)      |
| Session Driver    | `database` (lifetime 120 min)     | `redis` (`dentra_staging_redis:6379`)      |
| Queue Connection  | `sync` (local)                    | `redis` (`dentra_staging_redis:6379`)      |
| Queue Worker      | Manual CLI                        | `dentra_staging_worker`: 5 priority queues |
| Cron Scheduler    | Manual CLI                        | `dentra_staging_scheduler`: 60s loop runner|
| Web Gateway       | Docker `dentra-web` (port 8000)   | `dentra_staging_web`: Nginx + Traefik TLS  |
| Mail Delivery     | SMTP (mail5009.site4now.net:465)  | SMTP (mail5009.site4now.net:587, TLS, 15s) |
+-------------------+-----------------------------------+--------------------------------------------+
```

---

## 3. Independent Staging Revalidation

Direct queries to Dokploy PostgreSQL and staging application MySQL independently confirm:
1. **Deployment Record:** Dokploy deployment `fllRg0Vp-Z1dGtX871TRk` for application `Zu2ZUWc4tpETFZ4x7NdBu` completed at `2026-11-28T14:26:36.193Z` with status `done`.
2. **Container Fleet:** 6/6 containers active and healthy on Hostinger VPS `srv2107308`.
3. **Database Security Audit Trail:** Event IDs `6126` (Initial Cash ₱1,500.00), `6127` (Encounter Completed), and `6128` (Incremental GCash ₱500.00) recorded with exact 9-key parity matching front-desk cashier payments.
4. **Financial Reconciliation:** ₱4,300.00 invoiced - ₱2,000.00 paid = ₱2,300.00 balance due (₱0.00 variance).

---

## 4. Confirmed Remaining Engineering Work

1. **Phase 1 (Reliability & Async Operations):** Convert the two synchronous password reset endpoints (`PlatformAccountManagementService.php:533`, `FrontendFoundationController.php:2516`) to queued background jobs, and register `clinic:process-deliveries` in `routes/console.php`.
2. **Phase 2 (Clinical Workflow Integrity):** Reconcile `VisitReceiptModal.tsx` auto-call navigation and Digital Index Card (DIC) consolidation in acceptance test definitions.
3. **Phase 3 (Queue Lifecycle):** Implement read-only reporting command `clinic:reconcile-queue --report-only` to alert staff to unfinalized visits without mutating medical records.
4. **Phase 4–12:** Complete performance benchmarking, UI loading experience, subscription enforcement, and final evidence documentation.
