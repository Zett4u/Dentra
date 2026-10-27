# XOFTWARE CLINIC — GATE 2 ARCHITECTURE PROMPT
## GATE 2 — PATIENT DOMAIN, HOUSEHOLD MANAGEMENT & SEARCH ARCHITECTURE

**MODEL:** Claude Sonnet 4.6 — High
**MODE:** Architecture, Detailed Technical Design & Contract Specification
**GATE:** Gate 2 — Patient Domain
**INPUT:** Gate 0 Architecture is LOCKED (Human Approval: APPROVED, Locked Date: 2026-10-04). Gate 1 Foundation is APPROVED and INDEPENDENTLY AUDITED (Commit `03cc66b`).
**IMPLEMENTATION:** NOT ALLOWED. Design and Contract Specification only.

---

## 0. PRIME DIRECTIVES

> **Do not implement. Do not produce PHP classes, migration files, or working code.
> Produce detailed architectural contracts, schema definitions, canonical algorithm descriptions, and decision frameworks for a downstream implementation model.**

> **Do not silently resolve business-policy questions.
> For each unresolved business rule encountered in this specification, you MUST:
> (a) present the recommended option;
> (b) present at least one alternative;
> (c) state the consequences of each;
> (d) explicitly mark it as REQUIRES HUMAN APPROVAL before the implementation gate.**
> Do not encode an unapproved business policy as a mandatory architectural invariant.

> **Gate 2 must implement only the Patient Domain and its necessary supporting contracts.
> Do not prematurely implement clinical records, appointments, visits, billing, payments, communications, notifications, reporting, or other future domains.
> Where those domains require future references to patients, define stable foreign-key and interface contracts ONLY. Leave all behavior to the owning Gate.**

---

## 0.5. FOUR MANDATORY ARCHITECTURAL CHECKS

Claude MUST address all four of the following explicitly in the output document. They are non-negotiable architectural constraints for Gate 2.

### Check 1: Portal User ↔ Patient Uniqueness Invariant

The `patients.user_id` nullable FK allows a system-global `users` record to hold patient profiles in multiple tenants simultaneously. This is the correct multi-clinic model.

However, Claude must explicitly confirm whether the following invariant applies and justify it:

```
Within one Clinic tenant:
    one portal user → at most one patient profile

Across different tenants:
    same portal user → may hold one patient profile per tenant
```

If this is the correct model, the architecture must require a unique constraint equivalent to:

```sql
UNIQUE KEY (tenant_id, user_id)
```

on the `patients` table (or equivalent enforcement mechanism). Specify this constraint explicitly, including behavior on violation (409 `PATIENT_ALREADY_LINKED`).

### Check 2: Guardian Portal Authorization Requires a Dedicated Delegation Model

A household relationship (e.g., `parent → child` in `household_members`) does NOT automatically grant the parent's portal account access to the child's PHI. These are different things:

```
household membership   → a group relationship (data structure)
guardian portal access → an authorization delegation (access control decision)
```

Claude must determine whether Gate 2 requires a dedicated delegation model, such as:

```
patient_portal_delegations:
    guardian_user_id       BIGINT FK → users(id)
    dependent_patient_id   BIGINT FK → patients(id)
    scope                  ENUM(e.g. 'read_profile', 'view_records', 'manage_appointments')
    status                 ENUM('active', 'revoked', 'expired')
    granted_at             DATETIME
    expires_at             DATETIME NULL
    revoked_at             DATETIME NULL
    granted_by_user_id     BIGINT FK → users(id)  -- who authorized this delegation
```

Without an explicit delegation model, household membership risks accidentally becoming implicit medical-record access. Claude must decide:
- Whether this table is in scope for Gate 2
- Whether it is deferred to Gate 5 (Clinical Records) or Gate 7 (Communications)
- What stub/interface contract Gate 2 must define to ensure future compatibility

If deferred, mark as **REQUIRES HUMAN APPROVAL** and specify the exact placeholder contract.

### Check 3: Gate 0 Document Status Consistency

The Gate 0 architecture documents have been formally corrected to:
```
Status: LOCKED
Human Approval: APPROVED
Locked Date: 2026-10-04
```

