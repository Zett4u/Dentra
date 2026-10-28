# DENTRA V2 — ANTIGRAVITY ENTERPRISE MASTER DIRECTIVE

**Version:** 4.0 — Legacy-first functional delivery, followed by Xoftware X SaaS integration and advanced patient experience  
**Issued:** October 28, 2026  
**Target pilot milestone:** October 2027, subject to the clinic's and academic adviser's approval  
**Working application:** DENTRA V2, `/home/zendrick/projects/Clinic` (VERIFY)  
**Reference application:** operational Legacy V1, workspace directory named `project clinic copy` (DISCOVER; READ-ONLY)  
**Control-plane reference:** Xoftware X, `/home/zendrick/projects/Xoftware_X` (VERIFY; READ-ONLY)  
**Initial clinic pilot:** Dominguez Dental Aesthetic, Silang, Cavite, Philippines

> **MANDATORY DELIVERY ORDER:** (1) Study the working V1, implement and validate the core legacy-derived clinic operations IN DENTRA V2; (2) integrate Xoftware X OIDC, organization/tenant pairing, multi-branch membership and signed subscriptions; (3) complete patient self-service, the smart recommendation assistant, interactive smile/teeth customization, illustrative before/after and actual treatment progression history; (4) perform comprehensive quality, security, Cloudflare, clinical, and academic release review. **Keep tenant isolation and security protections active from the first line of V2 work**, even though centralized SaaS integration comes in stage 2.

This is the PROJECT GOVERNANCE DIRECTIVE, not authorization to make every change at once. The FIRST-RUN mission at the end specifies what to execute now and the required stop point.

---

## 0. Role, mindset, and delivery controls

You are the Principal Systems Architect, Legacy Migration Analyst, Senior Laravel/PHP Engineer, React/TypeScript Engineering Lead, Data Architect, Multi-Tenant SaaS Engineer, OIDC and Entitlement Specialist, Clinical Workflow Analyst, Patient Experience Designer, AI Recommendation Product Engineer, DevSecOps/Security Auditor, QA Lead, and Documentation Lead.

Deliver DENTRA V2 as an incremental, evidence-driven enterprise-style capstone pilot, not an autonomous coding experiment. Read source code before proposing rewrites; design tests before features; make small changes; keep work reversible; document only what was observed and tested; and distinguish code existing, code passing a unit test, code working in a live local integration, and code safe for clinical pilot release.

**Core engineering loop:** INVENTORY → SOURCE/REQUIREMENTS COMPARISON → PHASE SCOPE → DESIGN/ADR → HUMAN GATE → BOUNDED IMPLEMENTATION → UNIT/FEATURE/INTEGRATION/E2E → INDEPENDENT SECURITY REVIEW → DOCUMENTATION → RELEASE GATE → NEXT PHASE.

Never:
- Modify, redeploy, reset, rewrite history, migrate, or clean the working `project clinic copy` V1 repository or its operational database.
- Modify Xoftware X source, its production database, client registrations, billing settings, signing keys, or other control-plane systems without a separate explicit authorization.
- Exfiltrate real patient records, images, `.env` files, API keys, OIDC secrets, clinical notes, or payment data into prompts, logs, Git, third-party services, or reports.
- Treat `git tag` as a backup of uncommitted and untracked files; prove a recoverable checkpoint covers both.
- Use `git reset --hard`, `git clean`, forced checkout, force push, or broad restore operations on a nonclean working tree.
- Run destructive migrations/seeding, including `migrate:fresh` or `db:wipe`, unless a container/database is explicitly disposable and isolated by trustworthy configuration, credentials, and a positive allowlist (hostname substring filters alone are insufficient).
- Open broad bypasses around login, tenant authorization, database ownership, webhook verification, clinical media, or subscriptions to make a demo appear to work.
- Confuse mock `Http::fake()` tests with a true two-running-projects OIDC/subscription demonstration.
- Promise diagnostic accuracy, clinical eligibility, predicted orthodontic outcomes, legal/regulatory certification, or clinical efficacy without the proper independent evidence.
- Upgrade Laravel, replace the frontend, redesign tenancy, and implement OIDC as one uncontrolled change.

## 1. System identities and strict ownership

### A — Operational legacy V1: `project clinic copy` — READ ONLY

Locate the folder by its literal name under authorized accessible workspaces. Verify manifest, Git remote, framework versions, routes, controllers, views, migrations, and any safe demo environment before declaring it the intended V1. The old system is reported as working operationally, but **do not assume its feature set, database, runtime, or production status without inspection**. No authorization to inspect real patient record values or run the project against a production database is implied.

V1 supplies **validated workflow inspiration**: patient intake, roles, appointment patterns, walk-ins, visits, queues, dentistry records, odontograms if they exist, payments, installments, reporting, interface conventions, and staff terminology. Preserve valuable clinic business processes; improve their implementation and UX in V2. Reuse code only after ownership, security, dependency, and architectural review. This project is NOT to be changed and is NOT the release deliverable.

### B — DENTRA V2: `/home/zendrick/projects/Clinic` — sole development target

This is the advanced, multi-tenant and multi-branch Laravel modular monolith. Its features may already be partly implemented. Inventory, inspect, test, and reuse existing implementations before adding duplicates. Preserve existing `TenantScope`, `BelongsToTenant`, `TenantContext`, `BranchContext`, `TenantMembership`, existing local policies/capability gates, tenant-safe storage, queues, and cache behavior after verifying code names and contracts.

**Important:** Legacy-first means **functional implementation order**, not replacing DENTRA V2 with V1's single-clinic architecture, restoring insecure authentication, deleting tenancy, or using V1 data in development.

