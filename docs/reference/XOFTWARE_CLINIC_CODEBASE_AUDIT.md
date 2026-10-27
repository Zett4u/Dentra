# Xoftware X Reference Codebase Audit (read-only)

**Status:** DRAFT for approval. No migration or code change has been made in either repo.
**Date:** 2026-10-28
**Method:** read-only inspection of `/home/zendrick/projects/Xoftware_X` (`XX:`) and `/home/zendrick/projects/Clinic` (`DT:` = DENTRA).
**Legend:** **[V]** = verified in source code. **[D]** = stated only in Xoftware documentation, not confirmed in code. **[P]** = proposal, does not exist today.

---

## 0. Critical orientation finding

There is **no separate "Xoftware X Clinic" reference codebase**. `XX:` is the **Control Plane** (identity provider, org/tenant registry, subscription/billing/entitlement authority, satellite registry). **[V]** `docs/INTEGRATION-CONTRACT.md` §1, `app/Domains/*`.

The "Clinic" side that exists inside `XX:` is only a **reference satellite / relying party**, used for tests and demos:

| Path (XX:) | Purpose |
|---|---|
| `tests/satellite_reference_app/src/{OidcManager,EntitlementMiddleware,WebhookReceiver,CentralClient,Crypto,BootstrapGrantVerifier}.php` | Standalone PHP satellite showing how an RP consumes OIDC, entitlements, webhooks, pairing |
| `app/Domains/SatelliteIntegration/Reference/ClinicXSatelliteClient.php` | Reference licensing client |
| `app/Domains/SatelliteIntegration/Services/SatelliteSessionSecurityService.php` | Reference session policy (idle/absolute/revalidation) |
| `app/Http/Controllers/Web/ClinicXDemoRelyingPartyController.php` | Demo RP (not read in detail) |

Consequence: DENTRA's claim "Xoftware already has multi-branch, tenant-scoped Clinic code to copy" is **not true**. Xoftware has multi-**organization** tenancy only; **it has no branch concept** (`grep -ril branch` over `XX:app` and `XX:database/migrations` returns nothing). **[V]**

## 1. Access and safety

- Access confirmed: read/list/grep only. No files modified in `XX:`.
- `.env*` files in `XX:` and `DT:` were **not opened**. Only key names in `config/*.php` and `.env.example` were grepped with values redacted.
- `DT:` working tree has **139 uncommitted entries** on branch `sprint0/audit-and-foundation` (pre-existing work). This audit only **adds** files under `docs/`. Nothing was staged or committed.

## 2. What was and was not read

**Read in full or in the relevant range:** `VerifyTenantContext`, `OidcTokenService`, `SatelliteConnectionService` (lines 440-630), `SatelliteSessionSecurityService::validateSession`, `EntitlementController` (top), `EntitlementSnapshot` (signature), `SubscriptionService` (state table, transition guard), `TenantMemberService` (signatures), `AuthenticateSatelliteM2M` (head), `EntitlementMiddleware` (reference satellite), docs `INTEGRATION-CONTRACT`, `PHASE-03G-SATELLITE-SSO-INTEGRATION-CONTRACT`, `PHASE-03G-TENANT-ISOLATION-AUDIT`. In DENTRA: `TenantScope`, `BelongsToTenant`, `ResolveTenantContext`, `EnforceOperationalAccess`, `ReResolveTenantStateMiddleware`, `CapabilityResolverService`, `MockSubscriptionProvider`, `TenantSubscription`, `TenantMembership`, both `ExternalIdentityService` classes, `XoftwareJwtValidator`, `XoftwareOAuthController`, `WebhookController`, `WebhookSecurityService`, `ValidateWebhookSecurity` (head), `docs/AI/AGENTS.md`, `GATE-6-IDENTITY-IMPLEMENTATION-PROMPT.md`, baseline test results.

