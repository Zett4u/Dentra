# XOFTWARE ECOSYSTEM — GATE 0 ARCHITECTURE PACKAGE
## Parts 1–5: System Standard | Clinic Architecture | Security | Privacy | Cryptography

**Status:** LOCKED
**Human Approval:** APPROVED
**Locked Date:** 2026-10-04
**Gate:** 0 — Architecture
**Prepared by:** Antigravity (Principal Architect role)
**Reference System:** ProjectClinic (legacy behavioral reference — READ ONLY)
**Target System:** `C:/xampp/htdocs/Xoftware_X/Systems/Clinic/`

> Gate 0 is LOCKED. Human approval was granted on 2026-10-04 prior to Gate 1 implementation. No further architectural changes may be made without reopening this gate via explicit escalation.

> IMPORTANT: NOT claimed to be ISO certified. Architecture is **designed to align with** ISO/IEC 27001:2022, ISO/IEC 27701:2025, OWASP ASVS 5.x, and relevant IETF standards. Certification is a separate organizational/audit process.

---

# PART 1 — XOFTWARE SYSTEM STANDARD v1.0

## 1.1 Ecosystem Vision

```
Xoftware
│
├── Xoftware X         (Platform Identity / Billing / Organizations)
│
├── Xoftware Clinic    (Multi-tenant SaaS Product)
│    ├── Tenant A      (Independent Clinic Business)
│    │    ├── Branch 1
│    │    └── Branch 2
│    ├── Tenant B      (Another Independent Clinic Business)
│    └── ... thousands of tenants
│
├── Xoftware School    (Future SaaS Product)
└── Xoftware Gym       (Future SaaS Product)
```

## 1.2 Canonical Filesystem

```
C:/xampp/htdocs/Xoftware_X/
├── Xoftware_X/          (Control plane — separate system)
└── Systems/
    ├── Clinic/          (Xoftware Clinic — V2)
    └── ...
```

Legacy reference only (DO NOT MODIFY):
```
C:/xampp/htdocs/ProjectClinic/  (legacy behavioral reference)
```

## 1.3 Standard Technology Stack

| Layer | Technology | Version | Purpose |
|---|---|---|---|
| Backend language | PHP | 8.4 | Application runtime |
| Backend framework | Laravel | 12.x | MVC, DI, middleware, queues |
| Database | MySQL | 8.4 | Primary relational store |
| ORM | Laravel Eloquent | — | Domain/database access |
| Query layer | Laravel Query Builder | — | Complex/optimized queries |
| Cache | Redis | 7.x | Cache, locks, state |
| Queue | Laravel Queue + Redis | — | Async jobs |
| Realtime | Laravel Reverb | — | WebSocket events |
| Frontend framework | React | 19.x | Application UI |
| Frontend language | TypeScript | 5.x | Type safety |
| Frontend build | Vite | 6.x | Development/build |
| UI styling | Tailwind CSS | 4.x | Design system |
| API style | REST | — | System API |
| API contract | OpenAPI | 3.1 | Documentation |
| Authentication | OIDC / OAuth 2.0 | — | Xoftware X integration |
| Message crypto | JOSE (JWS/JWE/JWK/JWA) | — | Signed/encrypted messages |
| Transport security | TLS | 1.3 preferred | Network encryption |
| Password hashing | Argon2id | — | Password verification |
| File storage | S3-compatible | — | Documents/attachments |
| Backend testing | Pest / PHPUnit | — | Unit/feature/integration |
| E2E testing | Playwright | — | Browser/security workflows |
| Containerization | Docker | — | Consistent environments |
| Web server | Nginx | — | Reverse proxy |
| CI/CD | GitHub Actions | — | Build/test/deploy |
| Source control | Git | — | Version control |
| Dependencies | Composer + npm | — | PHP/JS deps |
| Observability | Structured logs + metrics | — | Operations/security |
| Secrets | Secret manager / KMS-compatible | — | Credentials/keys |
| Documentation | Markdown + OpenAPI + ADRs | — | Living documentation |

## 1.4 System Standard Principles

Every Xoftware System MUST implement:

1. Multi-tenant isolation — strict data boundary per tenant
2. Branch isolation — strict data boundary per branch within a tenant
3. Fail-closed — deny when context is unknown
4. NEVER trust the client for identity, tenant, branch, or role
5. Resource authorization — not just authentication
6. Audit logging — security-relevant events
7. Data classification — before storing any field
8. Cryptographic treatment — based on classification
9. Channel-agnostic communication — adapter pattern
10. Structured documentation — required before implementation

