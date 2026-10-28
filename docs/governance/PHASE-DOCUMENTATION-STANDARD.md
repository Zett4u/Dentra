# Phase Documentation Standard

Date 2026-10-28. Reconciles v4 §8 with the existing repo layout.

## Canonical structure (one authoritative tree)
- **Per work package / gate**: `docs/gates/<ID>/` with ten files: `SCOPE`, `PLAN`, `IMPLEMENTATION`, `DEFECTS`, `TEST-REPORT`, `SECURITY-AND-PRIVACY`, `OFFLINE-AND-RESILIENCE`, `CLOUDFLARE-AUDIT`, `XOFTWARE-INTEGRATION-AUDIT`, `REVIEW-AND-GATE` (`.md`). Template origin: Flexzone `docs/milestones/M01/` (Flexzone has no XOFTWARE file; added here).
- **Cross-phase**: `docs/governance/` (workspace register, RTM, phase/decision/risk registers, change requests), `docs/legacy/`, `docs/architecture/`, `docs/planning/`, `docs/security/`.
- **Legacy, preserved, not moved**: flat `docs/GATE-*.md` and `GATE0-*.md` reports; `docs/qa`, `docs/decisions`, `docs/security/RI-01*`. They are historical evidence; new work doesn't add to them. `PHASE-REGISTER.md` (to be created at first approved package) maps them.
- Gate IDs: `LEGACY-FIRST-G0`, then `S1-A`, `S1-B`, `S1-C`, `CORE`, `OIDC`, `TENANCY`, `SUBSCRIPTION`, …

## Claim vocabulary
OBSERVED · PROPOSED · APPROVED · IMPLEMENTED · TESTED · DEPLOYED · BLOCKED · NOT VERIFIED. "Tested" needs a recorded command, exit status, counts, DB identity. Skipped ≠ pass. Gate result: PASS / CONDITIONAL PASS (planning only) / BLOCKED / FAIL / NOT EVALUATED. Fail closed on identity compromise, media leaks, cross-tenant access, unsigned entitlements, unsafe test DB, unreviewed clinical content, unvalidated migrations.

## Rules
Never delete findings; never overwrite RI-01/01.1 evidence; N/A sections must state why; no real patient data/secrets in docs; every task lists requirement ID → V1 evidence → V2 path → tests → diff → commands/results → defects → security review → acceptance.
Still to create when needed: `PHASE-REGISTER.md`, `DECISION-REGISTER.md`, `RISK-REGISTER.md`, `CHANGE-REQUESTS.md` (Gate 0 puts decisions into `docs/gates/LEGACY-FIRST-G0/REVIEW-AND-GATE.md`).