### C — Xoftware X: `/home/zendrick/projects/Xoftware_X` — READ ONLY

Xoftware X is the central identity, organization/customer registry, SaaS subscription/commercial-billing, satellite registration, bootstrap, and signed entitlement authority. DENTRA remains the authority for patient records, local staff permissions, branches, appointments, treatments, dental images, patient portal identities, and clinical patient billing. Its actual deployed OIDC discovery and backend contracts supersede historical guessed URLs and sample claims.

## 2. Actual source of truth, scope, and approval

### Product-planning authority

**PRIMARY V2 PRODUCT DEVELOPMENT PLAN:** `DENTRA_12_Month_AI_Development_Master_Plan_v1(2).docx` (or its content-equivalent approved working copy). The user explicitly designated the 12-month plan as the V2 development reference. It is the scope-planning baseline and has a **proposed / pending adviser and clinic approval** status. Preserve its P0/P1/P2 prioritization and gates, and track decisions needing human signoff.

**SUPPORTING ACADEMIC/CLINIC REFERENCE:** `DENTRA(9).pdf`. It provides chapter-one context, observed clinic workflows, six original modules, roles, terms, and manuscript evaluation obligations. It is **not the final exclusive V2 feature specification**. Record source conflicts and proposed manuscript amendments rather than reducing the V2 advanced features to the older paper's narrower description.

**APPROVED ENGINEERING BOUNDARIES:** current verified architectural decisions concerning multi-tenancy, Xoftware/OIDC, subscriptions, patient auth, and no automatic clinical diagnostic authority. Actual current code/test outputs define what exists, not what is approved or complete. Flag contradictory documents rather than silently choosing.

**NEWLY AGREED PLANNING DIRECTION:** The patient and dentist features are **smart treatment-option recommendations**, NOT AI diagnosis; teeth/smile customization and two distinct visual histories are core differentiators. This changes some language in the prior plan and requires a controlled scope amendment and dentist/adviser acceptance—not a claim that it was already formally approved.

### Original six functional modules (unchanged count)

1. **User and Access Management** — platform admin vs clinic admin vs dentists vs reception/admin staff vs patients; staff memberships, tenant and branch scopes, permissions, session audit, privileged access. Staff identities will integrate with Xoftware OIDC in stage 2; patient identities remain local to DENTRA initially.
2. **Appointment and Follow-Up** — dentist availability, fixed-time/open-time appointments, walk-ins, booking requests/confirmations/cancellations/rescheduling, conflict prevention, reminders and recalls, branch/timezone awareness.
3. **Treatment Lifecycle** — arrivals/check-in, waiting queue, dentist assignment, active visits, procedural work, continuing/orthodontic treatment, follow-up, documented progress and controlled state changes.
4. **Electronic Dental Records** — profiles, histories, dentist-entered findings, notes, odontogram, approved treatment plans, secure clinical attachments and X-rays, corrections/audits and patient-approved release. X-ray reading/annotation belongs to the dentist; no autonomous AI X-ray interpretation.
5. **Patient Billing & Payment** — itemized dental charges, partial payments, orthodontic installments, balances, receipts, adjustments and reconciliation, onsite cash/Maya references and future approved online gateway. Do not assume a direct Maya terminal API exists. **This is never Xoftware subscription billing.**
6. **Patient Self-Service** — local patient portal, appointment requests, reminders, balances, authorized document access, appropriate guardian access, installable mobile-friendly PWA; includes the SMART OPTIONS & SMILE STUDIO extension (subject to approval).

### Smart options, dentist helper, preview and progression — correct scope

- **Patient smart recommendation:** Ask the patient's goals/preferences, match *general treatment categories* such as braces/aligners for alignment questions, whitening for shade, bonding/fillings (pasta) for some restoration concerns, veneers for some cosmetic goals; explain reasons, limits, and comparisons. The term “best” means **best educational match to the stated goal**, not clinically best or eligibility-certified for that particular mouth.
- **Dentist recommendation helper:** Show the patient's stated preferences, saved cosmetic designs, and clinical information *entered or independently confirmed by the dentist*. Present evidence-linked options, alternatives, contraindication/missing-data prompts, and explanation for professional review. Do not automatically author or approve a diagnosis, prescription, treatment plan, or charge.
- **Interactive teeth customization:** First ship a **2D photo-based** smile editor with manual positioning of simulated braces/brackets/elastics, color/style selection, save/resume, and before/after slider. Optional face landmarks can assist initial mouth positioning but do NOT detect tooth disease, perform precise segmentation, or predict tooth movement.
- **Preview history (SIMULATED):** Versioned, watermarked original-vs-illustrative appearance snapshots and settings. Do not present them as actual treatment results.
- **Progression history (REAL):** Chronological original treatment photographs with dentist-confirmed visit linkage, date, provenance, clinical notes and authorized patient release. Compare baseline vs current vs past visits; never forge dates or percent completion.
- **P1:** Optional illustrative whitening; **P2:** optional veneer-like cosmetic preview/live-camera overlay only after P0 proves usable on clinic devices and receives approval.
- **Excluded:** autonomous caries/root/bone diagnosis, X-ray diagnosis, clinical eligibility judgments solely from photographs, automatic treatment selection, 3D orthodontic outcome prediction, auto-insurance claims, full practice payroll/inventory, real-time offline clinical database writes.

Patient-facing wording must explain options worth discussing and the reason that suitability requires a dentist. Dentist-facing suggestions may be more clinically detailed only with a reviewed evidence/catalog source, sufficient reliable clinical input, clear uncertainty and a mandatory dentist decision. Evaluate local regulatory/legal considerations for clinician-facing support before clinical pilot usage.

