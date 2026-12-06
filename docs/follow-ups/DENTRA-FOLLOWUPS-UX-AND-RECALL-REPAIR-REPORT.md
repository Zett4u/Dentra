# DENTRA Follow-Ups, Clinical Recalls & Email Log — Responsive UX Finalization & Recall Repair Report
**Branch:** `feature/dentra-followups-responsive-ux`  
**Base Commit (`origin/staging`):** `ae50362d0bafc4beed929b177a60bd333af3c55a`  
**Deployment Status:** NOT DEPLOYED (local clean worktree branch only; no push, no merge, no staging/VPS changes)

---

## 1. Original Defects & Audit Findings

Baseline inspection against commit `ae50362d0bafc4beed929b177a60bd333af3c55a` (plus live isolated `qual-stack` captures across `320px–1280px`) identified:

1. **Email Log Header Banner & Underscore Exposure:**
   - `FollowUp/Index.tsx` rendered an oversized `Transactional Outbound Email & Delivery History` / `Real-time post-commit dispatch log for booking confirmations, reschedules, cancellations, reminders, and receipts.` toolbar box inside the Email Log `DataTable` (`lines 2795–2804`), consuming extra vertical space above cards on mobile and cluttering `/app/follow-ups?clinical_filter=closed&tab=all`.
   - Email Log mobile cards (`nd.status`, `nd.delivery_outcome`) and Clinical Recall cards/modal (`cf.status`, `selectedFollowUp.status`, `log.action`) rendered raw backend enum strings containing underscores (e.g., `awaiting_response`, `failed_retryable`, `confirmed_failed`, `AWAITING_RESPONSE`).
   - `TableToolbar` on the Email Log tab still displayed irrelevant `Doctor` and `Date` dropdown filters on narrow viewports.
2. **Recall Overflow Status Update & Tab Reset Bug:**
   - Clicking `Follow-Ups`, `Recalls`, or `Email Log` only mutated local React state (`sectionMode`) without syncing `?section=` into the browser URL.
   - `applyFilters()` omitted `section` from `router.get('/app/follow-ups', ...)`, so `FollowUpCenterController::index()` defaulted `initialSection` back to `'legacy_tabs'`, causing `useEffect(() => setSectionMode(initialSection), [initialSection])` to kick users back onto Follow-Ups whenever Recall filters/search/reloads ran.
   - `handleUpdateClinicalStatus()` ignored the JSON response (`follow_up`) from `PATCH /app/follow-ups/{id}/status` and triggered a full prop reload (`reloadFollowUpData`), discarding in-place context.
   - Recall mobile cards lacked an overflow `RowActionMenu`, while desktop Recall overflow menus only exposed `Remind`, `Contacted`, `Complete`, and `Manage / Audit`.
3. **Missing Card/List Switcher & Selection UX:**
   - Desktop (`>= 768px`) only rendered tables (`DataTable`), while mobile (`< 768px`) only rendered cards, with no toggle to switch between Card View and List View cleanly.
   - Selection lacked an indeterminate visual state, lacked current-page vs filtered-total clarity (`Select Page (N)` vs `Select all M`), and mobile Select All only existed in ad-hoc markup.

---

## 2. Root Cause of Recall Refresh / Tab-Reset Bug

1. `applyFilters()` in `resources/js/Pages/FollowUp/Index.tsx` sent `tab`, `clinical_filter`, `dentist_id`, `search`, `email_status`, and `date_filter` to `/app/follow-ups`, omitting `section`.
2. `FollowUpCenterController::index()` resolves `initialSection` strictly from `$request->query('section', '')` (`'legacy_tabs'` fallback). Whenever Recalls filters/search/reload occurred without `?section=clinical_recalls` in the URL, the server returned `initialSection: 'legacy_tabs'` and overwrote `sectionMode`.
3. Additionally, `RowActionMenu.tsx` renders its menu inside `<DropdownMenu.Portal>`, which was missing explicit `onClick={(e) => e.stopPropagation()}` containment on `<DropdownMenu.Content>`, and Recall status mutations triggered `router.reload` instead of updating `clinicalRows` cleanly in place.

---

## 3. Files Changed

