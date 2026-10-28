# G0 DEFECTS / FINDINGS (stable IDs; none deleted)
| ID | Sev | Finding | Evidence | Owner | Status |
|---|---|---|---|---|---|
| G0-01 | High | Laravel 11.57.0 has 5 composer advisories, no 11.x fix (from Sprint 0 audit; not re-run in G0) | docs/architecture/STACK_AUDIT.md §3 | TBD | Open, upgrade needs approval (S1-02) |
| G0-02 | High | Webhook still writes subscription status from payload | app/Http/Controllers/Api/V1/WebhookController.php:105-150 | TBD | Open (Stage 2) |
| G0-03 | High | Test-DB guard uses fragment denylist, not allowlist | tests/TestCase.php:19-90 | DevSecOps | **Resolved (S1-01)**: positive allowlist (`127.0.0.1`, `localhost`, `::1`, `mysql`, `dentra-s0-mysql`, `TEST_DB_ALLOWED_HOSTS`) verified by 10/10 passing unit tests. |
| G0-04 | Med | CI mislabelled/inconsistent, never proven green | STACK_AUDIT §5.3, .github/workflows/ci.yml | DevSecOps | **Resolved (S1-01)**: CI database name aligned to `clinic_v2_testing`, step labelled MySQL, explicit env credentials injected. |
| G0-05 | Med | Roles in V2 (`org_owner`,`admin`) don't match the 5 DENTRA roles | app/Models/TenantMembership.php:56,61 | TBD | Open (S1-03) |
| G0-06 | Med | v4 file on disk is stale (old prompt) | docs/AI/DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md | Lead Architect | **Resolved**: full 335-line authoritative v4 directive synchronized to disk. |
| G0-07 | Med | 12-month plan docx and DENTRA(9).pdf not found | search | Owner | Open |
| G0-08 | Info | V1 weaknesses (string-built SQL ~72 files, diagnostic scripts in web root, data dumps in repo) | V1 inventory §5 | n/a (V1 read-only) | Recorded; informs reuse rules |
| G0-09 | Low | Accidental print of a few V1 medical_records rows to tool output during grep; not saved | Source register §6 | Agent | Disclosed |
