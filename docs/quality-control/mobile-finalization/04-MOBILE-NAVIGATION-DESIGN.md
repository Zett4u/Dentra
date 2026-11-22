# Mobile Navigation Redesign Specification (Phase 4)

**Milestone:** DENTRA V2 — Mobile UI Finalization, Admin Overview & Clinic Operations Mode Integration  
**Date:** 2026-11-22  
**Status:** IMPLEMENTED & VERIFIED  

---

## 1. Visual & Interaction Architecture

The mobile bottom navigation bar (`MobileBottomNav.tsx`) has been redesigned to deliver a tactile, responsive navigation experience adhering strictly to Google Material and iOS Human Interface Guidelines.

### 1.1 Visual Guidelines Adherence
- **Surface & Material:** Pure clean surface (`bg-white/95`) with frosted glass backdrop blur (`backdrop-blur-md`), subtle top border (`border-t border-slate-200/80`), and light ambient elevation shadow (`shadow-[0_-4px_20px_rgba(15,23,42,0.06)]`).
- **Icon Taxonomy (Lucide SVG):**
  - **Home:** `Home` (`lucide-react`)
  - **Workforce:** `Users` (`lucide-react`)
  - **Reports:** `BarChart3` (`lucide-react`)
  - **Branch:** `Building2` (`lucide-react`)
  - **Calendar:** `CalendarDays` (`lucide-react`)
  - **Workspace:** `ClipboardList` (`lucide-react`)
  - **Patients:** `Users` (`lucide-react`)
  - **More:** `LayoutGrid` (`lucide-react`)
  - **Platform Overview:** `LayoutDashboard` (`lucide-react`)
  - **Platform Clinics:** `Building2` (`lucide-react`)
  - **Platform Accounts:** `Users` (`lucide-react`)
  - **Platform Monitoring:** `Activity` (`lucide-react`)
  - **Platform More:** `LayoutGrid` (`lucide-react`)
- **Typography & Labels:** High-legibility `text-[10.5px] sm:text-[11px]`, bold active label in dark navy (`text-[#122a50]`), medium inactive label in neutral slate (`text-slate-600`).
- **Spring Pill Active Indicator:** `motion/react` spring animation (`layoutId="dentra-bottom-nav-indicator"`, `stiffness: 450, damping: 35`) rendering a subtle pill (`bg-teal-50/90 border border-teal-200/60`).
- **Dynamic Grid Layout:** Calculated via `style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}` ensuring balanced horizontal distribution for 5-tab Team-Based Admin (`Home`, `Workforce`, `Reports`, `Branch`, `More`), 5-tab Solo Practice Admin (`Home`, `Calendar`, `Workspace`, `Patients`, `More`), and operational staff layouts.
- **Touch Target Integrity:** Every navigation item enforces minimum touch bounds of `>= 44x44px` with `min-h-[44px]` touch containers.
- **Safe Area Support:** Accommodates notch and home indicator geometry with `pb-[env(safe-area-inset-bottom)]`.

---

## 2. More Navigation Bottom Sheet Architecture

1. **Trigger:** Activated via the `More` tab (`id: 'more'`) through a sheet trigger.
2. **Context Switchers:** Integrated clinic organization and branch switchers allowing fast branch hopping on mobile.
3. **Team-Based Mode (Administrator):**
   - **Administration Section:**
     - Clinic Packages & Services (`/app/admin/packages-services`)
     - Audit Logs (`/app/audit-logs`)
     - Clinic Settings (`/app/admin/settings`)
     - Data Portability & Exports (`/app/admin/exports`)
   - Workforce Management, Branch Management, and Reports are hosted directly on the persistent bottom dock.
   - Doctors and Schedules are consolidated inside the Workforce Management console (`/app/admin/workforce`) rather than cluttering the More sheet.
   - Operations section is omitted for administrators in Team-Based mode.
4. **Solo Practice / All-in-One Mode (Administrator):**
   - **Operation Section:**
     - Reception (`/app/staff/dashboard`)
     - Follow-Up Center (`/app/follow-ups`)
     - Billing (`/app/billing`)
   - **Administration Section:**
     - Workforce Management (`/app/admin/workforce`)
     - Branch Management (`/app/admin/branches`)
     - Management Reports (`/app/admin/reports`)
     - Clinic Packages & Services (`/app/admin/packages-services`)
     - Audit Logs (`/app/audit-logs`)
     - Clinic Settings (`/app/admin/settings`)
     - Data Portability & Exports (`/app/admin/exports`)
5. **Deduplication:** Bottom navigation destinations and consolidated sub-tabs are strictly deduplicated, eliminating redundancy and matching desktop navigation semantics.

---

## 3. Automated Test Verification
- `Stage8MobileExperience.test.tsx` (14/14 passed)
- `MobileOperationsModeNavigation.test.tsx` (10/10 passed)
- `ExpandableSearchBar.test.tsx` (4/4 passed)
- Verified dynamic 5-column grid rendering for both Team-Based and Solo Practice modes.
