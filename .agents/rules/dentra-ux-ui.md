# DENTRA V2 — UX/UI Engineering Standard & Architectural Guidelines

**Scope**: Universal UX/UI Standard for all DENTRA frontend engineering and Antigravity agents.  
**Reference Benchmark**: Approved Follow-Up Center mobile implementation & DENTRA Design System Tokens (`resources/js/Components/framework/tokens.ts`, `resources/css/app.css`).

---

## 1. Core Visual Quality Principles

> [!NOTE]
> **Workflow-Adaptive Defaults, Not Rigid Overrides**:
> Treat exact typography sizing and button styling as baseline enterprise defaults, not rigid dogma that overrides module-specific workflows. Each clinical or administrative surface (e.g. Odontogram chart, digital ledger, calendar timeline, billing invoices) retains its unique information architecture, operational density, and ergonomics while adhering to DENTRA's brand tokens and WCAG contrast rules.

1. **Healthcare Software Identity**:
   - DENTRA is enterprise clinical infrastructure. Maintain an authoritative, clean, trustworthy healthcare aesthetic.
   - Primary Brand Identity: Deep Navy (`#122a50`) paired with Clinical Teal (`#0d9488`) and Emerald (`#059669`).
   - Surfaces: Crisp white cards (`#ffffff`) on muted canvas (`#f8fafc`), framed with subtle slate borders (`border-slate-200/80`).

2. **Strict Ban on AI Slop**:
   - **No generic AI dashboard cliches**: Do NOT inject random purple/indigo gradients, oversized decorative metrics, or uncalibrated dark-mode overlays.
   - **No decorative icon clutter**: Icons must serve a clear semantic navigation or status purpose (`lucide-react` or `bootstrap-icons`). Never place icons solely for visual filler.
   - **No nested card soup**: Avoid cards inside cards inside cards. Maintain a flat, purposeful hierarchy with single-level container cards, subtle divider borders, or grouped list items.
   - **Restrained shadows**: Use `shadow-2xs` or `shadow-xs`. Never use heavy, blurry drop shadows (`shadow-xl`, `shadow-2xl`).

3. **Typography Standards**:
   - Font family: `Inter` sans-serif, using system font fallbacks (`--font-sans`).
   - Page Titles: `text-xl sm:text-2xl font-black text-[#122a50] tracking-tight leading-tight`.
   - Section Titles: `text-base sm:text-lg font-bold text-[#122a50] tracking-tight`.
   - Card/Panel Headers: `text-sm sm:text-base font-bold text-slate-900 tracking-tight`.
   - Body Text: `text-xs sm:text-sm text-slate-600 font-normal`.
   - Metadata / Supporting Text: `text-[11px] sm:text-xs text-slate-500 font-medium`.

4. **Button & Control Hierarchy**:
   - **Primary Action**: Solid DENTRA Navy (`bg-[#122a50] hover:bg-[#1a3a6c] text-white font-bold rounded-xl shadow-xs`). Limit to **one** primary action per panel/viewport.
   - **Secondary / Supporting Action**: White surface with slate border (`bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold rounded-xl`).
   - **Interactive / Medical Action**: Teal (`bg-[#0d9488] hover:bg-[#0f766e] text-white font-bold rounded-xl`).
   - **Destructive Action**: Rose/Red (`bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 font-bold rounded-xl`). Destructive actions must ALWAYS trigger a confirmation dialog.
   - **Touch Targets**: Minimum **44px** height (`min-h-[44px]`) on mobile for touch accessibility.

---

## 2. Responsive Behavior & Device Breakpoints

DENTRA interfaces must be engineered **mobile-first** and tested across the full spectrum of supported device viewports:

| Device Category | Target Viewport | Key Layout Behavior |
| :--- | :--- | :--- |
| **Small Mobile** | **360 × 800** | Single-column stack, compact touch targets, zero clipping, sticky first column or mobile card representations. |
| **Standard Mobile** | **390 × 844** | Standard mobile benchmark (iPhone 14/15/16). Full-width controls, touch-scrollable tabs, drawer modals. |
| **Large Mobile** | **430 × 932** | Pro Max / Plus phones. Clean breathing room, max-width constraints on dialogs. |
| **Tablet Portrait** | **768 × 1024** | 2-column grids where appropriate, collapsible filters, responsive table with horizontal overflow container. |
| **Tablet Landscape**| **1024 × 768** | Hybrid layout, sidebars visible, full data tables enabled. |
| **Desktop** | **1440 × 900** | Full enterprise layout: multi-column tables, sticky headers, inline toolbars, persistent sidebar navigation. |

