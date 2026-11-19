# DENTRA V2 — Phase Zero Component & Design Token Inventory

**Audit Scope:** `package.json`, `pnpm-lock.yaml`, `package-lock.json`, `resources/js/Components/`, `resources/js/Layouts/`, `resources/js/lib/`, and `resources/css/` (`app.css`, `legacy-theme.css`, `clinic-calendar.css`).
**Protected Areas:** `AppShellLayout` user menu (`#user-menu-panel`), `Queue/PublicDisplay.tsx`, `Profile/Index.tsx`, and account security controls are inventoried for reference only and **MUST NOT** be redesigned.

---

## 1. Dependencies & Lockfile Audit

### 1.1 Installed Frontend Runtime Packages (`package.json`)
| Package | Version (`package.json`) | Purpose | Actual Codebase Usage |
|---|---|---|---|
| `react` / `react-dom` | `^19.3.1` | Core UI runtime | All 52 pages & 40 components |
| `@inertiajs/react` | `^2.3.29` | Server-driven SPA routing | All pages & `AppShellLayout` |
| `tailwindcss` / `@tailwindcss/vite` | `^4.0.0` | Styling engine (CSS-first `@theme`) | `resources/css/app.css` |
| `bootstrap-icons` | `^1.13.2` | Canonical icon font (`bi-*`) | 193 unique icons across 62 files |
| `@tanstack/react-table` | `^8.21.3` | Headless data table engine | Imported **only** in `Components/ui/DataTable.tsx` (**0 page adopters**) |
| `@radix-ui/react-dropdown-menu` | `^2.2.1` | Accessible portaled menus | Imported **only** in `Components/ui/RowActionMenu.tsx` (**0 page adopters**) |
| `@radix-ui/react-alert-dialog` | `^1.2.1` | Accessible destructive confirms | Imported **only** in `Components/ui/ConfirmDialog.tsx` (**0 page adopters**) |
| `sonner` | `^2.0.8` | Toast notifications | Imported **only** in `Components/ui/Toaster.tsx` (mounted in `AppShellLayout`; `notify` unused across pages) |
| `motion` | `^14.14.0` | Spring animations & transitions | `MotionPrimitives.tsx`, `MobileBottomNav.tsx`, `BottomSheet.tsx` |
| `@fullcalendar/react` + `temporal-polyfill` | `^7.1.3` / `^1.0.6` | Clinical appointment calendar | `Pages/Appointments/Components/ClinicCalendar.tsx` |

### 1.2 Lockfile Drift Finding (CRITICAL HYGIENE ISSUE)
Both `pnpm-lock.yaml` (`lockfileVersion: '9.0'`, updated Nov 19 19:25) and `package-lock.json` (`lockfileVersion: 3`, last updated Nov 19 09:43) exist at the repository root. **`package-lock.json` is out of sync with `package.json`** and is missing 4 runtime dependencies:
- `@radix-ui/react-alert-dialog` (`^1.2.1`)
- `@radix-ui/react-dropdown-menu` (`^2.2.1`)
- `@tanstack/react-table` (`^8.21.3`)
- `sonner` (`^2.0.8`)

**Recommendation:** Standardize on one package manager lockfile (`pnpm-lock.yaml` or regenerated `package-lock.json`) so CI/Docker builds never fail or drift.

---

## 2. Shared UI Primitives Catalog (`resources/js/Components/ui/`)