- [StatusBadge.tsx](file:///tmp/dentra-followups-responsive-ux/resources/js/Components/ui/StatusBadge.tsx)
- [RowActionMenu.tsx](file:///tmp/dentra-followups-responsive-ux/resources/js/Components/ui/RowActionMenu.tsx)
- [SelectionViewToolbar.tsx](file:///tmp/dentra-followups-responsive-ux/resources/js/Pages/FollowUp/Components/SelectionViewToolbar.tsx) *(new)*
- [FollowUpCardsAndList.tsx](file:///tmp/dentra-followups-responsive-ux/resources/js/Pages/FollowUp/Components/FollowUpCardsAndList.tsx) *(new)*
- [Index.tsx](file:///tmp/dentra-followups-responsive-ux/resources/js/Pages/FollowUp/Index.tsx)
- [FollowUpCenterParityPhase4.test.tsx](file:///tmp/dentra-followups-responsive-ux/resources/js/__tests__/FollowUpCenterParityPhase4.test.tsx)
- [DENTRA-FOLLOWUPS-UX-AND-RECALL-REPAIR-REPORT.md](file:///tmp/dentra-followups-responsive-ux/docs/follow-ups/DENTRA-FOLLOWUPS-UX-AND-RECALL-REPAIR-REPORT.md) *(new)*

No backend PHP controllers, database migrations, models, notification preferences, or Workforce RBAC files were modified.

---

## 4. Before / After UX Decisions

- **Email Log Cleanup:** Removed the `Transactional Outbound Email & Delivery History` / `Real-time post-commit dispatch log...` banner (`toolbar` prop on `emailDeliveryColumns` `DataTable`), suppressed Doctor/Date filters in `email_log` mode, and applied `break-words` + privacy-preserving contact rendering on mobile `MobileRecordCard`.
- **Zero-Underscore Statuses:** Normalized every status, urgency, type, email dispatch outcome, and audit log action across Follow-Ups, Recalls, and Email Log via `humanizeStatus()` and `formatEmailEventLabel()` (`awaiting_response` -> `Awaiting response`, `pending_confirmation` -> `Pending confirmation`, `failed_retryable` -> `Failed retryable`, `confirmed_failed` -> `Confirmed failed`). Extended `STATUS_TONE_MAP` in `StatusBadge.tsx` with semantic clinical tones (`awaiting_response`, `retrying`, `failed_retryable`, `failed_terminal`, `confirmed_failed`, `uncertain`, `complained`).
- **Module Header:** Surfaced `New Clinical Recall` (`data-testid="btn-open-create-followup"`) visibly in the top switcher bar so staff on desktop and mobile can open recall creation directly without breaking existing test contracts.

---

## 5. Card View / List View Behavior

- Implemented `SelectionViewToolbar` (`btn-view-card` / `btn-view-list` segmented switch) available across desktop, tablet, and mobile on both **Follow-Ups** and **Recalls**:
  - **Default:** `list` on `>= 768px`, `card` on `< 768px` (preserving all existing desktop table and mobile card layouts cleanly).
  - **Preference Persistence:** Persisted cleanly via `?view=card|list` URL parameter per ADR-002 (replacing earlier `localStorage` usage so `no-restricted-properties` passes with 0 ESLint errors; see consolidated release report in `docs/release/DENTRA-FOLLOWUPS-UX-AND-RECALL-REPAIR-REPORT.md`).
  - **Card View:** Responsive 1-column mobile / 2–3 column desktop grid (`md:grid-cols-2 xl:grid-cols-3`) displaying Patient identity, chart number, status badge, clinical schedule/type, due date, assigned clinician, authorized balance, email status, one context-appropriate primary CTA, and overflow `RowActionMenu`.
  - **List View:** Structured `DataTable` on `>= 768px`; compact 2-line stacked list (`mobile-followup-list` / `mobile-clinical-list`) on `< 768px` with zero horizontal scrolling.
  - Switching Card <-> List preserves active section tab, search query, doctor/date/status filters, pagination page, and selected record IDs.

---

## 6. Selection & Bulk-Action Behavior

- `SelectionViewToolbar` provides:
  - `Select Page (N)` checkbox with visual `indeterminate` state (`ref.current.indeterminate = someSelected && !allSelected`).
  - Selected count badge (`X of Y selected`), optional `Select all Y` across filtered results when `totalSelectableCount > pageSelectableCount`, and one-click `Clear`.
  - Inline batch button on tablet/desktop alongside the existing floating `ContextualSelectionBar` (`followup-contextual-bar`) safely positioned above `MobileBottomNav`.
- All bulk endpoints (`bulk-resend`, `bulk-remind`, `bulk-invite`, `bulk-payment-reminders`, per-recall `/remind`) continue sending explicit IDs scoped by server tenant/branch/role policies (`confirm_bulk: true`).

---

## 7. Responsive Viewport Results

Verified on isolated `qual-stack` (`followups_ux_audit.spec.mjs`) across 8 viewports covering Follow-Ups, Recalls, and Email Log (`24` layout assertions):

| Viewport | Width x Height | Horizontal Overflow | Result |
|---|---|---|---|
| Small phone | `320 x 640` | None (`320 / 320`) | Pass |
| Narrow Android | `360 x 780` | None (`360 / 360`) | Pass |
| iPhone SE | `375 x 667` | None (`375 / 375`) | Pass |
| iPhone 14 | `390 x 844` | None (`390 / 390`) | Pass |
| Plus Mobile | `414 x 896` | None (`414 / 414`) | Pass |
| Pro Max | `430 x 932` | None (`430 / 430`) | Pass |
| Tablet | `768 x 1024` | None (`768 / 768`) | Pass |
| Desktop | `1280 x 800` | None (`1280 / 1280`) | Pass |

---

## 8. Recall State Transition Behavior

Preserved authoritative backend transitions validated by `FollowUpCenterController::updateStatus()`:
`scheduled`, `contacted`, `awaiting_response`, `confirmed`, `completed`, `declined`, `cancelled`.

- Quick overflow menu (`RowActionMenu`) exposes authorized non-destructive status updates excluding the current status (`Mark Contacted`, `Mark Awaiting Response`, `Mark Confirmed`, `Mark Completed`, `Patient Declined`) and routes `Cancel Recall` through the detail/audit modal so required cancellation reason validation is respected.
- Updates apply in place inside `clinicalRows`, recompute `clinicalCountSummary` urgency counts cleanly, refresh server `tabCounts`/`clinicalCounts` silently (`router.reload({ only: ['tabCounts', 'clinicalCounts'] })`), block duplicate clicks via `busyId`, leave UI untouched on server error (`!parsed.ok`), and preserve `?section=clinical_recalls`, search, filters, and pagination.

---

## 9. Authorization & Tenant-Isolation Verification

Verified against isolated synthetic `qual-stack` fixtures (`Tenant A`: Clinic Alpha vs `Tenant B`: Clinic Beta, plus `alpha-readonly@qual.invalid`):
- Read-only / capability-restricted user `alpha-readonly@qual.invalid` attempting `PATCH /app/follow-ups/1/status` received HTTP `403`/`404` and could not mutate Recalls.
- Cross-tenant user `beta-recep@qual.invalid` saw zero Tenant A clinical recalls and received HTTP `403`/`404` when attempting `PATCH /app/follow-ups/1/status`.

---

## 10. Test Results

| Check | Command Scope | Result |
|---|---|---|
| PHP syntax check | `php -l app/Http/Controllers/Web/FollowUpCenterController.php` (inside `dentra_qual_app`) | Passed (`0` errors) |
| Full Vitest suite | `vitest run --no-cache` (run prior to final `break-words`/filter tweak) | Passed (`61/61` files, `392/392` tests) |
| TypeScript check | `tsc --noEmit` (run after final edit) | Passed (`0` errors) |
| Targeted Follow-Up Vitest | `vitest run resources/js/__tests__/FollowUpCenterParityPhase4.test.tsx --no-cache` (run after final edit) | Passed (`10/10` tests in file) |
| Vite production build | `vite build` (run after final edit) | Passed (`Index-D_ftmhRh.js` 68.40 kB) |
| Isolated Playwright QA | `followups_ux_audit.spec.mjs` (`FOLLOWUP_UX_PHASE=after`, `320px–1280px` + Recall repair + Card/List + Selection + ReadOnly/Cross-Tenant checks, run after final edit) | Passed (`1/1` suite, `24/24` layout assertions `0` overflow) |

*Note:* Standalone `php artisan test --filter Slice6FollowUpCenterParityTest` was not executed directly because `phpunit` dev-dependencies are omitted in `dentra_qual-app:local` (`--no-dev`) and local host lacks `php`; backend Follow-Up files were not modified (`0` PHP diff), and HTTP/auth endpoints were exercised end-to-end against MySQL 8.4/Redis in Playwright. All `dentra_qual` containers, volumes, and networks were torn down (`docker compose down -v`).

---

## 11. Screenshots

Synthetic (PII-free) visual captures archived locally:
- **Baseline (Before):** `/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88/followups-ux-screenshots/before/`
- **Refined (After):** `/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88/followups-ux-screenshots/after/`

---

## 12. Known Limitations

- Full 61-file Vitest ran before the final 2-line polish (`break-words` on mobile Email Log subtitle and hiding `followUpSelectFilters` in `email_log`); `tsc --noEmit`, `FollowUpCenterParityPhase4.test.tsx`, `vite build`, and the full Playwright browser suite all passed after the final edit.
- Client-side pagination in Follow-Ups and Recalls applies to the controller's bounded result set (up to 250 appointments / 200 clinical follow-ups), so `Select Page` vs `Select all` operates strictly within that active branch-filtered dataset.

---

## 13. Git Commit Hashes (`feature/dentra-followups-responsive-ux`)

- Base (`origin/staging`): `ae50362d0bafc4beed929b177a60bd333af3c55a`
- `079e61f` — `fix(follow-ups): humanize status badges and isolate row menu clicks`
- `c443a3d` — `feat(follow-ups): add Card/List views, selection toolbar, Recall repair, and clean Email Log`
- `690e08d` — `test(follow-ups): add Recall repair, Card/List, and zero-underscore regression tests`
- Report commit recorded in git log immediately following creation of this document.

---

## 14. Deployment Status

**NOT DEPLOYED.** Local branch `feature/dentra-followups-responsive-ux` only; no push, merge, or Dokploy deployment has been performed against `https://clinicstaging.xoftwarex.com`.
