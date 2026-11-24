# DENTRA V2 — UX/UI Engineering Toolkit Audit & Architectural Evaluation

**Author**: Senior UX/UI Systems Architect, Frontend Engineering Lead & QA Automation Specialist  
**Target Environment**: Google Antigravity / DENTRA Clinic Core  
**Date**: November 2026  
**Status**: Completed — Awaiting Human Approval Gate

---

## 1. Executive Summary & Existing Project Architecture

DENTRA is a mission-critical dental clinical management system. Unlike greenfield or unstyled projects, DENTRA possesses a **mature, bespoke design system** and an established frontend stack:

- **Core Stack**: React 19.3, TypeScript 5.9, Tailwind CSS 4.0 (`@theme` in `app.css`), Laravel 11, Inertia.js 2.3.
- **UI & Motion**: Motion for React 14.14, Radix UI primitives (`alert-dialog`, `dropdown-menu`), TanStack Table 8.21, Lucide React, Bootstrap Icons, Sonner notifications.
- **Testing & Tooling**: `@playwright/test` 1.64, Vitest 5.0, React Testing Library 16.3, ESLint 9.39.
- **Design Tokens & Framework**:
  - `resources/js/Components/framework/tokens.ts`: Centralized tokens for brand navy (`#122a50`), teal (`#0d9488`), emerald (`#059669`), amber, rose, touch targets (`min-h-[44px]`), card radii (`rounded-2xl`, `rounded-xl`), and typography scales.
  - `resources/js/Components/framework/`: Reusable primitives (`PageContainer`, `PageHeader`, `ContentPanel`, `MobileTabNavigation`, `MobileRecordCard`, `MobileActionGroup`, `MobileFilterSheet`, `ContextualSelectionBar`, `FrameworkButton`, `MetricGrid`).
  - `resources/js/Components/ui/`: Standardized enterprise controls (`DataTable`, `TableToolbar`, `TablePagination`, `Drawer`, `Modal`, `ConfirmDialog`, `StatusBadge`, `RowActionMenu`, `AppShellLayout`).
- **Antigravity Setup**:
  - Customization Root: `.agents/rules/` (`obsidian-command-center.md`, `.agents/rules/dentra-ux-ui.md`).
  - Native Subagents: `browser` (Chrome DevTools / Puppeteer automation), `research`, `self`, `image-generator`.
  - Global Configuration: `~/.gemini/config/mcp_config.json`.

> [!IMPORTANT]
> The primary danger of third-party design skills in DENTRA is **token pollution and design drift**: injecting generic AI styles (glassmorphism, brutalism, neon gradients) that override or clash with DENTRA's clinical identity. Tooling must reinforce DENTRA's existing design system, not replace it.

---

## 2. Comprehensive Tooling Evaluation Matrix