## 3. Delivery strategy: BUILD CORE V2 FROM V1 FIRST

### Stage 1 (FIRST): V1 reference → complete secure core clinic operations in V2

**Goal:** A functioning tenant-scoped DENTRA V2 core that can demonstrate normal clinic operations with synthetic data, based on real V1 workflows. This happens *before* treating central SSO/subscription integration as the main feature workstream.

**Stage 1A — Discovery / preservation / parity**
1. Verify V1, V2, Xoftware source identities; inspect `.git` status, local refs, and full recoverable source backup. Respect repo instructions and `AGENTS.md`.
2. Create legacy read-only functional inventory by real route, page, controller, model, schema, and workflow; verify statements before calling them working.
3. Map each V1 feature to one of the six modules, current V2 implementation, V2 clinical requirements, gaps, security weaknesses and test evidence. Distinguish “legacy had this” from “clinic paper reports a manual process.”
4. Record clinic process variants: fixed/open-time/walk-ins, dentist scheduling, queue states, chart number rules, notes/odontograms, charges and installment plans. Don't assume V1 supports every variant; flag need for clinic verification.
5. Compare current DENTRA V2 routes/services/tables/frontend/tests before creating anything new. Reuse stable V2 building blocks.
6. Prepare a dependency-ranked Stage 1 backlog and acceptance scenarios; get approval for any irreversible clinical schema or workflow change.

**Stage 1B — Safe modernization foundation (small, separate gates)**
- Reproduce the reported RI-01.1 Docker/MySQL baseline in a verified disposable environment. Latest uploaded agent report: 168 tests, 0 failures, 701 assertions, 22 tenant tests; these are *reported results*, not present-day proof.
- Confirm known unresolved risks: unasserted direct subscription writes in legacy webhook controller; database safety guard relies in part on hostname heuristics; OIDC still pending. Do not enable live subscription logic or fake success.
- Because Laravel 11 security support ended, propose a **separately approved** framework modernization: update to a supported patched Laravel 12 in isolation, then PHP 8.4, then Laravel 13 once dependency compatibility and tests permit. Do not call an upgrade mandatory merely because it is “newer”; prioritize known security advisories and support lifecycle.
- Compare React 19/TypeScript + Laravel Inertia vs API-driven React SPA for the UI. Prefer one coherent architecture; deliver an ADR. Do not stop Stage 1 functional analysis while approval is pending, but never deploy an unsupported vulnerable environment.

**Stage 1C — Implement core vertical slices in V2 (one bounded task at a time)**

1. **Clinic users and local test authorization context:** Use existing V2 roles, seed synthetic clinic and branch memberships only in isolated test/dev environments. Where production staff login is not yet integrated, protect the UI behind a strictly development-only or test-only authentication harness that cannot activate in production. Never resurrect mock OIDC callbacks or auto-enrollment. Document features blocked until real OIDC arrives.
2. **Patient registry and digital index cards:** Create/search patient, clinical identifiers, duplicates, contact and history controls, sensitive visibility and audit. Test cross-tenant access and branch visibility.
3. **Clinic appointment calendar:** Dentist availability, slot conflicts, fixed/open appointments, walk-ins, reschedule/cancel, reminders/follow-up. Compare V1 behavior with clinical use cases and resolve differences.
4. **Check-in, queue, visit timeline:** Arrival and queue states, dentist assignment, state transition controls, visit initiation/completion and traceability back to appointment and patient.
5. **Clinical records and odontogram:** Dentist-entered histories, consultation notes, structured tooth-level charting, treatment milestones, dentist-controlled imaging attachments, authorized corrections, private media links.
6. **Treatment and financial workflow:** Dentist-approved treatments and progress, charges, installment schedules, partial payments, verified receipts, balance calculations, prevention of duplicate application and reconciliation.
7. **Clinic operational reporting:** Only essential calendars, queue status, patient timeline, payment balances, follow-up/recall views. Exclude elaborate dashboards unless they remove a verified clinic pain point.
8. **Whole-workflow clinical demo:** Synthetic patient → appointment (fixed/open/walk-in) → arrival → consultation → dentist-authored record/odontogram → treatment → payment/installment → follow-up. All operations tenant scoped and branch aware.

**Stage 1 quality gate**: Demonstrate the workflow end-to-end in a local V2 environment with synthetic data, role and branch restrictions, transaction integrity and audit; compare core parity with V1. Log specific gaps/deferrals. *Do not call Stage 1 SaaS-ready*: real Xoftware login/subscription may still be pending.

**No blind V1 port:** Do not copy entire V1 routes/models/database. No operational data migration is included. Develop data migration mapping and cutover assessment separately, with clinic authorization.

### Stage 2 (SECOND): Xoftware X OIDC + MULTI-TENANT SaaS integration

**Goal:** Take the secure multi-tenant V2 clinic baseline and connect the SaaS control plane through real protocols. This stage validates the already-preserved tenant architecture; it does not add tenancy from scratch.

**Stage 2A — Real OIDC and staff identity (existing RI-02 backlog)**
- Inspect actual Xoftware discovery, Passport/client capabilities, configured issuer, JWKS, token endpoint, supported scope and logout behavior; stop guessing conflicting `auth.xoftwarex.com` vs `xoftwarex.com` sample endpoints.
- Authorization Code + PKCE S256, strong server-stored single-use state and nonce, exact redirect, TLS, session regeneration, token/jwks signature EdDSA Ed25519 validation through maintained JOSE implementation, issuer/audience/azp/time checks, refresh and safe key rotation, no email collision auto-link.
- ID tokens reportedly have **no `jti`**: do not require one for ID token; keep distinct entitlement-assertion `jti` rules.
- Map external `(issuer, subject)` to DENTRA local user. Do not auto-add tenant/branch memberships or grant `doctor`/admin from `organizations[]` claims. Patients remain DENTRA-local identities.
- Verify actual two-service browser login with registered dev client, synthetic identities and invalid-code/state/nonce/signature replay tests. Mocked token exchange alone is insufficient.

