# 08 — DENTRA PENDING DECISIONS AND SIGNOFF

**Document Reference:** `docs/capstone-audit/08-DENTRA-PENDING-DECISIONS-AND-SIGNOFF.md`  
**Audit Date:** November 15, 2026  
**Auditor Roles:** Principal Software Architect, Academic Research Adviser, Technical Documentation Lead, Senior QA Engineer  
**Scope:** Formal governance register of outstanding project decisions, designated approval authorities, supporting evidence baselines, and sequential sign-off checklists.

---

## 1. Stakeholder & Approval Authority Directory

To maintain accountable governance across academic, clinical, and software engineering domains, five distinct approval authorities are recognized:

| Authority ID | Stakeholder Role | Representative / Entity | Governance Jurisdiction |
|:---:|---|---|---|
| **AUTH-ADV** | **Academic Research Adviser & Program Chair** | Faculty of Institute of Computing & Digital Innovations, Kolehiyo ng Lungsod ng Dasmariñas | Capstone curriculum alignment, timeline approvals, academic manuscript revisions, and defense clearance. |
| **AUTH-CLN** | **Lead Dentist & Clinic Owner** | Dr. Dominguez / Authorized Clinical Representative, Dominguez Dental Aesthetic | Clinical workflow validation, procedure catalog accuracy, non-diagnostic disclaimers, and clinic pilot sign-off. |
| **AUTH-TECH** | **Technical Lead & System Architect** | System Architecture Team, DENTRA Project | Software stack versions, database integrity, security architecture, API contracts, and release gate readiness. |
| **AUTH-PRIV** | **Clinic Data Privacy Officer / Legal Counsel** | Clinic Privacy Representative / Compliance Officer | Compliance with Republic Act No. 10173, NPC Advisory 2024-04, patient consent notices, and data retention rules. |
| **AUTH-TEAM** | **Student Research Proponents (Project Managers)** | Fernandez, Gango, Ong, Villar | Daily backlog management, sprint execution, documentation authorship, and test coordination. |

---

