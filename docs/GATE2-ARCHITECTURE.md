# XOFTWARE CLINIC — GATE 2 ARCHITECTURE DOCUMENT
## GATE 2 — PATIENT DOMAIN, HOUSEHOLD MANAGEMENT & SEARCH ARCHITECTURE

**Gate:** 2 — Patient Domain
**Status:** LOCKED — HUMAN APPROVAL APPROVED — LOCKED DATE 2026-10-04 (v6)
**Produced by:** Claude Sonnet 4.6 — High (Architecture role)
**Correction pass v2 applied by:** Antigravity (per Gate 2 Lock Review findings)
**Correction pass v3 applied by:** Antigravity (per Gate 2 Re-Review findings)
**Correction pass v4 applied by:** Antigravity (per final 6 targeted corrections)
**Correction pass v5 applied by:** Antigravity (per conditional pass micro-corrections)
**Human Approval applied by:** Antigravity (Locking business decisions into v6)
**Based on:**
- Gate 0 Architecture: LOCKED, Human Approval APPROVED, Locked Date 2026-10-04
- Gate 1 Foundation: APPROVED, Independently Audited, Commit `03cc66b`
**Runtime Stack Contract:** Laravel 11 / React / MySQL 8.4 / InnoDB
**Local Development Environment:** XAMPP (Apache + PHP + MySQL)
**Implementation:** AUTHORIZED — Gate 2 Architecture is LOCKED and HUMAN APPROVED.
**Database Authority:** MySQL 8.4 / InnoDB is the canonical Gate 2 database. SQLite is NOT the canonical database for Xoftware Clinic and MUST NOT be introduced as the implementation database.

---

## 0.1. CANONICAL GATE 2 ERROR-CODE REGISTRY

All Gate 2 endpoints MUST emit only codes from this registry. New codes must be added here before any endpoint references them.

| HTTP Status | Machine-Readable Code | Meaning | When Emitted | Oracle-Avoidance Note |
|---|---|---|---|---|
| 403 | `SUBSCRIPTION_EXPIRED_READ_ONLY` | Write operation or blocked-in-expired read operation attempted during expired subscription | Any write endpoint when subscription state = EXPIRED; `patients.list` if list is approved-blocked | None — subscription state is known to authenticated session |
| 403 | `TENANT_MEMBERSHIP_REQUIRED` | Authenticated user has no membership in the resolved tenant | Any endpoint when TenantContext resolves but user has no membership | — |
| 403 | `UNAUTHORIZED_PATIENT_ACCESS` | Authenticated user lacks required capability for this action | Capability check fails for a resource the user can acknowledge exists | Use only when existence is already known to requester; otherwise prefer 404 |
| 403 | `CAPABILITY_DENIED` | Capability missing regardless of resource state | General capability gate failure (not subscription-specific) | — |
| 404 | `PATIENT_NOT_FOUND` | Patient does not exist in the resolved tenant | Patient exists in another tenant, is soft-deleted, or genuinely absent | **Always** use 404 (never 403) for cross-tenant existence confirmation |
| 404 | `HOUSEHOLD_NOT_FOUND` | Household does not exist in the resolved tenant | Same oracle-avoidance rule as above | — |
| 404 | `HOUSEHOLD_MEMBER_NOT_FOUND` | The (household_id, patient_id) membership row does not exist in the resolved tenant | Used by `DELETE /households/{id}/members/{patient_id}` when membership is absent | Tenant-scoped query prevents cross-tenant oracle; patient existence in another context is not confirmed |
| 409 | `CHART_NUMBER_CONFLICT` | Generated chart number collided (extremely rare) | Chart number uniqueness violated at DB write | Retry once with new sequence pull |
| 409 | `PATIENT_ALREADY_LINKED` | Portal user already linked to a patient in this tenant | `UNIQUE(tenant_id, user_id)` violated on link attempt | — |
| 409 | `DUPLICATE_EMAIL_IN_TENANT` | Email already registered to another patient in this tenant | `UNIQUE(tenant_id, email_lookup_hmac)` violated | — |
| 409 | `DUPLICATE_MEMBER` | Patient is already a member of this household | `UNIQUE(household_id, patient_id)` violated | — |
| 422 | `VALIDATION_ERROR` | Request payload failed validation rules | Input validation failure; body contains field-level errors | — |
| 422 | `CHART_NUMBER_IMMUTABLE` | Attempt to change chart_number via PATCH | `chart_number` field present in PATCH body | — |
| 422 | `INVALID_OR_EXPIRED_TOKEN` | Invitation token not found, already claimed, or past expiry | Token claim attempt fails for any of these reasons | Same error for all three — no oracle |
| 422 | `VERIFICATION_FAILED` | Secondary verification (e.g., email match) failed at claim time | Email HMAC mismatch during invitation claim | Same error regardless of reason — no oracle |
| 422 | `INVALID_STATUS_TRANSITION` | Requested patient status transition is not permitted by the state machine | Attempt to move to a disallowed status (e.g., deceased → active) | — |
| 500 | `INTERNAL_SECURITY_INVARIANT_VIOLATION` | An internal tenant-consistency invariant was violated after normal authorization passed | Detected by application-layer three-way tenant verification when the violation cannot be attributed to a client-supplied cross-tenant resource | **Never** expose internal details to the client. Log and alert. Return generic 500 or a safe mapped error. |

---

## 1. EXECUTIVE SUMMARY & DESIGN INVARIANTS

### 1.1 Scope

Gate 2 implements the **Patient Domain** exclusively. It does not implement clinical records, appointments, visits, billing, payments, communications, or any other future-gate domain. Where future gates reference patients, Gate 2 defines stable FK contracts only.

### 1.2 Core Architectural Invariants

The following invariants are mandatory and may not be weakened by implementation:

| # | Invariant | Enforcement |
|---|---|---|
| I-1 | Every patient record is strictly scoped to exactly one Clinic tenant | `tenant_id NOT NULL FK → tenants(id)` + `BelongsToTenant` trait + `TenantScope` |
| I-2 | Tenant context is derived server-side only; client inputs are ignored | `ResolveTenantContext` middleware (Gate 1, unchanged) |
| I-3 | A portal user may have at most one patient profile per tenant | `UNIQUE KEY (tenant_id, user_id)` on `patients`; NULL `user_id` permitted for unlinked patients |
| I-4 | A portal user may hold patient profiles in multiple tenants | `user_id` is system-global; `patients.tenant_id` scopes the record |
| I-5 | Patient ID is immutable after creation | Application-enforced; column never updated after `INSERT` |
| I-6 | Chart number is immutable after assignment | Application-enforced; `PATCH` endpoint rejects `chart_number` field |
| I-7 | `tenant_id` on `patients` is immutable | Application-enforced; `BelongsToTenant` blocks cross-tenant writes |
| I-8 | `patient_branch_assignments` does not create a second tenant isolation boundary | Branch assignment is operational context; tenant authority always derives from `patients.tenant_id` |
| I-9 | Household membership ≠ PHI access authorization | Guardian portal access requires an explicit delegation record, not a household relationship |
| I-10 | Fail-closed authorization | `CapabilityResolverService` denies if any factor cannot be verified |
| I-11 | PII fields use AES-256-GCM encryption + HMAC-SHA256 searchable lookup | `CryptoService` (Gate 1, unchanged) |
| I-12 | Patient names are stored in plaintext with explicit classification justification | See Section 2 & Section 5 |

### 1.3 What Gate 2 Does NOT Do

- Does not implement clinical records, medical history, diagnoses, treatment plans, vital signs, or odontogram.
- Does not implement appointments, queue tickets, or visit notes.
- Does not implement billing, invoices, payments, or package enrollments.
- Does not implement communications, notifications, or WebSocket channels.
- Does not redesign Gate 1 security boundaries.
- Does not alter Gate 0 architecture.

---

## 2. FIELD CLASSIFICATION MATRIX

Classification tiers per Gate 0 Part 3 Privacy Architecture:

| Field | Table | Classification | Storage Strategy | Search Strategy |
|---|---|---|---|---|
| `id` | patients | Internal | Plaintext | Exact (PK lookup) |
| `tenant_id` | patients | Internal | Plaintext | Exact (scope) |
| `user_id` | patients | Internal | Plaintext | Exact (FK lookup) |
| `chart_number` | patients | Internal | Plaintext | Exact |
| `first_name` | patients | **Confidential** | **Plaintext** ¹ | Prefix LIKE only (`first_name LIKE 'x%'`) — no blind-index columns |
| `middle_name` | patients | **Confidential** | **Plaintext** ¹ | Prefix LIKE only — not independently indexed |
| `last_name` | patients | **Confidential** | **Plaintext** ¹ | Prefix LIKE only (`last_name LIKE 'x%'`) — no blind-index columns |
| `suffix` | patients | Confidential | Plaintext | Exact |
| `email_ciphertext` | patients | **Sensitive** | AES-256-GCM envelope | Not directly searchable |
| `email_lookup_hmac` | patients | Internal (derived) | HMAC-SHA256 | Exact HMAC match |
| `phone_ciphertext` | patients | **Sensitive** | AES-256-GCM envelope | Not directly searchable |
| `phone_lookup_hmac` | patients | Internal (derived) | HMAC-SHA256 | Exact HMAC match |
| `address` | patients | **Confidential** | Plaintext ² | Not indexed for search |
| `dob` | patients | **Sensitive** | Plaintext ³ | Exact / range |
| `gender` | patients | Confidential | Plaintext | Exact (ENUM) |
| `emergency_contact_name` | patients | Confidential | Plaintext | Not indexed |
| `emergency_contact_phone_ciphertext` | patients | **Sensitive** | AES-256-GCM envelope | Not searchable |
| `intake_source` | patients | Internal | Plaintext | Exact (ENUM) |
| `status` | patients | Internal | Plaintext | Exact (ENUM) |

**Footnotes:**

¹ **Patient names (first_name, last_name, middle_name) are stored in plaintext.** This is a deliberate, explicit architectural decision requiring human approval. The architectural tradeoff is between operational search capability and privacy-preserving search infrastructure, not between possible and impossible approaches. Both plaintext and blind-index strategies are implementable; the correct choice depends on the privacy requirements approved for this system. Justification for the plaintext recommendation: names require prefix search and multi-token matching; a blind-index approach is implementable but requires a separate token schema, normalization pipeline, and significantly more implementation complexity for marginal privacy benefit given the Confidential (not Highly Sensitive) classification. No blind-index columns are defined in this architecture — the selected implementation is plaintext LIKE prefix search only. Mitigations required: (a) database-at-rest encryption at the storage layer via MySQL tablespace encryption or OS-level encrypted volumes; (b) strict column-level access control — the application database user has no direct `SELECT *` privileges; (c) all patient name queries require active `TenantContext`, preventing cross-tenant name exposure; (d) all name access events are audit-logged; (e) production logging configuration must ensure patient name search inputs are not persisted in application logs, DB query logs, proxy logs, APM traces, or audit records — do NOT rely solely on prepared-statement placeholders, as MySQL logging behavior depends on server configuration and statement type. This decision is explicitly recorded and (Resolved in Section 14) before Gate 2 implementation. See Section 14, Item 1.

