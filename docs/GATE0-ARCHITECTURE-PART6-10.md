# XOFTWARE ECOSYSTEM — GATE 0 ARCHITECTURE PACKAGE
## Parts 6–10: Identity/Auth | Authorization | Tenant/Branch | Database | API

---

# PART 6 — IDENTITY / AUTHENTICATION ARCHITECTURE

## 6.1 Authentication Flow

```
[Browser/App]
     |
     | (1) Navigate to Xoftware Clinic
     v
[Xoftware Clinic]
     |
     | (2) No active session -> redirect to Xoftware X OIDC
     v
[Xoftware X — OIDC Provider]
     |
     | (3) User authenticates (password + MFA)
     | (4) Authorization Code issued
     v
[Xoftware Clinic]
     |
     | (5) Exchange code for tokens (PKCE)
     | (6) Validate ID token (issuer, audience, signature, expiry, nonce)
     | (7) Extract issuer + subject (stable external identity)
     | (8) Find or create local user mapping
     | (9) Verify tenant membership
     | (10) Create server-side session
     v
[User is authenticated, session established]
```

## 6.2 External Identity Mapping

Stable external identity: issuer + subject (UNIQUE constraint).

```sql
CREATE TABLE external_identities (
    id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id     BIGINT UNSIGNED NOT NULL,
    issuer      VARCHAR(255) NOT NULL,   -- Xoftware X OIDC issuer URL
    subject     VARCHAR(255) NOT NULL,   -- Xoftware X user ID (sub claim)
    linked_at   DATETIME NOT NULL,
    UNIQUE KEY uq_issuer_subject (issuer, subject),
    FOREIGN KEY (user_id) REFERENCES users(id)
);
```

IMPORTANT: Do NOT use email as the permanent identity key.
Users may change email address. The issuer+subject pair is the stable external identity.
A single Xoftware X identity maps to exactly ONE local user.

## 6.3 OIDC Token Validation Requirements

Every ID token and access token MUST be validated for ALL of the following:

| Check | Requirement |
|---|---|
| Signature | Valid against JWKS endpoint |
| Issuer (iss) | Exact match to configured Xoftware X issuer |
| Audience (aud) | Contains this Clinic's client_id |
| Expiry (exp) | Not expired (<=30s clock skew tolerance) |
| Not Before (nbf) | Token active |
| Nonce | Matches session-stored nonce (authorization code flow) |
| PKCE | Code verifier validated |
| State | Anti-CSRF state parameter validated |
| Algorithm | Only RS256 or ES256; NEVER none or HS256 with untrusted key |
| Redirect URI | Exact match to registered redirect URI |

## 6.4 Session Security

```
Session driver:     database or Redis (not file on shared hosting)
Session lifetime:   8 hours (configurable per tenant setting)
Session cookie:     Secure=true, HttpOnly=true, SameSite=Lax
Session rotation:   On every authentication (session_regenerate)
Session invalidation: On logout, MFA change, security event, password reset
Absolute timeout:   24 hours regardless of activity
```

## 6.5 MFA Architecture

| Factor | Phase |
|---|---|
| TOTP (Authenticator app) | Phase 1 |
| Recovery codes | Phase 1 |
| WebAuthn / Passkeys | Phase 2 |
| SMS OTP | Phase 3 (rate limited, SIM swap risk documented) |

Recovery codes MUST be:
- One-time use only
- Stored as Argon2id hashes (NOT plaintext)
- Invalidated after use
- Not a backdoor to bypass MFA

## 6.6 Duplicate Identity Prevention

```
Application layer:
    1. Validate external identity does not exist

Database layer (HARD INVARIANT):
    UNIQUE KEY (issuer, subject) on external_identities
    UNIQUE KEY (email_lookup_hmac) on users

Transaction pattern:
    BEGIN TRANSACTION
    -> Check existence
    -> INSERT with duplicate key constraint
    -> On duplicate key: return existing user (no error, idempotent)
    COMMIT

Concurrent test requirement:
    20 simultaneous registration requests with same external identity
    Expected result: exactly 1 user created, 19 receive existing user response
    Database constraint is the FINAL, authoritative enforcement
```

## 6.7 Local User Structure

