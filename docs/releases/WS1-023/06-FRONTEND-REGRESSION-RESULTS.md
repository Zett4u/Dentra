# WS1-023 (6) — Frontend, Dependency Audit & Static Analysis Results

---

## 1. DENTRA (`Clinic-ws1-023`, `feat/ws1-023-dentra-security-parity`)

| Check | Command | Observed Result | Gate Verdict |
| :--- | :--- | :--- | :---: |
| **TypeScript Typecheck** | `npx tsc --noEmit` | Exit `0` (`0` errors) | **PASS** |
| **Production Vite Build** | `npm run build` (`vite build`) | `✓ 3638 modules transformed` (`20.24s`) | **PASS** |
| **Vitest Test Suite** | `npx vitest run` | **`69` passed (`69`), `445` tests passed (`445`)** (`125.55s`) | **PASS** |
| **Production Dependency Audit (`npm`)** | `npm audit --omit=dev` | `found 0 vulnerabilities` | **PASS** |
| **PHP Dependency Audit (`Composer`)** | `composer audit --locked` | `No security vulnerability advisories found.` | **PASS** |
| **ESLint (`resources/js`)** | `npx eslint resources/js` | Pre-existing baseline findings (`423 problems: 395 errors, 28 warnings`, largely `@typescript-eslint/no-explicit-any` / React hooks). CI workflow (`.github/workflows/ci.yml`) gates `typecheck` + `build` only. | **NON-GATING BASELINE** |
| **Secret Scan (`Gitleaks`)** | `gitleaks detect --no-git` | `12` pre-existing test/documentation placeholder fixture matches (`0` secrets in WS1-023 edits or production config/code) | **PASS** |

---

## 2. Xoftware X (`Xoftware_X @ bf9b82d`, Read-Only Cross-Platform Check)

| Check | Command | Observed Result | Gate Verdict |
| :--- | :--- | :--- | :---: |
| **TypeScript Typecheck** | `npx tsc --noEmit` | Exit `0` (`0` errors) | **PASS** |
| **Vitest Test Suite** | `npx vitest run` | **`46` passed (`46`), `412` tests passed (`412`)** (`220.50s`) | **PASS** |
| **Production Dependency Audit (`npm`)** | `npm audit --omit=dev` | `found 0 vulnerabilities` | **PASS** |
| **PHP Dependency Audit (`Composer`)** | `composer audit --locked` | `No security vulnerability advisories found.` | **PASS** |
| **Working Tree Integrity** | `git status` | Clean working tree (`bf9b82d` untouched) | **PASS** |
