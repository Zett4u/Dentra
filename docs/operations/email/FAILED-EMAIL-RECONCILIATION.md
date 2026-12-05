# DENTRA Historical Failed Email Reconciliation Plan

**Date:** 2026-12-05  
**Rule:** Never automatically replay historical failed deliveries. Never expose patient names, email addresses, or appointment details.

---

## 1. Historical Failure Snapshot (From Audit `d8d158a`)

- **`68` `sent`** (last observed `2026-12-03 07:45:23`)
- **`41` `failed_terminal`** (`Outbound email blocked by staging recipient safelist.`, last observed `2026-12-04 16:00:28`)
- **`0` `failed_jobs`** in Laravel queue table.

*(Live DB counts were not re-queried in this session due to SSH `Permission denied` on `187.124.139.188`; re-run the read-only count query below after SSH/Dokploy access before any recovery.)*

## 2. Classification & Recovery Procedure

| Category | Identification Criteria | Recovery Action |
|---|---|---|
| **1. No Longer Relevant** | Appointment confirmations/reminders for past appointment dates, cancelled/completed visits, or expired password-reset/invitation tokens | **Do NOT resend.** Leave as historical audit record. |
| **2. Already Delivered / Potential Duplicate** | Same `tenant_id` + `event_type` + `resource_id` already has a newer `sent` / `delivered` `NotificationDelivery` row | **Do NOT resend.** Prevents duplicate patient notifications. |
| **3. Permanently Invalid** | `last_error` = `Invalid recipient email format.` or missing patient email | **Do NOT resend.** Staff must update patient contact email first if needed. |
| **4. Requires Manual Review** | Payment/clinical receipts or future-dated appointments blocked by safelist (`Outbound email blocked by staging recipient safelist.`) with no subsequent `sent` row | Export masked IDs + `event_type` + `resource_id` only; clinic admin confirms business relevance before triggering a single manual resend from UI. |
| **5. Safe to Retry** | Future-dated appointment confirmation/reminder or active workforce invitation with `event_type` still valid, zero subsequent `sent` rows, and explicit clinic-admin approval | Re-dispatch individually after `MAIL_DELIVERY_MODE=operational` (or allowlist) is verified live. |

## 3. Read-Only Reconciliation Query (Zero PHI)

```sql
SELECT status, COALESCE(LEFT(last_error, 80), 'none') AS error_category, COUNT(*) AS total
FROM notification_deliveries
GROUP BY status, error_category
ORDER BY total DESC;
```
