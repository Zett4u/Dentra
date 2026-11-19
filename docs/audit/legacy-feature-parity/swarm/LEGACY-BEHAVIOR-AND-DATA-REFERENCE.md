# Legacy V1 Behavior and Data Reference

> **Audit Metadata**
> - **Agent:** Agent 02 (`legacy-rev` — Legacy Reverse Engineer)
> - **Stage:** Stage 1 — Independent Read-Only Audit
> - **Legacy Repository (Read-Only):** `/home/zendrick/projects/ProjectClinic - Copy`
> - **Observed Git State:** Branch `gate1-implementation`, HEAD `411c5bf05c84a3a015d57d202602cec43dd765d4af` (dirty working tree containing uncommitted edits including `admin_create_user.php`, `ajax_get_patient_record.php`, `api/packages/void_payment.php`, `app/Domains/Packages/Services/PackageService.php`, `app/Domains/Workspace/Repositories/DigitalIndexCardRepository.php`)
> - **Primary Schema Source:** `/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql`
> - **Method:** Direct source code & DDL inspection only; zero files modified in Legacy V1.

---

## 1. Non-Vendor Codebase Inventory

### 1.1 Exact File Counts (`.php`, `.js`, `.sql`)

Excluding `vendor/`, `PHPMailer/`, `node_modules/`, and `.git/`, `/home/zendrick/projects/ProjectClinic - Copy` contains **732** source/schema files:

| Classification | `.php` | `.js` | `.sql` | Total |
| :--- | ---: | ---: | ---: | ---: |
| **Runtime & Schema** (all non-scratch directories) | 451 | 59 | 24 | **534** |
| **Scratch & Harness** (`scratch/`, `phase9-push-test/`) | 194 | 4 | 0 | **198** |
| **Grand Total** | **645** | **63** | **24** | **732** |

### 1.2 Per-Directory Breakdown

| Top-Level Directory | `.php` | `.js` | `.sql` | Total | Role in Legacy V1 |
| :--- | ---: | ---: | ---: | ---: | :--- |
| `<root>` | 178 | 4 | 0 | 182 | Procedural page scripts, AJAX handlers, auth/login/patient/doctor/staff/admin endpoints |
| `api/` | 21 | 0 | 0 | 21 | JSON/REST endpoints (11 root, 1 `packages/`, 6 `households/`, 3 `v1/`) |
| `app/` | 95 | 0 | 0 | 95 | PSR-4 style Domain/Controller/Service/Repository classes (`Appointments`, `Auth`, `Billing`, `DigitalIndexCard`, `DoctorCommandCenter`, `Packages`, `Queue`, `Sms`, `Workspace`, `Shared`) |
| `assets/` | 0 | 53 | 0 | 53 | Frontend vanilla JS modules (`doctor-command-center.js`, `staff-dashboard.js`, `staff-operations.js`, `workspace-*.js`, `appointment-followup.js`, etc.) |
| `bootstrap/` | 3 | 0 | 0 | 3 | Autoloader & app bootstrap |
| `config/` | 5 | 0 | 0 | 5 | Environment/app configuration files |
| `cron/` | 1 | 0 | 0 | 1 | `run_reminder_job.php` (CLI 3-day reminder runner) |
| `database/` | 0 | 0 | 24 | 24 | `clinic_db.sql`, `final.sql`, `local.sql`, `production_safe_migration.sql`, 11 dumps in `database/dump/`, 9 migrations in `database/migrations/` |
| `helpers/` | 4 | 0 | 0 | 4 | `ChairStateRepository.php`, `queue_presenter.php`, and supporting queue/display helpers |
| `includes/` | 47 | 0 | 0 | 47 | Core shared services (`auth.php`, `config.php`, `mailer.php`, `appointment_token_service.php`, `appointment_confirmation_resend_service.php`, `appointments/`, `admin/`, `components/`, `staff/`, `workspace/`) |
| `public/` | 0 | 1 | 0 | 1 | Public JS asset |
| `resources/` | 94 | 1 | 0 | 95 | Server-rendered PHP view templates (`resources/views/doctor/`, `staff/`, `components/`, etc.) |
| `routes/` | 2 | 0 | 0 | 2 | `web.php`, `api.php` |
| `storage/` | 1 | 0 | 0 | 1 | Storage helper/artifact |
| `scratch/` | 193 | 3 | 0 | 196 | Non-runtime developer scratch & test scripts |
| `phase9-push-test/` | 1 | 1 | 0 | 2 | Push notification test harness |

### 1.3 SQL Migration Files (`database/migrations/`)

Observed files in `database/migrations/`:
1. `2026_10_package_payment_void.sql` (adds void metadata/status to `package_payments`)
2. `add_treating_doctor_to_visits.sql`
3. `allow_duplicate_patient_emails.sql` (drops strict patient email uniqueness for non-portal patients)
4. `create_households_tables.sql` (`households`, `household_members` — referenced in `patient_records_list.php:963-964` and `api/households/`, but NOT present in `clinic_db.sql` snapshot)
5. `create_sms_tables.sql`
6. `live_server_update_phase_a_b.sql`
7. `migrate_availability_invitations.sql`
8. `migrate_email_jobs.sql`
9. `production_migration_sep17.sql`

### 1.4 Discrepancies Verified Against Baseline Mapping Doc

Direct filesystem inspection confirms **4 filenames cited in baseline `docs/audit/legacy-feature-parity/03-LEGACY-TO-DENTRA-MAPPING.md` do NOT exist** in `/home/zendrick/projects/ProjectClinic - Copy`:

| Cited in Baseline Doc (Non-Existent) | Actual Legacy V1 Implementation Files |
| :--- | :--- |
| `walk_in_intake.php` | `staff_dashboard.php`, `includes/staff/patient_intake_modal.php`, `create_queue_ticket.php`, `api/fetch_pending_walkins.php`, `api/assign_walkin_doctor.php` |
| `cancel_appointment.php` | `update_appointment.php`, `update_appointment_status.php`, `confirm_appointment_action.php`, `api/appointment_confirm.php` |
| `patient_registration.php` | `staff_create_patient.php` (front-desk/staff intake) and `register.php` (legacy self-registration) |
| `packages.php` | `packages_list.php`, `app/Domains/Packages/Services/PackageService.php`, `api/packages/void_payment.php`, `staff_record_package_payment.php` |

---

## 2. Complete 65-Table Database Inventory (`database/clinic_db.sql`)

Verified by direct DDL and `INSERT` tuple parsing of `/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql`:
- **Total Tables:** `65`
- **Populated Tables:** `54` (`5,547` total rows)
- **Empty Tables (11):** `appointments_archive`, `billing`, `clinical_note_amendments`, `doctor_leaves`, `doctor_schedule`, `doctor_schedule_exceptions`, `login_history`, `messages`, `ortho_contracts`, `ortho_payments`, `treatment_ledger_edit_logs`

### 2.1 Full Table Catalog (Alphabetical)

