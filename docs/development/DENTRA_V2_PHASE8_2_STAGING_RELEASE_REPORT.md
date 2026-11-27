# DENTRA V2 — Phase 8.2 Staging Release, Deployment & Acceptance Report

**Date:** 2026-11-26  
**Environment:** STAGING ONLY (`dentra_staging`, `https://clinicstaging.xoftwarex.com`, server `187.124.139.188`)  
**Release Checkpoint SHA:** `d6ab7af634cc2cf496837d5390caa0f2108a808a`  
**Previous Staging Baseline / Rollback Target SHA:** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Dokploy Deployment ID:** `saD0NuiEPTIwAGFiHSXTy` (`done` at `2026-11-25T23:41:42.073Z`)  
**Final Release Classification:** **STAGING ACCEPTED WITH NON-CRITICAL LIMITATIONS**

> **Notice:** Live acceptance executed exclusively against isolated synthetic QA tenants (`dentra:qa-fixtures` — `qa-pro-clinic`, `qa-starter-clinic`, `qa-expired-lock-clinic`, `qa-multibranch-clinic`). Zero real clinic or real patient records were altered. Production was never accessed or modified.

---

## 1. Git Promotion & Deployment Verification

| Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| **Development Push** | **PASS** | `origin/development/module-3` -> `d6ab7af634cc2cf496837d5390caa0f2108a808a` (`109` files committed; excluded local artifacts untouched). |
| **Staging Promotion** | **PASS** | Fast-forward merge (`91e4961..d6ab7af`, non-force) pushed to `origin/staging` = `d6ab7af634cc2cf496837d5390caa0f2108a808a`. |
| **Dokploy Build & Deploy** | **PASS** | Deployment `saD0NuiEPTIwAGFiHSXTy` completed (`done` at `2026-11-25T23:41:42Z`); Vite built cleanly (`14.22s`). |
| **Deployed Server SHA** | **PASS** | `/etc/dokploy/compose/dentra-staging-cr3whh/code` `HEAD` = `d6ab7af634cc2cf496837d5390caa0f2108a808a`. |
| **Asset Sync (`app` vs `web`)** | **PASS** | `public/build/manifest.json` MD5 identical in `dentra_staging_app` and `dentra_staging_web`: `9abdae65252c2c5c13c2683b8f238aa6`. |

---

## 2. Pre-Deploy Data Delta, Backups & Migration Status

| Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| **Staging Delta Since Backup** | **PASS** | Checked at `2026-11-25 23:37:03 UTC`: `0` updated rows in `patients`, `appointments`, `patient_visits`, `invoices`, `payment_transactions`, `users` and `0` new storage files since `2026-11-25 23:16:00 UTC`. |
| **MySQL Encrypted Backup** | **PASS** | `/root/backups/dentra_staging_pre_p72_20261125_231650Z.sql.gz.age` (`152K`) & `~/dentra-staging-backups/` match SHA-256 `c2ce9b92abad14ec2148fb5b43aeae2c56ab2eca452323f2edc90ed13e604d8f`. |
| **Storage Encrypted Backup** | **PASS** | `/root/backups/dentra_staging_app_storage_pre_p72_20261125_231610Z.tar.gz.age` (`2.2M`, volume `dentra-staging-cr3whh_app_storage`) & `~/dentra-staging-backups/` match SHA-256 `c2cd9557a43b6353afa4812bb585459843129d14cc71104359c86db84971b91e`. |
| **Backup Key & Hygiene** | **PASS** | `0` plaintext dumps in `/root/backups/*pre_p72*`; `age` private key stored solely locally at `~/.config/age/keys.txt` (`chmod 600`). |
| **Migrations & Schema** | **PASS** | `0` new migrations in release; `php artisan migrate:status` -> `NO_PENDING_MIGRATIONS`. |

---

## 3. Container, Worker & Live HTTP Health Checks

| Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| **Containers** | **PASS** | All `6` running (`dentra_staging_app`, `dentra_staging_web`, `dentra_staging_mysql`, `dentra_staging_redis` healthy; `worker` & `scheduler` recreated and Up). MySQL & Redis volumes preserved (`Up 2 weeks`). |
| **Queue & Scheduler** | **PASS** | Worker linked storage cleanly; scheduler ran `clinic:evaluate-reminders` (`1s DONE`). |
| **Laravel Logs Post-Deploy** | **PASS** | `ZERO_POST_DEPLOY_ERRORS` since `2026-11-25 23:41` (`laravel.log`). |
| **`GET /up`** | **PASS** | `HTTP 200` |
| **`GET /api/v1/health`** | **PASS** | `HTTP 200` (`database: ok`, `migrations: ok`, `cache_queue: ok`) |
| **`GET /login`** | **PASS** | `HTTP 200` (`APP_ENV=staging`, `Debug Mode=OFF`) |
| **`/dev/session-login`** | **PASS** | `POST /dev/session-login` (with CSRF) -> **`HTTP 404`** (`GET` -> `405` because POST-only route; dev login helper hard-disabled). |

