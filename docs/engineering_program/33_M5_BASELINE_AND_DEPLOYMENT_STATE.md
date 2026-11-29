# DENTRA V2 — MILESTONE M5: BASELINE AND DEPLOYMENT STATE
**Document:** `33_M5_BASELINE_AND_DEPLOYMENT_STATE.md`  
**Milestone:** M5 — Universal Email Delivery Recovery, End-to-End Verification & Staging Certification  
**Captured At:** 2026-11-29 22:11 +08:00  
**Target Staging URL:** `https://clinicstaging.xoftwarex.com`  
**Production Status:** STRICTLY PROHIBITED — UNTOUCHED  

---

## 1. Verified Git State & Branch Ancestry

| Reference | Commit SHA | Verified State |
| :--- | :--- | :--- |
| **Previous HEAD (`audit/m4-universal-email-nonblocking`)** | `e5380f780cc629b57359a49f0e9a9bed466810ee` | Local only — NOT merged or pushed to `staging` |
| **Local `staging` branch** | `fa7999af41dd11b7ec306e517ee563099893bb08` | Matches `origin/staging` (M3 docs + M3 code `fb31fa6`) |
| **Remote `origin/staging`** | `fa7999af41dd11b7ec306e517ee563099893bb08` | Live staging baseline (M3 Dokploy deployment `OkPrGWWMKiO1LP_gsAmNc`) |
| **M3 Feature Commit (`fix/chairside-payment-audit`)** | `fb31fa6f29a2a5534d68183509a86e9b96db9273` | Ancestor of `fa7999a` (deployed to staging in M3) |
| **Active M5 Working Branch** | `fix/m5-universal-email-recovery` | Branched from `audit/m4-universal-email-nonblocking` (`e5380f7`) |

**Ancestry verification (`git rev-list --left-right --count staging...HEAD`):**
- `staging` is `0` commits ahead of `e5380f7`.
- `e5380f7` is `1` commit ahead of `staging` (`fa7999a`).
- Fast-forward ancestry from `staging` → `e5380f7` → M5 commits is completely clean.

---

## 2. Are M4 Fixes Already Present on Staging?

**NO.**
- `origin/staging` (`fa7999a`) predates `e5380f7`.
- Therefore, the M4 patient email decryption fix in `TransactionalEmailService.php` is **not yet deployed to `https://clinicstaging.xoftwarex.com`**.
- **Staging promotion IS required** once M5 local investigation, remediation, automated testing, and frontend verification complete and the user explicitly authorizes promotion.

---

## 3. Staging Environment Reachability Check (Read-Only)

- Attempted read-only SSH probe (`ssh -o BatchMode=yes root@187.124.139.188`) from local workspace: **Permission denied (publickey,password)** (no non-interactive root SSH key present in current WSL session).
- Live staging infrastructure details are sourced from committed repository deployment manifests (`docker-compose.dokploy.yml`, `config/mail.php`, `config/queue.php`, `routes/console.php`) and M3 deployment verification evidence (`23_M3_EMAIL_STAGING_VERIFICATION.md`):
  - **Mailer:** `smtp` (default host `mail5009.site4now.net:587`, `tls`, `MAIL_TIMEOUT=15`, `MAIL_FROM_ADDRESS=noreply@xoftwarex.com`, `MAIL_EHLO_DOMAIN=xoftwarex.com`).
  - **Queue Connection:** `redis` (`after_commit: true`).
  - **Worker Command:** `php artisan queue:work redis --queue=high,default,clinical,billing,notifications --sleep=3 --tries=3 --max-time=3600 --timeout=90`.
  - **Scheduler Loop:** `php artisan schedule:run --verbose --no-interaction` every 60s executing `clinic:process-deliveries --once --batch=50 --lease=60` every minute, `clinic:evaluate-reminders` every 15 minutes, `appointments:send-automated-reminders` hourly, and `clinic:reconcile-queue --report-only` daily at 23:59.

---

## 4. Existing Uncommitted Changes Preserved

Per Section 2 Rule 10 & Section 3, the following pre-existing local working tree edits (from the immediately preceding UI refinement request) were detected and **preserved untouched** (not staged into M5 email commits):
- `resources/js/Pages/DCC/CommandCenter.tsx` (removed `dcc-standalone-launcher` UI block)
- `resources/js/Pages/Patients/Components/Tabs/LedgerTab.tsx` (responsive mobile layout fix for standalone activity banner)

Untracked local workspace artifacts (`.agents/skills/*`, `AGENTS.md`, `docs/onboarding_and_acceptance/`, `docs/post_m1/`, `docs/post_m1_engineering_audit/`, `docs/releases/`, `scripts/benchmark_results.json`, `tests/e2e/*.mjs`) are likewise preserved untouched.

---

## 5. Initial Configuration Anomaly Flagged in Phase 1

- **`config/queue.php` line 71 vs `docker-compose.dokploy.yml` line 143:**
  - `REDIS_QUEUE_RETRY_AFTER` defaults to `90` seconds, while `queue:work` runs with `--timeout=90`.
  - Laravel requires `retry_after > --timeout` to prevent Redis from releasing an active slow job to a second worker before the first worker times out. Will be inspected and addressed in Phase 3–4.
