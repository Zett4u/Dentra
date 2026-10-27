# GATE-5-COMMUNICATION-AND-INTEGRATION-ARCHITECTURE.md
**Xoftware X Clinic — Multitenant Communication, First-Party SMS Gateway & External Identity Provider Architecture**
**Status**: REVISION 3 — 🟢 LOCKED
**Date**: 2026-10-05

---

## 🔒 Architectural Mandate

Gate 5 governs **two separate integration domains** that must never be merged:

| Domain | Owns |
|---|---|
| **Identity / Authentication** | Who the user is, how they authenticated, what tenants they belong to |
| **Communication / Delivery** | How the system sends messages to users and patients via external channels |

OAuth callbacks are authentication events. SMS delivery failures are communication events. They must not share infrastructure, resolvers, or data models.

**The Meta boundary is explicitly dual:**
- `Facebook Login → Xoftware X → Universal Identity → Clinic` is an **identity** concern.
- `Clinic → Messenger Provider → Meta Messenger API` is a **communication** concern.
These are separate credentials, separate services, and must remain independent systems.

---

## 1. CRITICAL ARCHITECTURAL SEPARATION

### 1A. Identity Flow (Xoftware X owns this)

```
External Identity Provider (Google, Facebook, Microsoft)
                    ↓
               Xoftware X
          [OAuth/OIDC federation hub]
                    ↓
     Xoftware issues signed JWS/JWT — never passed through browser URL
                    ↓
                  Clinic
       [server-side authorization-code callback]
                    ↓
          JWS validation (JWKS, iss, aud, exp, jti, alg, kid)
                    ↓
          external_identities (issuer='xoftware_x', subject=sub)
                    ↓
               Clinic User record
                    ↓
           Tenant Membership resolution
                    ↓
               Role → Capability
                    ↓
            Resource Authorization
```

### 1B. Communication Flow (Clinic orchestrates this)

```
TenantContext
    ↓
Communication Policy
    ↓
Consent
    ↓
Template
    ↓
Quota
    ↓
NotificationDelivery
    ↓
Provider Config
    ↓
Credential
    ↓
Provider Account
    ↓
Webhook
    ↓
Delivery Reconciliation
    ↓
Audit
```

---

### 1C. TRUE MULTI-TENANT SAAS COMMUNICATION ISOLATION: INDEPENDENT BUSINESS CLINICS, NOT BRANCHES

Because Clinic is **true multi-tenant SaaS**, each tenant represents a **distinct, independent healthcare business or clinic**, not different branches of one business.

Communication is **never** designed as:
> *"Xoftware Clinic has one SMS account, one email account, one Messenger account."*

The architecture strictly mandates:
> **Every tenant independently controls its communication configuration, identity, sender, providers, credentials, templates, consent, quotas, and delivery policies.**

#### SaaS Communication Model

```text
                    XOFTWARE CLINIC
                  MULTI-TENANT SAAS
                         │
        ┌────────────────┼────────────────┐
        ↓                ↓                ↓
   TENANT A          TENANT B          TENANT C
   Dental Clinic     Medical Clinic    Skin Clinic
        │                │                │
   ┌────┼────┐      ┌────┼────┐      ┌────┼────┐
   ↓    ↓    ↓      ↓    ↓    ↓      ↓    ↓    ↓
 Email SMS Messenger Email SMS Messenger Email SMS Messenger
   │    │    │        │    │    │        │    │    │
   ↓    ↓    ↓        ↓    ↓    ↓        ↓    ↓    ↓
 Provider configs   Provider configs   Provider configs
 Credentials        Credentials        Credentials
 Templates          Templates          Templates
 Consent            Consent            Consent
 Quotas             Quotas             Quotas
```

#### Core Multi-Tenant Invariants

1. **Strict Resource Isolation Invariant:**
   > **Every communication provider configuration, credential, sender identity, template, consent record, quota, delivery, webhook reconciliation record, and communication policy belongs to exactly one Clinic tenant unless explicitly designated as a platform-level configuration. Tenant A's communication resources must never be reused, resolved, or authorized in Tenant B's context.**

2. **Tenant vs. Branch Scope Invariant:**
   > **A Clinic tenant is an independent business customer. Branches are subdivisions of that tenant and are not communication tenants. Communication configuration is tenant-scoped by default; branch-specific configuration is permitted only when explicitly supported by the communication policy.**

   ```text
   Xoftware Clinic
      ├── Tenant A (Independent Business)
      │     ├── Branch 1
      │     └── Branch 2
      │
      ├── Tenant B (Independent Business)
      │     ├── Branch 1
      │     └── Branch 2
      │
      └── Tenant C (Independent Business)
   ```
   **Tenant A ≠ Tenant B.** (Strict security & data boundary: zero sharing or leakage).  
   **Tenant A Branch 1 = same business/security tenant as Tenant A Branch 2.**

#### Comprehensive Scope Isolation Table

