# DENTRA V2 — Final Blue/Green Cutover Safety Review

**Review Date:** `2026-12-07T04:08Z–04:20Z UTC`  
**Infrastructure Branch:** `infra/zero-downtime-blue-green` (remediated implementation base `cd2c4484dfc934031aa5b13855c4a2347e643f23` in `/tmp/dentra-blue-green-infra`)  
**Approved App Source:** `ae50362d0bafc4beed929b177a60bd333af3c55a` *(UI integration `integrate/ui-notifications-followups` @ `3b8ad96dd09aa07d174a9857ad89028c7dda1f99` excluded)*  
**Final Decision:** **`GO — Ready to publish infrastructure branch and schedule human-approved one-time maintenance cutover`** *(no push, merge, deployment, or live mutation occurred)*

---

## 1. Evidence Separation: Isolated Qualification vs Live VPS Read-Only vs Live Cutover

1. **Isolated Qualification (`EXECUTED & PASSED`):**
   - `infra/zero-downtime-blue-green` passed `verify-env`, `guard-check`, `deploy --dry-run`, `rollback --dry-run`, missing external volume rejection (`Test 2/3` & `nonexistent_vol_test`), and missing `APP_KEY` rejection.
   - 20-case full Blue/Green + `traefik:v3.6.25` suite ([DENTRA-BLUE-GREEN-REMEDIATION-QUALIFICATION-REPORT.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-BLUE-GREEN-REMEDIATION-QUALIFICATION-REPORT.md)): `20/20` PASS, `334/334` HTTPS probes (`1,002` checks, `0` failures).
   - Final safety review suite (`run_final_safety_review.sh`, `2026-12-07T04:19Z UTC`): `Review 1a/1b` provenance build (`ae50362d` + `cd2c4484` overlay, UI excluded), `Review 2a/2b/2c` isolated MySQL (`--routines --triggers --events`) + Redis + `app_storage` backup-and-restore, `Review 3` zero-mount release (`MOUNT_COUNT=0`), and `Review 4` Traefik v3 dynamic file swap (`301` redirect, TLS SNI `200`, `X-Dentra-Slot: blue`).
2. **Live VPS Read-Only Verification (`EXECUTED & VERIFIED`, `187.124.139.188`):**
   - `8` legacy `dentra_staging_*` containers running cleanly (`ae50362d`, `.built_rev=014def8e6a67`), `84` DB tables, `No pending migrations`, `jobs=0`, `failed_jobs=0`.
   - `/etc/dokploy/compose/dentra-staging-cr3whh/code` shows local `M docker-compose.dokploy.yml` (Dokploy-rewritten YAML + labels) — therefore Blue/Green operations MUST use a separate checkout directory (`/opt/dentra-blue-green`) with `--env-file /etc/dokploy/compose/dentra-staging-cr3whh/code/.env`.
   - Runtime env keys (`APP_KEY` `sha8=c5d7daa7`, `DB_PASSWORD` `sha8=d9c8c3a8`, `DB_ROOT_PASSWORD` `sha8=eb66064b`, `REDIS_PASSWORD` `sha8=5d76619e`, `REDIS_PREFIX=dentra_staging_`, `SESSION_DOMAIN="null"`) verified in `code/.env` (while parent `.env` drifted on `MAIL_DELIVERY_MODE` & `MAIL_EHLO_DOMAIN`).
   - Host resources free: `363G` disk (`7%` used), `23Gi` RAM available, loopback `127.0.0.1:8096` free, public `/up` & `/health` `HTTP 200`, TLS valid through `Feb 1 2027`.
3. **Actual Live Cutover (`NOT EXECUTED`):**
   - Staging VPS remains on its legacy single-stack topology untouched (`ae50362d`) awaiting explicit human approval of the ~45–90s maintenance window.

---

## 2. Six-Domain Safety Review Outcomes

### Review 1 — Reproducible Application Image
- Documented and tested in [DENTRA-APPLICATION-IMAGE-PROVENANCE.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-APPLICATION-IMAGE-PROVENANCE.md). Assembling ephemeral build context from `git archive ae50362d` + selective `git archive cd2c448` runtime files preserves exact approved app code, records `org.dentra.app_sha` + `org.dentra.infra_sha`, sets `.built_rev=ae50362d`, and provably excludes `3b8ad96`.

### Review 2 — Database Backup & Recovery
- Qualified in isolation in [DENTRA-BACKUP-RESTORE-QUALIFICATION.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-BACKUP-RESTORE-QUALIFICATION.md). Verified SHA-256 checksums, `gzip -t`, `tar -tzf`, full restore of `85` tables + `tenants=3` + routines/triggers/events (`routines=1`, `triggers=2`, `events=1`), Redis sentinel key recovery, `No pending migrations`, `33:33` storage permissions, and `public/storage` symlink. Live cutover MUST capture fresh backups immediately pre-quiesce because existing `/root/backups` dumps are ~9.5h (DB) and 11+ days (`app_storage`) old.

