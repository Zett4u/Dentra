# DENTRA Production-Grade Email System Audit & Architecture

**Date:** 2026-12-05 · **Branch:** `feat/patient-registration-birth-year-occupation` (based on `staging` @ `654c7d9`)  
**Scope:** Read-only investigation + architecture design. **Zero live DB edits, zero container restarts, zero deploys, zero real patient emails, no push/merge.**

---

## 1. Executive Summary
- **Staging Failure Root Cause (`FAIL`):** All three live staging containers (`app`, `worker`, `scheduler`) receive `MAIL_MAILER=smtp`, `mail5009.site4now.net:587`, `tls`, and credentials, **but `MAIL_ALLOWED_RECIPIENTS` is empty** in Dokploy's generated `.../code/.env`. `AppServiceProvider`'s `MessageSending` listener cancels every outbound SMTP email in `APP_ENV=staging` when that allowlist is empty (`41` `failed_terminal` deliveries logged; `0` SMTP errors).
- **Production Provider Risk (`FAIL` / `BLOCKED`):** `xoftwarex.com` has a strict DMARC policy (`p=reject`) and **no DKIM record** (`default._domainkey.xoftwarex.com` absent). Shared hosting SMTP (`mail5009.site4now.net`) lacks DKIM, bounce webhooks, and transactional SLAs. A dedicated transactional provider (e.g., **Resend** or **Postmark**, both already supported in `config/mail.php` and `ProviderWebhookController`) is recommended for production.

---

## 2. Environment Configuration Comparison (`PASS` local / `FAIL` Dokploy allowlist)
- **Repo `.env.staging.example`:** Documents `MAIL_MAILER=smtp`, `MAIL_HOST`, `MAIL_PORT=587`, `MAIL_ENCRYPTION=tls`, `MAIL_TIMEOUT=15`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME`, `MAIL_REPLY_TO_*`, `MAIL_EHLO_DOMAIN` — **missing `MAIL_ALLOWED_RECIPIENTS`**.
- **Dokploy `.../code/.env` (regenerated each deploy):** Sets `MAIL_MAILER="smtp"`, `MAIL_HOST="mail5009.site4now.net"`, `MAIL_PORT="587"`, `MAIL_ENCRYPTION="tls"`, `MAIL_SCHEME="null"`, `MAIL_USERNAME` (15 chars), `MAIL_PASSWORD` (15 chars), `MAIL_ALLOWED_RECIPIENTS=` (**empty**).
- **Unused parent `.../.env` (mtime 2026-12-03):** Holds the 2 `MAIL_ALLOWED_RECIPIENTS` addresses, causing operator confusion.

## 3. Dokploy Runtime Configuration Assessment (`PASS`)
- `docker compose -p dentra-staging-cr3whh --env-file .env -f docker-compose.dokploy.yml up` injects `environment:` + `env_file: .env` (`required: false`) from `code/`.
- `bootstrap/cache/` contains only `packages.php` and `services.php` (no `config.php` cache), so stale config caching is **not** the cause.
- Note: Compose hardcodes `APP_ENV: staging` across `app`, `worker`, and `scheduler`, so production cannot reuse `docker-compose.dokploy.yml` without parameterizing `APP_ENV`.

## 4. Web & Worker Configuration Comparison (`PASS`)
- Observed identical `MAIL_*` and `QUEUE_CONNECTION=redis` runtime variables across `dentra_staging_app`, `dentra_staging_worker`, and `dentra_staging_scheduler` (`default=smtp`, `host=mail5009.site4now.net`, `port=587`, `enc='tls'`, `scheme=NULL`, `allow_count=0`, `user_set=1`, `pw_set=1`).

## 5. SMTP Connectivity Assessment (`PASS` TLS / `NOT VERIFIED` auth & inbox delivery)
- `openssl s_client -starttls smtp -connect mail5009.site4now.net:587`: Connected, STARTTLS negotiated cleanly (`CN = *.site4now.net`, `SSL.com TLS Issuing RSA CA R1`, `Verify return code: 0 (ok)`, `250 OK`).
- Authenticated SMTP login and real inbox delivery remain **`NOT VERIFIED`** until `MAIL_ALLOWED_RECIPIENTS` is set in Dokploy and tested with an authorized test mailbox.

## 6. Queue & Redis Assessment (`PASS`)
- `dentra_staging_worker`: `php artisan queue:work redis --queue=high,default,clinical,billing,notifications --sleep=3 --tries=3 --max-time=3600 --timeout=90`, `restart: unless-stopped`.
- `REDIS_QUEUE_RETRY_AFTER=120` > `--timeout=90` (safe).
- Live state: `failed_jobs=0`, all 5 Redis queues empty (`0`), `notification_deliveries`: `68 sent` (last `2026-12-03 07:45:23`), `41 failed_terminal` (`Outbound email blocked by staging recipient safelist.`, last `2026-12-04 16:00:28`).

## 7. Laravel Notification Workflow Assessment (`PASS`)
- All 9 transactional methods in `TransactionalEmailService` (appointment confirmation/updates, follow-up reminders, payment receipts, clinical receipts, workforce invitations, payment reminders, availability invitations/confirmations, and admin-initiated password resets) enqueue `SendClinicTransactionalEmailJob` inside `DB::afterCommit(...)` across `high`, `clinical`, `billing`, and `notifications` queues.
- `SendClinicTransactionalEmailJob` uses `NotificationDelivery` lease tokens, `attempt_count`, 60s retryable backoff up to 3 attempts, PHI-scrubbed error logging, and marks `failed_terminal` immediately when `AppServiceProvider` cancels an email (`$sentMessage === null`).
- **Shared family email privacy:** Subjects/bodies use patient first name and clinic appointment/billing context without exposing other family members' clinical records, and `Mail` targets only the patient's own `NotificationDelivery`.

## 8. DNS Authentication Assessment (`FAIL` DKIM missing / `PASS` SPF & DMARC present)
- `SPF` (`xoftwarex.com` TXT): `"v=spf1 a mx include:_spf.site4now.net include:_spf.hostinger.com -all"` (`PASS` for SmarterASP.NET SMTP).
- `DMARC` (`_dmarc.xoftwarex.com` TXT): `"v=DMARC1;p=reject;pct=100;rua=mailto:postmaster@xoftwarex.com"` (strict reject!).
- `DKIM` (`default._domainkey.xoftwarex.com`): **Missing (`FAIL`)** — no DKIM TXT/CNAME record exists in DNS.

## 9. Root Cause Classification
| Finding | Classification | Status |
|---|---|---|
| `MAIL_ALLOWED_RECIPIENTS` missing from Dokploy-generated `code/.env` | Confirmed configuration problem | **`FAIL`** |
| Stale unused parent `.env` masking active config | Confirmed infrastructure problem | **`FAIL`** |
| `docker-compose.dokploy.yml` hardcodes `APP_ENV: staging` | Confirmed configuration problem | **`FAIL`** |
| Missing DKIM on `xoftwarex.com` under `DMARC p=reject` | Provider/DNS gap | **`FAIL`** |
| Live SMTP auth & controlled inbox receipt | Unverified end-to-end delivery | **`NOT VERIFIED`** |

## 10. Recommended Email Provider Architecture
- **Keep `igw09.site4now.net` MX** for inbound mail (`noreply@`, `inquiry@`, `postmaster@`).
- **Adopt a dedicated transactional provider (Resend or Postmark)** for outbound DENTRA transactional email (`config/mail.php` and `ProviderWebhookController` already support `resend` / `postmark` + signed webhooks):
  - Enables verified **DKIM** + aligned **Return-Path / SPF** under `DMARC p=reject`.
  - Provides real webhook-driven `delivered` / `bounced` / `complained` states instead of treating SMTP queue acceptance as final delivery.
  - Preserves existing `SendClinicTransactionalEmailJob` (`3` tries, `60s` backoff, `failed_jobs`, `SecurityAuditService` alerting).

## 11. Required Environment Variables (Names Only, Values Redacted)
- **Staging (`APP_ENV=staging`):** `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_ENCRYPTION`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME`, `MAIL_REPLY_TO_ADDRESS`, `MAIL_REPLY_TO_NAME`, `MAIL_EHLO_DOMAIN`, **`MAIL_ALLOWED_RECIPIENTS`** (required non-empty comma list).
- **Production (`APP_ENV=production`):** Same + `RESEND_API_KEY` or `POSTMARK_API_KEY` + `PROVIDER_WEBHOOK_SECRET_RESEND`/`POSTMARK`; `MAIL_ALLOWED_RECIPIENTS=` empty.

