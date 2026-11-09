# DENTRA V2 — Post-Parity Technical Specification: Messenger-First Communication & Email Fallback Architecture

**Document ID:** `WS1-SPEC-07`  
**Status:** `SPECIFICATION_COMPLETE — IMPLEMENTATION_GATED` (Governed by `06-NEW-ROADMAP-GATE.md`)  
**Workstream:** WS1 — DENTRA V2  
**Date:** `2026-11-09`

> [!IMPORTANT]
> **Roadmap Gate Enforcement (`06-NEW-ROADMAP-GATE.md`):**  
> This document is an architectural and engineering specification only. Live Meta Messenger API integration, webhook endpoints, and production token provisioning **must not** be enabled until all legacy parity slices (`Slices 1–7`) have passed staging verification and received explicit Owner UAT sign-off.

---

## 1. Executive Summary & Architectural Objective

DENTRA V2 currently provides transactional email notifications (`TransactionalEmailService`) and an audited delivery ledger (`notification_deliveries`) surfaced in the **Follow-Up Center** (`Slice 6`).

In Philippine dental clinic operations, patients frequently miss or delay reading email confirmations and recall reminders, while responding rapidly to **Facebook Messenger**. However, Meta's Messenger Platform enforces strict anti-spam, opt-in, 24-hour messaging window, and template-approval policies that make naive "send Messenger message to phone number" designs impossible or non-compliant.

This specification defines a **Messenger-First, Email-Fallback Notification Orchestrator** that:
1. Preserves DENTRA's multi-tenant and branch isolation boundaries.
2. Complies strictly with **Meta Messenger Platform policy** (Page-Scoped IDs, explicit patient opt-in linking, 24-hour standard messaging windows, and pre-approved Utility Templates).
3. Guarantees **Zero-PHI leakage** over consumer messaging platforms.
4. Automatically falls back to **Transactional Email** whenever a patient is not linked to Messenger, opts out, or encounters a Messenger delivery failure.

---

## 2. Meta Messenger Platform Feasibility & Policy Gate

### 2.1 Why Messenger Cannot Message Raw Phone Numbers Directly
Meta deprecated arbitrary phone-number matching without explicit Page opt-in. A clinic Facebook Page can only send messages to a patient after the patient establishes a **Page-Scoped User ID (`PSID`)** by:
- Scanning a clinic QR code or clicking a signed `m.me/{page_id}?ref={link_token}` deep link on their booking slip / confirmation email / reception tablet.
- Interacting with the clinic's Facebook Page Messenger plugin or sending an initial message containing a linking code.

### 2.2 Messaging Windows & Meta Template Categories
| Messaging Context | Meta Mechanism | Approval Required? | Cost / Billing | Permitted DENTRA Events |
| :--- | :--- | :--- | :--- | :--- |
| **Within 24h of patient message or button tap** | **Standard Messaging (`RESPONSE`)** | No | Free | Interactive replies after patient taps `Confirm`, `Request Reschedule`, or asks queue status |
| **Outside 24h window (Business-Initiated)** | **Utility Messages (`UTILITY` Template)** | **Yes** — Meta Business Suite / Graph API template approval | Per-message Utility rate (charged to connected Meta Business Portfolio) | Appointment Confirmation Request, 24h Appointment Reminder, Reschedule/Cancel Notice, Clinical Recall Reminder, Queue "Ready Soon" Alert |
| **Initial Unlinked Patient / No PSID** | **Not Possible on Messenger** | N/A | N/A | **Mandatory Email Fallback** (includes `Connect Messenger for Instant Alerts` deep link) |

### 2.3 What Can and Cannot Be Sent Over Messenger (Zero-PHI Policy)
- **Permitted Content:**
  - Clinic Name, Branch Name, Branch Address/Phone.
  - Patient First Name + Masked Last Initial (e.g., `Jose R.`).
  - Appointment Date, Time Window, and Doctor Name (`Dr. Elena Santos`).
  - Queue Ticket Code (`A-004`, `WI-002`) and Chair Call status.
  - Signed, short-lived action buttons (`Confirm Appointment`, `View Receipt Portal`).
- **Strictly Prohibited Content (Zero-PHI Rule):**
  - Clinical diagnoses, SOAP notes, odontogram findings, or specific dental procedures (e.g., never send `"Surgical Extraction of Tooth 38"` or `"Periodontal Scaling"` in Messenger text).
  - Medical alerts, allergies, HIV/infectious disease flags, or prescription details.
  - Raw unencrypted patient chart exports or clinical radiographs/photos.

---

## 3. Target Architecture & Delivery Flow