| Tool | Type | Purpose | Compatibility | Cost | Security & Permissions | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **DENTRA Design System & Framework Rule** | Workspace Rule | Enforces DENTRA's actual design tokens (`#122a50`, `#0d9488`), 8px grid, and mobile patterns | Native (100%) | Free | Local workspace only; 0 risk | **Essential** |
| **Web Design Guidelines (Vercel Labs)** | Agent Skill | Code review auditing layout, 8pt grid, WCAG AA contrast, touch targets, and form behavior | Native (100%) | Free | Read-only static code analysis | **Essential** |
| **Playwright Browser Visual Test Harness** | Test Harness / MCP | Multi-viewport screenshot capture (360, 390, 430, 768, 1440), interaction flows, visual regression | Native (100%) (Installed in `package.json`) | Free | Local execution via headless Chromium | **Essential** |
| **Chrome DevTools Plugin** | Antigravity Plugin | Live DOM inspection, console error capture, network diagnostics, performance profiling | Native Plugin | Free | Local browser DevTools protocol | **Essential** |
| **Web Accessibility (a11y / axe-core) Skill** | Workspace Skill / Test Plugin | Automated WCAG 2.2 AA compliance audits, screen-reader landmarks, ARIA verification | Native (100%) | Free | Local test runner execution | **Essential** |
| **Tailwind CSS 4 Engineering Skill** | Workspace Skill | Enforces modern Tailwind 4 syntax (`@theme`, zero config file, CSS variable utilities) | Native (100%) | Free | Instruction-only knowledge | **Essential** |
| **React 19 & TypeScript 5.9 Strictness Skill** | Workspace Skill | Enforces React 19 hooks, Inertia v2 typing, TanStack v8 patterns, eliminates `any` | Native (100%) | Free | Instruction-only knowledge | **Essential** |
| **Frontend Design (Anthropic)** | Agent Skill | Anti-slop frontend design workflow that forces intentional hierarchy and eliminates generic cliches | Native (100%) | Free | Instruction-only prompt workflow | **Recommended** |
| **Impeccable (Paul Bakaus)** | Agent Skill / CLI | Anti-slop critique, polish, visual hierarchy audit, and token extraction | Native (100%) | Free | Read-only static analysis | **Recommended** |
| **Context7 Plugin** | Marketplace Plugin | Up-to-date documentation lookup for modern libraries (React 19, Inertia 2, Tailwind 4) | Marketplace Partner Plugin | Free | Read-only documentation API | **Recommended** |
| **Figma Plugin & MCP** | Marketplace Plugin | Direct inspection of Figma design frames, components, and design tokens via Code Connect | Marketplace Partner Plugin | Free (Requires Figma Account) | Read-only access to authorized Figma files via PAT | **Optional** (If clinic design team uses Figma) |
| **Mobbin Plugin** | Marketplace Plugin | Library of 600k+ real mobile screens for inspiration and design pattern benchmarking | Marketplace Partner Plugin | Free tier / Paid | External API lookup | **Optional** |
| **UI/UX Pro Max** | Third-party Skill / CLI | Massive catalog of 60+ generic UI styles, 100+ color palettes, and font pairings | Compatible via skill file or CLI | Free | High risk of prompt bloat & aesthetic conflict | **Not Recommended** (Encourages AI style drift away from DENTRA branding) |

---

## 3. Deep-Dive Candidate Analysis

### A. Skills Evaluation

#### 1. UI/UX Pro Max (`ui-ux-pro-max-skill`)
- **Source**: `nextlevelbuilder/ui-ux-pro-max-skill` (GitHub).
- **Assessment**: Provides a massive database of 60+ styles (Neumorphism, Glassmorphism, Brutalism, Aurora UI).
- **Verdict**: **NOT RECOMMENDED**. DENTRA already has a finalized, brand-compliant design system. Injecting 60 competing design styles into the agent prompt creates cognitive confusion, causing the agent to experiment with trendy styles rather than strictly adhering to DENTRA Navy and Clinical Teal.

#### 2. Frontend Design by Anthropic (`anthropics/skills/frontend-design`)
- **Source**: `anthropics/skills` (Official Anthropic repository).
- **Assessment**: Specifically engineered to eliminate "distributional convergence" (AI slop: generic purple gradients, Inter font default, standard rounded card grids). Forces intentional visual commitment.
- **Verdict**: **RECOMMENDED**. Excellent methodology for breaking generic AI layout habits, when scoped strictly under DENTRA's existing token system.

#### 3. Impeccable by Paul Bakaus (`impeccable`)
- **Source**: `pbakaus/impeccable` (GitHub).
- **Assessment**: Offers deterministic anti-slop rules and targeted review commands (`/impeccable critique`, `/impeccable polish`, `/impeccable audit`). Reads existing Tailwind configurations.
- **Verdict**: **RECOMMENDED**. Highly effective for pre-ship polishing and catching uncalibrated spacing or weak visual contrast.

