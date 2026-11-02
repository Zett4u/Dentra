# DENTRA V2 — Revised Migration Documents vs Legacy V1 Working Manual

**Review date:** 2026-11-02  
**Primary source:** *Dominguez Dental Aesthetics DESKTOP Manual* (119 pages)  
**Compared materials:** six revised `*(1).md` migration/staging documents uploaded with the latest Antigravity run.  
**Review status:** Documentation alignment is improved, but the final parity gate is **NOT PASSED**.  
**Evidence limit:** Manual contents and uploaded Markdown files were examined here. The local Antigravity repository state, unit-test logs, staging infrastructure, and screenshots at `file:///home/zendrick/...` were not independently executed or viewed in this review.

## 1. What improved

The revised documentation now explicitly recognizes patient-facing confirmation/reschedule email, the primary-doctor walk-in toggle, booking-role restrictions, doctor-side check-in, queue ticket printing, the public screen, clinic activity feed, Digital Index Card, follow-up scheduling, package edit-lock, and the two-system staging contract. The roadmap also corrects the earlier Laravel version mismatch and separates appointment, queue ticket, and visit state machines.

## 2. Critical count and status inconsistency

In the **MASTER-MIGRATION-PROGRESS-TRACKER(1).md**, parsing the 36 individual A1–I3 rows gives:

| Status | Correct per individual rows | Claimed in summaries |
|---|---:|---:|
| Verified Complete | 11 | 11 |
| Partial | 7 | 8 |
| In Progress | 3 | 3 |
| Missing | 15 | 14 |
| TOTAL | 36 | 36 |

The matrix's **Module A** summary incorrectly says 4 complete, 1 partial, 0 missing. Details say **3 complete, 1 partial, 1 missing** (A5 is missing). Its **Module D** summary says 3 complete, 1 partial, while D1–D4 all say **complete**. These errors should be fixed at the row-source rather than by changing individual status labels to fit the desired totals.

The matrix reports 50.0% `Total Functional Progress` while the tracker reports 44.4% `Net Weighted Functional Progress`. Neither gives a consistent explicit weight scheme for `Partial` vs `In Progress`. Keep **11/36 (30.6%) as the self-reported count of fully-complete capabilities**, and remove other percentage claims until a single auditable formula exists. Even the 11 complete statuses need actual current Git/test evidence for independent verification.

## 3. Manual page-reference inaccuracies

| Severity | Document claim | What the actual PDF demonstrates | Required correction |
|---|---|---|---|
| HIGH | A2 edit-profile citations pp. 10–18 | These pages describe demographic **registration fields**, successful creation, and search; not profile editing | Relabel `SOURCE-ONLY` for the edit flow until matching manual pages or code are given |
| HIGH | A3 search cited pp. 6–9 | These pages explain first/middle/last/suffix **entry** | Cite pp. 17–18 for directory search |
| HIGH | B4 cancellation cited pp. 41–43 | These pages show **rescheduling** | Mark cancellation `SOURCE-ONLY` or find actual manual evidence |
| MEDIUM | D2 status toggles cited pp. 58–60 | These pages show doctor **adding a walk-in**, primary doctor selection, and submission | Cite actual source/runtime proof for status switches |
| HIGH | D3 Call Next/three-tier priority cited pp. 60–62 | These pages show Add Walk-In, pending walk-in, and DCC Check In; not the detailed priority algorithm | Mark algorithm `SOURCE-VERIFIED` only if exact Legacy V1 action/service and tests prove it |
| HIGH | D4 scheduled-patient takeover cited pp. 59, 66–67 | Those pages show doctor walk-in assignment and current patient/workspace actions, not a documented Dr. A-to-Dr. B transfer | Separate OWNER-CONFIRMED rule from `SOURCE-VERIFIED` implementation |
| MEDIUM | F3 procedure template catalog cited pp. 72–74 | Those pages show manual treatment-row entry/description and tooth number, not a template search modal | Use `SOURCE-ONLY` until an actual template UI is shown |
| MEDIUM | A1 medical disclosures/emergency contact attributed to pp. 2–18 | Screenshots show demographic registration (name, email, phone, date of birth, gender, address); extra fields are not explicitly demonstrated there | Attribute other fields to verified legacy source, not these PDF pages |

## 4. Manual-mirrored clinical UI must use actual controls

**Page 87** explicitly shows a **single Clinical SOAP & Consultation Notes text area** and four quick-tag buttons labeled:

- `+ Complaint`
- `+ Findings`
- `+ Assessment`
- `+ Plan`

The revised roadmap instead prescribes example diagnostic hashtags (`#RoutineCheckup`, `#SeverePain`, `#ClassIICaries`, etc.) and a four-quadrant editor as though those were legacy UI facts. A four-quadrant editor may be a *V2 enhancement*, but it is **not an exact manual UI mirror**. Preserve the semantics and implement the actual tag behaviors first. A set of diagnostic tags should be an explicitly approved enhancement, not a replacement for the four legacy quick-tag actions.

**Page 119** clearly shows package edit-lock once assigned to a patient. This rule is correctly identified and should receive real database and E2E tests. **Pages 105–108** cover patient package enrollment, while **109–118** cover reusable package creation/edit/archive. Keep these journeys distinct.

## 5. Roles and clinical workflows requiring additional parity tests