## 1.5 Cryptographic Responsibility Assignment

```
Password verification:        Argon2id (never recoverable)
Recoverable sensitive data:   AES-256-GCM (authenticated encryption)
Searchable sensitive data:    HMAC-SHA256 with separate secret key
API transport:                TLS 1.3
Signed API/webhook messages:  JWS (JOSE)
Encrypted API messages:       JWE (JOSE) where justified
Key distribution:             JWK / JWKS
```

---

# PART 2 — XOFTWARE CLINIC ARCHITECTURE v1.0

## 2.1 System Purpose

Xoftware Clinic manages the complete patient journey:
```
Patient Registration -> Appointment Booking -> Check-In / Queue
-> Doctor Workspace / Visit -> Clinical Records / Treatment
-> Billing / Payment -> Follow-Up / Notification
```

## 2.2 Identified Business Domains (from legacy analysis)

| Domain | Business Responsibility |
|---|---|
| Patients | Registration, profile, household groups, intake source |
| Appointments | Booking, confirmation, rescheduling, cancellation, availability |
| Calendar | Doctor availability, schedules, slot management |
| Queue | Check-in, walk-in, ticket assignment, queue progression |
| Visits | Doctor workspace, open/complete/revert, chair state |
| Clinical Records | Medical records, notes, health metrics, visit summary |
| Treatment | Odontogram, treatment cards, findings, plan items |
| Billing | Invoices, ledger rows, billing summary |
| Payments | Payment transactions, void, receipt |
| Packages | Clinic packages, patient enrollment, installment payments, discounts |
| Orthodontic Contracts | Ortho package contracts, installment tracking |
| Services | Service catalog, service categories, restore/archive |
| Doctors | Doctor profiles, schedules, assignment, transfers |
| Households | Patient grouping, primary contact, billing guarantor |
| Users | Staff/admin/patient profiles, role management |
| Notifications | In-app, email, push, SMS, appointment reminders |
| Communication | SMS inbox/outbox, conversation threading |
| Settings | Clinic settings, feature flags |
| Reports | Appointment reports, billing reports |
| Digital Index Card | Patient summary card, treatment overview |
| Documents | Visit attachments, patient documents |
| Audit | Activity logs, security events |

## 2.3 User Roles

From legacy (PRESERVE):

| Role | Description |
|---|---|
| `admin` | Tenant/clinic administrator, multi-branch access |
| `doctor` | Clinical provider, owns queue/visits/records |
| `staff` | Front desk, billing, check-in, patient management |
| `patient` | Portal access: appointments, records, profile |

V2 additions:

| Role | Description |
|---|---|
| `branch_admin` | Branch-scoped administrator |
| `org_owner` | Tenant owner (linked to Xoftware X organization) |

## 2.4 Domain Architecture Map

```
XOFTWARE CLINIC
|
+-- Patients ---- Appointments ---- Calendar ---- Queue
|       |               |                             |
+-- Household       Visits ----------- Workspace ----+
                        |
            CLINICAL / TREATMENT LAYER
            ClinicalRecords | Treatment | Odontogram | DigitalCard
                        |
                FINANCIAL LAYER
                Billing | Payments | Packages | OrthoContracts
|
COMMUNICATION / NOTIFICATION LAYER
Notifications | Email | SMS | Push | In-App
|
Services | Settings | Reports | Audit / Logs
```

## 2.5 Laravel V2 Application Structure

