# Workspace and Source Register (Gate 0: LEGACY-FIRST-G0)

Date: 2026-10-28. Status labels: OBSERVED / PROPOSED / APPROVED / NOT VERIFIED / MISSING.
No secret, `.env`, or patient value is recorded here.

## 1. Verified project identities (OBSERVED)
| Role | Path | Identity proof | Mode |
|---|---|---|---|
| **V2 DENTRA** (sole dev target) | `/home/zendrick/projects/Clinic` | `composer.json` laravel/framework `^11.0` (lock 11.57.0); `app/Models/Tenant.php`; branch `sprint0/audit-and-foundation` @ `339a18b` | WRITE (docs only in Gate 0) |
| **V1 Legacy** | `/home/zendrick/projects/ProjectClinic - Copy` (literal `project clinic copy` does NOT exist; this is the only match) | `composer.json` name `projectclinic/projectclinic` "Single-clinic dental practice management system"; remote `github.com/dfntlynotZett/ProjectClinic`; branch `gate1-implementation` @ `411c5bf` (checkpoint-pre-gate1); 54 uncommitted entries; no `AGENTS.md`; PHP not Laravel | **READ-ONLY** |
| **Xoftware X** | `/home/zendrick/projects/Xoftware_X` | `composer.json` laravel/framework `^12.0`, laravel/passport `^13.8`; remote `Zett-xoftwarex/Xoftware-X`; branch `feat/platform-completion-terms-catalog-sync` @ `c9b6201`; 152 uncommitted entries; `OidcDiscoveryController` at `app/Http/Controllers/Api/V1/Oidc/` | **READ-ONLY** |
| Flexzone | `/home/zendrick/projects/Flexzone` | `docs/governance/*`, `docs/milestones/M00..M17/{SCOPE,PLAN,IMPLEMENTATION,DEFECTS,TEST-REPORT,SECURITY-AND-PRIVACY,OFFLINE-AND-RESILIENCE,CLOUDFLARE-AUDIT,REVIEW-AND-GATE}.md` | Template reference only |
| Xoftware_X_release | `/home/zendrick/projects/Xoftware_X_release` | listed only | Out of scope, untouched (owner to confirm) |

## 2. Checkpoint (OBSERVED)
- Git bundle (`--all`, verified "complete history") and a working-tree tarball (includes untracked/deleted state; excludes `vendor`, `node_modules`, `.git`, root-owned `storage/framework/testing`) were created in the agent scratch dir `~/.gemini/antigravity-ide/brain/9b683d97-.../scratch/` (`clinic-20261028-082915.bundle`, `clinic-worktree-20261028-082915.tgz`).
- `.env` was not read. The tarball may contain `.env` if present at repo root: **treat the tarball as secret; do not share it.** (NOT VERIFIED whether `.env` is in it.)
- Working tree at Gate 0 start: ` D docs/AI/DENTRA_SPRINT_0_FIRST_RUN_PROMPT.md`, `?? docs/AI/DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md`. Nothing discarded.

## 3. Source documents
| Document | Status |
|---|---|
| `DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md` | **Disk copy is stale**: 47 lines/5,143 bytes holding the old Sprint 0 prompt. The full v4 text (336 lines) was supplied in chat only. **Owner action: save the editor buffer.** Gate 0 follows the chat text. |
| `docs/AI/AGENTS.md` (262 lines) | OBSERVED. §2 scopes six modules; §3 Smile Studio; §14 first-run. |
| `DENTRA_12_Month_AI_Development_Master_Plan_v1(2).docx` (PRIMARY plan) | **MISSING** from `/home/zendrick` (searched depth 4). Planning baseline cannot be cross-checked; this register uses the chat directive's summary only. |
| `DENTRA(9).pdf` (supporting paper) | **MISSING** (same search). |
| Prior Sprint 0 / RI-01.1 docs | OBSERVED in `docs/architecture`, `docs/qa`, `docs/security`, `docs/decisions`, `docs/planning` (preserved, not overwritten). |

## 4. Reconciliation notes
- **D-01 (tenancy)**: Directive v4 §1B states V2 is multi-tenant/multi-branch and must keep TenantScope etc. This supersedes the "single-clinic" doubt in `OPEN_DECISIONS.md` D-01. Recorded as OWNER-DIRECTED (not adviser-approved).
- **Gate tree**: repo has flat `docs/GATE-*.md` legacy reports and `docs/{architecture,qa,security,decisions,planning}`. No `docs/gates/` existed. Canonical new tree = `docs/gates/<ID>/` per v4 §8; see `PHASE-DOCUMENTATION-STANDARD.md`.
- Stack discrepancy vs v4 §5: v4 reports "Laravel 11.57.0, PHP 8.2.35, MySQL 8.4, Vite 7/Tailwind 4, no React" — matches repo (OBSERVED in `composer.lock`, `package.json`).

## 5. Tooling facts (OBSERVED)
Host: no `php`/`composer`; Node 24, Docker running. Existing containers observed: `dentra-s0-mysql` (mysql:8.4), `xoftware_x_*`, `xoftware_satellite_ref` (php:8.3-cli), `flexzone_v2_*`. Not started/stopped/modified by Gate 0.

## 6. Access hygiene incident
While scanning V1's schema dump, one grep printed rows from the V1 `medical_records` table to tool output. **Superseded in Gate 0.1:** the earlier wording here characterized those rows and was removed. See `docs/security/LEGACY-DATA-EXPOSURE-ASSESSMENT.md` (restricted). Whether the rows were real is UNDETERMINED. V1 `database/*.sql` (1.9–2.0 MB dumps) **must never be imported or opened by agents**.