| # | Table | Rows | Primary Key | Key Columns & ENUMs | Operational Role / Status |
| ---: | :--- | ---: | :--- | :--- | :--- |
| 1 | `announcements` | 1 | `id` | `title, body, author_id, is_active, created_at, expires_at` | Clinic banner/announcement |
| 2 | `appointment_email_deliveries` | 13 | `email_delivery_id` | `appointment_id, email_type, recipient_email, dedupe_key, status, attempt_count, last_attempt_at, sent_at, error_code, error_message` | Confirmation & reminder delivery log; drives resend cooldown/24h cap |
| 3 | `appointment_tokens` | 591 | `token_id` | `appointment_id, token_hash, token_type` ENUM(`'confirm','cancel','reschedule','slot_offer'`), `expires_at, used_at, revoked_at, created_by` | SHA-256 hashed single-use public appointment action tokens |
| 4 | `appointment_types` | 9 | `type_id` | `name, default_duration_minutes, color_hex, is_active` | Appointment type catalog |
| 5 | `appointments` | 111 | `appointment_id` | `patient_id, doctor_id, linked_from_visit_id, appointment_date, scheduling_type` ENUM(`'fixed_one_hour','open_time','legacy_unknown'`), `purpose, appointment_day, scheduled_start_at, scheduled_end_at, status` ENUM(`'pending_confirmation','confirmed','completed','cancelled','no_show','needs_reschedule','transferred'`), `notes, service_id, contact, patient_email, confirmed_at, cancelled_at, rescheduled_at, completed_at, no_show_at, reminder_count, last_reminded_at, needs_confirmation_by` ENUM(`'doctor','patient','none'`) | Core appointment schedule & confirmation state |
| 6 | `appointments_archive` | 0 | `appointment_id` | Mirrors `appointments` + `archived_at`; `status` includes `'archived'` | Empty legacy archive table |
| 7 | `audit_logs` | 69 | `log_id` | `users_id, action, timestamp` | Flat audit log (bulk emails, patient edits, SMS events). **Schema mismatch with `AuditLogger.php`!** |
| 8 | `billing` | 0 | `billing_id` | `appointment_id, patient_id, doctor_id, amount, status` ENUM(`'unpaid','paid','pending'`) | Obsolete empty pre-invoice billing table |
| 9 | `clinic_packages` | 4 | `id` | `package_name, payment_type` ENUM(`'Installment','Full Payment'`), `discount_percent, contract_amount, status` ENUM(`'ACTIVE','ARCHIVED'`), `created_by` | Clinic package templates |
| 10 | `clinical_note_amendments` | 0 | `amendment_id` | `visit_id, field_name, original_text, amended_text, amendment_reason, amended_by_user_id, amended_at` | Append-only post-completion clinical note amendments (`amend_visit_note.php`) |
| 11 | `contact_messages` | 1 | `id` | `name, email, phone, message, is_read` | Public website contact form submissions |
| 12 | `doctor_availability_settings` | 3 | `doctor_id` | `mon..sun_working/start/end, lunch_start, lunch_end, appointment_buffer_minutes, emergency_slots_enabled, max_patients_per_day` | Per-doctor working hours, lunch block, daily cap |
| 13 | `doctor_leaves` | 0 | `leave_id` | `doctor_id, leave_start, leave_end, leave_type` ENUM(`'Vacation','Sick Leave','Emergency','Training','Conference','Personal'`), `reason, color` | Doctor leave windows checked by `DoctorAvailabilityService` |
| 14 | `doctor_schedule` | 0 | `schedule_id` | `doctor_id, available_date, available_time` | Superseded empty slot schedule table |
| 15 | `doctor_schedule_exceptions` | 0 | `exception_id` | `doctor_id, exception_date, is_working, start_time, end_time` | Single-day schedule overrides checked by `DoctorAvailabilityService` |
| 16 | `doctor_status_logs` | 86 | `id` | `doctor_id, old_status, new_status, changed_by, changed_at` | Audit log of `users.queue_status` changes (`update_doctor_status.php`) |
| 17 | `doctor_weekly_schedules` | 28 | `id` | `doctor_id, day_of_week` ENUM(`'Monday'..'Sunday'`), `is_available` | Day-of-week availability table checked by `DoctorScheduleRepository` |
| 18 | `email_jobs` | 166 | `id` | `type, recipient_email, recipient_name, subject, payload, status` ENUM(`'queued','processing','sent','failed'`), `attempts, max_attempts, available_at, idempotency_key, created_by` | Async transactional email queue |
| 19 | `email_verification` | 2 | `id` | `full_name, email, password, code, created_at` | Legacy public self-registration verification |
| 20 | `invoice_items` | 669 | `invoice_item_id` | `invoice_id, source_type` ENUM(`'service','package'`), `source_id, visit_service_id, service_id, service_name_snapshot, unit_price_snapshot, quantity, line_total` | Invoice line items |
| 21 | `invoices` | 64 | `invoice_id` | `invoice_number, patient_id, doctor_id, visit_id, appointment_id, queue_id, invoice_status` ENUM(`'draft','ready','void'`), `payment_status` ENUM(`'unpaid','partial','paid'`), `subtotal, total, created_by_user_id, finalized_at, voided_at` | Clinic invoices (visits + `INV-PKG-{id}` package receipts) |
| 22 | `ledger_edit_log` | 2 | `log_id` | `ledger_id, visit_id, patient_id, doctor_id, field_changed, old_value, new_value, edit_reason, edited_by_user_id, edited_at` | Edit audit log for `visit_treatment_ledger` (`save_ledger_rows.php`, `BillingRepository::updateLedgerPayment`) |
| 23 | `login_history` | 0 | `login_id` | `user_id, login_time, ip_address` | Unused empty login audit table |
| 24 | `medical_records` | 31 | `record_id` | `appointment_id, patient_id, doctor_id, diagnosis, treatment, visit_date, record_date, metrics` | Legacy pre-workspace diagnosis/treatment records & patient history |
| 25 | `message_reads` | 7 | `id` | `user_id, other_user_id, last_read_at` | Legacy internal chat read cursors |
| 26 | `messages` | 0 | `message_id` | `sender_id, receiver_id, message, sent_at` | Legacy internal chat messages (empty) |
| 27 | `mock_accounts` | 3 | `id` | `provider` ENUM(`'gcash','bpi','maya'`), `account_number, balance` | Dev/demo mock payment accounts (obsolete) |
| 28 | `notifications` | 1,171 | `notification_id` | `user_id, appointment_id, notification_type, dedupe_key, message, is_read` | In-app notifications (deduped by `dedupe_key`) |
| 29 | `ortho_contracts` | 0 | `id` | `patient_id, card_id, package_name, contract_amount, downpayment_amount, remaining_balance, monthly_installment, status` ENUM(`'active','completed','defaulted'`) | Superseded by `clinic_packages`/`patient_packages` (empty) |
| 30 | `ortho_payments` | 0 | `id` | `contract_id, payment_transaction_id, amount_paid, previous_balance, new_balance, recorded_by_user_id` | Superseded by `package_payments` (empty) |
| 31 | `package_payments` | 12 | `id` | `patient_package_id, visit_id, amount_paid, payment_date, status` ENUM(`'draft','completed'`), `previous_balance, new_balance, remarks, recorded_by` *(later migration adds `'voided'`, `void_reason`, `voided_by`, `voided_at`)* | Package installment/full payments |
| 32 | `password_resets` | 1 | `id` | `email, code, created_at, expires_at` | Password reset codes |
| 33 | `patient_assignment_requests` | 21 | `assignment_request_id` | `patient_id, to_doctor_id, requested_by, requested_by_role` ENUM(`'admin','staff'`), `reason, status` ENUM(`'pending','accepted','declined','cancelled'`), `responded_by, response_note, pending_patient_id` | Staff/Admin -> Doctor assignment approval workflow |
| 34 | `patient_assignments` | 44 | `assignment_id` | `patient_id, doctor_id, assigned_by, assigned_at, is_active, closed_by_user_id, closed_at, transfer_reason, transfer_type` ENUM(`'direct_assignment','direct_transfer','system','release'`) | Active & historical primary doctor ownership |
| 35 | `patient_availability_invitations` | 5 | `invitation_id` | `patient_id, invited_by, token_hash, expires_at, used_at, revoked_at, status` ENUM(`'pending','submitted','reviewed','scheduled','expired'`), `today_morning, today_afternoon, today_evening, preferred_dates, patient_notes, submitted_at, reviewed_by, reviewed_at, scheduled_appt_id` | Patient self-reported scheduling availability invites |
| 36 | `patient_packages` | 10 | `id` | `patient_id, package_id, contract_amount, remaining_balance, status` ENUM(`'ACTIVE','COMPLETED','CANCELLED'`), `enrolled_at` | Patient package enrollments (max 1 `ACTIVE` per patient) |
| 37 | `patient_release_logs` | 16 | `release_id` | `patient_id, from_doctor_id, released_by, released_by_role` ENUM(`'doctor','staff','admin','system'`), `reason, released_at` | Audit log of patient unassignments/releases |
| 38 | `patient_transfer_requests` | 20 | `transfer_request_id` | `patient_id, from_doctor_id, to_doctor_id, requested_by, reason, status` ENUM(`'pending','accepted','declined','cancelled'`), `requested_at, responded_at` | Doctor-to-Doctor transfer approval workflow |
| 39 | `patient_visits` | 54 | `visit_id` | `patient_id, doctor_id, treating_doctor_id, appointment_id, queue_id, status` ENUM(`'open','completed'`), `visit_type` ENUM(`'consultation','historical'`), `visit_date_override, chief_complaint, findings, treatment_notes, progress_notes, follow_up_recommendation, additional_notes, clinical_summary, doctor_notes, started_at, completed_at` | Clinical encounter & SOAP notes record |
| 40 | `payment_transactions` | 46 | `transaction_id` | `invoice_id, action, amount, previous_payment_status` ENUM(`'unpaid','partial','paid'`), `new_payment_status` ENUM(`'unpaid','partial','paid'`), `recorded_by_user_id, recorded_at, reason` | Financial payment/void ledger entries |
| 41 | `prescriptions` | 10 | `prescription_id` | `record_id, medication, dosage, instructions` | Legacy prescriptions linked to `medical_records.record_id` |
| 42 | `procedure_templates` | 10 | `template_id` | `doctor_id, trigger_keyword, finding_text, default_fee, clinical_summary, tooth_number_hint, sort_order` | Quick clinical procedure macros for workspace |
| 43 | `push_subscriptions` | 1 | `id` | `user_id, endpoint, p256dh, auth` | Web Push subscriptions |
| 44 | `queue_ticket_counters` | 38 | `(doctor_id, queue_date)` | `last_number` | Atomic per-doctor daily ticket counter (`FOR UPDATE`) |
| 45 | `queue_tickets` | 83 | `queue_id` | `doctor_id, scheduled_doctor_id, patient_id, appointment_id, visit_id, queue_date, queue_number, queue_code, status` ENUM(`'waiting','current','done','cancelled','pending'`), `queue_type` ENUM(`'fixed_one_hour','open_time','walk_in','legacy_unknown'`), `scheduled_start_at, scheduled_end_at, is_walk_in, checked_in_by_user_id, check_in_time, started_at, completed_time` | Live daily clinic queue tickets |
| 46 | `service_categories` | 10 | `category_id` | `name, description, display_order, archived` | Service catalog categories |
| 47 | `services` | 35 | `service_id` | `category_id, service_name, duration, price, down_payment, available_days, why_choose, image, archived, description` | Clinic services & base prices |
| 48 | `sms_conversations` | 2 | `id` | `identity_id, external_phone, patient_id, match_status` ENUM(`'matched','ambiguous','unknown'`), `status` ENUM(`'open','closed'`), `last_message_at` | Legacy Android SMS gateway inbox threads |
| 49 | `sms_gateways` | 1 | `id` | `identity_id, name, api_token_hash, status` ENUM(`'online','offline'`), `last_heartbeat_at` | Legacy SMS gateway devices |
| 50 | `sms_identities` | 1 | `id` | `name, phone_number, is_primary, status` ENUM(`'active','inactive'`) | Legacy SMS sender numbers |
| 51 | `sms_messages` | 30 | `id` | `conversation_id, direction` ENUM(`'inbound','outbound'`), `body, status` ENUM(`'queued','sent','delivered','failed','received'`), `sender_user_id, idempotency_key, gateway_id` | Legacy SMS message records |
| 52 | `sms_outbox` | 18 | `id` | `message_id, gateway_id, to_phone, body, status` ENUM(`'queued','claimed','sent','failed'`), `claimed_by_gateway_id, retry_count, max_retries` | Legacy SMS outbox queue |
| 53 | `treatment_cards` | 11 | `id` | `patient_id, card_number, status` ENUM(`'active','completed','archived'`) | Digital Index Card master record (per patient) |
| 54 | `treatment_findings` | 2 | `id` | `card_id, tooth_number, diagnosis, recommended_treatment, estimated_fee, status` ENUM(`'pending','in_progress','completed'`), `recorded_by_user_id` | Legacy DIC findings sub-table |
| 55 | `treatment_history` | 352 | `id` | `card_id, session_id, action, change_summary, performed_by_user_id, created_at` | Active audit log written by `DigitalIndexCardRepository` & `TreatmentCardRepository` |
| 56 | `treatment_ledger_edit_logs` | 0 | `log_id` | `ledger_id, patient_id, performed_by_user_id, action_type` ENUM(`'created','updated','deleted'`), `old_values_json, new_values_json, change_description` | Empty parallel ledger audit table (read by `patient_records_list.php:746`) |
| 57 | `treatment_plan_items` | 643 | `id` | `patient_id, is_selected_for_visit, planned_date, completed_date, finding, treatment, tooth, fee, discount, paid, balance, card_id, finding_id, procedure_name, tooth_number, standard_fee, discount_percent, status` ENUM(`'pending','scheduled','completed','cancelled'`), `notes, visit_id_completed, created_by_user_id, updated_by_user_id` | **Primary active DIC ledger table** (`api/treatment_ledger.php`, `DigitalIndexCardRepository`) |
| 58 | `treatment_session_items` | 517 | `id` | `session_id, plan_item_id, tooth_number, procedure_name, standard_fee, discount_percent, actual_charged_fee` | Line-item snapshot for a `treatment_sessions` lock |
| 59 | `treatment_sessions` | 452 | `id` | `patient_id, card_id, visit_id, appointment_id, doctor_id, session_number, session_date, status` ENUM(`'in_progress','locked_completed'`), `locked_at, locked_by_user_id` | Session-level lock envelope around DIC rows |
| 60 | `user_preferences` | 2 | `id` | `user_id, pref_key, pref_value` | Per-user key/value preferences |
| 61 | `user_suspensions` | 2 | `user_id` | `suspended, suspended_at, reason` | Legacy suspension flag table |
| 62 | `users` | 31 | `id` | `full_name, first_name, middle_name, last_name, suffix, email` (`UNIQUE KEY email`), `password, role` ENUM(`'admin','doctor','staff','patient'`), `is_walk_in, account_enabled, profile_img, birthday, gender, phone, address, facebook, twitter, instagram, linkedin, specialization, license_number, years_experience, availability, queue_status` ENUM(`'available','idle','break_time','rest_day'`) | Single unified table for admins, doctors, staff, and patients (plaintext PII) |
| 63 | `visit_attachments` | 4 | `attachment_id` | `visit_id, uploaded_by, attachment_type` ENUM(`'xray','before','after','clinical_photo','other'`), `caption, description, file_path, file_name, file_size, uploaded_at` | Clinical encounter image attachments (max 5/visit) |
| 64 | `visit_services` | 31 | `visit_service_id` | `visit_id, service_id, service_name_snapshot, unit_price_snapshot, quantity, line_total, recorded_by_doctor_id, recorded_at` | Legacy visit service charges synced from older `visit_treatment_ledger` |
| 65 | `visit_treatment_ledger` | 1 | `ledger_id` | `patient_id, doctor_id, visit_id, ledger_date, tooth_number, finding, fee, discount_amount, paid_amount, visit_service_id, signed_by_user_id, sort_order, is_deleted, deleted_at, deleted_by_user_id` | Older parallel ledger table (`get_ledger_rows.php`, `save_ledger_rows.php`, `BillingRepository::treatmentLedger`) |

