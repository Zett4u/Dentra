# DENTRA V2 — Module 2.5 Staging Blocker Register

**Document ID:** `docs/testing/DENTRA_MODULE2_5_STAGING_BLOCKER_REGISTER.md`
**Phase:** Module 2.5 — Workstream F (Staging Blocker Classification & Boundary Register)
**Date:** `2026-11-25`

---

## 1. Staging Blocker Reconciliation Matrix

| Blocker | Requirement | Verified Locally | Verified on Staging | External Access Required | Owner Auth Required | Xoftware X Coordination | Current Classification & Action Required |
|---|---|---|---|---|---|---|---|
| **`BLK-STG-01`** | Owner approval and packaging of uncommitted changes | **Yes** (`git diff --check` exit `0`, manifest complete) | **No** | No | **Yes** | No | **`REQUIRES OWNER APPROVAL`** — Authorize Commit 4a (`6` app/infra), Commit 4b (`13` test), Commit 4c (`docs`), external PNG archive, and push to `origin/staging`. *(Includes Owner decision on hybrid password vs SSO-only in `DirectLoginAndLogoutTest`.)* |
| **`BLK-STG-02`** | Staging DB & app-storage backup plus isolated restore proof | **Yes** (`clinic_v2_testing` `1.2M` dump + scratch restore `80/80` tables) | **No** | **Yes** *(VPS / Dokploy)* | **Yes** | No | **`BLOCKED / NOT YET TESTED ON STAGING`** — Execute fresh pre-deploy `dentra_staging` `mysqldump` + `app_storage` archive + verified scratch restore on VPS *before* deploying (`Module 2.6`). |
| **`BLK-STG-03`** | QA clinic subscription states (`QA-CLINIC-A/B/C`) | **Yes** (`ThreeClinicAuthoritativeIntegrationTest` `6/6`) | **No** | **Yes** | **Yes** | **Yes** *(WS2 Central)* | **`BLOCKED / NOT YET TESTED ON STAGING`** — Read `tenant_subscriptions` on staging; renew synthetic `QA-CLINIC-A`/`C` via `staging.xoftwarex.com` signed webhook if Nov 21 expiry is active (`Module 2.6`). |
| **`BLK-STG-04`** | Live Xoftware X OIDC, JWKS, M2M, webhook & Dokploy runtime config (`HSTS`, `TRUSTED_PROXIES`, `APP_DEBUG=false`, `/dev/session-login` -> `404`) | **Yes** *(templates, Nginx `nginx -t`, `config/cors.php`, local HTTP headers)* | **No** | **Yes** | **Yes** | **Yes** | **`BLOCKED / NOT YET TESTED ON STAGING`** — Verify Dokploy env, Traefik HTTPS/HSTS, `php -m \| grep redis`, `404` on `/dev/session-login`, and live OIDC/JWKS/webhook roundtrip during controlled `Module 2.6/2.7`. |
| **`BLK-STG-05`** | Log rotation (`LOG_STACK=daily`), monitoring, worker & scheduler health | **Yes** (`RedisStreamService` `300s` cooldown verified: `298K` log vs `153M`) | **No** | **Yes** | **Yes** | No | **`BLOCKED / REQUIRES OWNER AUTHORIZATION`** — Set `LOG_STACK=daily`, `LOG_DAILY_DAYS=14+` in staging Dokploy env; confirm worker/scheduler health & `/api/health` uptime probe (`Module 2.6`). |
| **`BLK-STG-06`** | `InvoiceShow.tsx` TypeScript issue | **Yes — RESOLVED (`0` TS errors, `InvoiceShow` `7/7`, Vite build `0`)** | Pending deploy | No | Included in `BLK-STG-01` | No | **`RESOLVED LOCALLY (VERIFIED)`** — Ready to ship in Commit 4a/4b. |

---

## 2. Explicit Scope Guard

- **Zero staging infrastructure was touched during Module 2.5.**
- Local verification never substitutes for live staging checks (`BLK-STG-02..05`), which remain strictly gated to **Module 2.6 (Authorized Staging Preparation)** and **Module 2.7 (Staging Deployment & Owner UAT)**.
