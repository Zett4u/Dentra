# XOFTWARE ECOSYSTEM — GATE 0 ARCHITECTURE PACKAGE
## Parts 11–19: Communication | Realtime | Infrastructure | Threat Model | Legacy Mapping | Migration | Docs | Testing | Gate Roadmap

---

# PART 11 — COMMUNICATION CHANNEL ARCHITECTURE

## 11.1 Channel Abstraction Design

Business domains MUST NEVER directly call mail/SMS/push libraries.
They call NotificationService only.

```
Business Domain (e.g., AppointmentService)
    |  calls
    v
NotificationService::send(NotificationDTO)
    |
    v
ChannelResolver::resolve(user, notification_type)
    |  picks appropriate channel(s) based on user prefs + tenant config
    v
+-- EmailChannelAdapter   -> SMTP / Transactional Email API
+-- SmsChannelAdapter     -> SMS Gateway (e.g., Semaphore, Twilio, SIM gateway)
+-- PushChannelAdapter    -> Web Push (VAPID) / Mobile Push
+-- InAppChannelAdapter   -> notifications table (in-app notification bell)
+-- MessengerAdapter      -> Facebook Messenger API (FUTURE)
```

## 11.2 Notification DTO

```php
class NotificationDTO {
    public string $type;            // e.g., 'appointment.confirmed'
    public int    $recipientUserId;
    public array  $context;         // Minimum necessary non-clinical data
    public ?string $idempotencyKey;
    public array  $channels;        // Override resolved channels if needed
}
```

## 11.3 Channel Configuration (Per Tenant, Encrypted)

```sql
CREATE TABLE tenant_channel_configs (
    id              BIGINT UNSIGNED AUTO_INCREMENT PK,
    tenant_id       BIGINT UNSIGNED NOT NULL FK -> tenants(id),
    channel_type    ENUM('email','sms','push','messenger') NOT NULL,
    provider        VARCHAR(100) NULL,
    credentials_ciphertext TEXT NULL,    -- AES-256-GCM encrypted credentials
    is_active       TINYINT(1) NOT NULL DEFAULT 0,
    rate_limit_per_hour INT NULL,
    created_at      DATETIME NOT NULL,
    updated_at      DATETIME NOT NULL,
    UNIQUE KEY (tenant_id, channel_type, provider)
);
```

Credentials are encrypted at rest using a separate CHANNEL_CONFIG_ENC_KEY.

## 11.4 Notification Content Privacy Rules

| Channel | Allowed Content | Prohibited Content |
|---|---|---|
| Email | Appointment date/time, doctor name, confirmation link | Diagnosis, medical details |
| SMS | "You have an appointment on [date]", reminder | Clinical data, billing amounts |
| Push | "Appointment reminder", "New message from clinic" | Any personal health data |
| In-App | Full appointment details, billing, basic records | N/A (authenticated channel) |
| Messenger | "Appointment confirmed. See our portal for details." | Clinical/billing data |

## 11.5 Inbound Webhook Security (SMS Gateways, Messenger, etc.)

```
1. Validate signature (HMAC or RSA depending on provider)
2. Validate timestamp (reject if older than 5 minutes)
3. Validate event_id against processed_webhook_events table (idempotency)
4. Validate provider identity (expected provider + expected endpoint)
5. Resolve tenant from authenticated channel config mapping (NEVER from payload)
6. Process event
7. Respond 200 (or 400 for invalid signature)
8. Write audit log

NEVER trust tenant_id or branch_id from webhook payload.
```

## 11.6 SMS Domain Architecture

```
Inbound SMS (SIM-based gateway):
  POST /api/v1/webhooks/sms/{gateway_id}   <- Signature validated
     |
  SmsGatewayService
     |-> normalize phone to canonical 09XXXXXXXXX format
     |-> match to patient (single match / ambiguous / unknown)
     |-> thread to conversation
     |-> notify staff (in-app + push, branch-scoped)
     |-> audit log

Outbound SMS:
  SmsChannelAdapter.send(recipient_phone, message_text)
     |-> gateway selection (per tenant channel config)
     |-> outbox queue
     |-> delivery status tracking
     |-> audit log
```

---

# PART 12 — REALTIME ARCHITECTURE

## 12.1 Technology

Laravel Reverb (WebSocket server) + Laravel Broadcasting.
Redis as the pub/sub backend for broadcasting.

## 12.2 Channel Types and Authorization

| Channel | Laravel Broadcasting | Authorization |
|---|---|---|
| Private | private-clinic.{tenant_id}.{branch_id} | Authenticated + branch member |
| Private | private-doctor.{tenant_id}.{doctor_id} | Authenticated + is that doctor |
| Private | private-patient.{tenant_id}.{patient_id} | Authenticated + is that patient |
| Presence | presence-queue.{tenant_id}.{branch_id} | Staff/doctor member of branch |

## 12.3 Channel Authorization Pattern