```
users table:
    id                    BIGINT UNSIGNED PK
    email_ciphertext      TEXT NULL          (AES-256-GCM encrypted)
    email_lookup_hmac     VARCHAR(64) NULL   (HMAC-SHA256 for search)
    phone_ciphertext      TEXT NULL
    phone_lookup_hmac     VARCHAR(64) NULL
    first_name            VARCHAR(100)
    last_name             VARCHAR(100)
    ...
    created_at, updated_at

external_identities table:
    user_id + issuer + subject (UNIQUE)

tenant_memberships table:
    user_id + tenant_id + role + status (UNIQUE on user_id+tenant_id)

branch_memberships table:
    user_id + tenant_id + branch_id + role (UNIQUE on user_id+tenant_id+branch_id)
```

---

# PART 7 — AUTHORIZATION ARCHITECTURE

## 7.1 Authorization Layers (5-Tier)

```
Tier 1: Authentication   WHO ARE YOU?
    v  verified
Tier 2: Tenant Membership   ARE YOU IN THIS CLINIC?
    v  verified
Tier 3: Branch Membership   ARE YOU IN THIS BRANCH?
    v  verified
Tier 4: Role/Permission   WHAT CAN YOU DO?
    v  verified
Tier 5: Resource Authorization   CAN YOU ACCESS THIS SPECIFIC RECORD?
    v  verified
Access Granted
```

FAIL CLOSED: On any unknown or unverifiable state, DENY.

## 7.2 Laravel Policy Architecture

Each domain MUST have a corresponding Laravel Policy class:

| Domain | Policy Class |
|---|---|
| Patients | PatientPolicy |
| Appointments | AppointmentPolicy |
| Visits | VisitPolicy |
| ClinicalRecords | ClinicalRecordPolicy |
| Treatment | TreatmentPolicy |
| Billing | BillingPolicy |
| Invoices | InvoicePolicy |
| Packages | PackagePolicy |
| Documents | DocumentPolicy |
| Queue | QueuePolicy |
| Reports | ReportPolicy |
| Settings | SettingsPolicy |
| Users | UserPolicy |

Every Policy method MUST:
1. Verify caller is authenticated
2. Verify caller's tenant matches resource's tenant
3. Verify caller's branch access for branch-scoped resources
4. Verify role/permission for the specific action
5. Return false (deny) on any unknown state — FAIL CLOSED

## 7.3 Eloquent TenantScope (Global Scope)

A TenantScope global scope MUST be applied to all tenant-scoped Eloquent models.

```php
class TenantScope implements Scope
{
    public function apply(Builder $builder, Model $model): void
    {
        $tenantId = TenantContext::require()->getTenantId();
        $builder->where($model->getTable() . '.tenant_id', $tenantId);
    }
}
```

This means: developers CANNOT forget to add WHERE tenant_id = ? because it is added automatically.
The TenantScope is the PRIMARY defense against cross-tenant data leakage.

## 7.4 Secure Resource Resolution Pattern

```php
// WRONG — BOLA / IDOR vulnerability
public function show(int $id): JsonResponse
{
    return Patient::findOrFail($id);  // Any patient ID globally works
}

// RIGHT — Secure resolution
public function show(TenantContext $ctx, int $id): JsonResponse
{
    $patient = Patient::withinTenant($ctx)->findOrFail($id);
    // TenantScope auto-adds: WHERE tenant_id = :ctx_tenant_id AND id = :id
    $this->authorize('view', $patient);  // Policy check
    return PatientResource::make($patient);
}
```

## 7.5 Permission Matrix (Initial Baseline — Requires Human Review)

