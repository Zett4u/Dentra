# 04 — Stage 8 Mobile Design System & UI Token Specification

- **Author:** `s8-arch-discovery` (Stage 8 Phase 0 & Phase 1 Mobile Architecture, Role/Navigation Matrix, Design System & Motion Framework Discovery Engineer)
- **Target Repository:** `/home/zendrick/projects/Clinic` (WS1 — DENTRA V2 Clinical Platform)
- **Date:** `2026-11-19` (UTC+8)
- **Design Standard:** Healthcare SaaS Clinical Design Tokens & WCAG 2.1 AA Accessibility Standards

---

## 1. Visual Token Foundation & Brand Harmony

Stage 8 inherits and refines the authoritative design token system established in Stage 7 ([`resources/css/app.css`](file:///home/zendrick/projects/Clinic/resources/css/app.css)), pairing enterprise stability with clinical hygiene and high-contrast ergonomics.

### 1.1 Master Color Palette

| Token Identifier | CSS Variable / Utility | Hex Value | Primary Usage & Semantic Role |
| :--- | :--- | :---: | :--- |
| **DENTRA Deep Navy** | `--color-dentra-navy` / `bg-[#122a50]` | `#122a50` | Primary brand surface, topbar background, primary CTAs, active bottom nav icon highlight |
| **DENTRA Deepest Navy** | `--color-dentra-navy-deep` / `bg-[#0e2238]` | `#0e2238` | Active button press state, high-contrast modal headers, dark mode boundary |
| **DENTRA Clinical Teal** | `--color-dentra-teal` / `text-[#0d9488]` | `#0d9488` | Clinical action buttons, odontogram healthy surface, verified status badges, active tab indicator |
| **Clinical Teal Dark** | `--color-dentra-teal-dark` / `bg-[#0f766e]` | `#0f766e` | Teal CTA hover and pressed states |
| **Clinical Teal Soft** | `bg-teal-50` / `border-teal-200` | `#f0fdfa` / `#99f6e4` | Clinical notice backgrounds, selection highlights, appointment chip tints |
| **DENTRA Gold** | `--color-dentra-gold` / `text-[#c5a059]` | `#c5a059` | Sovereign platform accents, user avatar initials, VIP badges, active icon glow |
| **Clean Canvas** | `bg-[#f8fafc]` (Slate 50) | `#f8fafc` | Mobile page canvas background, reducing eye strain under clinical operatory lighting |
| **Card Surface** | `bg-white` / `border-slate-200` | `#ffffff` | Touch cards, bottom sheets, form input fields, floating modals |
| **Clinical Rose (Alert)** | `bg-rose-600` / `text-rose-700` | `#e11d48` / `#be123c` | Medical alerts (allergies, systemic flags), invoice voiding, destructive actions |
| **Clinical Amber (Warning)** | `bg-amber-500` / `text-amber-700` | `#f59e0b` / `#b45309` | Unconfirmed appointments, grace period notice, pending PRC verification |

---

## 2. Mobile Layout Geometry & Safe Area Architecture

Mobile browsers (especially iOS WebKit and Android Chrome) introduce system UI overlays (notches, Dynamic Islands, gesture home bars, and address bars) that collide with fixed or sticky navigation unless guarded by CSS environment variables.

### 2.1 Viewport Geometry Tokens

```css
:root {
    /* Safe Area Insets (Fallbacks for desktop/non-notched viewports) */
    --sat: env(safe-area-inset-top, 0px);
    --sab: env(safe-area-inset-bottom, 0px);
    --sal: env(safe-area-inset-left, 0px);
    --sar: env(safe-area-inset-right, 0px);

    /* Mobile Navigation Dimensional Tokens */
    --mobile-topbar-height: 56px;
    --mobile-bottom-nav-height: 64px;

    /* Total Effective Heights with Safe Area */
    --mobile-header-total: calc(var(--mobile-topbar-height) + var(--sat));
    --mobile-bottom-nav-total: calc(var(--mobile-bottom-nav-height) + var(--sab));
}
```

### 2.2 Content Padding Rules
To guarantee zero occlusion of content by sticky headers or the bottom navigation bar:
- **Header Docking:** The global topbar enforces `padding-top: env(safe-area-inset-top, 0px)` and has a fixed height of `h-14 sm:h-16`.
- **Main Scroll Container:** 
  ```tsx
  <main
      className="flex-1 min-w-0 px-4 py-4 sm:px-6 pb-[calc(76px+env(safe-area-inset-bottom,0px))]"
  >
      {children}
  </main>
  ```
  The bottom padding (`76px + safe-area-inset-bottom`) guarantees that the lowest card or submit button in any view can be scrolled cleanly above the 64px bottom bar with 12px breathing room.

---

## 3. Touch Target Ergonomics & Keyboard Safety

### 3.1 Minimum Touch Targets (WCAG 2.5.5 / 2.5.8)
All interactive elements on mobile devices (buttons, tab icons, form inputs, calendar chips, accordion headers) must satisfy the **44×44px minimum touch boundary**:
- **Buttons & Icon Links:** Minimum dimension `min-h-[44px] min-w-[44px]`. If visual icon size is `20px`, the bounding tap target padding must expand the clickable area to `44px`.
- **Spacing Invariant:** Adjacent interactive controls must maintain a **minimum of 8px physical spacing** to eliminate accidental mis-taps during high-speed clinic intake.
- **Form Selectors & Checkboxes:** Tap targets for checkboxes and radio pills must wrap the accompanying label in a full-width clickable card (`p-3 rounded-xl border border-slate-200 active:bg-slate-50`).

### 3.2 iOS Safari Viewport Auto-Zoom Prevention
A notorious mobile web defect occurs when an `<input>` element has a font size smaller than `16px`, causing iOS Safari to forcefully zoom the entire webpage into the input, breaking layout alignments.

**Mandatory Rule:**
- **ALL mobile `<input>`, `<select>`, and `<textarea>` elements MUST declare `text-base` (`16px` / `1rem`) on viewports `< 768px`:**
  ```tsx
  className="w-full text-base sm:text-sm rounded-xl border border-slate-300 px-3.5 py-2.5 bg-white text-slate-900 focus:ring-2 focus:ring-[#0d9488]"
  ```
- This completely prevents automatic viewport zooming while maintaining a crisp `sm:text-sm` (`14px`) presentation on desktop screens.

### 3.3 Keyboard-Aware Layout & Double-Tap Shielding
- **Submission Shielding:** All form submit buttons must disable immediately upon click and render a loading spinner to prevent accidental double-billing or duplicate queue ticket generation on mobile multi-taps.
- **Form Bottom Spacing:** Modal form dialogs must include `pb-8` to ensure fields near the bottom are never obscured by the virtual software keyboard.

---

## 4. Strict Z-Index Layering Hierarchy

To avoid stacking collisions between topbars, bottom bars, floating action buttons, user menus, modals, and notifications, DENTRA V2 enforces a strict, unified z-index scale:

```mermaid
flowchart TD
    Z0["z-0: Base Workspace Content & Cards"] --> Z10["z-[10]: Sticky Table Headers & Filter Bars"]
    Z10 --> Z1020["z-[1020]: Sticky Global Topbar"]
    Z1020 --> Z1030["z-[1030]: Mobile Bottom Navigation Bar"]
    Z1030 --> Z1050["z-[1050]: Floating Action Buttons (FAB) & Quick Menus"]
    Z1050 --> Z1070["z-[1070]: User Menu & Context Switcher Dropdowns"]
    Z1070 --> Z1100["z-[1100]: Modals, Drawers & Bottom Sheets (with Backdrops)"]
    Z1100 --> Z1200["z-[1200]: System Toast Notifications & Flash Banners"]
```

| Layer Range | Tailwind Class | Elements Governed | Behavioral Rules |
| :---: | :--- | :--- | :--- |
| **0** | `z-0` | Cards, Odontogram teeth, patient charts, calendar grid | Natural DOM flow |
| **10 – 40** | `z-10` .. `z-40` | Sticky table column headers, filter chips | Scrolls beneath topbar |
| **1020** | `z-[1020]` | Global Topbar (`<header>`) | Sticks to top with `env(safe-area-inset-top)` |
| **1030** | `z-[1030]` | Mobile Bottom Navigation Bar (`<nav>`) | Docks to bottom with `env(safe-area-inset-bottom)` |
| **1050** | `z-[1050]` | Floating Action Buttons (e.g. + Quick Appointment) | Floats above bottom nav; hides when bottom sheet opens |
| **1070** | `z-[1070]` | User Profile Menu, Branch Switcher Dropdown | Closes on backdrop click or Escape |
| **1100** | `z-[1100]` | `Modal.tsx`, `Drawer.tsx`, `BottomSheet.tsx` | Overlays entire screen including bottom nav; locks background scroll |
| **1200** | `z-[1200]` | Toast notifications, offline sync warnings, Skip Link | Always topmost; visible above open modals |

---

## 5. Mobile Component Specifications

### 5.1 Mobile Bottom Navigation Bar (`MobileBottomNav.tsx`)
- **Structure:** 5 equal-width flex columns (`flex-1 min-w-0`), each rendering a centered vertical stack: Icon (`20px`) + Label (`10px font-semibold`).
- **Active State:**
  - Active Tab: Text `#122a50`, icon highlighted with `#c5a059` or `#0d9488`, subtle active pill background `bg-[#122a50]/5`.
  - Inactive Tab: Text `text-slate-600`, hover `text-slate-800`.
- **Haptic / Tap Feedback:** `active:scale-95 transition-transform duration-100 ease-out`.
- **Accessibility:** `role="navigation"`, `aria-label="Mobile Navigation"`, `aria-current={isActive ? 'page' : undefined}`.

### 5.2 Mobile Bottom Sheet Primitive (`BottomSheet.tsx`)
- **Backdrop:** `fixed inset-0 z-[1100] bg-slate-950/50 backdrop-blur-xs transition-opacity duration-200`.
- **Sheet Panel:**
  - Slides up from `bottom: 0`.
  - Rounded top corners: `rounded-t-3xl`.
  - Max height: `max-h-[90vh] flex flex-col bg-white shadow-2xl`.
  - **Drag Handle:** Centered top pill `w-12 h-1.5 rounded-full bg-slate-300 my-3 shrink-0`.
  - Header: Sticky title + subtitle + accessible "Close" button.
  - Scrollable Body: `flex-1 overflow-y-auto px-5 py-3`.
  - Footer (Optional): Sticky bottom action buttons with `pb-[calc(16px+env(safe-area-inset-bottom))]`.

### 5.3 Mobile Card List Layouts (Replacing Wide Desktop Tables)
On viewports `< 768px`, data tables (`/app/patients`, `/app/billing`, `/app/follow-ups`) render as structured, tactile cards:
- **Card Styling:** `bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs active:bg-slate-50/70 transition-colors`.
- **Card Hierarchy:**
  - Row 1 (Header): Primary Title / Patient Name (left) + Status Badge (right).
  - Row 2 (Details): Secondary metadata (ID, date, operatory, doctor) formatted in muted slate (`text-xs text-slate-600`).
  - Row 3 (Action / Financial): Amount Due / Balance in Peso (bold) + 1-tap quick action trigger (*View*, *Call*, *Pay*).

---

## 6. Progressive Web App (PWA) & Security Compliance

DENTRA V2 is designed to function as an installable Progressive Web App (PWA) on iOS and Android home screens without requiring native app store distribution.

### 6.1 Web App Manifest (`public/manifest.json`)
The manifest configured in `public/manifest.json` provides:
- `"display": "standalone"`: Hides browser URL bar and Safari bottom toolbar, unlocking a native app full-screen experience.
- `"theme_color": "#122a50"`: Colors the mobile system status bar to match the DENTRA deep navy brand.
- `"icons"`: Verified maskable PNG icons (`192x192`, `512x512`, `1080x1080`).

### 6.2 Healthcare Data Privacy & Service Worker Invariants (RA 10173)
Under the Philippine Data Privacy Act (Republic Act 10173), HIPAA guidelines, and Stage 7 security policies:
1. **STRICT ZERO SERVICE-WORKER CACHING OF PHI:** Service workers must **NEVER cache authenticated Inertia page props, patient records, clinical notes, odontogram conditions, or billing records**.
2. **Cache-Control Headers:** Authenticated responses strictly enforce `Cache-Control: no-store, no-cache, must-revalidate, private` via `HandleInertiaRequests.php:214`.
3. **Storage Hygiene:** No patient medical information, treatment notes, or cryptographic tokens may be stored in unencrypted `localStorage` or `sessionStorage`. Session tokens are strictly `HttpOnly; Secure; SameSite=Strict`.
