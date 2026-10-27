# DENTRA Architectural Specification: Subscription Authority & Webhook Reconciliation

**Document Reference:** `docs/architecture/SUBSCRIPTION-AUTHORITY-CORRECTION.md`  
**Author:** Principal Software Architect, SaaS Subscription Architect, Laravel Security Engineer  
**Status:** Approved Architectural Standard  
**Release Iteration:** RI-01.1 Verification & RI-02 Readiness  
**Target Repository:** DENTRA (`/home/zendrick/projects/Clinic`)  
**Authority Reference:** Xoftware X Satellite Integration Contract (`/home/zendrick/projects/Xoftware_X`)

---

## 1. Executive Summary & Core Principle

In a distributed multi-tenant SaaS architecture where **Xoftware X** functions as the central identity provider, organization registry, and subscription entitlement authority, satellite applications like **DENTRA** must maintain an unambiguous boundary between **asynchronous event notifications** and **authoritative entitlement assertions**.

### The Core Architectural Principle

```
+-----------------------------------------------------------------------------------+
|  WEBHOOKS = Authenticated Change Notifications                                   |
|  - Informs satellite that an event occurred (e.g., subscription.updated).         |
|  - Asynchronous, fire-and-forget delivery from central event bus.                 |
|  - MUST NOT directly alter, activate, suspend, or renew subscription state.      |
+-----------------------------------------------------------------------------------+
                                         │
                                         ▼ Triggers
+-----------------------------------------------------------------------------------+
|  SIGNED ENTITLEMENT ASSERTIONS = Authoritative Subscription State                 |
|  - Cryptographically signed JWS (RFC 7515 / RFC 8037 EdDSA Ed25519).              |
|  - Issued by Central Authority with audience, expiration, and tenant binding.     |
|  - SOLE authority permitted to mutate TenantSubscription status and limits.      |
+-----------------------------------------------------------------------------------+
```

---

## 2. Component Inspection & Current State Analysis

### 2.1 DENTRA Components

| Component | File Path | Current Role / Observed Behavior | Compliance Status |
| :--- | :--- | :--- | :--- |
| `WebhookController` | [`WebhookController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php) | Receives webhook, verifies HMAC/JWS, handles replay/idempotency, and directly writes `TenantSubscription.status` from webhook payload (lines 105–151). | **NON-COMPLIANT (Residual Violation)** |
| `WebhookSecurityService` | [`WebhookSecurityService.php`](file:///home/zendrick/projects/Clinic/app/Services/Webhook/WebhookSecurityService.php) | Enforces 300s timestamp drift, HMAC-SHA256 signature verification, Redis replay filter, and MySQL durable idempotency claim locks. | **COMPLIANT** |
| `TenantSubscription` | [`TenantSubscription.php`](file:///home/zendrick/projects/Clinic/app/Models/TenantSubscription.php) | Eloquent model storing `status` (cast to `SubscriptionState`), `plan_code`, `effective_from`, `expires_at`, `grace_period_ends_at`, `entitlements`, and `last_synced_at`. | **COMPLIANT** |
| `SubscriptionState` | [`SubscriptionState.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Enums/SubscriptionState.php) | Enum: `TRIAL`, `ACTIVE`, `EXPIRING`, `GRACE_PERIOD`, `EXPIRED`, `CANCELLED`. Controls operational writes, read-only mode, and data export access. | **COMPLIANT** |
| `EntitlementResolver` | [`EntitlementResolver.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Contracts/EntitlementResolver.php) | Domain contract defining `resolveForTenant(int $tenantId)` and `resolveState(Tenant $tenant)`. | **COMPLIANT** |
| `CapabilityResolverService` | [`CapabilityResolverService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Subscription/Services/CapabilityResolverService.php) | Evaluates capability permissions (`can()`), gate-checks write operations against `allowsOperationalWrites()`, and enforces branch isolation. | **COMPLIANT** |

### 2.2 Xoftware X Reference Components

