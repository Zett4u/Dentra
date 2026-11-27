# DENTRA V2 — Staging Release Report

**Date:** 2026-11-25  
**Source Branch:** `development/module-3`  
**Baseline Commit:** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Release Status:** **HELD — AWAITING PHASE 2 LIMITATION APPROVAL & STAGING SSH/DOKPLOY ACCESS**

---

## 1. Phase 1 — Preserve & Inspect Summary
- **Branch & Ancestry:** `development/module-3`, merge-base with `91e4961e410dc4adb951094e8484337cd9cb7f68` is `91e4961e410dc4adb951094e8484337cd9cb7f68`.
- **Working Tree Inventory:** `78` tracked modified files (`2,914 insertions, 850 deletions`), `0` changes to `database/`, `.env*`, `config/`, or `routes/`. Untracked files include P0–P6 tests, `docs/development/*`, `docs/deployment/DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md`, `AGENTS.md`, `.agents/skills/*`, and excluded screenshot PNGs under `docs/testing/evidence/module-01/` and `module-02/` (which must remain excluded from commits).
- **Secrets / PHI Check:** No `.env*`, credentials, or patient data found in the diff.
- **Test DB Isolation:** `phpunit.xml` targets `clinic_v2_phpunit_test` on `dentra-s0-mysql`, isolated from `clinic_v2_testing`.

---

## 2. Phase 2 — Final Verification Results
- **Full PHPUnit:** `933 passed (7,059 assertions)`, `0` failed, `0` skipped (`360.74s`)
- **TypeScript (`tsc --noEmit`):** `0` errors
- **Full Vitest:** `42/42` files, `297/297` tests passed (`83.83s`)
- **Vite Production Build:** Succeeded (`16.72s`)
- **Browser Acceptance (`Scenario A`–`Scenario F`):** **BLOCKED** (`chrome_devtools` MCP unavailable; WSL lacks `libnspr4.so` / `libnss3.so` for `browser-use` / Playwright Chromium). Per Phase 2 rules, explicit approval is required to proceed to staging with this documented limitation.

---

## 3. Phase 3 & Phase 4 — Blockers & Next Actions
- **Commit & Push (`development/module-3`):** Held pending Phase 2 approval for the browser-testing limitation.
- **Staging Deployment (`187.124.139.188` / Dokploy `dentra_staging`):**
  - `https://clinicstaging.xoftwarex.com` currently responds `HTTP/2 302`.
  - Non-interactive SSH (`ssh -o BatchMode=yes hostinger-dokploy`) failed with `root@187.124.139.188: Permission denied (publickey,password)`.
  - Executing Phase 4 requires either an unlocked SSH agent / Dokploy operator trigger on branch `staging` (after committing & pushing `development/module-3` and fast-forwarding/merging to `staging` as authorized).