---

## 4. Live Authorization, Tenant, Branch & Entitlement Acceptance

| Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| **Reception RBAC (`staff.pro`)** | **PASS** | `/app/staff/dashboard` -> `200`; `/app/dcc` -> `403`; `/app/admin/{workforce,branches,exports}` -> `403`; `POST /app/billing/invoices/30/void` -> `403`. *(Note: `/app/admin` renders `Foundation/Index` with `isAdmin: false` cleanly.)* |
| **Doctor RBAC (`doctor.pro`)** | **PASS** | `/app/dcc` -> `200`; `/app/admin/{workforce,branches,exports}` -> `403`. |
| **Tenant Isolation** | **PASS** | `staff.pro` (`qa-pro-clinic`) requesting Clinic A patient `#104` -> `404`; `dr.rodriguez` on Starter context requesting Pro Encounter `#34` -> `404`. |
| **Branch Isolation (`qa-multibranch-clinic`)** | **PASS** | `doctor.makati` accessing Makati patient `#116` -> `200`; accessing Ortigas patient `#117` -> `403`. |
| **Starter & Expired Entitlements** | **PASS** | `admin.starter` (`/app/patients` `200`, `/app/dcc` `403`, `/app/billing` `403`); `admin.locked` (`POST /app/patients` -> `403`). |
| **Platform Super-Admin Live SSO** | **NOT TESTED** | Platform operator accounts use Central SSO out-of-band; covered in prior Gate 4 automated PHPUnit (`949/949`) and pre-release SSO checks, not re-logged interactively here. |

---

## 5. Live DCC & Reception Acceptance (`qa-pro-clinic`)

| Workflow Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| **Reception Calendar -> Shared Queue** | **PASS** | Created appointment (`Gabriel Mendoza`, `#CHART-PRO-001`, `Dr. Marcus Velasco`) on `/app/calendar`, checked in on `/app/staff/dashboard` (`Waiting 1`), reflected immediately on Doctor 1 `/app/dcc`. |
| **Doctor Call & Encounter Creation** | **PASS** | Doctor 1 called `DR42-20261126-001` (`Visit #34`), creating active chair encounter cleanly. |
| **Cross-Doctor Visibility & Assist** | **PASS** | Created open-time Appointment `#41` assigned to Doctor 1 (`dentist_user_id=42`), checked in Ticket `#26` (`DR42-20261126-002`); `Dr. Rodriguez` (`51`) saw `Gabriel Mendoza` on `/app/dcc` and called Ticket `#26` (`200`). DB confirmed **`Appointment #41.dentist_user_id = 42`** preserved and **`Visit #37.doctor_id = 42`, `treating_doctor_id = 51`**. |
| **Active Consultation Protection** | **PASS** | Doctor 1 (`42`) attempting `POST /app/queue/tickets/26/revert` on Doctor 2's (`51`) active chair ticket rejected with **`403 UNAUTHORIZED_CHAIR_ACTION`**. |
| **Closed Sunday Rule** | **PASS** | `POST /app/appointments` on Sunday `2026-11-29` rejected with **`409 BRANCH_CLOSED_ON_DAY`**. |

---

## 6. Live Clinical Workspace & Patient Records Acceptance

| Workflow Check | Result | Observed Evidence |
| :--- | :--- | :--- |
| **Workspace, Ledger, Odontogram & Notes** | **PASS** | Encounter `#34` loaded Odontogram SVG chart, quick-procedure template (`P82 Synthetic Prophylaxis` `₱500.00`), and `Clinical Notes & Files` tab. |
| **Independent Status & Historical Lock** | **PASS** | Completed Encounter `#34` with `₱0` collected; persisted as `COMPLETED` + `UNPAID` (`₱500.00`), rendered historical read-only banner + `+ New Standalone Activity` with action buttons locked. |
| **Standalone Activity from DCC** | **PASS** | Searched `Beatrice Alonzo` (`#CHART-PRO-002`) in `dcc-standalone-launcher` -> opened Standalone Encounter `Visit #36`. Staging MySQL verified `appointment_id = null` and `queue_ticket_id = null`. |

---

## 7. Live Billing, Receipt & Reconciliation Acceptance (`Patient #110`)

