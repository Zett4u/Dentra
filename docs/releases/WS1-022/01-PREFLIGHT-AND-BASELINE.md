# WS1-022 — Preflight Inspection & Before-Deployment Baseline

- **Workstream:** WS1 (`DENTRA V2`)
- **Timestamp (UTC):** `2026-12-17T17:24Z` (Preflight) -> `2026-12-17T18:24Z` (Promoted)
- **Target VPS:** `srv2107308` (`hostinger-dokploy`, `187.124.139.188`)
- **Authoritative Source Repo:** `/home/zendrick/projects/Clinic-ws1-021`
- **Branch:** `feat/ws1-021-dentra-production-readiness`
- **WS1-021 Starting Commit:** `483ff8d7cd9321027fe45435cbc631e8c3fccc48`
- **WS1-022 Promoted Commit:** `be0a6e237fc0857b8f792d59a9972cfa0b66db04`

## 1. Repository & Ancillary Repo Safety Check
- Verified `Clinic-ws1-021` HEAD matched `483ff8d7cd9321027fe45435cbc631e8c3fccc48` cleanly with `git archive` origin `https://github.com/Zett4u/Dentra.git`.
- Preserved `/home/zendrick/projects/Clinic`, `/home/zendrick/projects/Clinic-messenger`, `/home/zendrick/projects/Xoftware_X`, and staging `Tenant #27` untouched.

## 2. Production VPS Baseline Before Deployment
- **Host Resources:** Ubuntu `6.8.0-147-generic`, `32094MB` RAM (`21814MB` available), `4095MB` swap, `/` disk `46G / 387G` (`12%` used).
- **Previously Deployed Images:**
  - `dentra-app:48ec9b3aeddbdd43327eff0007f58a3f3e819609` (`sha256:0e583d2f3b8e4cc3938629823d76d64c485dbe184dd6f490940d6973d9cf654e`)
  - `dentra-sse:48ec9b3aeddbdd43327eff0007f58a3f3e819609` (`sha256:1310fe67392dbdedcb1e7eb79e98a78b5946e585be3ea6` / short ID `1310fe67392d`)
- **Database State Before Migration:**
  - Schema: `dentra_prod`, `86` base tables, `99` executed migrations.
  - Row counts: `tenants=0`, `users=0`, `patients=0`, `visit_attachments=0`, `security_audit_events=4` (rows `1..4`, all `guest` `auth.local_login.failed`).
  - MySQL flags: `@@log_bin_trust_function_creators=1`, `@@partial_revokes=0`, `GRANT ALL PRIVILEGES ON dentra\_prod.* TO 'dentra_prod_user'@'%'`.
- **Storage State:** `/var/www/html/storage/app/{private,clinical_attachments}` empty on `dentra-prod-nqjgdl_dentra_prod_app_storage`.
- **Before-Deployment HTTP Baseline:**
  - `https://clinic.xoftwarex.com/up` -> `HTTP/2 200`
  - `https://clinic.xoftwarex.com/health` -> `HTTP/2 200`
  - `https://clinic.xoftwarex.com/login` -> `HTTP/2 200` (`dentra_prod_session` + `XSRF-TOKEN` cookies, `XOFTWARE_INTEGRATION_ENABLED="false"`)
  - Co-resident `https://xoftwarex.com/api/v1/health` -> `HTTP/2 200`; `/.well-known/openid-configuration` & `jwks.json` healthy (`EdDSA` / `Ed25519`).
