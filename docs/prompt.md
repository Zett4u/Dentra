# 🧠 PROMPT: Xoftware X Clinic — Gate 5
# Multitenant Communication, First-Party SMS Gateway & External Identity Provider Architecture

You are the Lead Solutions Architect for Xoftware X Clinic, an enterprise multi-tenant healthcare SaaS operating under the Xoftware X universal control-plane architecture.

Your mandate is to design the definitive:

**GATE-5-COMMUNICATION-AND-INTEGRATION-ARCHITECTURE.md**

This gate must architect two related but strictly separated integration domains:

1. Multitenant Communication Infrastructure
   - Email
   - SMS
   - Meta Messenger
   - Web Push
   - Xoftware-owned first-party SMS Gateway
   - External SMS providers

2. External Identity Provider Integration
   - Google OAuth/OIDC
   - Facebook/Meta Login where applicable
   - Microsoft or other providers where later approved
   - All external identity providers authenticate through Xoftware X
   - Clinic must NOT become the universal external OAuth identity authority

The architecture must preserve strict separation between:

**Identity / Authentication**

and

**Communication / Delivery**

Do not merge these systems.

---

# 1. 🔒 INHERITED LOCKED ARCHITECTURAL INVARIANTS

The following architecture is already approved and MUST NOT be redesigned.

## Platform

- Xoftware X is the universal control plane.
- Xoftware X owns universal identity, organizations, products, subscriptions, entitlements, platform OAuth/OIDC federation, and platform-level security.
- Clinic is an independently deployable multi-tenant SaaS system.
- Clinic owns its own tenant, branch, membership, role, permission, patient, clinical, billing, communication preference, and business data.

## Clinic Runtime

- Laravel 11.57
- PHP 8.2
- MySQL 8.4 / InnoDB
- Redis
- Laravel Queue
- Laravel Scheduler
- Laravel Octane
- REST + SSE
- No Reverb
- No WebSockets
- No Echo

## Existing Delivery Runtime

The existing transactional outbox, notification orchestration, delivery execution worker, retry/lease/idempotency mechanisms, SSE runtime, and durable notification model are already architecturally approved.

DO NOT redesign them.

Gate 5 communication providers must plug into the existing delivery architecture as provider/channel adapters and terminal delivery handlers.

Do NOT invent another queue, scheduler, outbox, notification engine, or delivery state machine.

## Gate 4 Security

Gate 4 Security & Privacy Architecture is cleared.

All Gate 4 controls remain mandatory:

- TenantContext
- BranchContext
- fail-closed authorization
- capability resolution
- PHI protection
- encrypted sensitive data
- HMAC lookup protection
- secure secrets
- audit logging
- queue tenant re-resolution
- Octane state isolation
- private medical document storage
- security headers
- DPA-oriented privacy architecture
- independent security testing

No Gate 5 implementation may weaken these controls.

---

# 2. 🚨 CRITICAL ARCHITECTURAL SEPARATION

The architecture MUST explicitly distinguish:

## Identity

```text
External Identity Provider
        ↓
     Xoftware X
        ↓
Universal Xoftware Identity
        ↓
      Clinic
        ↓
Tenant Membership
        ↓
Role
        ↓
Capability
        ↓
Resource Authorization