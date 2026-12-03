# 01 — UI Refinement Scope & Objectives

**Phase:** Post-Phase-10D UI Refinement & Acceptance  
**Repository:** `/home/zendrick/projects/Clinic`  
**Staging Baseline Commit (Unmodified Live Deployment):** `3b25e4c852bfdc34315c8a037743666b1ee2f5ca` (`origin/staging`)  
**Scope:** Clinic / DENTRA Web UI & supporting Inertia props only (`WS1`)

---

## 1. Boundary & Safety Guarantees

- **Zero Phase 10D Data Mutations:** Live `dentra_staging` (`tenant 27`, `branch 29`), Phase 10D reconciliation artifacts (`docs/migrations/dominguez-dental/phase-10/45–54`), and Obsidian sign-off notes remain untouched.
- **No Unapproved Deployments or Git Mutations:** Zero Git commits, pushes, Dokploy deployments, database migrations, Legacy V1 edits, or WS2 edits were executed.
- **Role-Based Security Invariant:** Xoftware X Organization Subscription metadata is strictly scoped to clinic owners/admins (`org_owner`, `admin`) and never leaked to clinical or reception roles or branch-only admins.
- **Non-PHI Visual Verification:** All browser verification runs and screenshots used synthetic local development fixtures (`clinic_v2_testing`, `Tenant #1`) rather than Dominguez Dental staging records.

---

## 2. Targeted Work Packages

| Work Package | Target Route & Component | Summary of Refinement |
| --- | --- | --- |
| **Task A1** | `/app/billing` (`resources/js/Pages/Billing/Index.tsx`, `app/Http/Controllers/Web/BillingInvoiceController.php`) | Wire previously ignored `packageSummary` prop into the Packages KPI card (`Active Package Balance` + active plan count + voided count) |
| **Task A2** | `/app/billing` (`BillingInvoiceController.php`, `OrganizationSubscriptionPanel.tsx`, `Billing/Index.tsx`) | Integrate genuine Organization Subscription overview, effective/expiry dates, entitlement seat quotas, and Xoftware X Central Billing separation notice for `org_owner` / `admin` |
| **Task B** | `/app/dcc` (`resources/js/lib/formatPatientName.ts`, `DoctorCommandCenterController.php`, `DCC/CommandCenter.tsx`) | Add tested `formatDccPatientName` (`LAST NAME, F.`) and `formatDccTypeTime` (`TYPE · TIME`), merge `Type` + `Time` into 4 columns, and rebalance desktop grid from `7/5` to `8/4` (`lg:col-span-8` / `lg:col-span-4`) |
| **Task C** | `/app/admin/staff` (`resources/js/Pages/Admin/Staff.tsx`) | Compact directory table density (`density="compact"`), concise headers (`Role`, `Branch`), compact `Local`/`SSO` badges with tooltips, email truncation, and `+N more` multi-branch overflow chips |

---

## 3. Deliverable Index

1. `01-UI-REFINEMENT-SCOPE.md` — Scope, safety boundaries, and task matrix (this document).
2. `02-BILLING-PACKAGES-KPI-FIX.md` — Root cause and resolution for `PACKAGES` Active Balance KPI.
3. `03-BILLING-SUBSCRIPTION-INTEGRATION.md` — Xoftware X SaaS Subscription integration, data sourcing, and role gating.
4. `04-DCC-APPOINTMENTS-REDESIGN.md` — DCC privacy name formatting, unified `TYPE · TIME` column, and `8/4` desktop grid balance.
5. `05-STAFF-DIRECTORY-REDESIGN.md` — Staff directory table density, responsive columns, and multi-branch overflow handling.
6. `06-RESPONSIVE-BROWSER-VERIFICATION.md` — Multi-viewport Playwright checks (`1440x900`, `1366x768`, `768x1024`, `390x844`) and screenshot catalog.
7. `07-REGRESSION-TESTS-AND-BUILD.md` — Observed PHPUnit, Vitest, TypeScript, and Vite production build results.
8. `08-FINAL-UI-ACCEPTANCE.md` — Final acceptance summary, changed files inventory, and staging deployment readiness.
