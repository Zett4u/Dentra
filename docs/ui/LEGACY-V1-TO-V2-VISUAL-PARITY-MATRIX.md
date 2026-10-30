# DENTRA V2 — LEGACY V1 TO V2 VISUAL PARITY MATRIX

**Phase:** S1-UI-LEGACY-V1-MIRROR  
**Visual Authority:** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`, Read-Only)  
**Functional & Security Authority:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Status:** COMPLETE — EXACT VISUAL MIRROR VERIFIED

---

## 1. Executive Summary & Design System Inventory

This matrix establishes the comprehensive component-by-component visual alignment between Legacy V1 and DENTRA V2. Rather than creating a generic dashboard or applying an ad-hoc palette, DENTRA V2 strictly replicates the verified design tokens, component geometry, spacing, and interaction patterns established in Legacy V1's production views and stylesheets (`assets/design-system/v1/tokens/`, `assets/css/saas-brand.css`, `resources/css/app.css`, and `resources/views/components/sidebar.php`).

### 1.1 Verified Design Tokens (CSS Variables)

| Token Category | Token Variable | Value | Usage in Legacy V1 & DENTRA V2 |
| :--- | :--- | :--- | :--- |
| **Primary Navy** | `--legacy-navy-950` / `--clinic-navy-950` | `#0e2238` | Sidebar primary surface background (`.clinic-sidebar`) |
| **Secondary Navy** | `--legacy-navy-900` / `--color-navy-900` | `#122a50` | Base brand navy, headings, topbar icons, user avatar |
| **Hover Navy** | `--legacy-navy-850` / `--color-navy-800` | `#16304d` | Inactive nav link hover state, sidebar footer avatar background |
| **Border Navy** | `--legacy-navy-border` | `#1a3352` | Sidebar internal dividers, brand panel border, footer border |
| **Primary Button Navy** | `--legacy-navy-700` / `--dda-navy-700` | `#354a78` | Primary button fill (`.btn-primary`), header eyebrows |
| **Gold Accent** | `--legacy-gold-500` / `--color-gold-500` | `#c5a059` | Active navigation pill background, brand logo badge ("PC") |
| **Gold Hover** | `--legacy-gold-600` / `--color-gold-600` | `#b08c46` | Gold interactive focus/hover accent |
| **Cyan Accent** | `--legacy-cyan-600` / `--dda-cyan-600` | `#2897b3` | Form control focus ring, link hover, active outline |
| **Page Background** | `--legacy-page-bg` / `--dda-background` | `#f4f7fb` | Global viewport background behind cards |
| **Card Surface** | `--legacy-card-bg` / `--dda-surface` | `#ffffff` | Main operational cards, modals, table wrap |
| **Card Border** | `--legacy-card-border` / `--dda-border` | `#dfe6e8` | Card perimeter, table divider lines, input borders |
| **Primary Text** | `--legacy-text-primary` / `--dda-text` | `#122a50` | Page titles, table cell text, form labels |
| **Muted Text** | `--legacy-text-muted` / `--dda-text-muted` | `#64748b` | Field hints, secondary metadata, table headers |
| **Typography** | `--legacy-font-sans` | `'Inter', sans-serif` | Global geometric sans-serif typeface |

---

## 2. Component Parity Matrix