**Not read / unverified (treat related statements as [D] or [P]):**
- Laravel Passport configuration (grants, PKCE enforcement, scope registration). PKCE S256 enforcement is **[D]** only. Passport usage itself is **[V]** (`use Laravel\Passport\TokenRepository` in `AuthenticateSatelliteM2M`; `app/Domains/Identity/Oidc/*` repositories).
- `app/Domains/Webhook/Jobs/DeliverWebhookJob.php` beyond grep lines (full payload schema not verified).
- `tests/satellite_reference_app/src/OidcManager.php`, `WebhookReceiver.php`, `CentralClient.php` bodies.
- `EntitlementService` internals (907 lines) beyond method list and cache key.
- Tenant switching code (`Step13B1` docs describe it; controller not located). Frontend (`resources/`).
- No tests were executed in either repo. DENTRA baseline numbers below come from `docs/qa/BASELINE_TEST_RESULTS.md`.

## 3. Verified inventory of Xoftware X by concern

| Concern | Class / file (XX:) | Verified behavior |
|---|---|---|
| Tenant entity | `app/Models/Organization.php` | `uuid` auto-assigned on `creating`; soft-delete rewrites slug with `-deleted-{uuid}`; relations: users, subscriptions, satelliteDeployments, supportGrants |
| Membership | `app/Models/OrganizationUser.php`, table `organization_users` | Roles `owner/admin/member`, status `active/suspended/inactive`, own `uuid` |
| Org creation | `Domains/Organization/Services/OrganizationService::create` | Creates org + owner membership (body not read) |
| Member admin | `Domains/Organization/Services/TenantMemberService` | `updateMemberRole`, `suspendMember`, `reactivateMember`, `removeMember`, `transferOwnership`, `flushTenantMemberCaches`; last-owner protection via `Exceptions/LastOwnerProtectionException` |
| Tenant request guard | `Http/Middleware/VerifyTenantContext.php` | Identifier from route `uuid/id/organization` or `X-Organization-Id`; looks up `OrganizationUser`; 403 `ERR_MEMBERSHIP_SUSPENDED`, `ERR_MEMBERSHIP_INACTIVE`, `ERR_TENANT_CONTEXT_MISMATCH`; binds `app()->instance('TenantContext', $organization)` |
| Query scoping | none global | Scoping is explicit per query (`where organization_id`). **No global scope** |
| Authz | `Domains/Security/Services/AuthorizationService` (`getRoleTier`, `getEffectivePermissions`, `hasPermission`), `Models/{Role,Permission}`, `UserSystemRole` | Platform roles separate from org roles (`user_platform_roles`) **[D]** table name from docs |
| Platform guards | `RequirePlatformAdmin`, `RequirePlatformRole`, `RequireStepUpAuthentication`, `EnsureMfaVerified` | Step-up token for owner-only actions |
| OIDC OP | `Http/Controllers/Api/V1/Oidc/{OidcDiscoveryController,OidcUserInfoController}`, `Domains/Identity/Services/OidcTokenService`, `Domains/Identity/Oidc/*`, routes in `routes/web.php` L44-48 | See `OIDC_INTEGRATION_DESIGN.md` |
| Signing keys | `Models/SigningKey`, `Domains/Security/Services/{SigningKeyService,SodiumCryptoService}` | Ed25519 keys, `kid`, purposes (`oidc_id_token`, central assertion), private key encrypted at rest |
| Satellite registry | `Models/{SatelliteDeployment,SatelliteDeploymentTenant,SatellitePairingToken,SatelliteBootstrapGrant,SatelliteConnectionLog}`, `SatelliteConnectionService`, `SatelliteBootstrapGrantService` | Deployment ↔ org assignment; pairing; bootstrap grants; trust revoke; credential rotation |
| Satellite M2M auth | `Http/Middleware/AuthenticateSatelliteM2M` | Three paths: EdDSA JWS bearer; Passport OAuth2 bearer; legacy Ed25519 headers (kept for backward compatibility) |
| Subscription | `Models/Subscription`, `Domains/Subscription/Services/SubscriptionService` | State machine in `ALLOWED_TRANSITIONS`; paid activation requires verified invoice or super-admin; optimistic locking |
| Entitlements | `Domains/Subscription/Services/EntitlementService`, `Data/EntitlementSnapshot` | Redis cache `entitlements:org:{uuid}:snapshot`; stale-cache rejection when `valid_until` passed; per-product features and limits |
| Assertion / lease | `SatelliteConnectionService::issueSignedEntitlementAssertion`, `issueSignedOfflineLease`; routes `satellite.m2m` group `routes/api.php` L48-51 | Ed25519 JWT, 300 s TTL, `aud=satellite:{deployment_uuid}`, `jti`, claim `x_ent` = snapshot; offline lease bounded by `valid_until`, default 72 h |
| Outbound webhooks | `Domains/Webhook/{Services/WebhookService,Jobs/*}`, `Models/Webhook*` | Outbox + fan-out + reconcile jobs; headers `X-Xoftware-Signature: t=..,v{n}=HMAC`, `X-Xoftware-Event`, `X-Xoftware-Delivery`, optional `X-Xoftware-JWS-Signature`, `X-Xoftware-Key-Id` |
| Inbound billing | `Http/Controllers/Api/Webhooks/BillingWebhookController` | Provider signature verify, `BillingEvent::firstOrCreate`, `lockForUpdate` re-check, skip if processed |
| SaaS billing | `Domains/Billing/*` (Stripe, Xendit, Maya gateways, Invoice, Payment, Refund) | **SaaS subscription billing only** |
| Audit | `Infrastructure/Audit/AuditService` | Queued audit log |
| Tests (isolation/identity) | `tests/Feature/{Step13B1TenantIsolationSecurityTest,Phase03FTenantAdministrationTest,Phase03GUniversalIdentityOidcTest,OAuthCallbackSecurityTest,ClinicXReferenceSsoIntegrationTest,ClinicXSatelliteLicensingIntegrationTest,ClinicXSessionAndRoleSecurityTest,SubscriptionSecurityClosureTest,WebhookSecurityTest}.php`, `tests/satellite_reference_app/*`, `tests/interop/*` | Not executed in this audit |