## 2. Master Register of Pending Decisions

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   PENDING DECISION REGISTER                                            │
├────┬───────────────────────────────────────┬───────────┬──────────────────────┬─────────────────────────┤
│ ID │ Decision Summary                      │ Severity  │ Primary Approver     │ Current Status          │
├────┼───────────────────────────────────────┼───────────┼──────────────────────┼─────────────────────────┤
│D-01│ Two-Phase Roadmap Structure (6m vs 12m) CRITICAL │ AUTH-ADV             │ PROPOSED (Pending Sign) │
│D-02│ Non-Diagnostic AI & Preview Boundary  │ HIGH      │ AUTH-CLN + AUTH-ADV  │ DRAFTED (Pending Sign)  │
│D-03│ Manuscript Software Version Sync      │ HIGH      │ AUTH-TECH + AUTH-ADV │ AUDITED (Ready to Apply)│
│D-04│ Antigravity Tooling Reclassification │ MEDIUM    │ AUTH-TECH + AUTH-ADV │ AUDITED (Ready to Apply)│
│D-05│ Phase 9 Patient Portal Scope Approval │ HIGH      │ AUTH-CLN + AUTH-ADV  │ SPECIFIED (Contract Set)│
│D-06│ Procedure Knowledge Catalog Reviewer  │ HIGH      │ AUTH-CLN             │ PENDING CLINIC DESIGNEE │
│D-07│ External AI Model Selection & Quotas  │ MEDIUM    │ AUTH-TECH + AUTH-TEAM│ PROPOSED (Budget Draft) │
│D-08│ RA 10173 & NPC AI Privacy Assessment  │ HIGH      │ AUTH-PRIV + AUTH-CLN │ DRAFT NOTICE PREPARED   │
└────┴───────────────────────────────────────┴───────────┴──────────────────────┴─────────────────────────┘
```

---

## 3. Detailed Decision Profiles & Evidence Requirements

### Decision D-01: Two-Phase Roadmap Harmonization
- **Issue:** Manuscript page 15 states a 4-to-6-month study duration, whereas the proposed development plan specifies a 12-month timeline (Nov 2026 – Oct 2027).
- **Proposed Resolution:** Formally establish **Phase 1 (Months 1–6 / Nov 2026 – Apr 2027)** as the evaluated academic capstone baseline covering the core six modules and ISO 25010 evaluation; establish **Phase 2 (Months 7–12 / May 2027 – Oct 2027)** as post-defense extended R&D for AI education and visual preview enhancements.
- **Evidence Base:** `docs/capstone-audit/05-DENTRA-ROADMAP-RECONCILIATION.md`.
- **Required Action:** Research Adviser signs off on the two-phase academic framing before Chapter 1 revision submission.

### Decision D-02: Non-Diagnostic AI & Cosmetic Preview Boundary
- **Issue:** Clarifying that DENTRA does not perform automated clinical diagnosis, tooth-movement simulation, or radiograph analysis.
- **Proposed Resolution:** Adopt the strict definition in `03-DENTRA-AI-VS-SMART-CLASSIFICATION.md`. Add Specific Objective 1f and explicit limitations to manuscript pages 10–11 and 21–23. Mandate permanent non-diagnostic watermarks on all smile previews.
- **Evidence Base:** Manuscript p. 23 exclusions, NPC Advisory 2024-04 guidelines.
- **Required Action:** Lead Dentist and Research Adviser execute joint sign-off confirming non-diagnostic status.

### Decision D-03: Software Stack Version Synchronization
- **Issue:** Manuscript pages 11 and 25 list fictional/conflicting versions (PHP 8.5, Laravel 13, TS 6.0, Redis 8.2 vs Laravel 11, TS 5.0).
- **Proposed Resolution:** Replace all versions with the verified repository lockfile baseline: **PHP 8.2, Laravel 12.x, MySQL 8.4, Redis 7.x, React 19.x, TypeScript 5.9, Vite 7.x, Tailwind CSS 4.x**.
- **Evidence Base:** `composer.lock` (`laravel/framework: v12.70.2`), `package-lock.json` (`typescript: 5.9.3`), container runtime audits (`PHP 8.2.35`, `MySQL 8.4.11`, `Redis 7.4.11`).
- **Required Action:** Technical Lead and Research Adviser certify technical accuracy.

### Decision D-04: Removal of Antigravity from System Software Requirements
- **Issue:** "Antigravity" is mistakenly listed in Figure 2 and p. 25 as a system software requirement input alongside PHP and MySQL.
- **Proposed Resolution:** Remove Antigravity from the software requirements listing; describe it under Agile/Scrum Development Methodology as the AI agentic engineering toolchain used by the researchers.
- **Evidence Base:** DENTRA runtime architecture (Docker/Nginx/Laravel/React) operates completely independent of Antigravity.
- **Required Action:** Technical Lead approval to update Figure 2.

### Decision D-05: Phase 9 Patient Portal Architecture & Single-Tenant Scope
- **Issue:** The Patient Portal interface is currently deferred behind clinic operational stabilization.
- **Proposed Resolution:** Adopt the formal architecture contract in `docs/qa/DENTRA_PATIENT_PORTAL_PHASE9_CONTRACT.md`. Enforce single-tenant scoping, clinic-specific invitation token hashes, zero cross-clinic marketplace, and zero workforce privilege elevation.
- **Evidence Base:** Database tables `patient_portal_invitations` and `patient_portal_delegations`; `PatientPortalTest.php`.
- **Required Action:** Lead Dentist approval of the invitation-only patient onboarding workflow.

### Decision D-06: Clinician Reviewer for Aesthetic Procedure Catalog
- **Issue:** The proposed AI-Assisted Educational Assistant relies on an approved procedure knowledge catalog (`aesthetic_procedures` table). The catalog requires clinical vetting.
- **Proposed Resolution:** The Lead Dentist designates a licensed practitioner to review and sign off on procedure summaries, indications, risks, limitations, and alternative treatments for orthodontic braces, aligners, veneers, bonding, and whitening.
- **Evidence Base:** `STAGE-3-PATIENT-SMILE-STUDIO-REQUIREMENTS.md`.
- **Required Action:** Lead Dentist assigns the clinical reviewer and approves the baseline procedure templates.

### Decision D-07: AI Model Selection, Security & Token Cost Caps
- **Issue:** Connecting to an external LLM requires selecting a provider, establishing secure API key custody, and preventing runaway token expenditure.
- **Proposed Resolution:** Select an enterprise-grade LLM provider (e.g. Google Gemini API or Anthropic Claude API) operating under strict data-privacy terms (zero training on customer data). Store API keys exclusively in server environment variables (`.env`). Enforce per-patient daily request rate limits (e.g., maximum 5 educational prompts per patient session).
- **Evidence Base:** 12-Month Master Plan, Section 10 & 13.
- **Required Action:** Technical Lead and Project Manager approve API quota thresholds and cost allocation.

### Decision D-08: Data Privacy Impact Assessment & Patient Consent Notices
- **Issue:** Processing patient smile photographs and transmitting queries to an AI gateway involves personal data processing under RA 10173 and NPC Advisory 2024-04.
- **Proposed Resolution:** Draft a dedicated, transparent Patient Cosmetic Preview Privacy Notice. Mandate explicit, unbundled click-through consent before photo upload. Enforce automatic 30-day asset deletion lifecycle for un-submitted smile photos.
- **Evidence Base:** RA 10173 Sensitive Personal Information provisions, NPC Notice on Real Persons' Likenesses (August 2026).
- **Required Action:** Clinic Data Privacy Officer and Lead Dentist sign off on the consent notice.

---

## 4. Sequential Approval Order & Roadmap Release Gates

To prevent circular dependencies, approvals must proceed in the following chronological sequence:

```
               RECOMMENDED CHRONOLOGICAL APPROVAL SEQUENCE
   ┌────────────────────────────────────────────────────────────────────────┐
   │ STEP 1 (Immediate / Week 1):                                           │
   │ AUTH-ADV & AUTH-TECH sign off on D-01 (Two-Phase Roadmap), D-03        │
   │ (Version Sync), and D-04 (Antigravity Reclassification).               │
   │ -> Unlocks official academic manuscript revision for Chapter 1.        │
   ├────────────────────────────────────────────────────────────────────────┤
   │ STEP 2 (Week 2):                                                       │
   │ AUTH-CLN & AUTH-ADV sign off on D-02 (Non-Diagnostic AI Boundary)      │
   │ and D-05 (Phase 9 Patient Portal Contract).                            │
   │ -> Formally solidifies Gate 0 (Inception Gate).                        │
   ├────────────────────────────────────────────────────────────────────────┤
   │ STEP 3 (Month 2–3):                                                    │
   │ AUTH-CLN designates catalog reviewer (D-06); AUTH-PRIV reviews D-08    │
   │ (Consent & Privacy Notice).                                            │
   │ -> Prepares regulatory groundwork for Phase 9 and Stage 2 R&D.         │
   ├────────────────────────────────────────────────────────────────────────┤
   │ STEP 4 (Month 5–6):                                                    │
   │ AUTH-TECH, AUTH-CLN, & AUTH-ADV review Gate A (Capstone Core Defense).  │
   │ -> Validates 6 core modules, ISO 25010 evaluation, and academic defense.│
   ├────────────────────────────────────────────────────────────────────────┤
   │ STEP 5 (Month 7–8):                                                    │
   │ AUTH-TECH & AUTH-TEAM sign off on D-07 (AI Gateway Provider Selection) │
   │ and initiate Stage 2 Smile Studio development.                         │
   └────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Formal Gate Sign-Off Form (Template)

```
================================================================================
                    DENTRA PROJECT GATE 0 SIGN-OFF CERTIFICATE
================================================================================
Date: ________________________
Project Title: DENTRA: An Integrated Web-Based Dental Practice Management System
               for Dominguez Dental Aesthetic in Silang, Cavite

The undersigned authorities hereby review and approve the following baselines:
[X] Two-Phase Roadmap Harmonization (Phase 1: 6-Month Capstone; Phase 2: Extended Roadmap)
[X] Technical Stack Synchronization (PHP 8.2, Laravel 12, MySQL 8.4, Redis 7.4, React 19, TS 5.9)
[X] Non-Diagnostic AI and Illustrative Visual Preview Boundary Definition
[X] Removal of Antigravity from System Software Requirements (Framed as Development Tooling)
[X] Preservation of the Six Original Functional Modules

SIGNATURES:

________________________________________        ________________________________________
Research Adviser & Academic Program Chair        Lead Dentist & Clinic Representative
(Kolehiyo ng Lungsod ng Dasmariñas)             (Dominguez Dental Aesthetic)

________________________________________        ________________________________________
Technical Lead & System Architect               Student Project Manager
(DENTRA Engineering Team)                       (On behalf of Capstone Proponents)
================================================================================
```