| Communication Resource | Scope | Isolation Mechanism |
|---|---|---|
| **Email provider** | Tenant | `tenant_provider_configs.tenant_id` + BYO credentials |
| **SMS provider** | Tenant | `tenant_provider_configs.tenant_id` + BYO / Gateway credentials |
| **Messenger/Meta account** | Tenant | `tenant_provider_configs.tenant_id` + Meta page credentials |
| **Web Push configuration** | Tenant | `tenant_provider_configs.tenant_id` + VAPID credentials |
| **Sender identity** | Tenant | `tenant_provider_configs.sender_identity` |
| **Provider credentials** | Tenant | `tenant_provider_credentials.provider_config_id` → `tenant_id` |
| **Templates** | Tenant | `notification_templates.tenant_id` (fallback to platform-null) |
| **Consent** | Tenant + Patient | `communication_consents.tenant_id` + `patient_id` |
| **Quotas** | Tenant | `tenant_message_quotas.tenant_id` + `period_month` |
| **Delivery records** | Tenant | `notification_deliveries.tenant_id` |
| **Provider webhooks** | Tenant | `provider_delivery_events.tenant_id` + provider account mapping |
| **Communication policies** | Tenant | `TenantContext` + `TenantMembership` |
| **Audit events** | Tenant | `communication_consent_events.tenant_id` |
| **Notification preferences** | Tenant | `TenantContext` + patient preferences |
| **Fallback chains** | Tenant | `tenant_provider_configs.priority` per channel |
| **Communication history** | Tenant | Scoped queries via `notification_deliveries.tenant_id` |

*Platform-level defaults can exist, but **a platform default is a provider service available to a tenant, not shared business data between tenants.***

---

## 2. EXISTING RUNTIME CONTRACTS — EXTENDED

The following Gate 2 elements are locked and unchanged. Gate 5 extends `ProviderResult` with one additive factory method.

| Component | Contract |
|---|---|
| `ChannelProviderInterface` | `send(NotificationDelivery $delivery): ProviderResult` |
| `ChannelProviderResolver` | `register(string $channel, ChannelProviderInterface $provider)` / `resolve(string $channel)` |
| `DeliveryExecutionService` | Calls `$resolver->resolve($delivery->channel)->send($delivery)` |
| `notification_deliveries` | `channel`, `recipient_reference`, `idempotency_key`, `status`, `provider_message_id`, `claim_token` |

### 2A. ProviderResult — Formal Four-State Contract

`ProviderResult` is formally extended to four states. This is the complete, locked contract:

```php
final class ProviderResult
{
    // State 1: Provider accepted the message and confirmed handoff
    public static function success(string $providerMessageId): self;

    // State 2: Transient failure — retry on same driver via lease mechanism
    public static function retryableFailure(string $reason): self;

    // State 3: Definitive failure — provider rejected; fallback to next driver allowed
    public static function terminalFailure(string $reason): self;

    // State 4: NEW (Gate 5) — message was sent to carrier but delivery not confirmed
    // Do NOT fall back immediately. Reconcile via provider webhook first.
    public static function uncertainDelivery(string $reason, ?string $partialMessageId = null): self;
}
```

`DeliveryExecutionService` handles all four states inline — no second state machine is introduced:

| Result | DeliveryExecutionService action |
|---|---|
| `success` | Set `status=sent`, record `provider_message_id`, increment quota |
| `retryableFailure` | Release lease; row returns to `failed_retryable` for retry |
| `terminalFailure` | Set `status=failed_terminal`; trigger next driver in chain if available |
| `uncertainDelivery` | Set `status=sent`, `delivery_outcome=uncertain`; start reconciliation window; no fallback yet |

**Gate 5 providers implement `ChannelProviderInterface` and nothing else.** No new delivery state machine.

---

## 3. PROVIDER ABSTRACTION ARCHITECTURE

### 3A. TenantAwareChannelProvider Pattern

```php
interface TenantChannelProviderInterface extends ChannelProviderInterface
{
    // Inherits: send(NotificationDelivery $delivery): ProviderResult
    // Reads TenantContext::require() internally to resolve credentials and provider account
}
```

**Internal resolution:**

```
TenantAwareEmailProvider::send(NotificationDelivery $delivery)
    ↓
TenantContext::require() → $tenantId
    ↓
TenantProviderConfigRepository::resolveChain($tenantId, 'email')
    → returns ordered TenantProviderConfig[] by priority
    ↓
ProviderDriverFactory::make($configs[0]) → ConcreteEmailDriver
    ↓
ConcreteEmailDriver::dispatch($delivery, $config) → ProviderResult
```

### 3B. Provider Driver Registry

```
Channel: email
  Drivers: mailgun, postmark, ses, smtp, platform_default

Channel: sms
  Drivers: xoftware_gateway, twilio, globe, semaphore, platform_default

Channel: messenger
  Drivers: meta_messenger_api, platform_default

Channel: push
  Drivers: web_push_vapid (existing Gate 2 stub, now concrete)
```

### 3C. Platform Default vs BYO

| Mode | Credential source |
|---|---|
| `platform_default` | KMS-managed platform secret; shared Xoftware X account |
| `byo` | AES-256-GCM encrypted in `tenant_provider_credentials` |

---

## 4. DATABASE SCHEMA

### 4A. `tenant_provider_configs` — Provider Registry

