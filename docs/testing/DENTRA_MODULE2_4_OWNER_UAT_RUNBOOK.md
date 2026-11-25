# DENTRA V2 — Module 2.4 Owner UAT Runbook (Post-Staging Deploy)

**Document ID:** `docs/testing/DENTRA_MODULE2_4_OWNER_UAT_RUNBOOK.md`
**Phase:** Module 2.4 — Phase K (Authorized Staging Acceptance Runbook)
**Date:** `2026-11-25`
**Execution Status:** **`NOT EXECUTED — AWAITS EXPLICIT PUSH, DEPLOYMENT, AND BLK-STG-02..05 RESOLUTION`**

---

## 1. Pre-UAT Mandatory Gate Checklist (Stop if Any Item Fails)

1. Project Owner explicitly approves pushing local commits (`ea78045`, `88cc623`, `65bea93` + reviewed Module 2.4 `InvoiceShow.tsx`/test/docs) to `origin/staging`.
2. **`BLK-STG-02` Resolved:** Fresh pre-deploy `dentra_staging` `mysqldump` + `app_storage` tarball + SHA-256 checksums + verified scratch restore completed.
3. **`BLK-STG-04` Resolved:** Live Dokploy env confirmed (`APP_ENV=staging`, `APP_DEBUG=false`, `TRUSTED_PROXIES`, `LOG_STACK=daily`, HTTPS valid, `POST /dev/session-login` returns `404`).
4. **`BLK-STG-03` Resolved:** `QA-CLINIC-A` (Pro Active), `QA-CLINIC-B` (Pro Expired Read-Only), and `QA-CLINIC-C` (Starter Active) subscription states confirmed in staging + Central `staging.xoftwarex.com`.
5. **`BLK-STG-05` Applied:** `LOG_STACK=daily` (`LOG_DAILY_DAYS=14`), worker/scheduler health checked, `/api/health` returning `200 OK`.

---

## 2. Viewports, Roles & Commercial States Matrix

Execute spot checks and UAT journeys using synthetic staging test data across:
- **6 Viewports:** `360x800` (Mobile SM), `390x844` (Mobile MD), `430x932` (Mobile LG), `768x1024` (Tablet Portrait), `1024x768` (Tablet Landscape), `1440x900` (Desktop) — `0` horizontal overflow (`scrollWidth <= clientWidth`), `0` console/500 errors.
- **Roles:** `org_owner`, `admin`, `doctor` (`verified` vs `unverified` vs `revoked`), `staff` / `receptionist`, `patient`.
- **States:** `Active Pro` (`QA-CLINIC-A`), `Expired Pro Read-Only` (`QA-CLINIC-B`), `Starter` (`QA-CLINIC-C`), Unpaid / Trial / Cancelled / Suspended.

---

## 3. End-to-End Owner UAT Scenarios (Modules 1–2 + All 9 Legacy Workflows)

| Step | Domain / Workflow (`PAR-*`) | Steps to Execute on `clinicstaging.xoftwarex.com` | Expected Pass Result |
|---|---|---|---|
| **UAT-01** | **OIDC Login, Context & Logout (Module 1 & 2)** | Sign in via Xoftware X SSO as `QA-CLINIC-A` owner; switch branch & tenant; reload page; test mobile Account Menu (`360px`..`1440px`); click canonical Log Out. | PKCE succeeds; context persists across reload; wrong-tenant URLs return `403`/`404`; POST logout invalidates session to `/login`. |
| **UAT-02** | **Workforce, Dentist Verification & All-in-One Mode** | In `Workforce` (`5` tabs single-row check), inspect verified/unverified/revoked dentists (`Missing PRC` / expired date handling); block unverified doctor at `/app/dcc` (`403`), verify doctor -> unlocks DCC; toggle `solo_practice` vs `team_based`. | Tabs fit cleanly; verification gate blocks/unlocks DCC immediately; audit trail recorded. |
| **UAT-03** | **WF1: Clinic Profile, Branch, Doctors & Services** | Update clinic branding/timezone (`Asia/Manila`), create/edit a service catalog fee item (`PAR-27`). | Updates persist; DIC quick-add reflects catalog changes without breaking existing invoices. |
| **UAT-04** | **WF2 & WF4: Patient Directory, Registration & 7-Tab Record (`PAR-01`..`07`)** | Register a synthetic patient (check duplicate warning & chart number `YYYY-NNNNN`), assign/transfer doctor, inspect 7 tabs (`Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents`, `Timeline`), update medical alerts. | Record persists encrypted; doctor self-assign rule enforced; `0` PII in URLs/logs. |
| **UAT-05** | **WF3: Appointment Calendar & Self-Confirmation (`PAR-08`..`11`)** | Create fixed 1-hour & open-time appointments (`Month`/`Week`/`Day`/`Agenda`), test slot conflict rejection, send confirmation email link & confirm via public token. | Overlap returns conflict error; token confirms once and cannot replay. |
| **UAT-06** | **WF5: Reception Check-In, Walk-In Slip & Zero-PHI Display (`PAR-12`..`15`)** | Check in scheduled patient; create walk-in ticket & open 80mm thermal slip; open `/display/{tenant}/{branch}` public TV screen. | Sequential queue ticket printed cleanly; Public Display exposes **Zero PHI** (ticket & doctor/room only). |
| **UAT-07** | **WF6: DCC & Clinical Workspace (`PAR-15`..`21`)** | Verified dentist clicks Next Patient -> Workspace: test 4 SOAP Quick Tags & lock/amendment, FDI Adult/Pediatric Odontogram, Digital Index Card (`11` cols) + staff payment-only block, upload attachment (max 5 cap), complete visit with **payment checkboxes unchecked**. | Unchecked completion leaves invoice `unpaid` (`₱0.00` paid, `show_receipt = false`), releases chair, records follow-up decision. |
| **UAT-08** | **WF7: Clinic Packages, Installments, POS Billing & BIR Invoice Show (`PAR-22`..`25`)** | Enroll patient in package, post partial installment payment -> open `/app/billing/invoices/{id}` (`InvoiceShow.tsx`), verify `Total Billed`, `Total Paid`, `Balance Due`, BIR Print Preview, remaining payment, and Admin-only Void/Refund restoration. | `InvoiceShow` displays accurate peso figures & status badge across mobile/desktop; staff cannot void; void restores package balance. |
| **UAT-09** | **WF8: Follow-Up Center (`6` Tabs) & Availability Portal (`PAR-26`)** | Review `All`, `Pending`, `Confirmed`, `Inactive / Missed`, `With Balance`, `Ready to Schedule`; test bulk resend cooldown and patient availability link. | All 6 queues accurate; cooldown & doctor scoping enforced; availability portal schedules follow-up. |
| **UAT-10** | **WF9 & Commercial Gates (`QA-CLINIC-B` Expired / `QA-CLINIC-C` Starter)** | Log in as `QA-CLINIC-B` (Expired Pro): verify read/export works while clinical/billing/appointment writes fail (`403 READ_ONLY_MODE`). Log in as `QA-CLINIC-C` (Starter): verify EMR & Billing blocked (`403 PLAN_UPGRADE_REQUIRED`). | Entitlement barriers enforced identically in UI and API/database. |