² **Address** is stored plaintext (Confidential tier, not Sensitive/Highly Sensitive). Clinics require address for operational use (mailing, location). At-rest encryption mitigation applies. If the clinic use-case requires encrypting address, this requires a separate business decision — see Section 14, Item 2.

³ **Date of birth** is stored plaintext as a `DATE` column. DOB is operationally required for patient identity verification (matching patients, age-based clinical rules). DOB alone is insufficient to reconstruct identity without other fields. Mitigation: strict authorization (see Section 6 field visibility matrix).

---

## 3. DATABASE SCHEMA SPECIFICATIONS

### 3.1 `patients`

```sql
CREATE TABLE patients (
    id                              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    tenant_id                       BIGINT UNSIGNED NOT NULL,
    user_id                         BIGINT UNSIGNED NULL,
    chart_number                    VARCHAR(50)     NOT NULL,
    first_name                      VARCHAR(100)    NOT NULL,
    middle_name                     VARCHAR(100)    NULL,
    last_name                       VARCHAR(100)    NOT NULL,
    suffix                          VARCHAR(30)     NULL,
    email_ciphertext                TEXT            NULL COMMENT 'AES-256-GCM envelope JSON',
    email_lookup_hmac               VARCHAR(64)     NULL COMMENT 'HMAC-SHA256; canonical: lowercase+trim',
    phone_ciphertext                TEXT            NULL COMMENT 'AES-256-GCM envelope JSON',
    phone_lookup_hmac               VARCHAR(64)     NULL COMMENT 'HMAC-SHA256; canonical: E.164',
    address                         TEXT            NULL,
    dob                             DATE            NULL,
    gender                          ENUM('male','female','other','prefer_not_to_say') NULL,
    emergency_contact_name          VARCHAR(200)    NULL,
    emergency_contact_phone_ciphertext TEXT         NULL COMMENT 'AES-256-GCM envelope JSON',
    intake_source                   ENUM('walk_in','referral','online_booking','repeat','other') NULL,
    status                          ENUM('active','inactive','deceased','archived') NOT NULL DEFAULT 'active',
    created_at                      DATETIME        NOT NULL,
    updated_at                      DATETIME        NOT NULL,
    deleted_at                      DATETIME        NULL,

    PRIMARY KEY (id),

    -- Uniqueness invariants
    UNIQUE KEY uq_patients_tenant_chart   (tenant_id, chart_number),
    UNIQUE KEY uq_patients_tenant_user    (tenant_id, user_id),      -- Check 1: one portal user per tenant
    UNIQUE KEY uq_patients_tenant_email_hmac (tenant_id, email_lookup_hmac), -- no duplicate email per tenant

    -- Foreign keys
    CONSTRAINT fk_patients_tenant  FOREIGN KEY (tenant_id) REFERENCES tenants(id)  ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_patients_user    FOREIGN KEY (user_id)   REFERENCES users(id)    ON DELETE SET NULL  ON UPDATE RESTRICT,

    -- Search indexes (tenant_id always leftmost)
    INDEX idx_patients_tenant_status        (tenant_id, status),
    INDEX idx_patients_tenant_email_hmac    (tenant_id, email_lookup_hmac),
    INDEX idx_patients_tenant_phone_hmac    (tenant_id, phone_lookup_hmac),
    INDEX idx_patients_tenant_name          (tenant_id, last_name, first_name),
    INDEX idx_patients_tenant_dob           (tenant_id, dob),
    INDEX idx_patients_deleted_at           (deleted_at)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
```

**Constraint behavior:**
- `UNIQUE KEY uq_patients_tenant_user`: if a `POST /api/v1/patients/{id}/link-user` attempt is made when `(tenant_id, user_id)` already exists on another patient record → application returns `409 PATIENT_ALREADY_LINKED` before the database constraint fires (defense in depth).
- `ON DELETE SET NULL` on `fk_patients_user`: this applies only to a physical DELETE of the referenced `users` row. Soft-deleting or deactivating a user does not automatically null `patients.user_id`. Portal-link lifecycle behavior for soft-deactivated users must be handled by application policy. Patient clinical records must survive physical portal account deletion.
- `ON DELETE RESTRICT` on `fk_patients_tenant`: a tenant cannot be deleted while patient records exist.

**Chart number column:** `VARCHAR(50)` accommodates prefix-configured formats (e.g., `CLINIC-2026-00001`). See Section 4 for generation algorithm.

---

### 3.2 `patient_branch_assignments`

This table records which branches a patient is operationally associated with. It does **not** re-scope tenant isolation — tenant ownership is always determined by `patients.tenant_id`.

```sql
CREATE TABLE patient_branch_assignments (
    id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    tenant_id           BIGINT UNSIGNED NOT NULL,
    patient_id          BIGINT UNSIGNED NOT NULL,
    branch_id           BIGINT UNSIGNED NOT NULL,
    assignment_type     ENUM('primary','secondary') NOT NULL DEFAULT 'primary',

    -- Generated column: 1 when primary, NULL when secondary.
    -- MySQL UNIQUE index treats multiple NULLs as distinct, so this enforces
    -- at most one primary per patient while permitting unlimited secondary rows.
    primary_flag        TINYINT GENERATED ALWAYS AS (
                            IF(assignment_type = 'primary', 1, NULL)
                        ) STORED,

    assigned_at         DATETIME        NOT NULL,
    assigned_by_user_id BIGINT UNSIGNED NULL,
    notes               TEXT            NULL,

    PRIMARY KEY (id),

    -- Enforces: one (patient, branch) pair only — prevents duplicate assignments
    UNIQUE KEY uq_pba_patient_branch    (patient_id, branch_id),
    -- Enforces: at most one primary per patient (NULLs do not conflict)
    UNIQUE KEY uq_pba_patient_one_primary (patient_id, primary_flag),

    CONSTRAINT fk_pba_tenant   FOREIGN KEY (tenant_id)           REFERENCES tenants(id)  ON DELETE RESTRICT,
    CONSTRAINT fk_pba_patient  FOREIGN KEY (patient_id)          REFERENCES patients(id) ON DELETE CASCADE,
    CONSTRAINT fk_pba_branch   FOREIGN KEY (branch_id)           REFERENCES branches(id) ON DELETE RESTRICT,
    CONSTRAINT fk_pba_assigner FOREIGN KEY (assigned_by_user_id) REFERENCES users(id)    ON DELETE SET NULL,

    INDEX idx_pba_tenant_patient  (tenant_id, patient_id),
    INDEX idx_pba_tenant_branch   (tenant_id, branch_id),
    INDEX idx_pba_branch_primary  (branch_id, primary_flag)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
```

**Cardinality:** This DDL correctly implements `0..1 primary + 0..N secondary` assignments per patient:
- `UNIQUE(patient_id, branch_id)` — a patient appears at most once per branch.
- `UNIQUE(patient_id, primary_flag)` where `primary_flag ∈ {1, NULL}` — at most one row has `primary_flag = 1`; all secondary rows have `primary_flag = NULL` and do not conflict.
- Multiple secondary assignments to different branches are fully permitted.

**Tenant-consistency invariant:** Every row in `patient_branch_assignments` must satisfy:
```
assignment.tenant_id == patient.tenant_id == branch.tenant_id
```
This three-way tenant consistency cannot be enforced by MySQL FK constraints alone. The enforcement contract distinguishes two scenarios:

**Scenario A — Client supplies a resource from another tenant** (e.g., `branch_id` belonging to a different tenant's branch):
- The service performs a tenant-scoped branch lookup before INSERT: `branches WHERE id = ? AND tenant_id = TenantContext::require()`.
- If the branch is not found within the tenant: return `404 PATIENT_NOT_FOUND` (branch context) or `422 VALIDATION_ERROR` with message `"branch_id is not valid in this tenant"` — (Ambiguity intentionally left unresolved; implementer must STOP and request clarification).
- Do not reveal that the branch exists in another tenant.

**Scenario B — Internal invariant violation detected post-auth** (the three-way check catches a mismatch that should not exist given correct TenantContext):
- The service throws a domain exception internally.
- The transaction is rolled back.
- The exception is mapped at the application boundary to `500 INTERNAL_SECURITY_INVARIANT_VIOLATION` (registered in Section 0.1).
- A security alert and audit log entry are written: `{action='tenant_invariant_violation', table='patient_branch_assignments', detected_at, tenant_context, user_id}`.
- No internal detail is exposed to the client.

**BelongsToTenant trait (secondary guard):** The `creating` event on the model verifies `tenant_id` matches `TenantContext::require()` as a second line of defense.

**Test coverage:** Group A must include a test for cross-tenant branch assignment rejection.

**Cross-branch visibility by role:**

| Role | Visibility |
|---|---|
| `org_owner`, `admin` | All patients in the tenant, regardless of branch assignment |
| `doctor` | Patients with a branch assignment to the doctor's active branch context, OR patients they have previously treated (Gate 4 concern — stub only in Gate 2) |
| `staff` | Patients with a primary or secondary assignment to the staff's active branch context |
| `patient` | Own profile only |

**Branch-less patients:** A patient may exist without any row in `patient_branch_assignments` (e.g., patient registered centrally before branch assignment). Visibility: `org_owner` and `admin` can see branch-less patients; `staff` and `doctor` cannot see them in branch-filtered views. This is a design decision — (Resolved in Section 14, Item 4).

---

### 3.3 `households`

```sql
CREATE TABLE households (
    id                          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    tenant_id                   BIGINT UNSIGNED NOT NULL,
    name                        VARCHAR(255)    NOT NULL,
    primary_contact_patient_id  BIGINT UNSIGNED NULL,
    billing_guarantor_patient_id BIGINT UNSIGNED NULL COMMENT 'Identity reference only. Billing logic lives in Gate 6.',
    created_at                  DATETIME        NOT NULL,
    updated_at                  DATETIME        NOT NULL,

    PRIMARY KEY (id),

    CONSTRAINT fk_household_tenant    FOREIGN KEY (tenant_id)                      REFERENCES tenants(id)  ON DELETE RESTRICT,
    CONSTRAINT fk_household_contact   FOREIGN KEY (primary_contact_patient_id)     REFERENCES patients(id) ON DELETE SET NULL,
    CONSTRAINT fk_household_guarantor FOREIGN KEY (billing_guarantor_patient_id)   REFERENCES patients(id) ON DELETE SET NULL,

    INDEX idx_households_tenant (tenant_id)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
```

**Guarantor scope:** Gate 2 defines only the identity reference (FK). Billing calculations, invoice routing, and payment responsibility logic belong to Gate 6.

**`ON DELETE SET NULL` on primary_contact and guarantor:** If the contact/guarantor patient is archived/deleted, the household continues to exist with a null reference rather than cascading. An admin must manually designate a new primary contact. (Resolved in Section 14, Item 5).

**Household tenant-consistency invariant:** Every household and every patient referenced by it must belong to the same tenant:
```
households.tenant_id == primary_contact_patient.tenant_id  (when non-null)
households.tenant_id == billing_guarantor_patient.tenant_id (when non-null)
```
MySQL FK constraints reference `patients(id)` but cannot enforce cross-column tenant equality.

**Scenario A — Client supplies a patient_id from another tenant:**
- Before INSERT/UPDATE, look up the patient with a tenant-scoped query: `patients WHERE id = ? AND tenant_id = TenantContext::require()`.
- If not found: return `404 PATIENT_NOT_FOUND` (oracle-avoidance: do not confirm the patient exists in another tenant).

**Scenario B — Internal invariant violation detected post-auth:**
- Transaction rollback. Map to `500 INTERNAL_SECURITY_INVARIANT_VIOLATION`. Security alert written. No detail exposed.

---

### 3.4 `household_members`

```sql
CREATE TABLE household_members (
    id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    household_id        BIGINT UNSIGNED NOT NULL,
    patient_id          BIGINT UNSIGNED NOT NULL,
    tenant_id           BIGINT UNSIGNED NOT NULL,
    relationship_type   ENUM(
                            'self',
                            'spouse_partner',
                            'child',
                            'parent',
                            'sibling',
                            'guardian',
                            'dependent',
                            'grandparent',
                            'grandchild',
                            'other'
                        ) NOT NULL DEFAULT 'other',
    joined_at           DATETIME        NOT NULL,
    added_by_user_id    BIGINT UNSIGNED NULL,

    PRIMARY KEY (id),

    UNIQUE KEY uq_hm_household_patient (household_id, patient_id),

    CONSTRAINT fk_hm_household FOREIGN KEY (household_id)      REFERENCES households(id) ON DELETE CASCADE,
    CONSTRAINT fk_hm_patient   FOREIGN KEY (patient_id)        REFERENCES patients(id)   ON DELETE CASCADE,
    CONSTRAINT fk_hm_tenant    FOREIGN KEY (tenant_id)         REFERENCES tenants(id)    ON DELETE RESTRICT,
    CONSTRAINT fk_hm_adder     FOREIGN KEY (added_by_user_id)  REFERENCES users(id)      ON DELETE SET NULL,

    INDEX idx_hm_tenant_patient    (tenant_id, patient_id),
    INDEX idx_hm_tenant_household  (tenant_id, household_id)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
```

**household_members tenant-consistency invariant:** The three-way tenant equality must hold for every row:
```
household_members.tenant_id == households.tenant_id == patients.tenant_id
```

**Scenario A — Client supplies a patient_id or household_id from another tenant:**
- Look up both resources with tenant-scoped queries before INSERT.
- Patient not found in tenant: `404 PATIENT_NOT_FOUND`.
- Household not found in tenant: `404 HOUSEHOLD_NOT_FOUND`.

**Scenario B — Internal invariant violation detected post-auth:**
- Transaction rollback. Map to `500 INTERNAL_SECURITY_INVARIANT_VIOLATION`. Security alert written. No detail exposed.

This invariant must have an explicit test case in Group A.

---

### 3.5 `patient_portal_invitations`

Manages the one-time claim token lifecycle for linking a patient record to a portal user account.

```sql
CREATE TABLE patient_portal_invitations (
    id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    tenant_id           BIGINT UNSIGNED NOT NULL,
    patient_id          BIGINT UNSIGNED NOT NULL,
    token_hash          VARCHAR(64)     NOT NULL COMMENT 'SHA-256 hash of the raw one-time token',
    invited_by_user_id  BIGINT UNSIGNED NULL,
    status              ENUM('pending','claimed','expired','revoked') NOT NULL DEFAULT 'pending',
    expires_at          DATETIME        NOT NULL,
    claimed_at          DATETIME        NULL,
    claimed_by_user_id  BIGINT UNSIGNED NULL,
    created_at          DATETIME        NOT NULL,
    updated_at          DATETIME        NOT NULL,

    PRIMARY KEY (id),
    UNIQUE KEY uq_ppi_token_hash (token_hash),

    CONSTRAINT fk_ppi_tenant    FOREIGN KEY (tenant_id)          REFERENCES tenants(id)   ON DELETE RESTRICT,
    CONSTRAINT fk_ppi_patient   FOREIGN KEY (patient_id)         REFERENCES patients(id)  ON DELETE CASCADE,
    CONSTRAINT fk_ppi_inviter   FOREIGN KEY (invited_by_user_id) REFERENCES users(id)     ON DELETE SET NULL,
    CONSTRAINT fk_ppi_claimer   FOREIGN KEY (claimed_by_user_id) REFERENCES users(id)     ON DELETE SET NULL,

    INDEX idx_ppi_patient_status  (patient_id, status),
    INDEX idx_ppi_expires_at      (expires_at)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
```

**patient_portal_invitations tenant-consistency invariant:**
```
patient_portal_invitations.tenant_id == patients.tenant_id
```

**Scenario A — Client supplies a patient_id from another tenant:**
- Look up the patient with a tenant-scoped query before INSERT.
- If not found: `404 PATIENT_NOT_FOUND`.

**Scenario B — Internal invariant violation detected post-auth:**
- Transaction rollback. Map to `500 INTERNAL_SECURITY_INVARIANT_VIOLATION`. Security alert written. No detail exposed.

---

### 3.6 `patient_portal_delegations` (Guardian Authorization)

This table is the **authorization mechanism** for guardian/dependent access. Household membership alone grants no PHI access.

```sql
CREATE TABLE patient_portal_delegations (
    id                      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    tenant_id               BIGINT UNSIGNED NOT NULL,
    guardian_user_id        BIGINT UNSIGNED NOT NULL COMMENT 'The portal user granted delegated access',
    dependent_patient_id    BIGINT UNSIGNED NOT NULL COMMENT 'The patient record being accessed',
    scope                   SET(
                                'read_profile',
                                'read_appointments',
                                'read_billing'
                            ) NOT NULL COMMENT 'Authorized access scope',
    status                  ENUM('active','revoked','expired') NOT NULL DEFAULT 'active',
    granted_at              DATETIME        NOT NULL,
    granted_by_user_id      BIGINT UNSIGNED NOT NULL COMMENT 'Staff/admin who authorized the delegation',
    expires_at              DATETIME        NULL,
    revoked_at              DATETIME        NULL,
    revoked_by_user_id      BIGINT UNSIGNED NULL,

    PRIMARY KEY (id),
    UNIQUE KEY uq_ppd_guardian_dependent (guardian_user_id, dependent_patient_id, tenant_id),

    CONSTRAINT fk_ppd_tenant     FOREIGN KEY (tenant_id)           REFERENCES tenants(id)   ON DELETE RESTRICT,
    CONSTRAINT fk_ppd_guardian   FOREIGN KEY (guardian_user_id)    REFERENCES users(id)     ON DELETE CASCADE,
    CONSTRAINT fk_ppd_dependent  FOREIGN KEY (dependent_patient_id) REFERENCES patients(id) ON DELETE CASCADE,
    CONSTRAINT fk_ppd_granter    FOREIGN KEY (granted_by_user_id)  REFERENCES users(id)     ON DELETE RESTRICT,
    CONSTRAINT fk_ppd_revoker    FOREIGN KEY (revoked_by_user_id)  REFERENCES users(id)     ON DELETE SET NULL,

    INDEX idx_ppd_guardian_status  (guardian_user_id, status),
    INDEX idx_ppd_dependent_status (dependent_patient_id, status),
    INDEX idx_ppd_tenant           (tenant_id)

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
```

**Scope column:** The `scope` SET enum must be explicitly defined. The values listed (`read_profile`, `read_appointments`, `read_billing`) are a **recommended minimum** and (Resolved in Section 14) before implementation. `read_records` (access to clinical records) is intentionally excluded from Gate 2 scope — clinical record delegation belongs to Gate 5. See Section 14, Item 6.

**patient_portal_delegations tenant-consistency invariant:**
```
patient_portal_delegations.tenant_id == dependent_patient.tenant_id
```

**Scenario A — Client supplies a dependent_patient_id from another tenant:**
- Look up the patient with a tenant-scoped query before INSERT.
- If not found: `404 PATIENT_NOT_FOUND`.

**Scenario B — Internal invariant violation detected post-auth:**
- Transaction rollback. Map to `500 INTERNAL_SECURITY_INVARIANT_VIOLATION`. Security alert written. No detail exposed.

---

## 4. CHART NUMBER GENERATION ARCHITECTURE

### 4.1 Four-Property Analysis

| Property | Definition | Achievable Cost | Clinical/Audit Implication |
|---|---|---|---|
| **Collision-free** | No two patients in the same tenant share a chart number | Low cost — DB `UNIQUE` constraint guarantees this | Essential. Without this, clinical mix-up is possible. |
| **Sequential** | Numbers increase monotonically | Low cost — AUTO_INCREMENT or sequence counter is monotonic | Desirable for readability. Gaps do not violate sequentiality. |
| **Gap-tolerant** | Chart numbers are not required to be mathematically contiguous | Under the recommended transactional sequence strategy, a transaction rollback does not consume the sequence value | Gaps may still exist if numbers are intentionally reserved/committed or if the sequence strategy changes in a future architecture revision. This is acceptable for clinical use. |
| **Gapless** | Numbers are always contiguous | **High cost** — requires a separate reservation/reclaim mechanism with serialized transactions, retry logic, and reuse tracking | Difficult to achieve in a distributed system. Provides no clinical benefit over gap-tolerant. Creates concurrency bottleneck and audit complications (does a reclaimed number introduce ambiguity?). **Not recommended.** |

### 4.2 Recommended Strategy: Collision-Free + Sequential + Gap-Tolerant

**Algorithm:**
1. Maintain a `tenant_chart_sequences` table (or use a per-tenant DB sequence via `AUTO_INCREMENT` on a dedicated table):
   ```sql
   CREATE TABLE tenant_chart_sequences (
       tenant_id   BIGINT UNSIGNED NOT NULL,
       prefix      VARCHAR(20)     NOT NULL DEFAULT '',
       next_value  BIGINT UNSIGNED NOT NULL DEFAULT 1,
       PRIMARY KEY (tenant_id)
   ) ENGINE=InnoDB;
   ```
2. On patient creation, obtain the next value within a transaction using `SELECT ... FOR UPDATE` on the sequence row, increment it atomically, then compose the chart number.
3. If the outer transaction rolls back (e.g., validation failure after sequence increment), the sequence increment is also rolled back, and the chart number is not consumed. No gap is created by a rollback.
4. The chart number is composed as: `{prefix}{YYYY}{zero_padded_sequence}` where prefix and zero-padding width are tenant-configurable.
   - Example: `ALPHA-2026-00042`
   - Example (no prefix): `2026-00042`

### 4.3 Concurrency Safety

The `SELECT ... FOR UPDATE` lock on the `tenant_chart_sequences` row serializes chart number generation per tenant. Under high concurrent patient registration (clinic intake scenario), this creates a brief serialized wait. For clinic-scale throughput (not thousands of patients per second), this is acceptable.

### 4.4 Chart Number Immutability

- Chart numbers are **immutable after assignment**. The `PATCH /api/v1/patients/{id}` endpoint must reject any request body containing `chart_number`.
- If a patient is archived, the chart number is **retired but not reused**. A retired chart number must never be assigned to a new patient, even if the original patient record is soft-deleted. (Resolved in Section 14) on the retirement vs. reuse policy — see Section 14, Item 7.

### 4.5 Tenant-Configurable Prefix and Year Semantics

The `prefix` in `tenant_chart_sequences` is set by the admin at tenant configuration time. If empty, no prefix is prepended. Changing the prefix after the sequence has started is a destructive operation — new numbers will appear to belong to a different series. Prefix changes require explicit admin acknowledgment and an audit log entry.

**Year in chart number format:** The chart number format `{prefix}{YYYY}{zero_padded_sequence}` embeds the year at the time of patient registration. The year is informational.

**Sequence reset policy — (Resolved in Section 14, Item 19):**

- **Option A: Global per-tenant sequence (recommended).** The `next_value` counter increments continuously across years. The year in the chart number reflects the registration year but the sequence does not reset. Example: `ALPHA-2026-00042` → `ALPHA-2027-00043`. The current `tenant_chart_sequences` schema (`PRIMARY KEY (tenant_id)`) implements this option.

- **Option B: Year-partitioned sequence.** The sequence resets to 1 at the start of each year. Example: `ALPHA-2026-00042` → `ALPHA-2027-00001`. Requires changing `tenant_chart_sequences` to `PRIMARY KEY (tenant_id, year)` and adding year-keyed lookup logic.

**Approved implementation decision:** Section 14, Item 19 approves **Option A: Global per-tenant sequence**.

The current `tenant_chart_sequences` schema (`PRIMARY KEY (tenant_id)`) is therefore canonical and MUST be implemented exactly as specified.

Option B is not part of the approved Gate 2 implementation and MUST NOT be implemented.

---

## 5. SEARCHABLE ENCRYPTION & PARTIAL SEARCH ARCHITECTURE

### 5.1 Exact-Match Search Protocol (Email & Phone)

**Email:**
- Canonical form: `strtolower(trim($email))`
- HMAC key identifier: `PATIENT_EMAIL_LOOKUP_KEY_V1` (distinct from user email key)
- Query: `WHERE tenant_id = ? AND email_lookup_hmac = ?`
- The raw HMAC value must never appear in application logs. Log the action (`patient_email_search`) not the input.
- **Do not rely solely on prepared-statement placeholders for log protection.** MySQL's general query log and slow query log behavior depends on server configuration, statement type (client-side vs server-side prepared statements), and proxy settings. Production deployment must explicitly configure MySQL to suppress query logging of sensitive bind parameters, or disable general/slow query logs, or route through a query proxy with log scrubbing. This is a deployment security requirement that Gate 2 architecture records as a prerequisite.

**Phone:**
- Canonical form: E.164 normalization (e.g., `+639171234567`)
- Phone normalization MUST use an explicit tenant/system default country or an explicit country code supplied by the caller. Local-format numbers without sufficient country context are rejected with `422 VALIDATION_ERROR` rather than guessed.
- HMAC key identifier: `PATIENT_PHONE_LOOKUP_KEY_V1`
- Query: `WHERE tenant_id = ? AND phone_lookup_hmac = ?`
- Same log-protection deployment requirement applies.

### 5.2 Name Search — Full Options Analysis

| Option | Search Capability | Privacy Risk | Log Leakage Risk | Performance | Verdict |
|---|---|---|---|---|---|
| **Plaintext names** | Full LIKE, prefix, full-text search | Medium (names in DB) | Medium (names in slow query log if using LIKE) | High | ✅ **RECOMMENDED** with mitigations |
| Ciphertext-only | None — search disabled entirely | Low | None | N/A | ❌ Unusable for clinical operations |
| Blind index (prefix token hashes) | Prefix tokens only; poor multi-token support | Low-Medium | Low | Medium | ⚠️ Acceptable but complex; see below |
| Phonetic index (Soundex/Metaphone) | Fuzzy sound-alike matching | Medium | Low | Medium | ⚠️ Useful supplement but not primary |
| Application-level scan | Full matching after decrypting all records | High during scan | None in DB logs | Very low | ❌ Unacceptable at scale |

**Decision: Plaintext with Mitigations** — names are stored in plaintext (see Section 2, Footnote 1) with the following required mitigations:

1. **Database-at-rest encryption:** MySQL InnoDB tablespace encryption (or OS/volume-level) must be active in production. This is an infrastructure requirement, not an application requirement, but Gate 2 must document it as a deployment prerequisite.
2. **No wildcard-leading LIKE queries:** Search uses prefix-only LIKE (`last_name LIKE 'dela%'`), not `LIKE '%dela%'`. Leading wildcard queries cannot use the `idx_patients_tenant_name` index and expose full-table scans. The search service must enforce this.
3. **Multi-token name handling:** For "Maria dela Cruz", the search service normalizes the query and searches by `last_name LIKE 'dela%'` OR by tokenized search logic. Exact strategy: the API accepts a `search` parameter; the service splits on whitespace, applies the token to `last_name LIKE '{token}%'` OR `first_name LIKE '{token}%'`, always within `tenant_id` scope.
4. **Log mitigation:** Patient search terms must not be persisted in application, database, proxy, APM, or audit logs. Prepared statements do not by themselves guarantee this. Production logging configuration must suppress or scrub bind values and query text containing patient search terms.
5. **Audit logging:** All name searches are audit-logged with `{user_id, tenant_id, capability, action='patient_name_search', timestamp}` but WITHOUT the search term itself in the audit record. The audit proves the action occurred, not the input.

**This decision (Resolved in Section 14)** — see Section 14, Item 1.

### 5.3 Index Strategy

All **tenant-scoped search indexes** carry `tenant_id` as the leftmost prefix, ensuring MySQL can use the index for tenant-scoped queries and preventing cross-tenant index scans:

```
idx_patients_tenant_name      (tenant_id, last_name, first_name)
idx_patients_tenant_email_hmac (tenant_id, email_lookup_hmac)
idx_patients_tenant_phone_hmac (tenant_id, phone_lookup_hmac)
idx_patients_tenant_status    (tenant_id, status)
idx_patients_tenant_dob       (tenant_id, dob)
```

No full-text index is introduced at Gate 2. Full-text search across patient names introduces MySQL FULLTEXT index behavior that does not easily enforce per-row tenant scoping at the index level. If full-text search is required in the future, this is a Gate 9+ concern requiring separate architectural review.

> **Note on `idx_patients_deleted_at`:** The `patients` schema includes `INDEX idx_patients_deleted_at (deleted_at)` without a `tenant_id` prefix. This is a global utility index used by background maintenance jobs (e.g., purging stale soft-deleted records) that operate across tenants. It is not a tenant-scoped search index. The rule “all tenant-scoped search indexes carry `tenant_id` as the leftmost prefix” does not apply to this maintenance index.

---

## 6. 7-FACTOR CAPABILITY & AUTHORIZATION MATRIX

### 6.1 PatientPolicy — Capability Inputs

All decisions pass through the existing `CapabilityResolverService`. Gate 2 adds patient-domain entries to `ROLE_PERMISSIONS`:

```
'patients.view'                    → ['staff', 'doctor', 'admin', 'org_owner']
  + own record (patient portal)    → ['patient'] (resource auth: patients.user_id = authenticated user)
  Scope: INDIVIDUAL patient record access only. Does NOT grant collection/list access.
'patients.list'                    → ['staff', 'doctor', 'admin', 'org_owner']
  Scope: Collection/bulk discovery (GET /api/v1/patients). Distinct from individual record access.
  EXPIRED state behavior: (Resolved in Section 14, Item 16).
'patients.edit'                    → ['staff', 'doctor', 'admin', 'org_owner']
  + self-service (patient portal)  → ['patient'] (restricted field set — see Section 6.3)
'patients.create'                  → ['staff', 'doctor', 'admin', 'org_owner']
'patients.archive'                 → ['admin', 'org_owner']
'patients.link_user'               → ['admin', 'org_owner']
'patients.unlink_user'             → ['admin', 'org_owner']
'households.view'                  → ['staff', 'doctor', 'admin', 'org_owner']
'households.manage'                → ['staff', 'admin', 'org_owner']
'portal_delegations.grant'         → ['admin', 'org_owner']
'portal_delegations.revoke'        → ['admin', 'org_owner']
'patient_portal.delegated_view'    → resolved dynamically (see Section 6.1.1 — NOT a role-based capability)
```

All `patients.*` and `households.*` write capabilities are blocked in `EXPIRED` subscription state by the existing `CapabilityResolverService` WRITE_CAPABILITIES list.

### 6.1.1 Guardian Delegated-View — Formalized Capability Path

Guardian portal access is **not a role**. It is a resource authorization path through the existing 7-factor engine.

The `patient_portal.delegated_view` capability is resolved as follows within the `CapabilityResolverService`:

```
Factor 1 — Identity:         authenticated portal user
Factor 2 — Tenant Membership: user must have a record in the resolved tenant
                              (or be an unlinked portal user with a delegation for this tenant)
Factor 3 — Branch Context:   not applicable to delegated view (patient-level access)
Factor 4 — Role/Permission:  'patient_portal.delegated_view' is NOT checked against ROLE_PERMISSIONS.
                              Instead, the CapabilityResolver queries patient_portal_delegations:
                                WHERE guardian_user_id = authenticated_user_id
                                  AND dependent_patient_id = requested_patient_id
                                  AND tenant_id = resolved_tenant_id
                                  AND status = 'active'
                                  AND (expires_at IS NULL OR expires_at > NOW())
Factor 5 — Resource Auth:    delegation row IS the resource authorization (above query)
Factor 6 — Entitlement:      inherited from tenant subscription (no separate entitlement check)
Factor 7 — Subscription:     EXPIRED state does NOT block delegated read-only view (consistent
                              with patients.view being permitted in EXPIRED state)
```

**Result:** If an active delegation exists for (guardian_user_id, dependent_patient_id, tenant_id), the CapabilityResolver grants `patient_portal.delegated_view` with the scope from `delegation.scope`. The field-level visibility layer then applies the scope mask from Section 6.3.

**Enforcement:** The `GET /api/v1/patients/{id}` endpoint must check `patients.view` capability first. If that check fails (e.g., patient role has no `patients.view`), it must then check `patient_portal.delegated_view` via the delegation query above. If neither passes, return `404 PATIENT_NOT_FOUND` (not 403 — avoids confirming existence). This keeps the delegation path inside the 7-factor engine, not outside it.

**Scope of exception — IMPORTANT:** `patient_portal.delegated_view` is a **narrowly scoped exception** to ordinary tenant membership. A guardian who holds only a delegation and no standard tenant membership:
- May access ONLY the specific dependent patient record authorized by the delegation
- May access ONLY the fields permitted by `delegation.scope`
- May NOT perform tenant navigation, patient list/collection access, household management, billing operations, or any administrative action
- May NOT create, edit, or archive any records
- Does NOT hold general tenant membership by virtue of the delegation alone

The delegation grants a bounded read window, not tenant access.

### 6.2 Branch Scoping Rules for `patients.list` and `patients.view`

`patients.list` governs collection access (`GET /api/v1/patients`). `patients.view` governs individual record access (`GET /api/v1/patients/{id}`). Branch scoping applies to both but may behave differently in EXPIRED state (see Section 11).

| Role | Scope for both capabilities |
|---|---|
| `org_owner`, `admin` | All patients in the tenant, all branches |
| `doctor` | Patients assigned (primary or secondary) to the doctor's active branch context |
| `staff` | Patients assigned (primary or secondary) to the staff's active branch context |
| `patient` | Own patient record only (resource authorization: `patients.user_id = auth user id`) |

**Cross-branch doctor scenario:** A doctor assigned to Branch 1 querying `GET /api/v1/patients/{id}` for a patient whose only assignment is Branch 2 receives `404 PATIENT_NOT_FOUND` — not a 403, to prevent existence confirmation. This is the fail-closed default. (Resolved in Section 14) on whether cross-branch search visibility should be configurable per clinic — see Section 14, Item 8.

### 6.3 Field-Level Visibility Matrix — `GET /api/v1/patients/{id}`

> `patients.view` grants access to the resource. It does NOT grant access to all fields. Field-level authorization is a separate layer applied after resource authorization passes.

| Field | org_owner | admin | doctor | staff | patient (self) | guardian (delegated) |
|---|---|---|---|---|---|---|
| `id` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `chart_number` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `first_name`, `last_name`, `middle_name`, `suffix` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (if `read_profile` in scope) |
| `dob` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (if `read_profile`) |
| `gender` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (if `read_profile`) |
| `email` (decrypted) | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `phone` (decrypted) | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `address` | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `emergency_contact_name` | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `emergency_contact_phone` (decrypted) | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `intake_source` | ✓ | ✓ | ✓ | ✓ | — | — |
| `status` | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| `branch_assignments` | ✓ | ✓ | own branch | own branch | — | — |
| `household_id`, `household_name` | ✓ | ✓ | — | — | own household | — |
| `portal_link_status` (linked/unlinked) | ✓ | ✓ | — | — | — | — |
| `user_id` | ✓ | ✓ | — | — | — | — |
| `deleted_at` | ✓ | ✓ | — | — | — | — |
| `created_at`, `updated_at` | ✓ | ✓ | ✓ | — | — | — |

**Guardian scope:** Guardian access to fields is limited to the delegation scope (`read_profile` grants name/dob/gender only; contact fields are not exposed to guardians — contact data belongs to the patient individually). This may require clinical review — (Resolved in Section 14, Item 9).

**Patient self-edit:** A patient via the portal may update their own `email`, `phone`, `address`, `emergency_contact_name`, `emergency_contact_phone`. They may NOT update `chart_number`, `status`, `intake_source`, `dob`, `gender`, `first_name`, `last_name`, `middle_name`, `suffix` (demographic fields require staff verification). (Resolved in Section 14, Item 10).

---

## 7. PATIENT RECORD INVARIANTS & STATUS STATE MACHINE

### 7.1 Immutable Fields

| Field | Immutable After | Enforcement |
|---|---|---|
| `id` | INSERT | Never included in UPDATE; application rejects any attempt |
| `chart_number` | First assignment | `PATCH` endpoint rejects this field with `422 CHART_NUMBER_IMMUTABLE` |
| `tenant_id` | INSERT | `BelongsToTenant` trait blocks cross-tenant writes; never in UPDATE |
| `user_id` | After explicit link/unlink only | Changed only via dedicated `link-user`/`unlink-user` endpoints; not via `PATCH /patients/{id}` |

### 7.2 Status State Machine

```
                   ┌─────────────────────────────┐
                   │                             │
    [REGISTRATION] │                             ▼
         ─────────►  active  ────────►  inactive
                   │   │                   │
                   │   ├──────────────────►│
                   │   │                   │
                   │   ▼                   ▼
                   │ deceased           archived
                   │
                   └─────────────────────────────┘
```

| Transition | Permitted By | Conditions | Reversible |
|---|---|---|---|
| `active` → `inactive` | admin, org_owner, staff | No active visit/appointment (Gate 4 concern — FK check deferred) | Yes (inactive → active) |
| `active` → `deceased` | admin, org_owner, doctor | Requires confirmation field in request | No |
| `active` → `archived` | admin, org_owner | No open billing records (Gate 6 concern — FK check deferred) | (Resolved in Section 14, Item 11) |
| `inactive` → `active` | admin, org_owner | No conditions | Yes |
| `inactive` → `archived` | admin, org_owner | No conditions | (Resolved in Section 14, Item 11) |
| `deceased` → any | — | **Locked.** A deceased patient record may not transition to another status. | No |
| `archived` → `active` | admin, org_owner | (Resolved in Section 14) — restoration policy must be explicitly defined (Section 14, Item 11) | Possible if approved |

**Editing a deceased patient record:** Metadata corrections (e.g., spelling of name) may be required after death registration. Policy: `admin` or `org_owner` may update non-clinical fields on a deceased record; clinical fields (Gate 5+) are locked. (Resolved in Section 14, Item 12).

**Soft-delete semantics:** `deleted_at` is set on soft delete. Soft-deleted patients are excluded from all normal query scopes (the `TenantScope` must extend to respect `deleted_at IS NULL` or Eloquent's `SoftDeletes` trait handles this). Records remain in the database for audit and future billing integrity. Hard deletion is not available through the API.

---

## 8. HOUSEHOLD & FAMILY DOMAIN DESIGN

### 8.1 Household Invariants

- A household belongs to exactly one tenant (`tenant_id`).
- A household may have zero or more members.
- A patient may have a `primary_contact_patient_id` and `billing_guarantor_patient_id` that reference patients in the same tenant.
- If the primary contact or guarantor patient is archived or deceased, the FK is nulled (`ON DELETE SET NULL`). An admin must manually designate a new primary contact.

### 8.2 Business Decisions (Resolved in Section 14)

**Decision HD-1: Can a patient belong to more than one household?**

> (Resolved in Section 14)

- **Recommended:** A patient may belong to at most one household at a time. Simplifies billing guarantor resolution, portal household display, and authorization queries.
  - Implementation: Add `UNIQUE KEY (patient_id)` to `household_members`. A patient must leave a household before joining another.
  - Consequence: If a patient genuinely has family relationships in multiple household structures (e.g., blended families), only the current/active household is modeled.

- **Alternative:** A patient may belong to multiple households simultaneously. Supports blended families and more complex social structures.
  - Implementation: No uniqueness constraint on `patient_id` in `household_members`. Requires a designation of "primary household" per patient for billing guarantor resolution.
  - Consequence: Billing guarantor resolution becomes ambiguous if the patient is in two households with different guarantors.

**Decision HD-2: Minimum relationship types**

> (Resolved in Section 14) on the final enum set.

Recommended minimum: `self`, `spouse_partner`, `child`, `parent`, `sibling`, `guardian`, `dependent`, `grandparent`, `grandchild`, `other`.

**Decision HD-3: External (non-patient) billing guarantor**

> (Resolved in Section 14)

- **Recommended:** Billing guarantor must be a registered patient in the same tenant. Simplifies the data model; the guarantor can always be looked up via `patients`.
  - Consequence: If the guarantor is not a patient (e.g., an employer or insurance entity), they cannot be represented.
- **Alternative:** Introduce an `external_guarantors` table with name, contact, and relationship — not linked to `patients(id)`.
  - Consequence: This is billing infrastructure and should be deferred to Gate 6.

**Gate 2 position:** Gate 2 defines the `billing_guarantor_patient_id` FK for in-system guarantors only. External guarantor support is deferred to Gate 6 as a separate concern.

**Decision HD-4: Primary contact archival/death**

> (Resolved in Section 14)

When `primary_contact_patient_id` is archived or deceased, the FK is set to NULL. Recommended behavior: system sends a staff notification (Gate 7 concern) and flags the household as requiring primary contact reassignment. No automatic promotion of another member.

---

## 9. PATIENT PORTAL IDENTITY LINKING PROTOCOL

### 9.1 Conceptual Model

```
patients.user_id      → The one portal user who "owns" this patient chart (nullable)
patient_portal_invitations → The one-time claim mechanism
patient_portal_delegations → Authorized guardian access to a dependent's chart
```

These three are distinct. `patients.user_id` is not used to represent guardianship.

### 9.2 Threat Model & Mitigations

| Threat | Mitigation |
|---|---|
| **Wrong-patient matching via shared email/phone** | Invitation is patient-specific (by `patient_id`). Email/phone match is a secondary verification step, not the primary link mechanism. |
| **Reused phone numbers** | Verification requires matching both email HMAC AND name prefix (not phone alone). |
| **Guardian claiming child's chart** | Invitation is created by staff for a specific `patient_id`. A guardian cannot self-claim a different patient's chart. |
| **Invitation replay attack** | Token is single-use (`status` transitions to `claimed` on first use; subsequent attempts fail). |
| **Account takeover via guessed/intercepted token** | Token is 256-bit cryptographically random; stored as SHA-256 hash in DB. Raw token is sent once via verified channel and never logged. |
| **Staff error (wrong patient linked to wrong account)** | Invite flow requires staff to confirm patient details at creation. Admin/org_owner may unlink at any time with audit trail. |
| **Unlink/relink without audit** | Every state change on `patients.user_id` is written to the audit log: `{actor, action, old_user_id, new_user_id, patient_id, timestamp}`. |
| **Expired invitation used** | `expires_at` check performed at claim time. Expired invitations cannot be claimed; must be reissued by staff. |

### 9.3 Invitation Lifecycle

1. **Staff creates invitation:** `POST /api/v1/patients/{id}/link-user` with optional `email` or `phone` hint.
   - Application generates 256-bit raw token (`random_bytes(32)`).
   - Stores `SHA256(raw_token)` in `patient_portal_invitations.token_hash`.
   - Sets `expires_at = now() + 72 hours` (configurable — (Resolved in Section 14), Section 14, Item 13).
   - Returns raw token to staff UI for delivery (email or in-person). Raw token is never stored.

2. **Patient claims:** Portal presents the token (from email link or manual entry).
   - Application computes `SHA256(submitted_token)`.
   - Looks up `patient_portal_invitations WHERE token_hash = ? AND status = 'pending' AND expires_at > NOW()`.
   - If not found: `422 INVALID_OR_EXPIRED_TOKEN` (same error for both — no oracle).
   - Verify secondary factor: `submitted_email_hmac == patient.email_lookup_hmac` (if email was provided at invite time). (Resolved in Section 14) on what secondary verification is required — see Section 14, Item 14.
   - Verify `UNIQUE(tenant_id, user_id)` — the claiming user must not already have a patient record in this tenant. If violated: `409 PATIENT_ALREADY_LINKED`.
   - In a single DB transaction: set `patients.user_id = claiming_user_id`, set invitation `status = 'claimed'`, write audit event.

3. **Entropy:** 256-bit token (`random_bytes(32)`) provides sufficient entropy against brute-force attacks even if an attacker can make unlimited claim attempts (which are rate-limited separately).

### 9.4 Multi-Clinic Invariant

```
users.id = 42           (system-global)
  ├── patients.id = 101, tenant_id = 1   (Clinic Alpha patient chart)
  └── patients.id = 204, tenant_id = 7   (Clinic Beta patient chart)
```

- Portal login resolves `TenantContext` first (via session or subdomain).
- `GET /api/v1/patients/me` returns the patient record where `tenant_id = resolved_tenant_id AND user_id = auth_user_id`.
- Cross-tenant records are structurally invisible — the tenant scope prevents Clinic Alpha from seeing Clinic Beta's patient records for the same user.

### 9.5 Unlink Protocol

- `DELETE /api/v1/patients/{id}/link-user` — authorized by `admin`, `org_owner` only.
- Sets `patients.user_id = NULL`.
- Writes audit event: `{actor, action='portal_unlink', patient_id, previous_user_id, tenant_id, timestamp}`.
- Does NOT delete the portal `users` record or revoke other tenant memberships.
- All active `patient_portal_delegations` for this patient as dependent are automatically revoked on unlink. (Resolved in Section 14, Item 15).

---

## 10. REST API SPECIFICATION (v1)

### 10.0 Implementation Note: Incomplete REST Contracts

The following architectural flows are described in previous sections but **intentionally lack complete REST endpoint contracts** in Sections 10 and 11:
1. Portal invitation claim (verification, linking)
2. Patient status transitions (active/inactive/archived/deceased)
3. Delegation grant/revoke (managing `patient_portal_delegations`)

**Implementation constraint:** The implementer MUST STOP and request human intervention to define these endpoints rather than inventing them.

---

### 10.1 `GET /api/v1/patients`

**Required capability:** `patients.list`
**Note:** `patients.list` is distinct from `patients.view`. This endpoint provides collection/bulk discovery. Individual record access via `GET /api/v1/patients/{id}` requires `patients.view`.
**Branch scoping:** applied per Section 6.2
**Subscription in EXPIRED state:** (Resolved in Section 14, Item 16). Recommended: blocked (`403 SUBSCRIPTION_EXPIRED_READ_ONLY`). Alternative: permitted (consistent with individual record access). Until approved, treat as blocked for implementation purposes.

**Query parameters:**
```
page          integer   default 1
per_page      integer   default 20, max 100
status        string    filter by status enum
branch_id     integer   filter by branch assignment (admin/org_owner only for cross-branch)
search        string    name prefix search (max 100 chars)
email         string    exact email (HMAC lookup)
phone         string    exact phone (HMAC lookup, E.164 normalized)
```

**Response (200):**
```json
{
  "data": [
    {
      "id": 42,
      "chart_number": "ALPHA-2026-00042",
      "first_name": "Maria",
      "last_name": "Santos",
      "middle_name": null,
      "suffix": null,
      "dob": "1990-05-12",
      "gender": "female",
      "status": "active",
      "primary_branch_id": 3,
      "created_at": "2026-10-04T10:00:00Z"
    }
  ],
  "meta": { "total": 150, "page": 1, "per_page": 20, "last_page": 8 },
  "links": { "next": "/api/v1/patients?page=2", "prev": null }
}
```

List response intentionally omits sensitive fields (email, phone, address, emergency contacts). Those fields are returned only by `GET /api/v1/patients/{id}` per the field visibility matrix.

**Errors:** `403 TENANT_MEMBERSHIP_REQUIRED`, `403 SUBSCRIPTION_EXPIRED_READ_ONLY` (if list access in EXPIRED is approved-blocked per Section 14, Item 16).

---

### 10.2 `POST /api/v1/patients`

**Required capability:** `patients.create`
**Blocked in:** EXPIRED subscription state → `403 SUBSCRIPTION_EXPIRED_READ_ONLY`

**Request body:**
```json
{
  "first_name": "string, required, max:100",
  "middle_name": "string, nullable, max:100",
  "last_name": "string, required, max:100",
  "suffix": "string, nullable, max:30",
  "email": "string, nullable, valid email",
  "phone": "string, nullable, valid phone",
  "address": "string, nullable",
  "dob": "date, nullable, format:Y-m-d",
  "gender": "enum, nullable",
  "emergency_contact_name": "string, nullable, max:200",
  "emergency_contact_phone": "string, nullable, valid phone",
  "intake_source": "enum, nullable",
  "branch_id": "integer, nullable, valid branch in tenant"
}
```

**Processing:**
1. Verify `patients.create` capability (7-factor).
2. If `email` provided: compute `email_lookup_hmac`; verify `UNIQUE(tenant_id, email_lookup_hmac)` (no duplicate email per tenant).
3. Generate chart number (Section 4 algorithm).
4. Encrypt `email`, `phone`, `emergency_contact_phone` via `CryptoService`.
5. Create patient record + (if `branch_id` provided) branch assignment, in a single transaction.

**Response (201):**
```json
{
  "data": { /* full patient object per admin field visibility */ }
}
```

**Errors:** `422 VALIDATION_ERROR`, `409 CHART_NUMBER_CONFLICT` (extremely rare; retry once), `403 SUBSCRIPTION_EXPIRED_READ_ONLY`.

---

### 10.3 `GET /api/v1/patients/{id}`

**Required capability:** `patients.view` + resource authorization (patient belongs to requesting tenant)
**Cross-tenant:** returns `404 PATIENT_NOT_FOUND` (never 403 — avoids confirming existence in another tenant)

**Response (200):** Full field set per visibility matrix in Section 6.3.

**Guardian access:** If authenticated user has no `patients.view` capability but has an active `patient_portal_delegations` record for this `dependent_patient_id`, return the fields permitted by delegation scope only.

---

### 10.4 `PATCH /api/v1/patients/{id}`

**Required capability:** `patients.edit`
**Blocked in:** EXPIRED state

**Permitted fields (staff/admin/doctor):**
All demographic and PII fields except `chart_number`, `tenant_id`, `user_id`, `status` (status changes via dedicated state-transition endpoints), `id`.

**Permitted fields (patient self-service):**
`email`, `phone`, `address`, `emergency_contact_name`, `emergency_contact_phone`.

**Errors:** `422 CHART_NUMBER_IMMUTABLE` if `chart_number` included, `403 UNAUTHORIZED_PATIENT_ACCESS`, `404 PATIENT_NOT_FOUND`.

---

### 10.5 `POST /api/v1/patients/{id}/link-user`

**Required capability:** `patients.link_user` (admin, org_owner)
**Blocked in:** EXPIRED state

**Request:**
```json
{ "email_hint": "optional string for verification" }
```

**Response (200):**
```json
{ "invitation_id": 99, "expires_at": "2026-10-07T19:00:00Z" }
```
Raw token is returned to the calling client for delivery to the patient. It is never stored or logged.

---

### 10.6 `DELETE /api/v1/patients/{id}/link-user`

**Required capability:** `patients.unlink_user` (admin, org_owner)
**Processing:**
1. Nullify `user_id` on the patient record.
2. Automatically revoke all active `patient_portal_delegations` where `dependent_patient_id` equals this patient's ID.
3. Both operations must occur in the same transaction.
**Response (200):** `{ "message": "Patient portal link removed and active delegations revoked." }`
Audit events written for both operations.

---

### 10.7 `GET /api/v1/households`

**Required capability:** `households.view`
**Subscription:** Permitted in all states including EXPIRED.

**Query parameters:**
```
page        integer  default 1
per_page    integer  default 20, max 100
search      string   household name prefix search (max 100 chars)
```

**Response (200):**
```json
{
  "data": [
    {
      "id": 5,
      "name": "Santos Family",
      "primary_contact_patient_id": 42,
      "billing_guarantor_patient_id": 42,
      "member_count": 3,
      "created_at": "2026-10-04T10:00:00Z"
    }
  ],
  "meta": { "total": 12, "page": 1, "per_page": 20, "last_page": 1 },
  "links": { "next": null, "prev": null }
}
```

**Errors:** `403 TENANT_MEMBERSHIP_REQUIRED`, `404 HOUSEHOLD_NOT_FOUND` (cross-tenant oracle avoidance applies).

---

### 10.8 `POST /api/v1/households`

**Required capability:** `households.manage`
**Subscription:** Blocked in EXPIRED → `403 SUBSCRIPTION_EXPIRED_READ_ONLY`

**Request body:**
```json
{
  "name": "string, required, max:255",
  "primary_contact_patient_id": "integer, nullable, must be patient in same tenant",
  "billing_guarantor_patient_id": "integer, nullable, must be patient in same tenant"
}
```

**Processing:**
1. Verify `households.manage` capability.
2. If `primary_contact_patient_id` provided: verify `patient.tenant_id == TenantContext::require()`.
3. If `billing_guarantor_patient_id` provided: same verification.
4. Create household. Return 201.

**Response (201):**
```json
{
  "data": {
    "id": 5,
    "name": "Santos Family",
    "primary_contact_patient_id": 42,
    "billing_guarantor_patient_id": 42,
    "created_at": "2026-10-04T10:00:00Z"
  }
}
```

**Errors:** `422 VALIDATION_ERROR`, `403 SUBSCRIPTION_EXPIRED_READ_ONLY`, `403 TENANT_MEMBERSHIP_REQUIRED`.

---

### 10.9 `GET /api/v1/households/{id}`

**Required capability:** `households.view`
**Cross-tenant:** Returns `404 HOUSEHOLD_NOT_FOUND` — never 403.
**Subscription:** Permitted including EXPIRED.

**Response (200):**
```json
{
  "data": {
    "id": 5,
    "name": "Santos Family",
    "primary_contact_patient_id": 42,
    "billing_guarantor_patient_id": 42,
    "created_at": "2026-10-04T10:00:00Z",
    "updated_at": "2026-10-04T10:00:00Z",
    "members": [
      {
        "patient_id": 42,
        "first_name": "Maria",
        "last_name": "Santos",
        "relationship_type": "self",
        "joined_at": "2026-10-04T10:00:00Z"
      }
    ]
  }
}
```

**Field visibility:** Member list returns name and relationship only — not PII (email, phone, address). Full patient details require a separate `GET /api/v1/patients/{id}` call with appropriate authorization.

**Errors:** `404 HOUSEHOLD_NOT_FOUND`, `403 TENANT_MEMBERSHIP_REQUIRED`.

---

### 10.10 `PATCH /api/v1/households/{id}`

**Required capability:** `households.manage`
**Subscription:** Blocked in EXPIRED → `403 SUBSCRIPTION_EXPIRED_READ_ONLY`
**Cross-tenant:** `404 HOUSEHOLD_NOT_FOUND`.

**Permitted fields:**
```json
{
  "name": "string, nullable, max:255",
  "primary_contact_patient_id": "integer, nullable, patient in same tenant",
  "billing_guarantor_patient_id": "integer, nullable, patient in same tenant"
}
```

**Processing:** Verify tenant consistency of referenced patient IDs (same invariant as POST).

**Response (200):** Updated household object (same shape as GET response, without members array).

**Errors:** `422 VALIDATION_ERROR`, `403 SUBSCRIPTION_EXPIRED_READ_ONLY`, `404 HOUSEHOLD_NOT_FOUND`.

---

### 10.11 `POST /api/v1/households/{id}/members`

**Required capability:** `households.manage`
**Subscription:** Blocked in EXPIRED → `403 SUBSCRIPTION_EXPIRED_READ_ONLY`
**Cross-tenant:** `404 HOUSEHOLD_NOT_FOUND` if household is cross-tenant.

**Request body:**
```json
{
  "patient_id": "integer, required, must be patient in same tenant",
  "relationship_type": "enum, required — one of: self, spouse_partner, child, parent, sibling, guardian, dependent, grandparent, grandchild, other"
}
```

**Processing:**
1. Verify `household.tenant_id == patient.tenant_id == TenantContext::require()` (three-way invariant).
2. Verify UNIQUE(household_id, patient_id) not violated.
3. If HD-1 (one-household-per-patient) is approved: verify patient not already in another household.

**Response (201):**
```json
{
  "data": {
    "household_id": 5,
    "patient_id": 44,
    "relationship_type": "child",
    "joined_at": "2026-10-04T10:00:00Z"
  }
}
```

**Errors:** `422 VALIDATION_ERROR`, `409 DUPLICATE_MEMBER` (already registered in Section 0.1), `403 SUBSCRIPTION_EXPIRED_READ_ONLY`, `404 HOUSEHOLD_NOT_FOUND`, `404 PATIENT_NOT_FOUND`.

---

### 10.12 `DELETE /api/v1/households/{id}/members/{patient_id}`

**Required capability:** `households.manage`
**Subscription:** Blocked in EXPIRED → `403 SUBSCRIPTION_EXPIRED_READ_ONLY`
**Cross-tenant:** `404 HOUSEHOLD_NOT_FOUND`.

**Processing:**
1. Locate `household_members` row by (household_id, patient_id) within tenant scope.
2. Soft or hard delete (recommended: hard delete — membership is a current-state record, not historical; the audit log captures the removal event).
3. If removed patient was `households.primary_contact_patient_id` or `billing_guarantor_patient_id`, null that FK (or application may require admin to reassign first — (Resolved in Section 14), Section 14, Item 5).
4. Write audit event: `{actor, action='household_member_removed', household_id, patient_id, tenant_id, timestamp}`.

**Response (200):**
```json
{ "message": "Patient removed from household." }
```

**Errors:** `404 HOUSEHOLD_NOT_FOUND`, `404 HOUSEHOLD_MEMBER_NOT_FOUND` (the `(household_id, patient_id)` membership does not exist in the resolved tenant; this is a tenant-scoped query, so it does not reveal whether the patient exists in another context), `403 SUBSCRIPTION_EXPIRED_READ_ONLY`.

All household endpoints enforce tenant scope. A patient may only be added to a household within the same tenant — the three-way invariant is enforced on every write.

---

## 11. SUBSCRIPTION STATE BEHAVIOR MATRIX

| State | `patients.list` (collection) | `patients.view` (individual) | `patients.create` | `patients.edit` | `patients.archive` | Household mutations | Portal linking | Data export |
|---|---|---|---|---|---|---|---|---|
| TRIAL | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| ACTIVE | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| EXPIRING | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| GRACE_PERIOD | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| CANCELLED (within period) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| EXPIRED | ✗ 403 | ✓ (authorized records only) | ✗ 403 | ✗ 403 | ✗ 403 | ✗ 403 | ✗ 403 | ✓ (admin/org_owner only) |

**EXPIRED `patients.list` policy:** `patients.list` is blocked in EXPIRED state because collection/bulk discovery is distinct from individual `patients.view` access. The endpoint MUST return `403 SUBSCRIPTION_EXPIRED_READ_ONLY`. (Locked — Section 14, Item 16.)

**EXPIRED `patients.view` (individual) clarification:** Individual patient access remains permitted in EXPIRED state, subject to normal tenant, branch, role, resource, and field-level authorization. Expiration removes operational/write access; it does not bypass authorization.

---

## 12. DATA EXPORT EXTENSION SPECIFICATION

### 12.1 Admin/Org_Owner Tenant Export (extends Gate 1 `TenantDataExportService`)

**Include:**
```
patients:
  - Plaintext fields: first_name, middle_name, last_name, suffix, dob, gender, address,
                      intake_source, status, chart_number, created_at, updated_at
  - Portal link metadata: user_id (as export identifier), linked indicator
  - EXCLUDE: email_ciphertext, phone_ciphertext, emergency_contact_phone_ciphertext
              (ciphertext without keys is meaningless to the tenant)
  - EXCLUDE: email_lookup_hmac, phone_lookup_hmac (see HMAC export policy below)

patient_branch_assignments: id, patient_id, branch_id, assignment_type, assigned_at
  - Exclude: assigned_by_user_id (internal platform identity)

households: id, name, primary_contact_patient_id, billing_guarantor_patient_id, created_at

household_members: household_id, patient_id, relationship_type, joined_at

patient_portal_invitations: id, patient_id, status, expires_at, claimed_at
  - Exclude: token_hash — including it could enable verification of past tokens

patient_portal_delegations: id, guardian_user_id (as export identifier), dependent_patient_id,
                             scope, status, granted_at, expires_at, revoked_at
  - Note: guardian_user_id and dependent_patient_id are internal platform IDs; they are
    included for data portability / re-import purposes but are not guaranteed to be
    stable across platform migrations. Export format must document this.
```

**HMAC export policy — DEFAULT: EXCLUDE**

`email_lookup_hmac` and `phone_lookup_hmac` are **security-derived internal identifiers**, not customer-readable data. They should NOT be exported by default:
- They are non-reversible, so they do not directly expose the original email/phone.
- However, they are HMAC-derived identifiers that could be used for cross-dataset correlation or linkability attacks.
- Exporting them also exposes the output of the internal key derivation function to a party (the clinic), who should not have visibility into cryptographic derivations.
- They have no operational utility to the clinic outside the Xoftware platform.

**Default:** Do not include `email_lookup_hmac` or `phone_lookup_hmac` in the tenant export.

If a concrete portability requirement exists (e.g., enabling a clinic to migrate to another platform and preserve email-based deduplication), this must be an explicit, separately approved export feature with a defined security review. (Resolved in Section 14) — added as Section 14, Item 18.

**Explicitly exclude (all exports):**
- `email_ciphertext`, `phone_ciphertext`, `emergency_contact_phone_ciphertext`
- `email_lookup_hmac`, `phone_lookup_hmac` (default exclusion per HMAC policy above)
- `patient_portal_invitations.token_hash`
- All encryption key material
- All application secrets, API credentials
- Internal Xoftware security material

### 12.2 Patient Self-Export

A patient may request export of their own record only. This is a distinct, future endpoint (`GET /api/v1/patients/me/export`) and is **out of scope for Gate 2 implementation** — it requires patient-portal authentication flows not yet established. Gate 2 defines the **interface contract**:

```
Authorization: patients.view (own record only) + portal authenticated
Scope: own patient record, own household membership, own delegation records
Excludes: other patients' records, audit metadata of other users, admin-only fields
```

This is deferred to Gate 7 or a dedicated patient-portal gate. (Resolved in Section 14) on when to implement (Section 14, Item 17).

---

## 13. TEST SPECIFICATION MATRIX

### Group A: Tenant Isolation

| Test | Property | Expected |
|---|---|---|
| A-01: TenantB_staff_retrieve_TenantA_patient | Cross-tenant read isolation | 404 PATIENT_NOT_FOUND (not 403) |
| A-02: TenantB_admin_edit_TenantA_patient | Cross-tenant write isolation | 404 PATIENT_NOT_FOUND |
| A-03: HMAC_search_email_cannot_return_cross_tenant | HMAC search scope | Zero results for cross-tenant email HMAC |
| A-04: Cross_tenant_household_membership_rejected | Client supplies cross-tenant patient/household | 404 PATIENT_NOT_FOUND / 404 HOUSEHOLD_NOT_FOUND |
| A-05: Internal_household_tenant_invariant_violation | Post-auth invariant mismatch | 500 INTERNAL_SECURITY_INVARIANT_VIOLATION |
| A-06: Cross_tenant_branch_assignment_rejected | Client supplies cross-tenant branch | 404 PATIENT_NOT_FOUND or 422 VALIDATION_ERROR |
| A-07: Internal_branch_tenant_invariant_violation | Post-auth invariant mismatch | 500 INTERNAL_SECURITY_INVARIANT_VIOLATION |

### Group B: Branch Scoping

| Test | Property | Expected |
|---|---|---|
| B-01: Branch1_staff_cannot_retrieve_Branch2_patient | Branch-scoped visibility | 404 PATIENT_NOT_FOUND |
| B-02: OrgOwner_can_retrieve_any_branch_patient | Org-level visibility | 200 with full patient |
| B-03: Branch_assignment_restricts_list_results | List scoping | List returns only branch-assigned patients for scoped roles |

### Group C: PII Cryptography

| Test | Property | Expected |
|---|---|---|
| C-01: Email_never_stored_plaintext | Ciphertext storage | DB column `email_ciphertext` contains JSON envelope; `email` column absent |
| C-02: Email_HMAC_search_returns_correct_patient | HMAC lookup | Correct patient returned without plaintext in SQL |
| C-03: Phone_HMAC_search_E164_canonical | E.164 normalization with explicit country context | Setup: Tenant/system default country = PH (+63). Input A: `+639171234567`. Input B: `09171234567`. Expected: Both normalize to `+639171234567` and produce the same HMAC. Negative: Local-format number with no explicit/default country context → `422 VALIDATION_ERROR` |
| C-04: HMAC_lookup_scoped_to_tenant | HMAC isolation | Same email HMAC in two tenants returns distinct patient records |
| C-05: Ciphertext_envelope_format_correct | Envelope structure | `{v, alg, kid, nonce, ct, tag}` all present |

### Group D: Authorization & Field Visibility

| Test | Property | Expected |
|---|---|---|
| D-01: Staff_cannot_archive_patient | Capability enforcement | 403 UNAUTHORIZED_PATIENT_ACCESS |
| D-02: Patient_portal_retrieves_only_own_profile | Self-access only | 200 for own; 404 for other patient |
| D-03: Doctor_does_not_receive_admin_only_fields | Field-level auth | `portal_link_status`, `user_id` absent from doctor response |
| D-04: Guardian_cannot_access_contact_fields | Delegation scope | `email`, `phone` absent from guardian-scoped response |

### Group E: Subscription Read-Only Mode

| Test | Property | Expected |
|---|---|---|
| E-01: Expired_blocks_POST_patients | Write blocking | 403 SUBSCRIPTION_EXPIRED_READ_ONLY |
| E-02: Expired_blocks_PATCH_patient | Write blocking | 403 SUBSCRIPTION_EXPIRED_READ_ONLY |
| E-03: Expired_blocks_patient_list | `patients.list` blocked in EXPIRED (locked — Section 14, Item 16) | 403 SUBSCRIPTION_EXPIRED_READ_ONLY |
| E-04: Expired_permits_GET_patient_by_id | `patients.view` individual permitted | 200 |
| E-05: Expired_permits_data_export_request | Export permitted | 200 |

### Group F: Chart Number Integrity

| Test | Property | Expected |
|---|---|---|
| F-01: Concurrent_registrations_no_duplicate_chart | Concurrency safety | Both registrations succeed; distinct chart numbers |
| F-02: PATCH_cannot_change_chart_number | Immutability | 422 CHART_NUMBER_IMMUTABLE |
| F-03: Archived_patient_chart_not_reassigned | Retirement policy | New patient cannot receive a previously assigned chart number |

### Group G: Portal Linking Security

| Test | Property | Expected |
|---|---|---|
| G-01: Invitation_token_single_use | Replay prevention | Second claim attempt → 422 INVALID_OR_EXPIRED_TOKEN |
| G-02: Expired_invitation_rejected | Expiry enforcement | Past `expires_at` → 422 INVALID_OR_EXPIRED_TOKEN |
| G-03: Linking_fails_verification_mismatch | Secondary verification | Email mismatch → 422 VERIFICATION_FAILED |
| G-04: Unlink_produces_audit_record | Audit trail | Audit log entry with previous `user_id` present |
| G-05: Same_user_multiclinic_records_isolated | Multi-clinic isolation | Portal user's Clinic A record invisible in Clinic B tenant context |
| G-06: Duplicate_link_same_tenant_rejected | UNIQUE(tenant_id, user_id) | 409 PATIENT_ALREADY_LINKED |
| G-07: Unlink_auto_revokes_delegations | Auto-revoke | `patient_portal_delegations` status updated to `revoked` on unlink |

---

## 14. HUMAN APPROVAL DECISIONS (RESOLVED)

The following 19 decisions were identified during architectural specification and explicitly approved by the human architect on 2026-10-04. These are now **mandatory invariants** for implementation.

| # | Decision Topic | Approved Decision |
|---|---|---|
| **1** | Patient names | **Plaintext with mitigations** (DB encryption, audit logging, prefix-only search). |
| **2** | Address encryption | **Plaintext** (Confidential tier, relying on at-rest DB encryption). |
| **3** | Multi-branch patient assignment | **One primary + multiple secondary branches** via `patient_branch_assignments`. |
| **4** | Branch-less patient visibility | **admin/org_owner only**. Doctors/staff remain branch-scoped. |
| **5** | Primary contact on archival/death | **FK SET NULL; requires manual reassignment**. No automatic promotion. |
| **6** | Guardian delegation scope | **`read_profile`, `read_appointments`, `read_billing` only**. No clinical access. |
| **7** | Archived chart number reuse | **Retired, never reused**. |
| **8** | Cross-branch visibility | **Fixed fail-closed**. Not per-clinic configurable. |
| **9** | Guardian access to contact fields | **NOT exposed**. Guardian cannot see email/phone/address/emergency contacts. |
| **10** | Patient self-edit field scope | **Restricted**. Only email, phone, address, and emergency contacts. |
| **11** | Archived patient restoration | **Admin/org_owner may restore**, with explicit controlled policy/audit. |
| **12** | Deceased patient editing | **Admin/org_owner may edit non-clinical fields**. |
| **13** | Portal invitation expiry | **72 hours**. |
| **14** | Secondary verification | **Email HMAC match required**. |
| **15** | Guardian delegations on unlink | **Auto-revoke all active delegations** on portal unlink (transactionally). |
| **16** | `patients.list` in EXPIRED state | **Blocked** (`403 SUBSCRIPTION_EXPIRED_READ_ONLY`). |
| **17** | Patient self-export endpoint | **Deferred beyond Gate 2**. |
| **18** | Export of HMACs (email/phone) | **Excluded**. |
| **19** | Chart number sequence | **Option A: Global per-tenant sequence**. Year is informational, not reset boundary. |

### ADR-1: Gate 0 Clinical Schema Inconsistencies (Cross-Gate Dependencies)

**ADR-01:** `patient_visits` schema (Gate 0) stores `chief_complaint`, `objective_findings`, `assessment`, `plan_notes`, `clinical_summary`, `vital_signs` as `TEXT/JSON`. Gate 0 cryptography architecture requires AES-256-GCM for highly sensitive PHI. This is a contradiction.

**Gate 2 position:** Gate 2 defines only a stable FK from future `patient_visits.patient_id → patients.id`. No clinical fields are implemented. Gate 4 (Visits) must resolve the encryption contradiction before those fields are created.

**ADR-02:** `medical_records.metrics` is described in Gate 0 as "non-clinical structured metrics — consider encryption." Vital signs (BP, BMI, temperature) are classified as Highly Sensitive PHI under Gate 0's own framework. The "consider encryption" language is an inconsistency.

**Gate 2 position:** Gate 2 defines only a stable FK from future `medical_records.patient_id → patients.id`. Gate 5 (Clinical Records) must treat `metrics` containing vital signs as Highly Sensitive and apply AES-256-GCM accordingly.

**Both ADRs are recorded here for Gate 4/5 review. Gate 2 does not resolve, fix, or work around them.**

---

*End of Gate 2 Architecture Document — LOCKED (v6).*
*Status: LOCKED — Human Approval Granted on 2026-10-04.*
*Gate 2 implementation by Gemini 3.8 Flash is now authorized. Gemini must implement exactly as specified and must not reinterpret, redesign, or resolve decisions differently.*

---

### Correction Pass v5 — Change Log

| Correction | Change Made |
|---|---|
| C5-01 | Fixed contradictory gap-tolerant / rollback definition in Section 4.1 to correctly reflect the transactional nature. |
| C5-02 | Group C test C-03 now explicitly uses PH (+63) country context for phone normalization testing, with negative test for no context. |
| C5-03 | Cleaned up the footer and change log wording, correctly versioning v4 and v5 changes. |
| C5-04 | Removed the stale "add DUPLICATE_MEMBER to registry" instruction in Section 10.11 as it is already registered in Section 0.1. |

---

### Correction Pass v4 — Change Log

| Correction | Change Made |
|---|---|
| C4-01 | Fixed chart-sequence transaction semantics (rollback does not consume number). |
| C4-02 | Corrected `ON DELETE SET NULL` vs soft-delete behavior for `patients.user_id`. |
| C4-03 | Added tenant-consistency invariants for `patient_portal_invitations` and `patient_portal_delegations`. |
| C4-04 | Normalized Group A tests to use canonical API errors rather than `Exception`. |
| C4-05 | Clarified name-search logging mitigation. |
| C4-06 | Made phone normalization deterministic with explicit country context. |

---

### Correction Pass v3 — Change Log

| Correction | Change Made |
|---|---|
| C3-01 | `patients.view` (individual record) and `patients.list` (collection/bulk discovery) split into distinct capabilities. All of Section 6.1, 10.1, 11 subscription matrix, 13 E-03, and Section 14 Item 16 now consistently reference `patients.list` for collection access. `patients.list` in EXPIRED state is locked as blocked (Section 14, Item 16, approved 2026-10-04). Individual `patients.view` is always permitted in EXPIRED. |
| C3-02 | Tenant-consistency invariant error semantics normalized across all three table groups. Two scenarios defined: (A) client-supplied cross-tenant resource → tenant-scoped lookup fails → 404 oracle-avoidance response; (B) internal invariant violation post-auth → transaction rollback → 500 INTERNAL_SECURITY_INVARIANT_VIOLATION + security alert. RuntimeException used only internally, never as the API-level contract. 500 code added to canonical error registry (Section 0.1). |
| C3-03 | `404 HOUSEHOLD_MEMBER_NOT_FOUND` added to canonical error registry (Section 0.1) and used in `DELETE /households/{id}/members/{patient_id}`. Oracle-avoidance rationale documented: membership lookup is tenant-scoped, so the response does not reveal cross-tenant patient existence. |
| C3-04 | Index wording corrected in Section 5.3: "All tenant-scoped search indexes carry tenant_id as the leftmost prefix." Note added explaining `idx_patients_deleted_at` is a global maintenance index, not a tenant-scoped search index, and the rule does not apply to it. |
| C3-05 | Chart number year semantics explicitly stated in Section 4.5: Option A (global per-tenant sequence, year is informational, current DDL correct) vs Option B (year-partitioned, requires DDL change). (Resolved in Section 14) added as Section 14, Item 19. |
| C3-06 | `patient_portal.delegated_view` scope clarification added in Section 6.1.1: narrowly scoped exception to tenant membership; grants no general tenant access, list access, write capabilities, or administrative access. |

### Correction Pass v2 — Change Log

| Correction | Change Made |
|---|---|
| C-01 | `patient_branch_assignments` DDL replaced broken `UNIQUE(patient_id, assignment_type)` with MySQL 8 generated-column approach: `primary_flag TINYINT GENERATED AS (IF(assignment_type='primary',1,NULL))` + `UNIQUE(patient_id, primary_flag)`. Correctly implements 0..1 primary + 0..N secondary. |
| C-02 | Tenant-consistency invariants defined for all three table groups: `patient_branch_assignments` ↔ patients ↔ branches; `households` ↔ patients (primary_contact, guarantor); `household_members` ↔ households ↔ patients. Transactional enforcement contract and fail-closed behavior specified. |
| C-03 | All 6 household endpoints (GET list, POST, GET detail, PATCH, POST member, DELETE member) now have complete request, response, error codes, field visibility, cross-tenant isolation, and subscription behavior contracts. `409 DUPLICATE_MEMBER` added to error registry. |
| C-04 | Canonical Gate 2 error-code registry created as Section 0.1. All codes — including new ones (`CHART_NUMBER_IMMUTABLE`, `INVALID_OR_EXPIRED_TOKEN`, `VERIFICATION_FAILED`, `INVALID_STATUS_TRANSITION`) — now formally registered with HTTP status, meaning, when-emitted, and oracle-avoidance notes. |
| C-05 | Guardian `patient_portal.delegated_view` formalized as a distinct capability path through the 7-factor engine (Section 6.1.1). Not a bypass — the CapabilityResolver queries `patient_portal_delegations` as Factor 4+5. GET patient endpoint checks this path only after `patients.view` fails, returns 404 if neither passes. |
| C-06 | "Irresolvable architectural contradiction" language removed from name-search footnote. Replaced with accurate tradeoff: plaintext vs. privacy-preserving search infrastructure are both implementable; the choice is a privacy policy decision. |
| C-07 | Field classification matrix corrected: name fields now read "Prefix LIKE only — no blind-index columns" instead of "LIKE prefix + blind index tokens." Architecture is plaintext LIKE prefix only with no blind-index implementation. |
| C-08 | Export treatment of `email_lookup_hmac`/`phone_lookup_hmac` corrected: default is now EXCLUDE. Rationale: they are security-derived identifiers, not customer data; non-reversibility is not sufficient justification for export. Section 14, Item 18 added for explicit approval if portability use-case exists. |
| C-09 | All 17 original (Resolved in Section 14) decisions preserved. Item 18 added for HMAC export decision. |
| C-10 | ADR-01 and ADR-02 preserved exactly as cross-gate dependencies, unchanged. |
| Log addition | Prepared-statement log-protection claim corrected to deployment-level requirement for both HMAC search and name search sections — cannot rely on MySQL placeholder behavior alone. |


### Correction Pass v6 — Stack Correction

| Correction | Change Made |
|---|---|
| C6-01 | Confirmed MySQL 8.4 / InnoDB as the canonical Xoftware Clinic database engine. |
| C6-02 | Confirmed XAMPP as the local development environment providing Apache + PHP + MySQL. |
| C6-03 | Corrected frontend stack from Vue 3 to React. |
| C6-04 | Explicitly prohibited SQLite as the Gate 2 implementation database. |
