# WS1 — Admin Responsive UI/UX & Design Consistency Acceptance

**Workstream:** WS1 — DENTRA V2  
**System Area:** Frontend User Experience, Responsive Layouts & Design Language  
**Target Staging:** `https://clinicstaging.xoftwarex.com`  

---

## 1. Design Language & Enterprise Styling

1. **Palette & Typography:**
   - Primary deep navy brand tone: `#122a50` (accents in `#c5a059` and `#1a3a6c`).
   - Clean slate neutral scale (`slate-50` through `slate-900`) for borders, cards, and text hierarchy.
   - High-contrast, semantic status badges: Emerald (Active/Verified), Amber (Pending), Rose (Suspended/Rejected), Indigo (Invited/Branding).
2. **Component Surface Styling:**
   - Rounded corners (`rounded-2xl` on primary container cards, `rounded-xl` on interactive inputs and buttons).
   - Subtle depth (`shadow-2xs` and `shadow-xs`) maintaining clean enterprise elevation without visual clutter.

---

## 2. Multi-Device Layout Verification

### 2.1 Mobile Viewports (375px – 430px)
- **Navigation:** Left sidebar collapses into an off-canvas drawer triggered by the hamburger icon.
- **Tables:** Data tables employ horizontal scroll wrappers (`overflow-x-auto`) to prevent layout breaking on small screens.
- **Cards & Modals:** Form modals adapt to full width with safe margin padding (`p-4` to `p-6`).

### 2.2 Tablet Viewports (768px – 1024px)
- **Two-Column Grids:** Onboarding steps and operational metrics gracefully collapse from 3-4 columns to 2 columns (`md:grid-cols-2`).
- **Schedule Matrix:** Weekly hours and shift slot matrices expand with adequate touch targets (minimum 44x44px).

### 2.3 Desktop Viewports (1280px+)
- **Fixed Sidebar Navigation:** Preserves high-density workflow access across Core Operations, Patients, Financial, and Administration modules.
- **Breadcrumb Bar:** Displays compact seat quota badge (`Clinic-Pro • 1/15 Seats Used`) without competing with page titles or primary action buttons.
