# DENTRA V2 — Frontend Engineering & Architectural Audit

**Document Version:** 1.0.0  
**Audit Date:** 2026-11-19  
**Target Repository:** `/home/zendrick/projects/Clinic`  
**Auditor:** Quality Control Swarm (`qc-visual-ux-resp`)  
**Scope:** Architecture, Monolithic Components, Code Duplication, Bundle Payloads, TypeScript & Performance Budgets  

---

## 1. Frontend Architecture & Technology Stack

DENTRA V2 operates on a modern, high-performance web foundation:
- **Core Framework:** Laravel 11.x + Inertia.js v2.3.29 (Server-driven SPA)
- **View Layer:** React 19.3.1 + TypeScript 5.9.3
- **CSS Engine:** Tailwind CSS v4.0.0 via `@tailwindcss/vite`
- **Build Tool:** Vite 7.0.7 with dynamic ESM code-splitting
- **Test Harness:** Vitest v5.0.5 (Unit/Integration) & Playwright v1.64.1 (E2E)

### 1.1 Architectural Health Overview
- **TypeScript Typecheck (`tsc --noEmit`):** **0 errors** across entire codebase.
- **Vitest Suite (`vitest run`):** **12 files / 78 tests passed** cleanly (6.87s).
- **Vite Production Build (`vite build`):** Builds cleanly in ~6.5s.

---

## 2. Monolithic Component Bloat & Decomposition Bottlenecks

While the codebase passes type checks and unit tests, static code analysis reveals **severe component bloat** where entire clinical applications are jammed into single monolithic files.

```
+-----------------------------------------------------------------------------------------+
|                              MONOLITHIC COMPONENT FILE SIZES                            |
+---------------------------------------------------+------------+------------------------+
| File Path                                         | Line Count | Primary Concerns       |
+---------------------------------------------------+------------+------------------------+
| resources/js/Pages/Patients/RegistryShell.tsx     | 3,270 loc  | 8 sub-modules merged   |
| resources/js/Pages/DCC/CommandCenter.tsx          | 2,275 loc  | 6 sub-modules merged   |
| resources/js/Pages/Billing/Index.tsx              | 1,336 loc  | Directory + POS Cashier|
| resources/js/Pages/Admin/Staff.tsx                |   612 loc  | Duplicates 3 files     |
| resources/js/Components/ui/AppShellLayout.tsx     |   883 loc  | Desktop + Mobile shell |
+---------------------------------------------------+------------+------------------------+
```

### 2.1 The `RegistryShell.tsx` Monolith (3,270 Lines)
In `resources/js/Pages/Patients/RegistryShell.tsx`:
- This single file contains:
  1. Patient directory table and search filters
  2. Patient profile header and digital index card
  3. Medical history & allergy questionnaires
  4. Clinical attachments upload manager
  5. Create appointment dialog
  6. Patient package assignment modal
  7. Treatment ledger summary
  8. Patient audit and activity history drawer
- **Engineering Hazard:** Any state update (e.g. typing in a search input) causes React 19 to traverse an enormous component tree. On mobile devices with constrained CPU/memory, this causes perceptible input lag.

### 2.2 Duplicated Admin Workforce Components
In `resources/js/Pages/Admin/`:
- `Admin/Staff.tsx` (612 lines) renders a 3-tab layout containing Team, Invitations, and Staff Matrix tables.
- Concurrently, `Admin/Team.tsx` (312 lines), `Admin/Invitations.tsx` (239 lines), and `Admin/StaffMatrix.tsx` (153 lines) duplicate the exact same table markup, form inputs, and modal triggers!
- **Engineering Risk:** Maintenance hazard; bug fixes applied to `Admin/Team.tsx` are not automatically reflected in `Admin/Staff.tsx`, and vice versa.

---

## 3. Asset Bundling & Performance Profile

Analysis of `public/build/manifest.json` and compiled production assets:

### 3.1 Largest Bundle Chunks

| Asset Path | Source File | Compressed / Disk Size | Evaluation |
| :--- | :--- | :--- | :--- |
| `assets/app-*.js` | `resources/js/app.tsx` (Core Entry) | **384.9 KB** | Acceptable for SPA shell + React 19 |
| `assets/ClinicCalendar-*.js` | `Appointments/Components/ClinicCalendar.tsx` | **310.6 KB** | Dynamic import; only loaded on Calendar |
| `assets/app-*.css` | `resources/css/app.css` | **247.3 KB** | Includes Bootstrap Icons + FullCalendar CSS |
| `assets/Workspace-*.js` | `Clinical/Workspace.tsx` | **164.8 KB** | Dynamic import; clinical encounter only |
| `assets/RegistryShell-*.js`| `Patients/RegistryShell.tsx` | **85.6 KB** | Heavy component chunk |
| `assets/Monitoring-*.js` | `Platform/Monitoring.tsx` | **70.1 KB** | Platform monitoring chunk |
| `assets/CommandCenter-*.js`| `DCC/CommandCenter.tsx` | **60.6 KB** | Doctor command center chunk |