## 4. Documentation vs code discrepancies in Xoftware (do not rely on docs alone)

| # | Docs say | Code shows | Impact |
|---|---|---|---|
| D1 | ID token TTL 3600 s (`PHASE-03G-TENANT-ISOLATION-AUDIT.md` §3) | `OidcTokenService::generateIdToken` `exp = now + 900` | Code is stricter. Use 900 s |
| D2 | Webhook headers `X-Xoftware-Timestamp/Signature/Api-Key` (`INTEGRATION-CONTRACT.md` §3.2, §5) | `DeliverWebhookJob` emits `X-Xoftware-Signature: t=..,v1=..`, `X-Xoftware-Event`, `X-Xoftware-Delivery` | Treat code as authoritative; confirm full payload before building the receiver |
| D3 | Tenant isolation doc cites `c:/xampp/htdocs/...` paths | Repo now lives in WSL | Cosmetic |
| D4 | Contract text says clinic is a "satellite" with its own DB | Matches DENTRA intent | OK |

## 5. Current DENTRA state relevant to integration (verified)

- Multi-tenant core **exists and is stronger than Xoftware's**: `App\Scopes\TenantScope` (fail-closed via `TenantContext::require()`), `App\Traits\BelongsToTenant` (blocks cross-tenant `tenant_id` on create), `App\Context\{TenantContext,BranchContext}`, `ResolveTenantContext`, `ResolveBranchContext`, `ReResolveTenantStateMiddleware` for queues, `MedicalDocumentStorageService` path `tenants/{tenantId}/patients/{patientId}/documents/...`.
- Tables: `tenants`, `branches`, `users`, `external_identities`, `tenant_memberships`, `branch_memberships`, `tenant_subscriptions`, `processed_webhook_events`, `tenant_support_access_grants` (migrations `2026_01_01_0000xx`).
- Identity work from Gate 5/6 exists but **targets a contract Xoftware does not implement** (see §6).
- Baseline: 145 passed / 7 failed. Five of the seven failures are in the identity and webhook paths audited here (Gate5 tests 19-21; `WebhookSecurityTest` ×2). Root causes were not diagnosed in the baseline. This audit finds likely contributing design defects (F4-F7 below) but did **not** execute tests to confirm.

