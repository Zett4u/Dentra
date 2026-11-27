# DENTRA V2 — Stabilization Roadmap & Priority Execution

**Branch:** `development/module-3`  
**Base Commit:** `d6ab7af634cc2cf496837d5390caa0f2108a808a`  
**Deployment Status:** Staging Promotion Authorized for Review (`0` unauthorized deploys, `0` unapproved commits/pushes)  
**Last Updated:** 2026-11-27

| Priority | Workstream | Status | Key Deliverables |
| :--- | :--- | :--- | :--- |
| **P0** | Role-Based & Team-Based Access Control | **VERIFIED** | Permission Matrix (`DENTRA_V2_PERMISSION_MATRIX.md`), fixes for `DEF-P0-01..07`, `P0RoleAndTeamAuthorizationTest`, independent security review signed off |
| **P1** | Patient Records Integrity | **VERIFIED** | `Workspace.tsx` 7-tab & read-only alignment, duplicate candidate hash & `EditPatientDrawer` fixes, synthetic shell boundary, archival/soft-delete & clinical document delete guards |
| **P2** | DCC & Clinical Records Stability | **VERIFIED** | FDI canonical surface mapping & DB-safe storage, completed visit / archived patient guards, locked `ClinicalNote` amendment init, ledger status downgrade audit guard, solo-practice queue practitioner checks |
| **P3** | Billing & Financial Integrity | **VERIFIED** | Package payment `idempotency_key` enforcement, strict cent overpayment guard, `PatientVisit` POS payment/void sync, package-only vs clinical invoice void isolation |
| **P4** | Cross-Module Integration & Regression | **VERIFIED** | Full PHPUnit backend suites, static analysis (`tsc --noEmit`), Vitest suites, Vite production build |
| **P5** | Clinical Workspace & Queue Parity | **VERIFIED** | Toolbar standardization, appointment quick views, mobile bottom navigation, queue chair releases |
| **P6** | Patient Workspace, DIC & Billing Sync | **VERIFIED** | Patient DIC 7-tab navigation, package downpayment accounting, completed visit billing synchronizations |
| **P7** | Clinical Lifecycle & Checkout Allocation | **VERIFIED** | End-to-end clinical encounter completion, target procedure partial payment allocation, BIR official receipt generation |
| **P8** | Staging Release Readiness & Safety | **VERIFIED** | Database backup readiness audit, zero-data-loss rollback procedure, fail-closed tenant boundary inspection |
| **P9** | Workforce Consolidation & Schedules | **VERIFIED** | Unified workforce management, branch operational schedules, dentist availability resolution |
| **FINAL**| **DCC & DIC Stabilization & Acceptance** | **VERIFIED (PASS)** | Live Playwright E2E execution with video recording, permanent non-rollback MySQL persistence, DEF-DCC-01..08 resolved |
