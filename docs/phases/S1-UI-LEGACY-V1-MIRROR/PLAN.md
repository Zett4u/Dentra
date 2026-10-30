# S1-UI-LEGACY-V1-MIRROR — PLAN

**Sprint Phase:** S1-UI-LEGACY-V1-MIRROR  
**Execution Mode:** Sequential, Evidence-Based Verification

---

## 1. Execution Sequence

The execution followed the five bounded phases defined in Section 13 of the Master UI Directive:

### Phase A: Inspect and Map Legacy V1 Visuals
1. Inspect read-only source files in `/home/zendrick/projects/ProjectClinic - Copy`:
   - `resources/views/components/sidebar.php` (sidebar DOM and colors)
   - `resources/views/components/topbar.php` (header layout)
   - `resources/css/app.css` (`.clinic-sidebar`, `.clinic-topbar`, `.clinic-table`, `.clinic-btn`)
   - `assets/css/saas-brand.css` (tokens, shell layout, pill buttons, typography)
   - `assets/design-system/v1/tokens/` (`colors.css`, `spacing.css`, `typography.css`, `elevation.css`)
   - `staff_assigned_patients.php` (patient table, action buttons, toolbar)
   - `includes/staff/patient_intake_modal.php` (registration form modal)
   - `patient_records_list.php` (demographics card and patient hero)
2. Extract verified color codes, geometry, and spacing tokens into `resources/css/legacy-theme.css`.
3. Install and bundle `bootstrap-icons` for exact icon reproduction.

### Phase B: Rebuild Shared Application Shell
1. Re-engineer `resources/js/Components/ui/AppShellLayout.tsx`:
   - Dark Navy sidebar (`#0e2238`) with `#1a3352` dividers.
   - Gold active navigation pill (`#c5a059`), hover (`#16304d`), and gold logo box.
   - Collapsible desktop toggle and off-canvas mobile drawer with backdrop.
   - Header with `h-16` height, page title, search toolbar, notification icon, user circle, and non-intrusive tenant/branch context indicators.
2. Verify foundation and patient routes render without regression.

### Phase C: Mirror Patient Registry
1. Re-engineer `resources/js/Pages/Patients/RegistryShell.tsx`:
   - Enclose table inside Legacy V1 white surface card (`rounded-2xl border border-[#dfe6e8] shadow-sm`).
   - Implement header toolbar with "Assigned Patients" heading, search filter, and "+ Add Patient" pill button.
   - Implement table with `#f8fafc` header and 5-button action group (`Patient Record`, `Workspace`, `Appt.`, `Transfer`, `Release`) with 32px height and pill geometry.
   - Replace slide-over drawer with centered registration modal matching `includes/staff/patient_intake_modal.php`.
   - Implement patient profile modal matching `patient_records_list.php` demographics grid.

### Phase D: Test Visual & Behavioral Parity
1. Run Vitest component suite (11 tests).
2. Run full backend PHPUnit regression suite (249 tests, 1,198 assertions).
3. Create dedicated Playwright visual spec `tests/e2e/legacy-v1-visual-mirror.spec.ts`.
4. Capture browser screenshots at Desktop (1440×900, 1366×768), Tablet (768×1024), and Mobile (390×844).
5. Run all 4 Playwright E2E tests against local test server.

### Phase E: Document & Commit
1. Generate `docs/ui/LEGACY-V1-TO-V2-VISUAL-PARITY-MATRIX.md`.
2. Generate complete 10-file documentation package in `docs/phases/S1-UI-LEGACY-V1-MIRROR/`.
3. Verify clean Git status on `feature/legacy-v1-exact-ui-mirror`.