### 2.2 Structural Schema & Runtime Drift Defects Observed in Legacy V1

1. **Dual Persistence Split-Brain (Clinical Ledger):** Legacy V1 runs two incompatible treatment ledger pipelines concurrently:
   - *Pipeline A (older):* `visit_treatment_ledger` (1 row) + `visit_services` (31 rows) + `ledger_edit_log` (2 rows), accessed by `get_ledger_rows.php`, `save_ledger_rows.php`, `assets/js/workspace-ledger.js`, and `BillingRepository::treatmentLedger()` / `updateLedgerPayment()`.
   - *Pipeline B (newer Digital Index Card):* `treatment_cards` (11) + `treatment_plan_items` (643) + `treatment_sessions` (452) + `treatment_session_items` (517) + `treatment_history` (352), accessed by `api/treatment_ledger.php`, `DigitalIndexCardRepository.php`, `includes/components/digital_index_card.php`, and `api/fetch_pending_confirmations.php` (`with_balance` tab).
   - A third audit table (`treatment_ledger_edit_logs`, 0 rows) is queried by `patient_records_list.php:746` but has no observed active writer in runtime code.
2. **Broken `AuditLogger` Column Names:** `clinic_db.sql:265-271` defines `audit_logs (log_id, users_id, action, timestamp)`. While procedural scripts (`staff_edit_patient.php:376`, `api/bulk_resend_confirmation.php:127`, `SmsService.php:695`) insert into `(users_id, action)`, `app/Shared/Audit/AuditLogger.php:20` executes `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, created_at)` and swallows the resulting SQL error inside `catch (\Throwable $e)` (lines 28–31). Every call from `QueueService`, `WorkspaceService`, and `DigitalIndexCardService` silently fails.
3. **Invalid `queue_tickets.status = 'no_show'` Write:** `clinic_db.sql` defines `queue_tickets.status` as `ENUM('waiting','current','done','cancelled','pending')`, yet `doctor_command_center_ajax.php:36-46` and `staff_dashboard.php:19-28` self-heal past tickets by executing `UPDATE queue_tickets SET status = 'no_show' ...` (causing strict-mode errors or empty-string ENUM truncation).
4. **Non-Existent Column Query in `ajax_get_patient_record.php:116-126`:** Queries `visit_treatment_ledger l` selecting/ordering by `l.id`, whereas the DDL primary key is `l.ledger_id`.
5. **Email Uniqueness Drift:** `clinic_db.sql:2218` still contains `UNIQUE KEY email (email)` on `users`, whereas `staff_create_patient.php` explicitly permits duplicate patient emails (relying on `database/migrations/allow_duplicate_patient_emails.sql` being applied).
6. **`package_payments.status` Drift:** `clinic_db.sql` defines `ENUM('draft','completed')`, whereas `PackageService::voidPayment()` writes `'voided'` and `void_reason`/`voided_by`/`voided_at` (relying on `database/migrations/2026_10_package_payment_void.sql`).
7. **Households Tables Absent from `clinic_db.sql`:** `patient_records_list.php:963-964` left-joins `household_members` and `households` (defined only in `database/migrations/create_households_tables.sql`, not in `clinic_db.sql`).
8. **Uninitialized Variable in `send_receipt_email.php:57-88`:** When `$invRow` exists with `total > 0`, `$itemDescription` is never set before `htmlspecialchars($itemDescription, ...)` at line 88.