## 6. Security and design findings

Severity is my assessment. **All are [V] by code reading, not by test execution.**

| ID | Sev | Location (DT:) | Finding |
|---|---|---|---|
| F1 | **Critical** | `Http/Controllers/Auth/XoftwareOAuthController::exchangeCode` L29, `Domains/Identity/Services/ExternalIdentityService::handleXoftwareLogin/ensureTenantMembership` | `tenant_id` is taken from the **request body** and passed to `TenantMembership::firstOrCreate(role=staff, status=active)`. Any valid Xoftware identity can self-enroll into any tenant ID. Violates GATE-6 invariant "arbitrary tenant_id supplied by browser" |
| F2 | **Critical** | same controller L38-41 | Production code path accepts `Cache::has("mock_auth_code:{code}")` as an ID token source. Test seam is live in production |
| F3 | High | same controller L42-48; `WebhookSecurityService::verifySignature` L46 | Hard-coded fallbacks (`'clinic_secret'`, `'xoftware_webhook_secret_key_32_bytes_clinic'`, default IdP URL). Grep of `config/*.php` found **no** `xoftware` keys, so defaults will be used unless env mapped elsewhere |
| F4 | High | `XoftwareJwtValidator` L11, L119-125, L99-102 | Allows only RS256/ES256, but Xoftware signs **EdDSA/Ed25519**. Also requires `jti`, which Xoftware ID tokens **do not contain** (`OidcTokenService` payload). Also treats ES256 via `openssl_verify` (expects DER; JWS uses raw R‖S). No JWKS HTTP fetch, no nonce, no `azp`. Real Xoftware tokens would be rejected |
| F5 | High | `XoftwareOAuthController` | Implements a JSON POST `/v1/token` with `client_secret` in body and no PKCE/state/nonce. Xoftware's actual OP is standard `/oauth/authorize` + `/oauth/token` (code + PKCE S256, `tenant:context` scope) |
| F6 | High | `Http/Controllers/Api/V1/WebhookController::handle` L51-57 | Duplicate `webhook_id` returns 200 **even if the stored event is `failed`/`processing`**. A failed event is never retried by Xoftware's backoff |
| F7 | High | same, `processBusinessEvent` | Uses integer `tenant_id` from payload (Xoftware sends `organization_uuid`). Writes raw `status` string into `TenantSubscription` (cast to `SubscriptionState` enum) with no mapping, so `past_due`, `scheduled_cancel`, `pending_payment`, `suspended` can throw → 500. `tenant.provisioned` creates tenants by slug from payload (tenant creation by remote event, no org binding). `tenant.status_changed` writes unvalidated status. No event ordering/version check |
| F8 | Medium | `ValidateWebhookSecurity` L21-24 | Expects `X-Webhook-Signature/Timestamp/ID/Issuer` and signs `"{ts}.{id}.{body}"`; Xoftware emits different headers and signs `"{ts}.{body}"`. Incompatible contract, and issuer header is attacker-controlled input compared with a constant |
| F9 | Medium | `ResolveTenantContext` L32-43, L47-58 | Falls back to the user's **first** active membership and to Host-based lookup; no explicit tenant-switch endpoint located. Acceptable for MVP, but needs a deliberate switch API and audit |
| F10 | Medium | `MockSubscriptionProvider::resolveForTenant` L27-41 | Tenants with no subscription row default to **TRIAL with full entitlements for 14 days, recalculated each call** (`now()->addDays(14)`): an unprovisioned tenant never expires. Name says "Mock" but it is the bound `EntitlementResolver` per `AppServiceProvider` (binding not re-verified) |
| F11 | Medium | `DT: Domains/Identity/Services/ExternalIdentityService` vs `DT: Services/Auth/ExternalIdentityService` | **Two classes with the same name and responsibility.** The Domains one has no encryption/HMAC lookup and creates users with `email` as plain `setEmailAddress`; the Services one has lock + HMAC + linking rules. Controller uses the weaker one |
| X1 | Medium | `XX: VerifyTenantContext` L23-25 | Fails **open** when no identifier is present (passes request without TenantContext). Do not copy |
| X2 | Low | `XX: VerifyTenantContext` L27, L37 | Accepts numeric internal IDs as tenant identifier |
| X3 | Medium | `XX: PHASE-03G-TENANT-ISOLATION-AUDIT.md` P2-01 | Org claims in ID token go stale until expiry (now 15 min). Relying parties must revalidate for sensitive actions |