```php
// routes/channels.php

// WRONG: No authorization
Broadcast::channel('queue.{tenantId}.{branchId}', fn($user) => true);

// RIGHT: Explicit authorization
Broadcast::channel('private-clinic.{tenantId}.{branchId}', function(User $user, int $tenantId, int $branchId) {
    return $user->isMemberOfBranch($tenantId, $branchId);
});
```

Users MUST NOT be able to subscribe to channels for tenants or branches they don't belong to.

## 12.4 Events Broadcast

| Event | Channel | Consumers |
|---|---|---|
| queue.updated | private-clinic.{t}.{b} | Staff, doctors |
| queue.ticket.called | private-doctor.{t}.{d} | Doctor |
| appointment.created | private-clinic.{t}.{b} | Staff |
| notification.new | private user channel | Individual user |
| sms.inbound | private-clinic.{t}.{b} | Staff |

IMPORTANT: Broadcast payloads contain IDs only. Clients fetch actual data via authenticated REST API.
NEVER include clinical data, PII, or financial data in broadcast payloads.

## 12.5 Realtime Security Controls

- All WebSocket connections authenticated via Laravel session or token
- Channel authorization enforced before subscription confirmed
- No sensitive clinical data in broadcast payloads
- Connection limits per user
- Rate limiting on channel subscription requests

---

# PART 13 — INFRASTRUCTURE / NETWORK ARCHITECTURE

## 13.1 Network Topology

```
Internet (HTTPS only)
    |  TLS 1.3
    v
Nginx (Reverse Proxy)
    |
    +-- Static assets (served directly by Nginx)
    |
    +-->  PHP-FPM (Laravel)
    |         |
    |         +--> MySQL 8.4  (127.0.0.1 / private network, NOT public)
    |         +--> Redis 7.x  (127.0.0.1 / private network, NOT public)
    |         +--> S3-compatible storage (outbound HTTPS)
    |
    +-->  Laravel Reverb (WebSocket)  <--> Redis (pub/sub)
             (proxied via Nginx WSS, NOT directly exposed)
```

## 13.2 Service Exposure Rules

| Service | Public Internet | Rule |
|---|---|---|
| Nginx / HTTPS | YES | Port 443 only |
| HTTP port 80 | YES (redirect only) | Redirect 301 to HTTPS |
| MySQL | NO | Bound to 127.0.0.1 or private network |
| Redis | NO | Bound to 127.0.0.1 or private network |
| Reverb (WebSocket) | Via Nginx proxy only | Never directly exposed |
| Queue workers | NO | Background process (Supervisor) |
| Laravel Scheduler | NO | Cron / Supervisor only |
| PHP-FPM | NO | Accessible only via Nginx (unix socket or private) |

## 13.3 TLS Requirements

```
Minimum version:  TLS 1.2
Preferred:        TLS 1.3
Cipher suites:    Modern AEAD ciphers only (no RC4, no 3DES, no CBC without AEAD)
HSTS:             max-age=31536000; includeSubDomains; preload
Certificate:      Valid CA-signed, auto-renewed (Let's Encrypt or equivalent)
```

## 13.4 Docker Service Composition (Development -> Production Pattern)

```yaml
services:
  nginx:         (ports: 80, 443 exposed)
  php-fpm:       (NOT exposed externally)
  reverb:        (proxied via nginx, NOT directly exposed)
  mysql:         (NOT exposed; internal Docker network only)
  redis:         (NOT exposed; internal Docker network only)
  queue-worker:  (NOT exposed; background process)
  scheduler:     (NOT exposed; cron job)
```

Secrets injected via environment variables from Docker secrets or secrets manager.
NEVER bake secrets into Docker images.

## 13.5 Secrets Management Strategy

| Environment | Approach |
|---|---|
| Development | .env file (NOT committed to Git) |
| Staging | CI/CD secret manager injection |
| Production | HashiCorp Vault / AWS Secrets Manager / Cloud KMS |

Git .gitignore MUST include: .env, .env.*  (except .env.example with no values)
Pre-commit hooks SHOULD run secret scanning (gitleaks, trufflehog).
NEVER commit real credentials or API keys to any branch.

---

# PART 14 — THREAT MODEL

## 14.1 Threat Actors

| Actor | Description | Risk Level |
|---|---|---|
| Unauthenticated attacker | External, no credentials | HIGH |
| Authenticated low-privilege user (patient) | Attempting privilege escalation | HIGH |
| Malicious staff | Legitimate access, abusing it | CRITICAL |
| Malicious tenant administrator | Multi-tenant privilege abuse | CRITICAL |
| Compromised account | Stolen session or token | CRITICAL |
| Network attacker | MitM, traffic interception | MEDIUM (mitigated by TLS) |
| Automated bot | Credential stuffing, fake bookings | HIGH |
| Insider | Rogue developer or DevOps | CRITICAL |
| Supply chain | Compromised Composer/npm package | HIGH |
| Database attacker | Direct DB access (stolen backup or dump) | CRITICAL |