```mermaid
flowchart TD
    A["Domain Event Triggered<br/>(Booking, Reminder, Recall, Queue Call, Receipt)"] --> B["NotificationOrchestrator::dispatch()"]
    B --> C{"Tenant Messenger<br/>Connected & Entitled?"}
    C -- "No" --> G["Dispatch via TransactionalEmailService<br/>(Channel: email)"]
    C -- "Yes" --> D{"Patient has Active<br/>Opted-In PSID Link?"}
    D -- "No" --> G
    D -- "Yes" --> E{"Within 24h Window OR<br/>Approved Utility Template?"}
    E -- "No" --> G
    E -- "Yes" --> F["Queue DispatchMessengerNotificationJob<br/>(Channel: messenger)"]
    F --> H{"Meta Graph API<br/>HTTP 200 + message_id?"}
    H -- "Yes" --> I["Record status='sent'<br/>Await Webhook Delivery/Read Receipt"]
    H -- "No (Policy/Token/User Error)" --> J["Mark Messenger Delivery 'failed_fallback'<br/>Auto-Trigger Email Fallback (linked via fallback_parent_delivery_id)"]
    J --> G
```

---

## 4. Proposed Database Schema & Migrations

### 4.1 `tenant_messenger_connections`
Stores per-tenant (and optional per-branch) Facebook Page connections. Access tokens are encrypted at rest and never exposed in frontend props.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED PK` | Auto-increment |
| `tenant_id` | `BIGINT UNSIGNED NOT NULL` | Scoped to clinic organization |
| `branch_id` | `BIGINT UNSIGNED NULL` | Optional branch-specific Facebook Page; `NULL` = tenant default |
| `facebook_page_id` | `VARCHAR(64) NOT NULL` | Meta Page ID |
| `facebook_page_name` | `VARCHAR(191) NOT NULL` | Display name in Clinic Settings |
| `access_token_ciphertext` | `TEXT NOT NULL` | Encrypted Page Access Token (`Crypt::encryptString`) |
| `token_lookup_fingerprint` | `CHAR(64) NOT NULL` | SHA-256 fingerprint for rotation audits |
| `connection_status` | `ENUM('connected','token_expired','disconnected','rate_limited')` | Operational state |
| `token_expires_at` | `TIMESTAMP NULL` | Long-lived token expiry tracking |
| `last_webhook_at` | `TIMESTAMP NULL` | Health indicator for webhook heartbeats |
| `connected_by_user_id` | `BIGINT UNSIGNED NOT NULL` | Admin who authorized the Page |
| `created_at` / `updated_at` | `TIMESTAMP` | Audit timestamps |

- **Unique Index:** `UNIQUE(tenant_id, facebook_page_id)`

### 4.2 `patient_messenger_links`
Maps a tenant's `Patient` record to their Page-Scoped ID (`PSID`) and tracks explicit opt-in/opt-out consent plus the 24-hour standard messaging window.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED PK` | Auto-increment |
| `tenant_id` | `BIGINT UNSIGNED NOT NULL` | Tenant isolation |
| `patient_id` | `BIGINT UNSIGNED NOT NULL` | FK to `patients.id` |
| `facebook_page_id` | `VARCHAR(64) NOT NULL` | Scoped to specific clinic Page |
| `psid_ciphertext` | `TEXT NOT NULL` | Encrypted Meta Page-Scoped User ID |
| `psid_lookup_hmac` | `CHAR(64) NOT NULL` | HMAC-SHA256 for inbound webhook lookup |
| `opt_in_status` | `ENUM('pending_link','opted_in','opted_out','blocked')` | Consent state |
| `link_token_hash` | `CHAR(64) NULL` | Single-use SHA-256 token for `m.me/{page}?ref={token}` |
| `link_token_expires_at` | `TIMESTAMP NULL` | 48-hour expiration for linking token |
| `opted_in_at` | `TIMESTAMP NULL` | Timestamp of explicit patient opt-in |
| `opted_out_at` | `TIMESTAMP NULL` | Timestamp if patient replies `STOP` or blocks Page |
| `last_inbound_at` | `TIMESTAMP NULL` | Determines if 24-hour standard response window is open |
| `created_at` / `updated_at` | `TIMESTAMP` | Audit timestamps |

- **Indexes:** `UNIQUE(tenant_id, facebook_page_id, psid_lookup_hmac)`, `INDEX(tenant_id, patient_id, opt_in_status)`

### 4.3 `notification_templates`
Stores approved Meta Utility template definitions and email fallback templates per tenant.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `BIGINT UNSIGNED PK` | Auto-increment |
| `tenant_id` | `BIGINT UNSIGNED NOT NULL` | Tenant isolation |
| `event_type` | `VARCHAR(64) NOT NULL` | e.g., `appointment.confirmation`, `appointment.reminder`, `followup.recall` |
| `channel` | `ENUM('messenger','email')` | Delivery channel |
| `meta_template_name` | `VARCHAR(128) NULL` | e.g., `dentra_appt_confirmation_v1` |
| `meta_language` | `VARCHAR(16) DEFAULT 'en_US'` | `en_US`, `tl_PH` |
| `meta_category` | `ENUM('UTILITY','RESPONSE') DEFAULT 'UTILITY'` | Meta template classification |
| `approval_status` | `ENUM('approved','pending','rejected')` | Only `approved` templates can dispatch outside 24h |
| `parameter_mapping_json` | `JSON NOT NULL` | Maps safe placeholders (`{{1}}` = patient_first_name, `{{2}}` = appt_date) |
| `created_at` / `updated_at` | `TIMESTAMP` | Audit timestamps |

