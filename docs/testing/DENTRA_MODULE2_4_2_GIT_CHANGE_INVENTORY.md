# DENTRA V2 — Module 2.4.2 Independent Git Change Inventory

**Document ID:** `docs/testing/DENTRA_MODULE2_4_2_GIT_CHANGE_INVENTORY.md`
**Phase:** Module 2.4.2 — Repository State & Full Diff Audit
**Date:** `2026-11-25`

---

## 1. Branch, Commit Ancestry & Cleanliness Proof

- **Current Branch:** `staging`
- **Local `HEAD`:** `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`
- **Upstream `origin/staging`:** `91cca38a025393e5dc344a17e1f22a11aa0b969c`
- **Three Local Commits Ahead of `origin/staging` (Intact):**
  1. `ea78045` — `fix(auth): enforce unpaired OIDC trial cap and preserve commercial denial codes`
  2. `88cc623` — `feat(workforce): harden dentist verification UI, permission gating, and dev fixture isolation`
  3. `65bea93` — `docs(testing): record Module 1-2 acceptance, Module 2.1-2.3 readiness and UAT runbooks`
- **Staged Changes (`git diff --cached --stat`):** **`0` files** (`empty`)
- **Whitespace / Conflict Check (`git diff --check`):** **`DIFF_CHECK=0`** (`0` errors)

---

## 2. Modified Tracked Files (`10` Files, `433 insertions / 102 deletions` excl. binary PNG)

| File | Module / Phase | Scope & Safety Assessment |
|---|---|---|
| `resources/js/Pages/Billing/InvoiceShow.tsx` | Module 2.4 (`BLK-STG-06`) | Adds optional `tax_amount`, `total_amount`, `amount_paid` to `InvoiceData`; extracts `resolveInvoiceFinancials()` preserving backend `balance_due`; fixes `tsc` exit `0`. **Safe.** |
| `resources/js/__tests__/InvoiceShow.test.tsx` | Module 2.4 (`BLK-STG-06`) | Expands coverage from `3` -> `7` unit/UI tests across zero/partial/full/nullable totals. **Safe.** |
| `tests/Feature/Workforce/FlexibleOperationsModeAndAllInOneDoctorTest.php` | Module 2.4.1 (P1) | Updates outdated `dentra_starter` fixture to `clinic-pro` with Pro entitlements; asserts `staff` denied (`403`) & `org_owner` allowed (`200`) on solo-practice `call-next`. **Safe — preserves security.** |
| `resources/js/Pages/FollowUp/Index.tsx` | Module 2.4.1 (P2) | Restricts `activeTab === 'all'` selection to eligible bulk-action statuses (excludes settled zero-balance `completed` rows). **Safe.** |
| `resources/js/__tests__/Stage6HardeningRegression.test.tsx` | Module 2.4.1 (P2) | Reconciles `FE-S6-08` across `all` (completed disabled) and `pending_confirmation` (`102` confirmed disabled, warning toast on `sent === 0`). **Safe.** |
| `app/Domains/Realtime/Services/RedisStreamService.php` | Module 2.4.1 (P3) | Adds `300s` per-signature fallback log cooldown (`static` + `file` cache); preserves MySQL fallback & error logging. **Safe.** |
| `docker/nginx/default.conf` | Module 2.4.1 (P4) | Removes conflicting `SAMEORIGIN` / `X-XSS-Protection "1; mode=block"`; sets aligned static headers (`DENY`, `0`, `nosniff`, `strict-origin-when-cross-origin`); keeps PHP/SSE headers authoritative in Laravel `SecurityHeaders`. **Safe.** |
| `tests/Feature/Security/SecurityHeadersTest.php` | Module 2.4.1 (P4/P5) | Verifies SSE security headers (`DENY`, `nosniff`, `0`) and non-wildcard `cors` config (`!in_array('*', ...)`, `supports_credentials === false`). **Safe.** |
| `docker/php/entrypoint.sh` | Module 2.4.1 (P6) | Parameterizes `DB_WAIT_MAX_TRIES` (`30` default) and exits `1` on DB readiness timeout before `migrate --force`. **Safe.** |
| `docs/testing/evidence/module-01/04-account-menu-1440x900-desktop.png` | Pre-existing Option B PNG | Unchanged since prior Option B inventory (`231,835` bytes; `MISMATCHES=0` vs SHA-256 manifest). **Untouched.** |

*Note: `app/Domains/Subscription/Services/CapabilityResolverService.php` had **`0` uncommitted modifications** (`clean`).*

---

## 3. Untracked Files Inventory

1. **New Code & Config (`2` files):**
   - `config/cors.php` (Explicit non-wildcard CORS config for `api/*` and `sanctum/csrf-cookie`)
   - `tests/Feature/Runtime/RedisStreamFallbackLoggingTest.php` (Tests MySQL null fallback & 300s cooldown log deduplication)
2. **Post-Commit & Stabilization Documentation (`24` Markdown files pre-2.4.2 + `5` Module 2.4.2 docs = `29` Markdown files total once completed):**
   - `6` pre-2.4 files (`DENTRA_MODULE2_3_2_*`, `DENTRA_MODULE2_3_3_*`, `DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md`)
   - `10` Module 2.4 files (`DENTRA_MODULE2_4_*.md`)
   - `8` Module 2.4.1 files (`DENTRA_MODULE2_4_1_*.md`)
   - `5` Module 2.4.2 files (`DENTRA_MODULE2_4_2_*.md`)
3. **Option B Binary PNG Evidence (`82` untracked + `16` tracked = `98` total under `docs/testing/evidence/`):**
   - `57` in `module-01/` and `41` in `module-02/` (`98/98` SHA-256 parity verified, `0` mismatches).
