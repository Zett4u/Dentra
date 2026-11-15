# WS1-019 — Final Clinic Owner & Admin Live Browser Acceptance Report

**Workstream:** WS1 — DENTRA V2  
**Task:** `WS1-019 — Enterprise Five-Role System (Role 2: Clinic Owner / Admin Operational Finalization)`  
**Staging Environment:** `https://clinicstaging.xoftwarex.com` (Dokploy VPS `187.124.139.188`)  
**Central Partner Environment:** `https://staging.xoftwarex.com` (read-only contract + synthetic QA Clinic A suspension test)  
**Local Repository & Branch:** `/home/zendrick/projects/Clinic` on `feat/ws1-019-clinic-admin-finalization`  
**Verified Code Commit:** `01923ff` (staging runtime commit `d9aae6c9`)  
**Verified Vite Bundle:** `assets/app-CjIOrXhN.js`, `assets/index-Wl8sXBhS.js`, `assets/app-DibQ3ErU.css`  
**Date:** `2026-11-15`  

---

## 1. Executive Summary

DENTRA V2's Clinic Owner & Admin workspace (`/app/admin` and its modular sub-routes) has completed full Gate 13 automated verification and Gate 12 live staging browser verification on synthetic clinic **DENTRA QA Clinic A** (Tenant `#3`) while keeping customer clinic **Zen** (Tenant `#6`) untouched.

Two live staging defects uncovered during initial browser acceptance were fixed cleanly, regression-tested, rebuilt, redeployed, and re-verified to 0 errors:
1. **Branch Deactivation HTTP 500 Fixed:** `FrontendFoundationController::updateBranch()` referenced `QueueTicket::withoutGlobalScopes()` at line 1027 without `use App\Models\QueueTicket;`, causing a `500` when deactivating a secondary branch. Added the import and regression test `test_branch_deactivation_succeeds_for_empty_secondary_branch` (`200 OK` on secondary empty branch deactivation; `422` guard preserved when deactivating the sole active branch).
2. **Branding Logo Preview CSP Compliance Fixed:** `resources/js/Pages/Admin/Preferences.tsx` previously called `URL.createObjectURL(file)`, violating staging CSP `img-src 'self' data:`. Replaced with `FileReader.readAsDataURL(file)` so previews use `data:` URLs with zero CSP console errors.

**Human Sign-Off Gate:** Technical verification is complete on staging (`status: review` in Obsidian); progression to Phase 3 (Doctor Command Center) and Phase 4 (Receptionist) remains gated on Clinic Owner human acceptance sign-off.

---

## 2. Gate 13 — Automated Verification (Post-Fix)

All checks ran cleanly on commit `01923ff`:
- **TypeScript (`tsc --noEmit`):** Exit `0` (0 errors).
- **Vitest (`vitest run`, standalone sequential run):** `9` test files passed, `58/58` tests passed (includes `AdminDashboard.test.tsx`, `FrontendFoundation.test.tsx`, `AppointmentCalendar.test.tsx`, `ProcedureCatalogAndDccModalParity.test.tsx`, `InvoiceShow.test.tsx`, and 4 companion suites; an earlier run timed out on 1 unrelated test while running concurrently with Docker PHPUnit CPU load, then passed cleanly 58/58 with zero code changes).
- **Vite Production Build (`vite build`):** `905` modules transformed -> `public/build/manifest.json` (`assets/app-CjIOrXhN.js`, `assets/app-DibQ3ErU.css`).
- **PHPUnit (Sequential inside `dentra-web`):**
  - `tests/Feature/Admin/ClinicOnboardingAndBrandingTest.php` + `tests/Feature/Admin/ClinicAdminModularDashboardTest.php`: **20 passed (526 assertions)**.
  - `tests/Feature/Subscription/RealtimeSubscriptionSyncTest.php` + `tests/Feature/Webhook/SatelliteEd25519WebhookTest.php` + `tests/Feature/Security/WebhookSecurityTest.php`: **29 passed (109 assertions)**.

---

## 3. Gate 12 — Live Staging Browser Acceptance (Journeys A–F)

Executed in headless Chromium (`flexzone-chromium:test`) against live staging `https://clinicstaging.xoftwarex.com` using QA vault identities for **DENTRA QA Clinic A** (Tenant `#3`, Central Org `#9` UUID `f71680b9-fa6a-4781-8261-25961b332203`, Subscription `#4` UUID `e0ed192c-d4c1-41ec-a185-f08098eb9264`). Note: for multi-journey browser execution on QA Clinic A, temporary elevation of test user `#15` (`TenantMembership #13`) was used during testing and restored to `admin` immediately afterward.

