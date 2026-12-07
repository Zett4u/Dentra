# DENTRA Frontend ESLint Baseline Remediation Plan (Phase 8)

**Observed Command:** `./node_modules/.bin/eslint resources/js` on `integrate/ui-notifications-followups` (`cf28f09`)  
**Total Baseline Problems:** `433` (`400 errors`, `33 warnings`) across `88` files  
**Introduced by Integration (`integrate/ui-notifications-followups`):** **`0` errors, `0` new warnings**

---

## 1. Attribution & CI Impact

| Scope | Observed ESLint Result | Attribution |
|---|---|---|
| 8 modified production UI files + `FollowUpCenterParityPhase4.test.tsx` | **0 errors, 4 warnings** (`react-hooks/exhaustive-deps` x2 in `FollowUp/Index.tsx`, x2 in `Notifications/Center.tsx`) | Pre-existing hook dependency warnings only; zero integration errors. |
| `NotificationAndActionCenter.test.tsx` | **7 errors** (`@typescript-eslint/no-explicit-any` at lines 22, 28, 29, 146, 155, 167, 175) | **100% pre-existing** on `origin/staging` (`ae50362d`); lines added by integration (`370–492`) have `0` errors. |
| Remaining 77 frontend files (`Pages/`, `Components/`, `__tests__/`) | **393 errors, 29 warnings** | **100% pre-existing** on `origin/staging` (`ae50362d`). |
| `.github/workflows/ci.yml` | Runs `vendor/bin/pint --test` + `php artisan test --env=testing` | Does **not** execute `npm run lint`; CI is not blocked by ESLint today, though introducing a frontend CI lint gate requires either scoped checks on changed files or executing this remediation plan first. |

## 2. Exact Error Taxonomy (`400 Errors, 33 Warnings`)

| Rule | Count | Kind | Top Offending Areas |
|---|---|---|---|
| `@typescript-eslint/no-explicit-any` | `373` | Error | Legacy Vitest mocks (`DentistVerificationRemediation.test.tsx` 37, `UnifiedWorkforceManagement.test.tsx` 34, `ClinicAdminConsolidation.test.tsx` 31, `Stage8MobileExperience.test.tsx` 20, `AsyncEmailLoadingButtons.test.tsx` 19) + large legacy pages (`Monitoring.tsx` 13, `TimelineTab.tsx` 11, `Workspace.tsx` 10). |
| `no-restricted-properties` (ADR-002) | `12` | Error | Legacy `window.localStorage` / `sessionStorage` references in untouched files outside Follow-Ups (Note: Follow-Ups `localStorage` usage was already removed in `cb1e2cd`). |
| `no-useless-escape` | `10` | Error | Regex escapes in legacy components/helpers. |
| `@typescript-eslint/no-unused-vars` | `5` | Error | Unused variables/imports in untouched legacy files. |
| `react-hooks/exhaustive-deps` | `33` | Warning | Effect/memo dependency arrays across `19` component/page files. |

## 3. Staged Remediation Plan (Without Weakening Global Rules)

Keep `@typescript-eslint/no-explicit-any` and `no-restricted-properties` (ADR-002) enabled strictly — do **not** disable rules globally:

1. **Stage A (Immediate CI Protection — High ROI):**
   - Add a PR/release check running `eslint` strictly on modified JS/TS files (`git diff --name-only origin/staging...HEAD -- 'resources/js/**/*.{ts,tsx,js,jsx}'`) plus `tsc --noEmit`, `vitest run`, and `vite build`.
   - Clean the `7` remaining `as any` stubs in `NotificationAndActionCenter.test.tsx` and the `4` hook warnings in `FollowUp/Index.tsx` & `Notifications/Center.tsx` in a dedicated lint PR.
2. **Stage B (Security & ADR-002 Batch — `12` errors + `15` syntax/unused errors):**
   - Audit all `12` `no-restricted-properties` (`localStorage`/`sessionStorage`) occurrences and migrate each to server props, Inertia router state, URL query parameters, or memory state per ADR-002.
   - Fix all `10` `no-useless-escape` and `5` `@typescript-eslint/no-unused-vars` errors.
3. **Stage C (Production Component Typing — ~`95` `no-explicit-any` errors):**
   - Replace `any` with Inertia/domain TypeScript types in `Monitoring.tsx`, `TimelineTab.tsx`, `Workspace.tsx`, `CommandCenter.tsx`, `InvoiceShow.tsx`, `Settings.tsx`, and `Components/Clinical/*`.
4. **Stage D (Test Suite Typing — ~`278` `no-explicit-any` errors + Hook Audit):**
   - Introduce typed test mock helpers (`vi.fn<...>()`, `Partial<InertiaPageProps>`, `unknown as typeof fetch`) across `__tests__/*.test.tsx` batch-by-batch, then audit the `33` `exhaustive-deps` warnings before enabling repo-wide `eslint resources/js` as a hard CI blocker.
