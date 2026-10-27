# Reference Integration Backlog (Xoftware X ↔ DENTRA)

**Status:** PROPOSED. **No item may start until the owner approves the comparison** (audit doc §7) **and resolves the decisions in §1.** Effort is relative (S ≤1 day, M 2-3 days, L ≥1 week), not a commitment.

## 1. Decisions required first

| ID | Decision | Recommendation |
|---|---|---|
| OD-ID-1 | Follow Xoftware's real OIDC instead of the Gate 6 `/v1/token` S2S design | Yes; keep all Gate 6 security conditions |
| OD-ID-2 | Tenant creation path | Bootstrap-grant claim only |
| OD-PAT-1 | Patient authentication | Local DENTRA patient accounts |
| OD-SUB-1 | Tenant without verified subscription | Not entitled |
| OD-SUB-2 | Behavior at `past_due` / `suspended` | `past_due` = grace; `suspended` = read-only + export |
| OD-ORG-1 | Role mapping | Roles are local only; Xoftware `member` grants eligibility, not a role |
| OD-X-1 | Request Xoftware-side confirmations (PKCE, logout, `jti`) | Yes, read-only questions |

## 2. Sequence

```mermaid
flowchart LR
  P0[RI-00 Triage baseline] --> P1[RI-01 Safety fixes]
  P1 --> P2[RI-02 Config + feature flag]
  P2 --> P3[RI-03 Pairing + trust]
  P3 --> P4[RI-04 OIDC RP]
  P4 --> P5[RI-05 Tenant link + bootstrap]
  P5 --> P6[RI-06 Entitlement sync]
  P6 --> P7[RI-07 Webhook receiver]
  P7 --> P8[RI-08 Limits + gating]
  P8 --> P9[RI-09 Hardening + E2E]
```

## 3. Items

### RI-00 Triage the 7 baseline failures (S0-04) , M
Diagnose Gate5 tests 19-21 and `WebhookSecurityTest` ×2 first; they sit in code RI-01..07 replace. Record root cause only; do not patch around them.
**Done when:** each failure has a documented cause; fixture-only issues (e.g. `joined_at`) fixed separately.

### RI-01 Immediate safety fixes (independent of integration), S-M
- Remove client `tenant_id` handling in `XoftwareOAuthController` / `handleXoftwareLogin` (F1).
- Remove `mock_auth_code` cache bypass from production path; move to test double bound only in `testing` (F2).
- Remove hard-coded secret/URL fallbacks (F3).
- Webhook duplicate handling: reprocess `failed`; 200 only when `processed` (F6).
- Stop `tenant.provisioned` from creating tenants; stop raw status writes (F7).
Tests: TI-13, TI-35, TI-36, TI-45, TI-49. **Risk:** these routes are unreleased; confirm no live tenants rely on them. **Rollback:** git revert; no schema change.
**Approval:** behavior change in a locked Gate 5 area. Needs explicit OK.

### RI-02 Config and feature flag, S
`config/services.php` `xoftware_x` section, boot-time validation, `XOFTWARE_INTEGRATION_ENABLED=false`.

### RI-03 Satellite pairing and trust store, M-L
Register DENTRA as `SatelliteDeployment` in Xoftware (admin action, outside this repo). DENTRA: `satellite_trust` table, M2M client (EdDSA JWS bearer per `AuthenticateSatelliteM2M` path A), JWKS pinning, rotation handling, heartbeat.
Depends on: OD-X-1. Tests: TI-27, TI-28, TI-34, TI-40.
**Migration:** additive table.

### RI-04 OIDC relying party, L
Implement per `OIDC_INTEGRATION_DESIGN.md` §5. Select JOSE library after verifying Ed25519 support (needs `composer` check, no version from memory). Session policy, privileged re-auth, logout, revalidation. Delete duplicate `Domains/Identity/Services/ExternalIdentityService` after tests pass.
Tests: TI-20..36, TI-50..52. **Risk:** high; do on a branch behind the feature flag.

### RI-05 Tenant link and bootstrap, M-L
Migration: `tenants.xoftware_org_uuid` (unique, nullable), `xoftware_system_code`. Bootstrap-grant consumer (`BootstrapGrantVerifier` as spec), transactional tenant+branch+owner creation, admin-only manual mapping for existing tenants with audit.
Tests: TI-10..14. **Rollback:** drop columns.

### RI-06 Entitlement sync and resolver, L
`SubscriptionSyncService`, `XoftwareEntitlementResolver` behind `EntitlementResolver`, mirror columns, status mapping, staleness policy, offline lease storage, reconcile scheduler. Retire `MockSubscriptionProvider` from production binding (keep for tests).
Tests: TI-40..43, TI-47. **Approval:** changes access outcomes for all tenants when flag is on.

### RI-07 Webhook receiver rewrite, M
Verify `X-Xoftware-Signature` scheme (read `DeliverWebhookJob` and reference `WebhookReceiver` fully first), org-uuid routing, hint-only processing, idempotency by delivery id, attempt tracking, 5 s ack.
Tests: TI-44..46.

### RI-08 Limits and feature gating, M
Catalog keys (`max_branches`, `max_staff_users`, `patient_portal`, `ai_smile_studio`, `data_export`), enforcement in domain services with row locks, navigation model integration (`NavigationCapabilityModel`).
Tests: TI-48. Requires catalog entries in Xoftware (outside this repo).

### RI-09 Hardening and E2E, M
Full isolation suite (TI-01..54), E2E against a local Xoftware instance (Docker, test data only), tenant-prefixed cache helper, suspended-tenant job behavior, port last-owner protection, security review by someone other than the implementer.
**Gate:** all P0 green, `composer audit` status recorded, docs updated.

## 4. Xoftware-side asks (read-only questions, no code change requested)

1. Does Passport enforce PKCE S256 and exact redirect URIs for the DENTRA client?
2. Is there an RP-initiated or back-channel logout?
3. Full outbound webhook payload and event catalog (reconcile docs D2).
4. Catalog definition for product `clinic` limits and features.
5. Can an additional `jti` or `auth_time` freshness guarantee be expected in ID tokens?

## 5. Explicit non-goals

No Google OAuth in DENTRA. No copying of Xoftware tables, billing, referral or catalog code. No PHI to Xoftware. No upgrade of Laravel as part of this work (ADR-001 governs that separately). No change to Xoftware X.