Claude's output document must reflect this in its header. Claude must NOT treat Gate 0 as pending. If Claude identifies any Gate 0 content that genuinely contradicts the approved model, it must record it as an Architectural Decision Record (ADR) or cross-gate dependency — not silently redesign Gate 0.

### Check 4: Gate 0 Legacy Schema Inconsistencies That Affect Gate 2 Contracts

Gate 0 contains the following known inconsistencies that are outside Gate 2's implementation scope but may affect the patient-domain contracts Gate 2 establishes:

1. `patient_visits` schema stores clinical fields (`chief_complaint`, `objective_findings`, `assessment`, `plan_notes`, `clinical_summary`, `vital_signs`) as ordinary `TEXT/JSON`, while the cryptography architecture requires AES-256-GCM for highly sensitive clinical PHI. This contradiction is a Gate 4/5 concern.

2. `medical_records.metrics` is described as "non-clinical structured metrics — consider encryption" despite vital signs (BP, BMI, temperature, etc.) being explicitly classified as highly sensitive health data under Gate 0's own privacy framework.

Claude must **not** resolve these contradictions by implementing clinical-record behavior in Gate 2. Instead:

> **Identify any Gate 0 schema inconsistencies that affect Patient Domain contracts (foreign-key interfaces to future clinical/billing tables), and record them as cross-gate dependency notes or ADRs in Section 14 of the output. Do not implement future-domain behavior to resolve them.**

This prevents Gate 2 from silently inheriting incorrect security assumptions into FK contract definitions.

---

## 1. CONTEXT: COMPLETED GATE 1 FOUNDATION


Gate 1 delivered the following locked security boundaries. All Gate 2 components MUST use these — do not redesign them:

| Gate 1 Component | What It Provides |
|---|---|
| `ResolveTenantContext` middleware | Server-side TenantContext — client-supplied tenant identifiers are strictly ignored |
| `TenantScope` (Eloquent global scope) | Automatically scopes all queries to `TenantContext::require()` — throws `RuntimeException` if context is missing (fail-closed) |
| `BranchScope` (Eloquent global scope) | Automatically scopes queries to active `BranchContext` |
| `BelongsToTenant` trait | Intercepts `creating`/`updating` events; blocks cross-tenant writes |
| `BelongsToBranch` trait | Intercepts `creating`/`updating` events; blocks cross-branch writes |
| `CryptoService` | AES-256-GCM envelope encryption (`v`, `alg`, `kid`, `nonce`, `ct`, `tag`) + HMAC-SHA256 deterministic lookup hashes. Key separation via `config/crypto.php` key identifiers |
| `ExternalIdentityService` | Atomic, idempotent OIDC identity mapping with pessimistic locking |
| `CapabilityResolverService` | 7-Factor Capability Engine (see Section 4) |
| `EnforceOperationalAccess` | Write-blocks all non-exempt mutations when subscription is EXPIRED |
| `TenantDataExportService` | Strictly tenant-scoped JSON export with SHA-256 checksum integrity |

---

## 2. SUBSCRIPTION LIFECYCLE — CORRECT PATIENT DOMAIN BEHAVIOR

The following subscription lifecycle was established in Gate 0 and must be inherited precisely. Do not alter it.

```
TRIAL          → Full access according to trial entitlement
ACTIVE         → Full operational access
EXPIRING       → Full operational access
GRACE_PERIOD   → Full operational access
CANCELLED      → Full operational access until the effective period ends
                 (cancellation does NOT mean immediate termination)
EXPIRED        → Read-Only Mode:
                    patients.view   → PERMITTED (authorized records only; resource auth still applies)
                    patients.create → BLOCKED (403 SUBSCRIPTION_EXPIRED_READ_ONLY)
                    patients.edit   → BLOCKED (403 SUBSCRIPTION_EXPIRED_READ_ONLY)
                    household mutations → BLOCKED
                    portal linking  → BLOCKED
                    data export     → PERMITTED (tenant-scoped, for authorized admins/owners)
```

The specification must define the exact patient-domain behavior for each state.

---

## 3. DATABASE SCHEMA SPECIFICATIONS

