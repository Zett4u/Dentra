# DENTRA V2 — NAVIGATION & SINGLE CANONICAL LOGOUT UX ACCEPTANCE

**Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2 Clinic Repository)  
**Date:** November 6, 2026  
**Status:** **ACCEPTED & VERIFIED IN CHROMIUM ACROSS DESKTOP, TABLET & MOBILE**

---

## 1. Root Cause of the Redundant Log Out Defect

In the previous layout shell ([`resources/js/Components/ui/AppShellLayout.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/AppShellLayout.tsx)):
- A prominent `Log Out` button (`data-testid="sidebar-logout-button"`) was rendered in the bottom footer of the left navigation sidebar.
- A second standalone `Log Out` button (`data-testid="header-logout-button"`) was rendered directly in the top navigation bar on the same screen.
- Neither location provided a unified account switcher for Clinic Organizations (`Tenant`) or Operational Branches (`Branch`).

---

## 2. Canonical Single-Account-Menu Architecture (Section 9)

### 2.1 Zero Duplicate Logout Buttons
- Removed `sidebar-logout-button` from the desktop and mobile sidebar footers in [`AppShellLayout.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/AppShellLayout.tsx).
- Removed standalone `header-logout-button` from the top header bar in [`AppShellLayout.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/AppShellLayout.tsx) and [`Billing/Packages.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/Packages.tsx).
- Replaced the sidebar footer with a non-clickable **Active Branch Context Badge** (`data-testid="sidebar-branch-summary"`) displaying the active branch name and tenant subscription state.

### 2.2 Single Canonical User Account Menu (`data-testid="user-menu-button"`)
Located in the top-right header across Desktop (`1280×800`), Tablet (`1024×768`), and Mobile (`375×812`) viewports, clicking `data-testid="user-menu-button"` opens `data-testid="user-menu-panel"` containing:
1. **Authenticated Identity Header**:
   - Full name, email address, role badge (`Clinic Owner`, `Clinic Administrator`, `Branch Manager`, `Dentist`, `Clinic Staff`), and active Clinic (`Tenant`) & Branch (`Branch`) labels.
2. **Clinic Organization Switcher (`data-testid="switch-tenant-select"`)**:
   - Shown when the authenticated user belongs to multiple clinic organizations (`POST /app/context/switch-tenant`).
3. **Active Branch Switcher (`data-testid="switch-branch-select"`)**:
   - Switches the session's active operational branch (`POST /app/context/switch-branch`) among the user's assigned active branches.
4. **Operational Capabilities & Role Preset Display (`data-testid="user-menu-capabilities"`)**:
   - Displays active capability tags (`Reception & Queue`, `Doctor DCC`, `Calendar`, `Billing & POS`, `Patient Records`).
   - Dynamically highlights **`All-in-One Doctor`** for solo practice dentists holding full reception and treatment privileges.
5. **Clinic Administration & Team Shortcut (`data-testid="menu-clinic-admin-link"`)**:
   - Navigates directly to `/app/foundation`.
6. **Single Canonical Log Out Action (`data-testid="menu-logout-button"`)**:
   - Submits `POST /logout` via Inertia `router.post('/logout')`.
   - Includes an `isLoggingOut` state guard preventing duplicate submissions on rapid clicks.

### 2.3 Server-Side Session Termination & GET `/logout` Safety
- `POST /logout` ([`XoftwareOAuthController::logout`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L475-L515)):
  - Logs `auth.logout` via `SecurityAuditService`.
  - Calls `Auth::guard('web')->logout()`.
  - Calls `$request->session()->invalidate()` and `$request->session()->regenerateToken()`.
  - Redirects to `/login?notice=logged_out` (or Central OIDC end-session URL when configured).
- `GET /logout` ([`routes/web.php`](file:///home/zendrick/projects/Clinic/routes/web.php#L78-L85)):
  - Never logs out a user or mutates session state; safely redirects authenticated users to `route('home')` and guests to `route('login')`.
- Back-button & post-logout protection:
  - Revisiting `/app/foundation` or any `/app/*` route after `POST /logout` immediately redirects to `/login`.

