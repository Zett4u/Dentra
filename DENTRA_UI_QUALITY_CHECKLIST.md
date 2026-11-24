# DENTRA V2 — Frontend UI Quality & Visual Verification Checklist

This reusable quality checklist must be evaluated and passed before any frontend module or UI modification is marked as complete or submitted for deployment.

> [!IMPORTANT]
> **A successful TypeScript build does NOT mean the UI has passed visual QA.**  
> Real browser verification across mobile, tablet, and desktop viewports with zero console errors and photographic proof is mandatory.

---

## 1. Visual Hierarchy & Surface Design
- [ ] **Canvas & Cards**: Background is clean canvas (`#f8fafc`). Content is housed in crisp white containers (`bg-white`) with subtle borders (`border-slate-200/80`).
- [ ] **Restrained Shadows**: Uses only minimal elevations (`shadow-2xs` or `shadow-xs`). No heavy, blurry artificial drop shadows.
- [ ] **No Nested Card Clutter**: Elements are separated by intentional spacing or crisp borders, avoiding cards inside cards.
- [ ] **Zero AI Slop**: Free of generic purple/violet gradients, oversized decorative metrics, or uncalibrated dark mode blocks.

## 2. Typography & Contrast
- [ ] **Type Scale Conformity**:
  - Page Title: `text-xl sm:text-2xl font-black text-[#122a50]`
  - Section Title: `text-base sm:text-lg font-bold text-[#122a50]`
  - Panel / Card Title: `text-sm sm:text-base font-bold text-slate-900`
  - Body Text: `text-xs sm:text-sm text-slate-600`
  - Metadata / Badges: `text-[11px] sm:text-xs text-slate-500 font-medium`
- [ ] **Contrast Grounding**: All text meets WCAG 2.2 AA minimum contrast ratio (4.5:1 for normal text, 3:1 for large text).
- [ ] **No Text Truncation / Overlap**: Headings and action labels do not clip, overflow, or break awkwardly into unreadable syllables.

## 3. Spacing, Alignment & Grid System
- [ ] **8px/4px Spacing Rhythm**: Spacing conforms strictly to the standardized 8px scale (`4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`).
- [ ] **Consistent Container Padding**: Standard desktop padding (`px-4 sm:px-6 lg:px-8 py-5 sm:py-6`) and mobile padding (`px-3 sm:px-4`).
- [ ] **Optical Alignment**: Icons, text labels, badges, and chevron indicators are vertically centered (`items-center gap-2`).

## 4. Button & Control Hierarchy
- [ ] **Single Primary Action**: Only one prominent navy button (`bg-[#122a50] text-white font-bold rounded-xl`) per visible section or viewport.
- [ ] **Touch Target Sizing**: All mobile buttons, chips, and tap targets meet the **minimum 44 × 44px** requirement (`min-h-[44px]`).
- [ ] **Secondary Button Discipline**: Secondary actions use bordered white surfaces (`bg-white border-slate-200 text-slate-700`).
- [ ] **Destructive Safeguards**: Destructive actions (delete, revoke, cancel) use rose styling (`text-rose-700 bg-rose-50`) and **always** require explicit confirmation dialogs.
- [ ] **Active & Focus States**: Buttons feature clean focus rings (`focus-visible:ring-2 focus-visible:ring-[#122a50]`) and active tap feedback (`active:scale-[0.98]`).

## 5. Form Inputs, Search & Filters
- [ ] **Search Input Hygiene**: Search fields use `type="text"` (never native `type="search"`) to prevent double clear buttons.
- [ ] **Single Clear Control**: Input fields provide a single, accessible clear button (`✕`) when text is present.
- [ ] **Form Validation**: Form errors appear inline below the relevant field in clear, readable red text with appropriate ARIA attributes.
- [ ] **Filter Status Badges**: Active filters display numeric count badges (e.g. `Filters (2)`), and provide an instant "Reset All" action.

## 6. Tab & Multi-Panel Navigation
- [ ] **Horizontal Touch Scroll**: Tab bars scroll smoothly on touch devices with hidden or minimal scrollbars.
- [ ] **No Wrapped Tab Labels**: Tab labels maintain `whitespace-nowrap` and do not break across multiple lines.
- [ ] **Clear Active Indicator**: Active tab has an unmistakable visual state (solid navy background or highlighted indicator).
- [ ] **Auto Scroll into View**: Selecting or navigating to an off-screen tab automatically scrolls the active tab into the visible viewport.
- [ ] **Distinct Submodule Layouts**: Different tabs present information architectures tailored to their function, rather than identical generic cards.

## 7. Multi-Device Usability & Breakpoint Testing
- [ ] **Small Mobile (360 × 800)**: Interface renders cleanly on small Android devices without layout breaks, text clipping, or button overflow.
- [ ] **Standard Mobile (390 × 844)**: Benchmark mobile viewport (iPhone 14/15/16) displays full-width cards, accessible drawers, and clean spacing.
- [ ] **Large Mobile (430 × 932)**: Large phones maintain disciplined layout widths without stretched awkward elements.
- [ ] **Tablet Portrait (768 × 1024)**: Responsive 2-column grids or adaptive table layouts activate appropriately.
- [ ] **Desktop (1440 × 900)**: Full enterprise dashboard view with sticky headers, inline toolbars, and expanded tables.
- [ ] **Safe Area & Bottom Nav Clearance**: Adequate bottom padding (`pb-28 sm:pb-12` or `pb-safe`) is applied so no interactive content is obscured by the fixed bottom navigation bar (`64px`).
- [ ] **Zero Accidental Horizontal Scroll**: The page body never scrolls sideways (`overflow-x-hidden` on outer shell). Horizontal scrolling is strictly scoped to designated table containers.

## 8. UX States & Edge Cases
- [ ] **Loading States**: Shimmer skeleton loaders or spinner states match the geometry of the loading content.
- [ ] **Empty States**: Clear, branded empty state cards with an informative icon, title, description, and primary recovery action.
- [ ] **Error States**: Network or permission errors present human-friendly diagnostics with a retry button.
- [ ] **Contextual Bulk Actions**: Bulk selection bars (e.g., `ContextualSelectionBar`) slide in only when records are selected and display accurate counts.

## 9. Browser Console & Performance Diagnostics
- [ ] **Zero Console Errors**: Browser devtools console shows 0 uncaught exceptions, React key warnings, or 404 resource errors.
- [ ] **Zero React Hydration / Hook Warnings**: No invalid hook dependency warnings or hydration mismatches.
- [ ] **Network Efficiency**: No infinite polling loops, redundant re-fetches, or uncompressed static asset bottlenecks.

## 10. Proof of Verification
- [ ] **Headless Playwright Screenshot Suite**: Captured automated screenshots across 360px, 390px, 430px, 768px, and 1440px viewports.
- [ ] **Independent Evidence Review**: Visual screenshots inspected and verified by human operator before final sign-off.
