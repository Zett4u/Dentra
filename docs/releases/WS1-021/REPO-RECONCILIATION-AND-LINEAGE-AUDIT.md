# WS1-021 — Repository Lineage & Reconciliation Audit

**Audit Date:** 2026-12-17  
**Canonical WS1 Release Lineage:** `3b8ad96` (`/home/zendrick/projects/Clinic`) -> `48ec9b3` (`/home/zendrick/projects/Clinic-ui-release`) -> `143fd65` (`/home/zendrick/projects/Clinic-ws1-020`) -> `feat/ws1-021-dentra-production-readiness` (`/home/zendrick/projects/Clinic-ws1-021`)  
**Policy Constraints:** Preserved `/home/zendrick/projects/Clinic` (214 dirty entries untouched), `/home/zendrick/projects/Clinic-ui-release`, `/home/zendrick/projects/Clinic-ws1-020`, `/home/zendrick/projects/Clinic-messenger` (`48bb7bb`), and `/home/zendrick/projects/Xoftware_X` (`89eef47`). No `reset`, `clean`, `overwrite`, or `force-push`.

---

## 1. Repository State Matrix

| Worktree | Branch | HEAD SHA | Working Tree | Status / Disposition |
| :--- | :--- | :--- | :--- | :--- |
| `/home/zendrick/projects/Clinic` | `feature/dentra-notification-center` | `3b8ad96dd09aa07d174a9857ad89028c7dda1f99` | Dirty (`214` entries: `25` modified tracked + `189` untracked) | Historical development checkout preserved read-only; strict ancestor of `48ec9b3` (`0` commits ahead) |
| `/home/zendrick/projects/Clinic-ui-release` | `release/dentra-staging-ui-consolidated` | `48ec9b3aeddbdd43327eff0007f58a3f3e819609` | Clean | Authoritative pre-SaaS release candidate (`WS1-019` / `CR-2026-12-17-01`) |
| `/home/zendrick/projects/Clinic-ws1-020` | `feat/ws1-020-dentra-saas-oidc-entitlement-parity` | `143fd65cbac9a898ca4e0fe3e492f590e8bdbe30` | Clean | `CR-2026-12-17-02` SaaS OIDC/entitlement/webhook candidate atop `48ec9b3` |
| `/home/zendrick/projects/Clinic-ws1-021` | `feat/ws1-021-dentra-production-readiness` | Branched from `143fd65cbac9a898ca4e0fe3e492f590e8bdbe30` | Active `WS1-021` release candidate | Adds `CR-2026-12-17-03` closures + Dominguez synthetic prep + docs |
| `/home/zendrick/projects/Clinic-messenger` | `feat/patient-clinic-messenger` | `48bb7bb4136b4bfff008db217a975d30c0e7bb4c` | Clean / excluded | Strictly excluded by release freeze |
| `/home/zendrick/projects/Xoftware_X` | `feat/ws3-002-security-remediation` | `89eef47bde8bf735458cbbfde7660da3e944933c` | Clean | WS2/WS3 reference baseline (read-only) |

---

## 2. Git Ancestry & Commit-Level Audit

- `git -C /home/zendrick/projects/Clinic merge-base 3b8ad96 48ec9b3` resolved directly to `3b8ad96dd09aa07d174a9857ad89028c7dda1f99`.
- `git log 48ec9b3..3b8ad96` returned **`0` commits**. Every committed change in `Clinic` is already contained in canonical `48ec9b3` -> `143fd65`.
- Because `Clinic` held `composer.lock` at `symfony/http-foundation v7.4.25` and `guzzlehttp/guzzle 7.16.1`, promoting `Clinic-ws1-021` (built from `143fd65` and updated to `v7.4.27` / `7.19.1` / `laravel/octane v2.28.0`) retires the legacy `3b8ad96` dependency state cleanly without touching the dirty workspace.

---

## 3. Complete Accounting of the 214 Dirty Entries in `/home/zendrick/projects/Clinic`

All `25` tracked modified files and `189` untracked entries in `/home/zendrick/projects/Clinic` were inspected:

| Category | Count | Files / Scope | Reconciliation Verdict Against `143fd65` |
| :--- | :---: | :--- | :--- |
| **Byte-for-Byte Identical to `143fd65`** | `4` | `BranchFormModal.tsx`, `StructuredHoursEditor.tsx`, `SelectionViewToolbar.tsx`, `tests/Feature/Admin/BranchSourceOfTruthTest.php` | Already cleanly landed in `143fd65` |
| **Functional Changes Already Merged** | `7` | `FrontendFoundationController.php` (nullable `phone`), `AppShellLayout.tsx`, `NotificationBell.tsx`, `FollowUp/Index.tsx`, `BranchCapacityAndBookingUi.test.tsx`, `FollowUpCenterParityPhase4.test.tsx`, `NotificationAndActionCenter.test.tsx` | All functional logic already merged in canonical `48ec9b3` -> `143fd65` |
| **Superseded Dec 7 PWA Branding Edits** | `4` | `public/manifest.json`, `public/favicon.ico`, `resources/views/app.blade.php`, `resources/views/welcome.blade.php` | Superseded in canonical lineage by `01f5145` & `ed2aa41` (`PwaBrandingService` + `/images/pwa/*`) |
| **Prettier Whitespace-Only Formatting Diffs** | `4` | `RestrictedAccess.tsx`, `tests/e2e/live-staging-sso.spec.ts`, `tests/e2e/phase5_staging_clinical_acceptance.spec.ts`, `tests/e2e/phase8_3_release_gate_visuals.mjs` | Zero behavioral differences; preserved in `143fd65` formatting |
| **Historical Documentation Markdown Edits** | `6` | `phase-8/WORKFORCE-AUTHENTICATION-ACCEPTANCE.md`, `phase-10/{45,47,50}-*.md`, `DENTRA-NOTIFICATION-ISOLATED-QUALIFICATION-REPORT.md`, `WORKSTREAMS-1-3-FINAL-RELEASE-VALIDATION.md` | Historical docs only; no application code missing |
| **Untracked Scratch / Skills / Screenshots / Reports** | `189` | `.agents/skills/*`, `.agents/rules/consolidated-single-md-report.md`, `docs/*` scratch reports, standalone `.mjs`/`.json`/PNG artifacts | Preserved safely inside `/home/zendrick/projects/Clinic` (not promoted into production release branch) |

**Reconciliation Conclusion:** **Zero unmerged application features or bugfixes** exist in `/home/zendrick/projects/Clinic` outside canonical `143fd65` -> `WS1-021`. `/home/zendrick/projects/Clinic` remains completely intact and unmodified.