## 14.2 STRIDE Analysis

### Spoofing (Identity Forgery)

| Attack | Impact | Control |
|---|---|---|
| Stolen session cookie | Account takeover | HttpOnly, Secure, SameSite, rotation |
| Forged JWT claim | Privilege escalation | Full token validation, reject alg:none |
| Forged webhook | Unauthorized processing | HMAC signature verification |
| Impersonated tenant | Cross-tenant access | Server-derived TenantContext only |
| Duplicate identity race | Duplicate user | DB UNIQUE(issuer,subject) + transaction |
| Credential stuffing | Account takeover | Rate limiting, MFA |

### Tampering (Data/System Modification)

| Attack | Impact | Control |
|---|---|---|
| Modified tenant_id in request | Cross-tenant access | TenantScope; server-derived context |
| Modified branch_id in request | Cross-branch access | BranchScope; server-derived context |
| Modified patient ID in URL | IDOR/BOLA | Policy checks + TenantScope |
| Modified invoice ID | Unauthorized payment | InvoicePolicy + TenantScope |
| Modified appointment state | Invalid state transition | Server-controlled state machine |
| SQL injection | Data breach/corruption | Eloquent ORM + prepared statements |
| Mass assignment | Unauthorized field write | $fillable/$guarded on all models |

### Repudiation (Denial of Action)

| Attack | Impact | Control |
|---|---|---|
| Staff denies accessing records | Undetected breach | Audit log (immutable, user+IP+timestamp) |
| Doctor denies modifying treatment | Disputed records | Audit log with entity_id |
| Admin denies role change | Accountability gap | Audit log |

### Information Disclosure (Data Leakage)

| Attack | Impact | Control |
|---|---|---|
| Database dump stolen | PHI exposure | Field-level AES-256-GCM encryption |
| Log files contain sensitive data | PHI in logs | Never log PHI, tokens, or passwords |
| Error messages reveal internals | Enumeration | Generic external error messages |
| Email contains clinical data | Privacy breach | Channel content policy enforcement |
| Backup stolen | PHI exposure | Encrypted backups |
| Cross-tenant data via API | Tenant isolation breach | TenantScope on all queries |

### Denial of Service

| Attack | Impact | Control |
|---|---|---|
| Credential stuffing | Legitimate user lockout | Progressive delays, not hard lockout |
| API flooding | Service unavailability | Rate limiting, Nginx limits |
| Fake booking flood | Resource exhaustion | Public booking rate limits |
| Large file upload | Disk exhaustion | Upload size limits, content validation |

### Elevation of Privilege

| Attack | Impact | Control |
|---|---|---|
| Role field in POST body | Unauthorized role change | Never accept role from client |
| tenant_id in POST body | Cross-tenant access | Never accept tenant_id from client |
| JWT with modified role claim | Privilege escalation | Signature validation |
| Expired session accepted | Post-logout access | Server-side session invalidation |
| Branch ID manipulation | Cross-branch access | BranchContext from membership only |

## 14.3 OWASP Top 10 Controls

| OWASP Risk | V2 Control |
|---|---|
| A01 Broken Access Control | TenantScope, Laravel Policies, Resource Authorization |
| A02 Cryptographic Failures | AES-256-GCM, Argon2id, TLS 1.3, no MD5/SHA1 |
| A03 Injection | Eloquent ORM, prepared statements, Form Request validation |
| A04 Insecure Design | Fail-closed, structural security, ADRs, Gate reviews |
| A05 Security Misconfiguration | Security headers, no default creds, hardened configs |
| A06 Vulnerable Components | Composer audit, npm audit, lockfiles, Dependabot |
| A07 Authentication Failures | MFA, OIDC, rate limits, session rotation, invalidation |
| A08 Software/Data Integrity | Signed packages, webhook HMAC signature verification |
| A09 Logging/Monitoring Failures | Structured audit logs, security event classification |
| A10 SSRF | Allowlist for outbound HTTP; no user-controlled URLs to server |

## 14.4 Adversarial Review (What-If Scenarios)

**Q: What if the database is leaked (SQL dump)?**
A: Patient PII encrypted (email, phone via AES-256-GCM). Clinical PHI encrypted (diagnosis, treatment, notes via AES-256-GCM). Passwords hashed (Argon2id, not recoverable). Encryption keys NOT in database. Attacker gets ciphertext without the ability to decrypt.

**Q: What if the application server is compromised?**
A: Keys loaded from secrets manager at runtime (not baked in). Key rotation limits historical exposure. Audit logs in append-only storage. Incident response runbook triggers isolation. Access revocation removes attacker's session.

**Q: What if one user's credentials are stolen?**
A: Session invalidation on security event. MFA required (TOTP). Tenant isolation prevents cross-clinic exposure. Role/Policy limits damage scope to that user's permissions within that tenant.

