# DENTRA — FIRST-RUN KICKOFF PROMPT FOR ANTIGRAVITY

You are now responsible for **Sprint 0: Repository Audit, Stack Decision, Safe Setup, and Development Foundation** for DENTRA.

Read the project-root `AGENTS.md` and follow it as persistent workspace rules. Use the existing repository as the primary evidence for current implementation. Treat the October 2026 DENTRA capstone paper and the proposed 12-month master plan as requirements and planning references, not proof of completed code.

**User direction:** We are willing to modernize or change the current technology stack **now**, if that genuinely improves security, compatibility, maintainability or delivery of our one-year capstone. We do NOT authorize an unexplained rewrite, destructive database migrations, deleting Docker volumes, changing production secrets, or unreviewed deployment. We prefer an in-place upgrade of Laravel/React and existing infrastructure when evidence supports it.

## Tasks — work in this order

### Phase A: Establish safe baseline
1. Print project root, `git status`, branch and recent commits; identify untracked and modified files. Do not discard any change.
2. Identify directories and technology stack: backend, frontend, shared packages, migrations, containers, Nginx, queues, APIs, CI and test suites.
3. Read `composer.json`, `composer.lock`, `package.json`, lockfile, container manifests and `.env.example` without printing secrets. Verify *actual* installed/runtime versions where possible.
4. Execute existing, non-destructive tests, type-checks, lint and builds, accurately recording all failures and missing commands; use an isolated test environment where needed.
5. Map current routes/screens/services/database tables to DENTRA's six modules and report: IMPLEMENTED, PARTIAL, MISSING, or UNVERIFIED, with file evidence.

### Phase B: Decide whether to modernize
6. Compare current versions and package support to a candidate supported stack: Laravel 13 with a compatible supported PHP 8.3+ runtime; React 19 with compatible TypeScript/Vite/Tailwind; supported Node LTS; MySQL 8.4 LTS; Redis; Docker/Nginx. Do not assume these exact versions are already installed, and do not force them when incompatible.
7. Analyze dependency conflicts, breaking changes, deprecated packages, security findings, operational cost, rollbacks and test coverage.
8. Produce `docs/architecture/STACK_AUDIT.md`, `docs/architecture/ADR-001-STACK-DECISION.md`, and a proposed `docs/architecture/UPGRADE_PLAN.md` with exact staged commands, safety gates, backups, rollback and test plan.
9. If it is clearly safe to update development tooling, lint configuration, docs, or other low-risk dependencies on a dedicated branch, proceed and prove regressions remain stable. For major runtime/framework changes, schema/database migration or breaking compatibility, stop after presenting the specific recommendation and await authorization.

### Phase C: Architecture and clinical/nonclinical boundaries
10. Draft a compact map of Laravel modules, React routes/components, auth, MySQL, Redis and Docker dataflows. Keep the app modular monolith unless a justified ADR says otherwise.
11. Identify existing role/patient ownership gaps and document a permission matrix for System Admin, Clinic Admin, Dentist, Reception/Billing Personnel, and Patient.
12. Define minimal additions for AI Smile Studio: educational procedure catalog, AI gateway/provider adapter, photo-based browser renderer, consultation request/handoff, and dentist reviews. Do not start diagnosis features or AI X-ray interpretation.
13. Propose privacy notices, retention/deletion controls, media storage and AI-provider constraints; do not upload real dental images or patient records to any model.
14. Write a 14-day prioritized Sprint 0 backlog, with ticket IDs, dependencies, testable acceptance criteria, risk and owners (owner can be TBD).

### Phase D: Quality and handoff
15. Prepare a baseline test report with commands, results, blockers, and recommended CI checks.
16. Summarize which tasks are safe to implement automatically now and which require adviser, dentist, clinic privacy owner or developer approval.
17. Execute only the approved or clearly low-risk setup changes, one task at a time, on a branch. Show diffs and test evidence. Preserve all existing user work.

## Required final response format

1. **Current repository facts** with cited relative file paths.
2. **Current stack vs candidate stack** table, with recommendation for each layer.
3. **Six-module implementation gap matrix** (IMPLEMENTED / PARTIAL / MISSING / UNVERIFIED).
4. **Stack decision:** KEEP / IN-PLACE UPGRADE / MAJOR MIGRATION, with evidence and compatibility risks.
5. **Files changed**, migration impact and rollback details.
6. **Executed tests:** PASS / FAIL / NOT RUN and command.
7. **Security/privacy/clinical risks** and hard stops.
8. **Sprint 0 backlog and next safe action**.

Do not claim the software is secure, compliant, tested or complete without actual evidence. Do not invent version numbers, dentist decisions or clinical approvals. **Begin with Git and repository discovery now.**