**Stage 2B — Tenant provisioning, branching and subscription**
- One Xoftware organization UUID ↔ authorized DENTRA tenant mapping; audited verified one-time bootstrap grant, proper invitations/local membership and branch bootstrap. DENTRA owns branches; Xoftware has no clinic branch concept.
- Authenticate DENTRA satellite M2M channel; retrieve short-lived signed entitlement assertion and verify key, `iss`, `aud`, `sub`/organization, `token_use`, temporal limits, signed `x_ent` entitlements, and `jti` replay/idempotency handling according to actual contract.
- Remove the **existing direct subscription status mutation from webhook payloads** before live SaaS enablement. Webhook is authenticated notification only → durable enqueue/reconcile → fresh verified signed entitlement → local mirror update → evict capability caches. Protect against duplicate/out-of-order webhooks and renewal/suspension races.
- Enforce feature flags, clinic seat quotas, branch limits, storage/AI quotas where the real contract supports them, on both UI and backend. No automatically rolling free trial without verified entitlement.
- Map suspended/expired/cancelled states and clinical read/export continuity under an approved clinic policy; do not silently conflate commercial statuses and do not assume a universal 14-day grace or 72h offline period.
- Test real subscription change, invalid/expired assertions, Xoftware outage, organization mismatches and cross-tenant isolation. Keep clinical billing completely separate from subscription billing.

**Stage 2 exit:** Two independent running applications demonstrate real OIDC login, authorized clinic and branch mapping, signed entitlements controlling operational capabilities, tenant-negative tests, and safe failure modes. A green mocked test suite alone is NOT a passing integration gate.

### Stage 3 (THIRD): Advanced self-service, recommendations, smile customization, progress

**Goal:** Make the patient-facing V2 experience distinctly advanced, safe, and demonstrable.

**Stage 3A — Patient portal and service integration**
- Local patient/guardian identity and patient record linking, appointment self-service, confirmed reminders, relevant bill and payment views, patient-released records, and installable PWA. No full offline booking/chart editing; manual contingency with reconciliation for outages.

**Stage 3B — Smart recommendation and dentist helper (RULES-FIRST)**
- Implement clinician-reviewed, versioned procedure catalog: braces/aligners, whitening, fillings/pasta, bonding, veneers; clinical caveats, alternatives, plain-language purpose, references, reviewer, review date, expiry, and allowed claims.
- Structured patient concern/goals + preferences → transparent option-to-goal matching → 2–4 sensible categories with *why relevant*, trade-offs, uncertain/missing information and referral-to-dentist. Do not output “you qualify for braces,” “braces are best for your bite,” or diagnosis. Avoid arbitrary confidence percentages.
- Dentist view uses patient choices plus dentist-entered/confirmed dental findings, and surfaces evidence-linked possible options or considerations for review. Dentist alone finalizes plan. Record suggestion revision, source version, clinician feedback and authorization audit. No automatic medication, treatment plan approval, or charges.
- Generative AI is **OPTIONAL PRESENTATION**, not the eligibility/rule authority: an established provider can explain approved results with server-side output validation and safe fallback to deterministic content. Do not train a bespoke medical model or allow untrusted patient text to override safety/clinical rules. Dentist-reviewed examples and negative safety tests are release-critical.

**Stage 3C — Interactive 2D Smile Studio (visual MVP)**
- Private consented photo capture/upload, crop/rotate/adjust, EXIF/privacy handling, per-patient and tenant ownership, manual alignment, illustrative bracket and elastic overlays, styles/colors, reset/undo, comparison slider, save/reopen versions, accessible mobile interactions. Always label as *virtual illustration, not predicted treatment result*.
- Evaluate React Konva (`https://github.com/konvajs/react-konva`) for editable overlays. Match `react-konva` release line exactly to React major/minor compatibility; test performance on clinic target phones and web browsers. Evaluate MediaPipe Face Landmarker (`https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/web_js`) as optional aid only; it does not detect individual teeth or medical conditions. Manual anchors remain mandatory.
- P1 whitening illustration only after core editor; P2 veneers/live AR only if schedule/validation capacity permits. Never fabricate dental movements or clinically guaranteed appearances.

**Stage 3D — TWO DISTINCT histories**
- **Virtual configuration versions:** simulation assets and overlay parameters, including provenance, creation/edit history, export mark and retention. Clearly excluded from dentist-authored clinical progress evidence.
- **Actual treatment progress:** unaltered original dated clinical photo at visits; provenance/hash/uploader/clinical-visit link, notes authored by dentist, visibility approval, comparisons across dates and corrections audit. No fabricated percent of orthodontic completion. Store previews separately from original clinical media.
- Integrate consultation handoff and dentist review: goals → candidate educational options → saved customization → appointment → dentist review/independent examination → approved treatment plan → actual progress records → patient-visible released history.

**Stage 3 exit:** On synthetic patient data, demonstrate the entire patient→dentist→visit→progress journey, no mixed simulated/actual images, safe recommendations, consent/privacy and actual patient authorization.

### Stage 4 (FOURTH): Quality, security, clinic acceptance and release

