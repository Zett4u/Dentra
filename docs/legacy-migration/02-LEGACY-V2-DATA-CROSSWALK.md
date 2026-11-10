# DENTRA V2 — Legacy to V2 Data Crosswalk

**Legacy Source Schema:** `/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql` (65 tables verified by direct file inspection)  
**Target Schema:** `/home/zendrick/projects/Clinic/database/migrations/` (Laravel MySQL Multi-Tenant Encrypted Schema)

---

## 1. Core Identity, Tenant & Assignment Mapping

| Legacy Table | Key Legacy Columns | Target V2 Table(s) | Transformation / Security Modernization | Missing / Implementation Note |
| :--- | :--- | :--- | :--- | :--- |
| `users` (`role='patient'`) | `id`, `first_name`, `middle_name`, `last_name`, `suffix`, `email`, `phone`, `birthday`, `gender`, `address`, `profile_img`, `created_at` | `patients`, `patient_branch_assignments` | Plaintext `email`/`phone` converted to `AES-256-GCM` ciphertext (`email_ciphertext`, `phone_ciphertext`) + deterministic HMAC blind index (`email_lookup_hmac`, `phone_lookup_hmac`); `chart_number` allocated atomically via `tenant_chart_sequences`; `tenant_id` + `branch_id` scoped | **Resolved in Slice 1 (`DEF-S1-04`):** Encrypted `allergies_ciphertext` and `medical_alerts_ciphertext` added via `2026_11_09_100003_add_encrypted_medical_alerts_to_patients_table.php` and verified end-to-end locally |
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
| `visit_attachments` (filesystem uploads) | `visit_attachments` + `storage/app/private/tenants/{tenant_id}/encounters/{visit_id}/legacy_{attachment_id}_{basename}` | **File Crosswalk Rule:** Stream-verify source file presence, byte length, and SHA-256 during `--dry-run`; stream-copy into private `local` disk (`app/private`), re-hash destination SHA-256 to prove bit-exact transfer, and serve strictly through authenticated tenant/branch/role-checked `ClinicalAttachmentController::show`; skip orphan `visit_id=0` and log missing disk files explicitly |

---

## 3. Financial, Packages & Follow-Up Mapping

| Legacy Table | Target V2 Table(s) | Key Transformation & Financial Integrity Rules |
| :--- | :--- | :--- |
| `clinic_packages` | `clinic_packages` | Exact integer/decimal `DECIMAL(12,2)` fee preservation (never round/modify clinic prices); track creator (`created_by_user_id`) & `created_at` |
| `patient_packages` | `patient_packages` | Contract price locked on enrollment (`total_payable`, `amount_paid`, `remaining_balance`, `status`) even if catalog package later edits/archives |
| `invoices`, `invoice_items`, `payment_transactions`, `package_payments` | `invoices`, `invoice_items`, `payment_transactions`, `package_payments` | Reconcile sum of clinical `fee - discount` & `package_payments` against `invoices.total_amount`, `amount_paid`, `balance_due`; prevent double-counting package installments (`source_type='package'`) |
| `appointment_email_deliveries` / `follow_ups` | `clinical_follow_ups`, `clinical_followup_logs`, `notification_deliveries` | Preserve outbound send audit trail, recipient masked address, `sent`/`failed_retryable`/`failed_terminal` classification |
| `patient_availability_invitations` | `clinical_follow_ups` (`LEG-PAI-{invitation_id}`) | Maps `pending`/`reviewed`/`scheduled`/`expired` invitations (`AVAILABILITY_INVITE_ORPHAN_PATIENT` skips deleted patients) |

---

## 4. Slice 7 Crosswalk Persistence, Anomaly Rules & Batch Rollback Architecture (`LEGACY-MIG-01`)

- **Deterministic Crosswalk Table (`legacy_id_crosswalks` / `LegacyIdCrosswalk`):**
  - Unique constraint `uq_crosswalk_tenant_source (tenant_id, source_system, source_table, source_id)` with `migration_batch`, `v2_table`, `v2_id`, `source_checksum` (SHA-256), and non-PII JSON `metadata` (`reused_existing`, attachment `storage_path`, workforce membership ownership flags).
