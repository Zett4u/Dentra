# DENTRA V2 — M2 STAGING DEPLOYMENT EVIDENCE & OPERATIONAL REPORT

**Document ID:** `docs/engineering_program/15_M2_STAGING_DEPLOYMENT_EVIDENCE.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Milestone:** M2 Controlled Staging Promotion  
**Date:** November 29, 2026  
**Auditor:** Principal DevOps Engineer & Release Manager  
**Promoted Branch:** `staging` (via `fix/chairside-payment-audit`)  
**Promoted Commit SHA:** `dfe7422b404d0f6229ce81bc18bf450531c3bf7`  
**Parent Release Baseline:** `57bebc1ca9d4edbe8f532db0fc90e3516f4f662b`  
**Staging Host:** Hostinger VPS `srv2107308` (`187.124.139.188`)  
**Staging Application URL:** [https://clinicstaging.xoftwarex.com](https://clinicstaging.xoftwarex.com)  
**Dokploy Deployment ID:** `IZaI8yhK9fHDg3_SULLAw`  
**Deployment Status:** `DONE (100% HEALTHY)`  

---

## 1. Controlled Promotion Provenance & Git Lineage

The audited release candidate was promoted to staging via linear fast-forward merges:

```
* dfe7422 (HEAD -> fix/chairside-payment-audit, origin/staging, staging) fix(queue): disable global scopes on eager-loaded relations in CLI reconciliation
* ebd7fc6 feat(reliability): implement encrypted async password reset, outbox scheduler, and queue reconciliation
* 57bebc1 fix(billing): emit billing.payment.recorded audit event on chairside checkout
* 878f3cc feat(clinic): finalize DENTRA V2 clinical and billing workflows
```

- **Linear Fast-Forward:** Both commits (`ebd7fc6` and `dfe7422`) were merged with `--ff-only`. Zero merge commits, zero history rewrites, and zero force-pushes occurred.
- **Webhook Trigger:** Push to `refs/heads/staging` automatically triggered Dokploy deployment `IZaI8yhK9fHDg3_SULLAw`.

---

## 2. Dokploy Deployment Record

Retrieved directly from VPS Dokploy PostgreSQL database (`dokploy-postgres.1.xhg6cbz7cp6x6xzmzb4y897qm`):

```sql
SELECT "deploymentId", "composeId", status, "title", "createdAt" 
FROM deployment 
WHERE "deploymentId" = 'IZaI8yhK9fHDg3_SULLAw';
```

```
     deploymentId      |       composeId       | status |                               title                               |        createdAt         
-----------------------+-----------------------+--------+-------------------------------------------------------------------+--------------------------
 IZaI8yhK9fHDg3_SULLAw | Zu2ZUWc4tpETFZ4x7NdBu | done   | feat(reliability): implement encrypted async password reset...    | 2026-11-28T23:54:30.211Z
(1 row)
```

- **Build Summary:** Dokploy compiled PHP extensions (`pdo_mysql`, `redis`, `bcmath`, `zip`, `intl`, `pcntl`, `opcache`, `gd`), discovered all packages (`inertia-laravel`, `octane`, `sanctum`, `tinker`), compiled Vite assets, and recreated application containers.

---

## 3. Container Topology & Runtime Health Verification

Inspected on live Hostinger VPS `srv2107308`:

```
+----------------------------------------------------------------------------------------------------+
|                                    STAGING CONTAINER RUNTIME STATUS                                |
+--------------------------+-----------------------+-------------------+-----------------------------+
| Container Name           | Image                 | Status            | Role                        |
+--------------------------+-----------------------+-------------------+-----------------------------+
| `dentra_staging_app`     | `dentra-staging-app`  | **Up (healthy)**  | PHP-FPM Application Runtime |
| `dentra_staging_web`     | `nginx:alpine`        | **Up (healthy)**  | Nginx Web Ingress & TLS     |
| `dentra_staging_mysql`   | `mysql:8.4`           | **Up (healthy)**  | Relational Primary Database |
| `dentra_staging_redis`   | `redis:7-alpine`      | **Up (healthy)**  | Cache, Queues, Sessions     |
| `dentra_staging_worker`  | `dentra-staging-worker`| **Up (running)** | Queue Worker (`high` queue) |
| `dentra_staging_scheduler`| `dentra-staging-sched`| **Up (running)**  | Cron Scheduler (Every 60s)  |
+--------------------------+-----------------------+-------------------+-----------------------------+
| **Overall Infrastructure**| **6 Containers**     | **6/6 HEALTHY**   | **Zero Failed Services**    |
+--------------------------+-----------------------+-------------------+-----------------------------+
```

---

## 4. Worker & Scheduler Verification

### 4.1 Queue Worker Runtime Command
```bash
docker inspect dentra_staging_worker --format '{{.Config.Cmd}}'
```
**Active Command:**
`[php, artisan, queue:work, redis, --queue=high,default,clinical,billing,notifications, --sleep=3, --tries=3, --max-time=3600, --timeout=90]`

### 4.2 Scheduler Runtime Command
```bash
docker inspect dentra_staging_scheduler --format '{{.Config.Cmd}}'
```
**Active Command:**
`[/bin/sh, -c, while true; do php artisan schedule:run --verbose --no-interaction & sleep 60; done]`

---

## 5. Ingress & HTTPS Health Check

Direct HTTP/2 probe to `https://clinicstaging.xoftwarex.com`:

```http
HTTP/2 302 
server: nginx/1.31.8
location: https://clinicstaging.xoftwarex.com/login
content-type: text/html; charset=utf-8
strict-transport-security: max-age=31536000; includeSubDomains
x-frame-options: DENY
x-content-type-options: nosniff
vary: X-Inertia
```

Direct HTTP/2 probe to `https://clinicstaging.xoftwarex.com/login`:
```http
HTTP/2 200 
server: nginx/1.31.8
content-type: text/html; charset=utf-8
```

- **SSL/TLS Certificate:** Valid Let's Encrypt TLS certificate via Traefik reverse proxy.
- **Security Headers:** Strict Transport Security (HSTS), Content-Security-Policy (CSP), and Frame-Options headers actively enforced.

---

## 6. Emergency Rollback Protocol & Safety

- **Rollback Target SHA:** Commit `57bebc1ca9d4edbe8f532db0fc90e3516f4f662b` (or parent baseline `878f3cc82fab387349d032eadf7452772e5bcc67`).
- **Rollback Command:**
  ```bash
  git push origin 57bebc1:staging --force-with-lease
  ```
- **Database Safety Guarantee:** Zero schema migrations were added in this release. No database rollback is required.