Supports multiple ordered providers per tenant per channel. `provider_account_id` is the canonical provider-side account identifier used for webhook routing reconciliation.

```sql
CREATE TABLE tenant_provider_configs (
    id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id           BIGINT UNSIGNED NOT NULL,
    channel             ENUM('email','sms','messenger','push') NOT NULL,
    driver              VARCHAR(64) NOT NULL,
    mode                ENUM('platform_default','byo') NOT NULL DEFAULT 'platform_default',
    priority            TINYINT UNSIGNED NOT NULL DEFAULT 1,
    -- Canonical provider-side account identity
    -- e.g. Mailgun domain, Twilio AccountSID, Xoftware client_id
    -- Used to disambiguate webhook events when a tenant has multiple configs for the same driver
    provider_account_id VARCHAR(255) NOT NULL,
    sender_identity     VARCHAR(255) NULL,
    status              ENUM('active','retiring','revoked') NOT NULL DEFAULT 'active',
    created_at          TIMESTAMP NULL,
    updated_at          TIMESTAMP NULL,

    UNIQUE KEY uq_tenant_channel_priority (tenant_id, channel, priority),
    INDEX idx_tpc_tenant_channel (tenant_id, channel),
    -- Enables O(1) webhook-to-config resolution
    INDEX idx_tpc_provider_account (provider_account_id),
    CONSTRAINT fk_tpc_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
```

**Webhook → config resolution path:**
`provider_delivery_events.provider_account_id` → `tenant_provider_configs.provider_account_id` → `tenant_id`. This is an unambiguous join even when a tenant has multiple configurations for the same driver.

### 4B. `tenant_provider_credentials` — Versioned Credential Store

```sql
CREATE TABLE tenant_provider_credentials (
    id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    provider_config_id    BIGINT UNSIGNED NOT NULL,
    credential_version    SMALLINT UNSIGNED NOT NULL DEFAULT 1,
    encryption_algorithm  VARCHAR(32) NOT NULL DEFAULT 'AES-256-GCM',
    key_purpose           VARCHAR(64) NOT NULL DEFAULT 'provider_credential',
    key_version           VARCHAR(64) NOT NULL,
    -- Self-describing encrypted envelope; IV/nonce prepended
    credentials_enc       TEXT NOT NULL,
    lifecycle             ENUM('active','active_rotating','retiring','revoked') NOT NULL DEFAULT 'active',
    rotation_initiated_at TIMESTAMP NULL,
    retiring_at           TIMESTAMP NULL,
    revoked_at            TIMESTAMP NULL,
    created_at            TIMESTAMP NULL,
    updated_at            TIMESTAMP NULL,

    UNIQUE KEY uq_provider_credential_version (provider_config_id, credential_version),
    CONSTRAINT fk_cred_config FOREIGN KEY (provider_config_id)
        REFERENCES tenant_provider_configs(id)
);
```

**Credential lifecycle states:**

| State | New deliveries | In-flight retries at claim time |
|---|---|---|
| `active` | Use this | Use this |
| `active_rotating` | Use newest | Use credential in use at claim time |
| `retiring` | Use newest `active_rotating` | Still valid |
| `revoked` | Never | Never — reschedule delivery |

### 4C. `communication_consents` — Current Consent State (read index)

```sql
CREATE TABLE communication_consents (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id       BIGINT UNSIGNED NOT NULL,
    patient_id      BIGINT UNSIGNED NOT NULL,
    channel         ENUM('email','sms','messenger','push') NOT NULL,
    status          ENUM('granted','denied','withdrawn') NOT NULL DEFAULT 'granted',
    contact_hmac    VARCHAR(64) NOT NULL,
    last_event_id   BIGINT UNSIGNED NULL,
    updated_at      TIMESTAMP NULL,
    created_at      TIMESTAMP NULL,

    UNIQUE KEY uq_consent_current (tenant_id, patient_id, channel),
    INDEX idx_consent_lookup (tenant_id, channel, contact_hmac),
    CONSTRAINT fk_consent_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
```

### 4D. `communication_consent_events` — Immutable Audit History

```sql
CREATE TABLE communication_consent_events (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id       BIGINT UNSIGNED NOT NULL,
    patient_id      BIGINT UNSIGNED NOT NULL,
    channel         ENUM('email','sms','messenger','push') NOT NULL,
    event_type      ENUM('granted','withdrawn','denied','provider_opt_out','staff_recorded','system') NOT NULL,
    source          ENUM('patient_portal','staff_recorded','provider_opt_out','system','api') NOT NULL,
    actor_user_id   BIGINT UNSIGNED NULL,
    contact_hmac    VARCHAR(64) NOT NULL,
    evidence_ref    VARCHAR(255) NULL,
    occurred_at     TIMESTAMP NOT NULL,
    created_at      TIMESTAMP NULL,

    INDEX idx_consent_events_patient (tenant_id, patient_id, channel),
    INDEX idx_consent_events_occurred (tenant_id, occurred_at),
    CONSTRAINT fk_ce_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
    -- Intentionally no UNIQUE: all events are retained permanently. No DELETE/UPDATE ever.
);
```

### 4E. `provider_delivery_events` — Provider Webhook Log

