# DENTRA V2 — Component Stack Decisions & Architectural Boundaries

**Milestone:** Mobile UI Finalization  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Component Stack Evaluation

DENTRA V2 is built on a modern, robust, and verified frontend architecture:
- **Core Framework**: React 19 + TypeScript + Inertia.js (v2 client) + Vite 7.
- **Styling**: Tailwind CSS v4 with custom brand tokens (`#122a50` midnight navy, `#2897b3` cyan, `#c5a059` gold).
- **Icons**: Lucide React (`lucide-react`) for UI controls and Bootstrap Icons (`bi-*`) for specialized clinical/legacy badges.
- **Animation**: Motion for React (`motion/react`) for layout springs, tab indicators, and bottom sheet physics.
- **Calendar Engine**: FullCalendar v7 (`@fullcalendar/react`, `@fullcalendar/timegrid`, `@fullcalendar/daygrid`, `@fullcalendar/list`, `@fullcalendar/interaction`).
- **UI Primitives**: Radix UI primitives & custom accessible components (dialogs, drawers, dropdowns).

---

## 2. Key Architecture Decisions

### Decision 1: FullCalendar Responsive Grid for Mobile
- **Problem**: Previously, `Calendar.tsx` branched on `isMobile` to render `MobileAgendaView`, removing the calendar grid.
- **Decision**: Keep `ClinicCalendar` (FullCalendar) active on mobile viewports. On screens `< 768px`:
  - Default view is `timeGridDay` (single day vertical time grid) to provide optimal touch target height (minimum 44px per slot).
  - Provide a compact mobile header with view switching between **Day** (`timeGridDay`), **Week** (`timeGridWeek`), **Month** (`dayGridMonth`), and **Agenda** (`listWeek`).
  - Mobile date header features quick navigation arrows, "Today" pill, and mini date strip.
  - Tapping an appointment block opens the responsive `AppointmentQuickView` slide-over / bottom drawer.
  - Floating Action Button (FAB) or direct slot tap enables appointment booking without cluttered desktop toolbars.

### Decision 2: Treatment Ledger Dual-Mode Presentation
- **Problem**: The Digital Index Card table requires 11 columns which cannot fit on a 360px viewport without extreme horizontal scrolling.
- **Decision**: In `TreatmentLedger.tsx`:
  - **Desktop (`md:block`)**: Remains the exact 11-column tabular digital index card with inline inputs, visit footers, and lifetime metrics.
  - **Mobile (`md:hidden`)**: Renders the **Mobile Treatment Card System**:
    - Each procedure is a structured, elevated touch-card.
    - Preserves grouping by visit (expandable encounter accordions) and chronological sorting.
    - All fields (date, tooth, procedure, fee, discount, paid) remain editable with touch-friendly input sheets.
    - Quick Add procedures bar and Procedure Catalog modal are adapted for mobile bottom sheet/dialog viewports.
    - Payment recording uses the verified `handleRowPaymentSubmit` workflow.

### Decision 3: Bottom Navigation & Safe Area Geometries
- **Problem**: Modern mobile browsers (iOS Safari, Android Chrome) have dynamic address bars and home indicator notches (`env(safe-area-inset-bottom)`).
- **Decision**:
  - `MobileBottomNav` uses fixed positioning with `z-[1030]`, 60px height + `env(safe-area-inset-bottom, 16px)`.
  - Main app layouts add responsive bottom padding `pb-20` on `< lg` to ensure content and action buttons are never obscured by the navigation bar or virtual keyboard.
  - Sticky headers use `backdrop-blur-md` for native iOS/Android feel.

### Decision 4: No Unnecessary Dependencies
- All mobile capabilities are built strictly using the existing dependencies.
- No duplicate libraries, no invasive global style resets, and zero alterations to backend APIs.