### 4.4 `notification_deliveries` Extensions
Additive columns on the existing `notification_deliveries` table:
- `fallback_parent_delivery_id` (`BIGINT UNSIGNED NULL`, FK to `notification_deliveries.id`): Links an automatic email fallback record to the failed/skipped Messenger delivery attempt.
- `meta_pricing_category` (`VARCHAR(32) NULL`): `'utility'` or `'standard_24h'`.
- `delivered_at` (`TIMESTAMP NULL`): Populated by Meta `message_deliveries` webhook.
- `read_at` (`TIMESTAMP NULL`): Populated by Meta `message_reads` webhook.

### 4.5 `messenger_webhook_events`
Immutable idempotency log for inbound Meta webhooks (`messages`, `messaging_postbacks`, `message_deliveries`, `message_reads`).
- `id`, `tenant_id`, `facebook_page_id`, `event_key_hash` (`UNIQUE`), `event_type`, `psid_lookup_hmac`, `status` (`processed`, `duplicate_ignored`, `failed`), `processed_at`, `created_at`.

---

## 5. Interactive Patient Postbacks & Opt-Out Handling

### 5.1 Appointment Confirmation & Reschedule Buttons
Utility templates for `appointment.confirmation` include two postback buttons:
1. **`Confirm Appointment`** -> Payload: `APPT_CONFIRM:{raw_confirmation_token}`
   - Webhook handler verifies HMAC signature (`X-Hub-Signature-256`).
   - Invokes `AppointmentTokenService::consumeConfirmationToken($rawToken)` inside a DB transaction.
   - Transitions `Appointment` from `pending_confirmation` -> `confirmed`, writes `AppointmentStatusHistory`, and sends a free-form Standard Message (`RESPONSE` within the new 24h window): *"Thank you! Your appointment on {date} at {time} is confirmed."*
2. **`Request Reschedule`** -> Payload: `APPT_RESCHEDULE_REQ:{appointment_id}`
   - Transitions appointment or creates a Follow-Up item flagged `needs_reschedule` so clinic reception is alerted in the **Follow-Up Center (`Ready to Schedule` tab)**.

### 5.2 Mandatory Opt-Out (`STOP` / `UNSUBSCRIBE`)
If a patient sends `"STOP"`, `"UNSUBSCRIBE"`, or `"OPT OUT"`:
1. `patient_messenger_links.opt_in_status` is immediately updated to `'opted_out'` (`opted_out_at = now()`).
2. A `security_audit_events` entry (`messenger.patient.opted_out`) is recorded.
3. All future notifications for that patient automatically route to `TransactionalEmailService`.

---

## 6. Security, Rate-Limiting & Failure Modes

| Control Area | Enforcement Mechanism |
| :--- | :--- |
| **Webhook Authenticity** | Every `POST /webhooks/meta/messenger` request must validate `X-Hub-Signature-256` using `hash_equals('sha256=' . hash_hmac('sha256', $rawPayload, config('services.meta.app_secret')), $signatureHeader)`. Invalid signatures are rejected with HTTP `401` and logged to `security_audit_events`. |
| **Replay & Duplicate Protection** | Inbound webhook `mid` / `(sender_psid, watermark, event_type)` is hashed into `messenger_webhook_events.event_key_hash` (`UNIQUE`). Replayed webhooks return HTTP `200` immediately without re-executing domain actions. |
| **Outbound Idempotency** | Outbound dispatches compute a deterministic `idempotency_key` (`sha256("{$tenantId}:{$eventType}:{$resourceType}:{$resourceId}:{$dateBucket}")`). Duplicate queue jobs are suppressed before calling Meta Graph API. |
| **Per-Tenant Rate Limiting** | Redis token-bucket limiter (`RateLimiter::for('messenger-tenant', fn ($job) => Limit::perMinute(60)->by($job->tenantId))`) prevents a single clinic's bulk resend from exhausting platform Graph API quotas. |
| **Subscription Read-Only Enforcement** | `NotificationOrchestrator` checks `EntitlementResolver::resolveForTenant($tenantId)->isReadOnly()`. Expired clinics cannot dispatch outbound Messenger or Email notifications. |
| **Cross-Tenant Isolation** | Inbound webhooks resolve `tenant_id` strictly from `tenant_messenger_connections.facebook_page_id` and verify `patient_messenger_links.tenant_id === $connection->tenant_id` before touching any patient or appointment model. |

