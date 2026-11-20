# Follow-Up Center Finalization — Notification, Email & Audit Log Verification

**Document Reference:** `docs/quality-control/followup-finalization/08-notification-and-email-verification.md`  
**Verified By:** Independent QA Engineer (`followup-qa-engineer`)  
**Environment:** Local Docker stack (`dentra-web` + MySQL `clinic_v2_testing` & `clinic_v2_phpunit_test`)  
**Verification Date:** November 20, 2026  

---

## 1. Transactional Email Pipeline & Delivery Architecture

All Follow-Up Center outbound notifications follow DENTRA V2's post-commit transactional email architecture (`TransactionalEmailService` + `SendClinicTransactionalEmailJob` + `SendAppointmentConfirmationEmailJob`):

1. **Post-Commit Dispatch (`DB::afterCommit`):** Queue jobs are only dispatched after the enclosing database transaction commits, preventing phantom emails on rolled-back operations.
2. **Zero-PHI Delivery Ledger (`notification_deliveries`):** Every dispatch writes an audit row with masked `recipient_reference` (e.g., `el***r@qa.test`, `ib***a@qa.test`, `ma***a@qa.test`), `tenant_id`, `branch_id`, `patient_id`, `event_type`, `resource_type`, `resource_id`, `triggered_by_user_id`, `idempotency_key`, `status`, and `delivery_outcome`.
3. **Missing-Email Safe Handling:** When a patient has no valid email address, `TransactionalEmailService` persists a `failed_terminal` / `confirmed_failed` delivery row with `last_error = 'Patient record does not have a valid email address.'` without throwing an unhandled exception or dispatching a dead queue job.

---

## 2. Event-Type Verification Matrix

| Event Type | Trigger Endpoint / Action | Idempotency & Cooldown Policy | Observed DB & UI Evidence | Result |
| :--- | :--- | :--- | :--- | :--- |
| `appointment.confirmation` | `POST /app/appointments/{id}/resend-confirmation`, `POST /app/follow-ups/bulk-resend` | 60-second per-appointment token cooldown (`resend_cooldown_active`); daily limits enforced | Verified in `Slice6FollowUpCenterParityTest` & `AppointmentConfirmationLoopTest` | **PASS** |
| `appointment.reminder` | `POST /app/appointments/{id}/remind`, `POST /app/follow-ups/bulk-remind` | 60-second per-appointment reminder cooldown (`reminder_cooldown_active`) | Live E2E row `#7` (`resource_type: appointment`, `recipient_reference: ma***a@qa.test`, subject `"Upcoming Appointment Reminder — Dentra Manila Dental Center (Dev)"`) | **PASS** |
| `appointment.availability_invitation` | `POST /app/follow-ups/invite-patient`, `POST /app/follow-ups/bulk-invite` | Minute-bucket `idempotency_key` (`availability_invite\|tenant\|patient\|YmdHi`) with duplicate-key lookup/catch (`DEF-FUP-04`); bulk 60s invite cooldown | Live E2E row `#8` (`resource_type: patient`, `recipient_reference: ib***a@qa.test`, subject `"Schedule Your Visit — Patient Availability Request — Dentra Manila Dental Center (Dev)"`); same-minute resend returned `HTTP 200` without SQL error | **PASS** |
| `billing.payment_reminder` | `POST /app/follow-ups/payment-remind`, `POST /app/follow-ups/bulk-payment-reminders` | Strict 24-hour daily deduplication (`payment_reminder\|tenant\|patient\|Ymd`); zero-balance rejected (`422 NO_OUTSTANDING_BALANCE`) | Live E2E row `#9` (`resource_type: patient`, `recipient_reference: el***r@qa.test`, subject `"Outstanding Balance Follow-Up Notice — Dentra Manila Dental Center (Dev)"`); PHPUnit confirmed repeat call returns identical `delivery_id` with 1 DB row | **PASS** |
| `clinical_followup.reminder` | `POST /app/follow-ups/{id}/remind` | Increments `reminder_count` and logs `ClinicalFollowupLog` entry | Verified in `Slice6FollowUpCenterParityTest` (`reminder_count = 1`) | **PASS** |

---

## 3. Live Database Audit Evidence (Sanitized Snapshot)

Independent MySQL query after the live Playwright E2E run (`tenant_id = 1`, `branch_id = 1`, synthetic patients only):

### 3.1 `notification_deliveries` Observed Rows
| ID | `event_type` | `resource_type` | `status` | `recipient_reference` (Masked) |
| :---: | :--- | :--- | :--- | :--- |
| 7 | `appointment.reminder` | `appointment` | `pending` (Queued) | `ma***a@qa.test` |
| 8 | `appointment.availability_invitation` | `patient` | `pending` (Queued) | `ib***a@qa.test` |
| 9 | `billing.payment_reminder` | `patient` | `pending` (Queued) | `el***r@qa.test` |

### 3.2 `patient_availability_invitations` Observed Rows
| ID | `patient_id` | `status` | `today_morning` | `patient_notes` | `submitted_at` | `revoked_at` |
| :---: | :---: | :--- | :---: | :--- | :--- | :--- |
| 8 | 5 | `expired` | `false` | `null` | `null` | `null` |
| 9 | 3 | `cancelled` | `false` | `null` | `null` | `2026-11-20T07:41:37Z` *(revoked by newer invite)* |
| 10 | 3 | `submitted` | `true` | `Prefer morning slot with Dr. Dev` | `2026-11-20T07:41:38Z` | `null` |

*Token Storage Check:* Verified `token_hash` stores only a 64-character SHA-256 hex digest; raw bearer tokens are never stored in MySQL.

### 3.3 `security_audit_events` Observed Actions
All sensitive Follow-Up Center and Public Portal actions recorded attributable entries in `security_audit_events`:
- `followup.availability_invited` (`resource_type: patient_availability_invitation`)
- `availability.submitted` (`actor_type: patient_portal`, `resource_type: patient_availability_invitation`)
- `followup.payment_reminder_sent` (`resource_type: patient`)
- `appointment.rescheduled` (`resource_type: appointment`)
- `followup.availability_cancelled`, `followup.bulk_resend_confirmations`, `followup.bulk_send_reminders`, `followup.bulk_send_invites`, `followup.bulk_send_payment_reminders` (verified in PHPUnit).

---

## 4. Email Delivery Log UI Verification (Part C)

Verified in `screenshots/09-email-delivery-log.png` (`mode-email-log` tab):
- Renders all three newly dispatched event types (`billing.payment_reminder`, `appointment.availability_invitation`, `appointment.reminder`) in reverse chronological order.
- Displays masked email references, descriptive subject summaries, and `Queued` status badges.
- Enforces branch isolation (cross-branch deliveries excluded; cross-branch retry returns `404`) and practitioner scoping for locked doctors (fixed in `DEF-FUP-08` to include doctor-scoped `resource_type = 'patient'` deliveries).
- **Gateway Scope Note:** Local Docker runs in controlled sandbox/log/queue mode (`status: pending` / queued). Real SMTP/provider delivery confirmation webhooks must be observed in staging during Owner UAT.
