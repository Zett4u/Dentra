# Sprint 0 Backlog (14 days, proposed). Owners TBD.

| ID | Day | Pri | Ticket | Depends | Acceptance criteria | Tests | Risk |
|---|---|---|---|---|---|---|---|
| S0-01 | 1 | P0 | Resolve working-tree drift: commit uncommitted work on a WIP branch after author review (D-03) | none | `git status` clean; backup tgz retained | `git status` | Low |
| S0-02 | 1 | P0 | Harden test DB safety: set `DB_HOST` and test DB guard in `phpunit.xml`/`TestCase` so tests cannot hit `.env` DB | S0-01 | Test run refuses non-test DB name | negative test | Low |
| S0-03 | 2 | P0 | Approve ADR-001 (adviser/dev) | | Signed-off status in ADR | n/a | Med |
| S0-04 | 2-4 | P0 | Triage the 7 failing tests (fix test or code; document each) | S0-02 | 152/152 pass or each failure documented as accepted | `artisan test` | Med (webhook 500s may be real bugs) |
| S0-05 | 4 | P1 | Pint compliance (`pint` auto-fix, tests dir) and exec-bit fix | S0-04 | `pint --test` exit 0 | pint | Low |
| S0-06 | 5-6 | P0 | Laravel 12.61.1+ upgrade per UPGRADE_PLAN stage 1 | S0-03,04 | `composer audit` clean for framework; test count not worse | audit, tests, route:list, migrate:fresh | High |
| S0-07 | 7 | P1 | Fix CI (MySQL env, DB name, labels), add `composer audit` | S0-02 | CI green on branch (verified run) | CI run | Low |
| S0-08 | 7-8 | P1 | Add Dockerfile/Compose/Nginx dev stack (new files only), PHP 8.3 | S0-06 | `docker compose up` serves app; tests run in container | smoke | Med |
| S0-09 | 9 | P1 | Node lockfile + `npm ci && npm run build`; npm audit | | build passes | build | Low |
| S0-10 | 9-10 | P1 | ADR-002 frontend (React 19+TS) and ADR-003 tenancy (D-01) | D-01,D-02 | ADRs drafted | review | Med |
| S0-11 | 10-11 | P1 | Role/permission design vs matrix; confirm with clinic (D-05) | | Matrix approved | policy test plan | Med |
| S0-12 | 11-12 | P1 | Schema map + retention policy draft for Smile Studio/media/consent tables (no migrations) | S0-10 | Doc reviewed by privacy owner | review | Low |
| S0-13 | 12-13 | P2 | Requirements traceability + AI safety test outline (100 scenarios target) | | docs exist | review | Low |
| S0-14 | 14 | P0 | Gate 0 review: versions audited, baseline recorded, blockers tracked | all | Gate 0 checklist | | Med |
