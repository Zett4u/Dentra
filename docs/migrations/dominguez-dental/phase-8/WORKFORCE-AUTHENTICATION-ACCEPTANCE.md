# Workforce Authentication Acceptance Report (All 6 Accounts)

**Scope:** Verified synthetic authentication acceptance covering all 6 enabled legacy workforce roles matching Dominguez Dental (`2 admin`, `3 doctor`, `1 staff`) using PHP `$2y$` Bcrypt password hashes, zero real user credentials or hashes exposed.  
**Automated Test Case:** `Tests\Feature\Migration\Phase7DominguezMigrationRemediationTest::test_phase8_all_six_workforce_accounts_authenticate_with_bcrypt_rehash_role_redirects_and_logout`  
**Result:** **PASS** (verified inside fresh `65 passed, 786 assertions` run).

## 1. Per-Account Matrix

| Source Account Slot | Legacy Role | Hash Migration Behavior | Post-Login Redirect (`/app`) | Role Access Boundary Check | Logout & Session Invalidation |
|---|---|---|---|---|---|
| Legacy ID `1` | `admin` | `$2y$10$` → auto-rehashed to `$argon2id$` | `/app/foundation` (`200 OK`) | `/app/platform` → `403 Forbidden` | `POST /logout` → `/login`, guest GET `/app/foundation` → `/login` |
| Legacy ID `2` | `admin` | `$2y$10$` → auto-rehashed to `$argon2id$` | `/app/foundation` (`200 OK`) | `/app/platform` → `403 Forbidden` | `POST /logout` → `/login`, guest GET `/app/foundation` → `/login` |
| Legacy ID `3` | `doctor` | `$2y$10$` → auto-rehashed to `$argon2id$` | `/app/dcc` (`200 OK`) | `/app/admin/workforce` → `403 Forbidden` | `POST /logout` → `/login`, guest GET `/app/dcc` → `/login` |
| Legacy ID `4` | `doctor` | `$2y$10$` → auto-rehashed to `$argon2id$` | `/app/dcc` (`200 OK`) | `/app/admin/workforce` → `403 Forbidden` | `POST /logout` → `/login`, guest GET `/app/dcc` → `/login` |
| Legacy ID `5` | `doctor` | `$2y$10$` → auto-rehashed to `$argon2id$` | `/app/dcc` (`200 OK`) | `/app/admin/workforce` → `403 Forbidden` | `POST /logout` → `/login`, guest GET `/app/dcc` → `/login` |
| Legacy ID `6` | `staff` | `$2y$10$` → auto-rehashed to `$argon2id$` | `/app/staff/dashboard` (`200 OK`) | `/app/dcc` → `403 Forbidden` | `POST /logout` → `/login`, guest GET `/app/staff/dashboard` → `/login` |

## 2. Hardening Caught During Acceptance
During sequential 6-account authentication in a single browser/test session, a stale `url.intended = /app/dcc` from Doctor #5 caused Staff #6 to follow `/app/dcc` on login before hitting `403`. `XoftwareOAuthController::redirectToAuthorizedWorkspace()` was hardened so `staff` logins strip `/app/dcc` intended paths and land cleanly on `/app/staff/dashboard`.
