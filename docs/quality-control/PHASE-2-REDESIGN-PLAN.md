# DENTRA V2 — Phase 2: Redesign Plan

## 1. Executive Summary & Objectives
Phase 2 transforms the DENTRA clinic management experience into an enterprise-grade healthcare SaaS platform. This phase directly resolves key user feedback and delivers:
1. **Premium Interactive Sidebar**: Refined navigation hierarchy, clean icon consistency, proper collapsed rail states, and complete suppression of native browser scrollbars.
2. **Reception & Queue Operational Workspace**: A cohesive receptionist workspace at `/app/staff/dashboard` with 4 compact KPI cards, quick walk-in modal admission, separated appointment vs walk-in queues, and real-time dentist room availability.
3. **Multi-Doctor Public TV Queue Display**: A full 16:9 widescreen display at `/app/queue/public-display` supporting concurrent doctor calling bays, loud visual room indicators, two-column waiting queues (Appointed vs Walk-In), audio chime cues, and strict `LAST NAME, FIRST INITIAL` zero-PHI privacy.
4. **Account Menu Unification**: Consolidated user profile actions into a single `My Profile` entry, eliminating duplicate account settings options.
5. **Button & Interaction Consistency**: Standardized color tokens and state indicators across primary, secondary, and destructive controls.

---

## 2. Component Architecture & Technology Stack
- **Framework**: Laravel 11 + Inertia.js 2 + React 19 + TypeScript
- **Styling**: Tailwind CSS v4 with custom design tokens (`#122a50` deep navy, `#c5a059` warm gold, `#0d9488` clinical teal, `#f8fafc` slate neutral background)
- **Component Primitives**: Radix UI / shadcn-compatible accessible primitives (Dialog, Tabs, Badge, Card, Tooltip, DropdownMenu)
- **Data Display**: TanStack Table compatible column structures with responsive table containers
- **Iconography**: Bootstrap Icons standardized across all navigation and action controls

---

## 3. Work Breakdown & Phased Execution

### Phase 2.1: Navigation & Shell Refinement
- Suppress scrollbars on collapsed and expanded sidebar navigation rails via scoped CSS and inline vendor prefixes (`scrollbar-width: none`, `-ms-overflow-style: none`, `::-webkit-scrollbar { display: none }`).
- Restrict `Home` navigation item to mobile drawer only (`mobileOnly: true`), hiding it on desktop viewports (`lg:hidden`).
- Consolidate user dropdown menu to a single `My Profile` button.

### Phase 2.2: Reception & Queue Workspace Re-engineering
- Rebuild `resources/js/Pages/Staff/Dashboard.tsx` with:
  - Header: "Reception & Queue" with primary "+ Add Walk-in" button and secondary "Public TV Display" link.
  - KPI Cards: Waiting Patients, Appointments Today, Walk-ins Today, Available Dentists.
  - Interactive Walk-in Admission modal dialog for rapid patient intake.
  - Segmented Queue workspace tabs (`Appointments` vs `Walk-in Queue`).
  - Searchable `Dentist Duty & Availability` card with room assignments and real-time consultation activity.

### Phase 2.3: Multi-Doctor Public TV Display Rebuild
- Rebuild `resources/js/Pages/Queue/PublicDisplay.tsx`:
  - 16:9 full-viewport responsive layout.
  - Live clock and connection indicator.
  - Hero "NOW CALLING" section supporting single or multiple active doctor call-outs with room badges and destination guidance.
  - Two distinct waiting columns: `APPOINTED` (priority) and `WALK-IN`.
  - Integrated Web Audio API chime synthesizer for audible patient notifications.
  - Native Fullscreen API toggle.
  - Strict privacy filter: format all patient names as `LAST NAME, F.` only.

### Phase 2.4: Verification, Test Suites & Visual Acceptance
- Validate TypeScript compilation (`tsc --noEmit`).
- Run Vitest component test suites.
- Run PHPUnit feature and concurrency test suites.
- Capture automated full-resolution Playwright screenshots for visual acceptance.