| Component | Legacy V1 Source Reference | DENTRA V2 React Component | Visual Evidence Artifact | Observed Fidelity & Behavior | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Application Shell & Sidebar** | `resources/views/components/sidebar.php`, `assets/css/saas-brand.css:220` | `AppShellLayout.tsx` | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | Exact `#0e2238` background, `#1a3352` borders, `#c5a059` gold active pill navigation, `#16304d` hover, gold "PC" logo box, collapsible state, mobile backdrop. | **PASS** |
| **Header / Topbar** | `resources/views/components/topbar.php`, `includes/saas_header.php:320` | `AppShellLayout.tsx` (header) | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | Sticky `h-16`, blur-backdrop white surface, page title `#122a50`, mobile menu trigger, subtle tenant/branch context badges, notification bell, user avatar. | **PASS** |
| **Operational Surface Card** | `staff_assigned_patients.php:146`, `assets/css/saas-brand.css:100` | `RegistryShell.tsx` (`saas-card`) | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | `rounded-2xl` (`rounded-4`), white background, `1px solid #dfe6e8`, padding `24px` (`p-6`), light shadow `0 1px 3px rgba(18, 42, 80, 0.05)`. | **PASS** |
| **Header Toolbar & Search Filter** | `staff_assigned_patients.php:149`, `staff_unassigned_patients.php:130` | `RegistryShell.tsx` | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | Title "Assigned Patients", subtitle, search input with Bootstrap `bi-search` icon, pill "Filter" button (`#354a78`), "Clear" button, pill "+ Add Patient" button. | **PASS** |
| **Patient Directory Table** | `staff_assigned_patients.php:172`, `resources/css/app.css:285` | `RegistryShell.tsx` (`#assignedPatientsTable`) | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | `table-light` header (`#f8fafc`, uppercase tracking-wider text), hover rows (`#f8fafc/70`), Name with chart number badge, Assigned Branch/Doctor, Contact Info, Actions. | **PASS** |
| **Action Column Pill Buttons** | `staff_assigned_patients.php:205`, `assets/css/saas-brand.css:125` | `RegistryShell.tsx` (action cell) | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | Exact 5-button sequence: `Patient Record` (active outline, opens profile), `Workspace` (cyan outline, disabled), `Appt.` (navy outline, disabled), `Transfer` (navy outline, disabled), `Release` (danger outline, disabled). All `rounded-full`, `height: 32px`. | **PASS** |
| **Patient Intake Modal** | `includes/staff/patient_intake_modal.php` | `RegistryShell.tsx` (intake modal) | [`s1-ui-mirror-registration-modal.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-registration-modal.png) | Centered modal (`modal-dialog-centered rounded-4`), `bi-person-plus-fill` header icon, First Name, Middle Name, Last Name, Suffix, Phone (`09...`), Birthday, Gender, Address, Emergency Contact, Governance notice, pill Cancel/Save buttons. | **PASS** |
| **Patient Profile Modal / Drawer** | `patient_records_list.php:2530` (Demographics card) | `RegistryShell.tsx` (profile modal) | [`s1-ui-mirror-patient-profile.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-patient-profile.png) | `Demographics & Identity` header with `bi-person-vcard` icon, `ID: #{chart}` pill badge, Patient hero banner with initials circle avatar, 4-card metadata grid (Branch, Phone, Email, Address, Emergency Contact), SPI medical alert banner, module tabs. | **PASS** |
| **Success Alert Banner** | `includes/saas_header.php`, `staff_unassigned_patients.php:143` | `RegistryShell.tsx` (`patient-registration-success-banner`) | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | Emerald alert box with checkmark circle, atomic chart number pill badge, registered patient details, "Search this patient" action pill button. | **PASS** |
| **Pagination Footer** | `staff_assigned_patients.php:240` | `RegistryShell.tsx` | [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png) | `border-t border-slate-100`, record count summary ("Showing X records of Y records"), page number indicator, pill/rounded pagination links. | **PASS** |

---

## 3. Responsive Breakpoint Fidelity

Visual parity was verified using Playwright headless browser testing across four standard viewport dimensions:

1. **Desktop Large (1440 × 900):**
   - Full 64-character (256px) dark navy sidebar displayed statically.
   - Header shows full tenant, branch, and role badges.
   - Table displays all four columns with 5-button action group neatly right-aligned.
   - Captured evidence: [`s1-ui-mirror-desktop-1440x900.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png).

2. **Desktop Standard (1366 × 768):**
   - Clean spacing, zero horizontal viewport overflow.
   - Table scrolls smoothly if needed; action buttons retain fixed 32px height and pill rounding.
   - Captured evidence: [`s1-ui-mirror-desktop-1366x768.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1366x768.png).

3. **Tablet (768 × 1024):**
   - Responsive collapse adapts table layout: assigned doctor column collapses to subtext badges.
   - Topbar remains accessible with compact branch indicator.
   - Captured evidence: [`s1-ui-mirror-tablet-768x1024.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-tablet-768x1024.png).

4. **Mobile (390 × 844):**
   - Sidebar automatically transforms into a slide-over off-canvas drawer with backdrop overlay.
   - Header hamburger button toggles navigation drawer with ARIA expanded states.
   - Table displays compact patient name, chart tag, branch subtitle, and action buttons.
   - Captured evidence: [`s1-ui-mirror-mobile-390x844.png`](file:///home/zendrick/projects/Clinic/docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-mobile-390x844.png).

---

## 4. Functional Honesty & Security Guarantees

While the visual presentation mirrors Legacy V1 with high fidelity, the underlying application logic strictly enforces DENTRA V2 standards:
- **No Fake Data:** Unimplemented modules (Workspace, Appt., Transfer, Release) are clearly disabled with informative tooltips rather than simulating fake success states.
- **Tenant Isolation:** Multi-tenant boundaries and branch access restrictions remain enforced in MySQL and Redis.
- **Encrypted Contact Information:** Database stores AES-256-GCM ciphertext and HMAC blind indexes; table views display masked contacts (`+63 917 *** **42`), and decrypted contacts are only surfaced in authorized profile view queries.
- **Atomic Chart Numbering:** Patient registration allocates strictly atomic sequential chart numbers (`YYYY-NNNNN`).