```
Systems/Clinic/
├── app/
│   ├── Http/
│   │   ├── Controllers/Api/V1/
│   │   │   ├── Appointments/
│   │   │   ├── Billing/
│   │   │   ├── Calendar/
│   │   │   ├── ClinicalRecords/
│   │   │   ├── Notifications/
│   │   │   ├── Packages/
│   │   │   ├── Patients/
│   │   │   ├── Queue/
│   │   │   ├── Reports/
│   │   │   ├── Services/
│   │   │   ├── Treatment/
│   │   │   ├── Users/
│   │   │   ├── Visits/
│   │   │   └── Public/   (unauthenticated booking)
│   │   ├── Middleware/
│   │   │   ├── AuthenticateMiddleware
│   │   │   ├── TenantMiddleware
│   │   │   ├── BranchMiddleware
│   │   │   ├── RequireActiveMembership
│   │   │   └── RateLimitMiddleware
│   │   └── Requests/     (Form request validation)
│   ├── Domain/
│   │   ├── Appointments/ (Actions/ DTOs/ Events/ Exceptions/ Policies/ Repositories/ Services/)
│   │   ├── Billing/
│   │   ├── Calendar/
│   │   ├── ClinicalRecords/
│   │   ├── Communication/
│   │   ├── Doctors/
│   │   ├── Households/
│   │   ├── Notifications/
│   │   ├── Packages/
│   │   ├── Patients/
│   │   ├── Queue/
│   │   ├── Reports/
│   │   ├── Services/
│   │   ├── Settings/
│   │   ├── Treatment/
│   │   ├── Users/
│   │   └── Visits/
│   └── Infrastructure/
│       ├── Auth/
│       │   ├── OidcGuard
│       │   ├── OidcTokenValidator
│       │   └── SessionGuard
│       ├── Crypto/
│       │   ├── EncryptionService
│       │   ├── HashingService
│       │   └── KeyRepository
│       ├── Tenant/
│       │   ├── TenantContext
│       │   ├── TenantResolver
│       │   └── TenantScope (Eloquent global scope)
│       ├── Branch/
│       │   ├── BranchContext
│       │   ├── BranchResolver
│       │   └── BranchScope
│       ├── Storage/
│       │   └── SecureFileService
│       └── Communication/
│           ├── NotificationService
│           ├── ChannelResolver
│           └── Adapters/
│               ├── EmailChannelAdapter
│               ├── SmsChannelAdapter
│               ├── PushChannelAdapter
│               └── InAppChannelAdapter
├── database/migrations/
├── docs/
├── resources/js/  (React + TypeScript)
│   ├── components/
│   ├── features/
│   ├── hooks/
│   ├── pages/
│   ├── services/
│   └── types/
├── routes/api.php
└── tests/ (Feature/ Security/ Unit/)
```

---

# PART 3 — SECURITY ARCHITECTURE

## 3.1 Security Design Philosophy

Security MUST be structural, not procedural.

WRONG (procedural):
```php
function getPatient($id) {
    return Patient::find($id);  // BOLA: any patient ID works
}
```

RIGHT (structural):
```php
function getPatient(TenantContext $ctx, int $id): Patient {
    return Patient::withinTenant($ctx)->findOrFail($id);
    // TenantScope ensures SQL: WHERE tenant_id = :ctx_tenant_id AND id = :id
}
```

## 3.2 Defense-in-Depth Layers

```
Layer 1:  Network           TLS 1.3 | Nginx | Firewall | No public DB/Redis exposure
Layer 2:  Application       Rate limiting | CORS | CSRF | Security headers | Request size limits
Layer 3:  Authentication    Session/OIDC validation | MFA | Session rotation
Layer 4:  Tenant Resolution Server-derived TenantContext (never from client input)
Layer 5:  Branch Resolution Server-derived BranchContext (never from client input)
Layer 6:  Role/Permission   Laravel Policies | Gate checks
Layer 7:  Resource AuthZ    All queries scoped through TenantContext + BranchContext
Layer 8:  DB Constraints    UNIQUE, FK, CHECK constraints | Least-privilege accounts
Layer 9:  Data Encryption   Field-level encryption for HIGHLY_SENSITIVE data
Layer 10: Audit             Security events logged, immutable
```

## 3.3 HTTP Security Headers (Every Response)

