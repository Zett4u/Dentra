# WS1-017 — Schema & Foreign-Key Validation

## 1. Full Schema Classification (`86` Tables Across `99` Migrations)

- **Persistent Tables (`PERSISTENT_TABLES`):** **`69`** (added `appointment_reschedule_requests` — stores patient self-service reschedule history, reasons, reviewer audit user, and approval/rejection timestamps; classified as persistent business/clinical data, matching `CR-2026-12-16-04` and `CR-2026-12-16-01` addendum counts).
- **Ephemeral Tables (`EPHEMERAL_TABLES`):** **`16`** (`appointment_tokens` stays ephemeral and is scrubbed on migration).
- **System Tables (`SYSTEM_TABLES`):** **`1`** (`migrations`).
- **Total Verified Schema Tables:** **`86`**.

## 2. `appointment_reschedule_requests` Real DDL Verification

Inspected from:
- `database/migrations/2026_12_15_000002_create_appointment_reschedule_requests_table.php`
- `database/migrations/2026_12_16_000001_add_requested_time_to_appointment_reschedule_requests_table.php`
- `database/migrations/2026_12_16_000002_support_open_time_reschedule_requests.php`
- Verified live in isolated MySQL `INFORMATION_SCHEMA.KEY_COLUMN_USAGE` and `INFORMATION_SCHEMA.STATISTICS` (`clinic_ws1_017_rollback_test`):

| Column | Constraint / Nullability | Referential Target | On Delete | Inspector Enforcement |
|---|---|---|---|---|
| `tenant_id` | `NOT NULL`, FK `appointment_reschedule_requests_tenant_id_foreign` | `tenants(id)` | `CASCADE` | `['appointment_reschedule_requests', 'tenant_id', 'tenants', false, false]` |
| `branch_id` | `NOT NULL`, FK `appointment_reschedule_requests_branch_id_foreign` | `branches(id)` | `CASCADE` | `['appointment_reschedule_requests', 'branch_id', 'branches', false, true]` + `arr.branch_id == appointments.branch_id` |
| `appointment_id` | `NOT NULL`, FK `appointment_reschedule_requests_appointment_id_foreign` | `appointments(id)` | `CASCADE` | `['appointment_reschedule_requests', 'appointment_id', 'appointments', false, true]` |
| `patient_id` | `NOT NULL`, FK `appointment_reschedule_requests_patient_id_foreign` | `patients(id)` | `CASCADE` | `['appointment_reschedule_requests', 'patient_id', 'patients', false, true]` + `arr.patient_id == appointments.patient_id` |
| `appointment_token_id` | `NULLABLE`, FK `appointment_reschedule_requests_appointment_token_id_foreign` | `appointment_tokens(id)` | `SET NULL` | Cleanly set `NULL` when ephemeral `appointment_tokens` is deleted |
| `reviewed_by_user_id` | `NULLABLE`, FK `appointment_reschedule_requests_reviewed_by_user_id_foreign` | `users(id)` | `SET NULL` | Global user FK enforced by InnoDB FK constraint |

## 3. Indexes Verified After Fresh Migration & Full Rollback/Re-apply

`PRIMARY(id)`, `idx_arr_tenant_branch_status(tenant_id,branch_id,status)`, `idx_arr_appointment_status(appointment_id,status)`, plus FK indexes on `branch_id`, `patient_id`, `appointment_token_id`, `reviewed_by_user_id`. No duplicate constraints or indexes exist after rollback and re-apply (`fks_equal=true, fk_count=6`).
