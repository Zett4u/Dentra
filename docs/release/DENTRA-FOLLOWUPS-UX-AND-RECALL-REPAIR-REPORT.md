# DENTRA Follow-Ups, Clinical Recalls & Email Log — Consolidated UX & Recall Repair Report

**Branch:** `integrate/ui-notifications-followups` (merged from `feature/dentra-followups-responsive-ux`)  
**Base Commit (`origin/staging`):** `ae50362d0bafc4beed929b177a60bd333af3c55a`  
**Deployment Status:** NOT DEPLOYED (isolated integration worktree `/tmp/dentra-ui-integration` only)

---

## 1. Problems Addressed

1. **Email Log Header Clutter & Raw Enum Strings:**
   - Removed the oversized `Transactional Outbound Email & Delivery History` toolbar banner inside the Email Log `DataTable` and hid irrelevant `Doctor` / `Date` selects in `email_log` mode.
   - Eliminated underscore-exposed status/outcome/event strings (`awaiting_response`, `failed_retryable`, `confirmed_failed`, etc.) across Follow-Ups, Recalls, and Email Log via `humanizeStatus()` and `formatEmailEventLabel()`, backed by semantic `STATUS_TONE_MAP` variants in `StatusBadge.tsx`.
2. **Broken Recall Overflow Menu & Tab-Reset Bug:**
   - Synced `?section=` across section tabs and `applyFilters()` / `router.get('/app/follow-ups', ...)` so Recall filtering, searching, and reloads preserve `section=clinical_recalls` and query state.
   - Updated `handleUpdateClinicalStatus()` to apply `follow_up` JSON mutations in place without triggering a full-page reload or resetting active filters/tabs, added `Retry` toast recovery (`btn-followup-toast-retry`) on transient failures, and added portal click isolation (`onClick={(e) => e.stopPropagation()}`) in `RowActionMenu.tsx`.
3. **Responsive Card / List Views & Unified Selection Experience:**
   - Added icon-free section tabs and Patient-Directory-matched `Card View` / `List View` segmented toggle (`SelectionViewToolbar.tsx` + `FollowUpCardsAndList.tsx`), persisted cleanly in URL query (`?view=card|list`) per ADR-002 (no `localStorage` dependency).
   - Removed duplicate desktop bulk bars in favor of one consistent selection model (`Select Page (N)` indeterminate header/toolbar checkbox + single floating `ContextualSelectionBar`).
   - Adapted `< 1024px` (`768px` tablet) tables so Follow-Ups, Recalls, and Email Log fit inside the sidebar-adjusted content width without clipping `Actions`, and wrapped long Email Log error strings cleanly inside the `Status` column.

## 2. Modified Files (`integrate/ui-notifications-followups`)

- `resources/js/Components/ui/StatusBadge.tsx`
- `resources/js/Components/ui/RowActionMenu.tsx`
- `resources/js/Components/ui/TableToolbar.tsx`
- `resources/js/Pages/FollowUp/Components/SelectionViewToolbar.tsx`
- `resources/js/Pages/FollowUp/Components/FollowUpCardsAndList.tsx`
- `resources/js/Pages/FollowUp/Index.tsx`
- `resources/js/__tests__/FollowUpCenterParityPhase4.test.tsx`

*(Zero PHP, route, database migration, or backend RBAC changes.)*

## 3. Combined Verification Summary (`cf28f09`)

- `tsc --noEmit`: **0 errors**
- Targeted `eslint` (Follow-Ups UI files + `FollowUpCenterParityPhase4.test.tsx`): **0 errors**, 2 pre-existing `react-hooks/exhaustive-deps` warnings in `FollowUp/Index.tsx`
- `vitest run`: **61 / 61 files passed, 395 / 395 tests passed**
- `vite build`: **Passed (10.82s)**
- `combined_ui_integration_audit.spec.mjs`: **Passed (31.5s)** across all 12 viewports (`320`..`1440`), `768px` tablet List View Action bounds check, Card/List indeterminate selection sync, Recall failure-recovery `Retry`, SPA navigation-marker persistence, and fresh reload DB persistence.