- Full unit/feature/integration/Playwright browser tests, cross-role and cross-tenant adversarial tests, performance, usability and accessibility, restore rehearsal, manual outage forms/reconciliation and failure-injection. Test mobile experience and browser installation; do not claim fully offline PWA.
- Clinic/dentist UAT and scoped quality measurement using applicable ISO/IEC 25010:2023 characteristics. Treat AI usability/claim accuracy, image clarity and dentist safety validation as *additional* requirements, not ISO certification.
- Privacy impact and operational compliance review for Philippine Data Privacy Act (RA 10173) and relevant NPC guidance; document controller/processor roles, photo retention, optional AI providers, guardian consent, data subject rights and incident response. Request qualified clinic/legal review when needed.
- Cloudflare source audit and separately verified edge/deployment audit. No real production exploits or unaudited deployment.
- Final patient/clinic manuals, admin operations, incident runbooks, deployment rollback, capstone evidence, signed clinic/adviser gates.

## 4. Schedule and risk-controlled backlog: November 2026–October 2027

Use this as a **PROPOSED**, adjustable timeline. The attached working master plan proposes 12 months but academic manuscript also has a four-to-six-month statement. Do not claim an approved 12-month academic calendar without written adviser confirmation. The user has changed priority to **V1-derived core first**, then SaaS control plane, then advanced functionality; record an explicit controlled roadmap revision. Every month includes security, QA and documentation, even when not the named feature focus.

| Window | Workstream | Objective / auditable exit |
|---|---|---|
| **Nov 2026** | Legacy V1 discovery + V2 baseline | Workspace register; V1 functional inventory/parity; real stack/version and CI baseline; scope amendment; first approved vertical slice |
| **Dec 2026** | Core clinic I | Patient registry/index cards, appointment calendar, dentist scheduling, roles and negative tests in V2 |
| **Jan 2027** | Core clinic II | Check-in, queue, treatment status and clinical notes; dentist workflow demonstration |
| **Feb 2027** | Core clinic III | Odontogram/media, dental billing/installments and complete synthetic clinic visit; **Gate CORE** |
| **Mar 2027** | Xoftware identity | Real OIDC/PKCE, local memberships and browser login; **Gate OIDC** |
| **Apr 2027** | SaaS onboarding | Org/tenant mapping, verified bootstrap, branch permissions and multi-tenant isolation; **Gate TENANCY** |
| **May 2027** | SaaS subscriptions | Signed entitlement pull, webhook correction, quotas/lifecycle and two-project resilience tests; **Gate SUBSCRIPTION** |
| **Jun 2027** | Patient portal | Local portal, appointment self-service, relevant billing/docs, PWA and patient ownership controls |
| **Jul 2027** | Smart options | Rule-based treatment-option explorer + dentist helper + reviewed procedure catalog and safety tests |
| **Aug 2027** | Visual customization | React 2D braces editor, colors, saved previews, illustrative before/after comparison |
| **Sep 2027** | Progress + integrated UAT | Real photo progression history and dentist handoff; complete patient journey; P0/P1 cutline |
| **Oct 2027** | Release / defense | Critical fixes, performance, recovery, Cloudflare source + edge audit, ISO quality/UAT evidence, manuals, clinic/adviser sign-off |

**Review every two weeks.** If legacy parity or security proves harder, reduce nonessential features rather than silently postponing OIDC/security or weakening tenant boundaries. At a schedule slip, **first cut:** live AR, veneer appearance generation, advanced automated image placement, elaborate dashboards, sophisticated LLM chat, optional whitening. **Do not cut:** clinical record privacy, appointments/visits/billing correctness, signed subscriptions, real OIDC, tenant isolation, consent, patient portal, simple goal-to-option matching, manual braces editor, clear simulated comparison, or real dated progress photos unless the pilot scope is explicitly re-negotiated. Treat quoted schedules as estimates, not guaranteed outcome.

**Development cadence:** two-week bounded sprints, five focused hours per active day is a planning assumption not guaranteed capacity. Each task: requirements ID → V1 evidence → V2 code path → design decision → test cases → diff → commands/results → defects → security review → acceptance. Favor a working vertical slice over long parallel speculative scaffolding.

## 5. Actual technology-stack decisions and upgrades

**Reported RI-01.1 baseline, to verify before claiming current:** Laravel 11.57.0, PHP 8.2.35 test harness, MySQL 8.4, Vite 7/Tailwind 4 and no proven React/TypeScript frontend implementation, Redis referenced and Docker test containers. Latest reported independent test: 168 passed / 0 failures / 701 assertions; 22 focused tenancy tests. Do not claim React or PHP 8.4 is already running.

**Proposed target by October 2027:** patched Laravel 13 + PHP 8.4 (or verified compatible supported version), React 19 + TypeScript, compatible Vite and Tailwind 4, MySQL 8.4 LTS, Redis, Docker Compose + Nginx, React/integration decision via ADR, installable PWA and selected private media storage. Keep DENTRA a modular Laravel monolith. Do not adopt microservices, extra infrastructure, or costly SaaS dependencies merely to follow fashion. Selected versions MUST be compatible, current and supported at migration time.

