# Legacy Notification Exclusion Report

**Approved Policy:** `EXCLUDE` — do not insert legacy notifications into DENTRA `notifications` and do not trigger emails, SMS, push notifications, or reminders from legacy notification/delivery tables.

## 1. Excluded Messaging, Token & Subscription Tables

| Source Table | Source Row Count | Status / Nature | Handling in DENTRA | Risk Mitigated |
|---|---:|---|---|---|
| `notifications` | `976` (`621` unread) | Plaintext legacy bell alerts | **Excluded (`LEGACY_NOTIFICATIONS_OWNER_DECISION`)**; `0` rows written | Avoids importing unencrypted legacy text alerts; requires separate owner mapping if ever wanted later |
| `appointment_tokens` | `363` (`362` used/revoked/expired, `1` future `'confirm'`) | Legacy SHA-256 hashed tokens | **Excluded (`LEGACY_APPOINTMENT_TOKENS_EXCLUDED`)**; `0` rows written | Origin-bound hashed secrets cannot be reconstructed; 1 open confirmation can be re-issued cleanly post-cutover |
| `push_subscriptions` | `8` | VAPID browser push endpoints | **Excluded (`LEGACY_PUSH_SUBSCRIPTIONS_EXCLUDED`)**; `0` rows written | Bound to legacy origin `dominguezdental.xoftwarex.com` & old VAPID keypair |
| `email_jobs` | `331` (`331` `'sent'`) | Historical outbound email queue | **Excluded (`LEGACY_EMAIL_JOBS_EXCLUDED`)**; `0` queued | Prevents accidental re-dispatch of historical emails |
| `appointment_email_deliveries` | `128` (`128` `'sent'`) | Historical confirmation telemetry | **Excluded (`LEGACY_EMAIL_DELIVERIES_EXCLUDED`)**; `0` queued | Zero resend risk; historical audit lives in clinical/appointment records |

## 2. Dry-Run Verification
- Staging synthetic dry-run (`MIG-20261202215359-7db11a84`) confirmed explicit exclusion anomaly reporting for all 5 tables and verified `0` rows created in `notifications`, `appointment_tokens`, or `jobs`.
- Source DB `notifications` (`976` rows) confirmed untouched.

**Result:** **PASS**
