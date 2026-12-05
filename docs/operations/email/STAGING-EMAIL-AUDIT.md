# DENTRA Staging Email Audit

**Date:** 2026-12-05  
**Target Environment:** `https://clinicstaging.xoftwarex.com` (`APP_ENV=staging`)  
**Scope:** Read-only code, Compose, DNS, and TLS audit. Zero live DB edits, zero container restarts, zero secrets/PHI.

---

## 1. Verified Findings vs. Historical Audit

| Item | Status | Evidence Source |
|---|---|---|
| `MAIL_HOST=mail5009.site4now.net`, `MAIL_PORT=587`, `MAIL_ENCRYPTION=tls` | **Verified** (repo & TLS probe) | `config/mail.php`, `.env.staging.example`, `openssl s_client` |
| STARTTLS & TLS cert (`CN = *.site4now.net`, `Verify return code: 0 (ok)`) | **Verified** (this session) | `openssl s_client -starttls smtp -connect mail5009.site4now.net:587` |
| Compose `MAIL_*` & `MAIL_ALLOWED_RECIPIENTS` symmetry across `app`, `worker`, `scheduler` | **Verified** (repo) | `docker-compose.dokploy.yml` |
| Live Dokploy container env & live `notification_deliveries` rows | **Not Directly Re-Verified** (SSH `Permission denied`) | Prior audit `d8d158a` reported `allow_count=0`, `68 sent`, `41 failed_terminal` |
| Authenticated SMTP login & real inbox delivery | **Not Verified** (`BLOCKED` pending Dokploy env + authorized deploy) | Requires Dokploy env update & controlled send |

## 2. Root Cause of Staging Email Failure

1. `APP_ENV=staging` is hardcoded in `docker-compose.dokploy.yml` across `dentra_staging_app`, `dentra_staging_worker`, and `dentra_staging_scheduler`.
2. Prior to this remediation, `AppServiceProvider`'s `MessageSending` listener blocked **all** outbound SMTP mail whenever `APP_ENV=staging` and `MAIL_ALLOWED_RECIPIENTS` was empty — with no explicit `operational` mode for a real clinic operating on a staging hostname.
3. Because Dokploy's generated `code/.env` had `MAIL_ALLOWED_RECIPIENTS=` empty (while an unused parent `.env` held old test addresses), every queued notification silently failed terminally (`Outbound email blocked by staging recipient safelist.`).
4. `/api/health` did not expose email delivery-policy readiness, allowing the system to appear healthy while 100% of outbound SMTP mail was cancelled.
