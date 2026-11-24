# DENTRA V2 — Module 2.3 Staging Authorization Package *(Checklist — Do Not Execute Without Explicit Authorization)*

**Document ID:** `docs/testing/DENTRA_MODULE2_3_STAGING_AUTHORIZATION_PACKAGE.md`
**Phase:** Module 2.3 — Phase H
**Target Environment:** `https://clinicstaging.xoftwarex.com` (Dokploy VPS `187.124.139.188`)
**Current Execution Status:** **`NOT EXECUTED — AWAITING PROJECT OWNER AUTHORIZATION`**

---

## Pre-Deploy, Deploy & Post-Deploy Staging Execution Checklist (18 Items)

| # | Gate / Execution Step | Responsible Person | Evidence Required | Approval Requirement | Status |
|---|---|---|---|---|---|
| **1** | **Project-Owner Authorization** | Project Owner | Explicit signed instruction authorizing Git commit/push & staging deploy of `staging` | Project Owner explicit approval | **`PENDING`** |
| **2** | **Reviewed Git Packaging** | WS1 Lead / Project Owner | Executed `Commits 1–3` (and optional `4`) per [`DENTRA_MODULE2_3_PROPOSED_COMMIT_PLAN.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_3_PROPOSED_COMMIT_PLAN.md), clean `git status`, `git diff --check`, SHA recorded | Project Owner packaging approval | **`PENDING`** |
| **3** | **Verified Staging DB Backup (`dentra_staging`)** | Staging / Infra Operator | Fresh pre-deploy `mysqldump --single-transaction --routines --triggers --events` `.sql.gz` + SHA-256 checksum on VPS | Pre-deploy gate (`BLK-STG-02`) | **`NOT VERIFIED`** |
| **4** | **Isolated Staging Restore Proof** | Staging / Infra Operator | Scratch schema restore on `dentra_staging_mysql` matching table/FK/row counts, then scratch schema dropped | Pre-deploy gate (`BLK-STG-02`) | **`NOT VERIFIED`** |
| **5** | **Verified Application Storage Backup (`app_storage`)** | Staging / Infra Operator | Point-in-time archive of Docker volume `app_storage` (`clinical_attachments`, `private` exports) + checksum | Pre-deploy gate (`BLK-STG-02`) | **`NOT VERIFIED`** |
| **6** | **Dokploy Environment Review** | Staging / Infra Operator | Verified presence of `APP_ENV=staging`, `APP_DEBUG=false`, `APP_KEY`, 10 crypto keys, DB/Redis/SMTP/OIDC/webhook secrets (values never pasted in logs/vault) | Operator sign-off (`BLK-STG-04`) | **`NOT VERIFIED`** |
| **7** | **HTTPS / TLS & Dev-Route Block Verification** | Staging / Infra Operator | Valid Traefik Let's Encrypt cert on `clinicstaging.xoftwarex.com`, HSTS/CSP headers, and `POST /dev/session-login` returns `HTTP 404` | Post-deploy smoke proof (`BLK-STG-04`) | **`NOT VERIFIED`** |
| **8** | **Xoftware X OIDC / JWKS Pairing Check** | WS1 + WS2 Operators | Live OIDC PKCE login redirect to `staging.xoftwarex.com`, `/callback` exchange, and reachable `/.well-known/jwks.json` | Post-deploy integration check (`BLK-STG-04`) | **`NOT VERIFIED`** |
| **9** | **Entitlement Assertion Verification (`M2M`)** | WS1 + WS2 Operators | Active `satellite_pairing_trusts` Ed25519 assertion handshake verified against `staging.xoftwarex.com` | Post-deploy integration check (`BLK-STG-04`) | **`NOT VERIFIED`** |
| **10** | **Webhook Signature Verification** | WS1 + WS2 Operators | Test delivery from Central staging returns `200 processed` + replay returns `200 acknowledged` in `processed_webhook_events` | Post-deploy integration check (`BLK-STG-04`) | **`NOT VERIFIED`** |
| **11** | **QA Subscription Fixture Verification & Renewal** | WS2 + WS1 Operators | Inspect `QA-CLINIC-A/B/C`; confirm `QA-CLINIC-A` (Pro Active), `QA-CLINIC-C` (Starter Active), `QA-CLINIC-B` (Pro Expired) reflect real Central staging states (`BLK-STG-03`) | Project Owner + WS2 alignment | **`NOT VERIFIED`** |
| **12** | **Monitoring, Disk & Logging Readiness** | Staging / Infra Operator | Switch `LOG_STACK=daily` (`LOG_DAILY_DAYS=14+`), verify VPS `df -h`, confirm `/up` & `/health` `200 ok`, worker & scheduler containers running (`BLK-STG-05`) | Infra Operator sign-off | **`PENDING`** |
| **13** | **Migration & Rollback Readiness Check** | WS1 + Staging Operator | Read-only `php artisan migrate:status` shows `0` pending failed migrations; `91cca38` rollback image & fresh SQL dump ready | Pre/Post-deploy gate | **`NOT VERIFIED`** |
| **14** | **Synthetic Staging Test Accounts Confirmed** | WS1 + QA Operator | Confirm synthetic personas (`qa.owner/admin/doctor/staff.clinic{a,b,c}`) authenticate; zero real clinic/patient data used | UAT pre-check | **`PENDING`** |
| **15** | **Owner UAT Execution (12 Areas)** | Project Owner / Clinic Owner | All 12 scenarios `UAT-MOD02-01`..`12` in [`DENTRA_MODULE2_2_OWNER_UAT_EXECUTION_SHEET.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_2_OWNER_UAT_EXECUTION_SHEET.md) executed & signed off | Project Owner sign-off | **`NOT EXECUTED`** |
| **16** | **Financial Integrity Verification** | WS1 QA + Owner | Confirm zero unintended payments created during clinical checkout tests and protected baseline financial records remain untouched | Post-UAT audit | **`PENDING`** |
| **17** | **Tenant & Branch Isolation Verification** | WS1 QA + Owner | Cross-tenant probes (`404`) and unauthorized branch/role probes (`403`) verified on live staging | Post-UAT security audit | **`PENDING`** |
| **18** | **Final Staging Acceptance & Module 3 Unlock Gate** | Project Owner | All 1–17 signed off; [`WS1-010-Authorization.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Tasks/WS1-010-Authorization.md) eligibility reviewed for `verified` | Explicit Project Owner approval | **`PENDING`** |