---

## 3. End-to-End Legacy V1 Execution Chains

### 3.1 Authentication, Sessions, RBAC & CSRF

- **Files:** `login.php`, `includes/auth.php`, `validate_csrf.php`, `db_connect.php`, `includes/config.php`, `app/Domains/Auth/{AuthMiddleware,RoleGuard,SessionManager}.php`.
- **Database Tables:** `users` (`id, email, password, role, account_enabled, full_name`), `user_suspensions`.
- **Flow & Rules:**
  - `login.php` authenticates against `users.email` + `password_verify()` (bcrypt `$2y$10$...`; note `clinic_db.sql` user `#50` has a corrupted password hash string `.dnu00lNh...`). Requires `account_enabled = 1`.
  - Sets `$_SESSION['user']` (`id`, `role`, `full_name`, `email`) and `$_SESSION['csrf_token']`.
  - `includes/auth.php` exposes `require_login_json()`, `require_roles_page(array $roles)`, `require_roles_json(array $roles)`, and `current_user_role()`. Note legacy role alias normalization accepts both `'doctor'` and `'doc'` across many endpoints.
  - `validate_csrf.php` validates `$_POST['csrf_token']` (or JSON body / `X-CSRF-Token` header via `_get_raw_post_data_as_array()`) using `hash_equals($_SESSION['csrf_token'], ...)`.
  - `db_connect.php` opens a global `$db` (`mysqli`) using `includes/config.php` (`clinic_config()`), single-tenant database, `Asia/Manila` timezone.

---

### 3.2 Reception, Walk-In Queue & Public Waiting Room TV

- **Files:** `staff_dashboard.php`, `includes/staff/patient_intake_modal.php`, `create_queue_ticket.php`, `cancel_queue_ticket.php`, `api/fetch_pending_walkins.php`, `api/assign_walkin_doctor.php`, `api/v1/staff_queue.php`, `app/Domains/Queue/Controllers/StaffQueueController.php`, `helpers/ChairStateRepository.php`, `helpers/queue_presenter.php`, `queue_sse.php`, `public_queue.php`.
- **Tables & Columns:** `queue_tickets`, `queue_ticket_counters`, `appointments`, `appointment_tokens`, `patient_visits`, `users`, `doctor_weekly_schedules`, `doctor_availability_settings`.
- **Execution Chain & Business Rules:**
  1. **Self-Healing Past Queue Tickets (`staff_dashboard.php:19-28`):** On GET page load, sets `queue_tickets` where `queue_date < CURDATE()` and `status IN ('waiting','pending','current')` to `'no_show'` (ENUM bug noted in §2.2).
  2. **Check-In / Ticket Creation (`create_queue_ticket.php`):**
     - **Permissions:** Authenticated `staff`, `admin`, `doctor`/`doc` + CSRF.
     - **Concurrency:** Acquires MySQL advisory lock `SELECT GET_LOCK('patient_checkin_' . $patient_id, 5)`.
     - **Doctor Availability Guard (`L66-99`):** Checks `DoctorScheduleRepository::isDoctorAvailableToday()`, rejects if `users.queue_status IN ('break_time','rest_day')`, checks `DoctorAvailabilityRepository` `max_patients_per_day`.
     - **Duplicate Ticket Guard (`L108`):** Prevents >1 active ticket (`waiting`, `current`, `pending`) per patient per day. If patient already has an unassigned active ticket today, updates `doctor_id` / `appointment_id` in place.
     - **Token Revocation (`L174`):** Revokes all unused `appointment_tokens` (`revoked_at = NOW()`) for the checked-in `appointment_id`.
     - **Ticket Code Generation (`L184-234`):**
       - Walk-in (unassigned): `WI-YYYYMMDD-NNN`, `status = 'pending'`, `queue_type = 'walk_in'`, `is_walk_in = 1`.
       - Scheduled with doctor: `DR{doctor_id}-YYYYMMDD-NNN` using atomic `queue_ticket_counters (doctor_id, queue_date) FOR UPDATE`. Starts `'waiting'`, **except** if doctor has `curr_count === 0` AND Chair 1 is empty (`ChairStateRepository`), automatically promotes ticket to `status = 'current'`, creates `patient_visits (status = 'open')`, and occupies Chair 1.
       - Unassigned non-walk-in: `Q-YYYYMMDD-NNN`.
  3. **Pending Walk-In Assignment (`api/fetch_pending_walkins.php`, `api/assign_walkin_doctor.php`):**
     - Lists today's `status = 'pending'` walk-in tickets; assigns `doctor_id` and transitions `status`: `'pending' -> 'waiting'`.
  4. **Ticket Cancellation (`cancel_queue_ticket.php`):**
     - Transitions active ticket (`waiting`/`pending`/`current`) -> `'cancelled'`, releases chair if occupied.
  5. **Public TV & SSE (`public_queue.php`, `queue_sse.php`, `helpers/queue_presenter.php`):**
     - **Unauthenticated** public page (`public_queue.php`) subscribes to `queue_sse.php` (`text/event-stream`).
     - **Display Queue Code (`QueuePresenter::getDisplayQueueCode()`, `L19-41`):**
       - `WI-*` / `is_walk_in=1` -> `WNNN`
       - `open_time` -> `ONNN`
       - `fixed_one_hour` / appointment -> `ANNN`
       - fallback -> `QNNN`
     - **Privacy Name (`QueuePresenter::getPrivacyName()`, `L5-17`):** Formats `FirstName L.` (e.g., `Juan D.`).
     - **CRITICAL LEAK (`helpers/queue_presenter.php:128-129, 142-143`):** `buildPublicQueuePayload()` embeds `'patient_full_name' => $current['patient_name']` alongside `'display_name'` in the unauthenticated SSE JSON payload (even though `public_queue.php` DOM lines 908/934/976/1018 render `display_name`).
- **State Machine (`queue_tickets.status`):**
  `pending` (walk-in) -> `waiting` -> `current` -> `done` | `cancelled` (or `current` -> `waiting` via revert).

---

### 3.3 Calendar, Scheduling, Availability & Patient Confirmations

