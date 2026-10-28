# Open-Source and Cloudflare Skill Adoption Review (metadata only)

Date 2026-10-28. Method: read raw `README`/`LICENSE`/`package.json` from GitHub over HTTPS. **Nothing was installed, cloned, or executed.** Commit SHAs and maintainer-history/transitive-dependency review were NOT performed → every verdict is EVALUATE LATER until a pinned-revision spike is done on synthetic data.

| Candidate | Observed (2026-10-28) | License | Fit | Unknowns before adoption | Verdict |
|---|---|---|---|---|---|
| `ZoliQua/React-Advanced-Odontogram` | README badge v2.7.0, "React 18 \| 19", TypeScript 5, SVG odontogram editor, npm `react-advanced-odontogram`, 12 language READMEs | MIT (© 2026 Zoltán Dul) | Candidate M4 odontogram | Notation (FDI?) vs clinic; data import/export schema; a11y; per-instance singleton warning from directive (patient-switch residue, must be tested); maintainer count/age; transitive deps; persistence is ours | **EVALUATE LATER** (spike in Sprint ~Feb 2027, or build a minimal SVG chart if it fails) |
| `konvajs/react-konva` | `package.json` v19.3.2, description "React components for the Konva 2d canvas library", exports ESM/CJS with types | MIT | Candidate Smile Studio overlay editor | Peer range vs installed React minor (match exactly); touch performance on clinic phones; konva version; memory with large photos | **EVALUATE LATER** (Stage 3C spike) |
| MediaPipe Face Landmarker (web) | not fetched; docs URL only | Code Apache-2.0 per project norm (**NOT VERIFIED**); model/asset licenses separate | Optional mouth anchor aid; no tooth segmentation or diagnosis | model license, on-device only, WASM CSP, camera consent, bundle size | **EVALUATE LATER**, manual anchors mandatory |
| Playwright | not fetched | Apache-2.0 (**NOT VERIFIED here**) | browser E2E, mobile viewports | browser downloads in CI | **ADOPT (planned S1-05)** after lockfile; pin version |
| PHPUnit 11 / Pint | already in lockfile (11.5.56 / 1.30.4) | n/a | keep | | **KEEP** (don't switch to Pest) |
| `cloudflare/security-audit-skill` | README: six phases (reconnaissance, coverage-led hunting, candidate validation, structured output, independent verification, reporting); uses `validate-coverage-ledger.cjs`, `validate-findings.cjs`, `report-schema.json`; outputs `REPORT.md`, `FINDINGS-DETAIL.md`, `NEEDS-VALIDATION.md` | MIT (© 2025-2026 Cloudflare) | Source-code audit methodology only; it is **not** a Cloudflare configuration checker | Needs agent orchestration with isolated sub-agents; includes Node scripts to review; pinned commit unknown | **EVALUATE LATER** (Stage 4; run read-only on a copy, no credentials, review its `SKILL.md` first) |
| OWASP ASVS | reference | CC BY-SA | checklist | | ADOPT as checklist |

## Adoption rules
Pin exact versions; review `postinstall` scripts; install only in an isolated container with synthetic data; keep attribution; record `npm audit`/license output; no remote install scripts in the clinical workspace.

## Cloudflare tracks (v4 §7)
- **Source audit**: skill above (methodology), Stage 4 plus after each major slice.
- **Edge audit**: **NOT DEPLOYED / NOT VERIFIED.** No evidence DENTRA is on Cloudflare; no credentials/authorization. No rule changes or scans without explicit approval. A WAF never replaces app-level authorization.