#### 4. Web Design Guidelines by Vercel Labs (`vercel-labs/agent-skills`)
- **Source**: `vercel-labs/agent-skills/skills/web-design-guidelines` (Official Vercel Labs).
- **Assessment**: Audits code files for 8pt grid conformity, WCAG AA/AAA contrast ratios, form clear buttons, and optical alignment.
- **Verdict**: **ESSENTIAL**. Directly reinforces DENTRA's established 8px spacing rhythm, touch targets, and typography rules.

#### 5. Web Accessibility (a11y) & Automated axe-core Testing
- **Source**: Deque Systems / W3C WCAG 2.2 / `@axe-core/playwright`.
- **Assessment**: Evaluates color contrast, keyboard tab order, ARIA attributes, and form labels in clinical healthcare environments.
- **Verdict**: **ESSENTIAL**. Guarantees clinical usability for practitioners and receptionists with assistive technologies.

#### 6. Tailwind CSS 4 & Modern React 19 Framework Skills
- **Source**: Tailwind Labs & React Core.
- **Assessment**: Tailwind 4 eliminates `tailwind.config.js` in favor of `@theme` CSS directives. AI agents frequently hallucinate v3 configs.
- **Verdict**: **ESSENTIAL**. Dedicated workspace rules prevent broken builds.

---

### B. MCP Servers & Integrations Evaluation

#### 1. Playwright Browser Automation (`@playwright/test`)
- **Source**: Microsoft Playwright (Already installed in DENTRA `package.json`).
- **Capabilities**: Full headless/headful browser automation, multi-device viewport simulation, network and console error interception, visual regression screenshots.
- **Security**: Local execution inside sandbox or test container. No credentials or external network leaks.
- **Verdict**: **ESSENTIAL**. This is DENTRA's primary automated visual gatekeeper.

#### 2. Chrome DevTools Plugin (`antigravity-plugins-official/plugin/chrome-devtools-plugin`)
- **Source**: Official Google Antigravity Marketplace Plugin.
- **Capabilities**: Direct Chrome DevTools Protocol integration for inspecting live DOM trees, CSS computed layouts, console error logs, and network latency.
- **Security**: Communicates strictly with local Chrome instances.
- **Verdict**: **ESSENTIAL**.

#### 3. Context7 (`antigravity-plugins-partners/plugin/context7`)
- **Source**: Antigravity Marketplace Partner Plugin.
- **Capabilities**: Real-time documentation lookup for modern libraries (React 19, Tailwind 4, Inertia v2, TanStack Table v8).
- **Security**: Read-only documentation retrieval from official public documentation repositories.
- **Verdict**: **RECOMMENDED**. Prevents hallucination of legacy or deprecated APIs.

#### 4. Figma Plugin & MCP (`antigravity-plugins-partners/plugin/figma`)
- **Source**: Antigravity Marketplace Partner Plugin.
- **Capabilities**: Direct inspection of Figma design files, component variants, and design tokens via Code Connect.
- **Security**: Requires a Figma Personal Access Token (PAT). Read-only file permissions.
- **Verdict**: **OPTIONAL**. Highly valuable if the clinic design team produces official Figma mockups; optional if engineering from established in-app references.

---

## 4. Expected Benefits for DENTRA

1. **Elimination of Visual Regression**: Automated Playwright screenshot sweeps at 360px, 390px, 430px, 768px, and 1440px catch layout breaks, clipped controls, and wrapped labels before human review.
2. **Strict Adherence to DENTRA Identity**: Agents are bound by `.agents/rules/dentra-ux-ui.md`, permanently preventing generic AI dashboards, random purple gradients, or nested card soup.
3. **Flawless Mobile Usability**: Strict enforcement of `min-h-[44px]` touch targets, `pb-safe` / `pb-28` clearances for bottom navigation, and horizontal scroll containment.
4. **Zero Browser Console Errors**: Mandatory pre-deployment console log audits prevent silent React key warnings, uncaught exceptions, and failed network requests.
