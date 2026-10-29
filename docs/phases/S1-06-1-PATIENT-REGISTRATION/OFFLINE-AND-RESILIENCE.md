# S1-06.1 — Offline Resilience and Transactional Integrity

## 1. Atomic Sequence Allocation (Section 14 Item 19)

- **Mechanism:** Global per-tenant sequence numbers managed via `tenant_chart_sequences` table.
- **Concurrency Control:** `ChartNumberService::generate()` executes within an atomic database transaction using row-level locking:
  ```sql
  SELECT * FROM tenant_chart_sequences WHERE tenant_id = ? FOR UPDATE;
  ```
- **Gap Tolerance & Rollback Safety:**
  - If any subsequent operation in the transaction fails (e.g. database constraint violation, network glitch during audit logging, or process crash), the database rolls back the increment on `next_value`.
  - Chart numbers are never burned or orphaned.
  - Verified by PHPUnit test: `test_transaction_rollback_preserves_chart_sequence_and_leaves_zero_orphaned_records`.

## 2. Invariant Protection Rules

| Invariant | Enforcement Level | Rule |
| :--- | :--- | :--- |
| **I-6: Chart Number Immutability** | Eloquent Model Boot Hook (`Patient.php`) | Attempting to update `chart_number` throws `DomainException('CHART_NUMBER_IMMUTABLE')`. |
| **I-7: Tenant ID Immutability** | Eloquent Model Boot Hook (`Patient.php`) | Attempting to reassign `tenant_id` throws `DomainException('TENANT_ID_IMMUTABLE')`. |
| **Unique Primary Branch Flag** | MySQL Generated Column (`patient_branch_assignments`) | `primary_flag TINYINT STORED AS (IF(assignment_type='primary', 1, NULL))` with `UNIQUE(patient_id, primary_flag)`. Guarantees exactly one primary branch per patient. |
| **Tenant Unique Email HMAC** | MySQL Composite Unique Index | `UNIQUE(tenant_id, email_lookup_hmac)` guarantees zero email duplicates within a tenant organization while allowing separate clinics to register patients with the same email. |