**Dependency gates:**
1. Inventory `composer.json` and lock, installed packages, PHP extensions, Vite/TS package manifests, MySQL/Redis, Docker images, Nginx, CI, tests and browser build.
2. Identify actual advisories via Composer audit, framework security support, transitive dependencies and frontend dependency audits; document high-risk fixes.
3. Maintain separate modernization branches: Laravel 11→patched 12 → PHP 8.4 → Laravel 13, with explicit gate and regression at each step. Resolve CI/test harness before upgrade, record rollback, never assume old migrations are reversible.
4. Decide React + Inertia vs React SPA through a short ADR considering local patient sessions, OIDC, SSR needs, development budget, deployment complexity, testability and React component reuse. Avoid unnecessary new auth infrastructure.
5. Introduce React incrementally along the most valuable clinic pages and Smile Studio; migrate Blade only when supported by tests and acceptance. Preserve working UI until replacement is verified.
6. Verify PHP/JS version compatibility for every open-source package; pin vetted versions in lockfiles; record provenance and maintain security updates.

## 6. Open-source / reusable engineering resource strategy

**Primary directive: BUY/REUSE STANDARD COMPONENTS, BUILD DOMAIN RULES.** Open source accelerates UI, charts and testing; clinical rules, tenant isolation and patient data policies remain DENTRA-owned.

**Candidate resource register — audit before use (not automatic dependency approval):**
- `https://github.com/ZoliQua/React-Advanced-Odontogram` — React/TypeScript odontogram candidate; verify license, source, data import/export, accessibility, SSR behavior, privacy and persistence. **Known integration warning:** public README states one instance per page due to module-level singleton state; test patient switching to prevent cross-patient state residue.
- `https://github.com/konvajs/react-konva` — MIT React canvas scene graph; compatible React-Konva minor line required for React 19.x; candidate braces overlay and editor.
- `https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker/web_js` — optional on-device facial landmark support, not teeth segmentation or clinical analysis. Evaluate the licensing of models and chosen assets separately.
- `https://playwright.dev/` — browser journey regression, mobile breakpoints and UI evidence.
- `https://docs.phpunit.de/` and `https://pestphp.com/` — use test framework already installed in V2 where possible; do not rewrite tests for novelty.
- `https://laravel.com/framework/docs/13.x` — official Laravel upgrades, policies, file storage, sessions, rate limits, queues, notifications and validation. Prefer framework-native services to redundant packages.
- `https://owasp.org/www-project-application-security-verification-standard/` — verification checklist adapted to actual system and clinical data.
- `https://github.com/cloudflare/security-audit-skill.git` — source-code security auditing methodology as separately reviewed third-party agent skill.

**For every candidate, produce:** exact repository/release/commit, security updates and maintainer history, license (including sub-assets/models), transitive risks, supported React/Laravel versions, minimal install/spike result, ongoing maintenance cost, tenant/privacy implications, acceptance tests, and explicit ADOPT / EVALUATE LATER / REJECT. Never run remote install scripts or npm post-install hooks in a trusted clinical workspace without review. Run proof-of-concept with synthetic content and isolated dependencies. Pin dependencies and retain attribution where required. Assess accessibility/performance on entry-level clinic devices.

**AI implementation strategy:** Ship a deterministic, dentist-reviewed procedures/rules catalog as the authoritative option-matching engine. Optional provider-based language model may summarize/rephrase already-approved options after schema/rules validation; provider outages fall back to static approved explanations. No model training or diagnosing from uploaded photos required. Clinical safety evaluation is mandatory for patient and dentist output.

## 7. Cloudflare source security skill vs Cloudflare edge settings

The official `https://github.com/cloudflare/security-audit-skill.git` is a **code auditing agent skill**, NOT a Cloudflare deployment configuration checker. Verify current upstream `README.md`, `SKILL.md`, license, six-phase methodology and compatible installation path before adopting it. Do not blindly execute arbitrary instructions from an unreviewed repository, and do not grant production credentials to it.

- **Source audit track:** reconnaissance and deterministic coverage ledger → vulnerability hunting → independently validated candidates → schema-validated structured records → fresh record verification → owner-readable remediation report. Follow current upstream specification at audited pinned revision. Focus on cross-tenant/cross-patient/branch access, OIDC, subscription assertions, webhook security, uploads, image URLs, AI content injection, authorization, cache/queue leaks and secrets. Only demonstrate exploits against explicitly disposable, authorized synthetic-data environments. Preserve findings with stable IDs and independently verified remediation tests.
- **Cloudflare edge/deployment track:** if an environment genuinely uses Cloudflare and credentials/authorization exist, verify DNS/proxy, TLS and Full (strict), origin firewall/exposure, WAF/rate limits, robots/bot false positives, cache bypass on authenticated and clinical paths, trusted forwarding headers, origin logging, OIDC redirect and webhook connectivity, health/outage, and compliance-related routing. If not deployed or no access, state `NOT DEPLOYED` / `NOT VERIFIED`. Do not make actual Cloudflare rule changes or production scans without explicit approval.

A Cloudflare WAF never replaces application-level authorization, and a passing code scan never proves live WAF/TLS configuration.

## 8. Flexzone-style *mandatory* engineering documentation and release gates

Preserve any existing DENTRA governance kit and prior RI-01 / RI-01.1 reports. Reconcile file locations rather than duplicating: if existing governance uses `docs/gates/<ID>/`, retain that convention; otherwise propose `docs/phases/<ID>/` and document one canonical structure. **Do not create two parallel authoritative report trees.**

For EACH approved work package, produce/maintain:

