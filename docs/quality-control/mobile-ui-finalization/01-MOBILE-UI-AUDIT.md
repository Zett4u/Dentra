# DENTRA V2 — Mobile UI Audit & Baseline Assessment

**Milestone:** Mobile UI Finalization  
**Scope:** Whole Application Native-App Quality Mobile Redesign  
**Target Viewports:** 320px, 360px, 375px, 390px, 412px, 430px, 600px, 768px (Portrait & Landscape)  
**Desktop Protection Rule:** Zero Visual or Behavioral Regressions on Desktop (>= 1024px / 1280px)

---

## 1. Executive Summary

Prior to this milestone, DENTRA V2 featured a finalized, high-fidelity desktop UI optimized for wide workstation monitors, multi-column clinical tables, split-screen charting, and full calendar grids. While basic responsive classes were present in several views, mobile viewports suffered from key limitations:

1. **Digital Index Card (DCC / Clinical Ledger)**:
   - In desktop viewports, the DIC displays an 11-column tabular ledger with inline editing, quick adding, and visit grouping.
   - On small viewports (< 768px), forcing a multi-column table resulted in horizontal overflow or cramped columns.
   - An early prototype of mobile cards only mapped current visit rows without accounting for patient history, full visit grouping accordions, status filters, procedure catalog integration, or complete mobile editing workflows.

2. **Appointments Calendar**:
   - On desktop, FullCalendar renders day, week, month, and resource views with Google Calendar-inspired styling.
   - On mobile (< 768px), the entire calendar grid was replaced by `MobileAgendaView`, turning the calendar into a generic appointment list instead of maintaining its core identity as a Google Calendar-inspired visual calendar.
   - The user explicitly mandated: *The Calendar must visually remain a calendar with vertical time grid, touch-friendly event chips, day/week/month navigation, and not a generic list replacing the calendar.*

3. **Application Shell & Navigation**:
   - Desktop uses a fixed left sidebar with hierarchical navigation.
   - Mobile uses `MobileBottomNav` for 5 key destinations (Home, Calendar, DCC/Workspace, Patients, More) and a bottom sheet for secondary modules.
   - Top header on mobile required standardization across all admin, clinical, and settings panels.

4. **Module Panels (Patients, Billing, Workforce, Packages, Settings)**:
   - Data tables needed mobile-adapted card presentations so clinicians and staff on tablets and smartphones can perform their duties seamlessly without pinching or horizontal panning.

---

## 2. Module-by-Module Audit

| Module | Route / Component | Desktop Status | Mobile Baseline Finding | Target Mobile Experience |
|---|---|---|---|---|
| **Digital Index Card (DIC)** | `Components/Clinical/TreatmentLedger.tsx` | Finalized (11 cols) | Table overflowing; incomplete card mapping | Touch-first Treatment Cards with visit accordions, financial breakdowns, inline edit & payment allocation |
| **Calendar** | `Pages/Appointments/Calendar.tsx` | Finalized (Google Cal style) | Replaced by `MobileAgendaView` card list | FullCalendar responsive vertical time grid (Day/Week/Month), touch time slots, appointment chips, detail drawer |
| **Doctor Command Center (DCC)** | `Pages/Clinical/Workspace.tsx` | Finalized (split workspace) | Cramped odontogram & ledger stack | Tabbed mobile clinical workspace, sticky header with patient banner, quick action sheet |
| **Patient Records** | `Pages/Patients/Workspace.tsx`, `LedgerTab.tsx` | Finalized | Tabs wrap awkwardly on 360px | Sticky search bar, horizontal scrollable tab pills, mobile patient identity card, mobile DIC ledger |
| **Dashboard / Admin Overview** | `Pages/Home/Index.tsx`, `Pages/Admin/Dashboard.tsx` | Finalized | Metric grids 4-columns wide | 2-column or 1-column responsive cards, touch quick-action pills, collapsible alert feed |
| **Follow-Up Center** | `Pages/FollowUps/Index.tsx` | Finalized | Desktop table layout | Mobile recall cards with direct call/SMS actions and date status pills |
| **Billing & Invoices** | `Pages/Billing/Index.tsx`, `InvoiceShow.tsx` | Finalized | Desktop billing tables | Mobile invoice cards, financial metric carousel, touch-friendly payment modal |
| **Workforce Management** | `Pages/Admin/Workforce.tsx` | Finalized | 5 desktop tabs & wide tables | Mobile tab pills, member identity cards, doctor profile drawer, touch schedule editor |
| **Packages & Services** | `Pages/Admin/PackagesServices.tsx` | Finalized | Dense tables & split forms | Mobile package cards, accordion procedure list, touch search & edit modal |
| **Branch & Clinic Admin** | `Pages/Admin/Branches.tsx`, `Settings.tsx` | Finalized | Multi-column forms & tables | Clean card stack, responsive toggle switches, touch-friendly save triggers |

---

## 3. Strict Execution Principles

1. **Desktop UI is Finalized & Protected**: All desktop breakpoints (`lg:`, `xl:`, and desktop media queries) remain visually and functionally intact. No desktop table, sidebar, or layout is altered.
2. **Clinical Data & Logic Preserved**: No calculations, ledger reconciliation, visit statuses, or database schemas are changed.
3. **No External Framework Rewrites**: Reuses existing FullCalendar, Tailwind, Radix UI, Motion, and Lucide React dependencies.
