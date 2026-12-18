# WS1-023 (7) — Authenticated Browser E2E Results (Chromium + Real Hardened ClamAV)

**Browser Runtime:** Chromium (Playwright `flexzone-chromium:test` -> `/usr/bin/chromium`)  
**Application Stack:** Isolated Docker bridge `ws1-023-e2e-net` (`mysql:8.4` `--log-bin-trust-function-creators=1`, `redis:7-alpine` with `SESSION_DRIVER=redis` & `SESSION_ENCRYPT=true`, **real hardened `clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8`** with `cap_drop=[ALL]`, `cap_add=[CHOWN,DAC_OVERRIDE,FOWNER,SETGID,SETUID]`, `no-new-privileges:true`, `2500m`, and `PHP_CLI_SERVER_WORKERS=8`).  
**Spec:** `tests/e2e/ws1_023_security_clamav_e2e.spec.ts`  
**Final Verdict:** **`1 passed (10.0s)`** (test execution `8.7s`, exit `0`).

---

## 1. End-to-End Scenarios Verified in Real Browser Session

| Step | Security / Functional Flow | Observed Result |
| :---: | :--- | :---: |
| **1** | Unauthenticated `GET /app/dcc` redirects cleanly to `/login`; `public-auth-prop-state` and `public-tenant-prop-state` render `null (verified unexposed)` (Zero PHI leak). | **PASS** |
| **2** | Dev-harness Doctor sign-in (`[data-testid="dev-login-doctor"]`) authenticates to `/app/dcc`; branch context (`Makati Flagship Branch`) verified active. | **PASS** |
| **3** | Encrypted Redis session (`SESSION_DRIVER=redis`, `SESSION_ENCRYPT=true`) persists across full page reload (`page.reload()`). | **PASS** |
| **4** | Cross-module tenant navigation across `/app/calendar`, `/app/patients`, and `/app/dcc` preserves tenant context without error. | **PASS** |
| **5** | Opens Patient Encounter Clinical Workspace (`/app/clinical/encounters/{visitId}`). | **PASS** |
| **6** | **Clean Clinical Image Upload -> Real ClamAV:** Uploads `tests/fixtures/test_xray.png` through `NotesAndDocsPanel` (`#notesDocsFileInput`) -> `POST /app/clinical/encounters/{visitId}/attachments` returns **`201`**, rendered thumbnail visible, and direct download GET returns **`200`**. | **PASS** |
| **7** | **EICAR Malware PDF -> Real ClamAV Rejection:** Uploads valid `%PDF-1.4` payload embedding the standard EICAR signature via `#notesDocsFileInput` (`POST /app/patients/{patientId}/documents`) -> real hardened `clamav/clamav@sha256:6499b2b6...` rejects with **`422`** (`CLINICAL_ATTACHMENT_INFECTED`) and UI renders `.text-rose-600` malware alert banner (`Document rejected because malware was detected during security scanning.`). | **PASS** |
| **8** | **Spoofed Magic-Byte PHP Payload -> Blocked:** Uploads `spoofed.png` (`<?php echo "evil"; ?>` with `image/png`) via `#notesDocsFileInput` -> magic-byte validator rejects **`422`** with `.text-rose-600` error banner. | **PASS** |
| **9** | **Quarantine & Cross-Tenant Download Blocks:** Seeded pending quarantine attachment returns **`423 Locked`**; Tenant B cross-tenant attachment returns **`404 Not Found`**. | **PASS** |
| **10** | Missing route `/app/nonexistent-ws1-023-route` renders clean `404` page without uncaught JS exceptions. | **PASS** |
| **11** | Real `POST /logout` via `[data-testid="user-menu-button"]` -> `[data-testid="menu-logout-button"]` terminates Redis session and returns to `/login`; revisiting `/app/dcc` redirects back to `/login`. | **PASS** |
| **12** | **Runtime Errors:** `pageErrors = []`, `unexpectedHttpErrors = []`, `unexpectedConsoleErrors = []` *(scoped exclusions limited strictly to single-server `/manifest.webmanifest` rewrite absence and optional unmounted SSE sidecar endpoints)*. | **PASS** |

---

## 2. Captured Browser Screenshots

Saved in conversation artifact folder `/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88/ws1-023-e2e/`:
- `01-login-zero-phi.png`
- `02-dcc-authenticated.png`
- `03-clean-upload-clamav-ok.png`
- `04-eicar-rejected-422.png` (displays live UI rejection banner on `eicar_malware_test.pdf`)
- `05-logout-session-invalidated.png`
