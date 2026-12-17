# Webhook Ordering & Organization Member Sync Report (`WS1-04`)

**File:** `app/Http/Controllers/Api/V1/WebhookController.php`

---

## 1. Durable Idempotency Claim Before Mutations

- Moved read-only tenant lookup (`xoftware_org_id`, `tenant_id`, bound `external_subscription_id`), Redis fast-path replay check (`checkRedisReplayFilter()`), unresolved-tenant `422` validation, and MySQL durable lock claim (`claimDurableWebhook()`) ahead of `provisionTenantForOrganization()`.
- Automatic tenant creation for new subscription/provisioning webhooks now runs strictly inside the transactional business boundary after durable idempotency has been claimed, using `lockForUpdate()` so duplicate or replayed webhooks never create stray tenants.
- Added cache & offline-lease revocation (`DatabaseEntitlementResolver::forgetTenant()` + `CentralEntitlementClient::revokeCachedEntitlements()`) inside subscription/entitlement webhook updates when the resulting state disallows operational writes.

---

## 2. Central Organization Member, Ownership, and Invitation Synchronization

- **`organization.member.removed`**: Marks matching `TenantMembership` `status = 'inactive'` with `revoked_at = now()`, sets matching `BranchMembership` `status = 'inactive'`, invalidates `CapabilityResolver`, deletes Sanctum tokens/DB sessions if the user has no other active clinic memberships, logs security audit, and publishes `dentra:sse:revoke` after commit.
- **`organization.member.suspended` / `organization.member.deactivated`**: Sets `TenantMembership` `status = 'suspended'`, deactivates `BranchMembership`, and revokes active tokens/sessions/SSE streams scoped to that organization only.
- **`organization.member.reactivated`**: Reactivates existing suspended `TenantMembership` and clears `revoked_at` / `suspension_reason` cleanly.
- **`organization.member.role_updated` / `organization.member.updated`**: Maps central roles fail-closed (`owner`/`org_owner` -> `org_owner`, `admin`/`tenant_admin` -> `admin`, `clinic_dentist`/`dentist`/`doctor` -> `doctor`, `staff`/`receptionist`/`member` -> `staff`), ignoring unknown role values and syncing `users.role` while triggering `CapabilityResolver` cache invalidation.
- **`organization.ownership.transferred`**: Atomically demotes `previous_owner_user_uuid` (`org_owner` -> `admin`) and promotes `new_owner_user_uuid` -> `org_owner` inside the tenant transaction.
- **`organization.invitation.*`**: Synchronizes `organization.invitation.revoked` and `organization.invitation.accepted` states on matching `WorkforceInvitation` rows without granting clinic access prematurely.