| Journey | Scope Verified Live on Staging | Observed Result |
|---|---|---|
| **SSO & Dashboard** | Central OIDC + TOTP login → `/app/admin` | **PASS** — Rendered header `Seats 4/25 · v7 · Exp Dec 7, 2026`, breadcrumb pill `Plan: PRO • Seats: 4/25 • v7`, collapsible 7-step onboarding wizard, scoped KPIs, and activity log |
| **Journey A** | `/app/admin/preferences`: clinical preferences save, SVG upload rejection, valid PNG branding upload, logo deletion | **PASS** — Preferences save `200`, spoofed/SVG upload rejected `422`, PNG upload `200` (with CSP-clean `data:` preview), logo delete `200`, `0` CSP console errors |
| **Journey B** | `/app/admin/branches`: edit Branch `#4`, create temp Branch `#13`, switch context (`#4` → `#13` → `#4`), deactivate empty Branch `#13`, probe sole-branch deactivation | **PASS** — Edit `200`, Create `200` (`id=13`), Switch `200`/`200`, Deactivate temp empty branch `200`, Deactivate sole active branch blocked `422` |
| **Journey C** | `/app/admin/staff`, `/doctors`, `/schedules`: pagination footer (`staff-pagination`), team invite create/revoke, doctor revoke → reject w/ reason → availability `422` probe → re-verify → schedule save (`lunch 12:00-13:00`, Sun off, `60m` slots, `leave_dates: 2026-11-25`) | **PASS** — Invite `201`/revoke `200`, reject `200` showing `Rejected` + reason `"PRC certificate copy needs clearer expiry watermark"`, rejected slot probe `422 DENTIST_NOT_VERIFIED`, re-verify `200` (`Verified (Admin Review)`), schedule save `200` |
| **Journey D** | Receptionist SSO → `/app/reception` & `GET /app/calendar/slots` against configured Monday, Sunday, and Leave date | **PASS** — `/app/reception` `200` showing `Dr. Jose Rizal A` as `Available`; Mon `2026-11-16` returned `12` slots (`09:00:00` present, `12:00:00` excluded); Sun `2026-11-22` returned `0` slots (`reason: off_duty`); Wed `2026-11-25` returned `0` slots (`reason: on_leave`) |
| **Journey E** | Clinical vs Administrative authority boundary (`/app/dcc`) | **PASS** — Verified Doctor accessed `/app/dcc` (`200 OK`); non-doctor Clinic Owner blocked with `403` |
| **Journey F** | Central `SubscriptionOverrideService::applyAdjustment` (`suspend` → UI read-only/blocked write → `resume` → UI restored) | **PASS** — Suspend (`v11` → `v12`) propagated in ~1–2s, `/app/admin` & `/app/admin/staff` rendered `admin-readonly-banner`, `btn-invite-team-member` hidden, `POST /app/foundation/invitations` blocked `403 SUBSCRIPTION_EXPIRED_READ_ONLY`. Resume (`v12` → `v13`) cleared banners and restored `btn-invite-team-member` |
| **Responsive UI** | Tablet (`1024x768`) & Mobile (`390x844`) layout & horizontal overflow audit | **PASS** — `noOverflow === true` on Dashboard & Schedules (Tablet) and Dashboard & Staff (Mobile); `0` page errors, `0` 5xx, `0` unexpected console errors |

---

## 4. Visual Evidence (`storage/app/screenshots/`)

13 screenshots captured and visually inspected:
- Desktop (`1440x900`): `ws1-019-admin-dashboard-desktop.png`, `ws1-019-admin-preferences-desktop.png`, `ws1-019-admin-branches-desktop.png`, `ws1-019-admin-staff-desktop.png`, `ws1-019-admin-doctors-desktop.png`, `ws1-019-admin-schedules-desktop.png`, `ws1-019-reception-desktop.png`, `ws1-019-desktop-readonly-suspended.png`, `ws1-019-desktop-resumed-active.png`
- Tablet (`1024x768`): `ws1-019-admin-dashboard-tablet.png`, `ws1-019-admin-schedules-tablet.png`
- Mobile (`390x844`): `ws1-019-admin-dashboard-mobile.png`, `ws1-019-admin-staff-mobile.png`

---

## 5. Customer Clinic & Staging State Hygiene

- **Zen (Customer Clinic — Tenant `#6`, Central Org `#15` `99f1e287-7898-4941-9782-d9e66ca1a245`, Sub `#14`):** Untouched before and after verification (`plan_code: clinic-pro`, `status: active`, `subscription_version: 1`, `expires_at: 2026-12-29T08:54:27+00:00`, `max_users: 25`, `max_doctors: 10`, `max_branches: 5`).
- **DENTRA QA Clinic A (Tenant `#3`) Clean Restore:** Deleted temporary Branch `#13` + its `BranchMembership`, reset `DentistProfile #5` `leave_dates = null` (`verification_status = verified`), restored `TenantMembership #13` (`user_id = 15`) to `role = admin` / `staff_category = admin`, and removed all temporary Playwright session/runner scratch files (`scratch/owner_state.json`, `scratch/stage1_report.json`, `scratch/ws1_019_staging_acceptance.mjs`, `scratch/ws1_019_journey_f.mjs`).
- **Pre-Deploy Staging MySQL Backup:** `/root/backups/dentra_staging_pre_ws1_019_20261115_034718.sql.gz` (84K) on Dokploy VPS.
- **Known Staging Latency Note:** Cross-system Central subscription override webhooks propagate asynchronously to DENTRA staging in ~1–2 seconds (consistent with WS1-020's ~2.2s staging delivery baseline) rather than instantaneously within 0ms.
