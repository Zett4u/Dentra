# DENTRA V2 — STAGING DEPLOYMENT & ROLLBACK GUIDE

**Document ID:** `docs/engineering_program/09_DEPLOYMENT_AND_ROLLBACK_GUIDE.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Date:** November 29, 2026  
**Auditor:** Principal DevOps Engineer & Release Manager  
**Staging Host:** Hostinger VPS `srv2107308` (`187.124.139.188`)  
**Deployment Platform:** Dokploy Staging Application (`Zu2ZUWc4tpETFZ4x7NdBu`)  

---

## 1. Staging Release Deployment Procedures

### 1.1 Git Fast-Forward Promotion
Staging promotion strictly uses fast-forward Git pushes to preserve linear release history:
```bash
git checkout staging
git merge --ff-only fix/chairside-payment-audit
git push origin staging
```
Dokploy is configured with a GitHub webhook listening to `refs/heads/staging`. Upon push, Dokploy triggers an automated build:
- Builds application container with Vite compiled assets.
- Executes container health checks.
- Runs `php artisan migrate --force` during container startup.

### 1.2 Verification Checklist Post-Deployment
1. Query Dokploy deployment table: status must report `done`.
2. Inspect container status: 6/6 containers must report `healthy` or `active`.
3. Ingress check: `curl -kI https://clinicstaging.xoftwarex.com` must return HTTP/2 302 to `/login`.
4. Migration check: `php artisan migrate:status` must report `Nothing to migrate`.

---

## 2. Emergency Rollback Protocol

If a staging release displays critical regression or operational degradation:
1. **Identify Rollback Target SHA:** Revert ref `staging` to parent release commit `878f3cc82fab387349d032eadf7452772e5bcc67`.
2. **Push Rollback to Remote:**
   ```bash
   git push origin 878f3cc:staging --force-with-lease
   ```
3. **Dokploy Rebuild:** Dokploy automatically redeploys parent commit `878f3cc`.
4. **Database Rollback:** Zero schema migrations were added in this program; database rollback is not required.
