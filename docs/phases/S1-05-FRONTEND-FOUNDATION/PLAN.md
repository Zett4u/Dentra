# S1-05 — Execution Plan: Frontend Foundation and Patient Registry UI Readiness

## Phase 1: Baseline Verification & Sanitized Checkpoint
1. Verify `sprint0/audit-and-foundation` is at `cbab5b2` with a clean working tree.
2. Create pre-S1-05 recovery bundle `pre-s1-05-20261029.bundle` (`0600`) in scratch storage.
3. Create and switch to `feature/s1-05-frontend-foundation`.

## Phase 2: Dependency Installation & Lockfile Verification
1. Install `inertiajs/inertia-laravel:^2.0` (`v2.0.28`) via Composer and verify `composer audit` (`0` advisories).
2. Install `react@^19.0.0`, `react-dom@^19.0.0`, `@inertiajs/react@^2.0.0`, `typescript`, `@vitejs/plugin-react@^5.0.0`, `eslint`, `vitest@^5.0.5`, `@testing-library/react`, `jsdom`, and `@playwright/test`.
3. Verify `npm ci` and `npm audit` (`0` vulnerabilities).

## Phase 3: Backend Inertia Bridge & Security Middleware
1. Create `resources/views/app.blade.php` root template.
2. Implement `app/Http/Middleware/HandleInertiaRequests.php` with lazy closure evaluation after `ResolveTenantContext` and `ResolveBranchContext`, returning `null` for unauthenticated requests and enforcing `Cache-Control: no-store, no-cache, must-revalidate, private` on authenticated responses.
3. Implement `app/Http/Controllers/Web/FrontendFoundationController.php` serving:
   - `GET /login` (`Auth/LoginNotice`)
   - `GET /app/foundation` (`Foundation/Index`)
   - `GET /app/patients-shell` (`Patients/RegistryShell`, gated on `patients.list` and `patients.view`)
   - `POST /dev/session-login` (strictly restricted to `local`/`testing` when `app.debug === true`; returns `404` otherwise).

## Phase 4: Design System Primitives & S1-06 Patient Registry UI Shell
1. Build reusable primitives in `resources/js/Components/ui/`.
2. Build `resources/js/Pages/Foundation/Index.tsx` and `resources/js/Pages/Patients/RegistryShell.tsx`.

## Phase 5: Multi-Layer Verification & Documentation Gate
1. Execute `npm ci`, `npm run typecheck`, `npm run lint`, `npm run test` (Vitest), `npm run build`, and `npm audit`.
2. Execute full PHPUnit regression (`217` tests), `composer audit`, `php artisan route:list`, and Laravel Pint on changed PHP files.
3. Execute Playwright headless Chromium smoke test against the live running application and capture full-page browser screenshots.
4. Publish the 10-file `docs/phases/S1-05-FRONTEND-FOUNDATION/` gate package, update `ADR-002-FRONTEND-ARCHITECTURE.md` to `ADOPTED`, and commit on `feature/s1-05-frontend-foundation`.
