# DENTRA V2 — Module 2.6.5 Final Security Release Gate

**Document ID:** `docs/testing/DENTRA_MODULE2_6_5_FINAL_SECURITY_RELEASE_GATE.md`
**Phase:** Module 2.6.5 — Sections 8 & 9 (Read-Only Independent Verification & Release Gate)
**Date:** `2026-11-25`

---

## 1. Selected Final Verdict

### **`B — Ready with documented limitations and owner decisions.`**

**Basis:** Zero active critical or high-severity vulnerabilities exist in the current implementation (`routes/web.php` has zero identity-unlinking endpoints, all active OIDC flows emit `external_identity.linked` / `oauth.*` audit events, Eloquent `ExternalIdentity` deletion logs `external_identity.deleted`, and InnoDB `SELECT ... FOR UPDATE` invitation concurrency is proven). However, three **Low-severity architectural/audit limitations** (`FINDING-ATTR-01`, `FINDING-DEL-01`, `FINDING-DEL-02`) exist under the no-migration constraint, alongside external staging blockers **`BLK-STG-01..05`**.

---

## 2. Documented Findings & Limitations

| Finding ID | Severity | File & Line | Actual Behavior & Impact | Remediation & Auth Required |
|---|---|---|---|---|
| **`FINDING-ATTR-01`** | **Low** | [`ExternalIdentity.php:29-43`](file:///home/zendrick/projects/Clinic/app/Models/ExternalIdentity.php#L29-L43), [`User.php:278-286`](file:///home/zendrick/projects/Clinic/app/Models/User.php#L278-L286) | `ExternalIdentity::booted()` sets `actor_id = $identity->user_id` so `hasCentralManagedIdentity()` detects Eloquent deletes even if triggered by an admin, conflating actor and subject in `security_audit_events`. | Optional post-release cleanup: store `subject_user_id` (or `resource_type='user', resource_id`) and keep `actor_id = auth()->id()`; **no migration needed**, owner approval required if editing code. |
| **`FINDING-DEL-01`** | **Low** | [`app/Services/Auth/ExternalIdentityService.php:172`](file:///home/zendrick/projects/Clinic/app/Services/Auth/ExternalIdentityService.php#L172) | Dormant unrouted helper `unlinkAccount()` uses `ExternalIdentity::where(...)->delete()` (mass delete bypassing Eloquent `deleted` hook). Currently unreachable via web/API routes. | Before ever routing `unlinkAccount()`, switch to model `->delete()` or explicit audit logging (`owner approval required`). |
| **`FINDING-DEL-02`** | **Low** | [`2026_01_01_000004_create_external_identities_table.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_01_01_000004_create_external_identities_table.php) | Without a schema `users.auth_origin` column or DB trigger, raw SQL / query-builder deletions on `external_identities` are caught **only if** prior OIDC/link audit events exist for `actor_id = user.id`. | Add immutable `users.auth_origin` enum in a future **owner-approved migration** if raw-SQL immunity is required. |

---

## 3. Preserved External Blockers & Hard Stop (`BLK-STG-01..05`)

- **`BLK-STG-01` (Owner Packaging Auth):** Authorize Commits `4a` (`12` app/infra), `4b` (`15` tests), `4c` (`75` Markdown docs), external PNG archive (`98` PNGs), and `git push origin staging`.
- **`BLK-STG-02..05` (Module 2.7 Staging Gate):** Staging backup/scratch restore, live `staging.xoftwarex.com` subscription checks, Dokploy `.env`/HTTPS/`phpredis`/`/dev/session-login -> 404`/OIDC/JWKS/webhooks, and `LOG_STACK=daily`/worker/scheduler checks.
- **Hard Stop:** `0` code edits, `0` schema edits, `0` commits, `0` pushes, `0` deployments, and Module 3 remains **STRICTLY LOCKED**.