- **Files:** `app/Domains/Appointments/Controllers/AppointmentCalendarController.php`, `app/Domains/Appointments/Services/AppointmentService.php`, `app/Domains/Appointments/Services/DoctorAvailabilityService.php`, `create_appointments.php`, `admin_create_appointment.php`, `includes/appointments/appointment_creation_service.php`, `update_appointment.php`, `update_appointment_status.php`, `includes/appointment_token_service.php`, `confirm_appointment.php`, `confirm_appointment_action.php`, `api/appointment_confirm.php`, `patient_confirm_appointment.php`, `patient_reschedule.php`, `patient_submit_reschedule.php`, `includes/appointment_confirmation_resend_service.php`, `cron/run_reminder_job.php`, `app/Domains/Appointments/Jobs/SendAppointmentRemindersJob.php`.
- **Tables & Columns:** `appointments`, `appointment_tokens`, `appointment_email_deliveries`, `email_jobs`, `doctor_availability_settings`, `doctor_leaves`, `doctor_schedule_exceptions`, `doctor_weekly_schedules`, `patient_availability_invitations`, `notifications`, `users`.
- **Execution Chain & Validation Rules:**
  1. **Availability Evaluation (`DoctorAvailabilityService.php`):** Precedence order: `doctor_leaves` (blocks whole date range) -> `doctor_schedule_exceptions` (overrides working flag & hours) -> `doctor_availability_settings` (weekday `mon..sun_working`, start/end, `lunch_start`..`lunch_end` exclusion, `max_patients_per_day`) -> existing `appointments` conflict check.
  2. **Appointment Creation (`includes/appointments/appointment_creation_service.php`):**
     - **Scheduling Types:**
       - `fixed_one_hour`: Requires `selected_slot`, computes `scheduled_end_at = scheduled_start_at + 1 hour`; enforces exact & overlap slot conflict checks.
       - `open_time`: Rejects `selected_slot`; sets `appointment_day` with no fixed clock window.
     - **Patient Limit:** Maximum **1 active appointment** (`status IN ('pending_confirmation','confirmed')`) per patient per calendar day.
     - **Off-Duty Override Rule:** Permitted **only** when `$role === 'doctor' && $doctorId === $loggedInUserId`. Staff/Admin cannot override doctor off-duty schedules.
     - **Email Requirement:** Requires a valid patient email (`FILTER_VALIDATE_EMAIL`); otherwise HTTP `422 valid_patient_email_required`.
     - **Initial Status:** `status = 'pending_confirmation'`, `needs_confirmation_by = 'patient'`.
     - **Invitation Sync:** Automatically transitions matching `patient_availability_invitations` (`pending`/`submitted`/`reviewed` -> `'scheduled'`, sets `scheduled_appt_id`).
  3. **Token Lifecycle (`includes/appointment_token_service.php`):**
     - Generates `bin2hex(random_bytes(32))` (64-char hex raw token), stores `hash('sha256', $rawToken)` in `appointment_tokens`.
     - Token types: `confirm`, `cancel`, `reschedule`, `slot_offer`.
     - Expiry TTL: `min(NOW + 72 hours, appointment_date)` (or `+24h` fallback if appointment is already past).
  4. **Public Patient Confirmation (`confirm_appointment.php`, `confirm_appointment_action.php`, `api/appointment_confirm.php`):**
     - Looks up token by `SHA-256` hash; rejects expired, used, or revoked tokens.
     - On confirm: updates `appointments.status = 'confirmed'`, `confirmed_at = NOW()`, `needs_confirmation_by = 'none'`, marks token `used_at = NOW()`.
     - On cancel: updates `appointments.status = 'cancelled'`, `cancelled_at = NOW()`, revokes sibling tokens.
  5. **Public Patient Reschedule (`patient_reschedule.php`, `patient_submit_reschedule.php`):**
     - Validates `reschedule` token, queries `DoctorAvailabilityService` slots, updates `appointments` date/time, sets `rescheduled_at = NOW()`, consumes token.
  6. **Manual Resend Throttling (`includes/appointment_confirmation_resend_service.php`):**
     - **Permissions:** `admin`, `staff`, or owning `doctor` (`resolvedDoctorId === currentUserId`, else `403`).
     - **Eligibility:** `status IN ('pending_confirmation','confirmed')` AND appointment date in future AND valid patient email.
     - **Rate Limits:** Cooldown `confirmation_resend_cooldown_seconds = 300` (5 min, returns `429` + `retry_after_seconds`) and rolling 24-hour cap `confirmation_resend_max_per_24_hours = 5` (`429 daily_limit`), counted from `appointment_email_deliveries` where `dedupe_key LIKE 'appointment_confirmation:{id}:resend:%'`.
     - **Token Issuance:** `confirmed` appointments receive a `reschedule` token ONLY; `pending_confirmation` appointments receive both `confirm` and `reschedule` tokens.
  7. **Automated 3-Day Reminder Cron (`cron/run_reminder_job.php` -> `SendAppointmentRemindersJob::run()`):**
     - CLI-only check (`php_sapi_name() === 'cli'`). Target date defaults to `today + 3 days` (`Asia/Manila`).
     - Queries `appointments WHERE appointment_day = ? AND status IN ('pending_confirmation','confirmed') AND needs_confirmation_by IN ('patient','none') AND TRIM(patient_email) != ''`.
     - Idempotency key: `"appointment_reminder:{appointment_id}:{targetDate}"`. On queue success increments `reminder_count` and sets `last_reminded_at = NOW()`.
- **State Machine (`appointments.status`):**
  `pending_confirmation` -> `confirmed` | `cancelled` | `needs_reschedule` | `no_show` | `transferred` -> `completed`.

---

### 3.4 Follow-Up Center & Patient Availability Invitations

- **Files:** `staff_pending_confirmations.php`, `api/fetch_pending_confirmations.php`, `includes/pending_confirmation_toolbar.php`, `api/bulk_resend_confirmation.php`, `admin_bulk_resend_pending_confirmations.php`, `api/send_appointment_reminder.php`, `api/send_payment_reminder.php`, `api/send_availability_invite.php`, `patient_availability.php`, `patient_submit_availability.php`, `api/get_availability_request.php`.
- **Tables & Columns:** `appointments`, `treatment_plan_items`, `patient_packages`, `patient_availability_invitations`, `appointment_email_deliveries`, `email_jobs`, `audit_logs`, `users`.
- **Execution Chain & 6-Tab Filter Logic (`api/fetch_pending_confirmations.php`):**
  1. `all`: Appointments with `status IN ('pending_confirmation','confirmed','transferred')` and date >= today.
  2. `pending`: Upcoming `pending_confirmation` appointments awaiting patient confirmation.
  3. `confirmed`: Upcoming `confirmed` appointments.
  4. `inactive_missed`: Distinct patients who had a `no_show` appointment and currently have NO future active appointment.
  5. `with_balance`: Patients with outstanding balance across EITHER `treatment_plan_items` (`balance > 0 AND status IN ('pending','scheduled','completed')`) OR `patient_packages` (`remaining_balance > 0 AND status = 'ACTIVE'`).
  6. `ready_to_schedule`: Patients with `patient_availability_invitations.status IN ('submitted','reviewed')` and NO active future appointment.
- **Bulk Resend (`api/bulk_resend_confirmation.php`, `admin_bulk_resend_pending_confirmations.php`):**
  - Loops over eligible pending appointments, delegates to resend service respecting cooldown/24h limits, writes summary entry to `audit_logs (users_id, action)` (`"Bulk Email Job: Processed X. Completed: Y, Skipped: Z, Failed: W"`).
- **Availability Invitation Lifecycle:**
  - `api/send_availability_invite.php` creates row in `patient_availability_invitations` (`status = 'pending'`, SHA-256 `token_hash`, `expires_at`) and emails public link.
  - `patient_availability.php` renders public form (side effect: marks expired on GET if `expires_at <= NOW()`).
  - `patient_submit_availability.php` stores `today_morning`, `today_afternoon`, `today_evening`, `preferred_dates`, `patient_notes`, transitions `pending -> submitted`, sets `used_at = NOW()`.
  - `api/get_availability_request.php` returns invitation details (side effect: transitions `submitted -> reviewed` on GET!).
  - Creating an appointment for the patient transitions `pending`/`submitted`/`reviewed` -> `scheduled` (`scheduled_appt_id` populated).

---

### 3.5 Patient Directory, Registration, Editing, Assignment, Transfer & Release