## 7. File-by-file comparison and classification

Classes: **A** = Reuse as-is · **B** = Reuse with adaptation · **C** = Integrate through API/OIDC · **D** = Implement separately in DENTRA · **E** = Not applicable.

| Xoftware component | DENTRA counterpart | Class | Notes |
|---|---|---|---|
| `Organization` / `organization_users` | `Tenant` / `tenant_memberships` | **C** | Xoftware is the registry of *subscriber orgs*. DENTRA keeps its own `tenants` and adds a link column `xoftware_org_uuid` **[P]** |
| `VerifyTenantContext` | `ResolveTenantContext` | **D** | DENTRA's is stronger (session-bound, no client header). Take only the problem+json error codes as a pattern |
| Explicit `where organization_id` scoping | `TenantScope` + `BelongsToTenant` | **D** | Keep DENTRA global scope. Do not regress |
| `TenantMemberService` (suspend, reactivate, last-owner protection, transfer ownership) | none for DENTRA tenant memberships | **B** | Port logic, not code: DENTRA roles differ (`org_owner/admin/doctor/staff/patient`). Last-owner and role-hierarchy rules are directly reusable |
| `AuthorizationService` / RBAC tables | `CapabilityResolverService::ROLE_PERMISSIONS` | **D** | Platform RBAC is not dental RBAC. Keep DENTRA capability matrix |
| `OidcTokenService`, `Domains/Identity/Oidc/*`, discovery, JWKS, userinfo | none | **C** | Xoftware is the OP. DENTRA must be an RP only |
| `SodiumCryptoService` / `SigningKey` | `DT: Services/Crypto/CryptoService` | **E** (OP side) / **B** (verify helper) | DENTRA only needs EdDSA **verification**, not key issuance |
| Reference satellite `OidcManager`, `Crypto` | none | **B** | Use as the specification for DENTRA's RP; prefer a maintained JOSE library over hand-rolled code (see OIDC doc) |
| `SatelliteSessionSecurityService` | none | **B** | Idle 30 min, absolute 8 h, revalidation 5 min, local role re-verification. Adopt the policy; implement against Laravel session |
| `SatelliteConnectionService` (pairing, trust, rotate, revoke, assertion, lease) | none | **C** | Xoftware side exists. DENTRA needs a satellite client + trust store **[P]** |
| `SatelliteBootstrapGrantService` / `BootstrapGrantVerifier` | none | **B** | One-time tenant bootstrap. Candidate replacement for webhook `tenant.provisioned` |
| `AuthenticateSatelliteM2M` | none (inverse) | **E** | Xoftware-side verifier of satellite credentials |
| `EntitlementService`, `EntitlementSnapshot` | `EntitlementResolver` / `EffectiveAccess` / `TenantSubscription` | **C** | DENTRA resolver should read a verified snapshot, not compute commercial rules |
| `SubscriptionService` state machine | `SubscriptionState` enum | **C** + **D** | Xoftware owns lifecycle. DENTRA needs an explicit **status mapping** and read-only behavior |
| Webhook sender (`DeliverWebhookJob`, outbox) | `WebhookController` + `WebhookSecurityService` + `processed_webhook_events` | **D** (receiver) | Receiver must match Xoftware's real signature scheme. Idempotency table design is good and reusable |
| `reference app WebhookReceiver` | same | **B** | Use as spec |
| `Domains/Billing/*`, `Invoice`, `Payment` | none (and must stay separate) | **E** | SaaS billing. Must not be mixed with dental billing (M5) |
| `MonetaryCredit`, Referral, Plans/Catalog | none | **E** | Commercial concerns that stay in Xoftware |
| `SupportGrant` | `TenantSupportAccessGrant`, `SupportAccessService` | **D** | Different purpose (support access to PHI). Keep DENTRA's, which is stricter |
| `AuditService` | `SecurityAuditService` | **D** | Keep separate audit stores; correlate with `X-Correlation-ID` |
| `TotpService`, MFA | none | **C** | MFA happens at Xoftware; DENTRA reads `acr/amr` |
| `UrlSecurityValidator` (SSRF) | provider URL config in `tenant_provider_*` | **B** | Reuse validation rules for tenant-configured outbound URLs |
| Branch concept | `branches`, `branch_memberships`, `BranchScope` | **D** | DENTRA-only. Xoftware has none |
| File storage tenant scoping | `MedicalDocumentStorageService` | **D** | Xoftware has no equivalent (not found) |

