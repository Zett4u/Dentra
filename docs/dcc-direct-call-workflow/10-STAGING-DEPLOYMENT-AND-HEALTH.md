# 10 — Staging Deployment, Migration & Health Verification

**Target Platform:** Dokploy application `dentra-staging-cr3whh` on `hostinger-dokploy`  
**Live URL:** `https://clinicstaging.xoftwarex.com`  
**Deployed Commit SHA:** `1502b621293c192b388cf285b435a503ed7de565`  
**Pre-Deployment Staging Database Backup:** `/root/backups/dentra_staging_pre_phase11_20261203.sql.gz` (`347K`, SHA-256 `4cf2ee5604467f4b6e950ee187032de1e9dfe788b02365f70423dba74e53ea0c`)

## 1. Dokploy Deployment Logs & Rollout
- Rollout 1 (`2cc540ea0b5d51085aec8d80741563d1d2d6a6ce`): `/etc/dokploy/logs/dentra-staging-cr3whh/dentra-staging-cr3whh-2026-12-03:07:48:27.log` (`Docker Compose Deployed: ✅`, migration `2026_12_03_000001_add_called_and_seated_states_to_queue_tickets_table` ran cleanly in `1s`)
- Rollout 2 (`1502b621293c192b388cf285b435a503ed7de565`): `/etc/dokploy/logs/dentra-staging-cr3whh/dentra-staging-cr3whh-2026-12-03:08:46:42.log` (`Docker Compose Deployed: ✅`, Vite assets compiled and synced to nginx shared volume)

## 2. Container Fleet Health (`dentra-staging-cr3whh`)
All 6 staging containers verified running after final env reload:
- `dentra_staging_app`: `Up (healthy)`
- `dentra_staging_worker`: `Up` (`--queue=high,default,clinical,billing,notifications`)
- `dentra_staging_scheduler`: `Up`
- `dentra_staging_web`: `Up (healthy)`
- `dentra_staging_mysql`: `Up (healthy)`
- `dentra_staging_redis`: `Up (healthy)`

## 3. Staging Email Transport & Live Safelist Proof
- Staging `.env` updated from `MAIL_MAILER=log` to `MAIL_MAILER=smtp` (`mail5009.site4now.net:587` TLS) with `MAIL_ALLOWED_RECIPIENTS=zet03tsu@gmail.com,zendrick03gango@gmail.com` after backing up prior `.env` to `.env.bak.20261203`.
- Verified live inside `dentra_staging_app`:
  - Runtime config: `{"mail_default":"smtp","allowed":["zet03tsu@gmail.com","zendrick03gango@gmail.com"]}`.
  - Live non-allowlisted check (`blocked.patient@example.test`): blocked (`null`) with warning logged in `storage/logs/laravel.log` (`Blocked outbound email outside MAIL_ALLOWED_RECIPIENTS allowlist`).
  - Live allowlisted check (`zet03tsu@gmail.com`): transmitted cleanly via SMTP (`smtp_allowed_sent: true`).

## 4. Public HTTPS & Bundle Parity Check
- `curl -fsSI https://clinicstaging.xoftwarex.com/login` -> `HTTP/2 200`
- `https://clinicstaging.xoftwarex.com/build/manifest.json` references `assets/CommandCenter-DValkk1w.js`, confirmed via HTTPS download to contain `Active Consultation in Progress`, `Open Active Workspace`, and `is now being served`.