| Component | Path | Lines | External Lib | Exact Importers | Status & Reconstruction Gap |
|---|---|---:|---|---:|---|
| `AppShellLayout` | `Components/ui/AppShellLayout.tsx` *(re-exported by `Layouts/AppShellLayout.tsx`)* | 1,428 | Inertia, Motion | **36** | Production shell. **Protected:** user menu (`#user-menu-panel`). Needs `print:hidden` on sidebar, header, bottom nav. |
| `Modal` & `ConfirmModal` | `Components/ui/Modal.tsx` | 334 | None (custom) | **17** | Well-adopted (bottom-sheet on mobile, sticky header/footer, Escape + body scroll lock). Still bypassed by hand-coded modals in `Billing/Index`, `Billing/InvoiceShow`, `Billing/Packages`, `FollowUp/Index`, `Patients/RegistryShell`, `Staff/Dashboard`, `DCC/CommandCenter`, `VisitReceiptModal`. |
| `StateFeedback` (`AlertBanner`, `EmptyStateCard`, `ErrorStateCard`, `LoadingSkeletonTable`) | `Components/ui/StateFeedback.tsx` | 154 | `Button` | **12** (`AlertBanner` only; 0 pages directly import Empty/Error/Skeleton) | `EmptyStateCard` hardcodes `bi-people` icon instead of accepting an `icon` prop. |
| `Button` | `Components/ui/Button.tsx` | 87 | None | **5** | **Under-adopted & token-drifted:** Primary variant uses `#354a78` instead of Phase 2 canonical `#122a50`, danger uses `#dc3545` instead of `rose-600`, focus ring uses `#2897b3` instead of `#0d9488`. |
| `Drawer` | `Components/ui/Drawer.tsx` | 87 | `Button` | **3** | Solid right slide-over drawer; lacks backdrop blur/animation parity with `Modal`. |
| `Pagination` | `Components/ui/Pagination.tsx` | 214 | `bi-*` | **3** (`Admin/Staff`, `Platform/Accounts`, `Platform/Monitoring`) | Clean sliding-window pagination with page-size selector (`[10, 25, 50, 100]`), first/prev/next/last, mobile compact indicator. Needs system-wide adoption across 25+ tables. |
| `PageHeader` | `Components/ui/PageHeader.tsx` | 47 | None | **2** (`Billing/InvoiceShow`, `Foundation/Index`) | Severely under-adopted; 34+ pages duplicate custom page header markup. |
| `SubscriptionBadge` | `Components/ui/SubscriptionBadge.tsx` | 270 | Inertia | **2** (`AppShellLayout`, `Home/Index`) | Clean `compact` & `card` variants with seat usage progress bar. |
| `InputField` & `SelectField` | `Components/ui/InputField.tsx` | 134 | None | **1** (`Patients/RegistryShell`) | Uses legacy `#dfe6e8` border & `#2897b3` focus ring; bypassed by raw `<input>`/`<select>` across all other forms. |
| `NotificationBell` | `Components/ui/NotificationBell.tsx` | 499 | Fetch/CSRF | **1** (`AppShellLayout`) | Self-contained popover with skeleton/empty/error states. Uses 2 raw inline `<svg>` icons instead of `bi-bell` / `bi-check-circle`. |
| `Toaster` & `notify` | `Components/ui/Toaster.tsx` | 13 | `sonner` | **1** (`AppShellLayout`) | Mounted globally, but **`notify` helper is imported by 0 pages** — pages render ad-hoc inline success/error banners instead. |
| `DataTable` | `Components/ui/DataTable.tsx` | 226 | `@tanstack/react-table` | **0** | **Unused!** Supports sorting, `align`, `isLoading`, `error`, `emptyState`, `footerSummary`, and `mobileCard`. Missing built-in `Pagination` slot, sticky header option, and row selection support. |
| `StatusBadge` & `humanizeStatus` | `Components/ui/StatusBadge.tsx` | 39 | None | **0** | **Unused!** Clean 6-tone pill (`success`, `warning`, `danger`, `info`, `neutral`, `brand`). Needs optional dot/icon prop and rollout to replace 257 ad-hoc pills. |
| `RowActionMenu` | `Components/ui/RowActionMenu.tsx` | 86 | `@radix-ui/react-dropdown-menu` | **0** | **Unused!** Portaled, collision-aware, keyboard-accessible Radix menu. Ready for rollout to all multi-action table rows. |
| `ConfirmDialog` | `Components/ui/ConfirmDialog.tsx` | 65 | `@radix-ui/react-alert-dialog` | **0** | **Unused!** Duplicates `ConfirmModal` in `Modal.tsx` (two competing confirm dialog primitives!). Consolidate on Radix `ConfirmDialog` or unify API. |
| `SearchInput` | `Components/ui/SearchInput.tsx` | 61 | `bi-search`, `bi-x-lg` | **0** | **Unused!** Hardcodes patient-specific default placeholder; uses legacy `#dfe6e8`/`#2897b3` tokens. |