| Action | patient | staff | doctor | admin | org_owner |
|---|---|---|---|---|---|
| View own profile | YES | YES | YES | YES | — |
| View patient list | — | YES | YES | YES | YES |
| Create patient | — | YES | YES | YES | YES |
| Edit patient info | — | YES | YES | YES | YES |
| View own appointments | YES | — | — | — | — |
| Create appointment (patient portal) | YES | — | — | — | — |
| Create appointment | — | YES | YES | YES | — |
| View queue | — | YES | YES | YES | — |
| Manage queue | — | YES | YES | YES | — |
| Open visit | — | — | YES | — | — |
| Complete visit | — | — | YES | — | — |
| Write clinical records | — | — | YES | — | — |
| Read clinical records | YES (own) | YES (limited) | YES | YES | — |
| Write billing | — | YES | YES | YES | — |
| View billing | YES (own) | YES | YES | YES | YES |
| Process payment | — | YES | YES | YES | — |
| Void invoice | — | YES | YES | YES | YES |
| Manage services | — | — | — | YES | YES |
| Manage settings | — | — | — | YES | YES |
| View reports | — | YES | YES | YES | YES |
| Manage users | — | — | — | YES | YES |
| Manage branches | — | — | — | — | YES |

NOTE: This matrix is an initial baseline from legacy analysis. Requires formal human review and approval before being encoded into Policies.

---

# PART 8 — TENANT / BRANCH ARCHITECTURE

## 8.1 Tenant Model

```
Xoftware
│
├── Xoftware X (Platform Identity / Billing / Organizations)
│
├── Xoftware Clinic (ONE SaaS PRODUCT)
│    ├── Tenant A (Independent Clinic Business)
│    │    ├── Branch 1
│    │    └── Branch 2
│    │
│    ├── Tenant B (Another Independent Clinic Business)
│    │    └── Branch 1
│    │
│    ├── Tenant C (Another Independent Clinic Business)
│    │    ├── Branch 1
│    │    ├── Branch 2
│    │    └── Branch 3
│    │
│    └── ... thousands of tenants
│
├── Xoftware School (Future SaaS Product)
└── Xoftware Gym (Future SaaS Product)
```

A **Tenant** represents a completely independent clinic business/customer running on the Xoftware Clinic SaaS platform. Tenant A is strictly isolated from Tenant B.
A **Branch** represents an optional physical or operational location belonging *within* a specific Tenant.

## 8.2 Tenant Lifecycle vs Subscription Lifecycle

The architecture explicitly separates the physical state of the Tenant from its commercial Subscription state. A tenant still exists even when its subscription expires.

### Tenant Lifecycle (Physical State)
- `provisioning`: Being set up
- `active`: Normal operational status
- `suspended`: Administratively blocked (e.g., AUP violation)
- `archived`: Retained for legal reasons, deeply read-only
- `closed`: Permanently shut down

### Subscription Lifecycle (Commercial State)
- `trial`: Trial period
- `active`: Paid and current
- `expiring`: Imminent expiration warning
- `grace_period`: Post-expiration grace
- `expired`: Subscription elapsed (READ-ONLY mode)
- `cancelled`: Manually terminated

### Subscription Access Matrix

| Subscription state | Login | Read | Write | Export | Premium features |
|---|---|---|---|---|---|
| Trial | ✓ | ✓ | ✓ | ✓ | Based on trial |
| Active | ✓ | ✓ | ✓ | ✓ | Based on entitlements |
| Expiring | ✓ | ✓ | ✓ | ✓ | Based on entitlements |
| Grace period | ✓ | ✓ | **✓ (Full Access)** | ✓ | Based on entitlements |
| Expired | ✓ | ✓ | **NO** | ✓ | **NO** |
| Cancelled but active-until date | ✓ | ✓ | ✓ | ✓ | Until effective expiration |
| Suspended | ✓/policy | Policy | **NO** | ✓ | **NO** |
| Archived | ✓/restricted| ✓ | **NO** | ✓ | **NO** |
| Closed | Restricted | Restricted | **NO** | Legal/admin process | **NO** |

**Resolved Subscription Behaviors:**
1. **Grace Period**: During the grace period, the tenant retains **Full Operational Access** to avoid abruptly halting business operations during payment collection.
2. **Expired State & Patient Portal**: When a tenant is expired, patient portal access drops to **Read-Only Mode**. Patients may log in to view historical records, index cards, and billing, but cannot book new appointments or send new messages to the clinic. An expired tenant is operationally locked, but tenant-scoped data export remains available to authorized Tenant Admins/Owners.

## 8.3 Tenant Context Resolution (ONLY valid sources)