- **Files:** `patient_records_list.php`, `staff_create_patient.php`, `staff_edit_patient.php`, `ajax_get_patient_record.php`, `staff_assign_patient.php`, `doctor_release_patient.php`, `create_patient_assignment_request.php`, `doctor_respond_patient_assignment_request.php`, `doctor_request_patient_transfer.php`, `doctor_respond_patient_transfer.php`, `cancel_patient_transfer_request.php`.
- **Tables & Columns:** `users`, `patient_assignments`, `patient_assignment_requests`, `patient_transfer_requests`, `patient_release_logs`, `appointments`, `queue_tickets`, `patient_visits`, `audit_logs`, `households`, `household_members` (migration-only).
- **Validation & Business Rules:**
  - **Create Patient (`staff_create_patient.php` + `includes/staff/patient_intake_modal.php`):**
    - Required: `first_name` (<=100), `last_name` (<=100), `phone` (regex `/^09\d{9}$/`, 11-digit PH mobile), `birthday` (`Y-m-d`, `<= today`), `intake_source` (`walk-in` -> `is_walk_in = 1`, `phone` -> `is_walk_in = 0`).
    - Optional: `middle_name` (<=100), `suffix` (<=20), `email` (**optional**; `FILTER_VALIDATE_EMAIL` if non-empty; duplicate patient emails **allowed**, blocked ONLY if matching a non-patient user `role != 'patient'`), `gender` (**optional/nullable**; if provided must be in `Male`, `Female`, `Other`), `address`, `medical_history`.
    - Creates `users` row with `role = 'patient'`, `account_enabled = 0`, `password = NULL`.
  - **Edit Patient (`staff_edit_patient.php`):**
    - Allows blank `$phone` (`if ($phone !== '' && !preg_match('/^09\d{9}$/', $phone))`).
    - Writes edit record to `audit_logs (users_id, action, timestamp)`.
  - **Patient Directory Filtering (`patient_records_list.php:936-1000`):**
    - Doctor tabs: `all`, `my_patients` (`EXISTS` active `patient_assignments` for `$currentUserId`), `unassigned` (`NOT EXISTS` active `patient_assignments`).
    - Staff/Admin tabs: `all`, `assigned`, `unassigned`.
    - Search matches `id`, `first_name`, `last_name`, `full_name`, etc. via `LIKE ?`.
  - **Direct Assign / Transfer / Release (`staff_assign_patient.php`):**
    - Roles: `staff`, `doctor`, `doc`, `admin`.
    - Actions: `direct_assignment`, `direct_transfer`, `release_patient`.
    - **In-Service Guard:** Blocks transfer if `patient_is_currently_in_service()` (active `current` queue ticket / open visit) with HTTP `409 PATIENT_IN_SERVICE`.
    - **Staff/Admin Release Reason:** Optional — defaults to `'Patient Released'` when blank! Closes active `patient_assignments` (`is_active = 0`, `transfer_type = 'release'`, `closed_at = NOW()`) and inserts `patient_release_logs`.
  - **Doctor Self-Release (`doctor_release_patient.php`):**
    - Role: `doctor` only.
    - **Reason is REQUIRED** (`422 missing_reason`).
    - Requires `patient_release_logs` table (`503` if missing).
    - **Conflict Guards (`409`):** Blocks if pending `patient_transfer_requests` exist OR active future appointments exist (`appointment_date > NOW() AND status IN ('pending_confirmation','confirmed','needs_reschedule')`).
  - **Request/Approval Flows:**
    - `create_patient_assignment_request.php` -> `doctor_respond_patient_assignment_request.php` (`pending` -> `accepted` | `declined` | `cancelled`).
    - `doctor_request_patient_transfer.php` -> `doctor_respond_patient_transfer.php` / `cancel_patient_transfer_request.php` (`pending` -> `accepted` | `declined` | `cancelled`).

---

### 3.6 Doctor Command Center (DCC) & 3-Tier Call-Next Priority

- **Files:** `doctor_dashboard.php`, `doctor_command_center_ajax.php`, `api/v1/doctor_command_center.php`, `app/Domains/DoctorCommandCenter/Controllers/DoctorCommandCenterController.php`, `app/Domains/DoctorCommandCenter/Services/QueueService.php`, `app/Domains/DoctorCommandCenter/Repositories/QueueRepository.php`, `doctor_call_patient.php`, `doctor_claim_patient.php`, `update_doctor_status.php`, `doctor_complete_visit.php`, `doctor_revert_visit.php`.
- **Tables & Columns:** `queue_tickets`, `appointments`, `patient_visits`, `users` (`queue_status`), `doctor_status_logs`, `treatment_sessions`, `treatment_plan_items`.
- **3-Tier Call-Next Algorithm (`QueueService::claimNextPatient($doctorId, $chairId = 1)`, `L290-505`):**
  - **Guard:** Blocks if doctor's `users.queue_status IN ('break_time','rest_day')`.
  - **Prior Current Handling (`L313-325`):** Reverts the doctor's previous `'current'` ticket back to `'waiting'` (`started_at = NULL`, `visit_id = NULL`) and **`DELETE`s** any open `patient_visits` for that ticket *(note: DENTRA V2 intentionally improves this to mark the prior ticket `'done'` and complete the visit instead of deleting the visit)*.
  - **Tier 1 (`L333-365`):** Own currently eligible waiting tickets (`qt.queue_date = CURDATE()`, `qt.status = 'waiting'`, `a.doctor_id = $doctorId`, AND `a.scheduled_start_at IS NULL OR TIME(a.scheduled_start_at) = '00:00:00' OR a.scheduled_start_at <= DATE_ADD(NOW(), INTERVAL 15 MINUTE)`), ordered by `scheduled_start_at` (or `check_in_time`), `check_in_time`, `queue_number` (`FOR UPDATE`).
  - **Tier 2 (`L370-408`):** Shared eligible pool (`a.doctor_id IS NULL OR a.doctor_id != $doctorId`, plus walk-ins where `qt.appointment_id IS NULL`) within the same 15-minute due window.
  - **Tier 3 (`L413-442`):** Fallback pool of ANY `waiting` ticket today (including early arrivals), prioritizing `COALESCE(a.doctor_id, qt.scheduled_doctor_id, qt.doctor_id) = $doctorId` first.
  - **Activation:** Inserts `patient_visits (patient_id, doctor_id, treating_doctor_id, appointment_id, queue_id, status = 'open')`, updates `queue_tickets SET status = 'current', started_at = NOW(), visit_id = ?, doctor_id = ?` while preserving `scheduled_doctor_id`, sets Chair 1 `'occupied'`.
- **DCC Queue & Appointments Display Sort (`doctor_command_center_ajax.php:636-670`):**
  1. `current` (in-chair) first
  2. Own patient/appointment (`is_own_appointment`)
  3. `open_time` above `fixed_one_hour`
  4. Chronological `sort_time`
  5. `waiting` / `checked_in`
  6. Numeric ID tie-breaker
- **Doctor Status & Visit Transitions:**
  - `update_doctor_status.php`: Updates `users.queue_status` (`available`, `idle`, `break_time`, `rest_day`) and inserts into `doctor_status_logs`.
  - `doctor_revert_visit.php`: Reverts `current` ticket back to `waiting`, frees chair.
  - `doctor_complete_visit.php`: Completes `patient_visits` (`status = 'completed'`, `completed_at = NOW()`), sets `queue_tickets.status = 'done'`, `completed_time = NOW()`, marks linked `appointments.status = 'completed'`, frees chair, finalizes ledger rows, and returns receipt trigger data.

---

### 3.7 Clinical Workspace: SOAP Notes, Amendments, 5-Image Attachments & Odontogram