---

## 3. Mobile, Layout & Domain Component Inventory

### 3.1 Mobile Primitives (`resources/js/Components/mobile/`)
| Component | Lines | Importers | Notes |
|---|---:|---:|---|
| `MotionPrimitives.tsx` (`MotionProvider`, `PageTransition`, `TapScale`, `ExpandablePanel`) | 135 | 3 | Standardized spring timings (`MOTION_TIMINGS`, `MOTION_EASINGS`), `prefers-reduced-motion` aware. |
| `MobileBottomNav.tsx` | 319 | 1 (`AppShellLayout`) | 5-tab mobile bar + integrated `BottomSheet` More hub. Missing `print:hidden`. |
| `BottomSheet.tsx` | 228 | 1 (internal to `MobileBottomNav`) | Drag/Escape accessible mobile sheet; available for filter drawers on mobile tables. |

### 3.2 Layouts & Utility Libraries (`resources/js/Layouts/`, `resources/js/lib/`)
- `Layouts/AppShellLayout.tsx` (2L): Thin barrel re-export of `Components/ui/AppShellLayout.tsx`.
- `Layouts/PublicSiteLayout.tsx` (396L): Public/auth layout with `DentraMonogram` (1 inline SVG).
- `lib/formatPeso.ts` (50L): Canonical PHP currency formatter (`₱1,234.50`). Note: `VisitReceiptModal.tsx` still manually formats `₱{val.toFixed(2)}` instead of using `formatPeso`!
- `lib/roleLabels.ts` (195L): Canonical role & capability label humanizer.
- `lib/mobileNav.ts` (498L): Role/capability resolver for mobile tabs and More menu sections.
- `lib/httpErrors.ts` (105L): `extractAxiosError`, `safeJson`.
- `lib/csrf.ts` (25L): `getCsrfToken`.

### 3.3 Domain Component Groups (`resources/js/Components/`)
- **Admin (`Components/Admin/`, 9 files, 2,531L):** `AdminModuleNav`, `BranchFormModal`, `ClinicOnboardingWizard`, `DentistCredentialsModal`, `DentistScheduleModal`, `InviteTeamModal`, `MemberDetailDrawer`, `StructuredHoursEditor`, `types.ts` (note `types.ts:413` defines a duplicate `formatMoney()` alongside `lib/formatPeso.ts`).
- **Clinical (`Components/Clinical/`, 8 files, 5,556L):** `WorkspaceHeader`, `Odontogram/OdontogramChart`, `TreatmentLedger`, `SoapNotesEditor`, `VisitAttachments`, `PatientPackageTab`, `CompleteVisitModal`, `VisitReceiptModal`. Heaviest source of raw inline SVGs (41 SVGs) and Unicode/emoji icons.
- **Queue (`Components/Queue/`, 1 file, 82L):** `ThermalTicketSlip.tsx` — used by `Staff/Dashboard.tsx`, **bypassed** by duplicated inline markup in `DCC/CommandCenter.tsx`.
- **Platform (`Components/platform/`, 1 file, 962L):** `UserAccessManagementDrawer.tsx` — uses shared `Drawer` & `Modal`.

---

## 4. Iconography, Badges, Dropdowns & Table Primitives Audit

