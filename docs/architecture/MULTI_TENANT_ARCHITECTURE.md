# DENTRA Multi-Tenant Architecture (reference-informed)

**Status:** DRAFT, awaiting approval. **[V]** verified in code · **[D]** docs only · **[P]** proposed.
Companion: `docs/reference/XOFTWARE_CLINIC_CODEBASE_AUDIT.md`.

## 1. Principle

DENTRA already has a stronger tenancy core than the reference. The integration should **keep DENTRA's tenancy engine** and use Xoftware only as (a) the registry of subscriber organizations and (b) the identity and entitlement authority. Do not replace `TenantScope` with Xoftware's per-query filtering.

## 2. Concern-by-concern comparison

| Concern | Xoftware X (verified) | DENTRA today (verified) | Decision |
|---|---|---|---|
| Tenant entity | `Organization` (`uuid`, `slug`, `status`) | `Tenant` (`id`, `slug`, `status`, `custom_domain`, `timezone`, `currency`) | Keep `Tenant`. Add `xoftware_org_uuid` **[P]** |
| Provisioning | `OrganizationService::create` + `ProvisioningService::dispatch` + `SatelliteBootstrapGrantService::issue/consume` + `SatelliteDeploymentTenant` | Webhook `tenant.provisioned` creates tenant by slug (`WebhookController`) | Replace slug-based creation by a **bootstrap-grant claim** **[P]** (see §4) |
| Request resolution | `VerifyTenantContext`: route param or `X-Organization-Id` + membership check | `ResolveTenantContext`: session `active_tenant_id` → first active membership → Host (`custom_domain`/subdomain); never from query/body/header | Keep DENTRA's. Never accept client tenant id (fixes F1) |
| Tenant context object | `app()->instance('TenantContext', $org)` | `App\Context\TenantContext` (immutable, `fromMembership`, `require`, `clear` in `terminate`, flushed on Octane) | Keep DENTRA's |
| Membership | `organization_users` (owner/admin/member; active/suspended/inactive) | `tenant_memberships` (org_owner/admin/doctor/staff/patient; status) + `branch_memberships` | DENTRA local table is **authoritative for authorization**. Xoftware membership is a **gate** only |
| Branches | **None** | `branches`, `branch_memberships`, `BranchScope`, `BranchContext`, `ResolveBranchContext` | DENTRA-only. Not part of the integration contract |
| Query scoping | Manual `where` | `TenantScope` throws without context; `BelongsToTenant` rejects cross-tenant `tenant_id` on create | Keep. Add scope-coverage test (see test plan TI-03) |
| RBAC | `AuthorizationService`, permission slugs, platform roles in separate table | `CapabilityResolverService::can()` factor chain: identity → tenant → status → branch → role → resource → entitlement/subscription | Keep. Roles are never derived from OIDC claims |
| Switch tenant/branch | Org context via `X-Organization-Id` **[D]** (`step_13b1` doc; controller not located) | Session `active_tenant_id`; no dedicated switch endpoint located | Add `POST /api/tenant/switch` **[P]** that re-validates membership, subscription and clears caches |
| File storage | none found | `tenants/{tenantId}/patients/{patientId}/documents/...`, signed URL bound to user + tenant | Keep. Add random object keys and tenant prefix check on every read **[V partially]** (cross-tenant fail-closed present) |
| Cache | `tenant_permissions_{orgId}_{userId}` invalidated on suspend/role change; `entitlements:org:{uuid}:snapshot` | no tenant-prefixed cache helper found | Add `TenantCache` helper **[P]**; keys MUST include `tenant_id`; flush on membership/subscription change |
| Queue | Outbox jobs, no tenant context object | `ReResolveTenantStateMiddleware` re-reads tenant from DB, rejects closed tenants, clears context in `finally`; `TenantAwareJobInterface` | Keep. Extend to **suspended** tenants (currently only `closed`) **[P]** |
| Cross-tenant tests | `Step13B1`, `Phase03F` | `TenantIsolationTest`, `BranchIsolationTest`, `Patient/PatientTenantIsolationTest`, `Security/QueueWorkerTenantIsolationTest`, `Runtime/PushSubscriptionTenantIsolationTest` | Extend (test plan) |
| Support access | `SupportGrant` | `TenantSupportAccessGrant`, `SupportAccessService` | Keep DENTRA's |
| Suspension | Org status + member `suspended`; cache flush; `ERR_MEMBERSHIP_SUSPENDED` | `TenantContext` status `suspended` blocks all capabilities except `data.export`; `closed` blocks all | Keep; drive from Xoftware events **[P]** |
| Last owner | `LastOwnerProtectionException`; MySQL concurrency test `MysqlLastOwnerConcurrencyTest` | none located | Port rule **[P]** |