**Q: What if a tenant administrator is malicious?**
A: Admin cannot cross tenant boundaries (TenantScope enforced at DB layer — not app layer). Audit log captures all admin actions (immutable). Xoftware X org-level controls limit admin provisioning. Multi-admin approval for sensitive operations (future).

**Q: What if a user modifies tenant_id in a request?**
A: Server derives TenantContext from authenticated membership ONLY. Client-supplied tenant_id is IGNORED. TenantScope enforces correct tenant at query level independently.

**Q: What if an attacker replays a webhook?**
A: Webhook timestamp validation (reject > 5 min old). Event ID idempotency (processed_webhook_events table). Signature validation (HMAC or RSA). Three independent layers.

**Q: What if two patients register concurrently with the same email?**
A: DB UNIQUE constraint on email_lookup_hmac. Transaction with constraint ensures only one succeeds. The second receives a duplicate error. The constraint is the final, authoritative guard.

**Q: What if encryption keys rotate?**
A: Versioned key envelope (kid field in JSON). New writes use new key version. Old data remains readable with old key version until re-encrypted by rotation job. No data loss during rotation.

**Q: What if MySQL is accidentally exposed publicly?**
A: This is a configuration failure. MySQL MUST be bound to 127.0.0.1 or private network. Firewall MUST block port 3306 from public. This is a deployment checklist item, not a code item.

**Q: What if an uploaded document contains malicious code?**
A: MIME validation on actual file content (not extension). Extension whitelist. Stored outside web root (S3 or filesystem outside public/). Served via signed URL (S3) or secure serve controller. No execution path exists.

**Q: What if a patient requests data deletion?**
A: Soft-delete -> anonymization pipeline. Legal retention checked (medical records may have mandatory retention periods). Data export provided first. Deletion logged in audit. Some fields may be anonymized rather than deleted if retention required.

---

# PART 15 — LEGACY -> V2 MAPPING

## 15.1 Domain Analysis Status

| Domain | Legacy Status | V2 Decision |
|---|---|---|
| Patients | Analyzed | PRESERVE + SECURE (field encryption, Eloquent scope) |
| Appointments | Analyzed | PRESERVE + ENHANCE (idempotency, state machine) |
| Queue | Analyzed | PRESERVE + SECURE (multi-doctor, proper locking) |
| Visits | Analyzed | PRESERVE + ENHANCE (workspace, chair state) |
| Clinical Records | Analyzed | PRESERVE + ENCRYPT (PHI encrypted) |
| Treatment / Odontogram | Analyzed | PRESERVE + ENHANCE |
| Billing | Analyzed | PRESERVE + ENHANCE (invoice/payment flow) |
| Packages | Analyzed | PRESERVE + ENHANCE (ortho + general) |
| Households | Analyzed | PRESERVE (add tenant scope) |
| SMS | Analyzed | PRESERVE -> CHANNEL ADAPTER |
| Notifications | Analyzed | PRESERVE -> UNIFIED CHANNEL SYSTEM |
| Auth | Analyzed | REPLACE (legacy session -> OIDC + Laravel session) |
| Tenant/Branch Context | Analyzed | ENHANCE (Eloquent global scopes) |
| Settings | Minimal | REQUIRES FURTHER ANALYSIS |
| Reports | Minimal | REQUIRES FURTHER ANALYSIS |

## 15.2 Legacy Security Issues to NOT Reproduce

| Legacy Issue | Legacy Location | V2 Control |
|---|---|---|
| Procedural PHP endpoints in web root | fetch_*.php, get_*.php, etc. | Laravel API controllers only |
| global $db pattern | Many service files | Dependency injection (Laravel DI) |
| Role stored in session without server validation | SessionManager::getUserRole() | Role always derived from DB membership |
| Email as permanent identity key | Login/registration files | OIDC issuer+subject as stable identity |
| No field-level encryption on PHI | medical_records, tenant_patients | AES-256-GCM on all HIGHLY_SENSITIVE |
| Hardcoded clinic name in templates | AppointmentNotificationService | Tenant-configured; no hardcodes |
| SMS notification to all staff (no branch filter) | SmsService::notifyStaffOfInboundSms | Branch-scoped notification routing |
| require_once ../../../../helpers/ patterns | Many services | Composer autoloading |
| mt_rand() for invoice number generation | PackageService | DB sequence or cryptographically secure random |
| Audit table allows DELETE by app | audit_logs | REVOKE DELETE from runtime DB account |
| global $db in token service | generateConfirmationToken() | Injected repository |
| Hardcoded 'Dominguez Dental Aesthetics' | AppointmentNotificationService | Tenant settings |

## 15.3 Legacy Entity to V2 Entity Map

