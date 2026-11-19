# 05 — DENTRA ROADMAP RECONCILIATION

**Document Reference:** `docs/capstone-audit/05-DENTRA-ROADMAP-RECONCILIATION.md`  
**Audit Date:** November 15, 2026  
**Auditor Roles:** Principal Software Architect, Academic Research Adviser, Technical Documentation Lead, Senior QA Engineer  
**Scope:** Alignment of academic deadlines, project management schedules, and engineering deliverables.

---

## 1. Multi-Source Roadmap Comparison

Three distinct project roadmaps currently exist across project artifacts:

| Dimension | 1. Approved Academic Manuscript (`DENTRA (1).pdf`, p. 15) | 2. Obsidian Vault WS1 Parity Roadmap (`01-WS1-DENTRA/Roadmap.md`) | 3. Proposed 12-Month Master Plan (`DENTRA_12_Month_AI_Development_Master_Plan_v1.docx`) |
|---|---|---|---|
| **Stated Duration** | **4 to 6 Months** (Academic Term) | Dependency-driven milestones (Phases 0–7) | **12 Months** (November 2026 – October 2027) |
| **Primary Scope** | Six core practice management modules for Dominguez Dental Aesthetic | Legacy-first functional parity, multi-role governance, and SQL data migration | Six core modules + AI-Assisted Aesthetic Education + Virtual Smile Studio + X-ray workflow |
| **Release Standard** | ISO/IEC 25010:2023 evaluation + User manual | Staging browser verification + Operator sign-off (`10-CLINIC-OPERATOR-UAT-PACK.md`) | Four progressive release gates (Gate 0, Gate A, Gate B, Gate C, Gate D) |
| **Academic Approval** | **Approved Planning Baseline** for Capstone 1 | Internal engineering backlog | **PROPOSAL ONLY** (Requires formal adviser & clinic sign-off) |

---

## 2. Actual Technical Implementation Status (November 15, 2026)

