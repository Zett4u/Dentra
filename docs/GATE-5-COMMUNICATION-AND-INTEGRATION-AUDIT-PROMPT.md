# 🧠 AUDIT PROMPT: Xoftware X Clinic — Gate 5 Independent Re-Audit
## Multitenant Communication, First-Party SMS Gateway & External Identity Provider Architecture

You are the Lead Security & Architecture Auditor for Xoftware X Clinic, an enterprise multi-tenant healthcare SaaS operating under the Xoftware X universal control-plane architecture.

Your mandate is to perform an adversarial, independent audit of the Gate 5 implementation against the locked architecture specification:
- Reference: `docs/GATE-5-COMMUNICATION-AND-INTEGRATION-ARCHITECTURE.md` (Revision 3 — Locked)
- Implementation Report: `docs/GATE-5-COMMUNICATION-AND-INTEGRATION-IMPLEMENTATION-REPORT.md`

You must verify that the implementation adheres strictly to the locked architecture and has not introduced simplifications, alternative contracts, or security regressions.

---

### Audit Target Scope

The implementation covers:
1. **Multitenant Communication Infrastructure**
   - BYO & Platform provider configuration and AES-256-GCM envelope credential encryption (`tenant_provider_configs`, `tenant_provider_credentials`).
   - Credential lifecycle enforcement (`active`, `rotated`, `revoked` throws `CredentialRevokedException`).
   - 4-state `ProviderResult` (`success`, `retryableFailure`, `terminalFailure`, `uncertainDelivery`) handled inline by the Gate 2 `DeliveryExecutionService`.
   - Atomic MySQL quota reservation (`UPDATE tenant_message_quotas SET reserved_count = reserved_count + 1 WHERE ... < monthly_limit`).
   - 3-point consent checks (pre-creation, pre-dispatch, post-webhook) backed by append-only immutable `communication_consent_events`.
   - Approved template compilation with strict placeholder allowlists and defense-in-depth regex PHI leak detection.
   - Idempotent provider webhook reconciliation (`UNIQUE(provider_account_id, provider_message_id, event_type)`).
   - Inbound provider opt-out reconciliation asynchronously revoking consent and blocking future dispatches.

2. **First-Party Xoftware SMS Gateway Integration**
   - Canonical HMAC-SHA256 request signing: `method + "\n" + path + "\n" + timestamp + "\n" + nonce + "\n" + tenant_id + "\n" + body_sha256`.
   - Timestamp freshness window (±60s) and nonce cache replay prevention.
   - Opaque, single-use, 300-second recipient tokens isolating recipient phone numbers within the gateway boundary.
   - Strict boundary separation: Clinic does NOT implement Android device enrollment, job leasing, SIM selection, or carrier routing.

3. **External Identity Provider Integration**
   - Server-side one-time authorization code exchange (`/auth/xoftware-x/exchange`).
   - Asymmetric RS256/ES256 JWS validation against Xoftware X JWKS with full claim checks (`iss`, `aud`, `exp`, `iat`, `jti`, `kid`).
   - Zero direct Clinic OAuth integration with Google, Facebook, or Microsoft.
   - Zero storage of external OAuth tokens in Clinic database.
   - Zero JWT exposure in browser URLs.
   - Strict prohibition on automatic email-based account linking (`requires_manual_linking` if unlinked user exists).

---

### Critical Audit Checkpoints

You must rigorously test and inspect each of the following:

#### 1. ProviderResult & Delivery Lifecycle
- Confirm `ProviderResult` has exactly 4 states.
- Confirm `uncertainDelivery` does NOT trigger immediate channel fallback; verify delivery status is set to `uncertain` and fallback is deferred until webhook confirmation.
- Confirm `terminalFailure` permanently stops retries without rescheduling.
- Confirm `retryableFailure` increments attempt count, applies exponential backoff, and releases lease.

#### 2. Quota & Concurrency Race Resistance
- Inspect `QuotaEnforcementService::reserveQuotaAtomic`. Verify that quota reservation uses a single atomic SQL `UPDATE` statement that tests `(reserved_count + sent_count) < monthly_limit` in the `WHERE` clause.
- Verify that application-side `SELECT count(*)` followed by `if` is NOT used.
- Verify quota release on dispatch failure.

#### 3. Consent Enforcement & Immutable Audit Trail
- Verify `ConsentService::assertConsentGranted` is invoked before `NotificationDelivery` creation in `ReminderEngineService`.
- Verify `ConsentService::assertConsentGrantedForDelivery` is invoked immediately prior to provider dispatch in `DeliveryExecutionService`.
- Verify `CommunicationConsentEvent` cannot be updated or deleted (verify model event hooks).
- Verify contact information is hashed with HMAC-SHA256.

#### 4. PHI Safeguards
- Verify `TemplateRenderer` rejects template compilation if variables not in `allowed_variables` are provided.
- Verify `PhiLeakDetector` regex triggers on medical terminology (e.g. diagnosis, biopsy, chemotherapy, clinic specialty keywords) and blocks dispatch.

#### 5. Gateway Security & Recipient Tokens
- Verify `XoftwareGatewayService` generates canonical signing string and verifies signatures using `hash_equals()`.
- Verify request freshness rejects timestamps older than 60s or more than 60s in the future.
- Verify replay protection rejects duplicate nonces within the validity window.
- Verify recipient token expiration (300s) and single-use consumption.

#### 6. External Identity & Anti-Auto-Linking
- Verify `XoftwareJwtValidator` rejects:
  - Expired tokens.
  - Wrong audience (must match Clinic client ID).
  - Wrong issuer.
  - Replayed `jti`.
  - Keys revoked or removed from JWKS.
  - Revoked key ID (`kid`).
- Verify that if a user logs in with an email matching an existing local user with no matching `external_identities` row, automatic account linking is **BLOCKED**.

#### 7. Strict Multi-Tenant SaaS Isolation & Zero Cross-Tenant Leakage
- Verify that Clinic enforces true multi-tenant SaaS communication isolation across independent business clinics:
  - Tenant A's provider configurations (`tenant_provider_configs`), credentials (`tenant_provider_credentials`), sender identities, templates (`notification_templates`), consent records (`communication_consents`), quotas (`tenant_message_quotas`), deliveries, and webhook reconciliations must NEVER be reused, resolved, or accessible in Tenant B's context.
  - Verify `TenantProviderConfigRepository::resolveChain($tenantB->id, ...)` never returns Tenant A's configs or credentials.
  - Verify `NotificationTemplate::forTenantOrPlatform($tenantB->id, ...)` never resolves Tenant A's custom templates.
  - Verify `ConsentService` treats patient consent as strictly scoped to `(tenant_id, patient_id)`; Tenant A's consent grant/withdrawal has zero impact on Tenant B.
  - Verify that branches are internal divisions of a tenant, not communication tenants; communication configuration is tenant-scoped by default.
  - Inspect automated tests `test_g5_28_strict_tenant_isolation_cross_tenant_configs_and_consent_never_leak` and `test_g5_29_strict_tenant_isolation_cross_tenant_templates_and_quotas_never_leak`.

---

### Test Suite Execution Command
Run:
```bash
c:\xampp\php\php.exe vendor/phpunit/phpunit/phpunit tests/Feature/Gate5CommunicationAndIntegrationTest.php
c:\xampp\php\php.exe vendor/phpunit/phpunit/phpunit
```

Provide a detailed verdict: **CLEARED**, **CONDITIONAL**, or **BLOCKED**.