| Legacy Entity | V2 Entity | Change |
|---|---|---|
| users (patients+staff mixed) | users + patients | Separate patient profiles from auth users |
| tenant_patients | patients | Renamed; encrypted fields added |
| branch_patients | patient_branch_assignments | Explicit branch relationship |
| appointments | appointments | Add tenant_id; idempotency |
| queue_tickets | queue_tickets | Add tenant_id |
| queue_ticket_counters | queue_ticket_counters | Add tenant_id |
| patient_visits | patient_visits | Add tenant_id; encrypt clinical fields |
| medical_records | medical_records | Encrypt diagnosis, treatment, notes |
| treatment_cards | treatment_cards | Add tenant_id |
| invoices | invoices | No significant structural change |
| invoice_items | invoice_items | No significant change |
| payment_transactions | payment_transactions | Add tenant_id |
| clinic_packages | packages | Renamed; add tenant_id index |
| patient_packages | patient_package_enrollments | Renamed |
| package_payments | package_payments | Add tenant_id |
| households | households | Add tenant_id |
| household_members | household_members | Verify tenant scope |
| sms_gateways | sms_gateways | Move credentials to encrypted config |
| sms_conversations | sms_conversations | Add tenant_id, branch_id |
| sms_messages | sms_messages | Link to conversation + tenant |
| notifications | notifications | Add tenant_id; channel field |
| services | services | Already has tenant scope; verify |
| doctor_availability | doctor_availability_schedules | Renamed |
| tenants | tenants | Add Xoftware X org_id |
| branches | branches | No significant change |
| audit_logs | audit_logs | Add structured fields; immutable |

---

# PART 16 — MIGRATION STRATEGY

## 16.1 Migration Philosophy

```
NEVER: Direct database copy
NEVER: Blind migration scripts without validation

ALWAYS: Analyze -> Map -> Transform -> Validate -> Migrate -> Verify -> Cutover
```

## 16.2 Migration Phases

### Phase M1 — Schema Analysis
- Document every legacy table, column, relationship
- Classify each field (data type, null constraints, business meaning)
- Identify orphan/unused fields and security risks

### Phase M2 — V2 Schema Creation
- Create new schema migrations (Laravel)
- Run against fresh database only (never legacy DB)
- Validate with seed data

### Phase M3 — Data Transformation Design
- Write transformation logic for each legacy entity
- Handle: name normalization, phone normalization (to 09XXXXXXXXX), email normalization
- Handle: encryption of sensitive fields in V2 schema
- Handle: chart number re-generation if needed

### Phase M4 — Shadow Migration (Parallel Run)
- Run transformation on a COPY of legacy data
- Validate row counts match
- Validate business records are consistent
- Validate referential integrity
- Validate no data loss

### Phase M5 — Security Verification
- Confirm all HIGHLY_SENSITIVE fields are encrypted in V2
- Confirm no sensitive data exists in plaintext in V2 schema
- Confirm no legacy security issues reproduced
- Independent verification (not self-review)

### Phase M6 — Functional Verification
- Validate core workflows against migrated data
- Patient lookup by name/phone HMAC/email HMAC
- Appointment history integrity
- Billing/payment history integrity
- Clinical records accessible

### Phase M7 — Cutover
- Maintenance window
- Final incremental data sync
- DNS/routing switch
- Legacy system set to read-only
- Monitor 48h before declaring success

### Phase M8 — Legacy Archival
- Legacy system archived (not deleted)
- Retained for legal retention period
- Access restricted to audit only

---

# PART 17 — DOCUMENTATION ARCHITECTURE

## 17.1 Required Documents

```
Systems/Clinic/docs/
├── README.md               (System overview)
├── PURPOSE.md              (Why this system exists)
├── GOALS.md                (Success criteria)
├── SCOPE.md                (In/out of scope)
├── ARCHITECTURE.md         (System architecture overview)
├── DATABASE.md             (Database schema documentation)
├── API.md                  (API overview and conventions)
├── IDENTITY.md             (Auth/identity architecture)
├── AUTHORIZATION.md        (Authorization architecture)
├── TENANCY.md              (Tenant model)
├── BRANCHES.md             (Branch model)
├── SECURITY.md             (Security architecture)
├── PRIVACY.md              (Privacy architecture)
├── CRYPTOGRAPHY.md         (Cryptographic inventory)
├── KEY-MANAGEMENT.md       (Key management runbook)
├── COMMUNICATION-CHANNELS.md (Channel architecture)
├── REALTIME.md             (WebSocket/Reverb architecture)
├── FILE-STORAGE.md         (S3/file security)
├── DEPLOYMENT.md           (Deployment guide)
├── TESTING.md              (Testing strategy)
├── THREAT-MODEL.md         (Full threat model)
├── INCIDENT-RESPONSE.md    (Incident runbooks)
├── DATA-RETENTION.md       (Retention policies)
├── MIGRATION.md            (Migration plan)
├── PROJECT-STATUS.md       (Current gate status)
├── CHANGELOG.md            (Change history)
├── TRACEABILITY.md         (Requirement to Test mapping)
├── domains/
│   ├── appointments.md
│   ├── billing.md
│   ├── clinical-records.md
│   ├── patients.md
│   ├── queue.md
│   ├── treatment.md
│   └── visits.md
├── decisions/              (Architecture Decision Records)
│   ├── ADR-0001-system-boundaries.md
│   ├── ADR-0002-mysql-8-4.md
│   ├── ADR-0003-laravel.md
│   ├── ADR-0004-tenant-isolation.md
│   ├── ADR-0005-branch-isolation.md
│   ├── ADR-0006-oidc-auth.md
│   ├── ADR-0007-jose.md
│   ├── ADR-0008-crypto-data-classification.md
│   ├── ADR-0009-channel-abstraction.md
│   └── ADR-0010-key-management.md
├── gates/
│   ├── GATE0-ARCHITECTURE-PART1-5.md     (THIS DOCUMENT SERIES)
│   ├── GATE0-ARCHITECTURE-PART6-10.md
│   ├── GATE0-ARCHITECTURE-PART11-19.md
│   └── GATE0-ARCHITECTURE-SUMMARY.md
├── runbooks/
│   ├── account-compromise.md
│   ├── key-compromise.md
│   ├── data-breach.md
│   ├── cross-tenant-bug.md
│   └── dependency-compromise.md
├── security/
│   ├── THREAT-MODEL.md
│   └── PENETRATION-TEST-PLAN.md
└── privacy/
    ├── DATA-CLASSIFICATION.md
    ├── RETENTION-POLICY.md
    └── PRIVACY-IMPACT-ASSESSMENT.md
```