### Duplicated or conflicting systems

1. Two `ExternalIdentityService` classes in DENTRA (F11).
2. Two identity trust models: DENTRA's GATE-6 "S2S `/v1/token` + RS256/ES256 + jti" vs Xoftware's verified "OIDC code+PKCE + EdDSA + no jti".
3. Two subscription vocabularies:
   - Xoftware commercial states: `pending_payment, trial, active, past_due, suspended, scheduled_cancel, canceled, expired` (`SubscriptionService::ALLOWED_TRANSITIONS`; `canceled`/`expired` terminal).
   - DENTRA `SubscriptionState`: at least `TRIAL, ACTIVE, GRACE_PERIOD, EXPIRED, CANCELLED` (enum file not fully read).
4. Two tenant keys: DENTRA integer `tenants.id` vs Xoftware `organization_uuid`.
5. Two webhook signature schemes (F8).

### Migration requirements (all **[P]**, none executed)

- Add `tenants.xoftware_org_uuid` (unique, nullable), `tenants.xoftware_system_code`.
- Add subscription metadata to `tenant_subscriptions`: `xoftware_subscription_uuid`, `commercial_status`, `entitlement_version/evaluated_at`, `valid_until`, `last_assertion_jti`, `limits` JSON.
- Extend `processed_webhook_events`: `organization_uuid`, `event_version/occurred_at`, `attempts`, `processed_at`.
- Add `satellite_trust` storage (Xoftware JWKS, deployment UUID, M2M credential reference, not the secret itself).
- Backfill: map existing DENTRA tenants to Xoftware orgs by explicit admin action, never by name/slug match.

## 8. Required decisions before implementation

Recorded for `docs/decisions/OPEN_DECISIONS.md` (not edited by this task):

1. **OD-ID-1:** Gate 6 prompt describes a custom S2S token exchange. Xoftware implements standard OIDC. Recommended: follow Xoftware's verified OIDC and amend the Gate 6 spec. Needs owner approval.
2. **OD-ID-2:** Who creates DENTRA tenants: Xoftware provisioning event or a DENTRA onboarding flow gated by a bootstrap grant?
3. **OD-SUB-1:** Unprovisioned tenant behavior (current default: unlimited rolling trial).
4. **OD-SUB-2:** DENTRA behavior at `past_due` and `suspended` (read-only vs blocked). Current docs: expired/cancelled = read-only + export.
5. **OD-ORG-1:** Mapping from Xoftware `member` role to DENTRA roles, and who grants `doctor` (locally only is recommended).