Provide complete, precise DDL schemas for the following tables using MySQL 8.4 InnoDB standards:
- Engine: InnoDB, Charset: utf8mb4, Collation: utf8mb4_unicode_ci
- SQL mode: STRICT_TRANS_TABLES, NO_ENGINE_SUBSTITUTION, NO_ZERO_DATE
- All multi-table writes in transactions
- Foreign keys: ON DELETE RESTRICT by default unless explicitly justified

### 3.1 `patients`

Required columns:
- `id`, `tenant_id` FK → tenants, `user_id` NULLABLE FK → users (portal link — many patients never use the portal)
- `chart_number` — unique per tenant (design specified in Section 5)
- `first_name`, `middle_name`, `last_name`, `suffix` — classification and search implications analyzed in Section 6
- `email_ciphertext`, `email_lookup_hmac`
- `phone_ciphertext`, `phone_lookup_hmac`
- `address` — define encryption classification
- `dob DATE`, `gender ENUM`, `emergency_contact_name`, `emergency_contact_phone_ciphertext`
- `intake_source ENUM('walk_in','referral','online_booking','repeat','other')`
- `status ENUM('active','inactive','deceased','archived')`
- `created_at`, `updated_at`, `deleted_at` (soft delete)

Specify all indexes and unique constraints. Specify FK semantics.

### 3.2 `patient_branch_assignments` (formerly `branch_patients`)

Specify the distinction between:
- **Home/primary branch** — the patient's registration branch
- **Visiting/secondary branches** — branches where the patient has been seen or assigned

Define:
- How a patient gets assigned to a branch
- Cross-branch read visibility by role within the same tenant
- **Invariant:** This table must NEVER act as a second tenant-isolation boundary. Tenant isolation is owned entirely by `tenant_id` on `patients`.

### 3.3 `households` and `household_members`

Specify:
- `households`: `id`, `tenant_id`, `name`, `primary_contact_patient_id`, `billing_guarantor_patient_id` (nullable FK — guarantor identity only; billing behavior lives in Gate 6)
- `household_members`: `household_id`, `patient_id`, `relationship_type ENUM(...)`, `joined_at`

**OPEN BUSINESS DECISIONS — each must be explicitly marked REQUIRES HUMAN APPROVAL:**

1. Can a patient belong to more than one household simultaneously?
   Present: recommended option, alternative(s), clinical implications, authorization implications.

2. What relationship types are required?
   Recommend a minimum viable set with expansion notes.

3. Can the billing guarantor be a non-patient person (external guarantor)?
   **Note:** Gate 2 establishes guarantor identity relationships (foreign-key contract) only. Billing calculations, invoices, payments, and balances remain in Gate 6.

4. What happens when a household's primary contact is archived or deceased?

---

## 4. THE 7-FACTOR CAPABILITY ENGINE — PATIENT DOMAIN MAPPING

All authorization decisions must pass through the existing `CapabilityResolverService`. Do not redesign the engine — specify the patient domain's inputs to it.

**The Effective Capability Equation:**
```
Identity → Tenant Membership → [Branch Context] → Role/Permission → Resource Authorization → Entitlement → Subscription State
```

Specify `PatientPolicy` covering:

| Capability | Authorized Roles | Resource Authorization | Subscription Gate |
|---|---|---|---|
| `patients.view` | staff, doctor, admin, org_owner; patient (own ONLY) | Must belong to requesting tenant | EXPIRED: PERMITTED |
| `patients.create` | staff, doctor, admin, org_owner | `tenant_id` must match TenantContext | EXPIRED: BLOCKED |
| `patients.edit` | staff, doctor, admin, org_owner; patient (restricted self-service fields only) | Must be own tenant's patient | EXPIRED: BLOCKED |
| `patients.archive` | admin, org_owner | No open clinical/billing records with active status | EXPIRED: BLOCKED |

**Branch context scoping for `patients.view`:**
- Which roles see tenant-wide patients regardless of branch (`org_owner`, `admin`)?
- Which roles see only their assigned branch's patients (`staff`, `doctor`)?
- What does a doctor in Branch 1 see when looking up a patient registered in Branch 2?

**Field-Level Visibility Matrix for `GET /api/v1/patients/{id}`:**

> `patients.view` is NOT permission to return every patient field. Resource authorization and field-level authorization are separate layers.