```
Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Content-Security-Policy: [defined per page type]
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

## 3.4 CORS Policy

- Allowed origins: explicitly defined whitelist (never wildcard for authenticated APIs)
- Credentials: only for explicitly whitelisted origins
- Methods: defined per route group

## 3.5 CSRF Protection

All state-changing browser session requests MUST use Laravel CSRF middleware.
Bearer token (OIDC) endpoints are exempt from CSRF but MUST validate Authorization header.

## 3.6 Input Validation

All inputs validated through Laravel Form Requests before reaching domain services:
- Required fields, type constraints, length limits
- Enum validation, pattern validation
- Mass assignment prevented via `$fillable` or `$guarded` on all Eloquent models

## 3.7 File Upload Security

```
Validate: MIME type (actual content, not extension only)
Validate: File size limit
Validate: Extension whitelist
Validate: Filename (strip path traversal chars)
Store: Outside web root
Serve: Via signed temporary URL (S3) or secure serve controller
Never: Execute uploaded files
Never: Trust client-provided MIME
```

## 3.8 Security Event Severity Classification

| Event | Severity |
|---|---|
| Failed login (3+) | HIGH |
| Cross-tenant attempt | CRITICAL |
| Cross-branch attempt | HIGH |
| IDOR attempt detected | HIGH |
| JWT validation failure | HIGH |
| Webhook signature failure | HIGH |
| Rate limit breach | MEDIUM |
| MFA bypass attempt | CRITICAL |
| Concurrent identity race | HIGH |
| Unauthorized file access | HIGH |

---

# PART 4 — PRIVACY ARCHITECTURE

## 4.1 Data Classification

| Level | Definition | Examples |
|---|---|---|
| PUBLIC | Disclosed freely | Clinic name, service names, public schedule |
| INTERNAL | Staff operational | Appointment counts, queue status |
| CONFIDENTIAL | Role-restricted | Billing totals, staff data |
| SENSITIVE | Strictly controlled | Patient PII (name, phone, email, DOB) |
| HIGHLY_SENSITIVE | Maximum protection | Clinical notes, diagnosis, medical history, treatment, odontogram |

## 4.2 PII Inventory

| Field | Classification | Justification |
|---|---|---|
| Patient name | SENSITIVE | Personal identity |
| Patient email | SENSITIVE | Contact + potential identity linkage |
| Patient phone | SENSITIVE | Contact + SMS channel |
| Patient DOB | SENSITIVE | Healthcare identifier |
| Patient address | SENSITIVE | Physical location |
| Patient gender | SENSITIVE | Healthcare attribute |
| Medical history | HIGHLY_SENSITIVE | Clinical health data |
| Diagnosis | HIGHLY_SENSITIVE | Clinical health data |
| Treatment notes | HIGHLY_SENSITIVE | Clinical health data |
| Clinical summary | HIGHLY_SENSITIVE | Clinical health data |
| Odontogram data | HIGHLY_SENSITIVE | Clinical health data |
| Health metrics (BP, BMI, etc.) | HIGHLY_SENSITIVE | Clinical health data |
| Visit notes | HIGHLY_SENSITIVE | Clinical health data |
| Document attachments | HIGHLY_SENSITIVE | May contain clinical data |
| Invoice amounts | CONFIDENTIAL | Financial data |
| Payment records | CONFIDENTIAL | Financial data |
| Package enrollment | CONFIDENTIAL | Financial + clinical linkage |
| Staff credentials (password) | SENSITIVE | Authentication secret |

## 4.3 Privacy by Design Checklist

For every feature, answer BEFORE implementation:
1. What personal data is collected?
2. Why is it needed (business justification)?
3. Who can access it (roles)?
4. Where is it stored (table, field)?
5. How long is it retained?
6. Is it encrypted at rest?
7. Is it logged anywhere?
8. Is it sent to third parties?
9. Can it be deleted (legal/operational constraints)?
10. Can it be exported (patient rights)?

## 4.4 Data Retention Policy (Proposed Baseline — Legal Review Required)

| Data Class | Retention |
|---|---|
| Active patient records | Duration of clinical relationship |
| Completed clinical records | 10 years (medical record legal minimum — verify jurisdiction) |
| Audit logs | 3 years minimum |
| Appointment history | 5 years |
| Billing / payment records | 7 years (financial regulation — verify jurisdiction) |
| Communication (SMS) | 2 years |
| Session logs | 90 days |
| Deleted account data | 30-day grace period, then purge (where legally permitted) |

WARNING: Exact retention periods MUST be validated against applicable law before implementation.

## 4.5 Communication Channel Privacy Rules

External channels (email, SMS, push) MUST NOT transmit:
- Clinical diagnosis
- Treatment details
- Medical history
- Billing amounts with clinical context

Permitted in external channels:
- Appointment time/date/doctor name
- "You have a new message from your clinic"
- "Your appointment has been updated"

## 4.6 Patient Rights Architecture

| Right | Mechanism |
|---|---|
| Data export | Admin-triggered export job, encrypted delivery |
| Data correction | Staff-editable fields with audit trail |
| Access request | Audit log showing who accessed patient records |
| Consent preferences | Notification preferences per channel |
| Deletion | Soft-delete -> anonymization -> purge pipeline (where not legally prohibited) |

---

# PART 5 — CRYPTOGRAPHY ARCHITECTURE

## 5.1 Cryptographic Inventory

| Data | Protection | Algorithm | Recoverable | Key | Purpose |
|---|---|---|---|---|---|
| Passwords (staff/doctor) | Hash | Argon2id | No | None (salted) | Authentication verification |
| Patient email | Encryption | AES-256-GCM | Yes | EMAIL_ENC_KEY_V{n} | Recoverable identity |
| Patient email lookup | HMAC | HMAC-SHA256 | No | EMAIL_LOOKUP_KEY_V{n} | Deterministic search |
| Patient phone | Encryption | AES-256-GCM | Yes | PHONE_ENC_KEY_V{n} | Recoverable contact |
| Patient phone lookup | HMAC | HMAC-SHA256 | No | PHONE_LOOKUP_KEY_V{n} | Deterministic search |
| Clinical notes | Encryption | AES-256-GCM | Yes | CLINICAL_ENC_KEY_V{n} | PHI at rest |
| Diagnosis | Encryption | AES-256-GCM | Yes | CLINICAL_ENC_KEY_V{n} | PHI at rest |
| Medical history | Encryption | AES-256-GCM | Yes | CLINICAL_ENC_KEY_V{n} | PHI at rest |
| Appointment tokens | Hash | SHA-256 + random | No | None | Confirmation link (one-time) |
| Session data | Encrypted by Laravel | AES-256-CBC | Yes | APP_KEY | Session security |
| API webhook payloads | JWS | RS256 / ES256 | N/A | JWK private key | Integrity/authenticity |
| Xoftware X -> Clinic messages | JWE | RSA-OAEP + A256GCM | Yes | JWK | Confidential system messages |
| File content | S3 server-side encryption | AES-256 (S3/KMS managed) | Yes | S3/KMS key | Document at rest |
| Backup data | Encryption | AES-256-GCM | Yes | Backup encryption key | Encrypted backups |

## 5.2 Cryptographic Envelope (For Encrypted Fields)

Every encrypted database field MUST store a JSON envelope:

```json
{
  "v": 1,
  "alg": "AES-256-GCM",
  "kid": "EMAIL_ENC_KEY_V1",
  "nonce": "<base64>",
  "ct": "<base64 ciphertext>",
  "tag": "<base64 auth tag>"
}
```

This enables future key rotation without data loss. Old data remains readable with old key version until re-encrypted.

## 5.3 Searchable Sensitive Fields

Fields requiring both encryption and search capability:

```
email:
  email_ciphertext    -> AES-256-GCM envelope (recoverable)
  email_lookup_hmac   -> HMAC-SHA256(canonical_email, EMAIL_LOOKUP_KEY) (searchable)

