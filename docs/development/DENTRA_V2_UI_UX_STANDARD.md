# DENTRA V2 — UI/UX Design Standard

**Date:** 2026-11-25  
**Tool:** UI UX Pro Max (`ui-ux-pro-max-cli@2.15.0`, `.agents/skills/ui-ux-pro-max/`)  
**Companion Rules:** `.agents/rules/dentra-ux-ui.md`

---

## 1. Core Healthcare Design Principles
- **Identity:** Commercial dental clinic management software — clean, high-contrast, structured, and calm. Avoid generic AI-generated dashboards, neon/purple-pink gradients, decorative cards, or landing-page aesthetics inside operational screens.
- **Clinical & Reception Clarity:** Clear patient identification, readable longitudinal history, structured Digital Index Card / Treatment Ledger, unmistakable read-only vs. editable states, and fast queue/check-in/walk-in actions.
- **Financial Clarity:** Tabular numerals, explicit fees, discounts, payments, remaining balances, and unambiguous invoice/receipt states.
- **Responsive Usability:** Verify `375px`/`390px` (mobile), `768px` (tablet), `1024px`, and `1440px` (desktop) without horizontal overflow or clipped labels.
- **Motion:** Subtle, purposeful transitions only; respect `prefers-reduced-motion`; never delay clinical or financial actions.

---

## 2. Incremental Design Workflow
1. Inspect the existing page, shared components, CSS/tokens, and component library first.
2. Run UI UX Pro Max reasoning (`python3 .agents/skills/ui-ux-pro-max/scripts/search.py "..." --design-system`) for design decisions.
3. Propose the smallest coherent improvement without altering DENTRA workflows or business logic.
4. Obtain approval for substantial redesigns, implement incrementally, and verify in the real browser.
