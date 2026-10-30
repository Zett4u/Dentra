# S1-06.3 — Offline and Resilience Architectural Audit

## 1. Resilience Philosophy

DENTRA V2 operates under the principle of **graceful degradation, deterministic failure, and fail-closed security boundaries**. In clinical environments where clinic internet connectivity may experience latency or intermittent outages, the demographic editing and duplicate protection features guarantee zero phantom writes or lost updates.

---

## 2. Resilience Controls

### 2.1 Optimistic Concurrency Control
- **Mechanism:** Millisecond-resolution ISO 8601 timestamp comparison on `updated_at`.
- **Behavior under Outage/Latency:**
  - If a staff member loads a patient record, loses connectivity, and submits edits after another staff member has modified the record, the server rejects the write with **HTTP 409 Conflict**.
  - No silent data overwrites can occur.
  - The client UI presents an actionable error banner directing the user to refresh the record.

### 2.2 Atomic Database Transactions
- **Mechanism:** `DB::transaction()` wraps all model updates and relationship modifications.
- **Resilience:**
  - If network disconnection or database connection termination occurs midway through the update, the transaction rolls back cleanly.
  - Encryption envelopes, demographic columns, and HMAC blind indexes are updated atomically.

### 2.3 Transient Network Retry & Idempotency
- **Submissions:** Edit requests are idempotent for identical payloads.
- **Blind Index Invariance:** Recomputing HMAC blind indexes for identical normalized inputs yields deterministic values, preventing index corruption across retries.
- **CSRF Token Resilience:** The client reads the CSRF token from `<meta name="csrf-token">` with automatic fallback to the `XSRF-TOKEN` cookie, preventing 419 token expiration errors during session continuation.

### 2.4 Duplicate Detection Resilience & State Binding
- **Cryptographic Binding:** When a duplicate warning is triggered, a state hash is generated:
  `candidate_hash = sha256(tenant_id:candidate_patient_id:phone_hmac:dob)`
- **Tampering Resistance:** If an adversary attempts to modify the candidate ID or bypass duplicate validation, the hash validation fails closed, rejecting the submission.