| Workflow Check | Exact Reconciled Live Amounts | Result |
| :--- | :--- | :--- |
| **Package Enrollment & Partial Installment** | Enrolled `P82 Synthetic Ortho Package` (`PKG #5`, contract `₱1,000.00`); collected `₱400.00` Cash (`INV-20261126-0001`, `PAID`, package remaining `₱600.00`). | **PASS** |
| **Combined Checkout (Service + Package)** | Receipt `PAY-20261126-0002`: allocated `₱300.00` to `INV-20261124-0001` (`₱2,200.00` -> paid `₱1,300.00`, bal `₱900.00`) + `₱200.00` to `PKG #5` (bal `₱400.00`); `Amount Paid Today: ₱500.00`. | **PASS** |
| **Receipt Reprint** | Opened `Receipt` on `INV-20261124-0001` modal: showed `SUBTOTAL ₱2,500.00`, `DISCOUNT -₱300.00`, `TOTAL DUE ₱2,200.00`, `AMOUNT PAID ₱1,300.00`, `PARTIAL`, `Linked Visit: #32`. | **PASS** |
| **Post-Completion Payment & Idempotency Replay** | Paid `₱100.00` on `INV-20261126-0003` (`ID #33`, Visit `#34`) via `/checkout` (`201`, `PAY-20261126-0004`). Replaying exact same `idempotency_key` returned **`422 Duplicate payment submission rejected`**. DB confirmed `INV #33` = `paid 100.00 / bal 400.00` and **`Visit #34` remained `status = completed`**. | **PASS** |

---

## 8. Responsive Browser Acceptance (Desktop `1440×900` & Mobile `390×844`)

All 11 screenshots captured live against `https://clinicstaging.xoftwarex.com` under `/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/p82-staging-acceptance/`:

| Viewport / Screen | Horizontal Overflow | Console Errors | Screenshot Artifact | Status |
| :--- | :--- | :--- | :--- | :--- |
| Desktop `1440×900` Login | `sw: 1425 <= iw: 1440` (`0px`) | `0` | `01-login-desktop.png` | **PASS** |
| Desktop Reception Dashboard | `0px` | `0` | `02-reception-dashboard-desktop.png` | **PASS** |
| Desktop Clinic Calendar | `0px` | `0` | `03-calendar-desktop.png` | **PASS** |
| Desktop Combined Checkout Receipt Modal | `0px` | `0` | `04-patient-billing-receipt-desktop.png` | **PASS** |
| Desktop Doctor Command Center (DCC) | `0px` | `0` | `05-dcc-desktop.png` | **PASS** |
| Desktop Clinical Workspace (Historical Lock & Badges) | `0px` | `0` | `06-clinical-workspace-desktop.png` | **PASS** |
| Desktop Standalone Encounter (`Visit #36`) | `0px` | `0` | `07-standalone-clinical-desktop.png` | **PASS** |
| Desktop Cross-Doctor DCC (`Dr. Rodriguez` Pro Tenant) | `0px` | `0` | `08-cross-doctor-dcc-desktop.png` | **PASS** |
| Mobile `390×844` DCC | `sw: 390 <= iw: 390` (`0px`) | `0` | `09-dcc-mobile-390.png` | **PASS** |
| Mobile `390×844` Clinical/Patient Workspace (`Visit #34`) | `sw: 390 <= iw: 390` (`0px`) | `0` | `10-patient-workspace-mobile-390.png` | **PASS** |
| Mobile `390×844` Calendar & Patient Directory | `sw: 390 <= iw: 390` (`0px`) | `0` | *(verified DOM metrics)* | **PASS** |
| Mobile `390×844` Admin Nav Drawer & Billing | `sw: 390 <= iw: 390` (`0px`) | `0` | `11-admin-nav-mobile-390.png` | **PASS** |

---

## 9. Known Limitations, Rollback Status & Final Decision

- **Non-Critical Limitations / Observations:**
  1. **Platform Super-Admin Live SSO (`NOT TESTED`):** Platform operator login uses Central Xoftware X OAuth2/PKCE + TOTP out-of-band; covered in Phase 7.2.3 automated suite (`949/949`), not exercised interactively in Phase 8.2.
  2. **UI/UX Visual Polish Notes (Non-Blocking for Next Phase):** On mobile `390×844`, the DCC floating `+` button sits near the bottom-right queue card border, and faint button background gradients appear in mobile admin/DCC pills — clean candidates for the upcoming **DENTRA UI/UX refinement phase** without changing any business logic.
  3. **Staging QA Test Lab Records:** `dentra:qa-fixtures` isolated tenants (`qa-pro-clinic`, `qa-starter-clinic`, etc.) remain cleanly isolated from existing QA Clinic A/B/C and can be removed anytime with `php artisan dentra:qa-fixtures --cleanup --force`.
- **Rollback Status:** **NOT NEEDED.** Encrypted Gate 3B backups (`SQL` + `dentra-staging-cr3whh_app_storage`) and rollback baseline `91e4961e410dc4adb951094e8484337cd9cb7f68` remain intact and untouched.
- **Final Release Classification:** **STAGING ACCEPTED WITH NON-CRITICAL LIMITATIONS** *(ready to proceed to the UI/UX refinement phase; production remains untouched).*