### 4.1 Iconography Fragmentation
Three competing icon systems coexist across `resources/js/`:
1. **Bootstrap Icons (`bi-*`) — Canonical Standard:** **193 unique icons** across **62 files** (imported via `bootstrap-icons/font/bootstrap-icons.css` in `app.css`).
2. **Raw Inline `<svg>` Icons — Legacy Drift:** **79 inline `<svg>` elements** across **20 files**, concentrated in Clinical & Billing:
   - `Components/Clinical/VisitAttachments.tsx` (12), `Pages/Billing/Packages.tsx` (10), `Components/Clinical/TreatmentLedger.tsx` (7), `Components/Clinical/CompleteVisitModal.tsx` (6), `Components/Clinical/SoapNotesEditor.tsx` (6), `Pages/DCC/CommandCenter.tsx` (6), `Components/Clinical/WorkspaceHeader.tsx` (5), `Pages/Clinical/Workspace.tsx` (5), `OdontogramChart.tsx` (3 — clinical tooth diagrams should stay SVG), `AppShellLayout.tsx` (3 — keep protected user menu chevron untouched), `Platform/Overview.tsx` (3), `PatientPackageTab.tsx` (2), `VisitReceiptModal.tsx` (2), `NotificationBell.tsx` (2), `LoginNotice.tsx` (2), plus 1 each in `PublicSiteLayout`, `CreateAppointmentModal`, `Billing/Index`, `Platform/Support/Index`, `Staff/Dashboard`.
   - Example inconsistency: the **Print** action renders as `bi-printer` in Billing, raw `<svg>` in `Staff/Dashboard` / `DCC` / `VisitReceiptModal`, and emoji `🖨️` in `TreatmentLedger`.
3. **Emoji & Unicode Symbol Glyphs in UI Chrome:**
   - `TreatmentLedger.tsx`: `🖨️` (L555), `📖` (L614, L1485), `🔒` (L683, L942, L1096).
   - `PatientPackageTab.tsx` & `Billing/Packages.tsx`: `❖` decorative header diamonds.
   - Modal close buttons: raw `✕` across `FollowUp/Index.tsx` (5×), `Billing/Index.tsx` (3×), `PatientPackageTab.tsx` (2×), `Billing/Packages.tsx` (2×), `OdontogramChart.tsx` (1×), `XoftwareConnection.tsx` (1×), instead of `bi-x-lg` or `Components/ui/Modal`.

### 4.2 Badges & Status Pills
- **`Components/ui/StatusBadge.tsx`:** **0 importers.**
- **Ad-hoc `rounded-full` status pills:** **257 occurrences across 55 files** (top: `Patients/RegistryShell.tsx` 45, `DCC/CommandCenter.tsx` 30, `Staff/Dashboard.tsx` 30, `Clinical/Workspace.tsx` 13, `Billing/Index.tsx` 12, `FollowUp/Index.tsx` 10).
- **Drift:** Text sizes vary wildly (`text-[9px]`, `text-[10px]`, `text-[11px]`, `text-xs`), casing alternates between `UPPERCASE` and `Title Case`, and border/contrast ratios are inconsistent.

### 4.3 Dropdowns, Popovers & Select Controls
- **`@radix-ui/react-dropdown-menu` (`RowActionMenu`):** **0 page importers.**
- **Custom Popovers:**
  - `AppShellLayout` user menu (`#user-menu-panel`, `role="menu"` — **PROTECTED, DO NOT TOUCH**).
  - `NotificationBell` popover (`#notification-panel` — custom outside-click + Escape handler).
- **Native `<select>` elements:** **91 occurrences** across pages/modals with inconsistent heights (`min-h-[38px]`, `min-h-[44px]`, or unconstrained `py-1.5`), border colors (`border-slate-200`, `border-slate-300`, `border-[#dfe6e8]`), and focus rings (`ring-[#122a50]`, `ring-teal-600`, `ring-[#2897b3]`).

### 4.4 Table Primitives
- **`Components/ui/DataTable.tsx`:** Built on `@tanstack/react-table` v8, supports client sorting, alignment, empty/error/loading states, and `mobileCard`. **0 importers.**
- **Actual tables in production:** **54 hand-written `<table>` blocks** using 4 divergent styling conventions (`text-xs` vs `text-sm`, `divide-[#dfe6e8]` vs `divide-slate-100`, `bg-[#f8fafc]` vs `bg-slate-50` vs `bg-slate-100`, uppercase `10px`/`11px` vs sentence-case `12px` headers).

