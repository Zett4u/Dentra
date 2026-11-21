# 03 — XOFTWARE X OIDC REDIRECTION: ROOT CAUSE ANALYSIS & RESOLUTION

**Defect Statement:** Authenticating with a Xoftware X account from DENTRA Clinic Admin redirected or opened into the Xoftware X application instead of returning to DENTRA Clinic Admin.  
**Severity:** P0 Authentication Flow & Route Preservation Defect  
**Resolution Status:** RESOLVED & VERIFIED  

---

## 1. Root Cause Breakdown

Through full-stack analysis across DENTRA V2 and Xoftware X IdP, four interconnected failure modes were identified:

```
[User visits DENTRA /app/admin/staff]
          │
          ▼
[Laravel Auth Middleware] ── Redirects to /login, stores session('url.intended')
          │
          ▼
[DENTRA /login (LoginNotice.tsx)] ── "Sign in with Xoftware X" clicked
          │
          ├── (Issue 1) ssoUrl did not forward redirect_to parameter
          │
          ▼
[DENTRA /auth/xoftware-redirect]
          │
          ├── (Issue 2) Controller generated OAuth state but failed to persist intended_url in session('xoftware_oauth')
          │
          ▼
[Xoftware X IdP /oauth/authorize]
          │
          ├── (Issue 3) If redirect_uri did not match registered client URIs, Xoftware X rejected oidc_txn
          │             Direct login fallback on Xoftware X trapped user in Xoftware X /app
          │
          ▼
[Xoftware X completes auth & calls DENTRA /auth/xoftware-callback]
          │
          ▼
[DENTRA XoftwareOAuthController::callback]
          │
          ├── (Issue 4) Controller hardcoded redirects:
          │             - Platform operators -> /app/platform/integrations/xoftware
          │             - Clinic admins -> /app/foundation
          │             Completely discarded original requested route /app/admin/staff!
```

---

## 2. Technical Remediation

### A. Intended Route Preservation in `XoftwareOAuthController::redirect`
In `app/Http/Controllers/Auth/XoftwareOAuthController.php`:
1. Safely extract intended destination from `request()->query('redirect_to') ?: session('url.intended')`.
2. Validate path using strict anti-open-redirect rules:
   - Must start with `/app/`.
   - Must not start with `//` (prevent protocol-relative URL attacks).
3. Persist `intended_url` inside `session('xoftware_oauth')`.
4. Fall back to `route('web.auth.xoftware.callback.get')` if `config('services.xoftware_x.redirect_uri')` is empty.

### B. Destination Routing in `XoftwareOAuthController::callback`
1. Before forgetting OAuth session, extract `$intendedUrl = $storedAuth['intended_url'] ?? session('url.intended')`.
2. For Platform Operators:
   - If `$intendedUrl` is present within `/app/`, activate the user's primary clinic tenant membership context (if present) and redirect them directly to `$intendedUrl` instead of the generic platform integrations tab.
3. For Clinic Administrators (`admin`, `org_owner`, `branch_admin`):
   - If `$intendedUrl` is a valid `/app/*` destination, redirect to `$intendedUrl`.
   - Otherwise, default safely to `route('app.foundation')`.
4. For Doctors and Staff:
   - Validate authorization: non-administrators attempting to access `/app/admin/*` fall back to their authorized role workspace (`route('app.dcc.index')` or `route('app.staff.dashboard')`).

### C. Dynamic Frontend Preservation in `LoginNotice.tsx`
In `resources/js/Pages/Auth/LoginNotice.tsx`:
- When clicking "Sign in with Xoftware X" or "Sign in with Google", inspect `window.location.search` for `redirect_to`.
- Append `redirect_to` to the OAuth redirect endpoint so that explicit query-based deep links are preserved into the OAuth state.

---

## 3. Verification Evidence

1. Automated Test: `Tests\Feature\Auth\XoftwareSSOFlowTest::test_oidc_preserves_intended_destination_and_redirects_to_dentra_clinic_admin`.
   - Initiates redirect with `redirect_to=/app/admin/staff`.
   - Simulates valid Central IdP code callback with admin role.
   - Asserts response is HTTP 302 redirecting strictly to `/app/admin/staff`.
   - Result: **PASS (15 / 15 tests passed in suite)**.
