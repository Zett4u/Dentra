# S1-06.3 Merge & Verification — Security and Privacy Impact Assessment

## 1. Multi-Tenant Authorization and Security Invariants

### 1.1 Fail-Closed Authorization
- Requests to edit patient records require explicit `patients.edit` capability.
- Tenant scoping is validated fail-closed; cross-tenant requests abort with **HTTP 404** to prevent information leakage (BOLA defense).
- Branch assignment boundaries are enforced; staff members without access to the patient's branch receive **HTTP 403 Forbidden**.
- Patient and guardian roles are blocked from accessing staff editing endpoints.

### 1.2 Multi-Factor Duplicate Protection
- Hard duplicate email collisions across patients and clinic staff accounts are rejected unconditionally.
- Soft duplicate detections mask candidate patient details (`[Confidential Patient - Branch Restricted]`) when the candidate belongs to an unauthorized branch.
- Overrides require a reason ($\ge 5$ characters) and cryptographic candidate state binding (`candidate_hash`).

### 1.3 Atomic Optimistic Concurrency Control
- All writes re-verify the concurrency precondition inside an atomic transaction using pessimistic row-level locking (`SELECT ... FOR UPDATE`).
- Timestamps are monotonically advanced at second resolution, ensuring race conditions between concurrent requests trigger **HTTP 409 Conflict** and prevent lost updates.

### 1.4 Cryptographic Data Minimization & Audit
- Plaintext contact details are encrypted using **AES-256-GCM** with authenticated envelopes.
- Search queries use deterministic HMAC blind indexes.
- Audit events (`patient.updated`, `patient.duplicate_override`) omit plaintext PHI and record scrubbed metadata only.
