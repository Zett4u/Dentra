# Open Decisions

| ID | Conflict / question | Source | Proposed resolution | Owner |
|---|---|---|---|---|
| D-01 | Repo is multi-tenant/branch SaaS with Xoftware OAuth and subscriptions; DENTRA is single-clinic. | code vs AGENTS.md section 2 | Confirm whether tenancy is intended; if not, plan expand-contract removal ADR. Do not delete now. | Team/adviser |
| D-02 | No React frontend exists; Blade+Vite only. Choose SPA vs Inertia. | `package.json` | ADR-002 after upgrade stage 1. | Developers |
| D-03 | Uncommitted tree downgrades Laravel ^12 to ^11 and adds Octane/Sanctum. Why? | `git diff HEAD -- composer.json` | Author confirms; commit working tree on a WIP branch. | Author |
| D-04 | Keep or drop Octane. | composer.json | Decide in ADR-001 review. | Developers |
| D-05 | Role set and X-ray/photo access rules. | AGENTS.md section 7 | Clinic confirms permission matrix. | Dentist/clinic |
| D-06 | Manuscript says 4-6 months, plan says 12; versions differ on pp. 11 and 25. | AGENTS.md section 1 | Adviser approval required. | Adviser |
| D-07 | X-ray formats/DICOM, storage provider, retention, privacy notice/consent. | AGENTS.md section 5 | Clinic privacy owner. | Clinic |