| Field Group | org_owner / admin | doctor | staff | patient (self) | guardian |
|---|---|---|---|---|---|
| Name, DOB, gender | ✓ | ✓ | ✓ | ✓ | define |
| Contact (email, phone) | ✓ | ✓ | ✓ | ✓ | define |
| Address | ✓ | clinical need | ✓ | ✓ | define |
| Emergency contact | ✓ | ✓ | ✓ | ✓ | define |
| Branch assignments | ✓ | own branch | own branch | — | — |
| Household & guarantor | ✓ | limited | limited | own household | own dependent |
| Portal link status | ✓ | — | — | — | — |
| Status flags | ✓ | — | — | — | — |
| Audit metadata | ✓ | — | — | — | — |

Expand and precisely define this matrix. Do not leave ambiguous fields.

**Guardian access to a dependent's record is NOT the same as holding `patients.view`. Specify the correct authorization model.**

---

## 5. CHART NUMBER GENERATION ARCHITECTURE

The specification MUST distinguish clearly between these four properties and analyze each:

```
Collision-free:   No two patients in the same tenant share a chart number.
Sequential:       Numbers are assigned in increasing monotonic order.
Gap-tolerant:     Numbers may skip values (rollbacks consume sequence slots).
Gapless:          Numbers are contiguous with no skips, ever.
```

For each property:
- Is it achievable in a distributed transactional system without significant cost?
- What are the clinical/auditing implications of gaps?

**Note:** MySQL AUTO_INCREMENT is gap-tolerant by nature. True gapless numbering requires a separate reservation/reclaim mechanism that introduces concurrency complications and potential audit complexity. Analyze this honestly.

Also specify:
- Tenant-configurable prefix (e.g., `ALPHA-2026-0001`)?
- Are chart numbers immutable after assignment?
- What happens when a patient is archived — is the chart number retired or reusable?

---

## 6. SEARCHABLE ENCRYPTION & PARTIAL SEARCH ARCHITECTURE

This is the most architecturally sensitive area in Gate 2.

### 6.1 Field Classification Matrix

Classify each patient field:
- **Plaintext** — searchable without cryptographic involvement
- **Ciphertext-only** — retrievable, not searchable
- **HMAC-searchable** — exact match via deterministic lookup hash
- **Blind-indexed** — partial search via normalized token hashes

Do not classify names as ciphertext-only if they require partial search — this is an architectural contradiction unless blind indexes are designed.

### 6.2 Exact-Match Search Protocol (email, phone)

- Exact canonicalization function (lowercase + trim for email; E.164 for phone)
- HMAC key identifier from `config/crypto.php`
- Index type and query pattern
- Ensure search terms do not appear in MySQL slow-query or general query logs

### 6.3 Partial / Name Search Architecture — Full Options Analysis Required

Analyze ALL of the following options with explicit tradeoffs:

| Option | Capability | Privacy Risk | Log Leakage Risk | Performance | Recommendation |
|---|---|---|---|---|---|
| Plaintext storage | Full LIKE / prefix / full-text | High | High | High | ? |
| Ciphertext only | None | Low | None | N/A | ? |
| Blind index (prefix token hashes) | Prefix search | Medium | Low | Medium | ? |
| Phonetic index (Soundex/Metaphone) | Fuzzy match | Medium | Low | Medium | ? |
| Application-level scan (decrypt all, match in memory) | Full | High | None | Very low | ? |

**Mandatory analysis points:**
- Multi-token names (e.g., "Maria dela Cruz"): how are tokens indexed?
- Whether partial search terms may appear in MySQL query logs and mitigations.
- Whether search results expose more data than the requester is authorized to see.
- If names are stored in plaintext for searchability: explicitly state this decision, its privacy classification justification, and required mitigations (at-rest encryption, strict access control, audit logging).

### 6.4 Index Strategy

- All search indexes must use `tenant_id` as the leftmost prefix.
- No index may permit cross-tenant data leakage through query timing.

---

## 7. PATIENT PORTAL IDENTITY LINKING PROTOCOL

### 7.1 Threat Model