---

# PART 18 — TESTING / SECURITY VERIFICATION STRATEGY

## 18.1 Test Categories

| Category | Framework | Purpose |
|---|---|---|
| Unit tests | Pest/PHPUnit | Domain logic, services, policies |
| Feature tests | Pest/PHPUnit | API endpoints, middleware, authorization |
| Security tests | Pest/PHPUnit | Tenant isolation, IDOR, privilege escalation |
| Integration tests | Pest/PHPUnit | DB constraints, transactions, concurrency |
| E2E tests | Playwright | Critical user workflows |
| Security E2E | Playwright | Cross-tenant attacks, session security |

## 18.2 Mandatory Security Tests (Must Pass Before Any Gate Closes)

TENANT ISOLATION:
- Tenant A user cannot access Tenant B patients -> 404 (not 403, to avoid confirming existence)
- Tenant A user cannot access Tenant B appointments
- Tenant A user cannot access Tenant B invoices
- Tenant A user cannot access Tenant B clinical records
- tenant_id manipulation via query parameter -> DENIED
- tenant_id manipulation via POST body -> DENIED

BRANCH ISOLATION:
- Branch 1 user cannot access Branch 2 queue -> DENIED
- Branch 1 user cannot access Branch 2 appointments
- branch_id manipulation -> DENIED unless user has membership in target branch

RESOURCE AUTHORIZATION (IDOR/BOLA):
- Patient A cannot view Patient B's records
- Patient A cannot view Patient B's appointments
- Patient A cannot view Patient B's invoices
- Staff cannot access another tenant's patients even by direct ID

AUTHENTICATION:
- Expired session -> DENIED
- Expired JWT -> DENIED
- Invalid JWT signature -> DENIED
- JWT with wrong issuer -> DENIED
- JWT with wrong audience -> DENIED
- JWT alg=none -> DENIED
- Tampered JWT claims -> DENIED

DUPLICATE IDENTITY:
- 20 concurrent registrations with same external identity -> exactly 1 user created
- Same email different casing -> treated as duplicate
- Same phone different format (e.g., +639XXXXXXXXX vs 09XXXXXXXXX) -> treated as duplicate

CONCURRENCY:
- 20 concurrent appointment bookings for same slot -> correct conflict handling
- Concurrent queue ticket claiming -> no duplicate queue number
- Concurrent invoice payment -> no double-charge

WEBHOOK SECURITY:
- Invalid webhook signature -> DENIED
- Replayed webhook (reused event_id) -> IGNORED (idempotent)
- Stale webhook (older than 5 min) -> DENIED
- Webhook with forged tenant_id -> resolved from channel config, not payload

PRIVILEGE ESCALATION:
- Patient cannot access staff endpoints
- Staff cannot assign roles to other users
- Tenant admin cannot access another tenant
- Mass assignment: role/tenant_id/is_admin ignored from POST body

STATE TRANSITIONS:
- Completed invoice cannot be re-completed
- Voided invoice cannot be paid
- Closed queue ticket cannot be re-opened via API

## 18.3 Security Test Example Pattern

```php
test('tenant A user cannot access tenant B patient', function () {
    $tenantA = Tenant::factory()->create();
    $tenantB = Tenant::factory()->create();

    $userA = User::factory()->withTenantMembership($tenantA)->create();
    $patientB = Patient::factory()->forTenant($tenantB)->create();

    $response = $this->actingAs($userA)
        ->withTenantContext($tenantA)
        ->getJson("/api/v1/patients/{$patientB->id}");

    // 404 not 403: avoids confirming the resource exists in another tenant
    $response->assertStatus(404);
});
```