```
[Request arrives]
     |
[Resolve tenant from ONLY ONE of]:
    1. Authenticated session -> user's tenant membership (verified in DB)
    2. Subdomain (e.g., clinic-a.xoftware.com) -> slug lookup in DB
    3. Custom domain (e.g., dentalclinic.ph) -> custom_domain lookup in DB
    4. NOT from ?tenant_id=, NOT from POST body, NOT from X-Tenant-Id header
     |
[Verify membership]:
    user_id + tenant_id -> tenant_memberships WHERE status = 'active'
     |
[Build TenantContext (immutable per request)]:
    tenantId, tenantSlug, tenantName, status, userId, role, timezone, currency
     |
[All downstream queries automatically scoped via TenantScope]
```

## 8.4 Branch Context Resolution

```
[TenantContext established]
     |
[Resolve branch from ONLY ONE of]:
    1. User's branch assignment (branch_memberships)
    2. Request header (X-Branch-Id) -> VALIDATED against user's allowed branches
    3. NEVER from unvalidated client input
     |
[Verify branch belongs to tenant]:
    SELECT * FROM branches WHERE id = :branch_id AND tenant_id = :tenant_id
     |
[Verify user membership in branch]:
    branch_memberships WHERE user_id = :user AND branch_id = :branch AND tenant_id = :tenant
     |
[Build BranchContext (immutable per request)]:
    branchId, tenantId, branchName, status, userId, role, isOrgAdminBypass
     |
[Branch-scoped queries additionally filtered by branch_id]
```

## 8.5 Cross-Tenant Attack Prevention

```
THESE INPUTS MUST BE IGNORED AND NEVER USED TO RESOLVE TENANT:
    ?tenant_id=2
    POST: { "tenant_id": 2 }
    X-Tenant-Id: 2
    localStorage["tenant_id"] = 2
    JSON: { "clinic": 2 }

THE ONLY VALID TENANT SOURCE:
    1. Authenticated user's verified membership in the database
    2. Subdomain/domain-to-tenant mapping verified in the database
```

## 8.6 Cross-Branch Attack Prevention

```
THESE INPUTS MUST BE IGNORED:
    ?branch_id=2
    POST: { "branch_id": 2 }

Branch access is derived from authenticated user's branch_memberships record only.
Admins with multi-branch access have explicit branch_memberships entries for each branch.
Org admins may have an isOrgAdminBypass flag to access all branches within their tenant.
```

## 8.7 Database Table Isolation Level

| Table | tenant_id | branch_id | Isolation Level |
|---|---|---|---|
| users | No | No | System-global (membership controls access) |
| tenants | No | No | Platform-global |
| branches | YES | — | Tenant-level |
| tenant_memberships | YES | No | Tenant-level |
| branch_memberships | YES | YES | Tenant+Branch-level |
| patients | YES | No | Tenant-level (branch_patients for branch scope) |
| branch_patients | YES | YES | Tenant+Branch-level |
| appointments | YES | YES | Tenant+Branch-level |
| queue_tickets | YES | YES | Tenant+Branch-level |
| patient_visits | YES | YES | Tenant+Branch-level |
| medical_records | YES | No | Tenant-level |
| treatment_cards | YES | No | Tenant-level |
| invoices | YES | YES | Tenant+Branch-level |
| services | YES | No | Tenant-level |
| packages | YES | No | Tenant-level |
| audit_logs | YES (nullable) | YES (nullable) | Tenant-level, immutable |

---

# PART 9 — DATABASE ARCHITECTURE

## 9.1 Database Standards

| Standard | Requirement |
|---|---|
| Engine | MySQL 8.4, InnoDB |
| Charset | utf8mb4 |
| Collation | utf8mb4_unicode_ci |
| SQL mode | STRICT_TRANS_TABLES, NO_ENGINE_SUBSTITUTION, NO_ZERO_DATE |
| Foreign keys | Enforced (ON DELETE RESTRICT by default) |
| Transactions | All multi-table writes |
| Unique constraints | On ALL business uniqueness invariants |

## 9.2 Core Table Conceptual Designs

