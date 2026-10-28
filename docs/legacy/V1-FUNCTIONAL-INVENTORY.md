# V1 Functional Inventory (read-only, static inspection)

Source: `/home/zendrick/projects/ProjectClinic - Copy` (branch `gate1-implementation`). Date 2026-10-28.
Method: file/route/schema listing and greps. **No V1 code was run, no DB queried, no data copied.**
Claim level for every row: OBSERVED (exists in source). Whether it *works* is **NOT VERIFIED** (no live instance run; "operationally working" is the owner's statement).
Schema line numbers refer to `database/clinic_db.sql`.

## 1. Architecture (OBSERVED)
- Plain PHP (`composer.json`: php `>=8.0`, guzzle, web-push, PHPMailer); 178 root-level `*.php` endpoints + a small custom framework in `app/` (`Base`, `Domains/*`, `Repositories`, `Services`). `routes/web.php` is an empty opt-in router; legacy URLs are root files. No automated tests (`tests/` absent; `TESTING_CHECKLIST.md` manual).
- Domains with code: Appointments(11 files), Auth(3), Billing(3), DigitalIndexCard(2), Doctor(1), DoctorCommandCenter(9), Households(2), Packages(1), Patients(1), Queue(controllers only), Sms(12), Users(7), Workspace(3). Calendar/Reports/Settings directories are empty.
- PWA assets: `manifest.json`, `manifest.webmanifest`, `service-worker.js`, `sw.js`; realtime via `queue_sse.php`, `sms_sse.php`.

## 2. Roles (OBSERVED, `users.role` enum, line 2199)
`admin`, `doctor`, `staff`, `patient`. No separate system-admin/clinic-admin split; `staff` = reception/billing. Doctor availability flag `queue_status` (`available|idle|break_time|rest_day`).

## 3. Workflows by DENTRA module
### M1 User & access
Login/register/forgot/verify (`login.php`, `register.php`, `forgotPassword.php`, `send_verification.php`), admin user CRUD and suspend (`admin_create_user.php`, `admin_toggle_account_state.php`; tables `user_suspensions`, `login_history`, `audit_logs`, `email_verification`, `password_resets`), CSRF helpers (`csrf_token.php`, `validate_csrf.php`; ~96 files reference CSRF).
### M2 Appointments & follow-up
- `appointments` (line 164): `scheduling_type` = `fixed_one_hour | open_time | legacy_unknown`; statuses `pending_confirmation, confirmed, completed, cancelled, no_show, needs_reschedule, transferred`; `linked_from_visit_id` (follow-ups); timestamps for confirm/cancel/reschedule/no-show.
- Doctor schedule: `doctor_weekly_schedules`, `doctor_schedule`, `doctor_schedule_exceptions`, `doctor_leaves`, `doctor_availability_settings`.
- Patient: `patientAppointment.php`, `patient_request_reschedule.php`, `patient_submit_availability.php`; confirmation tokens/emails (`appointment_tokens`, `appointment_email_deliveries`, `confirm_appointment*.php`); staff/admin pending-confirmation queues and bulk resend; `ics_export.php` + `api/apple_calendar.php`; reminders (`send_appointment_reminder.php`, `cron/`, `cron_email_worker.php`, `email_jobs`).
### M3 Treatment lifecycle
- `queue_tickets` (line 1588): `queue_type` includes **`walk_in`**; statuses `waiting|current|done|cancelled|pending`; per-day counters (`queue_ticket_counters`); check-in user and times. Files: `create_queue_ticket.php`, `cancel_queue_ticket.php`, `doctor_call_patient.php`, `doctor_claim_patient.php`, `doctor_release_patient.php`, `public_queue.php`.
- `patient_visits` (line 1380): `open|completed`, `consultation|historical`; `doctor_complete_visit.php`, `doctor_revert_visit.php`, `create_historical_visit.php`.
- Doctor-patient assignment and transfer: `patient_assignments`, `patient_assignment_requests`, `patient_transfer_requests`, `staff_assign_patient.php`, `doctor_request_patient_transfer.php`.
### M4 Records
`medical_records` (line 838), `clinical_note_amendments` (note amendments; `amend_visit_note.php`), `treatment_cards` (1882), `treatment_findings` (1913, `tooth_number`), `treatment_plan_items`, `treatment_sessions/_items`, `treatment_history`, `visit_treatment_ledger` (2309), `ledger_edit_log`, `prescriptions`, `procedure_templates`, `visit_attachments` (2240; `upload_visit_attachment.php`, `serve_attachment.php`, `delete_visit_attachment.php`), `view_medical_record_print.php`, `patient_release_logs`.
**Odontogram**: `get_odontogram_data.php` (132 lines), `includes/workspace/odontogram.php`, `assets/js/workspace-odontogram.js` (166 lines): tooth boxes colored by status, selection feeds the treatment ledger. Notation/surface model NOT VERIFIED.
Doctor "command center" and workspace UIs (`doctor_workspace.php`, `doctor_command_center_ajax.php`).
### M5 Billing
`invoices` (727: draft/ready/void; unpaid/partial/paid; links visit/appointment/queue), `invoice_items`, `payment_transactions` (1431: action, previous/new status, recorded_by), `ortho_contracts` (995: contract amount, downpayment, balance, monthly installment; active/completed/defaulted), `ortho_payments` (1029: previous/new balance), `clinic_packages`, `patient_packages`, `package_payments`, `services`, `service_categories`. UI: `staff_record_payment.php`, `staff_record_package_payment.php`, `staff_void_invoice.php`, `get_billing_summary.php`, `get_invoice_details.php`, `send_receipt_email.php`, `fix_payments.php` (**ad-hoc repair script**). Payment method columns (cash/Maya) NOT FOUND in the checked tables: NOT VERIFIED.
### M6 Patient self-service
`patient_dashboard.php`, `patient_records_list.php`, appointment request/reschedule/availability flows, notifications (email, web push `push_subscriptions`, SMS gateway tables), chat (`messages.php`, `fetch_conversations.php`), households (`households`, `household_members`) for guardian/family, FAQ/about/dataPrivacy pages.
### Extras not in six-module scope
SMS gateway/ conversations, internal chat, announcements, contact form, package catalog.

## 4. Variants asked about in v4 §3 Stage 1A.4
| Variant | V1 evidence | Status |
|---|---|---|
| Fixed one-hour appointment | enum `fixed_one_hour` | OBSERVED |
| Open-time appointment | enum `open_time` | OBSERVED |
| Walk-in | `queue_tickets.queue_type=walk_in`, `api/assign_walkin_doctor.php`, `api/fetch_pending_walkins.php` | OBSERVED |
| Dentist scheduling | weekly schedule + exceptions + leaves tables | OBSERVED |
| Chart number rules | not located in the V1 files inspected | **NOT VERIFIED: ask clinic** |
| Installment plans | `ortho_contracts` monthly installment | OBSERVED (rules NOT VERIFIED) |
| Cash vs Maya references | not located | NOT VERIFIED |

## 5. Security / quality weaknesses spotted (heuristic, unconfirmed)
- ~72 PHP files contain `query("...$var...")`-style string-built SQL (candidate SQL injection; each needs review). 196 files use `prepare(`.
- `md5(`/`sha1(` in 5 files (use unknown); `password_hash` in 3.
- Web-root diagnostic/test artifacts: `test_insert.php`, `test_save_row*.php`, `test_gate2_implementation.php`, `live_hostinger_audit.php`, `sw_diagnostic.php`, `sw_audit.php`, `rendered.html`, `diff*.txt`, `composer-setup.php`, `composer.phar`, `confirm_runtime.log`.
- `mock_accounts` table exists. Real-looking data and 1.9 MB SQL dumps are in `database/`.
- Single tenant: no `tenant_id`; ownership checks by `patient_id`/`doctor_id` only.
- V1 uncommitted state (54 entries) means V1 truth is the working tree, not git `main`.

## 6. Clinic verification list
Chart-number format; payment methods and receipt rules; installment/default policy; queue-number reset; walk-in rules; odontogram notation (FDI/Universal) and surfaces; who may see X-rays; attachment types; reminder cadence; which V1 pages are actually in daily use.