```sql
CREATE TABLE provider_delivery_events (
    id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id           BIGINT UNSIGNED NOT NULL,
    channel             ENUM('email','sms','messenger','push') NOT NULL,
    driver              VARCHAR(64) NOT NULL,
    provider_account_id VARCHAR(128) NOT NULL,
    provider_message_id VARCHAR(255) NOT NULL,
    event_type          VARCHAR(64) NOT NULL,
    raw_payload_hash    CHAR(64) NOT NULL,
    processed_at        TIMESTAMP NULL,
    created_at          TIMESTAMP NULL,

    -- Includes provider identity to prevent cross-provider ID collisions
    UNIQUE KEY uq_provider_event (provider_account_id, provider_message_id, event_type),
    INDEX idx_provider_msg (provider_account_id, provider_message_id),
    CONSTRAINT fk_pde_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
```

### 4F. `notification_templates` — PHI-Safe Template Registry

```sql
CREATE TABLE notification_templates (
    id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id        BIGINT UNSIGNED NULL,  -- NULL = platform-level template
    template_key     VARCHAR(128) NOT NULL,
    channel          ENUM('email','sms','messenger','push') NOT NULL,
    subject_template VARCHAR(255) NULL,
    body_template    TEXT NOT NULL,
    -- JSON array of permitted variable keys for this template
    -- e.g. ["clinic_name","appointment_date","appointment_time","secure_action_url"]
    allowed_variables JSON NOT NULL,
    is_active        TINYINT(1) NOT NULL DEFAULT 1,
    created_at       TIMESTAMP NULL,
    updated_at       TIMESTAMP NULL,

    UNIQUE KEY uq_template (tenant_id, template_key, channel)
);
```

### 4G. `tenant_message_quotas` — Four-Counter Usage Tracking

```sql
CREATE TABLE tenant_message_quotas (
    id                          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id                   BIGINT UNSIGNED NOT NULL,
    channel                     ENUM('email','sms','messenger','push') NOT NULL,
    period_start                DATE NOT NULL,
    quota_limit                 INT UNSIGNED NOT NULL,
    attempt_count               INT UNSIGNED NOT NULL DEFAULT 0,
    successful_submission_count INT UNSIGNED NOT NULL DEFAULT 0,
    provider_billable_count     INT UNSIGNED NOT NULL DEFAULT 0,
    delivery_confirmed_count    INT UNSIGNED NOT NULL DEFAULT 0,

    UNIQUE KEY uq_quota_period (tenant_id, channel, period_start),
    CONSTRAINT fk_quota_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);
```

---

## 5. PHI EXCLUSION ARCHITECTURE

### 5A. Non-Negotiable Rule

> **No PHI may be transmitted in the body of any Email, SMS, Messenger, or Push notification.**

### 5B. Primary Control: Approved Template System

The fundamental PHI protection is template-based. Pattern matching on arbitrary text cannot reliably detect all PHI.

```
Notification trigger
      ↓
TemplateRenderer::render(
    templateKey: 'appointment_reminder',
    channel: 'sms',
    variables: [
        'clinic_name'       => $tenant->name,
        'appointment_date'  => $instance->scheduled_date->format('M j'),
        'appointment_time'  => $instance->scheduled_date->format('g:i A'),
        'secure_action_url' => $tokenService->generateSecureActionUrl($instance),
    ]
)
      ↓
Validates: all supplied variable keys are in template's allowed_variables JSON
Rejects: any variable key NOT on the allowlist → TemplateVariableViolationException
      ↓
Rendered safe body → passed to NotificationDelivery
```

**Variables permanently forbidden from any external channel allowlist:**
`diagnosis`, `icd_code`, `procedure`, `procedure_code`, `prescription`, `medication`, `dosage`, `lab_result`, `test_result`, `medical_notes`, `clinical_notes`, `chart_number`, `patient_id`, `doctor_specialty`, `insurance_amount`, `billing_amount`

### 5C. Defense-in-Depth: Secondary Content Gate

`PhiLeakDetector::scan(string $body)` runs after template rendering as a secondary layer. It does not replace the template system. If it fires, it signals a template misconfiguration. Delivery terminates as `terminal_failure`, a `CRITICAL` audit event is raised, and human review is required. This gate must never fire in normal operation.

### 5D. Secure Portal Link Pattern

```
Capability token:
- Short-lived: 24h (email), 4h (SMS/Messenger)
- Single-use: invalidated on first authenticated portal access
- Bound to: patient_id, tenant_id, notification_id, expires_at
- PHI retrieved from MySQL only after patient authenticates in portal
```

---

## 6. CONSENT AND OPT-OUT ARCHITECTURE

### 6A. Three-Point Consent Enforcement

Consent is checked at **two points** and enforced at a **third**:

```
Point 1: Before delivery record creation (NotificationOrchestratorService)
         ConsentService::assertConsentGranted(tenantId, patientId, channel)
         → ConsentDeniedException = terminal_failure, no delivery record created

Point 2: Before provider dispatch (DeliveryExecutionService, after lease claim)
         ConsentService::assertConsentGranted(tenantId, patientId, channel)
         → ConsentWithdrawnException = terminal_failure on existing delivery record
         This catches consent changes that occurred during queue delay.

Point 3 (passive): Provider opt-out webhooks update consent state asynchronously
         Future deliveries fail at Point 1.
```