## 18.4 Definition of Done (Per Feature)

A feature is COMPLETE only when ALL are true:

- [ ] Requirements documented
- [ ] Architecture documented (or existing docs updated)
- [ ] Implementation complete
- [ ] Authentication verified
- [ ] Authorization verified (Policy written and tested)
- [ ] Tenant isolation verified (test passes)
- [ ] Branch isolation verified (test passes)
- [ ] Resource authorization verified (IDOR test passes)
- [ ] Privacy reviewed (data classification documented)
- [ ] Cryptographic treatment documented
- [ ] Input validation tested
- [ ] Abuse controls tested (rate limiting)
- [ ] Concurrency tested (where applicable)
- [ ] Database constraints tested
- [ ] Audit logging tested
- [ ] All unit/feature tests pass
- [ ] All security tests pass
- [ ] Documentation updated
- [ ] Traceability updated
- [ ] ADR updated if required
- [ ] Independent review completed (not self-review)
- [ ] Human acceptance completed

---

# PART 19 — GATE ROADMAP

## Gate 0 — Architecture (CURRENT)

Deliverable: This architecture package (Parts 1-20 + Summary)
Acceptance: Human review and approval of all parts
Additions: Subscription lifecycle, expiration states, read-only mode, data export architecture.
Status: LOCKED — Human approval granted 2026-10-04

## Gate 1 — Foundation

Deliverables:
- Laravel project initialized at Systems/Clinic/
- Core database migrations (users, tenants, branches, memberships, external_identities)
- TenantContext and BranchContext (Eloquent global scope version)
- Authentication middleware (session-based, OIDC-ready structure)
- Subscription/entitlement domain interfaces (mock local provider)
  - `EffectiveAccess`
  - `SubscriptionState`
  - `EntitlementResolver`
  - `CapabilityResolver`
  - `DataExportAuthorization`
  - `TenantDataExport`
- Access-state middleware/service (`OperationalAccess` vs `ReadOnlyAccess`)
- Dynamic navigation capability model
- Basic CI pipeline (GitHub Actions: lint + test)

Acceptance criteria:
- Tenant isolation tests pass (all)
- Branch isolation tests pass (all)
- Authentication tests pass
- Entitlement bypass tests pass (unauthorized capabilities correctly fail)
- Zero security tests fail

## Gate 2 — Patient Domain

Deliverables:
- Patient registration (staff-side)
- Patient profile (view/edit)
- Household management
- Patient search (name, phone HMAC, email HMAC)
- Field-level encryption on patient PII (email, phone)
- Patient API (CRUD)

*Note: All domains from Gate 2 onward MUST respect Tenant authorization + Role/permission + Branch authorization + Subscription capability + Operational/read-only state.*

## Gate 3 — Appointments + Calendar

Deliverables:
- Doctor availability management
- Appointment booking (staff + public portal)
- Appointment confirmation tokens (one-time use, hashed)
- Appointment status state machine
- Calendar view API

## Gate 4 — Queue + Visits

Deliverables:
- Queue check-in (walk-in + scheduled)
- Queue ticket state machine with DB constraints
- Doctor workspace (open visit)
- Visit notes, summary, service recording
- Visit complete/revert

## Gate 5 — Clinical Records + Treatment

Deliverables:
- Medical records with encrypted PHI (AES-256-GCM)
- Odontogram
- Treatment cards + findings + plan items
- Digital index card (patient summary)

## Gate 6 — Billing + Packages

Deliverables:
- Invoice generation
- Payment recording + void
- Package enrollment + installment payments
- Orthodontic contracts

## Gate 7 — Communication + Notifications

Deliverables:
- NotificationService + all Channel adapters
- Email channel (appointment confirmations, reminders)
- SMS channel (gateway adapter)
- Push notifications (Web Push VAPID)
- In-app notifications

## Gate 8 — OIDC + Full Authentication

Deliverables:
- Full OIDC integration with Xoftware X
- External identity mapping (issuer+subject)
- MFA (TOTP + recovery codes)
- Session security (rotation, absolute timeout, invalidation)

## Gate 9 — Realtime + WebSocket

Deliverables:
- Laravel Reverb integration
- Queue realtime events (tenant+branch scoped)
- Notification bell realtime
- Channel authorization (branch/tenant enforced)

## Gate 10 — Reports + Settings + Admin

Deliverables:
- Appointment reports
- Billing reports
- Patient reports
- Clinic settings management
- User management
- Branch management

## Gate 11 — Data Export + Privacy

Deliverables:
- Data Export Service (asynchronous job)
- Tenant-scoped data gathering
- Encrypted zip generation
- Secure one-time download
- Privacy/Settings UI for export management

## Gate 12 — Xoftware X Integration

Deliverables:
- Xoftware X webhooks for subscription state
- Entitlements sync
- Live subscription capability resolver (replacing mock)

## Gate 13 — Data Migration