- **Streaming MySQL SQL Dump Parser (`LegacySqlDumpParser`):**
  - Reads `CREATE TABLE` DDL + `INSERT [IGNORE] INTO ... VALUES ...` across 64KB chunks with full string-escape (`\'`), backtick, `-- `, `#`, and `/* ... */` comment awareness. Never relies on `sampleLegacyDataset()` unless `--use-sample-dataset` is explicitly passed (`DEF-S7-01` fail-closed fix).
- **Verified Anomaly & Safety Handling:**
  - `users` (`role IN ('admin','doctor','staff')` & `'patient'`): `--sanitize` deterministically masks BOTH patient and workforce names/emails/phones/addresses to synthetic non-PII labels; unsanitized non-E164 legacy phones (e.g., `'-#-#####'`) fall back safely to `AES-256-GCM` envelope encryption (`NON_STANDARD_PHONE_FORMAT`) without throwing validation errors; invalid `'0000-00-00'` dates map to `null`.
  - `medical_records`: Matched `appointment_id` records enrich linked `patient_visits` / `clinical_notes`; standalone historical records (`appointment_id IS NULL` or unlinked) import as historical `completed` visits with locked `ClinicalNote` rows so older clinical history is preserved.
  - `treatment_session_items` / `visit_treatment_ledger`: Strictly validate FDI permanent (`11–48`) and primary (`51–85`) tooth numbers before inserting into `patient_tooth_records`; non-FDI tooth strings (e.g. `'3'`) stay on the text ledger and emit `NON_FDI_TOOTH_NUMBER`.
  - `clinic_packages` / `patient_packages` / `package_payments`: Case-insensitive package catalog reuse sets `reused_existing=true`; `patient_packages` preserves exact legacy `contract_amount` and `remaining_balance` even where legacy historical `package_payments` rows show pre-ledger variances (`PATIENT_PACKAGE_BALANCE_VARIANCE`).
  - `invoices` / `invoice_items` / `payment_transactions`: Orphans (`INVOICE_ITEM_ORPHAN_INVOICE_ID`, etc.) are filtered and counted cleanly; legacy `payment_status='paid'` invoices lacking `payment_transactions` rows preserve exact `amount_paid = total` (`INVOICE_PAID_WITHOUT_TX`).
- **Deterministic Batch Rollback (`--rollback --batch=<id>`):**
  - Resolves target batch rows from `legacy_id_crosswalks`, clears circular `queue_tickets.visit_id` / `patient_visits.queue_ticket_id` FKs, deletes leaf -> parent batch-created rows inside a single DB transaction while **preserving** pre-existing tenant records (`reused_existing=true`) and other tenants, deletes copied files from `Storage::disk('local')`, removes batch crosswalk rows, invalidates `CapabilityResolver`, and logs `legacy.migration.rolled_back`.

---

## 5. Complete 65-Table Disposition, Anomaly Register & Structured Backup Proof (`2026-11-10`)

- **Complete 65-Table Inventory & Exceptions:** All `65` source tables (`7` full fidelity + `13` transformed + `4` historical reference + `29` excluded + `7` quarantined + `5` not yet covered = `65`) and all `13` historical clinical/financial anomaly groups (`EX-01`..`EX-13`, including the `4` `EX-06` legacy `partial` invoices covered 100% by `payment_transactions` -> `₱0.00` balance) are audited in [`09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`](./09-HISTORICAL-DATA-EXCEPTION-REGISTER.md).
- **Backup Manifest & Isolated Restore Verification:** Structured JSON `--backup-proof` schema (`MigrateLegacyClinicDataCommand::validateBackupManifest()`), local isolated DB+private-attachment restore proof (`clinic_v2_restore_verify`, `73=73` tables, `37`-file `/app/storage/app/private` tarball), and operator sign-off checklists are documented in [`10-CLINIC-OPERATOR-UAT-PACK.md`](./10-CLINIC-OPERATOR-UAT-PACK.md) and [`11-RELEASE-AND-INFRASTRUCTURE-READINESS.md`](./11-RELEASE-AND-INFRASTRUCTURE-READINESS.md).
