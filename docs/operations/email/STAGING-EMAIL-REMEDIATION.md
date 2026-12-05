# DENTRA Staging Email Remediation

**Date:** 2026-12-05  
**Principle:** Preserve the fail-closed staging safeguard by default while providing an explicit, auditable operational delivery mode and `/api/health` visibility.

---

## 1. Application Code Changes Implemented

1. **`config/mail.php`**
   - Added `'delivery_mode' => strtolower(trim((string) env('MAIL_DELIVERY_MODE', 'allowlist')))`.
   - Kept `'allowed_recipients'` parsed from comma-separated `MAIL_ALLOWED_RECIPIENTS` (`strtolower(trim(...))`, empty entries filtered).

2. **`app/Providers/AppServiceProvider.php`**
   - Preserved `To`, `Cc`, and `Bcc` enforcement whenever `MAIL_ALLOWED_RECIPIENTS` is non-empty (regardless of `MAIL_DELIVERY_MODE`).
   - When `MAIL_ALLOWED_RECIPIENTS` is empty in `APP_ENV=staging` with `MAIL_MAILER=smtp`:
     - **`allowlist` (default):** Cancels outbound mail (`return false`) and logs a PHI-free warning.
     - **`operational`:** Explicitly permits intended clinic transactional recipients.

3. **`app/Http/Controllers/Api/V1/HealthCheckController.php`**
   - Added non-secret `checks.mail_delivery` and `mail_delivery` block (`mailer`, `delivery_mode`, `allowlist_configured`, `allowlist_count`, `status`: `'blocked_by_staging_policy'` or `'ready'`).

4. **`docker-compose.dokploy.yml` & `.env.staging.example`**
   - Propagated `MAIL_DELIVERY_MODE: ${MAIL_DELIVERY_MODE:-allowlist}` identically to `dentra_staging_app`, `dentra_staging_worker`, and `dentra_staging_scheduler`.

---

## 2. Exact Dokploy Environment Changes Proposed (Pending Owner Approval)

### Option A — Controlled Test Mode First (Recommended Before Full Cutover)
```env
MAIL_MAILER=smtp
MAIL_DELIVERY_MODE=allowlist
MAIL_ALLOWED_RECIPIENTS=<authorized-clinic-or-admin-test-mailbox>
```

### Option B — Full Operational Clinic Delivery (After Controlled Receipt Passes)
```env
MAIL_MAILER=smtp
MAIL_DELIVERY_MODE=operational
MAIL_ALLOWED_RECIPIENTS=
```

*(Never set `MAIL_DELIVERY_MODE=operational` until controlled inbox verification passes and owner approval is granted.)*
