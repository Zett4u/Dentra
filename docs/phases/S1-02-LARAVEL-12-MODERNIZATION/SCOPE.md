# S1-02 SCOPE: Laravel 12 Security Modernization

**Document ID:** PHASE-S1-02-SCOPE  
**Date:** 2026-10-28  
**Status:** IMPLEMENTED & VERIFIED  
**Working Repository:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Target Branch:** `modernization/laravel-12`  
**Base Commit:** `9cbc858` (branch `sprint0/audit-and-foundation`)  

---

## 1. Executive Summary & Objective

The primary objective of Sprint 1 Ticket **S1-02** is the bounded security modernization of the DENTRA V2 framework:
1. Upgrade `laravel/framework` from `11.57.0` to a current patched Laravel 12 release (`v12.70.2`, satisfying `>= 12.69.0 < 13.0.0`).
2. Remediate all five (5) active security advisories identified during `composer audit` without altering approved business logic.
3. Validate that real application exposure to legacy TokenGuard vulnerabilities is non-existent (`TokenGuard` driver is not configured; `session` and `sanctum` drivers are used).
4. Run all regression tests against an explicitly disposable MySQL 8.4 instance using dedicated non-root credentials under active test database safety guard protections.
5. Preserve database migrations (all 33 existing migrations execute cleanly), avoid full application refactoring, avoid introducing React/Inertia (deferred to subsequent sprints), and avoid modifying OIDC or subscription architecture.

---

## 2. In Scope vs. Out of Scope

| In Scope | Out of Scope |
|---|---|
| Updating `composer.json` constraint for `laravel/framework` to `^12.69.0` | Upgrading to Laravel 13 (explicitly deferred to future milestone) |
| Updating `composer.lock` with minimal transitive dependency changes | Modifying read-only reference repositories (`ProjectClinic - Copy`, `Xoftware_X`) |
| Resolving 5 framework security advisories in `composer audit` | Introducing React 19, Inertia.js, or frontend bundle tooling changes |
| Hardening `tests/Feature/Patient/concurrent_chart_worker.php` with live PDO verification | Altering Xoftware X OIDC identity contracts or subscription logic |
| Testing against disposable MySQL 8.4 container with dedicated non-root user (`dentra_tester`) | Premature implementation of S1-03 5-role capabilities |
| Capturing 100% test reproducibility (176 passed, 0 failures, 731 assertions) | Changing production databases, production configurations, or live deployments |
| Documenting 74 Pint formatting issues without mass reformatting unrelated code | Performing unapproved business logic rewrites or schema migrations |

---

## 3. Strict Preconditions & Preservation Gates

1. **Source Preservation Checkpoint:**
   - Git bundle checkpoint: `~/.gemini/antigravity-ide/brain/5958595e-550b-406c-8834-5db8099300f4/scratch/pre-s1-02-20261028-094216.bundle`
   - Working tree tarball: `~/.gemini/antigravity-ide/brain/5958595e-550b-406c-8834-5db8099300f4/scratch/pre-s1-02-worktree-20261028-094216.tgz`
2. **Isolated Branching:**
   - Dedicated branch: `modernization/laravel-12` established from verified S1-01.1 commit `9cbc858`.
3. **Reference Repository Immutability:**
   - Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy` @ `411c5bf`) verified clean and untouched.
   - Xoftware X (`/home/zendrick/projects/Xoftware_X` @ `c9b6201`) verified clean and untouched.
4. **Database Safety Assurance:**
   - Host positive allowlist (`127.0.0.1`, `localhost`, `::1`, `mysql`, `dentra-s0-mysql`).
   - Designated database suffix enforcement (`_testing` or `_test`).
   - Disallowed administrative users (`prod`, `clinic_admin`, `master`, `admin`, `db_owner`).
   - Live over-the-wire PDO verification (`SELECT DATABASE()`, `CURRENT_USER()`).
