# 11 — Release & Infrastructure Readiness, Pending Migrations & Backup/Rollback Runbook

**Workstream:** WS1 — DENTRA V2 Legacy Parity, Patients, Clinical Workflow & Data Migration  
**Assessment Date:** `2026-11-11` *(updating `2026-11-10` baseline)* (`Asia/Manila`)  
**Release Candidate:** `integrate/ws1-012-final-acceptance` (`52d00fb8f3bdf9a06a0272b8c30ae111aae1443f`) == **`staging` (`origin/staging`)**  
**Release Recommendation:** **STAGING PROMOTED TO `52d00fb` (`HTTP/2 200` LIVE ON IPV4; PRE-DEPLOY BACKUP WAIVED BY EXPLICIT OWNER DIRECTIVE) / PRODUCTION CUTOVER & LEGACY SQL IMPORT STILL `NO-GO (BLOCKED ON BACKUP PROOF & HUMAN UAT)`**

> [!CAUTION]
> **Authorization & Boundary Notice (`2026-11-11` Post-Deploy Update):**
> - **Staging Promotion (`2026-11-11T23:16+08:00`):** Explicitly authorized by project owner (`"deploy it without backup bro"` / `"push it"`). `integrate/ws1-012-final-acceptance` (`52d00fb`) was pushed to `origin`, `staging` was fast-forwarded `1777bdf..52d00fb` and pushed to `origin/staging`, and operator executed VPS recovery/redeploy (`HEAD = 52d00fb8f3bdf9a06a0272b8c30ae111aae1443f`, clean Vite `872`-module build `assets/app-BZFMWmQc.js` / `assets/app-BbcmNLP0.css`, `--force-recreate` across `app`/`web`/`worker`/`scheduler` with `mysql`/`redis` preserved, `optimize:clear`).
> - **Live HTTPS Verification (`https://clinicstaging.xoftwarex.com`):** `/health` -> **`HTTP/2 200`** (`database: ok`, `migrations: ok`, `cache_queue: ok`, `central_integration` flags `true`); `/build/manifest.json` -> SHA-256 `1cb5a5fd40778ef46a61979445e929663847ae12ba48ff92539cf099bde8d1a6` (`assets/app-BZFMWmQc.js` & `assets/app-BbcmNLP0.css` returning `HTTP/2 200`); `/login` -> `HTTP/2 200`; `/auth/xoftware-redirect` -> `HTTP/2 302` PKCE OAuth (`dentra_staging_client`); `/api/v1/webhooks/xoftware` unsigned POST -> `HTTP 400`; `/api/v1/integration/challenge` empty JSON POST -> `HTTP 422`.
> - **Remaining Gates:** Pre-deploy VPS MySQL + `app_storage` backup & isolated restore proof was **waived for staging** and remains **MANDATORY (`NO-GO`)** prior to any production cutover or non-sanitized legacy SQL import. `clinicstaging.xoftwarex.com` `AAAA` (`2a02:4780:59:9b85::1`) remains unreachable (`curl -6` exit `7`). Human UAT (`WS1-012`), `EX-01`–`EX-13` dispositions, `WS1-016`, and Admin Dashboard UI restructuring remain pending human UAT sign-off.
> - **Zero WS2 (`/home/zendrick/projects/Xoftware_X`) files were inspected for edits or modified**, and receiver webhook authentication ([`ValidateWebhookSecurity.php`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/ValidateWebhookSecurity.php), [`WebhookSecurityService.php`](file:///home/zendrick/projects/Clinic/app/Services/Webhook/WebhookSecurityService.php)) remains strictly enforced without weakening.
> - **Zero secrets or passwords** appear in this document. Populate production/staging credentials strictly inside Dokploy / encrypted secret managers out-of-band.

---

## 0. `2026-11-11` P0 Staging Access Recovery & Release Safety Gate Addendum (`52d00fb`)

| Gate Item | Observed Verification (`2026-11-11`, `Asia/Manila`) | Status |
| :--- | :--- | :--- |
| **SSH Access (`BLK-INFRA-SSH`)** | `~/.ssh/config` (`Host hostinger-dokploy` -> `root@187.124.139.188`, `IdentitiesOnly yes`); `ssh-add -l`: `Could not open a connection to your authentication agent.` `ssh -v -o BatchMode=yes` confirmed `187.124.139.188` accepts **both** `hostinger_antigravity_v2` (`SHA256:qzkOPoRJljHzG758k1kUyoGKrkz7zw/oTNUajQKJ0tY`) and `hostinger_dokploy` (`SHA256:l9xlBMHPVYuolny+eDXzoNZHw9GM5ARDmQnZsbc9ksQ`), then exits `255` (`Permission denied`) without an interactive passphrase / unlocked agent. | **BLOCKED (Requires Human Passphrase / Console)** |
| **Browser Console / Dokploy Alternative** | Checked repo/vault docs (`docs/`, `01-WS1-DENTRA/`) for console URLs (none found); invoked `browser` subagent to check open Hostinger/Dokploy Chrome tabs -> failed cleanly (`chrome_devtools` MCP server unavailable in subagent session). | **UNAVAILABLE (Requires Operator Console)** |
| **Candidate vs. Target SHA & Migrations** | Local `HEAD` = `52d00fb8f3bdf9a06a0272b8c30ae111aae1443f` (`1` doc commit ahead of `origin/integrate/ws1-012-final-acceptance` `fbbec7b`); `staging` = `origin/staging` = `1777bdffcf2b28becf0ec65919424490f3132a92` (Unified Super Admin SSO baseline, direct ancestor); diff `1777bdf..52d00fb` touches `45` files (`0` migration diffs; `74` total migrations at both SHAs, #74 = `2026_11_10_120000_create_satellite_pairing_tables.php` SHA-256 `3303cfb13fd0c39d1e76ff320ec9a52bfda81fb3f0900a1169338a0dcd75007a`; `0` `routes/` or `config/` diffs). | **VERIFIED LOCALLY** |
| **Live Staging Remote SHA & HTTPS / DNS Probe** | Exact remote VPS SHA unverified (`BLK-INFRA-SSH`). Public `curl -4`: `/health` = `HTTP/2 200`; `/build/manifest.json` SHA-256 = `bbfcfda7...` (`assets/app-B9kNWfKg.js`) vs local `52d00fb` `5897c8465b9474357d98357e8e7ab9c1f2208b5ed37dddf2e589342737c6bd02` (`assets/app-CXfF0CKW.js`). DNS `clinicstaging.xoftwarex.com`: `A = 187.124.139.188`, `AAAA = 2a02:4780:59:9b85::1` (`curl -6` exit `7`); `staging.xoftwarex.com`: `A = 187.124.139.188`, no `AAAA`. | **DRIFT + IPv6 AAAA ISSUE OBSERVED** |
| **Live Staging DB + Attachment Backup & Isolated Restore** | **NOT EXECUTED** (`BLK-INFRA-SSH`). Local synthetic drill in Section 4.2 does **not** prove live staging recoverability. Must execute on VPS before deploy using actual mounts (`dentra_staging_mysql`, `app_storage:/var/www/html/storage`). | **BLOCKED (MANDATORY PRE-DEPLOY GATE)** |
| **Dokploy Bind-Mount & Checkout Safety Assessment** | [`docker/php/Dockerfile`](file:///home/zendrick/projects/Clinic/docker/php/Dockerfile) is runtime-only (no `COPY . .`); [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml) bind-mounts `.:/var/www/html` (`web`:`:ro`, `app`:`rw`, `worker`/`scheduler`:`:ro`) plus local volumes (`dentra_staging_mysql_data`, `dentra_staging_redis_data`, `app_storage`). As documented in `WS1-017`, Dokploy directory swaps under `/etc/dokploy/compose/dentra-staging-cr3whh/code` replace host directory inodes, leaving running containers bound to unlinked inodes (`404`/`File not found`), while [`docker/php/entrypoint.sh`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh#L38-L63) skips Composer/Vite if `vendor/autoload.php` or `public/build/manifest.json` exists. Requires explicit `npm ci && npm run build`, `php artisan optimize:clear`, `.env` preservation, and `docker compose -f docker-compose.dokploy.yml up -d --build --force-recreate app web worker scheduler`. | **ASSESSED — SAFE PROCEDURE DOCUMENTED** |

---

*(Historical `2026-11-10` Baseline Investigation Preserved Below — note migration #74 `2026_11_10_120000_create_satellite_pairing_tables.php` and `52d00fb` supersede earlier `73`-migration / `HTTP 502` staging state.)*

---

## 1. Git, Runtime & Deployed Version Reconciliation

| Dimension | Directly Observed Local State (`Clinic`) | Deployment Artifact Spec (`docker-compose.dokploy.yml` / `Dockerfile`) | Live Staging Observed (`clinicstaging.xoftwarex.com`) | Status & Action Required |
| :--- | :--- | :--- | :--- | :--- |
| **Git Branch** | `staging` | Expects `staging` deployment context | **UNVERIFIED** *(VPS SSH unavailable)* | Branch aligns locally |
| **Local `HEAD` -> Consolidated RC** | Prior `41b0b93` -> consolidated cleanly on local `staging` into `e02b294` (M1–M7 parity & test closures), `afc83a7` (billing timezone + webhook/entitlement hardening), `1afce9f` (Slice 7 65-table SQL migration & test isolation), `bd50c49` (Dokploy PHP 8.3 & Nginx/entrypoint parity), plus docs commit *(NO push executed)* | — | Unknown *(prior claimed `842c88d`/`3af4b22` now behind)* | Review commit log before push/deploy |
| **`origin/staging` SHA** | `140ec2293b94babb570b9c37a07ddc0f2047f339` | — | Unknown | Local consolidated RC ahead of `origin/staging` (`NO push` executed) |
| **Working Tree Delta** | Clean after 5 scoped commits (`.dockerignore` + Slice 1–7 + CR hardening + Dokploy parity + docs) | Build expects clean committed tree | N/A | Clean committed candidate verified |
| **PHP Runtime** | **`PHP 8.2.35` (NTS)** in `dentra-web` **AND isolated **`PHP 8.3.36` (NTS)** container build (`dentra/php/Dockerfile`) verified** | [`docker/php/Dockerfile`](file:///home/zendrick/projects/Clinic/docker/php/Dockerfile) builds **`php:8.3-fpm`** (`WORKDIR /var/www/html`) | Unknown (`HTTP/2 502` on Nginx FastCGI routes) | **Runtime Parity Closed:** Isolated `PHP 8.3.36` cold boot + extensions (`pdo_mysql`, `redis`, `bcmath`, `zip`, `intl`, `pcntl`, `opcache`, `gd`, `sodium`), `73/73` cold migrations, Nginx dynamic DNS swap & **`62/62` (`622` assertions)** PHPUnit smoke verified |
| **Composer / Node.js** | Composer **`2.10.3`**, Node **`v22.21.1`**, Vite `871` modules compiled cleanly (`6.44s`) | Composer `2`, Node `22.x` in Dockerfile | `/build/manifest.json` -> **`HTTP/2 404`** | Staging missing Vite `/public/build/manifest.json` |
| **MySQL Engine** | **`mysql:8.4` (`8.4.11`)** (`dentra-s0-mysql`) + isolated `PHP 8.3` cold `mysql:8.4` test | `mysql:8.4` (`dentra_staging_mysql`) with `STRICT_TRANS_TABLES,NO_ZERO_IN_DATE` | Unknown | Aligned on MySQL `8.4` |
| **Redis Engine** | **`redis:7-alpine` (`7.4.11`)** (`dentra-s0-redis`) + passworded `redis:7-alpine` test | `redis:7-alpine` (`dentra_staging_redis`, `--appendonly yes`) | Unknown | Local `.env` uses `database` cache/queue/session; staging uses passworded `redis` |
| **Public Health & `502` Probe** | `http://127.0.0.1:8000/health` -> **HTTP 200** (`database: ok`, `migrations: ok`, `cache_queue: ok`) | Nginx `dentra_staging_web` + PHP-FPM `dentra_staging_app` + `worker` + `scheduler` | Probed **`2026-11-10T09:23+08:00`**: `/robots.txt` **`200`** (`nginx/1.31.8`), `/favicon.ico` **`204`**, `/.env` **`403`**, `/build/manifest.json` **`404`**, `/manifest.json` **`502`**, `/images/brand/dominguez-logo-full.png` **`502`**, `/health` & `/api/health` **`502`**, sibling `staging.xoftwarex.com` **`200`**; DNS `AAAA` `2a02:4780:59:9b85::1` fails `curl -6` connect while `curl -4` (`187.124.139.188`) reaches Nginx **`1.31.8`** | **BLOCKER (`BLK-INFRA-502`):** Edge Nginx up on IPv4; `app:9000` PHP-FPM upstream down/unreachable/stale + `/build/manifest.json` missing + `AAAA` `2a02:4780:59:9b85::1` broken |

> [!WARNING]
> **Critical Test/Browser DB Isolation Rule Verified Locally:** [`phpunit.xml`](file:///home/zendrick/projects/Clinic/phpunit.xml) targets `clinic_v2_phpunit_test`, keeping it strictly isolated from the local browser database `clinic_v2_testing` (`23` patients / `84` appointments / `13` invoices preserved after all `651` PHPUnit tests and E2E sandbox restoration). Never point `phpunit.xml` at a shared browser, staging, or clinical schema.

### 1.1 Remote Staging `HTTP 502` Operator Triage & Recovery Checklist *(Pending `BLK-INFRA-SSH`)*
Observed headers on IPv4 (`187.124.139.188`) at `2026-11-10T09:23+08:00` prove Traefik successfully routes to `dentra_staging_web` (`nginx/1.31.8` emitting custom `Referrer-Policy` / `X-Frame-Options` headers), while all dynamic/fallback PHP-FPM paths return Nginx `502` (157-byte error page) and `/build/manifest.json` returns `404`:
1. Inspect Hostinger VPS containers and logs over authorized Ops SSH or Dokploy terminal:
   - `docker ps -a --filter name=dentra_staging`
   - `docker logs --tail=200 dentra_staging_app` *(check entrypoint crash, `.composer_installing` lock, `bootstrap/cache` dev provider error, DB connection, or missing `php-fpm` listener)*
   - `docker logs --tail=200 dentra_staging_web` *(confirm exact FastCGI upstream error against `app:9000` — stale DNS IP vs connection refused)*
   - `docker logs --tail=100 dentra_staging_mysql` and `docker exec dentra_staging_redis redis-cli ping`
   - Verify whether `public/build/manifest.json` exists inside the deployed `/var/www/html` mount (`ls -la /var/www/html/public/build/manifest.json`).
2. Inspect DNS `AAAA` record for `clinicstaging.xoftwarex.com` (`2a02:4780:59:9b85::1`): either remove unused `AAAA` or configure VPS IPv6 ingress so IPv6 clients do not hit `Connection refused`.
3. Confirm Dokploy environment secrets include `XOFTWARE_WEBHOOK_SECRET` (plus optional `XOFTWARE_WEBHOOK_PREVIOUS_SECRET` during key rotations), non-empty `DB_ROOT_PASSWORD`, `DB_PASSWORD`, `REDIS_PASSWORD`, `TRUSTED_PROXIES`, and all 10 encryption/lookup keys before restarting stack.

---

## 2. Complete Inventory of All 73 Database Migrations (SHA-256 Verified)

Every migration in [`database/migrations/`](file:///home/zendrick/projects/Clinic/database/migrations) has status **`[1] Ran`** locally against both `dentra-s0-mysql` (`clinic_v2_testing` & isolated `clinic_v2_phpunit_test`) and an isolated cold-boot PHP `8.3.36` + MySQL `8.4` stack (`73/73`). Out of **73** files:
- **`72` migrations** were already committed on `origin/staging` (`140ec22`) and `41b0b93`.
- **`1` migration** (`#73`: `2026_11_09_140000_create_legacy_id_crosswalks_table.php`) is now committed cleanly in `1afce9f` (`1afce9f4148cccd933bba48395a5b5dfcbc88a2d`) for Slice 7 crosswalk & rollback tracking.
- **Remote Staging Note:** Live staging's actual `migrations` table state is **UNVERIFIED** while VPS SSH & HTTP `502` remain open. Note also that migration `#67` (`2026_11_07_193000_remediate_qa_clinic_b_synthetic_package_123.php`) and `#68..#73` (`2026_11_09_*`) must be verified via `php artisan migrate:status` before/after any remote staging deployment.

### 2.1 Pending Migrations `#67–#73` & Deterministic Rollback Safety Audit

| # | Migration File | Purpose & Scope | Production / Existing Data Guardrail | Reversible `down()` Behavior |
| :---: | :--- | :--- | :--- | :--- |
| **67** | `2026_11_07_193000_remediate_qa_clinic_b_synthetic_package_123.php` | Replace synthetic QA Clinic B package `"123"` (`1.00`) with realistic `"Comprehensive Orthodontic Metal Braces (Upper & Lower)"` (`45000.00`) | Skips immediately when `app()->environment('production')`, checks exact Clinic B `xoftware_org_id`, and aborts update unless `enrollmentCount === 0` | Restores original `"123"` (`1.00`) only in non-prod when `enrollmentCount === 0` |
| **68** | `2026_11_09_100000_add_purpose_to_appointments_table.php` | Add nullable `appointments.purpose` (`varchar(255)`) | `Schema::hasColumn` additive nullable column; zero existing data rewrite | Drops `appointments.purpose` if present |
| **69** | `2026_11_09_100001_create_patient_doctor_assignments_table.php` | Create `patient_doctor_assignments` ownership & transfer ledger | Purely additive `CREATE TABLE` with indexed FKs (`cascadeOnDelete` / `nullOnDelete`) | `Schema::dropIfExists('patient_doctor_assignments')` |
| **70** | `2026_11_09_100002_create_patient_release_logs_table.php` | Create `patient_release_logs` doctor release audit table | Purely additive `CREATE TABLE` | `Schema::dropIfExists('patient_release_logs')` |
| **71** | `2026_11_09_100003_add_encrypted_medical_alerts_to_patients_table.php` | Add nullable encrypted `allergies_ciphertext`, `medical_alerts_ciphertext`, and updater audit columns on `patients` | Purely additive nullable columns + nullable FK | Drops FK then drops the 4 added columns |
| **72** | `2026_11_09_120000_add_tdy_to_visit_treatment_ledgers_table.php` | Add `visit_treatment_ledgers.tdy` boolean flag (`default(false)`) | `Schema::hasColumn` additive column; preserves existing ledger rows | Drops `tdy` column if present |
| **73** | `2026_11_09_140000_create_legacy_id_crosswalks_table.php` | Create Slice 7 `legacy_id_crosswalks` table (`uq_crosswalk_tenant_source`, `migration_batch`, `source_checksum`, `metadata`) | Purely additive `CREATE TABLE` with tenant isolation FKs | `Schema::dropIfExists('legacy_id_crosswalks')` |

<details>
<summary>Complete 73-Migration Table with Exact SHA-256 Digests (Expand to Inspect All Checksums)</summary>

| # | Migration Filename | Git State | SHA-256 Checksum |
| :---: | :--- | :---: | :--- |
| 1 | `2026_01_01_000001_create_tenants_table.php` | Committed (`origin/staging`) | `5e1983ff8a8a5705f9cd5767b6aaa674a94db53de2ec74dc064aa64efd1bcd2c` |
| 2 | `2026_01_01_000002_create_branches_table.php` | Committed (`origin/staging`) | `d82aa27451f1f256bcc5ae6d8d940d09cda08967a32530dc245d556cd2eb1b09` |
| 3 | `2026_01_01_000003_create_users_table.php` | Committed (`origin/staging`) | `6bc6cab09b164fce0d9c3abbf0c2cb0f8e7bbd5989ccd3db4f8e8cc690a7e3ed` |
| 4 | `2026_01_01_000004_create_external_identities_table.php` | Committed (`origin/staging`) | `49ecf2ee020e0946eb80abe73da59fa7292224a8bced39fd2960991b29babab9` |
| 5 | `2026_01_01_000005_create_tenant_memberships_table.php` | Committed (`origin/staging`) | `3cd03fa575d090f69888c1fc55bb5d7abb795ed3f61fb6bba8a40177a1dd7502` |
| 6 | `2026_01_01_000006_create_branch_memberships_table.php` | Committed (`origin/staging`) | `a56f7e6b4d58213453ab0c2c99b947b93068497ab1404609868c097f006bd80d` |
| 7 | `2026_01_01_000007_create_tenant_subscriptions_table.php` | Committed (`origin/staging`) | `1f33f3c9bf589e8f0908a606f287222f4b00b0a534e2ba1a56b3ddacc9672a35` |
| 8 | `2026_01_01_000008_create_data_exports_table.php` | Committed (`origin/staging`) | `204ffa7e77395e30fd45a70385d3ae9ffa54bdc733a2d75466fa7dc689d2397a` |
| 9 | `2026_01_01_000009_create_cache_table.php` | Committed (`origin/staging`) | `20f769d3c11748c1cc42c41cd3789b0b9b2cd0db44ee22d378addac3ff8aed4f` |
| 10 | `2026_01_01_000010_create_jobs_table.php` | Committed (`origin/staging`) | `7c9c712adf4091c87bf2612f4d0dccdfa1df4501553e4ac068b83d7bd5462fa5` |
| 11 | `2026_01_01_000011_create_tenant_chart_sequences_table.php` | Committed (`origin/staging`) | `6366d62453ebebb715b3bfa31284f14ee050c8e66ada801be05d0b55ff9a0fd5` |
| 12 | `2026_01_01_000012_create_patients_table.php` | Committed (`origin/staging`) | `6e6ae2acb7fb0e7b275626b991d774647eb7262b7a4040d06548caf546c8f646` |
| 13 | `2026_01_01_000013_create_patient_branch_assignments_table.php` | Committed (`origin/staging`) | `cc565cdbeb60bd3b6625aed77accda00144bdb5e41e3fa8a0eac43546883476b` |
| 14 | `2026_01_01_000014_create_households_table.php` | Committed (`origin/staging`) | `15f1a6ed9e1584e612f6ec00271583012e27848417ab69227c49a93fb5ce3355` |
| 15 | `2026_01_01_000015_create_household_members_table.php` | Committed (`origin/staging`) | `a1288e40e52f18efe85275d30f0a21400b6cec07a32fa58716c197e7b6f86f6d` |
| 16 | `2026_01_01_000016_create_patient_portal_invitations_table.php` | Committed (`origin/staging`) | `c5f97134f98ff11c53842235383333c75fef7b6ee248c75786fed54396feecf4` |
| 17 | `2026_01_01_000017_create_patient_portal_delegations_table.php` | Committed (`origin/staging`) | `acc639f258607a642f1c76e8b8a53e4a35d7e57ebf7e2aafa24a57fb5e1b0395` |
| 18 | `2026_01_01_000018_create_sse_events_table.php` | Committed (`origin/staging`) | `db51503aa815595413ef4cf29d696b83c7eed892e6abd7e343b5af43d8d6844f` |
| 19 | `2026_01_01_000019_create_notifications_table.php` | Committed (`origin/staging`) | `daa69e0568ae7c2e6624b3ff1c7bd01675424e2b234154cf0ae99d3639fb6d15` |
| 20 | `2026_01_01_000020_create_push_subscriptions_table.php` | Committed (`origin/staging`) | `4f2327b5e59d4310ad2cd5345e4b7b65149ad0010d6bc9d5e424fa7a9c4b84cb` |
| 21 | `2026_01_01_000021_create_reminder_instances_table.php` | Committed (`origin/staging`) | `0712561d634e0b73a605201c7bc06b963b0b6eefd919ce475fdad9fd0de33913` |
| 22 | `2026_01_01_000022_create_notification_deliveries_table.php` | Committed (`origin/staging`) | `2182fddcff98b7c5ee0cde5561c99b793d7adca8a3c2d488365fe77f089d54b5` |
| 23 | `2026_01_01_000023_add_claim_and_provider_fields_to_notification_deliveries_table.php` | Committed (`origin/staging`) | `4571371ca840a0eedb9dbf774813741f3b950eacdbd83a587cb0ec5376007778` |
| 24 | `2026_01_01_000024_add_tenant_id_to_push_subscriptions_table.php` | Committed (`origin/staging`) | `4bf485ff4c3c039caac625675536248842c94ac634e81d36dde4d97d08742bf3` |
| 25 | `2026_01_01_000025_create_processed_webhook_events_table.php` | Committed (`origin/staging`) | `abefa5bef4840fd57e8686d872e4275304043223b69db77eacb85ca0315a6758` |
| 26 | `2026_01_01_000026_create_tenant_support_access_grants_table.php` | Committed (`origin/staging`) | `1adbf0c9c8838dea8f3c878ba077d6f44543af0bd7a62c0141e78af2c4539f2f` |
| 27 | `2026_01_01_000027_create_tenant_provider_configs_and_credentials_tables.php` | Committed (`origin/staging`) | `1da75e6b057023d131dd9a845a2874c73f87230145b7743a631ce6eb01c52718` |
| 28 | `2026_01_01_000028_create_communication_consents_tables.php` | Committed (`origin/staging`) | `0ccd6185e488b4892bf04d4109d8613786378839b1d38793b7af55afddc924f7` |
| 29 | `2026_01_01_000029_create_provider_delivery_events_table.php` | Committed (`origin/staging`) | `3ca817d7a0729107118babb469da0ce143fc530e575c1b4363dbfe5b73f67384` |
| 30 | `2026_01_01_000030_create_notification_templates_table.php` | Committed (`origin/staging`) | `3bcad5576c42999be59c4112e2de384037742385c360be8c4f5990bd4854e147` |
| 31 | `2026_01_01_000031_create_tenant_message_quotas_table.php` | Committed (`origin/staging`) | `cb248b93cd93e5030f62a81f9d22b9299b0204870d4e9369e8ab4ab3724c5df6` |
| 32 | `2026_01_01_000032_add_delivery_outcome_to_notification_deliveries_table.php` | Committed (`origin/staging`) | `f4bfdfd17aac1a5c9a3463b6c6cc3f3c2a82e50d2c7684be2ca9caef4ab49c2c` |
| 33 | `2026_01_01_000033_create_personal_access_tokens_table.php` | Committed (`origin/staging`) | `5a9c64d94d29ec6c435625b8a4d0d3c898b9bad042b5a3ac64f11d39c2b3610f` |
| 34 | `2026_01_01_000034_create_dentist_profiles_table.php` | Committed (`origin/staging`) | `71896ae44497c92189a37147d40c65c19d6c3127577614cc7f402adeb6fb734a` |
| 35 | `2026_01_01_000035_create_dentist_schedules_table.php` | Committed (`origin/staging`) | `0cc95f088257968894bb4851e5c9619c3282b69fb1f327499e2e28b4aa5cb924` |
| 36 | `2026_01_01_000036_create_appointments_table.php` | Committed (`origin/staging`) | `9a8343fbcea9f57104565cf76bb4d747e4e5223720301c402c0e3d5d7c5e460e` |
| 37 | `2026_01_01_000037_s1_07_1c_realtime_calendar_support.php` | Committed (`origin/staging`) | `7b683ddca02721e52f5505ab55ade2159804625b32328da857e1ddc49b480e3e` |
| 38 | `2026_01_01_000038_s1_07_1d_calendar_invalidation_fields.php` | Committed (`origin/staging`) | `d8eea6c1b003e4d9d7896a5efc0079e9ce684f900575975dc59259ad30b22900` |
| 39 | `2026_01_01_000039_create_walk_in_intakes_table.php` | Committed (`origin/staging`) | `cb9584f3a7db0c4ce75705c93087fac7825cde062c118a69dbbbeb3be676c410` |
| 40 | `2026_01_01_000040_create_appointment_status_histories_table.php` | Committed (`origin/staging`) | `2874c582c6ad2b8abbbe30724c65e2d99678607a29606065c7bdffd662bc1b6e` |
| 41 | `2026_01_01_000041_add_queue_status_to_dentist_profiles_table.php` | Committed (`origin/staging`) | `01ce86930d2f459e5e63931b9aac6665ca1716ec5f0854f2889115cb098f9867` |
| 42 | `2026_01_01_000042_create_dentist_status_logs_table.php` | Committed (`origin/staging`) | `e43d16efe3eca34b8282c2d89b7784e65763e21d0af882e7c5c905db74f78d88` |
| 43 | `2026_01_01_000043_create_queue_tickets_table.php` | Committed (`origin/staging`) | `985f25ddb336718e268676095a8cdedab44f276e8a0be629a9377a0c8710c5e5` |
| 44 | `2026_01_01_000044_create_queue_ticket_counters_table.php` | Committed (`origin/staging`) | `514bd4595de590193323b5d45becef32775836852cc081d35b97c9857e7d24b1` |
| 45 | `2026_01_01_000045_create_queue_assignment_logs_table.php` | Committed (`origin/staging`) | `dbfdf34672698cf3430c633901e730f56e29865c7ac27e5b005ef8cfa23638b3` |
| 46 | `2026_01_01_000046_add_queue_ticket_id_to_calendar_change_events_table.php` | Committed (`origin/staging`) | `07d02518941fa10bbfd1ce4faefad85c92627babb1b2ce5b15f9cc7ebb0a9062` |
| 47 | `2026_01_01_000047_create_patient_visits_table.php` | Committed (`origin/staging`) | `d3eb2fe6d2505ded80d5d509303184250c45dcc1b106ae1d38ec302df368c62a` |
| 48 | `2026_01_01_000048_create_dentist_chair_sessions_table.php` | Committed (`origin/staging`) | `7d162e9c765016ac9d251962e88ae38e259d88d8e5e6df79d910efe033684fa2` |
| 49 | `2026_01_01_000049_add_visit_id_to_queue_tickets_table.php` | Committed (`origin/staging`) | `16f205466c23a3a8c83d7155e209fe82ccab7d952c7b81cb7bc7325515b5aabe` |
| 50 | `2026_01_01_000050_create_clinical_notes_table.php` | Committed (`origin/staging`) | `3cc04333e2713a44eff804921df1f9b2f58fd2a1497101ac5d14236f2d2039c6` |
| 51 | `2026_01_01_000051_create_appointment_tokens_table.php` | Committed (`origin/staging`) | `8646252152967ca18ab1fafa39011925f2f0e20d13120bfe9eef8b61d3007117` |
| 52 | `2026_01_01_000052_create_visit_attachments_table.php` | Committed (`origin/staging`) | `f4ed3dc5e4036c047e903acc2207917a1510f32239595a74754051af0155d172` |
| 53 | `2026_01_01_000053_create_visit_treatment_ledgers_table.php` | Committed (`origin/staging`) | `a816b633cd182d296297910248d575cc2653c77c593dec2078a17ee869fad474` |
| 54 | `2026_01_01_000054_create_ledger_edit_logs_table.php` | Committed (`origin/staging`) | `e7dfe0592d84843bad5d405d9fed2f753282d65997afebd2b03b300d36acee22` |
| 55 | `2026_01_01_000055_add_completion_and_followup_to_patient_visits_table.php` | Committed (`origin/staging`) | `0544b1ced766c27b635b59722443a1add29b764dbaa6995b5ac703b0d97535ac` |
| 56 | `2026_01_01_000056_create_patient_tooth_records_table.php` | Committed (`origin/staging`) | `9de786b74bc6c522399e8f3d7717b1d2c9f03982705454d282a9ba26392d51d3` |
| 57 | `2026_01_01_000057_create_procedure_templates_table.php` | Committed (`origin/staging`) | `0963064ac094c9cb83b167aeb94b1935a3a0a14248d3c6681c8aa5cc37d30c9e` |
| 58 | `2026_01_01_000058_create_invoices_and_payments_tables.php` | Committed (`origin/staging`) | `fa6ee3447045d285b9591073b14d8564d2762d42b617e433c731e52470d6134d` |
| 59 | `2026_01_01_000059_create_clinic_packages_and_enrollments_tables.php` | Committed (`origin/staging`) | `bade8f3814fe45aa767ad0a462211888a6e7e2135df890845f0d68159f3e7be0` |
| 60 | `2026_01_01_000060_add_suspended_to_tenant_subscriptions_status_enum.php` | Committed (`origin/staging`) | `ab3e0c8375fb6768acb3e2ecf9d62846d68293fc1211eeb0780d4b030670df81` |
| 61 | `2026_01_01_000061_add_subscription_version_to_tenant_subscriptions_table.php` | Committed (`origin/staging`) | `1671ef96b6a283d67f49d7cf3d0b208ee1d448943d6a02aa3f7bb2294bdd86b3` |
| 62 | `2026_01_01_000062_create_clinical_follow_ups_and_preferences_tables.php` | Committed (`origin/staging`) | `fa156c29238f3e25ddc8d562cf122cc711013df1b60cb05f3964fdc23b26e7bf` |
| 63 | `2026_01_01_000063_create_security_audit_events_table.php` | Committed (`origin/staging`) | `90a5c636d286f28fae3b66b4efa203fb19b624a7fa85517b0fe195d282341057` |
| 64 | `2026_01_01_000064_create_workforce_invitations_and_extend_team_tables.php` | Committed (`origin/staging`) | `f807a9736d2ca0448b69ee3237cdda624150aa1a0fb5bfb40041c5deb5aedff8` |
| 65 | `2026_01_01_000065_add_flexible_operations_mode_and_branch_capabilities.php` | Committed (`origin/staging`) | `5b673eb671d6d37b6375d835c770c38fc70e27342e99a39fefdfe568bf8b06e4` |
| 66 | `2026_01_01_000066_add_reply_to_email_to_tenants_and_branches.php` | Committed (`origin/staging`) | `00dcef6ca48d7d0f7621079673212b82871f5fb0658b76fde6c270f844a8cfc0` |
| 67 | `2026_11_07_193000_remediate_qa_clinic_b_synthetic_package_123.php` | Committed (`origin/staging`) | `9f6581f44788287157bfa516c1736c916e65f946eb9f18f02a671b257bcc6a2c` |
| 68 | `2026_11_09_100000_add_purpose_to_appointments_table.php` *(Slice 2)* | Committed (`origin/staging`) | `c84c8b35291ae512f3fa861fee77b572b4c2701b4fa316617be4259fb420b9f3` |
| 69 | `2026_11_09_100001_create_patient_doctor_assignments_table.php` *(Slice 1)* | Committed (`origin/staging`) | `417f9918cb7a4da004379199beb7ab2a7ae81e4b315c6579cecfcb811854f061` |
| 70 | `2026_11_09_100002_create_patient_release_logs_table.php` *(Slice 1)* | Committed (`origin/staging`) | `91ae1fb184a561003bf391e1d6faf306794e2fe0b7edbbf936810d9212d1fca0` |
| 71 | `2026_11_09_100003_add_encrypted_medical_alerts_to_patients_table.php` *(Slice 1)* | Committed (`origin/staging`) | `2af20d9a0af120d6d51e92dc866da2c195a31aea914d2010dcf5fd89ae5ef77e` |
| 72 | `2026_11_09_120000_add_tdy_to_visit_treatment_ledgers_table.php` *(Slice 4)* | Committed (`origin/staging`) | `238ce790b8752a25d9f6ee97de6b77fdd09905bfc6fff810ae59d332bc3dc0eb` |
| **73** | **`2026_11_09_140000_create_legacy_id_crosswalks_table.php`** *(Slice 7)* | **UNCOMMITTED (`??` in working tree)** | **`e83a2129fca91e9bc8f7dfb2571090d44f708b1cba79f080a3111b3c731156a4`** |

</details>

---

## 3. Environment-Specific Configuration Audit & Drift Check

Cross-checking [`.env.example`](file:///home/zendrick/projects/Clinic/.env.example), [`config/services.php`](file:///home/zendrick/projects/Clinic/config/services.php), [`config/filesystems.php`](file:///home/zendrick/projects/Clinic/config/filesystems.php), [`bootstrap/app.php`](file:///home/zendrick/projects/Clinic/bootstrap/app.php), [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml), and [`docker/php/entrypoint.sh`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh) identifies the exact variables and path invariants operators must validate prior to starting `dentra_staging`:

| Config Group | Exact Keys / Settings Verified in Code | Hardening Fixes Applied (`2026-11-10`) & Staging Pre-Flight Checks | Staging / Production Pre-Flight Action |
| :--- | :--- | :--- | :--- |
| **Core App, Build Context & Proxy** | `APP_NAME`, `APP_ENV`, `APP_KEY`, `APP_DEBUG=false`, `APP_URL`, `TRUSTED_PROXIES`, `.dockerignore` | Added `TRUSTED_PROXIES=*` to [`.env.example`](file:///home/zendrick/projects/Clinic/.env.example) and added [`.dockerignore`](file:///home/zendrick/projects/Clinic/.dockerignore) excluding `.env*`, `.git`, `vendor`, `node_modules`, `storage`, `bootstrap/cache/*.php`, `public/build`, `test-results` from Docker image build contexts | Ensure `APP_DEBUG=false` (`local` dev login harness hard-disabled in non-local/non-testing envs) and set Dokploy `TRUSTED_PROXIES` CIDR cleanly |
| **Database, Redis & Healthchecks** | `DB_HOST`, `DB_PORT=3306`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_ROOT_PASSWORD`, `REDIS_HOST`, `REDIS_PASSWORD`, `CACHE_STORE=redis`, `QUEUE_CONNECTION=redis`, `SESSION_DRIVER=redis` | Added `DB_ROOT_PASSWORD=` & blank `REDIS_PASSWORD=` (replacing `"null"` literal `--requirepass` hazard) to `.env.example`; hardened [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml) (`app` healthcheck checks `127.0.0.1:9000` + `db:monitor` with `start_period: 150s`, `web`/`worker`/`scheduler` `depends_on: app: service_healthy`, `mysql` uses `SELECT 1`, `redis` uses `--no-auth-warning`) | Confirm non-empty `DB_ROOT_PASSWORD`, `DB_PASSWORD`, `REDIS_PASSWORD` across `app`, `worker`, `scheduler`, `mysql`, and `redis` containers |
| **Field Encryption & Blind Indexes (Critical)** | `EMAIL_ENC_KEY_V1`, `EMAIL_LOOKUP_KEY_V1`, `PHONE_ENC_KEY_V1`, `PHONE_LOOKUP_KEY_V1`, `CLINICAL_ENC_KEY_V1`, `PATIENT_EMAIL_ENC_KEY_V1`, `PATIENT_EMAIL_LOOKUP_KEY_V1`, `PATIENT_PHONE_ENC_KEY_V1`, `PATIENT_PHONE_LOOKUP_KEY_V1`, `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1` | Present in `.env.example`, zero defaults. Loss or mismatch breaks all encrypted PHI & deterministic search HMACs | Back up ALL 10 32-byte base64 cryptographic keys securely in hardware/vault **outside** the database before deploy or migration; **never overwrite existing keys** |
| **Central Xoftware X OIDC & Webhook Integration** | `XOFTWARE_INTEGRATION_ENABLED`, `XOFTWARE_ISSUER`, `XOFTWARE_IDENTITY_URL`, `XOFTWARE_TOKEN_URL`, `XOFTWARE_CLIENT_ID`, `XOFTWARE_CLIENT_SECRET`, `XOFTWARE_REDIRECT_URI`, `XOFTWARE_JWKS_URL`, `XOFTWARE_WEBHOOK_SECRET`, `XOFTWARE_WEBHOOK_PREVIOUS_SECRET`, `XOFTWARE_WEBHOOK_ISSUER` | Added all 11 `XOFTWARE_*` vars (including `XOFTWARE_WEBHOOK_PREVIOUS_SECRET` grace rotation key) to [`.env.example`](file:///home/zendrick/projects/Clinic/.env.example) and [`config/services.php`](file:///home/zendrick/projects/Clinic/config/services.php) | Populate every `XOFTWARE_*` value accurately in staging Dokploy secrets; confirm clock skew `< 300s` (NTP sync) for webhook replay protection |
| **Container Entrypoint, Nginx DNS & Private Storage** | [`config/filesystems.php`](file:///home/zendrick/projects/Clinic/config/filesystems.php#L33-L39) `disks.local.root = storage_path('app/private')` (`tenants/{tenant_id}/encounters/{visit_id}/...`) | Fixed [`docker/php/entrypoint.sh`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh) (`100755` git mode + explicit `/bin/sh` entrypoint + `storage/app/private` creation + dev-only `bootstrap/cache/packages.php` auto-clean under `--no-dev`); updated [`docker/nginx/default.conf`](file:///home/zendrick/projects/Clinic/docker/nginx/default.conf) with `resolver 127.0.0.11 valid=10s ipv6=off` + dynamic `$php_fpm_upstream` (verified live across `app` IP swap in PHP `8.3.36` test) | Ensure `storage/app/private` exists, is writable by `www-data` in `app`/`worker`, is NEVER symlinked into `public/storage`, and is included in every filesystem backup |
| **SMTP Mail Transport** | `MAIL_MAILER=smtp`, `MAIL_SCHEME=smtps`, `MAIL_HOST`, `MAIL_PORT=465`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`, `MAIL_REPLY_TO_ADDRESS` | Real SMTP configured (`mail5009.site4now.net:465`); staging/UAT tests must use synthetic `@synthetic.staging.dentra.ph` / safe catch-all or log/sandbox SMTP | Prevent staging test runs from emailing real patient addresses (`--sanitize` masks imported emails) |

---

## 4. Database & Private-File Backup Plan + Proven Isolated Restore Proof

### 4.1 Structured `--backup-proof` Contract (`MigrateLegacyClinicDataCommand`)
Live SQL imports on `staging` or `production` fail closed (`BACKUP_PROOF_REQUIRED`) unless passed `--backup-proof=/path/to/backup_manifest.json` matching every validation invariant in [`MigrateLegacyClinicDataCommand::validateBackupManifest()`](file:///home/zendrick/projects/Clinic/app/Console/Commands/MigrateLegacyClinicDataCommand.php#L314-L415):

- **Required Non-Empty Strings (Non-Future Timestamps):** `backup_id`, `source_environment`, `database_name`, `created_at`, `restoration_target`, `restoration_verified_at`.
- **Cryptographic Digests:** `db_dump_sha256` (`64`-char hex), optional `source_sql_sha256` (must byte-match `--source` SHA-256 -> else aborts `BACKUP_PROOF_SOURCE_MISMATCH`), `attachments_included` (bool) + `attachments_archive_sha256` (`64`-char hex when `true`, or `attachments_omission_reason` / `attachments_file_count: 0`).
- **Mandatory Restoration Proof:** `isolated_restore_verified` strictly `=== true` AND non-empty `restoration_summary` (table count, row-count verification, attachment check).

### 4.2 Proven Local Isolated Backup & Restoration Drill (Directly Executed `2026-11-10`)
- **Database Dump Verified:** `mysqldump --single-transaction --routines --triggers --hex-blob` on synthetic `clinic_v2_testing`:
  - **Size:** `377,805` bytes
  - **SHA-256 (`db_dump_sha256`):** `3ca92737a5781b94d8ed811eb218aedb0cc563292d65f8da8c612e87b292de3e`
- **Private Attachment Storage Archive Verified:** `tar -czf` over `/app/storage/app/private`:
  - **Size:** `2,443` bytes (`37` private files archived)
  - **SHA-256 (`attachments_archive_sha256`):** `57e712ededf9b5f8a780c3d1418f7e734053e802c826321d297d8fd6b2d3df81`
- **Isolated Schema Restoration (`clinic_v2_restore_verify`):**
  - Restored full dump into disposable isolated schema `clinic_v2_restore_verify`; independently compared against live `clinic_v2_testing`:
    - **Tables:** `73 = 73`
    - **Exact Row Parity:** `patients: 21 = 21`, `appointments: 57 = 57`, `queue_tickets: 3 = 3`, `patient_visits: 30 = 30`, `invoices: 10 = 10`, `clinic_packages: 6 = 6`.
- **Structured `--backup-proof` Dry-Run Against Real 65-Table Dump (`clinic_db.sql`):**
  - Ran `php artisan dentra:migrate-legacy --source=/tmp/clinic_db_proof.sql --backup-proof=/tmp/backup_manifest_proof.json --dry-run --sanitize --json`
  - **Result:** Exited `0`, `reconciled: true`, `conflicts: []`, `isolated_restore_verified: true`, `backup_proof_sha256: fb06b8db2c4632d4521012bc4ce7fbc7677dec363fb41f40652583eb648df8f7`, `schema_tables_count: 65`, `crosswalk_count: 0`.
  - **Zero-Write Verification Post-Dry-Run:** Verified `clinic_v2_testing` remained untouched (`patients=21, appointments=57, invoices=10, legacy_id_crosswalks=0`). Disposable schema and `/tmp/*proof*` artifacts cleanly removed.

---

## 5. Controlled Staging Deployment, Authorized Synthetic Testing & Rollback Runbook

### 5.1 Pre-Deploy & Staging Recovery Sequence *(Blocked Until VPS SSH Access & Ops Sign-Off)*
1. **Acquire SSH Access & Capture Baseline:** Connect via authorized Ops SSH key to Hostinger VPS (`187.124.139.188`), inspect `docker ps -a`, `docker logs dentra_staging_web`, `docker logs dentra_staging_app`, `docker logs dentra_staging_worker`, `docker logs dentra_staging_mysql` to diagnose current **`HTTP 502`**, and record currently deployed Git commit SHA + Docker image digest.
2. **Take Full Staging Backup Before Touching Code/Schema:**
   - Dump `dentra_staging` DB (`--single-transaction --routines --triggers --hex-blob`) + archive `/var/lib/docker/volumes/dentra_staging_app_storage/_data/app/private`.
   - Restore both into an isolated staging-verify schema/directory, verify SHA-256 digests and table/row counts, and generate the signed `backup_manifest.json`.
3. **Commit & Push Audited Release Candidate cleanly:** Commit reviewed working-tree changes (including migration `#73` `2026_11_09_140000_create_legacy_id_crosswalks_table.php` and Slices 1–7 fixes) on `staging`, verify clean `git status`, build Vite bundle (`npm run build`), verify PHP `8.3` container build.
4. **Controlled Additive Deploy:** Deploy via Dokploy (`docker-compose.dokploy.yml`), verify `php artisan migrate --force` applies pending migrations cleanly (`73/73 [Ran]`), restart `app`, `worker`, and `scheduler`, ensure `storage/app/private` ownership (`www-data:www-data`), and confirm `https://clinicstaging.xoftwarex.com/api/health` + `/health` return **HTTP 200** (`database: ok`, `migrations: ok`, `cache_queue: ok`).
5. **Authorized Synthetic Staging QA Seed *(Non-Production Only)*:**
   - Preview first: `php artisan dentra:seed-three-clinics --dry-run` (never run on production; blocked automatically by `app.env === 'production'`).
   - Apply idempotently on staging: `php artisan dentra:seed-three-clinics --apply`.
6. **Execute Full Human Operator UAT (`10-CLINIC-OPERATOR-UAT-PACK.md`):** Complete `UAT-OWN`, `UAT-ADM`, `UAT-REC`, `UAT-DOC`, `UAT-BIL`, `UAT-EXP`, `UAT-STR`, `UAT-E2E-01`, optional sanitized non-prod `UAT-MIG-01`, and obtain all Section 4 & Section 5 signatures.

### 5.2 Reversible Release & Deterministic Rollback Criteria
Trigger immediate **Rollback / Freeze** if ANY condition below occurs:
- **Trigger 1:** `https://clinicstaging.xoftwarex.com/health` fails HTTP `200`, `5xx` rate spikes > `1%`, queue worker crashes repeatedly, or encryption key mismatch causes `DecryptException`.
- **Trigger 2:** Cross-tenant/branch leak, read-only bypass (`Clinic B` writes returning non-403), or Starter plan access leak.
- **Trigger 3:** Any `reconciled: false` or unexpected conflict during authorized dry-run/staging import.
- **Database & App Rollback Actions:**
  1. Put app in maintenance mode (`php artisan down --retry=60`), stop `worker`/`scheduler`.
  2. If rollback targets an imported legacy migration batch **only**: run `php artisan dentra:migrate-legacy --rollback --batch=<BATCH_ID> --tenant=<SLUG>` (atomic DB delete via `legacy_id_crosswalks` while preserving `reused_existing` records, followed by safe tenant-scoped disk file cleanup).
  3. If rollback targets a release deployment or schema change: redeploy the last known good Git SHA/Docker image tag and restore the pre-deploy `mysqldump` + `app/private` tarball verified in Step 2 (re-confirming encryption keys match snapshot).

### 5.3 Post-Deploy Monitoring & Incident Response Checklist
- **Edge & Runtime Health:** Monitor `/health` & `/api/health` (`200 OK`), Nginx `502`/`504` counters, PHP-FPM child pool saturation, and Redis memory usage (`noeviction`, `256mb` limit).
- **Queue & Notifications:** Check failed jobs (`queue:failed`), Redis queue depth (`high,default,clinical,billing,notifications`), and `notification_deliveries` (`failed_retryable` / `failed_terminal`) rate.
- **Security & Audit Alarms:** Monitor `security_audit_events` for unexpected `legacy.sql_migration.conflict_aborted`, webhook `401` signature spikes, `INTERNAL_SECURITY_INVARIANT_VIOLATION` (`500`), or repeated `403` authorization denials.

---

## 6. Separate Cross-Workstream Dependencies & Explicit Blockers (`WS2` / Infrastructure)

**Strict Boundary Compliance:** All items below require separate authorization outside WS1 app implementation. **WS1 must not modify `/home/zendrick/projects/Xoftware_X` or bypass webhook security (`ValidateWebhookSecurity.php` / `WebhookSecurityService.php`).**

| Dependency / Blocker ID | Classification | Observed Evidence | Required Resolution Owner | Impact on Release |
| :--- | :--- | :--- | :--- | :--- |
| **BLK-INFRA-502** | Infrastructure / Live Staging Gateway | Probed `2026-11-10T09:23+08:00`: `nginx/1.31.8` serves `/robots.txt` **`200`**, `/favicon.ico` **`204`**, `/.env` **`403`**, `/build/manifest.json` **`404`**, while `/manifest.json`, `/images/...`, `/health`, and `/api/health` return **`HTTP/2 502`** (IPv6 `AAAA` `2a02:4780:59:9b85::1` connection refused) | VPS / DevOps Owner | **Blocks staging deploy check, SSO testing, and live UAT** |
| **BLK-INFRA-SSH** | Infrastructure Credential Boundary | VPS (`187.124.139.188`) SSH authentication unavailable to workspace | Infrastructure / VPS Owner | **Blocks remote container inspection, live backup proof, and remote deploy** |
| **CR-2026-11-09-01** *(WS1 Hardened — Joint Pending)* | Shared Integration (WS2 -> WS1 Proposal) | **WS1 implemented & unit/feature tested (`WebhookSecurityTest` + `HealthCheckController`):** dual-key grace rotation (`XOFTWARE_WEBHOOK_PREVIOUS_SECRET`), dynamic `v1`/`v2` & `X-Signature-HMAC-SHA256` fallback, `timestamp_drift_exceeded` vs `signature_mismatch` diagnostic `reason`. **Remaining pending:** asymmetric Ed25519 JWS header verification (`X-Signature-Ed25519` / `aud=satellite:{deployment_uuid}` + `payload_digest`) & Dokploy VPS `XOFTWARE_WEBHOOK_SECRET` sync | Joint WS1 + WS2 / DevOps Owner | Live Dokploy secret sync & Ed25519 JWS verification required before closing proposal end-to-end |
| **CR-001** *(WS1 Hardened — Joint Pending)* | Shared Integration (WS2 -> WS1 Proposal) | **WS1 implemented & feature tested (`SubscriptionLifecycleReconciliationTest`):** `WebhookController` processes `entitlement.updated` with bound `subscription_uuid` lookup fallback, fail-closed `granted=false` revocation, anti-reactivation/version/timestamp guards, instant `CapabilityResolverService` fingerprint invalidation, and indexed-list `hasEntitlement()`. **Remaining pending:** live joint Maya sandbox renewal propagation test (`synthetic_org_renewal_reconciled`) once staging recovers | Joint WS1 + WS2 Owners | Blocks live Central `entitlement.updated` consumption after Maya renewal until joint staging test passes |
| **MSG-GATE-01** *(Locked)* | Future Roadmap Boundary | [`07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md`](./07-MESSENGER-FIRST-ARCHITECTURE-SPEC.md) stays `SPECIFICATION_COMPLETE — IMPLEMENTATION_GATED` behind [`06-NEW-ROADMAP-GATE.md`](./06-NEW-ROADMAP-GATE.md) | Clinic Owner Post-Parity Sign-Off | Zero Meta tokens/webhooks provisioned during stabilization |

**Final Verdict:** Local application code, PHP `8.3.36` cold-boot deployment parity, security invariants, regression suites (**`651/651`** PHPUnit `[3,958 assertions]`, **`120/120`** Security/Isolation `[654 assertions]`, **`62/62`** PHP `8.3.36` smoke `[622 assertions]`, **`47/47`** Vitest, **`10/10`** 8-spec Playwright E2E, **`0`** TS errors, **`871`** Vite modules), and isolated local DB+attachment backup/restore verification support promoting DENTRA V2 as a **Local Release Candidate**. **Remote staging deployment, live legacy SQL import, and production cutover remain `NO-GO (BLOCKED)`** pending resolution of `BLK-INFRA-502`, `BLK-INFRA-SSH`, remote `--backup-proof` generation, joint `CR-001`/`CR-2026-11-09-01` staging verification, and human operator sign-off on [`10-CLINIC-OPERATOR-UAT-PACK.md`](./10-CLINIC-OPERATOR-UAT-PACK.md).

