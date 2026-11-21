# 03 — Admin Overview Restoration

## Root Cause
In `resources/js/Components/ui/AppShellLayout.tsx`, the Clinic Admin overview item (`id: 'dashboard'`, `href: '/app/admin'`) inside `adminItems` had `mobileOnly: true`. Because `SidebarNav.tsx` applies `lg:hidden` to `mobileOnly` items, the entry was completely hidden on desktop viewports.

## Implementation
1. Updated `resources/js/Components/ui/AppShellLayout.tsx`:
   - Removed `mobileOnly: true` from the top item in `adminItems`.
   - Set its visible label to **`Admin Overview`** (`id: 'dashboard'`, `href: '/app/admin'`, `icon: 'bi-speedometer2'`, `active: isAdminDashboardActive`).
   - Positioned it as the first item in the Clinic Admin navigation section.
2. Preserved `ClinicAdminController::dashboard` (`/app/admin` and `/app/foundation`), keeping all existing administrative KPI widgets, onboarding progress, branch summaries, and seat governance without creating duplicate routes or metrics.
3. Verified active-state highlighting (`activeSection="admin-dashboard"`), direct URL access, refresh stability, and role protection.
