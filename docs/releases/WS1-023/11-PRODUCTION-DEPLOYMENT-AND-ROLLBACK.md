# WS1-023 (11) — Production Deployment & Rollback Plan (`WS1-023` + `CR-2026-12-17-05`)

**Authorization Status:** **`ENGINEERING_COMPLETE_PENDING_DEPLOYMENT`** — Live production (`dentra_prod` on `srv2107308`) and staging (`Tenant #27`) were **not** modified during WS1-023. Deployment requires explicit Owner + WS2/WS3 maintenance window sign-off after `WS3-005` review.

---

## 1. Current Live vs Pending Immutable Target State

| Component | Current Live Production (`srv2107308`, `WS1-022`) | Pending `WS1-023` Release (`feat/ws1-023-dentra-security-parity`) |
| :--- | :--- | :--- |
| **`dentra-app` / `dentra-sse` Commit** | `be0a6e237fc0857b8f792d59a9972cfa0b66db04` (`9/9` containers healthy) | Commit `93864c9044be82e06e86867df25d33161705946a` (`dentra-app:93864c9044be` ID `sha256:c741f70b82939992357001410b826a11a6c41eef48a8591d6c0fb03e9942acf7`, `dentra-sse:93864c9044be` ID `sha256:1552f4442f3c4be0e5695aff5bbc8581e6588664f723fb478efc47fdba484114`, `.built_rev` verified; **Trivy `0 CRITICAL / 0 HIGH`** on both images, `composer-vendor=0`, `node-pkg=0`) |
| **`dentra_prod_clamav` Digest** | `clamav/clamav@sha256:cbc30de94b6e9b33ac14136ff45306cee02a1f9ae522394a3cc5b9215d1affe9` (`17` HIGH CVEs) | `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8` (**`0` CRITICAL / `0` HIGH** Trivy) |
| **ClamAV Runtime Hardening** | Default caps, `2500M` | `cap_drop: [ALL]`, `cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, SETGID, SETUID]`, `security_opt: [no-new-privileges:true]`, `expose: ["3310"]`, `2500M` |
| **Schema Migrations** | `101` applied | `101` (zero new additive schema changes in `WS1-023`) |
| **Safety Holds (Preserved `false`)** | `BILLING_SELF_SERVICE_ENABLED=false`, `MAYA_VAULT_ENABLED=false`, `XOFTWARE_INTEGRATION_ENABLED=false`, `OFFHOST_REPLICATION_ENABLED=false` | **Identical (`all false`)** until separate Gate B/C/D/E authorizations |

---

## 2. Pre-Deployment Checklist (Mandatory Before Execution)

1. Confirm `WS3-005` acceptance sign-off on `feat/ws1-023-dentra-security-parity`.
2. Execute fresh pre-deployment encrypted backup of `dentra_prod` DB, storage, and `/opt/dentra-prod/.env` + `docker-compose.production.yml` (`SHA256SUMS` verified).
3. Confirm rollback images (`dentra-app:be0a6e23...`, `dentra-sse:be0a6e23...`, `clamav/clamav@sha256:cbc30de9...`) are cached locally on `srv2107308`.
4. Confirm `dentra_prod_mysql` has `--log-bin-trust-function-creators=1` and `OP-DEN-03` table grants remain intact.

---

## 3. Controlled Cutover Procedure (WS2 + WS1 Coordinated Window)

1. Build & transfer (or build cleanly from tagged git archive on `srv2107308`) immutable `dentra-app:<WS1_023_SHA>` and `dentra-sse:<WS1_023_SHA>` + Trivy scan (`0 CRITICAL / 0 HIGH`).
2. Pull/verify `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8`.
3. Deploy updated `docker-compose.production.yml`, preserving `/opt/dentra-prod/.env` (`APP_DEBUG=false`, `SESSION_ENCRYPT=true`, safety flags `false`).
4. Recreate `clamav` preserving `dentra_prod_clamav_db` -> wait for `clamdcheck.sh` (`healthy`, `Clamd is up`).
5. Roll `web`, `app`, `sse`, `worker`, `notification_worker`, `scheduler` in controlled Compose sequence.
6. Verify live health (`/up -> 200`, `sse /healthz -> 200`, `dentra_prod_clamav` `CapDrop=[ALL]`, `NoNewPrivs=1`, `0` root-owned storage files outside public assets, `OOM=false`) and run non-destructive smoke tests.

---

## 4. Instant Rollback Procedure

If any regression occurs during or after promotion:
1. Restore backed-up `/opt/dentra-prod/docker-compose.production.yml.<STAMP>` and image tags (`be0a6e23...` + `clamav/clamav@sha256:cbc30de9...`).
2. Execute `docker compose -p dentra_prod up -d --no-build`.
3. Note: zero schema migrations were added in WS1-023, so database rollback is not required.
4. Re-verify `https://clinic.xoftwarex.com/up` (`200`), container health (`9/9`), and append-only audit triggers (`trg_security_audit_events_no_update`/`no_delete`).
