# S1-UI-LEGACY-V1-MIRROR — IMPLEMENTATION

**Sprint Phase:** S1-UI-LEGACY-V1-MIRROR  
**Feature Branch:** `feature/legacy-v1-exact-ui-mirror`  
**Base Commit:** `4e882cc`

---

## 1. Files Modified or Created

| File Path | Action | Description |
| :--- | :--- | :--- |
| `resources/css/legacy-theme.css` | **Created** | Centralized design tokens extracting verified Legacy V1 colors, spacing, typography, and button styles. |
| `resources/css/app.css` | **Modified** | Imported `bootstrap-icons/font/bootstrap-icons.css` and `./legacy-theme.css`, configured Inter font in Tailwind `@theme`. |
| `resources/views/app.blade.php` | **Modified** | Added Google Fonts preconnect and Inter stylesheet link (`400, 500, 600, 700, 800`). |
| `resources/js/Components/ui/AppShellLayout.tsx` | **Modified** | Reconstructed Legacy V1 sidebar (`#0e2238`), gold active state (`#c5a059`), topbar (`h-16`), context badges, and responsive off-canvas drawer. |
| `resources/js/Components/ui/Button.tsx` | **Modified** | Updated button variants to match Legacy V1 navy primary (`#354a78` / `#122a50`), focus ring (`#2897b3`), and added `isPill` support. |
| `resources/js/Components/ui/InputField.tsx` | **Modified** | Updated border (`#dfe6e8`) and focus ring (`#2897b3`) for inputs and select fields. |
| `resources/js/Components/ui/SearchInput.tsx` | **Modified** | Updated search icon to Bootstrap Icons `bi-search`, border (`#dfe6e8`), and focus ring (`#2897b3`). |
| `resources/js/Components/ui/DataTable.tsx` | **Modified** | Updated table wrap border (`#dfe6e8`) and header background (`#f8fafc`). |
| `resources/js/Components/ui/PageHeader.tsx` | **Modified** | Updated title font to `#122a50` and border to `#dfe6e8`. |
| `resources/js/Components/ui/StateFeedback.tsx` | **Modified** | Replaced generic alert colors with Bootstrap/Legacy V1 alert tones (`alert-success`, `alert-danger`, etc.). |
| `resources/js/Pages/Patients/RegistryShell.tsx` | **Modified** | Reconstructed exact Legacy V1 patient directory: surface card, header toolbar, search group, table row styling, 5-button action group, centered intake modal, and demographics profile modal. |
| `public/images/brand/` | **Created** | Copied Dominguez Dental Aesthetics brand logo assets from Legacy V1 (`dominguez-logo-full.png`, `logo-wbg.png`). |
| `tests/e2e/legacy-v1-visual-mirror.spec.ts` | **Created** | Comprehensive Playwright visual verification across Desktop (1440×900, 1366×768), Tablet (768×1024), and Mobile (390×844) viewports. |
| `tests/e2e/patient-registration.spec.ts` | **Modified** | Added dynamic uniqueness suffix to test fixtures to prevent duplicate email collisions against persistent test database. |
| `package.json` / `package-lock.json` | **Modified** | Added `bootstrap-icons` dependency (0 vulnerabilities). |

---

## 2. Technical Highlights

### 2.1 CSS & Tailwind v4 Theme Integration
In Tailwind CSS v4, custom utility classes and design tokens are defined via standard CSS custom properties in `legacy-theme.css` and imported directly into `resources/css/app.css`:
```css
@import 'tailwindcss';
@import 'bootstrap-icons/font/bootstrap-icons.css';
@import './legacy-theme.css';

@theme {
    --font-sans: 'Inter', ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}
```
Vite automatically processes font files (`bootstrap-icons-*.woff2`) into `public/build/assets/` during `npm run build`.

### 2.2 Preserving Backend Capabilities & Security
No changes were made to backend controllers, domain actions, cryptographic services, or tenant isolation middleware. The existing backend routes:
- `GET /app/patients`
- `POST /app/patients`
- `GET /app/patients/{patient}`
continue to execute atomic chart numbering, AES-256-GCM encryption, HMAC-SHA256 blind indexing, and fail-closed tenant scoping without modification.