### 6B. Consent State Transitions

Every consent change appends a new `communication_consent_events` row and updates the `communication_consents` current-state row atomically. The event table is the authoritative audit trail; the consents table is the operational read index.

### 6C. Provider Opt-Out Webhook Processing

1. Verify provider webhook signature
2. Extract provider's recipient reference
3. Compute `contact_hmac` — never store raw email/phone
4. Lookup `communication_consents` by `contact_hmac`
5. Append `provider_opt_out` event to `communication_consent_events`
6. Update `communication_consents.status = 'withdrawn'`

### 6D. Philippine DPA Compliance

- All events include `source`, `evidence_ref`, `occurred_at`
- Consent withdrawal processed within 24 hours
- `communication_consent_events` is immutable — no DELETE, no UPDATE, ever

---

## 7. XOFTWARE-OWNED FIRST-PARTY SMS GATEWAY

### 7A. Clinic-Side Architecture

```
DeliveryExecutionService
      ↓
TenantAwareSmsProvider
      ↓
XoftwareGatewayDriver::dispatch(NotificationDelivery $delivery)
      ↓
Resolve recipient_token from Xoftware X PII API (see 7B)
      ↓
POST https://gateway.xoftware.app/v1/send (TLS 1.3)
      ↓
ProviderResult
```

### 7B. Recipient Token Protocol — Single-Use, Bound

Before each dispatch, Clinic calls the Xoftware X PII Resolution API:

```
POST https://identity.xoftware.app/v1/recipient-tokens
Authorization: Bearer <clinic_service_token>
Body: { patient_id, tenant_id, channel: "sms", purpose: "sms_delivery" }

Response: {
    recipient_token: "<opaque_token>",
    expires_at: <unix_ts + 300>,   // 5-minute TTL
    single_use: true
}
```

**Recipient token properties (all mandatory):**
- **Opaque**: no decodable patient information
- **Short-lived**: max 5-minute TTL from issuance to gateway redemption
- **Single-purpose**: bound to `channel=sms` and `purpose=sms_delivery`
- **Tenant-bound**: can only be redeemed by requests from the issuing tenant's `client_id`
- **Patient-bound**: resolves to exactly one phone number; cannot be transferred
- **Single-use**: gateway invalidates on first redemption; a second redemption attempt returns `410 Gone`

### 7C. Clinic → Gateway Request Security

All requests from Clinic to the Xoftware Gateway must satisfy:

| Control | Requirement |
|---|---|
| Transport | TLS 1.3; TLS 1.2 only with approved cipher suites (no RC4, no CBC) |
| Request signature | `HMAC-SHA256(canonical_request, client_secret)` — see canonical form below |
| Canonical request | `HTTP_METHOD\nURL_PATH\ntimestamp\nclient_id\nidempotency_key\nrecipient_token` (fields joined with `\n`, lowercase, no trailing whitespace) |
| Timestamp freshness | `X-Timestamp` must be within ±60 seconds of gateway server time |
| Replay protection | Gateway enforces `UNIQUE(client_id, idempotency_key)` with TTL = max message retention window |
| Signature comparison | Constant-time comparison; not string equality (`hash_equals()`) |
| Correlation | Every request carries `X-Correlation-ID` (UUID); logged end-to-end |
| Key rotation | `client_secret` supports rotation with 24h grace period (mirrors credential lifecycle) |
| Client revocation | Gateway can revoke `client_id`; in-flight accepted messages are completed; new requests rejected immediately |
| Rate limiting | Per `client_id` rate limit enforced at gateway ingress; returns `429` with `Retry-After` |
| Authorization scope | Gateway validates that `client_id` can only dispatch on behalf of its registered `tenant_id`; cross-tenant dispatch is rejected with `403` |

### 7D. Xoftware Gateway Internal Architecture Boundary

Clinic only needs the API contract. The gateway's internal design is a separate architecture gate. The following are **required gateway capabilities** that Clinic's implementation depends on:

| Concern | Required |
|---|---|
| Tenant boundary | Each Clinic tenant → unique `client_id` / `client_secret` |
| Device enrollment | Android devices register; issued a signed device certificate |
| Device identity | Unique `device_id` per physical device |
| Device-to-tenant mapping | Device can serve multiple tenants; routing by message metadata |
| Device revocation | Certificate revocation; in-flight jobs redistributed |
| Job claiming | Atomic lease prevents double-claiming |
| Replay protection | `UNIQUE(client_id, idempotency_key)` |
| Device offline | Unclaimed jobs remain in queue; expired leases reclaimed |
| Duplicate SMS prevention | Android ACK is idempotent |
| Android authentication | Device certificate + rotating device token |
| Device compromise | Revocation + redistribution + audit alert |
| Carrier reconciliation | Android reports carrier ACK/NACK → gateway fires webhook back to Clinic |
| Uncertain delivery | Gateway returns `uncertain_delivery` when SMS sent but carrier ACK not received |