## 12. Required DNS Records (When Provider Is Provisioned)
- **Do not change MX (`igw09.site4now.net`) or `_dmarc` (`p=reject`)**; wait for exact DKIM CNAME/TXT and SPF `include:` values from the chosen provider's verified domain setup before adding DNS records.

## 13. Code Changes Made
- None in this audit (pure investigation & architecture report; email code already sound).

## 14. Tests Executed
- `tests/Feature/Notification` (`ClinicBrandedEmailIdentityTest`, `Slice6FollowUpCenterParityTest`, `SmtpIntegrationAndDynamicSenderTest`, `BranchReplyToAndEmailWorkflowsTest`): **35 passed (329 assertions), 0 failed** (`PASS`).
- `openssl s_client -starttls smtp -connect mail5009.site4now.net:587`: `Verify return code: 0 (ok)` (`PASS`).
- Live staging controlled inbox test: **`BLOCKED`** pending Dokploy `MAIL_ALLOWED_RECIPIENTS` update.

## 15. Remaining Blockers
- **`BLOCKED`:** Add `MAIL_ALLOWED_RECIPIENTS=<authorized test addresses>` in Dokploy Environment UI, redeploy staging, and send 1 controlled test email to confirm inbox receipt.
- **`BLOCKED`:** Provision DKIM + transactional provider (`Resend` or `Postmark`) before full production clinic email cutover.

## 16. Deployment & Rollback Instructions
1. In Dokploy Staging Environment tab, add `MAIL_ALLOWED_RECIPIENTS` and redeploy (recreates `app`, `worker`, `scheduler` with updated env).
2. Trigger one authorized test email (e.g. staff password reset to a safelisted address) and verify `notification_deliveries.status = sent` and actual inbox receipt.
3. **Rollback:** Clear or revert `MAIL_ALLOWED_RECIPIENTS` in Dokploy and redeploy to re-engage the staging outbound block immediately.