### Review 3 — Volume Ownership & Rollback
- All 5 volumes mapped strictly without deleting or reusing orphans (`dentra_staging_app_storage` `860K` excluded via `external: true`):
  - `dentra-staging-cr3whh_dentra_staging_mysql_data` -> `state` (`external: true`), protected by `check_no_concurrent_db_mount()` and verified `MOUNT_COUNT=0` release before restart (`Test 20` PASS).
  - `dentra-staging-cr3whh_dentra_staging_redis_data` -> `state` (`external: true`), cleanly stopped (`BGSAVE`) before handoff and stopped before legacy restart.
  - `dentra-staging-cr3whh_app_storage` -> shared across `state` contract and `blue`/`green` slots with `user: "33:33"` on workers/scheduler and non-destructive `shared_assets_init`.
  - `dentra-staging-cr3whh_app_public_build` (`102` assets, `014def8e6a67`) -> read-only source to seed `dentra_staging_shared_vite_assets` pre-cutover; slot-private `slot_public` & `slot_public_build` isolate slots cleanly.
- Stopping `slot-blue`, `edge`, and `state` cleanly releases all container mounts (`MOUNT_COUNT=0`), allowing `docker start dentra_staging_{mysql,redis,app,sse,worker,notification_worker,scheduler,web}` cleanly with zero port/container-name/network collisions (`dentra-staging-cr3whh_dentra_staging_backend_net` remains untouched by `dentra_staging_backend_net`).

### Review 4 — Traefik & Edge Transition
- Tested against live-parity `traefik:v3.6.25` dynamic file config (`dentra-staging-cr3whh.yml`) + `middlewares.yml` (`redirect-to-https@file`):
  - `DENTRA_EDGE_TRAEFIK_ENABLE=false` prevents duplicate router labels; `check_traefik_safety()` blocks legacy router names (`dentra-staging-web`, `dentra-staging-cr3whh-3-web`).
  - `edge` resolves `dentra_staging_edge:80` on `dokploy-network` and `web-blue:80` via dynamic Nginx `map` + Docker `127.0.0.11` resolver.
  - Atomic rename (`mv ...yml.tmp ...yml`) switches HTTP `301` & HTTPS SNI `200` cleanly to `X-Dentra-Slot: blue`; failed Nginx Edge reload preserves `.prev` config cleanly (`Test 19` PASS).

### Review 5 — Dokploy Protection & Governance
- **What happens if an operator clicks Deploy in Dokploy UI (`Zu2ZUWc4tpETFZ4x7NdBu`):** Dokploy executes `./docker-compose.dokploy.yml` (`autoDeploy=f`, `composePath=./docker-compose.dokploy.yml`), which attempts to recreate fixed-name `dentra_staging_*` containers, re-enabling competing Traefik labels (`dentra-staging-cr3whh-3-web*`) and risking concurrent mount / port-or-router conflicts!
- **Required Governance Mitigation (Human Post-Cutover Step 9):**
  1. Never run `zero-downtime-release.sh` inside Dokploy's mutated `/etc/dokploy/compose/dentra-staging-cr3whh/code`; operate Blue/Green from `/opt/dentra-blue-green` reading `/etc/dokploy/compose/dentra-staging-cr3whh/code/.env`.
  2. Disable/retire legacy Compose auto-recreation inside Dokploy `dentra-staging` (or update Dokploy deploy command to invoke `zero-downtime-release.sh` rather than `./docker-compose.dokploy.yml`), and verify `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` targets `dentra_staging_edge:80`.
  3. Automated detection: `check_traefik_safety()` and `check_no_concurrent_db_mount()` inside `zero-downtime-release.sh` block deployments if legacy `dentra_staging_web`, `dentra_staging_mysql`, or `dentra_staging_redis` are running concurrently.

### Review 6 — Final Qualification Verdict
- All isolated qualification tests, provenance build verification, backup/restore verification, negative volume/env/router/lock guards, dry runs, and rollback simulations **PASSED** without weakening any security or availability checks.

---

## 3. Approval Gates Before Execution

1. **Publish Infrastructure Branch (Requires Human Approval):** `git -C /tmp/dentra-blue-green-infra push -u origin infra/zero-downtime-blue-green`
2. **Schedule ~45–90s Maintenance Cutover (Requires Human Approval):** Execute [DENTRA-ONE-TIME-BLUE-GREEN-MIGRATION-PLAN.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-ONE-TIME-BLUE-GREEN-MIGRATION-PLAN.md) with fresh Step 1 backups and [DENTRA-APPLICATION-IMAGE-PROVENANCE.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-APPLICATION-IMAGE-PROVENANCE.md) build provenance.
3. **UI Branch Rollout (Separate Future Approval):** Only after cutover verification and Dokploy governance lock, merge `integrate/ui-notifications-followups` (`3b8ad96`) into `staging` and deploy zero-downtime via `scripts/deploy/zero-downtime-release.sh`.