- **Doctor adds walk-in:** PDF pp. 57–61 show `+ Add Walk-In` from DCC, the patient selector, assign-to-me/primary option, and `Start` for pending walk-ins. The C3 matrix currently lists only staff/admin roles; add doctor to applicable actions with equivalent server authorization.
- **Doctor directly checks in a scheduled patient:** pp. 62–65; correctly marked partial, but must be implemented/tested before the DCC is declared complete end to end.
- **Patient-facing reschedule email:** pp. 35–49; confirmed pending. Must include actual mail dispatch, patient confirmation landing page, replay/expiry behavior, and receptionist roster update, with synthetic mailboxes in staging.
- **Walk-In immediate ticket and public display:** pp. 50–56; status accurately partial/missing. Test atomic ticket generation and its success modal, print function, and waiting room screen in one real browser workflow. The actual PDF public screen displays a patient initial; V2's ticket-only public display is an **intentional privacy modernization**, not literal visual parity.
- **Primary vs scheduled vs treating dentist:** pp. 19–22, 52, 59 and prior owner clarification require these relationships to remain distinct. Do not equate a permanent primary-doctor assignment with queue substitution.

## 6. Clinical completion and financial dependency error (P0)

The updated roadmap correctly states that visit completion is dependent on treatment ledger, payments, follow-up and receipts. However the execution milestones remain in the wrong order:

- **S1-09.3** proposes in-encounter doctor payment recording *before* a tested payment/ledger domain is explicitly delivered in S1-11.1.
- **S1-09.4** proposes generating an official receipt *before* invoicing and POS work in S1-11.1.
- PDF **p. 94** shows a receipt **because payment had been made**; it does **not** establish that every completed visit results in a payment receipt. Patients with outstanding balances should not receive a falsely paid receipt.

**Fix:** Build the minimal shared immutable charge/payment/invoice core before activating full `Complete Visit` receipt generation, or split S1-09.4 into clinical-only completion and later finance-enabled settlement. Require idempotent posting, cross-module transaction boundaries, reconciliation, safe retries, and financial numbering rules. Confirm actual Philippine billing document requirements before labeling PDFs as official tax documents.

## 7. Clinical records and staging security

- Clinical SOAP notes must avoid plaintext PHI in `localStorage`, client analytics, logs and SSE. Verify at-rest encryption *in the real persistence path*, not merely in the design document.
- Amendments must stay auditable and non-destructively retained. Inspect FK `ON DELETE` behavior and authorization rather than assuming an append-only table is immutable.
- Staging's sample Compose currently puts DB, Redis, worker and public web in the shared external `dokploy-network`, weakening the claimed network separation. Use internal per-stack networks for DB/Redis and separate ingress connectivity only for web, with controlled cross-system traffic.
- Compose has no illustrated health checks, startup/readiness dependencies, scheduler service, resource limits, DB backup/restore, or immutable image digest pinning. It is a **blueprint**, not deployable proof.
- Verify actual Xoftware X Passport/OIDC identity delivery and corresponding DENTRA verifier against source and integration tests; `Implemented` contract annotations are not evidence of a complete live handshake.
- The latest execution log says it reset tickets, truncated chair sessions and cancelled dangling tickets to make Playwright run. **Verify the database was explicitly disposable and synthetic before accepting the tests**. Any broad cleanup in a shared development or non-disposable database must be prohibited and reviewed.

## 8. Evidence and release governance

The latest run reports **one targeted Playwright spec passed (30.4s), TypeScript pass, and build pass** for UI refinements. It does not establish that all 36 capabilities have passed current full-suite Playwright end-to-end journeys. No final Git commit SHA for these latest docs/UI edits is included. Confirm a clean feature branch, actual commits, full PHPUnit/Vitest/Playwright tests, and screenshot viewport evidence before claiming a final milestone gate.

### Proposed bounded next sequence

1. Fix count arithmetic, the incorrect PDF page references and the manual-versus-source evidence labels (documentation only).
2. Finish and test the P0 front-office parity gaps: S1-07.4 patient email/confirmation; S1-08.3 immediate ticket print/public display; S1-08.4 doctor booking selector + primary toggle + doctor check-in.
3. Continue the S1-09.1 clinical workspace foundation; implement actual manual quick tags and attachments, then ledger and financial primitives in dependency-safe order.
4. Complete visit/follow-up/financial receipt only after real ledger/payment rules are verified; finish remaining odontogram, packages, admin/reporting/SMS, and all documented active Legacy V1 behaviors.
5. In parallel, prepare two isolated staging stacks and contract tests **without deploying until owner authorization**. Test real two-app compatibility before staging acceptance.

## 9. Required Antigravity deliverables after correction

- One shared source-of-truth inventory of 36 current capabilities, with machine-generated counts and verifiable IDs.
- Corrected six Markdown files and a concise change log, not another unbounded audit phase.
- Manual page reference audit (`manual page`, `manual action`, `legacy function`, `V2 implementation`, `automated test`, `status`, `planned milestone`).
- Source-backed separation of `manual-demonstrated`, `source-only`, `owner-confirmed`, and `intentional safety modernization`.
- Safe clinical-financial dependency plan.
- Synthetic-only test execution evidence, current Git branch/SHA, and no-merge/no-deploy statement.

**Verdict:** **PARTIAL DOCUMENTATION ALIGNMENT.** Improved roadmap, but not yet a reliable 100% mirror or staging-acceptance gate.
