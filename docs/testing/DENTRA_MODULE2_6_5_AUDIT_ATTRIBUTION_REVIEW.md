# DENTRA V2 — Module 2.6.5 Independent Audit Event Attribution Review

**Document ID:** `docs/testing/DENTRA_MODULE2_6_5_AUDIT_ATTRIBUTION_REVIEW.md`
**Phase:** Module 2.6.5 — Read-Only Security Verification (`0` code/test/DB edits)
**Date:** `2026-11-25`

---

## 1. Schema & Audit Service Findings

- **`security_audit_events` Schema ([`2026_01_01_000063_create_security_audit_events_table.php:12-29`](file:///home/zendrick/projects/Clinic/database/migrations/2026_01_01_000063_create_security_audit_events_table.php#L12-L29)):**
  - Columns: `id`, `tenant_id`, `branch_id`, `actor_type`, `actor_id`, `action`, `resource_type`, `resource_id`, `patient_id`, `ip_address`, `context`, `occurred_at`, `created_at`, `updated_at`.
  - **Key Finding:** The schema has **no dedicated `subject_user_id` column**; `resource_type` + `resource_id` identify the target resource, while `actor_id` identifies the actor.
- **`SecurityAuditService` ([`app/Services/Audit/SecurityAuditService.php:85-100`](file:///home/zendrick/projects/Clinic/app/Services/Audit/SecurityAuditService.php#L85-L100)):** Records `(actorType, actorId, action, tenantId, resourceType, resourceId, context)` with PHI scrubbing.

---

## 2. Per-Event Attribution Analysis (`User::hasCentralManagedIdentity()`)

[`User::hasCentralManagedIdentity()`](file:///home/zendrick/projects/Clinic/app/Models/User.php#L278-L286) queries `security_audit_events` filtering **`where('actor_id', (int) $this->id)`** across four actions:

| Action | Emitting Code & Exact Lines | `actor_id` Value | `resource_type` / `resource_id` | Actor == Subject? | Assessment |
|---|---|---|---|---|---|
| **`external_identity.linked`** | [`app/Domains/Identity/Services/ExternalIdentityService.php:86-98`](file:///home/zendrick/projects/Clinic/app/Domains/Identity/Services/ExternalIdentityService.php#L86-L98) | `(int) $user->id` (newly provisioned OIDC user) | `'user'` / `(string) $user->id` | **Yes** | Safe: only emitted during OIDC self-login provisioning. |
| **`oauth.callback.succeeded`** | [`app/Http/Controllers/Auth/XoftwareOAuthController.php:512-527`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L512-L527) | `(int) $user->id` (authenticating OIDC user) | `'user'` / `(int) $user->id` | **Yes** | Safe: only emitted on OIDC web login. |
| **`oauth.exchange_code.succeeded`** | [`app/Http/Controllers/Auth/XoftwareOAuthController.php:1303-1306`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L1303-L1306) | `(int) $user->id` (API OIDC user) | `'user'` / `(int) $user->id` | **Yes** | Safe: only emitted on OIDC API token exchange. |
| **`external_identity.deleted`** | [`app/Models/ExternalIdentity.php:29-43`](file:///home/zendrick/projects/Clinic/app/Models/ExternalIdentity.php#L29-L43) | `(int) $identity->user_id` *(affected user, NOT logged-in admin)* | `'external_identity'` / `(string) $identity->id` | **NO (if admin/CLI deletes)** | **Functional for protection, semantic caveat (`FINDING-ATTR-01`, Low):** Setting `actorId = $identity->user_id` ensures `hasCentralManagedIdentity()` detects Eloquent deletions even when executed by an admin, **but** conflates the affected subject with `actor_id` in audit logs (and loses which admin performed the delete). |

---

## 3. Verification Conclusion & Recommended Future Improvement

- **Verified:** For all existing OIDC flows (`external_identity.linked`, `oauth.callback.succeeded`, `oauth.exchange_code.succeeded`) and Eloquent `ExternalIdentity::delete()`, `actor_id = user.id` reliably matches the affected user.
- **`FINDING-ATTR-01` (Severity: Low, Requires Owner Approval if Changed):** In a future cleanup, if an admin/CLI identity unlink feature is ever introduced, log `actor_id = auth()->id()` (the admin) and store `subject_user_id` (or `resource_type='user', resource_id=$identity->user_id`) and update `hasCentralManagedIdentity()` to check `(actor_id = $user->id OR (resource_type = 'user' AND resource_id = (string) $user->id))`.
