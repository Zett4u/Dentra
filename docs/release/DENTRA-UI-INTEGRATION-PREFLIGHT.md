# DENTRA UI Workstream Integration — Phase 0 Preflight Report

**Integration Worktree:** `/tmp/dentra-ui-integration`  
**Integration Branch:** `integrate/ui-notifications-followups`  
**Verified Staging Baseline (`origin/staging`):** `ae50362d0bafc4beed929b177a60bd333af3c55a`  
**Main Developer Workspace Preserved:** `/home/zendrick/projects/Clinic` (untouched on `feature/dentra-notification-center`, 97 pre-existing dirty entries untouched)  
**Deployment Status:** NOT PUSHED / NOT MERGED / NOT DEPLOYED

---

## 1. Git Reference & Ancestry Inspection

Verified against `origin/staging` (`ae50362d0bafc4beed929b177a60bd333af3c55a`):

| Branch | HEAD Commit | `git merge-base` vs `origin/staging` | Remote Counterpart | Commits Beyond Staging |
|---|---|---|---|---|
| `origin/staging` | `ae50362d0bafc4beed929b177a60bd333af3c55a` | — | `origin/staging`, `origin/feature/dentra-notification-center` | 0 |
| `feature/dentra-mobile-notification-ux` | `19e7a4b53d14855a23e11065f23a89122b18f76b` | `ae50362d0bafc4beed929b177a60bd333af3c55a` | Local only | 2 (`c516641`, `19e7a4b`) |
| `feature/dentra-followups-responsive-ux` | `1e2805d749d95d5ae4a1cd458933850f5f288124` | `ae50362d0bafc4beed929b177a60bd333af3c55a` | Local only | 8 (`079e61f`..`1e2805d`) |
| `integrate/ui-notifications-followups` | `cf28f09de091b102d72c2e3472ce4880b5343f15` | `ae50362d0bafc4beed929b177a60bd333af3c55a` | Local worktree only | 13 code/test/branch commits + docs closure |

Both feature branches share the exact Notification Center staging baseline `ae50362d` as their merge base.

## 2. File Overlap & Merge Conflict Matrix

- **Mobile Notification UX (`feature/dentra-mobile-notification-ux`):**
  - `resources/js/Components/ui/NotificationBell.tsx`
  - `resources/js/Pages/Notifications/Center.tsx`
  - `resources/js/__tests__/NotificationAndActionCenter.test.tsx`
  - `docs/notifications/DENTRA-MOBILE-NOTIFICATION-UX-IMPLEMENTATION.md`
- **Follow-Ups Responsive UX (`feature/dentra-followups-responsive-ux`):**
  - `resources/js/Components/ui/StatusBadge.tsx`
  - `resources/js/Components/ui/RowActionMenu.tsx`
  - `resources/js/Components/ui/TableToolbar.tsx`
  - `resources/js/Pages/FollowUp/Components/FollowUpCardsAndList.tsx`
  - `resources/js/Pages/FollowUp/Components/SelectionViewToolbar.tsx`
  - `resources/js/Pages/FollowUp/Index.tsx`
  - `resources/js/__tests__/FollowUpCenterParityPhase4.test.tsx`
  - `docs/follow-ups/DENTRA-FOLLOWUPS-UX-AND-RECALL-REPAIR-REPORT.md`
- **Cross-Branch Overlap:** **0 files** overlapped between `feature/dentra-mobile-notification-ux`, `feature/dentra-followups-responsive-ux`, and the 97 dirty files in `/home/zendrick/projects/Clinic`. Fast-forward merge + 8 cherry-picks applied cleanly with **0 conflicts**.

## 3. Shared Component & Contract Compatibility Checks

- `StatusBadge.tsx`: Added `STATUS_TONE_MAP` entries (`awaiting_response`, `retrying`, `failed_retryable`, `failed_terminal`, `confirmed_failed`, `uncertain`, `complained`) and `humanizeStatus()` helper used uniformly across Follow-Ups, Recalls, Email Log, and post-integration Action Center (`Center.tsx`).
- `RowActionMenu.tsx`: Portal `stopPropagation()` containment prevents row navigation click-through across all DataTable usages without changing existing props.
- `TableToolbar.tsx`: `filterTrailing` `basis-full sm:basis-auto` keeps Card/List segmented toggle aligned cleanly across Patient Directory and Follow-Up Center.
- **Backend / Security Boundaries:** **0** PHP controllers, routes, migrations, jobs, SSE scripts, or Workforce RBAC files touched.