Design explicitly against:
- **Wrong-patient matching** — shared family email, shared phone, duplicate names
- **Reused phone numbers** — a number previously belonging to a different person
- **Guardian/dependent confusion** — parent claiming child's chart or vice versa
- **Invitation replay attacks** — invitation link used more than once or after expiry
- **Account takeover** — malicious actor claiming a chart via guessed/intercepted token
- **Staff errors** — linking the wrong patient to the wrong user account
- **Unlink/relink events** — who may change `patients.user_id`, under what conditions, with what audit record

### 7.2 Required Protocol Elements

- One-time claim tokens with cryptographic randomness (specify minimum entropy)
- Invitation expiration period and behavior after expiry
- Verification steps required before the link is accepted
- Behavior when `patients.user_id` is already set (re-link policy — who, how, and when)
- Required audit events for every link/unlink action

### 7.3 Multi-Clinic Patient Invariant

A single person may be a patient in Clinic A (Tenant A) and Clinic B (Tenant B). Their `users` record is system-global; their `patients` record is tenant-scoped.

Specify:
- How a single portal user holds patient records in multiple tenants without cross-tenant leakage
- How the portal displays the correct patient record for the correct tenant context

### 7.4 Relationship Disambiguation

These are NOT the same concept:
```
Patient record    → clinical chart (tenant-scoped)
Portal User       → auth identity (system-global)
Guardian          → a household_members relationship type (not a system auth role)
Household member  → group membership (not an auth identity)
```

`patients.user_id` must NOT become the mechanism for representing guardianship or family relationships. Specify the correct model for:
- A parent managing a child's portal access
- A linked portal user accessing their own patient record

---

## 8. REST API CONTRACT (v1)

Specify all endpoints with full request/response contracts.

**Patients:**
```
GET    /api/v1/patients                       — Paginated; filtered by status, branch, name/phone/email search
POST   /api/v1/patients                       — Register new patient
GET    /api/v1/patients/{id}                  — Full profile (field-level visibility matrix applies)
PATCH  /api/v1/patients/{id}                  — Update demographics / PII
POST   /api/v1/patients/{id}/link-user        — Link portal user account to patient chart
DELETE /api/v1/patients/{id}/link-user        — Unlink portal user account (with audit)
```

**Households:**
```
GET    /api/v1/households                              — List tenant's households (paginated)
POST   /api/v1/households                              — Create household
GET    /api/v1/households/{id}                         — Household detail + members
PATCH  /api/v1/households/{id}                         — Update household metadata
POST   /api/v1/households/{id}/members                 — Add patient to household
DELETE /api/v1/households/{id}/members/{patient_id}    — Remove patient from household
```

For each endpoint specify:
1. Required capability
2. Request payload (field names, types, validation rules)
3. Response structure (exact JSON; specify field visibility per role)
4. Error responses (HTTP status + machine-readable code + message)
5. Cross-tenant isolation note
6. Subscription state behavior

**Standard error codes:**
```
403 SUBSCRIPTION_EXPIRED_READ_ONLY
403 TENANT_MEMBERSHIP_REQUIRED
403 UNAUTHORIZED_PATIENT_ACCESS
404 PATIENT_NOT_FOUND          (use 404 not 403 when patient exists in another tenant — never confirm cross-tenant existence)
422 VALIDATION_ERROR
409 CHART_NUMBER_CONFLICT
409 PATIENT_ALREADY_LINKED
```

---

## 9. PATIENT RECORD INVARIANTS & STATUS STATE MACHINE

Explicitly define:

