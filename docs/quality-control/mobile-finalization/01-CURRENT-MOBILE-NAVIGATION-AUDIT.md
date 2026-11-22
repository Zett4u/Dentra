# 01-CURRENT-MOBILE-NAVIGATION-AUDIT.md
# Mobile Navigation Architecture & Root Resolution Audit
**Milestone:** DENTRA V2 — Mobile UI Finalization, Admin Overview & Clinic Operations Mode Integration
**Date:** November 22, 2026
**Audited By:** Lead System Architect & QC Engineering
**Scope:** WS1 (Clinic Repository)

---

## 1. Executive Summary

An architectural audit of the mobile application shell, navigation resolvers, authentication gateways, and landing-page dispatchers was conducted.

The audit identified a critical discrepancy in the legacy mobile landing resolver:
- **Observed Defect:** Authenticated clinic administrators (`org_owner`, `admin`, `branch_admin`) on mobile clients were unconditionally routed to `/app/home` (Live Queue & Daily Metrics) instead of Admin Overview (`/app/admin`).
- **Impact:** Clinic administrators on mobile devices saw an operational queue dashboard as their default Home instead of the canonical administrative command center, and the mobile bottom navigation exposed operational clinical modules (`Workspace`, `Calendar`, `Patients`) regardless of the clinic's configured **Operations Mode**.
- **Root Cause:** In `FrontendFoundationController::root` and post-login redirection logic, `self::isMobileDevice($request)` routed all users to `route('app.home')`. Concurrently, `resources/js/lib/mobileNav.ts` statically returned a 5-tab navigation model without evaluating the clinic or branch's effective `operations_mode`.

---

## 2. Component & Route Resolution Inventory

### 2.1 Mobile Application Shell (`AppShellLayout.tsx`)
- **Shell Structure:** Wraps all authenticated views (`Pages/Admin/*`, `Pages/Home/*`, `Pages/Appointments/*`, `Pages/Dcc/*`, `Pages/Patients/*`).
- **Responsive Geometry:**
  - Viewports `< 1024px` render the mobile application header (<= 64px, frosted glass `bg-white/95 backdrop-blur-md`, safe-area top inset padding) and persistent bottom navigation (`MobileBottomNav.tsx`).
  - Viewports `>= 1024px` render the full desktop sidebar (`SidebarNav.tsx`) and desktop application header.
- **Home Navigation Anchor:** Line 444 now dynamically evaluates `isAdmin`:
  ```tsx
  const mobileHomeHref = isPlatformOperator ? '/app/platform' : (isAdmin ? '/app/admin' : '/app/home');
  ```
  This guarantees that tapping the clinic brand/logo in the mobile header directs administrators to `/app/admin`.

### 2.2 Bottom Navigation Component (`MobileBottomNav.tsx`)
- **Fixed Docking:** Positioned at `bottom-0 inset-x-0 z-[1030] lg:hidden`.
- **Dynamic Columns:** Replaces the static `grid-cols-5` with a dynamic CSS grid template:
  ```tsx
  style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
  ```
  - Team-Based Administrator: Exactly 2 equal-width columns (`Home`, `More`).
  - Solo Practice Administrator & Workforce: 5 equal-width columns (`Home`, `Calendar`, `Workspace`, `Patients`, `More`).
- **Icon Taxonomy:** Fully standardized to crisp vector Lucide SVG icons (`Home`, `CalendarDays`, `ClipboardList`, `Users`, `LayoutGrid`).
- **Active State Indicator:** Smooth spring pill using `motion/react` (`layoutId="dentra-bottom-nav-indicator"`).

### 2.3 Navigation Resolver (`mobileNav.ts`)
- **Pure Deterministic Function:** Evaluates authenticated user, effective role, tenant context, active branch context, and operations mode.
- **Operations Mode Evaluation:**
  ```ts
  const branchMode = params.branch?.operations_mode;
  const effectiveMode = (branchMode && branchMode !== 'inherited')
      ? branchMode
      : (params.effectiveAccess?.operations_mode ?? params.tenant?.operations_mode ?? 'team_based');
  ```
- **Active State (`isMobileTabActive`):**
  - `/app/admin`, `/app/admin/`, and `/app/foundation` activate the `home` tab.
  - Sub-modules under `/app/admin/*` (`/app/admin/workforce`, `/app/admin/branches`, `/app/admin/settings`) activate the `more` tab.

---

## 3. Access Resolution & Tenant Isolation

```
User Authentication Request
        │
        ▼
Resolve Tenant & Branch Context
        │
        ├─► Platform Operator? ──► Redirect /app/platform
        │
        ▼
Evaluate Device Type (isMobileDevice)
        │
        ├─► Desktop:
        │       ├─► Doctor ──────► /app/dcc
        │       ├─► Staff ───────► /app/staff/dashboard
        │       └─► Admin ───────► /app/foundation (Admin Dashboard)
        │
        └─► Mobile:
                ├─► Doctor ──────► /app/home (Operational Live Queue)
                ├─► Staff ───────► /app/home (Operational Live Queue)
                └─► Admin ───────► /app/admin (Admin Overview Dashboard)
```

## 4. Verification Checkpoints

1. **Direct URL Navigation:** Navigating to `/app/admin` renders `Admin/Dashboard.tsx` with full KPIs and branches.
2. **Page Refresh:** Refreshing `/app/admin` preserves route state and active tab indicator.
3. **History Navigation:** Browser back/forward correctly updates the active bottom navigation tab.
4. **Tenant Isolation:** No PHI or cross-tenant data leaks to unauthorized roles.

---
*Status: Phase 1 Audit Complete — All issues mapped and architectural solutions implemented.*
