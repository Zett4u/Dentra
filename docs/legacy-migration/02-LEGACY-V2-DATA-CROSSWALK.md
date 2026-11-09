# DENTRA V2 — Legacy to V2 Data Crosswalk

**Legacy Source Schema:** `/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql` (65 tables verified by direct file inspection)  
**Target Schema:** `/home/zendrick/projects/Clinic/database/migrations/` (Laravel MySQL Multi-Tenant Encrypted Schema)

---

## 1. Core Identity, Tenant & Assignment Mapping

| Legacy Table | Key Legacy Columns | Target V2 Table(s) | Transformation / Security Modernization | Missing / Implementation Note |
| :--- | :--- | :--- | :--- | :--- |
| `users` (`role='patient'`) | `id`, `first_name`, `middle_name`, `last_name`, `suffix`, `email`, `phone`, `birthday`, `gender`, `address`, `profile_img`, `created_at` | `patients`, `patient_branch_assignments` | Plaintext `email`/`phone` converted to `AES-256-GCM` ciphertext (`email_ciphertext`, `phone_ciphertext`) + deterministic HMAC blind index (`email_lookup_hmac`, `phone_lookup_hmac`); `chart_number` allocated atomically via `tenant_chart_sequences`; `tenant_id` + `branch_id` scoped | **Gap:** Medical alerts & allergies are not yet columns/encrypted storage in `patients`; add encrypted/governed `allergies_summary` & `medical_alerts_summary` in Slice 1 |
| `users` (`role IN ('admin','doctor','staff')`) | `id`, `first_name`, `last_name`, `email`, `phone`, `role`, `account_enabled`, `password` | `users`, `tenant_memberships`, `branch_memberships`, `dentist_profiles` | Central OAuth/TOTP/Laravel auth; PII encrypted on `users` (`email_ciphertext`, `phone_ciphertext`); tenant role placed on `tenant_memberships.role` (never rely solely on `users.role`!) | Fix V2 controllers (`DoctorCommandCenterController`, `FollowUpCenterController`, `ClinicalAttachmentController`) reading `$user->role` directly |
| `patient_assignments` | `assignment_id`, `patient_id`, `doctor_id`, `assigned_by`, `assigned_at`, `updated_at`, `is_active`, `closed_by_user_id`, `closed_at`, `transfer_reason`, `transfer_type` | `patient_doctor_assignments` *(New Migration in Slice 1)* | Adds `tenant_id`, `branch_id` (nullable), FK to `patients` & `users`, preserves single active assignment (`is_active=1`) + full closed transfer/release history | **Missing in V2 prior to Slice 1** |
| `patient_release_logs` | `release_id`, `patient_id`, `from_doctor_id`, `released_by`, `released_by_role`, `reason`, `released_at`, `created_at` | `patient_release_logs` *(New Migration in Slice 1)* | Adds `tenant_id`, `branch_id`, immutable audit timestamps + cross-link to `security_audit_events` | **Missing in V2 prior to Slice 1** |
| `patient_transfer_requests` | `transfer_request_id`, `patient_id`, `from_doctor_id`, `to_doctor_id`, `requested_by`, `reason`, `status`, `created_at`, `responded_at` | Planned in Slice 1 / Optional Cross-Doctor Request Extension | Legacy supports direct staff/doctor transfer AND doctor-to-doctor transfer requests (`pending`/`accepted`/`declined`/`cancelled`); direct transfer is core in Directory UI | Ensure `patient_doctor_assignments` supports direct assign/transfer/release immediately; track `patient_transfer_requests` status transparently |

---

## 2. Scheduling, Queue & Encounter Mapping

| Legacy Table | Target V2 Table(s) | Key Transformation & Crosswalk Notes |
| :--- | :--- | :--- |
| `appointments` | `appointments` + `appointment_status_histories` | `appointment_id` -> crosswalk; `scheduling_type` (`fixed_one_hour`, `open_time`), `appointment_day`, `scheduled_start_at`, `scheduled_end_at`, `purpose`/`notes`, `doctor_id` -> `dentist_user_id` |
| `appointment_tokens` | `appointment_tokens` | Single-use SHA-256 token hash; only unconsumed unexpired future tokens need migration if active window |
| `queue_tickets` | `queue_tickets` + `queue_assignment_logs` + `walk_in_intakes` | Preserves `queue_date`, `queue_number`, `queue_code`, `scheduled_dentist_user_id` vs `dentist_user_id`, `is_walk_in`, timestamps |
| `patient_visits` | `patient_visits` + `dentist_chair_sessions` | `visit_id` -> `id`; `doctor_id`, `treating_doctor_id`, `visit_type`, `status`, `started_at`, `completed_at`, `chief_complaint`, `notes` |
| `medical_records` & `clinical_notes` | `clinical_notes` + `clinical_note_amendments` | Encrypted SOAP / findings text with immutable completion timestamps & author IDs |
| `visit_treatment_ledger` & `treatment_plan_items` | `visit_treatment_ledgers` + `ledger_edit_logs` + `patient_tooth_records` | Tooth, finding/procedure, `fee`, `discount_amount`, `paid_amount`, calculated `balance`, `status`, `tdy` flag, full `ledger_edit_logs` history |
| `visit_attachments` (filesystem uploads) | `visit_attachments` + `storage/app/private/tenants/{tenant_id}/visits/...` | **File Crosswalk Rule:** Verify source file SHA-256 & byte length during dry-run; copy into private tenant-scoped storage; never serve unauthenticated public URLs |

---

## 3. Financial, Packages & Follow-Up Mapping

| Legacy Table | Target V2 Table(s) | Key Transformation & Financial Integrity Rules |
| :--- | :--- | :--- |
| `clinic_packages` | `clinic_packages` | Exact integer/decimal `DECIMAL(12,2)` fee preservation (never round/modify clinic prices); track creator (`created_by_user_id`) & `created_at` |
| `patient_packages` | `patient_packages` | Contract price locked on enrollment (`total_payable`, `amount_paid`, `remaining_balance`, `status`) even if catalog package later edits/archives |
| `invoices`, `invoice_items`, `payment_transactions`, `package_payments` | `invoices`, `invoice_items`, `payment_transactions`, `package_payments` | Reconcile sum of clinical `fee - discount` & `package_payments` against `invoices.total_amount`, `amount_paid`, `balance_due`; prevent double-counting package installments (`source_type='package'`) |
| `appointment_email_deliveries` / `follow_ups` | `clinical_follow_ups`, `clinical_followup_logs`, `notification_deliveries` | Preserve outbound send audit trail, recipient masked address, `sent`/`failed_retryable`/`failed_terminal` classification |