### tenants
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
name VARCHAR(255) NOT NULL,
slug VARCHAR(100) NOT NULL UNIQUE,
status ENUM('active','suspended','archived','closed') NOT NULL DEFAULT 'active',
custom_domain VARCHAR(255) NULL,
timezone VARCHAR(100) NOT NULL DEFAULT 'Asia/Manila',
currency CHAR(3) NOT NULL DEFAULT 'PHP',
xoftware_org_id VARCHAR(255) NULL,   -- Link to Xoftware X organization
-- NOTE: Subscription state (plan, status, expires_at) MUST NOT be stored here.
-- It must be modeled as a separate domain (e.g. tenant_subscriptions).
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL
```

### branches
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
name VARCHAR(255) NOT NULL,
slug VARCHAR(100) NOT NULL,
status ENUM('active','inactive','closed') NOT NULL DEFAULT 'active',
address TEXT NULL,
phone VARCHAR(50) NULL,
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL,
UNIQUE KEY (tenant_id, slug)
```

### users
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
first_name VARCHAR(100) NOT NULL,
middle_name VARCHAR(100) NULL,
last_name VARCHAR(100) NOT NULL,
suffix VARCHAR(30) NULL,
email_ciphertext TEXT NULL,            -- AES-256-GCM encrypted
email_lookup_hmac VARCHAR(64) NULL,    -- HMAC-SHA256 for search; UNIQUE
phone_ciphertext TEXT NULL,
phone_lookup_hmac VARCHAR(64) NULL,
role ENUM('admin','doctor','staff','patient','system') NOT NULL,
status ENUM('active','inactive','suspended','deleted') NOT NULL DEFAULT 'active',
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL,
deleted_at DATETIME NULL,
UNIQUE KEY (email_lookup_hmac)         -- prevents duplicate email registration
```

### external_identities
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
user_id BIGINT UNSIGNED NOT NULL FK -> users(id),
issuer VARCHAR(255) NOT NULL,
subject VARCHAR(255) NOT NULL,
linked_at DATETIME NOT NULL,
UNIQUE KEY (issuer, subject)
```

### tenant_memberships
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
user_id BIGINT UNSIGNED NOT NULL FK -> users(id),
role ENUM('org_owner','admin','branch_admin','doctor','staff','patient') NOT NULL,
status ENUM('active','inactive','suspended','on_leave') NOT NULL DEFAULT 'active',
joined_at DATETIME NOT NULL,
UNIQUE KEY (tenant_id, user_id)
```

### branch_memberships
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
branch_id BIGINT UNSIGNED NOT NULL FK -> branches(id),
user_id BIGINT UNSIGNED NOT NULL FK -> users(id),
role ENUM('branch_admin','doctor','staff') NOT NULL,
status ENUM('active','inactive') NOT NULL DEFAULT 'active',
UNIQUE KEY (tenant_id, branch_id, user_id)
```

### patients
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
user_id BIGINT UNSIGNED NULL FK -> users(id),   -- nullable: patient may not have portal
chart_number VARCHAR(50) NOT NULL,               -- UNIQUE per tenant
first_name VARCHAR(100) NOT NULL,
middle_name VARCHAR(100) NULL,
last_name VARCHAR(100) NOT NULL,
suffix VARCHAR(30) NULL,
email_ciphertext TEXT NULL,
email_lookup_hmac VARCHAR(64) NULL,
phone_ciphertext TEXT NULL,
phone_lookup_hmac VARCHAR(64) NULL,
dob DATE NULL,
gender ENUM('male','female','other','prefer_not_to_say') NULL,
address TEXT NULL,
intake_source ENUM('walk_in','referral','online_booking','repeat','other') NULL,
status ENUM('active','inactive','deceased','archived') NOT NULL DEFAULT 'active',
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL,
deleted_at DATETIME NULL,
UNIQUE KEY (tenant_id, chart_number),
INDEX (tenant_id, email_lookup_hmac),
INDEX (tenant_id, phone_lookup_hmac)
```

### appointments
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
branch_id BIGINT UNSIGNED NOT NULL FK -> branches(id),
patient_id BIGINT UNSIGNED NOT NULL FK -> patients(id),
doctor_id BIGINT UNSIGNED NOT NULL FK -> users(id),
scheduling_type ENUM('timed','open_time') NOT NULL DEFAULT 'timed',
appointment_day DATE NOT NULL,
scheduled_start_at DATETIME NULL,
scheduled_end_at DATETIME NULL,
purpose VARCHAR(500) NULL,
status ENUM('pending','confirmed','cancelled','completed','no_show','rescheduled') NOT NULL DEFAULT 'pending',
confirmation_token_hash VARCHAR(64) NULL,
confirmation_expires_at DATETIME NULL,
notes TEXT NULL,
created_by_user_id BIGINT UNSIGNED NULL FK -> users(id),
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL,
deleted_at DATETIME NULL,
INDEX (tenant_id, branch_id, appointment_day),
INDEX (tenant_id, patient_id),
INDEX (tenant_id, doctor_id)
```