| Component | File Path | Authoritative Implementation |
| :--- | :--- | :--- |
| `DeliverWebhookJob` | [`DeliverWebhookJob.php`](file:///home/zendrick/projects/Xoftware_X/app/Domains/Webhook/Jobs/DeliverWebhookJob.php) | Delivers CloudEvents v1.0 payload signed with dual profile: HMAC-SHA256 (`X-Signature`) and Ed25519 JWS (`X-JWS-Signature`). Includes atomic worker lock, exponential backoff, and replay prevention. |
| `SatelliteAssertionController` | [`SatelliteAssertionController.php`](file:///home/zendrick/projects/Xoftware_X/app/Http/Controllers/Api/V1/Satellite/SatelliteAssertionController.php) | Exposes `/api/v1/satellite/entitlements/assert` (online assertion, 300s TTL) and `/api/v1/satellite/entitlements/lease` (offline lease, bounded up to 72h). Strict tenant validation prevents cross-tenant leaks. |
| `SatelliteConnectionService` | [`SatelliteConnectionService.php`](file:///home/zendrick/projects/Xoftware_X/app/Domains/SatelliteIntegration/Services/SatelliteConnectionService.php) | Issues signed Ed25519 JWT assertions containing `iss`, `sub: "org_{uuid}"`, `aud: "satellite:{deployment_uuid}"`, `jti`, `token_use: "entitlement_assertion"`, and full entitlement claims `x_ent`. |

---

## 3. Residual Violation Identification

### Specific Code Finding: Direct Status Mutation in `WebhookController`

In [`WebhookController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/WebhookController.php#L105-L151):

```php
case 'subscription.updated':
    if (! $tenantId || ! isset($payload['status'])) {
        return;
    }
    
    $tenant = Tenant::find($tenantId);
    if (! $tenant) {
        Log::warning("Ignored webhook subscription update for non-existent tenant {$tenantId}");
        return;
    }

    $rawStatus = (string) $payload['status'];
    $state = SubscriptionState::tryFrom($rawStatus);
    if (! $state) {
        $state = match ($rawStatus) {
            'past_due' => SubscriptionState::GRACE_PERIOD,
            'suspended' => SubscriptionState::EXPIRED,
            default => null,
        };
    }

    // DIRECT DATABASE MUTATION FROM WEBHOOK PAYLOAD STRING:
    $existingSub = TenantSubscription::where('tenant_id', $tenantId)->first();
    if ($existingSub) {
        $existingSub->update([
            'status' => $state,
            'plan_code' => $payload['plan_code'] ?? $existingSub->plan_code,
            'expires_at' => $payload['valid_until'] ?? $payload['expires_at'] ?? $existingSub->expires_at,
            'last_synced_at' => now(),
        ]);
    }
```

### Architectural & Security Risks of Direct Mutation

1. **Unasserted Metadata Vulnerability:** The webhook payload contains plain JSON data fields. Even though the webhook transport has HMAC/JWS signatures, the payload itself is not a cryptographically bound assertion issued with strict audience and lifespan semantics.
2. **Out-of-Order / Race Overwrites:** In a distributed queue where webhooks experience retries or network jitter, an older `subscription.updated` event with `status: 'past_due'` could arrive after a newer event that reactivated the tenant (`status: 'active'`), causing an unwarranted suspension.
3. **Missing Entitlement Granularity:** The webhook payload contains high-level status strings, but lacks granular feature flags, seat quotas, branch limits, and bounded cryptographic leases necessary for DENTRA's capability gating.
4. **Bypass of Central Revocation Checks:** Direct updates do not ping the central assertion endpoint to confirm whether the tenant's payment status, organization suspension, or security lockouts have changed in real time.

---

## 4. Transition Design: From Legacy Webhook Status to Assertion-Triggered Sync

To safely transition from the current state without breaking running tests or introducing large unverified subsystems during RI-01.1, the transition is structured into two phases:

### Phase 1: RI-01.1 Safe Baseline (Current)
- Webhooks are strictly verified via HMAC-SHA256, timestamp freshness (300s window), and durable MySQL idempotency locks.
- Raw status strings are validated and confined strictly within `SubscriptionState` enum bounds (unrecognized statuses are dropped).
- Webhook-driven tenant creation is **strictly forbidden** (F7 fix).
- Existing regression tests pass (168 passed, 701 assertions).

### Phase 2: RI-03 / RI-08 Assertion-Triggered Architecture (Target)
The target architecture refactors `WebhookController` to act as an asynchronous trigger:

```
[Xoftware X]
     │
     │ 1. POST /api/v1/webhooks (CloudEvents: subscription.updated)
     ▼
[DENTRA WebhookController]
     │
     ├─ 2. Verify HMAC signature & timestamp drift (<300s)
     ├─ 3. Claim durable MySQL idempotency lock (ProcessedWebhookEvent)
     ├─ 4. Dispatch `SyncTenantSubscriptionJob(tenantId, organizationUuid)`
     │
     ▼ 5. Return HTTP 200 {"status": "acknowledged", "webhook_id": "..."}

[DENTRA Queue Worker: SyncTenantSubscriptionJob]
     │
     │ 6. GET /api/v1/satellite/entitlements/assert?organization_uuid=...
     ▼
[Xoftware X SatelliteAssertionController]
     │
     │ 7. Issue EdDSA-signed JWS assertion (5-min TTL, kid, claims)
     ▼
[DENTRA Queue Worker]
     │
     ├─ 8. Verify EdDSA signature using cached Central JWKS
     ├─ 9. Validate claims: iss, aud, exp, token_use == 'entitlement_assertion'
     ├─ 10. Update TenantSubscription from validated `x_ent` payload:
     │      - status (mapped to SubscriptionState)
     │      - plan_code
     │      - entitlements (features, quotas, branch limits)
     │      - effective_from, expires_at
     │      - last_synced_at = now()
     │
     ▼ 11. Evict tenant capability cache
```

---

## 5. Offline Lease & Degraded Mode Specification

Satellite deployments operating in dental clinics may experience localized internet outages. The system must support clinical continuity without violating subscription governance:

### 5.1 Bounded Offline Leases
- Satellite requests an offline lease via `GET /api/v1/satellite/entitlements/lease?organization_uuid=...&hours=72`.
- Xoftware X issues an Ed25519-signed lease with `token_use: "offline_lease"`.
- **Ceiling:** The lease duration is bounded by `min(72 hours, remaining subscription duration)`.
- **Enforcement:** DENTRA stores the offline lease token. If Xoftware X cannot be reached for regular 5-minute assertions, DENTRA verifies the local lease token. If `now() < lease.exp`, operational write access continues.
- **Expiry:** Once the lease expires without reconnecting to Central, DENTRA automatically transitions to `EXPIRED` (read-only mode).

### 5.2 Subscription State Taxonomy & Operational Access Matrix

| Xoftware X Status | DENTRA `SubscriptionState` | Operational Writes (`allowsOperationalWrites()`) | Read-Only Mode (`isReadOnlyMode()`) | Data Export (`allowsDataExport()`) | Clinical Policy & Continuity |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `active` | `ACTIVE` | **YES** | NO | **YES** | Normal full clinical and administrative operations. |
| `trial` | `TRIAL` | **YES** | NO | **YES** | Full operations subject to trial expiration date. |
| `expiring` | `EXPIRING` | **YES** | NO | **YES** | Full operations with administrative renewal warning banners. |
| `past_due` | `GRACE_PERIOD` | **YES** (Bounded) | NO | **YES** | Payment failure grace period (configurable window, e.g. 7–14 days). Preserves immediate patient charting and dental visit logging. |
| `suspended` | `EXPIRED` | **NO** | **YES** | **YES** | Read-only mode. Dentists can view past patient charts, dental histories, and radiographs. No new visit notes, appointments, or billing entries. Guaranteed data export. |
| `expired` | `EXPIRED` | **NO** | **YES** | **YES** | Identical to suspended: read-only access and patient chart export guaranteed to prevent clinical hostage scenarios. |
| `canceled` | `CANCELLED` | **NO** | **NO** (Locked) | **NO** (Admin only) | Service terminated. No operational access. Data export requires authorized tenant administrative recovery procedure. |

---

## 6. Implementation Checklist & Guardrails

1. **Preserve Idempotency & Replay Defense:**
   - Retain fast-path Redis filter and authoritative MySQL durable unique lock in `ProcessedWebhookEvent`.
   - Never remove F6 remediation (reclaiming failed webhooks for safe retry).
2. **Reversible Transition:**
   - Do not remove the current safe `SubscriptionState` enum mapping in `WebhookController` until the `SyncTenantSubscriptionJob` and its signed assertion verification pipeline are fully tested.
3. **Zero Secrets in Git:**
   - Webhook shared secrets, satellite private keys, and assertion JWKS configurations must load exclusively from environment variables or encrypted secrets vaults.
4. **Fail-Closed on Cryptographic Failure:**
   - If a signed assertion has an invalid EdDSA signature, expired timestamp, or mismatched audience, the sync job must fail closed and record a security incident without mutating subscription records.
