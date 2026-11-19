# DENTRA V2 — Permanent Quality Control Charter (Phase A & B)

**Document Version:** 1.0.0  
**Effective Date:** 2026-11-19  
**Target Repository:** `/home/zendrick/projects/Clinic` (Workstream 1 / DENTRA V2)  
**Author / Auditor:** Permanent Quality Control Swarm (`qc-visual-ux-resp` & `qc-be-db-sec-perf`)  
**Status:** Approved Operational Charter  

---

## 1. Executive Mission & Purpose

The **Permanent Quality Control (QC) Framework** establishes the authoritative, continuous verification standards for **DENTRA V2**. DENTRA V2 is an enterprise clinical dental platform delivering multi-branch management, chairside clinical workflows, appointment scheduling, electronic health records (EHR), dental billing, and compliance monitoring.

As DENTRA transitions from Stage 7 (Security Hardening, Public Acceptance & Multi-Tenancy Governance) into **Stage 8 (Mobile First Transformation & Production Polish)**, quality control is not an afterthought or intermittent review—it is an independent, permanent governance gate.

This charter codifies:
1. **Phase A (Baseline Audit):** Objective programmatic measurement, multi-viewport visual audits, routing inventories, and defect classifications prior to Stage 8 code modifications.
2. **Phase B (Continuous Quality Assurance):** The permanent regression prevention and quality gating mechanism that governs every subsequent change, commit, and release.

---

## 2. Scope & Boundaries

### 2.1 In-Scope Components
- **Clinical Frontend Application:** All authenticated and public Inertia/React pages (`resources/js/Pages/**`), UI components (`resources/js/Components/**`), layouts (`resources/js/Layouts/**`), CSS styles (`resources/css/**`), and client-side hooks.
- **Routing & Navigation Architecture:** Authenticated routes (`/app/**`), public endpoints (`/`, `/login`, `/display/**`), session establishment helpers, and context switches (branch/tenant).
- **Multi-Device Responsiveness:** Standardized audit matrix across phone (`360×800`, `390×844`, `430×932`), tablet (`768×1024`, `1024×768`), and desktop (`1280×800`, `1440×900`) viewports.
- **Accessibility & Touch Ergonomics:** WCAG 2.1/2.2 AA standards, 44×44px minimum touch targets, focus traps, screen reader aria semantics, and thumb zone reachability.
- **State Feedback & Error Resilience:** Network degradation handling, optimistic UI rollbacks, double-tap prevention, and live SSE event synchronizations.

### 2.2 Out-of-Scope (Strict Boundaries)
- **Workstream 2 (Xoftware X) Source:** Under Obsidian Command Center Rule #1, QC operates strictly within the WS1 DENTRA repository. No modifications to central platform databases or WS2 files.
- **Real Patient Data / Production Access:** Zero synthetic tests or audits may ingest, touch, or mirror live patient records or production credentials.
- **Application Code Modification During Baseline:** Phase A is strictly read-only. Audit agents do not modify code while establishing baselines.

---

## 3. Dedicated QC Roles & Responsibilities

The Permanent Quality Control Swarm operates under five specialized audit vectors:

```
+---------------------------------------------------------------------------------------------------+
|                                 PERMANENT QUALITY CONTROL SWARM                                   |
+---------------------------------------------------------------------------------------------------+
|  Vector 01: Graphics & Visual Design Auditor (QC-VIS)                                             |
|  - Design system adherence (Legacy tokens, Tailwind v4 variables)                                 |
|  - Typography hierarchy, contrast ratios (4.5:1 text, 3:1 controls), visual truncation            |
+---------------------------------------------------------------------------------------------------+
|  Vector 02: UX & Information Architecture Auditor (QC-UX)                                         |
|  - Mobile ergonomics, one-handed thumb reachability, missing bottom navigation                    |
|  - Clinical workflow friction, modal/sheet ergonomics, hierarchy clarity across user roles        |
+---------------------------------------------------------------------------------------------------+
|  Vector 03: Responsive & Viewport Auditor (QC-RESP)                                               |
|  - Viewport overflow scanning (scrollWidth > innerWidth), horizontal clipping                     |
|  - Breakpoint behavior (sm: 640px, md: 768px, lg: 1024px, xl: 1280px), FullCalendar scaling       |
+---------------------------------------------------------------------------------------------------+
|  Vector 04: Functional Interaction Auditor (QC-FUNC)                                              |
|  - Interactive control classification (PASS, FAIL, PARTIAL, NOT VERIFIED, NOT APPLICABLE)         |
|  - Form lifecycle, double-tap submission traps, context switches, drawer dismissals               |
+---------------------------------------------------------------------------------------------------+
|  Vector 05: Frontend Engineering Auditor (QC-FE)                                                  |
|  - Architecture consistency, dead component detection, bundle payload budgets                     |
|  - Realtime SSE lifecycle safety, memory leak prevention, strict TypeScript type hygiene          |
+---------------------------------------------------------------------------------------------------+
```