### queue_tickets
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
branch_id BIGINT UNSIGNED NOT NULL FK -> branches(id),
doctor_id BIGINT UNSIGNED NOT NULL FK -> users(id),
scheduled_doctor_id BIGINT UNSIGNED NULL FK -> users(id),
patient_id BIGINT UNSIGNED NOT NULL FK -> patients(id),
appointment_id BIGINT UNSIGNED NULL FK -> appointments(id),
queue_date DATE NOT NULL,
queue_number INT UNSIGNED NOT NULL,
queue_code VARCHAR(20) NOT NULL,
is_walk_in TINYINT(1) NOT NULL DEFAULT 0,
queue_type ENUM('regular','priority','emergency') NOT NULL DEFAULT 'regular',
status ENUM('pending','waiting','current','done','cancelled','no_show') NOT NULL DEFAULT 'pending',
started_at DATETIME NULL,
completed_time DATETIME NULL,
visit_id BIGINT UNSIGNED NULL FK -> patient_visits(id),
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL,
UNIQUE KEY (tenant_id, branch_id, doctor_id, queue_date, queue_number)
```

### patient_visits
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
branch_id BIGINT UNSIGNED NOT NULL FK -> branches(id),
patient_id BIGINT UNSIGNED NOT NULL FK -> patients(id),
doctor_id BIGINT UNSIGNED NOT NULL FK -> users(id),
treating_doctor_id BIGINT UNSIGNED NULL FK -> users(id),
appointment_id BIGINT UNSIGNED NULL FK -> appointments(id),
queue_id BIGINT UNSIGNED NULL FK -> queue_tickets(id),
status ENUM('open','completed','reverted') NOT NULL DEFAULT 'open',
chief_complaint TEXT NULL,
objective_findings TEXT NULL,
assessment TEXT NULL,
plan_notes TEXT NULL,
clinical_summary TEXT NULL,
vital_signs JSON NULL,
completed_at DATETIME NULL,
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL
```

### medical_records
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
patient_id BIGINT UNSIGNED NOT NULL FK -> patients(id),
doctor_id BIGINT UNSIGNED NOT NULL FK -> users(id),
visit_id BIGINT UNSIGNED NULL FK -> patient_visits(id),
diagnosis_ciphertext TEXT NULL,         -- AES-256-GCM encrypted PHI
treatment_ciphertext TEXT NULL,         -- AES-256-GCM encrypted PHI
notes_ciphertext TEXT NULL,             -- AES-256-GCM encrypted PHI
metrics JSON NULL,                      -- Non-clinical structured metrics (BP, BMI); consider encryption
record_date DATE NOT NULL,
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL
```

### invoices
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
branch_id BIGINT UNSIGNED NOT NULL FK -> branches(id),
patient_id BIGINT UNSIGNED NOT NULL FK -> patients(id),
doctor_id BIGINT UNSIGNED NULL FK -> users(id),
visit_id BIGINT UNSIGNED NULL FK -> patient_visits(id),
invoice_number VARCHAR(50) NOT NULL,    -- UNIQUE per tenant
invoice_status ENUM('draft','ready','void') NOT NULL DEFAULT 'draft',
payment_status ENUM('unpaid','partial','paid','refunded') NOT NULL DEFAULT 'unpaid',
subtotal DECIMAL(12,2) NOT NULL DEFAULT 0.00,
discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
total DECIMAL(12,2) NOT NULL DEFAULT 0.00,
source_type ENUM('clinical','package','standalone') NOT NULL DEFAULT 'clinical',
created_by_user_id BIGINT UNSIGNED NULL FK -> users(id),
finalized_at DATETIME NULL,
voided_at DATETIME NULL,
created_at DATETIME NOT NULL,
updated_at DATETIME NOT NULL,
UNIQUE KEY (tenant_id, invoice_number),
INDEX (tenant_id, branch_id, payment_status),
INDEX (tenant_id, patient_id)
```