Deliverables:
- Migration scripts (Analyze -> Map -> Transform)
- Data validation
- Shadow run

## Gate 14 — Security Hardening

Deliverables:
- Full audit logging on all security events
- Rate limiting on all public/sensitive endpoints
- Webhook security finalized
- HTTP security headers finalized

## Gate 15 — E2E Regression

Deliverables:
- Playwright E2E suites
- Security E2E testing

## Gate 16 — Human Acceptance

Deliverables:
- UAT (User Acceptance Testing)
- Functional sign-off

## Gate 17 — Production Cutover

Deliverables:
- Production infrastructure (Docker + Nginx + MySQL + Redis)
- Secret management (Vault / KMS)
- Final data sync
- DNS switch

---

# PART 20 — SUBSCRIPTION LIFECYCLE, EXPIRATION & DATA PORTABILITY

## 20.1 Subscription Lifecycle vs Tenant Lifecycle

The architectural model definitively splits the physical existence of a tenant from its commercial subscription capability.

```text
                    XOFTWARE X
                        │
               Organization / Billing
                        │
                 Subscription
                        │
              Plan + Entitlements
                        │
                Effective Dates
                        │
                        ▼
              XOFTWARE CLINIC
                        │
                 ┌──────┴──────┐
                 │             │
              ACTIVE         EXPIRED
                 │             │
                 ▼             ▼
          FULL OPERATION    VIEW ONLY
                 │             │
          ┌──────┴──────┐      ├── View
          │             │      ├── Export
       Standard      Premium   ├── Subscription
          │             │      └── Renew
          │             │
          ▼             ▼
      Operations    Messenger
                    SMS
                    Phone
                    Advanced
                        │
                        ▼
                EFFECTIVE ACCESS
                        │
              ┌─────────┴─────────┐
              │                   │
           Backend             Dynamic UI
           Enforcement          Navigation
              │                   │
              └─────────┬─────────┘
                        ▼
                 Actual Capability
```

## 20.2 Read-Only Mode (Expired State)

An **Expired** subscription DOES NOT equal a deleted tenant.
An expired tenant transitions into a structurally enforced **Read-Only Mode**.

**Allowed (Read-Only Capabilities):**
- Login
- See subscription status / expiration date
- View existing clinic data, patients, appointments
- View clinical records (according to existing permissions)
- View billing history
- Download/export authorized data
- Contact support / Renew subscription

**Blocked (Write/Operational Capabilities):**
- Create/edit patients
- Create/reschedule appointments
- Queue operations
- Open/complete visits
- Create/modify clinical records
- Create invoices / record payments
- Send SMS / Messenger / Phone
- Upload new files
- Modify settings, users, or branches
- ANY state-changing business operation

## 20.3 Centralized Capability Enforcement

Expiration checks MUST NOT be scattered procedurally (`if ($tenant->expired) { abort(); }`).
Instead, an Access Decision evaluates multiple vectors to yield an **Effective Capability**:

`Effective Capability = Identity + Tenant Membership + [Conditional Branch Context] + Role/Permission + Resource Authorization + Entitlement + Subscription State`

An expired tenant natively resolves capabilities such that:
- `patients.view = true` (subject to resource authorization)
- `patients.create = false`
- `data.export = true`

**Architectural Invariant:** Expiration removes operational capability; it must never bypass normal authorization. (e.g. an expired tenant allows `patients.view`, but a user can only view the specific patients they are authorized to see).

## 20.4 Data Portability & Export Service

Data Export is a real domain, not a basic database dump.

**Export Authorization Constraints:**
The architecture explicitly isolates platform-level organizations from tenant-level operations:
`Xoftware X Organization ≠ Clinic Tenant ≠ Clinic Tenant org_owner`

Therefore, a "Xoftware X Organization Owner" must not accidentally inherit cross-system data-export authority. Export is strictly a tenant-level capability:
`Clinic Data Export -> Clinic Tenant Authorization -> Authorized Clinic Role -> Tenant-Scoped Export`

**Flow:**
1. Authorized Clinic Tenant Admin/Owner requests export.
2. Export Job Queue creates an asynchronous, strictly tenant-scoped gathering job.
3. Patient, clinical, and financial data is gathered.
4. Export is generated and encrypted.
5. Secure download is provided (with expiration).

An expired tenant CAN still request and download its own data to ensure zero "data hostage" scenarios.
Exports are strictly scoped to the Clinic Tenant. (If the Org owns a School Tenant, Clinic export does not contain School data).

## 20.5 Fallback Synchronization State

While Xoftware X is authoritative, Xoftware Clinic MUST retain enough locally synchronized subscription state (plan, status, effective_from, expires_at, grace_period, entitlement snapshot) to enforce expiration and access rules even if Xoftware X is temporarily unavailable.

If local state is entirely unknown and cannot be synced, the system MUST NOT grant premium or write capabilities, but should preserve access to Read-Only/Export functions if historically valid.