1. **Patient ID** — immutable after creation
2. **Chart number** — immutable after assignment; archival behavior specified
3. **Tenant ownership** — `tenant_id` is immutable; records may never be transferred between tenants
4. **Branch assignment** — changing home branch does NOT change tenant ownership
5. **Status transitions** — define the full allowed state machine:
   - `active` → `inactive`, `archived`, `deceased`
   - `inactive` → `active`, `archived`
   - `deceased` → (which transitions, if any? who may edit a deceased patient's record?)
   - `archived` → (can archived be restored? by whom? under what conditions?)
6. **Branch-less patients** — can a patient exist without any branch assignment? What visibility rules apply?
7. **Multi-branch patients** — can a patient be assigned to multiple branches simultaneously? Primary vs. secondary semantics?
8. **Soft deletion** — what records become inaccessible? What must remain for audit/billing integrity?

---

## 10. DATA EXPORT COMPATIBILITY WITH GATE 1

Gate 1's `TenantDataExportService` produces a tenant-scoped JSON export with SHA-256 checksum. Gate 2 must specify what patient-domain data extends that export.

**Include in export:**
```
patients (define which fields; specify whether email_lookup_hmac / phone_lookup_hmac are exported)
patient_branch_assignments
households
household_members
portal-link metadata: patient_id, user_id, linked_at
relevant audit metadata
```

**Explicitly exclude:**
```
Encryption keys
Application secrets
Authentication credentials
Raw HMAC lookup key material
API credentials
Any internal Xoftware security material
```

**Scope distinction:**
- **Patient self-export** — a patient requesting their own record. Define scope and authorization.
- **Admin/org_owner tenant export** — all patients in the tenant. Define scope and authorization.

These are different authorization levels with different scopes. Do not conflate them.

---

## 11. TEST SPECIFICATION MATRIX

List required automated tests for the Gemini 3.8 Flash implementation phase. Do not implement — specify test name, security property, and expected outcome.

### Group A: Tenant Isolation
- Tenant A patient retrieved by Tenant B staff → 404 (not 403)
- Tenant A patient edited by Tenant B admin → 404 (not 403)
- Tenant A HMAC search cannot return Tenant B results
- Cross-tenant household membership impossible

### Group B: Branch Scoping
- Branch 1 staff cannot retrieve Branch 2 patient if policy restricts
- org_owner can retrieve patients from any branch
- Branch assignment correctly restricts query results for branch-scoped roles

### Group C: PII Cryptography
- Email stored as ciphertext — plaintext never reaches the database column
- Email HMAC lookup returns correct patient without plaintext in query path
- Phone HMAC lookup with E.164 canonical form
- HMAC lookup does not return cross-tenant results
- Ciphertext envelope format matches spec (`v`, `alg`, `kid`, `nonce`, `ct`, `tag`)

### Group D: Authorization & Field Visibility
- Staff cannot archive a patient
- Patient portal user retrieves only their own profile
- `patients.view` does not expose fields above field-level authorization for the role
- Guardian cannot access dependent's full clinical fields without explicit authorization

### Group E: Subscription Read-Only Mode
- Expired subscription blocks `POST /api/v1/patients`
- Expired subscription blocks `PATCH /api/v1/patients/{id}`
- Expired subscription permits `GET /api/v1/patients` and `GET /api/v1/patients/{id}`
- Expired subscription permits data export request

### Group F: Chart Number Integrity
- Concurrent registrations in same tenant do not produce duplicate chart numbers
- Chart number is immutable (PATCH cannot change it)
- Archived patient chart number handling per decided policy

### Group G: Portal Linking Security
- Invitation token is single-use (replay rejected)
- Expired invitation token rejected
- Linking fails when verification criteria do not match
- Unlink event produces audit record
- One portal user with patient records in two tenants — each visible only in correct tenant context

---

## 12. OUTPUT FORMAT

Produce a comprehensive structured Markdown document with these sections:

1. Executive Summary & Design Invariants
2. Field Classification Matrix (plaintext / ciphertext / HMAC-searchable / blind-indexed)
3. Database Schema Specifications (DDL, indexes, foreign keys, constraints)
4. Chart Number Generation Algorithm (four-property analysis)
5. Searchable Encryption & Partial Search Architecture (full options analysis)
6. 7-Factor Capability & Authorization Matrix (PatientPolicy + field-level visibility)
7. Patient Record Invariants & Status State Machine
8. Household & Family Domain Design (open business decisions marked REQUIRES HUMAN APPROVAL)
9. Patient Portal Identity Linking Protocol (threat model + protocol)
10. REST API Specification (all endpoints, payloads, error codes)
11. Subscription State Behavior Matrix
12. Data Export Extension Specification
13. Test Specification Matrix (for Gemini 3.8 Flash)
14. Open Decisions Requiring Human Approval (consolidated list)

---

*End of Gate 2 Architecture Prompt.*
*After Claude produces the Gate 2 architecture document, it must be reviewed and approved by a human reviewer before any implementation begins.*