---

## 5. Design Tokens Audit (`resources/css/`)

### 5.1 Token Sources
| File | Lines | Role | Key Tokens / Findings |
|---|---:|---|---|
| `resources/css/app.css` | 265 | Tailwind v4 `@theme`, spacing/typography/surface CSS variables, scrollbar suppression, skeleton shimmer | Defines `--color-dentra-navy: #122a50`, `--color-dentra-navy-deep: #0e2238`, `--color-dentra-teal: #0d9488`, `--color-dentra-teal-dark: #0f766e`, `--color-dentra-gold: #c5a059`, `--space-1..12`, `--type-*`, `.dentra-page-title/section-heading/card-heading/body/supporting/meta`, `.dentra-glass-*`. **0 `@media print` rules!** |
| `resources/css/legacy-theme.css` | 95 | Legacy V1 CSS variables (`--legacy-*`) & utility classes (`.legacy-card`, `.legacy-btn-pill`, `.legacy-table`) | **Stale / Mostly Dead:** `.legacy-card`, `.legacy-btn-pill`, and `.legacy-table` have **0 class usages** in TSX! Conflicting tokens (`--legacy-danger: #dc3545`, `--legacy-cyan-600: #2897b3`, `--legacy-navy-700: #354a78`, `--legacy-card-border: #dfe6e8`) still leak into `Button.tsx`, `InputField.tsx`, `SearchInput.tsx`, and `Patients/RegistryShell.tsx`. |
| `resources/css/clinic-calendar.css` | 598 | FullCalendar v7 classic theme overrides, popover styling, mobile slide animations | Scoped cleanly to `.dentra-calendar-container`. **0 `@media print` rules.** |

### 5.2 Hardcoded Hex & Typography Utility Adoption Drift
- **Hardcoded hex values in TSX:** `#122a50` (**496×**), `#0d9488` (**157×**), `#354a78` (**62×** — legacy blue-navy), `#0f766e` (**48×**), `#c5a059` (**46×**), `#2897b3` (**26×** — legacy cyan), `#1a3a6c` (**24×**), `#dfe6e8` (**11×** — legacy border), `#dc3545` (**9×** — legacy Bootstrap red).
- **Tailwind `@theme` semantic utilities (`bg-dentra-navy`, `text-dentra-teal`, etc.):** Practically unused despite being declared in `app.css:21–25`.
- **`.dentra-page-title` / `.dentra-section-heading` / `.dentra-body` typography classes (`app.css:145–193`):** **0 usages in TSX**; pages inline Tailwind font sizes directly.

### 5.3 Recommended Design System Consolidation
1. **Unify core tokens** across `Button.tsx`, `InputField.tsx`, `SearchInput.tsx`, `DataTable.tsx`, and `StatusBadge.tsx` onto Phase 2 canonical tokens (`#122a50` navy, `#c5a059` gold, `#0d9488` teal, `slate-200/300` borders, `rose-600` danger).
2. **Retire competing duplicates:** Unify `ConfirmDialog` (Radix) vs `ConfirmModal` (`Modal.tsx`), unify `formatMoney` (`Admin/types.ts`) with `formatPeso` (`lib/formatPeso.ts`), and deprecate unused `.legacy-*` rules in `legacy-theme.css`.
3. **Standardize iconography:** Replace non-diagram inline `<svg>` UI icons (excluding `OdontogramChart` anatomy SVGs and protected shell chrome) and all UI emojis (`🖨️`, `📖`, `🔒`, `❖`, `✕`) with Bootstrap Icons (`bi-*`).
4. **Drive adoption of existing primitives:** Roll out `DataTable`, `Pagination`, `StatusBadge`, `RowActionMenu`, `PageHeader`, `SearchInput`, and `Toaster` (`notify`) across all non-protected modules.