---

## 8. SMS DELIVERY UNCERTAINTY AND FALLBACK STRATEGY

### 8A. The Uncertainty Problem

An SMS provider or gateway timeout does **not** mean the SMS was not sent. Immediate fallback risks duplicate delivery.

### 8B. Full Four-State ProviderResult (see Section 2A)

### 8C. Fallback Policy By Result Type

| Result | Meaning | Action |
|---|---|---|
| `success` | Provider confirmed handoff | Done |
| `retryableFailure` | Transient error | Retry same driver via lease |
| `terminalFailure` | Provider definitively rejected | Fallback to next driver in chain |
| `uncertainDelivery` | Sent to carrier; ACK not confirmed | **No immediate fallback.** Open reconciliation window (default: 30 min). Wait for provider webhook. |

**Reconciliation window outcomes:**
- Webhook `delivered` → set `delivery_outcome=delivered`; done
- Webhook `failed` → set `delivery_outcome=confirmed_failed`; fallback to next driver now allowed
- No webhook within window → escalate to tenant-configured policy (human review or configured fallback)

### 8D. Fallback Chain

Ordered by `priority` in `tenant_provider_configs`. Fallback traverses the chain only on `terminalFailure` or confirmed `uncertainDelivery → confirmed_failed`.

### 8E. Cross-Channel Fallback

Not automatic. Explicitly opt-in per tenant communication policy.

---

## 9. EXTERNAL IDENTITY PROVIDER INTEGRATION

### 9A. Governing Principle

Clinic does not federate with Google, Facebook, or Microsoft directly. All external OAuth/OIDC flows terminate at Xoftware X. Xoftware X issues a standard JWS-signed JWT. Clinic validates via Xoftware X JWKS.

### 9B. OAuth Callback Transport — Server-Side Code Exchange

The Xoftware X JWT must **never appear in a browser URL**. The callback flow uses a server-side handoff:

```
1. User completes OAuth at Xoftware X
2. Xoftware X issues a short-lived one-time authorization code (not the JWT itself)
   and redirects browser to: https://clinic.app/auth/callback?code=<one_time_code>&state=<csrf_token>
3. Clinic browser callback page makes a server-side POST to itself:
   POST /auth/xoftware-callback { code, state }
4. Clinic backend calls Xoftware X token endpoint server-to-server:
   POST https://identity.xoftware.app/v1/token { code, client_id, client_secret }
   → Response: { id_token: "<JWS JWT>" }
5. Clinic validates the JWT (see 9C)
6. JWT is discarded immediately after validation; never persisted
7. Clinic issues Sanctum token to client
```

This prevents the JWT from appearing in browser history, server logs, or referrer headers.

### 9C. JWT Validation Requirements (all mandatory)

| Check | Implementation |
|---|---|
| `alg` allowlist | Only `RS256`, `ES256`. Reject `none`, `HS256`, any other. |
| `iss` | Must equal `https://identity.xoftware.app` (config-locked) |
| `aud` | Must equal Clinic's own base URL (config-locked) |
| `kid` | Must match a key in JWKS; unknown `kid` triggers one JWKS refresh then reject |
| Signature | Verify against JWKS public key for `kid` |
| `exp` | Must not be expired (±30s clock skew) |
| `iat` | Must not be in the future (±30s) |
| `jti` | Reject if seen within `exp` window — Redis set with TTL = JWT TTL |
| Key rotation | JWKS cached; refreshed on unknown `kid`; hard cache TTL: 5 minutes |

### 9D. Login Flow

```
JWT validated → extract sub (xoftware_user_id)
      ↓
SELECT * FROM external_identities
WHERE issuer='xoftware_x' AND subject=sub
      ↓
Found → map to existing User
Not found → create User + external_identity (first login)
      ↓
Issue Sanctum token; discard JWT
```

### 9E. What Clinic Must Never Do

- Initiate OAuth flows directly with Google/Facebook/Microsoft
- Store OAuth `access_token` or `refresh_token` from external providers
- Expose an OIDC discovery endpoint or act as an authorization server
- Persist the Xoftware X JWT after validation
- Accept `alg: none` or `alg: HS256` tokens
- Use `email` claim to automatically merge or link accounts

### 9F. Token Lifecycle

| Token | Owner | TTL | Storage |
|---|---|---|---|
| Xoftware one-time auth code | Xoftware X | 60s | In-flight only |
| Xoftware X JWT | Xoftware X | 5 min | In-flight only; never persisted |
| Clinic Sanctum API token | Clinic | 30d (configurable) | `personal_access_tokens` |
| External provider OAuth token | Xoftware X | Provider-defined | Xoftware X only |

---

## 10. SECRET MANAGEMENT AND KEY MANAGEMENT

### 10A. Production Secret Architecture

> **`.env` is a local development mechanism only.** Production uses KMS/HSM.

```
KMS / HSM (AWS KMS, GCP Cloud KMS, or approved equivalent)
      ↓
Platform master key (never leaves KMS)
      ↓
Application calls KMS API for encryption/decryption
      ↓
Per-tenant AES-256-GCM credential encryption
```