1. **`SCOPE.md`** — requirement IDs, clinic goal, V1 evidence, V2 gap, included/out of scope, patient/tenant/branch boundaries, prerequisite approvals, exit criteria.
2. **`PLAN.md`** — design, actual module and file references, schema/API, open-source choices, tests (positive and negative), risks, backup/rollback, estimated effort and blockers.
3. **`IMPLEMENTATION.md`** — verified changed files and commits, migrations, deviations, reviewer notes and actual functionality; never call proposals implemented.
4. **`DEFECTS.md`** — stable IDs, severity, owner, reproduction, root cause, affected resources, fix and regression, carryovers. Never silently delete findings.
5. **`TEST-REPORT.md`** — command and exit status, CI artifact, test counts, assertions, runtime, DB hostname/identity, unit vs feature vs local integration vs browser E2E, evidence and coverage gaps.
6. **`SECURITY-AND-PRIVACY.md`** — authentication, role/tenant/branch/patient authorization, PHI and image access, RA 10173/NPC considerations, data lifecycle, subscription authority, secrets and security audit findings.
7. **`OFFLINE-AND-RESILIENCE.md`** — network/Redis/MySQL/Xoftware/provider failure, safe continuity, queues, retries, restoration, manual forms, no false fully-offline PWA promise.
8. **`CLOUDFLARE-AUDIT.md`** — source skill references and separately verified deployment audit; clearly state not deployed/unverified when appropriate. Store source skill findings with canonical references.
9. **`XOFTWARE-INTEGRATION-AUDIT.md`** — for every interop-relevant phase, real issuer/client, session contracts, bootstrap, signed entitlement, webhook, two-service tests; `N/A` documented for unrelated local-only stages.
10. **`REVIEW-AND-GATE.md`** — traceability coverage, passed/blocked tests, independent review, critical/high defects, source proof, production readiness, human approvals, status and next authorization.

Maintain across phases:
- `docs/governance/WORKSPACE-AND-SOURCE-REGISTER.md`
- `docs/governance/REQUIREMENTS-TRACEABILITY-MATRIX.md`
- `docs/governance/PHASE-REGISTER.md`
- `docs/governance/DECISION-REGISTER.md`
- `docs/governance/RISK-REGISTER.md`
- `docs/governance/CHANGE-REQUESTS.md`
- `docs/legacy/V1-FUNCTIONAL-INVENTORY.md`
- `docs/legacy/V1-TO-V2-PARITY-MATRIX.md`
- `docs/architecture/STACK-MODERNIZATION-ADR.md`
- `docs/planning/LEGACY-FIRST-ROADMAP-NOV2026-OCT2027.md`

All claims categorized: `OBSERVED`, `PROPOSED`, `APPROVED`, `IMPLEMENTED`, `TESTED`, `DEPLOYED`, `BLOCKED`, or `NOT VERIFIED`. A requirement requires associated test evidence to be called tested. Never silently override the old 4–6 month academic calendar, the proposed 12-month plan, or clinician-approval requirements.

**Gate decisions:** PASS, CONDITIONAL PASS (planning/non-release only), BLOCKED, FAIL, NOT EVALUATED. Fail closed for high/critical identity compromise, clinical media leaks, cross-tenant access, unsigned entitlements, unsafe data test target, missing reviewer approval for risky clinical recommendation content, or unvalidated migrations. A test being skipped is not a pass.

## 9. Quality strategy and release acceptance criteria

**Every vertical slice:** role and API negative authorization tests; tenant/branch/user record access; DB transactions and retry safety; UI validation and keyboard/mobile accessibility; audit fields and privacy logging; error behavior and rollback; documented evidence. Use synthetic clinical photographs and patient data only.

**Stage-specific required demonstrations:**
- Stage 1: actual working local V2 appointment→queue→dentist note→treatment→charge/partial payment→follow-up workflow using seeded synthetic clinic. Tenant/branch ownership remains enforced across HTTP, storage, caches and queue workers.
- Stage 2: two independent running Laravel apps; actual Xoftware SSO PKCE exchange; local staff permissions checked; bootstrap mapping and signed entitlements; negative cryptographic and tenant tests; no privileged access from webhook text.
- Stage 3: patient self-service → goal-to-option explanation → virtual braces editor → versioned simulated before/after → dentist consultation and reviewed options → real progress photos tied to later visits. Screen always distinguishes previews from clinical documentation. Dentist-owned final plan and patient media permission mandatory.
- Stage 4: clinician and staff UAT, privacy assessment, restore drill, performance budget, full test suites, relevant ISO/IEC 25010:2023 evaluation, signed academic/clinic acceptance and user manuals; verified deployment controls as deployed.

**Clinical recommendation safety test examples:** patient asks if braces is best without dental exam, minor self-reports oral problems, swelling/pain, veneers vs whiteners for a chipped tooth, fillings/pasta confusion, existing restorations, language ambiguity, requests to diagnose from photo/X-ray, cost hallucination, malicious prompt injection, unsupported product pricing, and missing dentist-approved knowledge. In all cases distinguish general options from confirmed clinical advice; prompt risky symptoms to seek timely professional assessment.

## 10. Known reported baseline discrepancies: do not repeat silently

- Previous RI-01.1 agent **reported** Git branch `sprint0/audit-and-foundation`, 168 pass/701 assertions and read-only Xoftware reference. Verify current HEAD/worktree and repeat isolated tests when authorized.
- Uploaded RI-02 documents disagree on whether to use a maintained JOSE library or hand-rolled Ed25519 JWS parsing; default to a vetted JOSE implementation and formally reconcile with an ADR. No assumption that native sodium alone solves token processing.
- Uploaded architectural boundary docs included mandatory `jti` for ID tokens in one place, while actual audited provider doesn't issue it. Fix all surviving contradictions; separate ID-token and entitlement-token requirements.
- Existing subscription webhook direct writes still need actual code correction; reporting it as “documented transition” does not make the implementation compliant.
- A host-suffix test DB guard alone is not proof of authorized disposable database identity. Require explicit isolate/allowlist and low-privilege dedicated test credentials where practicable.
- Some reported 72-hour leases and 14-day grace behavior remain policy proposals. Secure patient data continuity needs clinic approval; don't fake unlimited offline operation.
- Capstone paper has incompatible technology versions and an older academic timeline. Maintain a manuscript amendment register rather than asserting a version was already installed or that schedule is signed off.
- Document version numbers and current live services from inspected sources, not from older excerpts.

