# WS1-022 — Pre-Deployment Backups & Verified Rollback Readiness

## 1. Encrypted Pre-Deployment Stack Backups
Executed prior to any Compose, environment, image, or schema change:

- **DENTRA Production Full Backup (`/opt/backups/dentra-prod/20261217T172714Z/`):**
  - Command: `/usr/local/sbin/backup-prod-stacks.sh dentra-prod full`
  - Encrypted database archive (`age`): `21511` bytes
  - Encrypted storage archive (`age`): `12826` bytes
  - Checksum verification: `SHA256SUMS` -> `OK`
  - Off-host replication status: `OFFHOST_REPLICATION_ENABLED="false"` (`REPLICATION_DISABLED_LOCAL_ONLY`)
- **Infrastructure Backup (`/opt/backups/infrastructure/20261217T172715Z/`):**
  - Command: `/usr/local/sbin/backup-prod-stacks.sh infrastructure`
  - Result: `status=OK`

## 2. Live Compose, Nginx & Environment Snapshot
Preserved cleanly under `/root/ws1-022-rollback-20261217T172715Z/`:
- `.env.pre-ws1-022` (`0600`)
- `docker-compose.production.yml.pre-ws1-022`
- `docker-compose.candidate.yml.pre-ws1-022`
- `nginx-default.conf.pre-ws1-022`
- `SHA256SUMS` verified via `sha256sum -c SHA256SUMS` -> `OK`

## 3. Retained Rollback Images on VPS
Previous production images remain cached locally on `hostinger-dokploy`:
- `dentra-app:48ec9b3aeddbdd43327eff0007f58a3f3e819609` (`0e583d2f3b8e`)
- `dentra-sse:48ec9b3aeddbdd43327eff0007f58a3f3e819609` (`1310fe67392d`)

## 4. Tested/Documented Rollback Procedure
1. Restore `/root/ws1-022-rollback-20261217T172715Z/{.env,docker-compose.production.yml,docker-compose.candidate.yml}.pre-ws1-022` into `/etc/dokploy/compose/dentra-prod-nqjgdl/code/`.
2. Recreate prior app/web/sse/worker/scheduler containers with `--no-deps`.
3. Optionally roll back the two additive schema migrations (`php artisan migrate:rollback --step=2 --force`) only after re-granting `ALTER`/`DROP` on `security_audit_events` if rolling back triggers is desired, or restore `/opt/backups/dentra-prod/20261217T172714Z/`.
4. Remove `dentra_prod_clamav` container if reverting to pre-ClamAV topology.