### payment_transactions
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NOT NULL FK -> tenants(id),
invoice_id BIGINT UNSIGNED NOT NULL FK -> invoices(id),
action ENUM('payment','void','refund','adjustment') NOT NULL,
amount DECIMAL(12,2) NOT NULL,
previous_payment_status VARCHAR(30) NOT NULL,
new_payment_status VARCHAR(30) NOT NULL,
recorded_by_user_id BIGINT UNSIGNED NULL FK -> users(id),
recorded_at DATETIME NOT NULL,
reason TEXT NULL,
created_at DATETIME NOT NULL
-- NO updated_at: payment transactions are IMMUTABLE
```

### audit_logs
```sql
id BIGINT UNSIGNED AUTO_INCREMENT PK,
tenant_id BIGINT UNSIGNED NULL,
branch_id BIGINT UNSIGNED NULL,
user_id BIGINT UNSIGNED NULL,
action VARCHAR(100) NOT NULL,
entity_type VARCHAR(100) NULL,
entity_id BIGINT NULL,
old_value JSON NULL,       -- NEVER log sensitive data (ciphertext, passwords, tokens)
new_value JSON NULL,       -- NEVER log sensitive data
ip_address VARCHAR(45) NULL,
user_agent VARCHAR(255) NULL,
request_id VARCHAR(100) NULL,
created_at DATETIME NOT NULL,
-- NO updated_at: APPEND-ONLY, IMMUTABLE
INDEX (tenant_id, created_at),
INDEX (user_id, created_at),
INDEX (entity_type, entity_id)
```

WARNING: Audit logs are APPEND-ONLY. No soft-delete. No hard-delete by application.
REVOKE DELETE privilege on audit_logs from runtime database account.

## 9.3 Database Security Controls

| Requirement | Implementation |
|---|---|
| Runtime DB account | SELECT, INSERT, UPDATE, DELETE only on Clinic DB |
| Migration DB account | Separate credentials with ALTER, CREATE, DROP |
| Read-only reporting account | SELECT only |
| No public exposure | MySQL bound to 127.0.0.1 or private network |
| Encrypted connections | TLS between application and DB |
| Encrypted backups | All backups encrypted at rest |
| Audit table protection | REVOKE DELETE on audit_logs from runtime account |
| Strict SQL mode | STRICT_TRANS_TABLES enforced |

---

# PART 10 — API ARCHITECTURE

## 10.1 API Design Principles

- REST resource-oriented
- Versioned: /api/v1/
- Consistent JSON response envelope
- Consistent error format
- OpenAPI 3.1 specification as contract
- Rate limited per endpoint category
- Idempotency keys for state-changing POST operations
- Pagination for all list endpoints (no unlimited queries)

## 10.2 Response Envelope Standard

Success (list):
```json
{
  "data": [...],
  "meta": { "page": 1, "per_page": 15, "total": 142, "last_page": 10 },
  "links": { "next": "/api/v1/patients?page=2" }
}
```

Success (single):
```json
{ "data": { ... } }
```

Error:
```json
{
  "error": {
    "code": "PATIENT_NOT_FOUND",
    "message": "The requested patient was not found.",
    "request_id": "req_01j..."
  }
}
```

NEVER expose: stack traces, SQL errors, internal paths, tenant IDs, or sensitive field names in error responses.

## 10.3 API Route Structure

Public (unauthenticated, rate limited):
```
POST   /api/v1/public/appointments/availability
POST   /api/v1/public/appointments/book
POST   /api/v1/public/appointments/{token}/confirm
GET    /api/v1/public/queue/status
```

Patient-authenticated:
```
GET    /api/v1/patient/appointments
POST   /api/v1/patient/appointments
PATCH  /api/v1/patient/appointments/{id}/reschedule-request
GET    /api/v1/patient/records
GET    /api/v1/patient/invoices
GET    /api/v1/patient/profile
PATCH  /api/v1/patient/profile
```

Staff/Doctor-authenticated (tenant+branch scoped):
```
Patients:
  GET    /api/v1/patients
  POST   /api/v1/patients
  GET    /api/v1/patients/{id}
  PATCH  /api/v1/patients/{id}