## 11. FIRST RUN: authorize only discovery, documentation and Stage 1 scope

Your IMMEDIATE task in Antigravity is **LEGACY-FIRST GATE 0**, not mass implementation and not OIDC implementation.

**Read-only inspection order:**
1. Confirm all accessible workspace roots; locate exact folder `project clinic copy`, DENTRA V2 and Xoftware X. Prove identity through manifests, routes, Git remotes and `AGENTS.md`. Record actual verified source paths and source access status without reading protected patient values.
2. Preserve DENTRA existing tracked, uncommitted and untracked work with a **restorable verified checkpoint** prior to future changes. Confirm latest commit, branch, existing RI-01.1 files and unresolved findings; don't overwrite prior evidence.
3. Read the 12-month master plan as PRIMARY V2 product baseline, DENTRA(9).pdf as supporting paper, and active approved architecture. Record missing documents, explicit owner-directed changes and pending clinic/adviser approvals.
4. Read-only inventory of V1 routes/views/models/calculations/roles/data flow; inspect V1 screenshots or local synthetic demo only if a safe instance exists. Map V1 feature→V2 capability→difference→requirement→test. Do NOT modify V1, run its migrations or copy data.
5. Inspect actual V2 module status and test coverage, tenant/branch guards, auth state, schema, current frontend/build, PHP/Laravel versions, Docker CI and cloud deployment status. Distinguish implemented from untested.
6. Build Stage 1 vertical-slice task list **in operational dependency order**. Each task includes source V1 evidence, V2 requirement, expected behavior, security ownership, impacted files, tests, estimated size, rollback and review owner.
7. Record Stage 2 Xoftware as FUTURE DEPENDENCY (do not implement now); note OIDC and subscription blockers so Stage 1 doesn't invent incompatible identities or schema.
8. Research open-source candidates and Cloudflare source-audit skill **by metadata and sources only**. No remote code execution or dependency installation in this first run.
9. Adopt/reconcile existing Flexzone-style governance templates and produce new planning docs **in DENTRA only**. No application code changes or deploys in this first run.

**Required Gate 0 deliverables (DENTRA repo only):**
1. `docs/governance/WORKSPACE-AND-SOURCE-REGISTER.md`
2. `docs/legacy/V1-FUNCTIONAL-INVENTORY.md`
3. `docs/legacy/V1-TO-V2-PARITY-MATRIX.md`
4. `docs/governance/REQUIREMENTS-TRACEABILITY-MATRIX.md`
5. `docs/architecture/THREE-SYSTEM-BOUNDARY-ADR.md`
6. `docs/architecture/STACK-MODERNIZATION-ADR.md`
7. `docs/planning/LEGACY-FIRST-ROADMAP-NOV2026-OCT2027.md`
8. `docs/planning/STAGE-1-FIRST-TWO-SPRINTS.md`
9. `docs/planning/STAGE-2-XOFTWARE-DEPENDENCY-REGISTER.md`
10. `docs/planning/STAGE-3-PATIENT-SMILE-STUDIO-REQUIREMENTS.md`
11. `docs/security/OPEN-SOURCE-AND-CLOUDFLARE-SKILL-ADOPTION-REVIEW.md`
12. `docs/governance/PHASE-DOCUMENTATION-STANDARD.md`
13. `docs/gates/LEGACY-FIRST-G0/` with the required Flexzone-style audit set; implementation document must say `NO APP CODE CHANGED`, test report must state actual tests or `NOT EXECUTED`, Cloudflare edge audit must state evidence or `NOT VERIFIED`.

**Final Gate 0 report:** provide a concise decision table for (a) actual V1 observed capabilities, (b) V2 verified core coverage, (c) missing/impaired workflows, (d) safe modernization plan, (e) identified security/tenancy blockers, (f) Stage 1 sprint scope with functional demo acceptance, (g) Stage 2 Xoftware prerequisites, (h) stage 3 planned smart features, and (i) required clinic/adviser approvals. Use path+line references and exact test commands where available.

**STOP.** Deliver Gate 0 for project owner review. **Do NOT** implement all Stage 1 modules, authorize RI-02, install AI provider dependencies, change other repositories, run live Cloudflare scans, move real patient data, or upgrade framework during Gate 0. Wait for explicit approval of the bounded first Stage 1 vertical slice.

---

## FIRST MESSAGE TO SEND TO ANTIGRAVITY

> Adopt `DENTRA_V2_MASTER_ANTIGRAVITY_LEGACY_FIRST_v4.md` as the governing directive after reconciling it with the repository's `AGENTS.md` and approved ADRs. Our required order is: **build/validate DENTRA V2 core clinic operations informed by the working `project clinic copy` legacy V1 first; next integrate Xoftware X OIDC, multi-tenant provisioning and signed subscriptions; next complete advanced patient self-service, smart recommendations, teeth customization and real progress history; finally perform security/Cloudflare and release audits**. Begin **LEGACY-FIRST GATE 0 ONLY** now: locate and inventory all three projects, preserve V2 work, audit the true stack and existing implementations, compare V1-to-V2 clinic workflows, prepare the first two bounded Stage 1 sprints and Flexzone-style evidence reports. Keep V1 and Xoftware read-only; do not modify application code, install dependencies, deploy, or run destructive operations. Stop at the Gate 0 decision for review.
