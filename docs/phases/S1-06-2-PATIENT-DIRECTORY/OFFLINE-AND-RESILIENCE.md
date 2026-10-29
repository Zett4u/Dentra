# S1-06.2 — Offline Resilience & Fault Tolerance Audit

## 1. Resilience Architecture

### 1.1 Network Timeout & Degradation Handling
- In `RegistryShell.tsx`, patient profile retrieval via `fetch('/app/patients/${id}')` incorporates comprehensive exception handling:
  - Network disconnection or server timeouts display an inline danger AlertBanner within the profile drawer without crashing the application shell.
  - UI State Preview allows staff to preview `loading`, `empty`, and `error` states, with a working retry action restoring normal state.

### 1.2 Graceful Degradation on Search
- In `PatientDirectoryService::applySearchFilters()`, invalid search inputs (malformed phone numbers, unparseable characters) fail gracefully without triggering uncaught exceptions or database query errors.
- Regex wildcards and special characters are stripped before executing composite B-tree index queries.

### 1.3 Database Query Budget & Index Utilization
- All search operations leverage existing B-tree or unique indexes:
  - `chart_number`: indexed on `uq_patients_tenant_chart` (`tenant_id, chart_number`).
  - `phone_lookup_hmac`: indexed on `idx_patients_tenant_phone` (`tenant_id, phone_lookup_hmac`).
  - `email_lookup_hmac`: indexed on `uq_patients_tenant_email_hmac` (`tenant_id, email_lookup_hmac`).
  - `last_name, first_name`: indexed on composite index `idx_patients_tenant_name` (`tenant_id, last_name, first_name`).
- Prevents table scans or runtime decryption across unindexed records.