- **Files:** `doctor_workspace.php`, `resources/views/doctor/{workspace,patient_header,sticky_toolbar,soap_notes}.php`, `save_visit_notes.php`, `save_clinical_summary.php`, `amend_visit_note.php`, `includes/workspace/{attachments,odontogram}.php`, `upload_visit_attachment.php`, `delete_visit_attachment.php`, `serve_attachment.php`, `get_odontogram_data.php`, `get_procedure_templates.php`, `assets/js/{workspace-core,workspace-attachments,workspace-odontogram,workspace-ledger}.js`.
- **Tables & Columns:** `patient_visits`, `clinical_note_amendments`, `visit_attachments`, `procedure_templates`, `treatment_plan_items`, `visit_treatment_ledger`, `medical_records`.
- **Workflow Details:**
  - **Modes (`patient_header.php:32-41`):** `consultation` (active editable), `history` (read-only), `migration` (historical).
  - **SOAP Notes (`save_visit_notes.php`, `save_clinical_summary.php`):** Saves `chief_complaint`, `findings`, `treatment_notes`, `progress_notes`, `follow_up_recommendation`, `additional_notes`, `clinical_summary`, `doctor_notes` directly on `patient_visits`.
  - **Post-Completion Amendments (`amend_visit_note.php`):** Appends immutable amendment rows to `clinical_note_amendments (visit_id, field_name, original_text, amended_text, amendment_reason, amended_by_user_id, amended_at)`.
  - **5-Image Attachments (`includes/workspace/attachments.php`, `assets/js/workspace-attachments.js`, `upload_visit_attachment.php`, `delete_visit_attachment.php`, `serve_attachment.php`):**
    - Hard limit: **5 images per visit** (enforced both client-side `attachments.length >= 5` and server-side in `upload_visit_attachment.php`).
    - Accepted types: `xray`, `clinical_photo`, `before`, `after`, `other`; MIME/accept: `image/jpeg`, `image/png`, `image/webp`, `image/gif`.
    - Stored on disk under webroot `private/visit_attachments/{visit_id}/` (relying on `.htaccess`) and streamed via `serve_attachment.php?id=...`.
    - Lightbox supports rotate, prev/next navigation, and download.
  - **Odontogram (`includes/workspace/odontogram.php`, `assets/js/workspace-odontogram.js`, `get_odontogram_data.php`):**
    - Permanent FDI adult 32-tooth grid: Upper right `18..11`, Upper left `21..28`, Lower right `48..41`, Lower left `31..38`.
    - 7 status color classes: `healthy`, `finding`, `restored`, `crowned`, `rct`, `extracted`, `implant` (derived dynamically by `get_odontogram_data.php` from patient's treatment/finding records rather than a dedicated normalized tooth table).
    - Multi-select teeth -> *"Add Row for Selected"* injects comma-separated sorted FDI tooth numbers into `DigitalIndexCard.addRow()` (or fallback `WorkspaceLedger.addRow()`).
  - **Procedure Templates (`get_procedure_templates.php`):** Returns doctor-scoped + global rows from `procedure_templates` (`trigger_keyword`, `finding_text`, `default_fee`, `clinical_summary`, `tooth_number_hint`).

---

### 3.8 Treatment Ledger & Digital Index Card (`tdy`, Lock & Split, Staff Mode, Edit Logs)

- **Files (Primary DIC Pipeline):** `api/treatment_ledger.php`, `app/Domains/Workspace/Repositories/DigitalIndexCardRepository.php`, `app/Domains/Workspace/Repositories/TreatmentCardRepository.php`, `includes/components/digital_index_card.php`, `ajax_treatment_card.php`.
- **Files (Legacy Parallel Pipeline):** `get_ledger_rows.php`, `save_ledger_rows.php`, `assets/js/workspace-ledger.js`, `BillingRepository::treatmentLedger()`, `BillingRepository::updateLedgerPayment()`.
- **Tables & Columns:** `treatment_cards`, `treatment_plan_items`, `treatment_sessions`, `treatment_session_items`, `treatment_history` (+ parallel `visit_treatment_ledger`, `visit_services`, `ledger_edit_log`, `treatment_ledger_edit_logs`).
- **Calculations & Core Rules (`DigitalIndexCardRepository.php` + `api/treatment_ledger.php`):**
  - **Row Balance Formula:** `balance = COALESCE(fee, 0) - COALESCE(discount, 0) - COALESCE(paid, 0)`.
  - **Active Card Query (`loadCard()`):** Returns `treatment_plan_items WHERE status != 'cancelled'`.
  - **Summary Totals:** Excludes fully settled completed/locked rows (`status IN ('completed','locked') AND balance <= 0.01`) from active outstanding summary; computes `today_*` totals strictly across rows where `is_selected_for_visit = 1` (`tdy`).
  - **`tdy` (`is_selected_for_visit`) Selection:** Doctors toggle rows via `toggle_select` action to include procedures in the current visit's settlement/completion batch. Toggling is forbidden on `LOCKED`, `COMPLETED`, or `CANCELLED` rows.
  - **Staff Payment-Only Mode (`STAFF_PAYMENT`):** Staff may ONLY mutate `paid` on open or partially paid rows; blocked from creating rows, deleting rows, toggling `tdy`, or modifying `procedure_name`, `tooth`, `planned_date`, `fee`, or any `LOCKED`/`CANCELLED`/settled `COMPLETED` row.
  - **Lock & Split on Finalize (`finalizeTransaction` / `completeVisit`):**
    - `fee > 0` AND `paid >= (fee - discount) - 0.01` -> `status = 'completed'` (locked; records `visit_id_completed`, `completed_date`).
    - `fee == 0` AND `paid == 0` with procedure recorded -> `status = 'completed'`.
    - `0 < paid < net` (partial payment) -> `status = 'scheduled'` (remains **unlocked** to accept subsequent installment payments!).
    - `paid <= 0` AND `fee > 0` -> `status = 'scheduled'`, `is_selected_for_visit = 0` (unlocked & deselected from today).
  - **Package Discount Auto-Application (`getPatientActivePackage()`):** An active package's `discount_percent` automatically applies to **NEW** ledger rows ONLY when the patient has an `ACTIVE` `patient_packages` enrollment **AND** `payment_count > 0` (at least one completed package payment > 0). Existing rows are NOT retroactively recalculated.
  - **Edit History Logging:**
    - `DigitalIndexCardRepository` & `TreatmentCardRepository` write human-readable summaries to `treatment_history` (`api/treatment_ledger.php?action=audit_logs`).
    - `save_ledger_rows.php` and `BillingRepository::updateLedgerPayment()` write field-level `old_value -> new_value` + `edit_reason` rows to `ledger_edit_log`.

---

### 3.9 Packages & Installments (`applied` Edit Lock, One Active Package, Void Payment)

- **Files:** `packages_list.php`, `app/Domains/Packages/Services/PackageService.php`, `api/packages/void_payment.php`, `staff_record_package_payment.php`, `resources/views/components/patient/package_modals.php`.
- **Tables & Columns:** `clinic_packages`, `patient_packages`, `package_payments`, `invoices`, `invoice_items`, `payment_transactions`.
- **Validation & Business Rules:**
  1. **Unique Package Name:** Case-insensitive uniqueness enforced across `clinic_packages.package_name`.
  2. **`applied` Edit Lock (`packages_list.php`):** Checks `SELECT 1 FROM patient_packages WHERE package_id = ? LIMIT 1`. If any patient has ever been enrolled in the package, UI disables the Edit button and POST edit redirects with `error=applied_cannot_edit`.
  3. **One Active Package Rule (`PackageService::enrollPatient()`):** Enrolling a patient in a new package automatically cancels any prior `'ACTIVE'` `patient_packages` record (`status = 'CANCELLED'`), snapshots `contract_amount`, sets `remaining_balance = contract_amount`, `status = 'ACTIVE'`.
  4. **Installment Payment Recording (`PackageService::recordPayment()`):**
     - Requires `amount > 0` and `amount <= remaining_balance`; refuses `COMPLETED`/`CANCELLED` packages.
     - Inserts `package_payments (status = 'completed', previous_balance, new_balance, remarks, recorded_by)`.
     - Updates `patient_packages.remaining_balance`; if `new_balance <= 0.00`, transitions `patient_packages.status` -> `'COMPLETED'`.
  5. **Void Package Payment (`api/packages/void_payment.php` -> `PackageService::voidPayment()`):**
     - Locks `package_payments` and `patient_packages` rows (`FOR UPDATE`).
     - Marks payment `status = 'voided'`, stores `void_reason`, `voided_by`, `voided_at`.
     - Recomputes `remaining_balance = contract_amount - SUM(completed package_payments)`.
     - Reverts `patient_packages.status` from `'COMPLETED'` back to `'ACTIVE'` if recomputed `remaining_balance > 0`.
     - Inserts a negative `'void'` row into `payment_transactions` linked to the package invoice.

---

### 3.10 Billing, POS, Void, Receipts & CSV Export Audit

- **Files:** `staff_billing_transactions.php`, `app/Domains/Billing/Controllers/BillingController.php`, `app/Domains/Billing/Services/BillingService.php`, `app/Domains/Billing/Repositories/BillingRepository.php`, `staff_record_payment.php`, `staff_void_invoice.php`, `resources/views/staff/billing.php`, `includes/components/receipt_modal.php`, `send_receipt_email.php`.
- **Tables & Columns:** `invoices`, `invoice_items`, `payment_transactions`, `package_payments`, `patient_packages`, `visit_treatment_ledger`, `ledger_edit_log`.
- **Execution Chain & Rules:**
  - **Auto-Sync Side Effect on Read (`BillingRepository::syncPackageInvoices()`):** Called inside `BillingRepository::summary()` on GET load; automatically inserts missing `INV-PKG-{payment_id}` rows (`invoice_status = 'ready'`, `payment_status = 'paid'`) for completed `package_payments`.
  - **Record Full Invoice Payment (`staff_record_payment.php`):**
    - Rejects `void`, `draft`, or already `paid` invoices.
    - **Full Payment Only:** Enforces `$amount >= invoice.total` (no multi-tender or partial invoice split at POS).
    - Requires payment `reason`/method text.
  - **Void Invoice (`staff_void_invoice.php`):**
    - Requires non-empty `reason`.
    - Forbids voiding an already `void` OR already `paid` invoice (no refund flow on paid invoices).
    - Updates `invoices.invoice_status = 'void'`, `voided_at = NOW()`.
  - **Staff Ledger Payment Adjustment (`resources/views/staff/billing.php:442-443` -> `staff_billing_transactions.php?action=update_ledger_payment`):**
    - Prompts optional reason, validates `0 <= paid_amount <= fee`, updates `visit_treatment_ledger.paid_amount` and logs to `ledger_edit_log`.
  - **Official Payment Receipt (`includes/components/receipt_modal.php`, `send_receipt_email.php`):**
    - Single shared modal renders itemized invoice/package receipt, prints 80mm thermal popup (`window.printDccThermalReceipt()`), and emails HTML receipt via `POST send_receipt_email.php` (`fastcgi_finish_request()` + direct PHPMailer SMTP).
  - **CSV Export Status (Verified):** Case-insensitive full-repo search (`fputcsv`, `text/csv`, `csv`, `blob`) across all non-vendor/non-scratch PHP & JS files returned **ZERO** matches. Legacy V1 has **no CSV export functionality**; CSV export is a DENTRA V2 value-add.

---

### 3.11 Activity Logs & Admin Governance

- **Files:** `patient_records_list.php` (`L594-933`), `get_global_activity_logs.php`, `admin_dashboard.php`, `adminDashboard.php`, `includes/admin/admin_dashboard_data.php`, `admin_create_user.php`, `admin_toggle_account_state.php`, `app/Shared/Audit/AuditLogger.php`.
- **Tables & Columns:** `audit_logs`, `appointments`, `patient_visits`, `invoices`, `package_payments`, `treatment_plan_items`, `treatment_history`, `treatment_ledger_edit_logs`, `ledger_edit_log`, `patient_assignments`, `patient_release_logs`, `patient_transfer_requests`, `users`.
- **Activity Log Aggregation:**
  - **Per-Patient Timeline (`patient_records_list.php:594-932`):** Unions in PHP memory across 11 sources: `appointments`, `patient_visits`, clinical notes snippets, `invoices`, `package_payments` (including voided), `treatment_plan_items`, `treatment_history`, `treatment_ledger_edit_logs`, `ledger_edit_log`, `patient_assignments`, `patient_release_logs`, `patient_transfer_requests`, and patient registration (`users.created_at`). Supports filters (`all`, `services`, `transfers`, `visits`) and substring search.
  - **Global Activity Feed (`get_global_activity_logs.php`):** Aggregates clinic-wide events (`patient_release_logs`, `patient_transfer_requests`, visits, ledger/services) with `filter` and `search` query params.
- **Admin Governance:**
  - `admin_dashboard.php` + `AdminDashboardDataService` (`admin` role only): displays Today's Appointments, Pending Confirmations (`status='pending_confirmation' AND needs_confirmation_by='patient' AND confirmed_at IS NULL AND appointment_date > NOW()`), Active Doctors, Active Staff.
  - `admin_create_user.php`: `admin` only + CSRF; enforces strong password (>=8 chars, upper, lower, digit) for roles `admin`, `doctor`, `staff`, `patient`.
  - `admin_toggle_account_state.php`: `admin` only + CSRF; toggles `users.account_enabled` for `admin`/`doctor`/`staff` only; blocks self-disable (`403 self_modification`) and disabling the last active admin (`403 last_admin`).

---

## 4. Unsafe, Fragile & Obsolete Legacy Patterns — DO NOT COPY into DENTRA V2

Every item below was directly verified in Legacy V1 source/DDL and **must NOT be replicated** in DENTRA V2:

| # | Severity | Legacy Pattern & Exact Location | Why Unsafe / Obsolete | DENTRA V2 Replacement Standard |
| ---: | :--- | :--- | :--- | :--- |
| 1 | **CRITICAL** | **Plaintext PII/PHI in Database** (`database/clinic_db.sql` `users`, `appointments`, `patient_visits`, `medical_records`, `audit_logs`) | Names, DOB, phone, email, address, diagnoses, SOAP notes, and SMS phone numbers stored unencrypted at rest. | AES-256-GCM envelope encryption (`CryptoService`, `PatientCryptoService`) + HMAC blind indexes for deterministic lookup. |
| 2 | **CRITICAL** | **Public Waiting TV Full-Name Leak** (`helpers/queue_presenter.php:128-129, 142-143` -> `queue_sse.php`) | Unauthenticated SSE stream broadcasts `'patient_full_name'` in raw JSON payloads to any browser or kiosk subscriber. | Strict Zero-PHI public display (`PublicQueueDisplayController::buildQueueState()`): queue code, dentist name, status, timestamps ONLY; zero patient names/phones/chart numbers. |
| 3 | **CRITICAL** | **IDOR & Unsanitized Header in Attachment Serving** (`serve_attachment.php:1-66`) | Authenticates role only; queries `WHERE a.attachment_id = ?` with zero tenant/branch/patient ownership check, stores files inside webroot `private/visit_attachments/` relying on `.htaccess`, and emits raw `Content-Disposition` filename. | Private Laravel storage (`tenants/{tenantId}/encounters/{visitId}/...`), verified tenant+branch+clinical capability checks (`ClinicalAttachmentController`), `X-Content-Type-Options: nosniff`, `Cache-Control: no-store, private`. |
| 4 | **HIGH** | **Missing CSRF Protection on Package Mutations** (`packages_list.php`) | POST handlers for creating/editing/archiving `clinic_packages` perform no CSRF token verification. | Laravel `VerifyCsrfToken` middleware on all web routes + `CapabilityResolver` + read-only subscription guard. |
| 5 | **HIGH** | **SQL Concatenation & Raw Query Interpolation** (`doctor_command_center_ajax.php:104,112,123,128,134`; `patient_availability.php` / `api/get_availability_request.php`) | Direct integer/string concatenation into `$db->query(...)` instead of bound prepared statements. | Eloquent ORM / parameterized Query Builder with global `BelongsToTenant` & `BelongsToBranch` scoping. |
| 6 | **HIGH** | **Predictable Confirmation Form Nonce** (`confirm_appointment.php` / `confirm_appointment_action.php`) | Computes deterministic form nonce as `hash('sha256', $rawToken . 'nonce' . date('Y-m-d'))` rather than a cryptographically random CSRF session token. | Laravel session CSRF + SHA-256 hashed single-use `appointment_tokens` with rate limiting (`throttle:20,1`). |
| 7 | **HIGH** | **Public Webroot Debug Log Leak** (`confirm_appointment.php`) | Appends execution traces to `confirm_runtime.log` directly inside webroot. | Structured server-side logging outside webroot + tamper-resistant `security_audit_events`. |
| 8 | **HIGH** | **Silent Failure in `AuditLogger`** (`app/Shared/Audit/AuditLogger.php:19-31`) | Inserts into non-existent columns (`user_id, entity_type, entity_id, details, created_at`) on `audit_logs (log_id, users_id, action, timestamp)` and catches/silences every exception. | Strictly schema-validated `SecurityAuditService` writing to `security_audit_events`. |
| 9 | **MEDIUM** | **Database Writes Inside HTTP `GET` Requests** (`BillingRepository::syncPackageInvoices()`, `staff_dashboard.php:19-28`, `doctor_command_center_ajax.php:36-46`, `patient_availability.php`, `api/get_availability_request.php`) | GET endpoints mutate invoice rows, ticket statuses, and invitation states (`submitted -> reviewed`, `expired`), violating idempotency and creating race conditions. | Mutations strictly on POST/PUT/PATCH/DELETE actions or scheduled Artisan commands (`clinic:evaluate-reminders`, `calendar:prune-changes`). |
| 10 | **MEDIUM** | **Dual Clinical Ledger Split-Brain** (`visit_treatment_ledger` vs `treatment_plan_items`) | Two parallel schemas & UI components cause billing/balance drift (`BillingRepository` reads `visit_treatment_ledger`, while Follow-Up `with_balance` reads `treatment_plan_items`). | Single consolidated `visit_treatment_ledgers` + `ledger_edit_logs` model with `tdy` boolean and soft deletes. |
| 11 | **MEDIUM** | **Destructive Visit Deletion on Call-Next** (`QueueService::claimNextPatient():313-325`) | Calling the next patient `DELETE`s an open `patient_visits` row and reverts the prior ticket to `waiting`, risking orphaned clinical data. | `ClaimNextQueuePatientAction` safely concludes prior `current` ticket (`done`) and completes its `PatientVisit` inside a DB transaction. |
| 12 | **MEDIUM** | **Schema/ENUM Drift Bugs** (`queue_tickets.status = 'no_show'`, `ajax_get_patient_record.php` `l.id` vs `l.ledger_id`, `send_receipt_email.php` uninitialized `$itemDescription`) | Silent SQL truncation/errors and broken legacy views. | Strongly typed Laravel migrations, Eloquent models, FormRequests, and automated PHPUnit feature tests. |
| 13 | **LOW** | **Single-Tenant Flat Auth & Obsolete Subsystems** (`users` single table mixing clinic staff & patients, `mock_accounts`, `sms_*` Android gateway, `ortho_contracts`, `billing`, `messages`, direct `PHPMailer` in `fastcgi_finish_request()`) | Cannot isolate tenants/branches, lacks OIDC/SSO, blocks web workers on SMTP, and carries dead tables. | Multi-tenant `tenants`/`branches`/`tenant_memberships`/`branch_memberships`, separate `patients` table, Xoftware X OIDC PKCE SSO, queued `NotificationOrchestratorService` (Messenger/Email/SMS/Push) with `PhiLeakDetector` & consent enforcement. |