phone:
  phone_ciphertext    -> AES-256-GCM envelope (recoverable)
  phone_lookup_hmac   -> HMAC-SHA256(canonical_phone, PHONE_LOOKUP_KEY) (searchable)
```

IMPORTANT: HMAC lookup key MUST be separate from encryption key.
HMAC-SHA256 reveals that two values are identical (deterministic) but does not reveal the value.
This is acceptable for lookup efficiency but the key MUST be protected at the same level as encryption keys.

## 5.4 Argon2id Parameters (Minimum)

```
memory: 64 MB (65536 KiB)
iterations: 3
parallelism: 1
output length: 32 bytes
```

Use Laravel's built-in Hash::make() with Argon2id driver configured.
NEVER use MD5, SHA-1, plain SHA-256, or plain SHA-512 for password storage.
NEVER encrypt passwords — passwords are a hashing problem, not an encryption problem.

## 5.5 Key Separation Table

| Key Name | Used For | MUST NOT Be Used For |
|---|---|---|
| APP_KEY | Laravel session, cookie encryption | Database field encryption |
| EMAIL_ENC_KEY_V{n} | Email field encryption | Phone, clinical data |
| EMAIL_LOOKUP_KEY_V{n} | Email HMAC lookup | Email encryption |
| PHONE_ENC_KEY_V{n} | Phone field encryption | Email, clinical data |
| PHONE_LOOKUP_KEY_V{n} | Phone HMAC lookup | Phone encryption |
| CLINICAL_ENC_KEY_V{n} | Clinical PHI fields | PII fields |
| WEBHOOK_SIGNING_KEY | JWS webhook signing | Other purposes |
| BACKUP_ENC_KEY | Backup encryption | Application keys |

Key separation limits blast radius if one key is compromised.

## 5.6 Key Management Requirements

| Requirement | Implementation |
|---|---|
| Never hard-code keys | All keys from environment / secrets manager |
| Never commit keys to Git | .env in .gitignore; CI uses secret manager |
| Key versioning | _V{n} suffix on all rotatable keys |
| Key rotation | New writes use _V{n+1}; old data re-encrypted via migration job |
| Key revocation | Key version marked revoked; decryption fails safely |
| Key recovery | Documented in runbook; master key in HSM/KMS for production |
| Production keys | HSM / Cloud KMS / HashiCorp Vault (never .env file) |
| Development keys | .env with strict access controls; never production values |

---

*Continued in: GATE0-ARCHITECTURE-PART6-10.md*
*See also: GATE0-ARCHITECTURE-PART11-19.md*
*See also: GATE0-ARCHITECTURE-SUMMARY.md*