---

## 4. Defect Severity & Classification Rubric

Every identified issue in DENTRA V2 is cataloged with a permanent identifier and prioritized using the following strict criteria:

| Severity | Category Name | Definition & Impact Criteria | Target SLA / Gate Policy |
| :--- | :--- | :--- | :--- |
| **P0** | **Blocker / Critical Security / Data Loss** | Unhandled runtime exception preventing page render (`500` / blank screen), route returns `404` or crashes for authorized role, PHI leakage across roles/tenants, data loss on save/submit, or horizontal overflow > 100px that completely breaks layout usability. | **Zero Tolerance.** Must be resolved before any code promotion or stage close. |
| **P1** | **Critical UX / Usability Breakdown** | Key mobile action inaccessible without desktop viewport (e.g. action buttons clipped in tables, modal buttons off-screen), interactive touch target < 32px on primary workflow, missing responsive fallback (e.g., calendar unreadable on mobile), broken drawer/modal trap. | Must be scheduled in immediate subsequent sprint/stage wave. Cannot release to production. |
| **P2** | **Major Responsive / Inconsistency Defect** | Touch target between 32px and 43px (violating WCAG 44×44px), multi-line badge/button wrapping, minor horizontal table clipping with manual scroll required, visual style deviation from design tokens, unhandled SSE reconnect error in console. | Remediated during normal stage feature execution. |
| **P3** | **Minor Polish / Visual Hygiene** | Spacing inconsistency (e.g., 4px vs 8px padding), subtle color misalignment, non-critical typography truncation, animation micro-jank on low-end devices. | Polished before final production cutover. |

---

## 5. Automated Multi-Viewport Scan Standard

To eliminate subjective "looks good to me" evaluations, all responsive and UX assessments are validated against an automated headless Playwright test harness executed on Linux.

### 5.1 Standardized Viewport Matrix

| Category | Device Archetype | Width (px) | Height (px) | Orientation | Minimum Touch Target |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Mobile Compact** | Samsung Galaxy S20 / Small Android | 360 | 800 | Portrait | 44 × 44 px |
| **Mobile Standard** | iPhone 12 / 13 / 14 / 15 | 390 | 844 | Portrait | 44 × 44 px |
| **Mobile Large** | iPhone 14 / 15 Pro Max | 430 | 932 | Portrait | 44 × 44 px |
| **Tablet Portrait** | Apple iPad 10.2" / Mini | 768 | 1024 | Portrait | 44 × 44 px |
| **Tablet Landscape**| Apple iPad Air / Pro | 1024 | 768 | Landscape | 44 × 44 px |
| **Desktop Standard**| MacBook Pro 13" / Small Laptop | 1280 | 800 | Landscape | 32 × 32 px |
| **Desktop Wide** | Standard 1080p Monitor (16:10) | 1440 | 900 | Landscape | 32 × 32 px |

### 5.2 Programmatic Inspection Checklist
Every route execution across every viewport is automatically evaluated for:
1. **Zero Root Horizontal Overflow:** `Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= window.innerWidth`
2. **Zero Uncaught Script Errors:** `page.on('pageerror')` must capture 0 uncaught exceptions.
3. **Network Request Health:** No authenticated API or asset request may return `>= 400` (excluding intentional security boundary tests).
4. **Touch Target Size Compliance:** Interactive elements (`button`, `a`, `input`, `select`) must meet the 44×44px boundary on mobile viewports.
5. **DOM Occlusion & Clipping:** Critical action buttons must not be occluded by fixed/sticky headers or clipped by screen boundaries.

---

## 6. Phase B: Continuous Quality Control Gates

Moving forward into Stage 8 and subsequent development, the following gates apply to every proposed code change:

```
[ Developer Branch / Author ]
              |
              v
[ Automated Lint & Typecheck ] --> npm run typecheck (0 errors)
              |
              v
[ Automated Test Suite ] ---------> php artisan test & vitest run
              |
              v
[ Multi-Viewport Scan ] ----------> Headless Playwright across 360/390/768/1440
              |
              v
[ Independent QC Gate ] ----------> Zero P0, Zero P1, Full Verification Evidence
              |
              v
[ Stage Completion / Release ]
```

This Charter governs all audit deliverables in `/home/zendrick/projects/Clinic/docs/quality-control/` and remains the permanent source of truth for DENTRA quality assurance.