### 10B. Credential Encryption Envelope (self-describing)

```json
{
  "alg": "AES-256-GCM",
  "key_purpose": "provider_credential",
  "key_version": "kms-key-2026-q4",
  "credential_version": 2,
  "iv": "<base64 nonce>",
  "ciphertext": "<base64 encrypted credential JSON>"
}
```

The `key_version` enables zero-downtime key rotation.

### 10C. Credential Rotation Lifecycle

```
Rotation initiated
      ↓
New credential: lifecycle='active_rotating', version=N+1
Old credential: lifecycle='retiring'
      ↓
Grace period: 24h
  New deliveries → use version N+1
  In-flight retries → use credential at claim time (retiring still valid)
      ↓
After 24h
  Version N → lifecycle='revoked', revoked_at=now()
  Version N+1 → lifecycle='active'
      ↓
Revoked blob retained for audit; KMS key reference revoked
```

### 10D. JWKS Key Rotation (Xoftware X)

- Clinic caches JWKS with 5-minute TTL
- On unknown `kid`: refresh JWKS once, then reject if still unknown
- Old keys remain in JWKS for at least JWT max TTL after rotation

### 10E. Zero-Secret-in-Logs Invariant

- No credential or API key in `notification_deliveries.last_error`
- No credential in application logs at any level
- Provider SDK exceptions are intercepted and stripped before propagation

---

## 11. DELIVERY OBSERVABILITY AND STATUS RECONCILIATION

### 11A. Provider Webhook Ingestion Pipeline

```
POST /api/v1/webhooks/provider/{channel}/{driver}
      ↓
ValidateProviderWebhookSignature middleware
      ↓
ProviderWebhookProcessor::ingest($channel, $driver, $payload)
      ↓
Extract: provider_account_id, provider_message_id, event_type
      ↓
Idempotency: UNIQUE(provider_account_id, provider_message_id, event_type)
      ↓
DeliveryStatusReconciler::reconcile(...)
  → lookup notification_deliveries by provider_message_id + provider_account_id
  → update delivery_outcome
  → if bounced/complained → ConsentService::recordProviderOptOut()
  → if uncertain+delivered → close reconciliation window
  → if uncertain+failed → allow fallback
      ↓
AuditLog entry
```

### 11B. `delivery_outcome` Extension

```sql
ALTER TABLE notification_deliveries
ADD COLUMN delivery_outcome
    ENUM('delivered','bounced','complained','unsubscribed','uncertain',
         'confirmed_failed','unknown')
    NULL DEFAULT NULL
AFTER provider_message_id;
```

---

## 12. QUOTA ENFORCEMENT — ATOMIC RESERVATION

### 12A. Quota Race Condition — Atomic Reservation Pattern

A two-step check-then-increment introduces a TOCTOU race condition in a concurrent worker fleet. Quota enforcement must be a **single atomic operation**:

```sql
-- Attempt atomic reservation
-- Succeeds only if sent_count < quota_limit
UPDATE tenant_message_quotas
SET successful_submission_count = successful_submission_count + 1
WHERE tenant_id = ?
  AND channel = ?
  AND period_start = CURDATE()
  AND successful_submission_count < quota_limit;

-- Check rows affected
-- 0 rows affected = quota exceeded → terminal_failure
-- 1 row affected = reservation granted → proceed with dispatch
```

If no row exists for the current period, insert first with `attempt_count=0` then attempt the UPDATE. The full sequence is:

```php
QuotaEnforcementService::reserveOrFail(
    tenantId: $tenantId,
    channel: $channel
): void  // throws QuotaExceededException if rows_affected = 0 → terminal_failure
```

This is the only quota check before dispatch. No separate `assertQuotaAvailable` + later increment — those two steps are collapsed into one.

### 12B. Four-Counter Semantics

| Counter | Incremented when |
|---|---|
| `attempt_count` | Delivery dispatched to any provider |
| `successful_submission_count` | Provider returns `success()` — used for quota enforcement |
| `provider_billable_count` | Provider webhook confirms carrier acceptance |
| `delivery_confirmed_count` | Provider webhook confirms handset delivery |

### 12C. MySQL is Authoritative

No Redis-only quota counters. Redis may cache counts for display; MySQL is the enforcement layer.

---

## 13. AUDIT REQUIREMENTS

