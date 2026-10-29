# S1-05 — Scope Definition: Frontend Foundation and Patient Registry UI Readiness

## 1. Mission Statement

Establish a production-grade, accessible, strongly-typed frontend foundation in **DENTRA V2** (`Laravel 12.70.2` + `Inertia.js v2` + `React 19` + `TypeScript` + `Tailwind CSS v4` + `Vite 7`) and deliver a reusable enterprise dental Design System plus a synthetic **S1-06 Patient Registry UI Shell** so S1-06 Patient Registry backend/frontend integration can proceed immediately without architectural ambiguity.

## 2. In-Scope Deliverables

1. **Source & Branch Hygiene:**
   - Verified clean starting baseline on `sprint0/audit-and-foundation` (`cbab5b2`, `210` tests, `963` assertions, `0` advisories).
   - Created sanitized pre-implementation Git bundle (`/home/zendrick/.gemini/antigravity/brain/6370f918-e7fb-476e-aa60-6c570e76242f/scratch/pre-s1-05-20261029.bundle`, mode `0600`).
   - Created dedicated feature branch `feature/s1-05-frontend-foundation`.
2. **Inertia.js v2 + React 19 + TypeScript (Strict) Compatibility Proof of Concept:**
   - Installed `inertiajs/inertia-laravel` (`v2.0.28`) and `@inertiajs/react` (`2.3.29`), `react` (`19.3.1`), `react-dom` (`19.3.1`), `typescript` (`5.9.3`), `@vitejs/plugin-react` (`5.2.0`), `eslint` (`9.39.5`), `vitest` (`5.0.5`), and `@playwright/test` (`1.64.1`).
   - Committed reproducible `package-lock.json` and `composer.lock` with `0` Composer advisories and `0` npm vulnerabilities.
   - Implemented `HandleInertiaRequests` middleware sharing strictly non-PHI operational context (`auth`, `tenant`, `branch`, `capabilities`, `navigation`) via lazy closures evaluated after `ResolveTenantContext` and `ResolveBranchContext`.
   - Implemented non-clinical proof-of-concept route `GET /app/foundation` (`Foundation/Index.tsx`).
3. **Enterprise Dental Design System Primitives (`resources/js/Components/ui/`):**
   - `AppShellLayout.tsx`, `PageHeader.tsx`, `Button.tsx`, `InputField.tsx` (`InputField` & `SelectField`), `SearchInput.tsx`, `DataTable.tsx`, `Drawer.tsx`, and `StateFeedback.tsx` (`AlertBanner`, `EmptyStateCard`, `ErrorStateCard`, `LoadingSkeletonTable`).
4. **S1-06 Patient Registry UI Shell (`GET /app/patients-shell` $\rightarrow$ `Patients/RegistryShell.tsx`):**
   - Strictly synthetic, non-persistent UI shell (`SYNTH-2026-*` records) demonstrating search bar, masked contact list, capability-gated `+ Register New Patient` button, Registration slide-over drawer with `POTENTIAL_DUPLICATE_PATIENT` warning override workflow, Patient Profile slide-over drawer with capability-gated RA 10173 SPI allergy/medical alert banner, and interactive Normal/Loading/Empty/Error state toggles.

## 3. Out-of-Scope Boundaries

- **No Production Patient APIs or Persistence in S1-05:** Production `POST /api/v1/patients` and database persistence are scoped to **S1-06.1**.
- **Read-Only Legacy & External Repositories:** `/home/zendrick/projects/ProjectClinic - Copy` (Legacy V1) and `/home/zendrick/projects/Xoftware_X` remain strictly untouched.
- **No Unapproved Third-Party Component Libraries:** All UI primitives are built natively with React 19 + Tailwind CSS v4.