### 3.2 Stage 8 Mobile Performance Budgets
To preserve rapid 4G cellular loading in dental clinics, Stage 8 must adhere to the following budgets:
1. **Core Entry Chunk Growth:** Limit `app.js` growth to `< +40 KB` when introducing mobile navigation, icons, or animation libraries.
2. **Icons:** Bootstrap Icons font weighs 176 KB. Avoid importing redundant second icon packages (e.g., do not import full `lucide-react` bundle; prefer inline SVGs or tree-shaken icons).
3. **No Service-Worker PHI Caching:** In accordance with clinical privacy rules, service workers must never cache authenticated Inertia JSON payloads or patient medical records.

---

## 4. Frontend Engineering Defect Catalog (QC-FE)

### `QC-FE-01`: Monolithic RegistryShell Architectural Anti-Pattern (3,270 LOC)
- **Severity:** `P2` (Major Architectural Debt)
- **Affected File:** `resources/js/Pages/Patients/RegistryShell.tsx`
- **Defect Impact:** High memory footprint, difficult unit testing, risk of unintended side-effects during mobile transformation.
- **Root Cause:** Multiple iterations of legacy parity features appended directly to the shell file without component extraction.
- **Recommended Fix (Stage 8):** Decompose into dedicated sub-components:
  - `Patients/Components/PatientDirectoryTable.tsx`
  - `Patients/Components/DigitalIndexCard.tsx`
  - `Patients/Components/MedicalHistorySection.tsx`
  - `Patients/Components/PatientActivityDrawer.tsx`

---

### `QC-FE-02`: Duplication Across Admin Workforce Pages
- **Severity:** `P2` (Major Architectural Debt)
- **Affected Files:** `Admin/Staff.tsx`, `Admin/Team.tsx`, `Admin/Invitations.tsx`, `Admin/StaffMatrix.tsx`
- **Defect Impact:** Divergent UI states and double maintenance overhead across 4 files.
- **Root Cause:** Both tabbed (`/app/admin/staff`) and direct route (`/app/admin/team`) architectures were implemented in parallel.
- **Recommended Fix:** Extract the 3 sub-tables into shared components under `resources/js/Components/Admin/` (`TeamTable.tsx`, `InvitationsTable.tsx`, `StaffMatrixTable.tsx`) and consume them in both parent views.

---

### `QC-FE-03`: Monolithic DCC & Billing Architecture (2,275 LOC & 1,336 LOC)
- **Severity:** `P2` (Major Architectural Debt)
- **Affected Files:** `DCC/CommandCenter.tsx`, `Billing/Index.tsx`
- **Defect Impact:** Complex state machines handling queue, consultation, thermal slips, and invoices merged into single page components.
- **Recommended Fix:** Decompose `DCC/CommandCenter.tsx` into `QueueManager.tsx`, `ChairsideConsultation.tsx`, and `DoctorHeader.tsx`. Decompose `Billing/Index.tsx` into `InvoiceList.tsx` and `PosCashierModal.tsx`.

---

### `QC-FE-04`: Arbitrary Hex Colors Bypassing Tailwind Theme
- **Severity:** `P3` (Minor Polish)
- **Affected Files:** `AppShellLayout.tsx`, `Button.tsx`, and multiple page components
- **Defect Impact:** Inconsistent branding shades and verbose class strings (`bg-[#122a50]`, `text-[#c5a059]`).
- **Root Cause:** Fast iteration using arbitrary values rather than Tailwind v4 theme variables.
- **Recommended Fix:** Refactor to semantic utility classes (`bg-dentra-navy`, `text-dentra-gold`, `border-dentra-card`).

---

### `QC-FE-05`: Local SSE 503 Console Noise on Non-Broadcast Environments
- **Severity:** `P3` (Minor Polish)
- **Affected File:** `resources/js/hooks/useClinicRealtime.ts`
- **Defect Impact:** 40 console error entries recorded during multi-viewport scan when SSE server is offline.
- **Root Cause:** `EventSource` errors are logged to the browser console before the backoff timer suppresses further attempts.
- **Recommended Fix:** Suppress console error output in development or check broadcast health endpoint before mounting persistent EventSource.

---

## 5. Frontend Engineering Audit Summary

| Defect ID | Title | Priority | Affected Files | Architectural Impact | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `QC-FE-01` | RegistryShell Monolith (3,270 LOC) | **P2** | `Patients/RegistryShell.tsx` | Memory bloat & mobile re-render latency | **OPEN** |
| `QC-FE-02` | Admin Workforce Duplicate Code | **P2** | `Admin/Staff.tsx`, `Team.tsx` | Divergent state & dual maintenance | **OPEN** |
| `QC-FE-03` | DCC & Billing Monoliths (2,275 & 1,336 LOC) | **P2** | `CommandCenter.tsx`, `Billing/Index.tsx`| Component complexity & untracked sub-states | **OPEN** |
| `QC-FE-04` | Arbitrary Hex Classes vs Theme Tokens | **P3** | System-wide (`#122a50`) | Style fragmentation & verbose markup | **OPEN** |
| `QC-FE-05` | SSE 503 Console Errors in Dev | **P3** | `useClinicRealtime.ts` | Console log noise in local environment | **OPEN** |