Based on direct repository verification in `/home/zendrick/projects/Clinic` (Git HEAD `92af1ed` on `feat/ws1-019-role3-doctor-dcc-finalization`, staging commit `e322d05b` / runtime `1de926f3`):

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                 CURRENT DENTRA V2 IMPLEMENTATION STATUS                     │
├───────────────────────┬──────────────────────┬──────────────────────────────┤
│ Milestone / Role      │ Git Baseline Commit  │ Verification Status          │
├───────────────────────┼──────────────────────┼──────────────────────────────┤
│ Legacy Parity Core    │ 52d00fb (WS1-012)    │ Verified Local Docker & VPS  │
│ Super Admin (Role 1)  │ 1afce9f (WS1-019)    │ Verified Staging (Gate 14)   │
│ Clinic Admin (Role 2) │ 01923ff (WS1-019)    │ Verified Staging Playwright  │
│ Doctor DCC (Role 3)   │ 0445096 (WS1-019)    │ Verified Staging Playwright  │
│ Subscription Sync     │ cbd38fa (WS1-020)    │ Verified Staging SSE/Webhook │
│ Receptionist (Role 4) │ Core Routes Live     │ Queued for final polish      │
│ Patient Portal (Role 5│ Schema & Invariants  │ Frontend UI Deferred (Ph 9)  │
│ AI & Smile Studio     │ Zero Code Authored   │ Proposed (Awaiting Approval) │
└───────────────────────┴──────────────────────┴──────────────────────────────┘
```

The engineering progress has already surpassed the initial monolithic prototype stage by establishing a robust, multi-tenant, capability-governed foundation.

---

## 3. Harmonized Two-Phase Delivery Model

To eliminate the conflict between the approved 4-to-6-month academic curriculum and the proposed 12-month commercial vision, DENTRA is formally structured into **two distinct, sequential delivery phases**:

```
                                  DENTRA ROADMAP
   ══════════════════════════════════════════════════════════════════════════════
   PHASE 1: ACADEMIC CAPSTONE CORE (Months 1–6: Nov 2026 – Apr 2027)
   ──────────────────────────────────────────────────────────────────────────────
   M1: Requirements & Security Baseline Inventory
   M2: Role-Based Accounts & Multi-Tenant Access Hardening
   M3: Appointments, Conflict Checking & Queue Stabilization
   M4: Electronic Dental Records, Odontogram & Attachments
   M5: Invoicing, Installment Packages & Maya Reconciliation
   M6: Patient Portal Core UI, PWA Shell & ISO 25010 Quality Evaluation
   ★ EXIT: CAPSTONE DEFENSE, USER MANUAL & IMPLEMENTATION PLAN (Gate A)
   ══════════════════════════════════════════════════════════════════════════════
   PHASE 2: EXTENDED INNOVATION & AI PILOT (Months 7–12: May 2027 – Oct 2027)
   ──────────────────────────────────────────────────────────────────────────────
   M7: Approved Procedure Catalog & AI Educational Gateway MVP
   M8: Virtual Smile Studio 2D Canvas/SVG Bracket Overlay
   M9: Consultation Request Handoff & AI Adversarial Safety Evaluation (Gate B)
   M10: Whitening Preview & Enhanced Accessibility
   M11: Comprehensive Privacy Audit, Cloudflare Hardening & Pilot UAT (Gate C)
   M12: Multi-Branch Pilot Deployment & Commercial Handoff (Gate D)
   ══════════════════════════════════════════════════════════════════════════════
```

### Key Academic Safeguards:
1. **Academic Defense Readiness at Month 6 (Gate A):** The team can defend the capstone on schedule in April 2027 using the complete, integrated six-module platform without being dependent on unapproved AI features.
2. **Post-Defense Scope Safety:** The AI-Assisted Aesthetic Education and Virtual Smile Studio capabilities are clearly marked as **Stage 2 extended research enhancements**. If academic guidelines prohibit extending the capstone beyond term limits, Phase 1 represents a fully completed, defensible degree project.

---

## 4. Formal Release Gates & Exit Criteria

| Release Gate | Target Month | Required Deliverables | Mandatory Exit Criteria |
|---|---|---|---|
| **Gate 0** *(Inception)* | **Month 1 (Nov 2026)** | System truth baseline, conflict matrix, code inventory, clinic interview notes. | Signed adviser approval on non-diagnostic AI boundary and two-phase roadmap. |
| **Gate A** *(Capstone Release)* | **Month 6 (Apr 2027)** | Six original modules integrated, PWA installation verified, ISO/IEC 25010 evaluation complete, academic manuscript finalized. | Zero open critical/high defects; successful multi-role clinic rehearsal; capstone panel defense sign-off. |
| **Gate B** *(Aesthetic Preview)* | **Month 9 (Jul 2027)** | Dentist-reviewed procedure catalog, AI Gateway with safety guardrails, 2D Smile Studio Canvas overlay. | 100% pass rate on 100 adversarial clinical safety test prompts; prominent non-diagnostic watermark confirmed. |
| **Gate C** *(Privacy & Pilot)* | **Month 11 (Sep 2027)** | NPC Advisory 2024-04 privacy impact assessment, backup restoration rehearsal, multi-device performance audit. | Zero unencrypted PHI in AI payloads; clinic DPO and lead dentist sign-off for pilot testing. |
| **Gate D** *(Commercial Handoff)*| **Month 12 (Oct 2027)** | User manuals, deployment runbooks, pilot evaluation report, final production handover. | Signed clinic acceptance; verified disaster recovery drill; clean production cutover. |

---

## 5. Risk Assessment & Contingency Fallback Plan

| Risk Event | Severity | Probability | Fallback / Recovery Plan |
|---|:---:|:---:|---|
| **Panel Rejects 12-Month Schedule** | CRITICAL | HIGH | Default immediately to Phase 1 (6-Month Capstone Scope). Present AI and Smile Studio as "Future Work and Post-Academic Roadmap" in Chapter 5 of the manuscript. |
| **AI LLM Hallucinates or Diagnoses** | HIGH | MEDIUM | Immediately disable generative LLM endpoint. Fall back to deterministic, static display of dentist-approved catalog text (`aesthetic_procedures` table). |
| **2D Bracket Overlay Misaligns** | MEDIUM | HIGH | Retain manual user-positioning controls (drag/scale/rotate). Never promise automated per-tooth segmentation with simple face-detection libraries. |
| **Internet Connectivity Failure** | MEDIUM | HIGH | Enforce the manuscript's documented **Manual Contingency Procedure** (physical paper forms, followed by reconciliation upon reconnection). Display clear offline warning banner. |
| **Patient Portal Scope Creep** | HIGH | MEDIUM | Strictly enforce anti-marketplace rules: invitation-only access, single-tenant scoping, zero cross-clinic directory, zero patient access to clinical staff tools. |
