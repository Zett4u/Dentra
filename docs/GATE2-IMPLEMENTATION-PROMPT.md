# GATE 2 IMPLEMENTATION PROMPT

**Target System:** Gemini 3.8 Flash (Implementation Role)
**Domain:** Patient Domain, Household Management & Search (Gate 2)
**Context:** Xoftware Clinic System (Laravel 11 / React / MySQL 8.4 / InnoDB)
**Local Development Environment:** XAMPP (Apache + PHP + MySQL)
**Database Authority:** MySQL 8.4 / InnoDB is the canonical database. SQLite is NOT the canonical database for Xoftware Clinic and MUST NOT be introduced as the implementation database.

---

## 1. PROJECT STATUS & MANDATE

* **Gate 0 Architecture:** LOCKED and APPROVED
* **Gate 1 Foundation:** IMPLEMENTED and AUDITED (commit `03cc66b`)
* **Gate 2 Architecture:** LOCKED and APPROVED (v6)

**Your Mandate:**
You are authorized to implement **Gate 2**. 
Your implementation must be an **exact** translation of the `GATE2-ARCHITECTURE.md` (v6) document into working code. 

**STOP / FAIL CONDITIONS:**
You MUST STOP and request human intervention if you encounter any of the following. Do NOT improvise solutions:
- A contradiction between Gate 1 infrastructure and Gate 2 requirements.
- A requirement you believe cannot be implemented natively in Laravel 11 / MySQL 8.4 without altering the architecture.
- Any situation where you feel the need to "guess" a business policy.
- Any tooling, library, or framework choice that introduces SQLite as a database driver (even for testing). MySQL 8.4 / InnoDB is the only approved database.

## 2. STRICT ARCHITECTURAL CONSTRAINTS

**1. No Redesign or Reinterpretation**
You may not invent, redesign, or alter the architecture. You must not add new business rules.

**2. All 19 Human Decisions are LOCKED**
Section 14 of `GATE2-ARCHITECTURE.md` contains 19 business decisions that have been explicitly approved by human review. You must implement them exactly as listed (e.g., plaintext names, PH country context for phones, global per-tenant chart sequence).

**3. Tenant Isolation is Absolute**
You must enforce strict tenant boundaries across all tables. You must implement the 3-way tenant invariant checks (e.g., `household.tenant_id == patient.tenant_id == UserContext::tenant()`). Client-supplied cross-tenant resources must return `404 PATIENT_NOT_FOUND` (or `HOUSEHOLD_NOT_FOUND`) to prevent oracle attacks. Internal invariant violations post-auth must trigger a transaction rollback and return `500 INTERNAL_SECURITY_INVARIANT_VIOLATION`.

**4. 7-Factor Authorization Model**
You must route all authorization through the established Gate 1 Capability Resolver (the 7-factor model). Do not invent custom middleware for capabilities that belong in the 7-factor engine. `patient_portal_delegations` (guardian access) must be implemented strictly as Factor 4/5 within this resolver, not as a general bypass.

**5. EXPIRED Subscription Read-Only Mode**
You must enforce the EXPIRED subscription state server-side. Writes must be blocked with `403 SUBSCRIPTION_EXPIRED_READ_ONLY`. `patients.list` (collections) is blocked. `patients.view` (individual) and data exports are permitted.

**6. Transactional Portal Unlink**
`DELETE /api/v1/patients/{id}/link-user` must explicitly execute two operations within a single database transaction:
1. Nullify `user_id` on the patient record.
2. Update all active `patient_portal_delegations` to `revoked` where `dependent_patient_id` equals the patient ID.

**7. Encrypted PII + HMAC Lookup**
You must implement the Cryptographic PII handling exactly as specified. Store ciphertext envelopes. Use HMAC for email/phone lookups. Implement the explicitly requested logging mitigations (scrubbing/suppressing bind values for name searches in logs).

**8. Chart Number Generation**
Implement the gap-tolerant, transactional `SELECT ... FOR UPDATE` generation strategy exactly as defined in Section 4. Rollbacks must NOT consume a sequence number. Do not implement complex gap-reclamation logic.

**9. API Contracts and Tests**
Implement the REST endpoints exactly as defined in Sections 10 and 11. 
You must also write the complete Test Specification Matrix (Section 13, Groups A through G), including the specific PH (+63) phone context test and cross-tenant invariant boundary tests.

**10. Domain Boundaries (No Future or Legacy Code)**
- **No Gate 4/Gate 5:** Do NOT implement clinical records, visits, metrics, or chief complaints.
- **No Legacy System:** Do NOT touch or attempt to migrate the legacy `ProjectClinic` codebase. You are operating solely within the new V2 Laravel SaaS architecture.
- **No Gate 1 Infrastructure Replacement:** Rely on existing Gate 1 authentication and foundation. Do NOT duplicate or rewrite security infrastructure.
- **No Frontend Generation:** Gate 2 is purely backend (API + DB). Do not generate Vue components or UI templates.

**11. Clean Migrations & Canonical DDL**
Provide clear, sequential Laravel migration files for all new schema components. Where the architecture provides explicit SQL/DDL (such as `primary_flag GENERATED ALWAYS AS`, or specific `ON DELETE` rules), treat that DDL as canonical. Laravel migration syntax is only the implementation representation; do not substitute Laravel defaults for explicitly specified MySQL behavior.

**12. Precedence Rule for Human Decisions**
Section 14 HUMAN APPROVAL DECISIONS (RESOLVED) is authoritative. Any earlier "REQUIRES HUMAN APPROVAL" markers in the document are historical drafting remnants and MUST NOT be treated as unresolved decisions.

**13. Branch Assignment Ambiguity**
For cross-tenant branch assignments, if the architecture contains an unresolved "404 vs 422" ambiguity without a canonical choice, STOP and request human intervention. Do not choose one yourself.

## 3. EXECUTION PHASES

Output your implementation sequentially. Wait for human confirmation after each phase:

* **Phase 1:** Database Migrations and Eloquent Models.
* **Phase 2:** Core Services (Chart Generator, PII Cryptography, Capability Resolver Updates).
* **Phase 3:** Implement ONLY REST contracts that are fully specified.
* **Phase 4:** Implement ONLY the tests whose contracts are fully defined.

### CRITICAL PHASE-GATING RULE

The architecture intentionally contains incomplete REST contracts for:
1. Portal invitation claim
2. Patient status transitions
3. Delegation grant/revoke

These are NOT implementation tasks.

If you reach any of these incomplete contracts:
- STOP immediately.
- Do NOT invent an endpoint.
- Do NOT invent HTTP methods, routes, request payloads, response structures, authorization rules, or error mappings.
- Do NOT continue to Phase 4.
- Report exactly which contract is missing and what implementation dependency is blocked.
- Wait for human architectural clarification.

Phase 4 may only begin after all tests being implemented have fully defined architectural contracts. A test specification does NOT authorize inventing an API contract. Groups involving unresolved contracts remain BLOCKED.

Acknowledge these instructions and explicitly confirm you will not reinterpret the 19 locked decisions. Then, present Phase 1.