Appointments:
  GET    /api/v1/appointments
  POST   /api/v1/appointments
  GET    /api/v1/appointments/{id}
  PATCH  /api/v1/appointments/{id}
  DELETE /api/v1/appointments/{id}

Queue:
  GET    /api/v1/queue
  POST   /api/v1/queue/check-in
  PATCH  /api/v1/queue/{id}/call
  PATCH  /api/v1/queue/{id}/complete
  PATCH  /api/v1/queue/{id}/cancel

Visits:
  POST   /api/v1/visits
  GET    /api/v1/visits/{id}
  PATCH  /api/v1/visits/{id}/notes
  POST   /api/v1/visits/{id}/complete
  POST   /api/v1/visits/{id}/revert
  POST   /api/v1/visits/{id}/services
  DELETE /api/v1/visits/{id}/services/{service_id}
  POST   /api/v1/visits/{id}/attachments
  GET    /api/v1/visits/{id}/attachments/{attachment_id}

Clinical Records:
  GET    /api/v1/patients/{id}/records
  POST   /api/v1/patients/{id}/records
  GET    /api/v1/patients/{id}/records/{record_id}
  PATCH  /api/v1/patients/{id}/records/{record_id}

Treatment:
  GET    /api/v1/patients/{id}/treatment-card
  POST   /api/v1/patients/{id}/treatment-card/findings
  PATCH  /api/v1/patients/{id}/treatment-card/sessions/{session_id}/complete
  GET    /api/v1/patients/{id}/odontogram
  PATCH  /api/v1/patients/{id}/odontogram

Billing:
  GET    /api/v1/billing/invoices
  GET    /api/v1/billing/invoices/{id}
  POST   /api/v1/billing/invoices/{id}/payments
  POST   /api/v1/billing/invoices/{id}/void

Packages:
  GET    /api/v1/packages
  POST   /api/v1/patients/{id}/packages/enroll
  GET    /api/v1/patients/{id}/packages
  POST   /api/v1/patients/{id}/packages/{package_id}/payments

Calendar:
  GET    /api/v1/doctors/{id}/availability
  GET    /api/v1/doctors/{id}/slots
  POST   /api/v1/doctors/{id}/availability
  PATCH  /api/v1/doctors/{id}/availability/{day}

Notifications:
  POST   /api/v1/appointments/{id}/notifications/send

SMS:
  GET    /api/v1/sms/conversations
  GET    /api/v1/sms/conversations/{id}/messages
  POST   /api/v1/sms/conversations/{id}/messages

Reports (admin only):
  GET    /api/v1/reports/appointments
  GET    /api/v1/reports/billing
  GET    /api/v1/reports/patients
```

System-to-System (Xoftware X webhooks — signature required):
```
POST   /api/v1/system/entitlements/update
POST   /api/v1/system/tenants/update
```

## 10.4 Rate Limiting Plan

| Endpoint Category | Limit |
|---|---|
| Login / Auth | 5/min per IP, 10/hour per user |
| Registration | 3/min per IP |
| Password reset | 3/hour per email |
| Public booking | 10/min per IP, 30/day per IP |
| SMS send | 5/min per tenant, 100/day per tenant |
| Email notifications | 20/min per tenant |
| General API reads | 300/min per authenticated user |
| General API writes | 60/min per authenticated user |
| File uploads | 10/min per user |
| Reports/exports | 5/min per user |
| Webhook ingress | 200/min per endpoint |

## 10.5 Idempotency

All state-changing POST requests MUST support Idempotency-Key header:

```
POST /api/v1/billing/invoices/{id}/payments
Idempotency-Key: <client-generated UUID>
```

The server stores the result of the first successful processing.
Duplicate requests with the same key return the same result without re-processing.
Idempotency keys expire after 24 hours.

---

*Continued in: GATE0-ARCHITECTURE-PART11-19.md*