### Responsive Rules
1. **Zero Accidental Horizontal Scroll**: The viewport root must NEVER scroll horizontally. Only intentional data containers (`overflow-x-auto`) may scroll.
2. **Safe Area & Bottom Navigation Offsets**: Mobile screens must respect device notches and the fixed `MobileBottomNav` (64px height). Always apply `pb-28 sm:pb-12` or `pb-safe` to prevent content from hiding behind the bottom nav.
3. **No Squeezed Desktop Tables**: Never compress a 7-column desktop table into a 390px viewport without a sticky first column and horizontal scroll, or an approved dedicated `MobileRecordCard` representation.

---

## 3. Component Architecture & Reuse

1. **Mandatory Reuse of DENTRA Framework**:
   - Look in `resources/js/Components/framework/` before building any new component:
     - `PageContainer`, `PageHeader`, `ContentPanel`
     - `MobileTabNavigation`, `MobileRecordCard`, `MobileActionGroup`, `MobileFilterSheet`, `ContextualSelectionBar`
     - `FrameworkButton`, `MetricGrid`, `TOKENS`
   - Look in `resources/js/Components/ui/`:
     - `DataTable`, `TableToolbar`, `TablePagination`, `Pagination`
     - `Drawer`, `Modal`, `ConfirmDialog`, `StatusBadge`, `RowActionMenu`
2. **Separation of Presentation & Business Logic**:
   - Keep presentational cards and UI layouts modular. Place complex state management, data mutations, and permission guards in page controllers or custom hooks.
3. **TypeScript Strictness**:
   - Never use `any` when an interface or domain type exists.
   - Ensure clean compilation with `npx tsc --noEmit` before any deployment.

---

## 4. UX Behavior & Interaction Requirements

1. **Purposeful Interactive Elements**:
   - Every button, chip, and link must trigger a valid action, route, drawer, or modal. No dead buttons or placeholder alerts.
2. **Search & Filter Integrity**:
   - Search inputs must use `type="text"` (not `type="search"`) to avoid browser-injected double clear buttons, providing our single custom `✕` clear control.
   - Search must filter real-time or debounce appropriately without resetting unrelated view state.
   - Active filters must display count badges and include an immediate "Reset Filters" action.
3. **Intentional States**:
   - Every module must provide purposeful **Loading** (skeleton/spinner), **Empty** (clear icon, message, and call-to-action), and **Error** (actionable retry) states.
4. **Contextual Bulk Actions**:
   - Bulk action bars (e.g. `ContextualSelectionBar`) must only slide into view when 1 or more items are selected, showing selection counts and contextual batch actions.

---

## 5. 7-Phase Design-to-Implementation Workflow

Every future DENTRA UI task must execute through this standardized lifecycle:

```mermaid
flowchart LR
    P1[1. Discovery] --> P2[2. UX Planning]
    P2 --> P3[3. Design & Tokens]
    P3 --> P4[4. Implementation]
    P4 --> P5[5. Browser Testing]
    P5 --> P6[6. Visual Refinement]
    P6 --> P7[7. Visual Approval]
```

1. **Phase 1 — Discovery**: Audit existing module source, data structures, permissions, existing controls, and responsive bugs before writing code.
2. **Phase 2 — UX Planning**: Define information hierarchy, mobile vs desktop layouts, navigation patterns, and accessibility needs.
3. **Phase 3 — Design & Tokens**: Commit to visual direction using DENTRA tokens (`#122a50`, `#0d9488`, `rounded-2xl`, `min-h-[44px]`).
4. **Phase 4 — Implementation**: Build components, preserve existing backend logic/RBAC, ensure TypeScript correctness.
5. **Phase 5 — Browser Testing**: Launch Chromium/Playwright, test interactive flows, inspect console logs, and capture multi-viewport screenshots.
6. **Phase 6 — Visual Refinement**: Compare live renders against standards. Eliminate awkward line wraps, clipped buttons, or unbalanced spacing.
7. **Phase 7 — Visual Approval**: Present multi-viewport screenshot evidence package to the human operator for sign-off.
