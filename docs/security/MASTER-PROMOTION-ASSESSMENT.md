# DENTRA — Master Promotion Assessment (Do Not Merge Without Authorization)

**Assessment Date:** 2026-12-05 (`+08:00`)  
**Repository:** `Zett4u/Dentra`  
**Target Default Branch (`master` / `origin/master`):** `03cc66b181b1e845865eb53318e527b219b18290` (`feat(gate-1): complete Gate 1 foundation implementation and test suite`)  
**Promoted Staging Branch (`staging` / `origin/staging`):** `29b556169475c3f38ea6b8103177bfb4bcd47ea4` (merges `fix/security-remediation-audit` `f4200b1`, parent `5670fb1`)  
**Authorization Status:** **NOT AUTHORIZED FOR MASTER MERGE OR PRODUCTION DEPLOY**

---

## 1. Branch Divergence Analysis (`master` vs `staging`)

- `git rev-list --count master..staging`: **324 commits** ahead on `staging` (including merge commit `29b5561`).
- `git rev-list --count staging..master`: **0 commits** on `master` not reachable from `staging` (`master` is a strict ancestor of `staging`).
- `git diff --shortstat master..staging`: **`2,819 files changed, 384,408 insertions(+), 700 deletions(-)`** (spanning Gate 2 through Gate 10D, OAuth PKCE SSO, Laravel Sanctum `v4.3.3`, AES-256-GCM patient crypto, capability RBAC, calendar overlap, clinical encounters, billing/packages, and migration tooling).

### Security-Touched File Comparison (`master` vs `staging` prior to merge)
| File | Difference Between `master` (`03cc66b`) and `staging` (`5670fb1`) | Can `d4caf6f`/`f4200b1` Cherry-Pick Cleanly? |
|---|---|---|
| `app/Domains/Identity/Services/ExternalIdentityService.php` | Absent on `master` (`+114` lines) | **No** (file missing on `master`) |
| `app/Domains/Notification/Services/CredentialEncryptionService.php` | Absent on `master` (`+149` lines) | **No** (file missing on `master`) |
| `app/Services/Auth/ExternalIdentityService.php` | `+212/-?` lines across Gate 3 remediation | **No** (conflict: `master:51` still has legacy email auto-link removed in Gate 3) |
| `app/Services/Crypto/CryptoService.php` | `12` lines changed | Minimal manual backport possible |
| `app/Http/Middleware/ResolveTenantContext.php` | `29` lines changed | **No** (conflict: missing Gate 3/S6 checks) |
| `routes/api.php` & `routes/web.php` | `+118` / `+378` lines changed | **No** (routes diverge substantially) |
| `composer.json` & `composer.lock` | `laravel/framework v12.69.3` on `master`, `laravel/sanctum` absent | **No** (`composer update laravel/framework "symfony/*"` must run directly on `master` if patched independently) |

---

## 2. Can Security Changes Be Promoted Independently to `master`?

- **Direct cherry-pick of `fix/security-remediation-audit` onto `master`:** **Not viable without manual conflict resolution / adaptation**, because `master` is pinned at Gate 1 (`03cc66b`) and lacks Gate 2–10 classes while still carrying the original `ExternalIdentityService.php:51` auto-linking issue (`CWE-287`).
- **Wholesale fast-forward (`master` ← `staging`):** Technically clean from Git (`0` merge conflicts, `staging..master = 0`), **but functionally ships the entire DENTRA V2 clinical application** (migrations, schema changes, UI, SSO, billing) rather than a minimal security patch.

---

## 3. Risks & Preconditions Before Any `master` Promotion

1. **Product Release Readiness:** `master` represents Gate 1 (`03cc66b`); fast-forwarding `staging` moves production/default branch to full DENTRA V2 (requires full clinical UAT sign-off, production environment configuration verification, and production DB migration planning).
2. **Pre-existing Staging Baseline Failures:** Documented untouched test failures (`DataExportTest.php:93`, `PatientWorkspaceAndDccIntegrationTest.php`, `Stage8MobileExperience.test.tsx:656`, and `Phase96CalendarSmartPatientSearch.test.tsx` timeout) should be resolved or explicitly triaged before production release.
3. **GitHub Alert Resolution Timing:** Until `master` is updated (and GitHub Code Scanning / Dependabot re-run on `master`), all **4 CodeQL alerts** and **21 Dependabot alerts** remain **`open`** on `Zett4u/Dentra`.

---

## 4. Recommended Promotion Strategy (Two Options — Await Explicit Human Authorization)

- **Option A (Preferred once DENTRA V2 Staging UAT is Signed Off):** Perform controlled release promotion of verified `staging` (`29b5561+`) to `master` via GitHub PR with branch protection review, database migration dry-run, production `.env`/key audit, and automated GitHub CodeQL + Dependabot re-scan verification.
- **Option B (If V2 Release to `master` Is Deferred, Only GitHub `master` Alerts Must Close Now):** Branch a short-lived hotfix off `master` (`03cc66b`), run `composer update laravel/framework "symfony/*"`, backport CWE-287/354/770/863 patches cleanly against Gate 1 files, verify tests on Gate 1, and merge via PR to `master`—noting that `staging` already contains full Gate 3 + security remediation.
