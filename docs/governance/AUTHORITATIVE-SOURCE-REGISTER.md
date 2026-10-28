# Authoritative Source Register

Date 2026-10-28 (Gate 0.1). Supersedes the "Source documents" table in `WORKSPACE-AND-SOURCE-REGISTER.md` §3 (kept for history).
Read-only access was used for the three files in Windows `Downloads`; no other files there were opened. These files are **outside the authorized workspace** (`/home/zendrick/projects/Clinic`); see action A1.

## 1. Hierarchy (as directed by owner 2026-10-28)
| Rank | Source | Authority for |
|---|---|---|
| 1 | `DENTRA_12_Month_AI_Development_Master_Plan_v1.docx`: **PRIMARY V2 product plan**; status in its own header: "Proposed for adviser and clinic approval" | scope, P0/P1/P2, roadmap, gates |
| 2 | `DENTRA(9).pdf`: supporting academic reference. Not the final V2 spec | six modules, roles, terms, observed clinic workflow |
| 3 | Master directive v4 (`DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md`) | agent governance and delivery order |
| 4 | `docs/AI/AGENTS.md` + approved ADRs (`APPROVED-XOFTWARE-DENTRA-BOUNDARIES.md`) | engineering boundaries |
| 5 | Actual code and test output | what exists (never what is approved) |
Conflicts are flagged, not silently resolved (§4).