## 3. Tenant identity link

```
Xoftware Organization (uuid)  <──1:1──>  DENTRA Tenant (id)
                                          tenants.xoftware_org_uuid  [P]
```

- Link is created **only** by an explicit, audited action: bootstrap-grant claim or platform-admin mapping. Never by slug or name.
- Unique index on `xoftware_org_uuid`. A satellite deployment serves a **set** of orgs; DENTRA must reject any assertion/webhook whose `organization_uuid` is not mapped.
- `X-Organization-Id` style client selection is **forbidden** in DENTRA.

## 4. Provisioning and onboarding

Current DENTRA: `tenant.provisioned` webhook → `Tenant::firstOrCreate(['slug' => ...])`. **Not acceptable** (F7): creation driven by a remote payload field, no org binding, no owner, no branch, no audit.

Proposed flow **[P]** (uses verified Xoftware primitives `SatelliteBootstrapGrantService::issue/consume/verify`):

1. Xoftware super-admin or org owner issues a bootstrap grant for `(deployment, organization)`.
2. Owner opens DENTRA onboarding link, authenticates by OIDC (acr must meet policy).
3. DENTRA verifies grant signature (Ed25519, central JWKS), consumes it (one-time), and in **one DB transaction**: creates `Tenant`, default `Branch`, `TenantMembership(role=org_owner)` for the authenticated identity, `external_identities` row, initial `tenant_subscriptions` from a **verified assertion**, and a `TenantChartSequence`.
4. Audit event with correlation id. Idempotent on `(grant jti)`.
5. Further staff are invited **inside DENTRA** (local invitation), then linked to Xoftware identity at first OIDC login.

Open decision OD-ID-2 covers whether DENTRA may also self-register tenants without Xoftware (not recommended for the SaaS model).

## 5. Suspension and reactivation

| Source | Effect in DENTRA | Mechanism |
|---|---|---|
| Subscription `suspended`/`past_due` (Xoftware) | Per approved policy (OD-SUB-2); recommended: `suspended` → read-only + export; `past_due` → full access with banner until grace ends | Entitlement snapshot → `EffectiveAccess` |
| Org membership suspended (Xoftware) | Block **login** and revalidation; local membership flagged `suspended` | OIDC revalidation + `organization.updated`/`entitlement.changed` webhook |
| Clinic admin suspends staff (DENTRA) | Local only. Immediate (session re-checks membership per request) | `tenant_memberships.status` |
| Tenant `closed` | Hard stop for all roles including jobs | Already enforced |

On every state change: delete tenant-scoped cache keys, revoke Sanctum tokens for affected users if membership removed, write audit event.

## 6. Integration without breaking existing behavior

1. **Additive migrations only** (nullable columns, new tables). No drops, no renames. Rollback = drop added columns.
2. **Feature flag** `XOFTWARE_INTEGRATION_ENABLED` (default `false`). While off, existing `MockSubscriptionProvider` path and local login keep working.
3. Replace `MockSubscriptionProvider` behind the existing `EntitlementResolver` contract with `XoftwareEntitlementResolver` **[P]**. `CapabilityResolverService` stays unchanged.
4. Keep `TenantContext`, `TenantScope`, `BelongsToTenant`, `ResolveTenantContext` untouched except removing client-supplied `tenant_id` handling.
5. Run existing suite (145 pass baseline) before and after each step. No test is disabled or has isolation relaxed.

## 7. Risks

- Org ↔ tenant mismatch is the highest-impact failure. Mitigation: unique link, reject unmapped orgs, test TI-10/TI-11.
- Stale local mirror of subscription. Mitigation: assertion TTL, fail-closed policy, reconciliation job (see subscription doc).
- Branch semantics diverge from Xoftware limits (Xoftware has no branch limit concept verified). Branch limits must be a plan **feature limit** defined in the catalog, then enforced locally.
