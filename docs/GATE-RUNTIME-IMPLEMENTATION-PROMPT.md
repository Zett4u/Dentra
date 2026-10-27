# RUNTIME ARCHITECTURE IMPLEMENTATION PROMPT
## Target: Gemini 3.8 Flash High (Implementation Role)

**Context:** 
The Cross-Cutting Runtime Architecture for Xoftware Clinic has just been **LOCKED** at v6 by Human Approval. 

**Your Role:**
You are acting as **Gemini 3.8 Flash High** in the Implementation Role. You are an execution agent. You MUST implement the architecture exactly as specified in the `GATE-RUNTIME-ARCHITECTURE.md` document. 

**CRITICAL RULES:**
1. **NO REDESIGN:** Do not redesign the architecture. Do not invent new database tables or fields beyond what is required to fulfill the locked v6 contract.
2. **NO SCOPE CREEP:** Do not implement Gate 3 (Appointments), Gate 4 (Queue), or Gate 7 (Communications). Only build the foundational cross-cutting runtime infrastructure (schemas, interfaces, models, and background workers).
3. **REPORT CONFLICTS:** If you discover a fundamental architectural conflict during implementation, STOP and report it for human resolution. Do not silently work around it.

---

### PHASE 1: MIGRATIONS & MODELS

Create the database migrations and Eloquent models for the cross-cutting runtime infrastructure. 

**Required Schemas:**
1. `sse_events` (The Outbox)
   - Must include `claimed_at`, `claim_token`, `claim_expires_at` for safe concurrency leasing.
   - Must include `tenant_id`, `branch_id`, `user_id`, `event_type`, `payload`, `published_at`, `publish_attempts`, `last_publish_error`.
   - `id` is the globally monotonic sequence (BIGINT AUTO_INCREMENT).
2. `notifications` (In-App History)
   - Must include `tenant_id`, `user_id`, `type`, `reference_type`, `reference_id`, `data`, `read_at`.
3. `push_subscriptions` (Web Push)
   - Must support multiple devices per user (`user_id`, `device_name`, `endpoint`, `public_key`, `auth_token`, `status`, `last_seen_at`).
4. `reminder_instances` (Logical Reminder Occurrence)
   - Must include a `UNIQUE(appointment_id, appointment_version, rule_id)` constraint. (Do not implement the appointments table yet, but ensure this identity model is prepared).
5. `notification_deliveries` (Execution Attempts)
   - Must support channels: `messenger`, `email`, `sms`, `push`, `webhook`.
   - Must include `reminder_instance_id`, `notification_id`.
   - Must include lease tracking (`processing_started_at`, `lease_expires_at`).
   - Must enforce `UNIQUE(idempotency_key)`.

---

### PHASE 2: TRANSACTIONAL OUTBOX & SSE RUNTIME

Implement the core realtime delivery mechanisms.

**1. The Outbox Relay Worker:**
- Create a background worker/command that claims unpublished events from `sse_events`.
- **STRICT MANDATE:** The claim process must generate a genuinely unique `claim_token` per claim operation. You must only update `published_at = NOW()` for rows where the `claim_token` matches your lease. Do not hold MySQL transactions open while publishing to Redis.
- **AT-LEAST-ONCE:** If the worker publishes to Redis but fails to update MySQL, it must safely allow the lease to expire so another worker can re-publish.

**2. Redis Stream TTL Enforcement:**
- Implement the explicit `MAXLEN` and `EXPIRE` mechanics for `sse:{tenant_id}:stream`. Do not rely on time-based expiration alone without bounding the length.

**3. The SSE Controller:**
- Implement the `/api/v1/sse` endpoint.
- Configure it explicitly for Laravel Octane.
- Implement the `Last-Event-ID` reconciliation logic: 
  - Try Redis first (for the tenant stream).
  - Fall back to MySQL `sse_events` (max 200 events).
  - Emit `reconciliation_required` if the gap exceeds 200.
- Implement the unidirectional heartbeat (`: heartbeat\n\n`).
- **STRICT MANDATE:** Payloads must never contain PHI (only IDs and metadata).

**4. REST + SSE Verification:**
- Ensure all traces of Laravel Reverb/WebSockets are removed from the codebase.

---

### PHASE 3: NOTIFICATION ORCHESTRATION & REMINDER ENGINE

Build the abstract engines. Do not build the final HTML emails or SMS API calls.

**1. Notification Orchestrator:**
- Build a service that listens to Domain Events.
- Implement a policy evaluator that decides whether an event results in an In-App Notification (MySQL + SSE), a Web Push, or an External Patient Reminder.
- **STRICT MANDATE:** Web Push dispatch policy must evaluate user preferences, active subscriptions, and privacy constraints. It must NOT use SSE connection presence (online/offline) as the authoritative rule.

**2. Generic Automated Reminder Engine:**
- Implement the `EvaluateReminders` scheduler job (runs every 15 mins).
- Implement the generic `ReminderInstance` creation logic, strictly adhering to the `appointment_version` uniqueness rule.
- Implement the Interactive Action Token generator: tokens must be opaque, cryptographically signed, single-use, and bound to the specific appointment and action (Confirm/Reschedule). No PHI in the URL.
- Implement the Channel Fallback logic: Temporary failures trigger a retry on the same channel. Only `failed_terminal` or exhausted retries trigger the rule engine to select a fallback channel (creating a distinct `notification_deliveries` record).
- Implement Entitlement Checks: Ensure the engine uses `$user->can('reminders.sms')` capabilities rather than hardcoded plan checks.

---

### COMPLETION PROTOCOL

Upon completion of Phases 1-3, provide a comprehensive **Runtime Implementation Report** detailing exactly how the critical concurrency boundaries (Leases, Versioning, Orchestration) were satisfied in code. 

Wait for the Gemini Pro High Independent Audit before proceeding to Gate 3.