## 2. File verification (OBSERVED)
| File | Location | Size / date | SHA-256 (prefix) | Status |
|---|---|---|---|---|
| 12-Month Master Plan v1 | `C:\Users\Zendrick\Downloads\` (`/mnt/c/Users/Zendrick/Downloads/`) | 52,868 B, 2026-10-27 19:10 | `dbac3342…` | **AVAILABLE, READ** (text extracted read-only; extraction held in agent scratch, mode 600) |
| Master directive v4 (full) | same Downloads folder | 49,156 B, 335 lines, 2026-10-28 03:58 | `016db5f3…` | **AVAILABLE, READ**; copied to `docs/AI/DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.FULL.md` (identical hash) |
| Master directive v4 (repo path) | `docs/AI/DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md` | 5,143 B, 47 lines, 01:42 | n/a | **STALE: old Sprint 0 prompt.** Not overwritten (untracked, owner's file). Owner should replace it with the `.FULL.md` copy. |
| `DENTRA(9).pdf` | **NOT FOUND by that name** | | | **BLOCKED for exact verification.** Candidates in Downloads: `DENTRA.pdf` (548,061 B, 2026-10-26, sha `d1e94b41…`) and a PDF titled "DENTRA_ An Integrated Web-Based Dental Practice Management Platform … Records.pdf" (381,737 B, 2026-10-21). **Neither was opened or matched to (9); the agent cannot tell which, if any, is the (9) revision.** |
| `DENTRA(8).pdf` | not found | | | The master plan's own source basis (header and references, pp. 10–11, 15, 18–23, 25–29). Not found either. |
No document was reconstructed from memory. Page citations below are from the plan's text only and are **unverified against any PDF**.

### Actions required (exact)
- **A1** Place copies of the master plan docx, the v4 directive, and the confirmed paper PDF in an authorized location (suggest `docs/sources/`; binary/PDF inclusion in Git is the owner's choice) or confirm Downloads is authorized.
- **A2** State which PDF is `DENTRA(9)` (or provide it). Until then, paper-page citations in the master plan are NOT VERIFIED and paper-vs-code comparisons are BLOCKED.
- **A3** Replace the stale v4 file in `docs/AI/`.

## 3. Master plan facts the matrix now relies on (cited from the docx text)
- Six modules and five user categories restated from the paper (plan §1). Status is explicit: proposed for adviser/clinic approval; becomes execution baseline only after open decisions are recorded, scope is signed off and the repository is audited (plan §17 end note).
- Scope (plan §2): P0 six modules, security, PWA, backups, manual reconciliation; P0 educational AI discussion; P0 smile photo upload + braces overlay + consultation handoff; P0 dentist X-ray upload/view/download; P1 whitening preview; P2 veneer/live-camera. Excluded: caries/root/bone diagnosis, 3D orthodontic movement, autonomous selection.
- Roles (plan §3): reception cannot review confidential images or X-rays by default; clinic admin has no implicit right to confidential clinical media; system admin has no routine plaintext record access.
- Roadmap (plan §7): M1 Nov audit; M2 roles; M3 appointments/queue; M4 records; M5 billing; M6 portal/PWA + **Gate A (six modules integrated)**; M7–M9 AI/Smile Studio + **Gate B**; M10; M11 security/UAT + Gate C; M12 Gate D. Plan §15 gives the first 14 days.
- Plan §17 open decisions: all **Pending** (schedule, non-diagnostic boundary, X-ray types/storage, versions, privacy notice, AI provider, safety rubric, owners, UAT).
- The plan **does not mention** Xoftware X, OIDC, multi-tenancy or SaaS subscriptions (searched headings and text read).

## 4. Discrepancies (documented, not resolved)
| # | Master plan (rank 1) | Directive v4 / repo | Effect | Proposed handling |
|---|---|---|---|---|
| D1 | No Xoftware/OIDC/tenant stage; staff auth is local | v4 inserts Stage 2 (Mar–May 2027) | Changes calendar and scope | Change Request CR-001 for adviser (owner-directed, **not approved**) |
| D2 | Gate A = six modules + portal + PWA at end M6 (Apr 2027) | v4 Gate CORE Feb 2027 (clinic modules only), portal Jun 2027 | Gate definitions differ | Keep both names; CR-001 maps CORE as an interim gate, not Gate A |
| D3 | AI: "pretrained model + dentist-approved content" with provider API from May 2027 | v4: rules-first; generative AI optional presentation only | Narrower AI core | Treat v4 as an amendment needing dentist/adviser acceptance (CR-002) |
| D4 | Plan has "AI educational assistant" wording | v4 and AGENTS: "smart treatment-option recommendations", dentist-facing decision support | Wording and clinical-risk change | CR-002 + clinical/regulatory review (draft FDA MDSW guidance is cited in the plan's references) |
| D5 | Plan §2 lists upload of photo + braces/whitening; no "real progress-photo history" feature | v4 §3D adds real progression + simulated history | Scope addition | CR-002 |
| D6 | Order: records Feb → billing Mar | v4 order: records+billing Feb | Compress | Re-plan risk (see revised sprint plan) |
| D7 | Paper source = DENTRA(8).pdf | Owner now says (9) | Page refs may shift | A2 |
| D8 | v4 §5: Laravel 11.57.0, PHP 8.2.35, MySQL 8.4, no React | repo matches | None | Record only |
| D9 | AGENTS.md (262 lines) | v4 | No conflicting rule found in headings checked; full line-by-line reconciliation **not done** | Gate 0.1 flags as partial; do before editing AGENTS.md |
| D10 | Plan §5/§10 requires DPIA-like privacy work by M1 | Not scheduled in G0 | Gap | Add to Sprint 1A/1B governance tasks (clinic privacy owner) |

## 5. Distinctions to preserve (owner direction)
- Six original modules remain mandatory and unchanged in count.
- Advanced V2 experience = patient self-service, smart treatment-option recommendations, illustrative smile customization, saved virtual previews, real progress-photo history, which needs an **approved amendment and clinical review before release**.
- Dentist-facing recommendations = decision-support suggestions, never automatic diagnosis, plan, prescription or charge.
- **Xoftware X** owns commercial subscriptions and staff identity. **DENTRA** owns clinical data, patient portal identity, and clinic operational permissions.
- The academic PDF is not the final V2 spec where the master plan controls.
