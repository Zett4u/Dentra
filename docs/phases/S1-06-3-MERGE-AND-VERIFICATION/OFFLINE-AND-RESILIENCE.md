# S1-06.3 Merge & Verification — Offline and Resilience Audit

## 1. Resilience Philosophy

Clinical operational continuity requires that intermittent connectivity or latency cannot cause data loss, race conditions, or uncoordinated overwrites.

---

## 2. Invariants

1. **Deterministic Concurrency Failure:**
   - Any client attempting to update a patient record using a stale `updated_at` token is rejected with HTTP 409 Conflict.
   - The UI displays an actionable concurrency warning guiding the user to refresh the profile drawer.
2. **Transaction Rollback:**
   - Atomic `DB::transaction()` guarantees that model updates, re-encryption envelopes, HMAC indexes, and audit events either commit together or roll back completely.
3. **Monotonic Progression:**
   - Database updates explicitly advance `updated_at` by at least 1 second when edits occur within identical second boundaries, preventing second-resolution timestamp aliasing.
