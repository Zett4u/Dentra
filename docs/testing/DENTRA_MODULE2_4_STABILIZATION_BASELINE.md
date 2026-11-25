# DENTRA V2 — Module 2.4 Stabilization Baseline

**Document ID:** `docs/testing/DENTRA_MODULE2_4_STABILIZATION_BASELINE.md`
**Phase:** Module 2.4 — Phase A (Pre-Stabilization Environment & Git Baseline)
**Date:** `2026-11-25`
**Parent Task:** [`WS1-010-Authorization.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Tasks/WS1-010-Authorization.md)

---

## 1. Git & Packaging Baseline (Captured Prior to Module 2.4 Edits)

| Item | Observed Value | Status |
|---|---|---|
| **Branch** | `staging` | **Verified** |
| **Local `HEAD`** | `65bea932a0a6c4f4e816f8250595c2eb3b22de4e` | **Verified** |
| **Upstream (`origin/staging`)** | `91cca38a025393e5dc344a17e1f22a11aa0b969c` | **Verified** (`3` local commits ahead: `ea78045`, `88cc623`, `65bea93`) |
| **`git diff` / `git diff --cached`** | `0` unstaged / `0` staged code diffs at baseline *(excl. pre-existing `04-account-menu-1440x900-desktop.png`)* | **Verified** |
| **Post-Commit Uncommitted Docs** | `6` `.md` docs (`DENTRA_MODULE2_3_2_*`, `DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md`, `DENTRA_MODULE2_3_3_*`) | **Preserved** |
| **Option B PNG Evidence (`docs/testing/evidence/`)** | `98` files (`15,033,113` bytes; `15` tracked unchanged, `1` modified, `82` untracked) | **Preserved & Verified (`0` mismatches)** |

---

## 2. Local Docker Stack, Database, Redis & Build State

| Component | Observed Baseline | Status |
|---|---|---|
| **`dentra-web`** (`dentra-s0-php82:latest`) | Running (`Up 4 hours`), HTTP `:8000` (`GET /login` -> `200`), PHP mods: `openssl pdo_mysql sodium` | **Running** *(note: `phpredis` absent in local container)* |
| **`dentra-s0-mysql`** (`mysql:8.4`) | Running (`Up 4 hours`); schemas: `clinic_v2_testing`, `clinic_v2_phpunit_test`; `php artisan db:monitor --max=100` -> `[1] OK` | **Running** |
| **`dentra-s0-redis`** (`redis:7-alpine`) | Running (`Up 4 hours`); `redis-cli ping` -> `PONG` | **Running** |
| **`public/build/manifest.json`** | `71K` (`Nov 25 00:33`); rebuilt cleanly during Phase F (`71.83 kB`, `3588` modules) | **Verified** |
| **`storage/logs/laravel.log`** | **`153M`** (`Nov 25 00:58`) dominated by repeating `local.INFO: Redis stream read fallback to MySQL` (`RedisStreamService.php:116`) | **Investigated (`BLK-STG-05`)** |
| **Root Host Disk Usage (`df -h /`)** | `/dev/sdd`: `1007G` total, `20G` used, `937G` avail (`2%`) | **Healthy Locally** |
| **Local `.env` Profile** | `APP_ENV=local`, `APP_DEBUG=true`, `CACHE_STORE=database`, `QUEUE_CONNECTION=sync`, `SESSION_DRIVER=database`, `SESSION_SECURE_COOKIE=true`, `LOG_CHANNEL=stack`, `LOG_STACK=single`, `XOFTWARE_INTEGRATION_ENABLED=false` | **Observed** |

---

## 3. Preserved Baseline Forensic Database Records (`clinic_v2_testing`)

Captured prior to and verified intact after all Module 2.4 execution:
1. `invoices.id = 5` (`INV-20261124-0001`, `total_amount = 30.00`, `amount_paid = 30.00`, `balance_due = 0.00`, `finalized`, `paid`, `updated_at = 2026-11-24 07:29:18`)
2. `invoice_items.id = 3` (`invoice_id = 5`, `line_total = 30.00`, `updated_at = 2026-11-24 07:29:18`)
3. `payment_transactions.id = 3` (`PAY-20261124-0001`, `amount = 30.00`, `payment`, `cash`, `updated_at = 2026-11-24 07:29:18`)
4. `package_payments.id = 3` (`amount_paid = 30.00`, `completed`, `updated_at = 2026-11-24 07:29:18`)
5. `patient_packages.id = 1` (`remaining_balance = 0.00`, `COMPLETED`, `updated_at = 2026-11-24 07:29:18`)
6. `patient_visits.id = 25` (`completed`, `receipt_number = INV-20261124-0001`, `total_billed = 30.00`, `total_paid = 30.00`, `updated_at = 2026-11-24 07:29:18`)
7. `security_audit_events.id = 4451` (`clinical_encounter.completed`, `resource_id = 25`, `created_at = 2026-11-24 07:29:19`)

---

## 4. Baseline Blockers Carried Into Module 2.4

- `BLK-STG-01` (Uncommitted post-Commit-3 docs + Option B PNG archive; Module 2.4 adds `InvoiceShow.tsx` + `InvoiceShow.test.tsx` fix)
- `BLK-STG-02` (Staging DB & storage backup + scratch restore verification pending external VPS access)
- `BLK-STG-03` (Staging QA-CLINIC-A/C synthetic subscription check/renewal pending live Central/Staging coordination)
- `BLK-STG-04` (Live Dokploy env, Nginx/PHP header overlap, Traefik HTTPS, Xoftware X OIDC/M2M/Webhook runtime verification)
- `BLK-STG-05` (`LOG_STACK=single`, `laravel.log` 153M local rotation gap, worker/scheduler healthcheck & alert channel gaps)
- `BLK-STG-06` (`InvoiceShow.tsx:123-124` `TS2339` failing `npx tsc --noEmit` — **Targeted & Fixed in Module 2.4 Phase F**)