| Event | Required fields |
|---|---|
| Delivery dispatched | `tenant_id`, `channel`, `idempotency_key`, `recipient_hmac` |
| Template rendered | `tenant_id`, `template_key`, `channel`, `variable_keys_used` |
| Consent pre-check (pre-creation) | `tenant_id`, `patient_id`, `channel`, `result` |
| Consent re-check (pre-dispatch) | `tenant_id`, `patient_id`, `channel`, `delivery_id`, `result` |
| Quota reservation | `tenant_id`, `channel`, `current_count`, `limit`, `result` |
| Provider credential resolved | `tenant_id`, `channel`, `driver`, `mode`, `credential_version` |
| Provider delivery success | `tenant_id`, `provider_message_id`, `channel`, `driver` |
| Provider delivery failure | `tenant_id`, `error_category`, `channel`, `driver` |
| Uncertain delivery opened | `tenant_id`, `delivery_id`, `channel`, `driver` |
| Provider webhook received | `tenant_id`, `event_type`, `provider_account_id`, `provider_message_id` |
| Opt-out processed | `tenant_id`, `patient_id`, `channel`, `source`, `evidence_ref` |
| Consent event recorded | `tenant_id`, `patient_id`, `channel`, `event_type`, `source` |
| Credential created/rotated | `tenant_id`, `channel`, `actor_user_id`, `new_version` |
| Credential revoked | `tenant_id`, `channel`, `revoked_version`, `actor_user_id` |
| PHI leak blocked (secondary gate) | `tenant_id`, `channel`, `delivery_id`, severity=CRITICAL |
| JWT validation failure | `failure_reason`, `iss`, `kid` |
| New external identity linked | `tenant_id`, `user_id`, `issuer` |
| Gateway request sent | `tenant_id`, `idempotency_key`, `correlation_id`, `driver` |
| Recipient token issued | `tenant_id`, `channel` (no patient_id in log) |

---

## 14. ARCHITECTURE INTEGRITY INVARIANTS

1. **Clinic never talks directly to Google/Facebook/Microsoft OAuth endpoints.**
2. **Facebook Login (identity) and Meta Messenger (communication) are entirely separate credentials and services.**
3. **Xoftware X JWT is delivered server-to-server via code exchange — never in browser URL.**
4. **Algorithm allowlist: RS256 and ES256 only. `alg:none` and `HS256` are permanently forbidden.**
5. **No PHI in external message bodies. The template allowlist system is the primary enforcement.**
6. **Template variable keys not on the allowlist are rejected at render time — hard failure.**
7. **Consent is checked twice: before delivery creation, and again immediately before provider dispatch.**
8. **All consent state changes are recorded as immutable events in `communication_consent_events`. No DELETE. No UPDATE.**
9. **Quota enforcement is a single atomic MySQL UPDATE. No two-step check-then-increment.**
10. **Provider credentials are AES-256-GCM encrypted with KMS-managed keys; never stored or logged in plaintext.**
11. **Credential rotation uses a 24h grace period; in-flight deliveries are never hard-cut.**
12. **MySQL is authoritative for quota, delivery state, consent state, and credential lifecycle.**
13. **Gate 5 providers implement `ChannelProviderInterface` only — no new delivery state machines.**
14. **Provider webhooks are idempotent: UNIQUE(provider_account_id, provider_message_id, event_type).**
15. **SMS uncertain-delivery does not trigger immediate fallback. Reconcile via webhook first.**
16. **Xoftware Gateway receives recipient_token, not a raw phone number. Recipient token is single-use, 5-minute TTL.**
17. **No direct database access between Clinic and Xoftware X. All cross-system calls use authenticated APIs.**
18. **Gateway requests use canonical request signing with constant-time comparison and replay protection.**

---

## 15. ACCEPTANCE CRITERIA

| # | Test case |
|---|---|
| G5-1 | BYO Mailgun tenant sends email via that credential, not platform default |
| G5-2 | Tenant with no provider config falls back to platform default |
| G5-3 | Primary driver `terminalFailure` → fallback to next driver in chain |
| G5-4 | `uncertainDelivery` result does NOT trigger immediate fallback |
| G5-5 | `uncertainDelivery` + `confirmed_failed` webhook → fallback now permitted |
| G5-6 | Consent withdrawn between delivery creation and dispatch → dispatch blocked at re-check |
| G5-7 | Patient with withdrawn consent → delivery creation blocked at pre-check |
| G5-8 | Provider opt-out webhook → `communication_consent_events` row appended + future deliveries blocked |
| G5-9 | Consent state changes are reflected in `communication_consent_events` (append-only, no deletes) |
| G5-10 | Template with unlisted variable key → render rejected |
| G5-11 | Quota at limit → atomic `UPDATE` returns 0 rows → `terminal_failure` |
| G5-12 | Concurrent workers cannot both exceed quota (atomic UPDATE prevents race) |
| G5-13 | Duplicate provider webhook (same `provider_account_id + provider_message_id + event_type`) → idempotently ignored |
| G5-14 | JWT `alg:none` → rejected |
| G5-15 | JWT `alg:HS256` → rejected |
| G5-16 | JWT `exp` expired → rejected |
| G5-17 | JWT invalid signature → rejected |
| G5-18 | JWT replayed `jti` within TTL → rejected |
| G5-19 | JWT in browser URL → architecture must not permit this (code-exchange flow) |
| G5-20 | First Xoftware login → `external_identities` + `User` created |
| G5-21 | Subsequent Xoftware login → existing `User` mapped; no duplicate |
| G5-22 | `retiring` credential accepted for in-flight retry |
| G5-23 | `revoked` credential rejected for new and retry deliveries |
| G5-24 | No provider API key in `notification_deliveries.last_error` |
| G5-25 | Recipient token rejected on second redemption attempt (single-use) |
| G5-26 | Gateway request with stale timestamp (>60s) → rejected by gateway |
| G5-27 | `attempt_count`, `successful_submission_count`, `provider_billable_count` tracked independently |
