# DENTRA V2 — Phase Zero Print & Document Output Audit

**Audit Scope:** All print buttons, `window.print()` invocations, `@media print` CSS rules, Tailwind `print:*` classes, thermal ticket templates, receipt/invoice modals, clinical index cards, and backend receipt/export routes across `resources/js/`, `resources/css/`, `resources/views/`, and `routes/web.php`.
**Protected Areas:** Print CSS updates must hide navigation chrome (`#clinic-sidebar-nav`, sticky `<header>`, `MobileBottomNav`) via `@media print` / `print:hidden` without altering screen-mode rendering of protected surfaces (`#user-menu-panel`, `Queue/PublicDisplay.tsx`, `Profile/Index.tsx`).

---

## 1. Executive Summary — Critical Print Architecture Findings

1. **Zero Global `@media print` Rules:** Neither `resources/css/app.css`, `resources/css/legacy-theme.css`, nor `resources/css/clinic-calendar.css` contains a single `@media print` block. `AppShellLayout` (sidebar, header, mobile bottom nav, banners) has **zero `print:hidden` classes**.
2. **4 of 6 Print Buttons Print Broken Screen Chrome:** Calling `window.print()` from `Billing/Index.tsx` (Receipt Modal), `Billing/InvoiceShow.tsx`, `Clinical/VisitReceiptModal.tsx`, and `Clinical/TreatmentLedger.tsx` (Print Index Card) outputs the **entire application shell** (sidebar, sticky header, backdrops, modal close buttons, clipped `max-h-[90vh] overflow-y-auto` scrollboxes, and interactive action buttons).
3. **Hardcoded Brand Leak in DCC Thermal Print:** `Pages/DCC/CommandCenter.tsx` (lines 2329–2383) duplicates `#thermal-ticket-print` inline instead of using the shared `Components/Queue/ThermalTicketSlip.tsx`, and **hardcodes `"Dominguez Dental Aesthetics"`** at line 2352 (multi-tenant branding defect!).
4. **Hardcoded Placeholder TIN in BIR Official Receipt:** `Pages/Billing/Index.tsx:1373` hardcodes `Non-VAT Reg. TIN: 000-000-000-000` instead of binding tenant/branch tax registration metadata.
5. **Inconsistent Print Iconography:** The exact same print action uses 3 different icon implementations (`bi-printer`, raw inline `<svg>`, and emoji `🖨️`).

---

## 2. Complete Inventory of Existing Print Buttons & Workflows

| # | Module & File | Trigger Line & Label | Icon Used | Handler | Printable Target Element | `@media print` Isolation? | Observed Defects |
|---|---|---|---|---|---|---|---|
| 1 | **Staff Reception** — `resources/js/Pages/Staff/Dashboard.tsx` | L1508–1518: `"Print Ticket Slip"` (`data-testid="btn-print-ticket-slip"`) inside `#walkinSuccessModal` | Inline `<svg>` (L1514) | `onClick={() => window.print()}` | `<ThermalTicketSlip>` (L1775) rendering `#thermal-ticket-print` | **Yes** — inline `<style>` in `ThermalTicketSlip.tsx:26–45` | Uses `visibility: hidden` on `body *` (can leave blank trailing pages if underlying page is tall); lacks `@page { size: 80mm auto; margin: 0; }`; icon should be `bi-printer`. |
| 2 | **Doctor Command Center** — `resources/js/Pages/DCC/CommandCenter.tsx` | L2182–2189: `"Print Ticket Slip"` inside Walk-In Success Modal | Inline `<svg>` | `onClick={() => window.print()}` | Inline duplicate `#thermal-ticket-print` (L2329–2383) | **Yes** — duplicated inline `<style>` (L2330–2349) | **CRITICAL:** Bypasses shared `ThermalTicketSlip.tsx`; **hardcodes clinic name `"Dominguez Dental Aesthetics"`** (L2352); same blank-page & missing `@page` issues as #1. |
| 3 | **Billing & POS** — `resources/js/Pages/Billing/Index.tsx` | L1552–1559: `"Print Receipt"` inside `[data-testid="invoice-receipt-modal"]` | `<i className="bi bi-printer" />` | `onClick={() => window.print()}` | None isolated (prints full viewport with modal overlay) | **NO — 0 print CSS!** | Prints sidebar, header, dimmed backdrop, underlying billing table, close `✕` button, and modal footer buttons; `max-h-[90vh] overflow-y-auto` clips long procedure lists; hardcodes `TIN: 000-000-000-000` (L1373). |
| 4 | **Billing Invoice Detail** — `resources/js/Pages/Billing/InvoiceShow.tsx` | L236–243: `"Print Receipt"` in `PageHeader` actions | `<i className="bi bi-printer" />` | `onClick={() => window.print()}` | None isolated (prints entire `AppShellLayout` page) | **NO — 0 print CSS!** | Prints sidebar, sticky header, `Record Payment` / `Print Receipt` / `Void Invoice` buttons, and lacks BIR Official Receipt header/tax breakdown/declaration that `Billing/Index.tsx` has (two divergent receipt formats!). |
| 5 | **Clinical Encounter Receipt** — `resources/js/Components/Clinical/VisitReceiptModal.tsx` | L214–223: `"Print Receipt"` inside `#cwReceiptModal` (mounted by `Pages/Clinical/Workspace.tsx:1434`) | Inline `<svg>` (L219) | `handlePrint` -> `window.print()` (L64–66) | `<div id="printableReceiptArea">` (L103) — **ID exists, but NO CSS targets it!** | **NO — 0 print CSS!** | Prints entire Clinical Workspace behind modal + dimmed overlay + footer (`Print Receipt`, `Email Receipt`, `Close`, `Return to DCC →`); lacks BIR Official Receipt header/TIN/tax breakdown; formats currency with raw `.toFixed(2)` instead of `formatPeso`. |
| 6 | **Clinical Index Card** — `resources/js/Components/Clinical/TreatmentLedger.tsx` | L549–557: `"Print Index Card"` (`data-testid="btn-print-index-card"`) | Emoji `🖨️` (L555) | `onClick={() => window.print()}` | None isolated! (`digital-index-card-table` is hidden unless `showHistory` is toggled open!) | **NO — 0 print CSS!** | Prints entire Clinical Workspace + sidebar + editable form inputs; if user hasn't toggled History open, the index card isn't even in the DOM; 12-column table overflows portrait A4 and is wrapped in `overflow-hidden` (L1225). |

---

## 3. Existing `@media print` & `print:*` CSS Audit

### 3.1 Stylesheets (`resources/css/`)
| File | `@media print` Blocks | `@page` Rules | Findings |
|---|---:|---:|---|
| `resources/css/app.css` | **0** | **0** | No print reset, no shell hiding, no `.print-only` / `.no-print` utilities, no color-adjust rules (`print-color-adjust: exact`). |
| `resources/css/legacy-theme.css` | **0** | **0** | None. |
| `resources/css/clinic-calendar.css` | **0** | **0** | None. |

### 3.2 Inline `<style>` Print Rules & Tailwind `print:*` Classes (`resources/js/`)
Only **2 occurrences** exist in the entire codebase:
1. `resources/js/Components/Queue/ThermalTicketSlip.tsx` (lines 25–45):
   - Uses `className="hidden print:block font-mono text-black"` and injects inline `<style>` with `body * { visibility: hidden !important; }` + `#thermal-ticket-print { position: fixed; left: 0; top: 0; width: 80mm; }`.
   - **Limitation:** `visibility: hidden` keeps the full-height app DOM in document flow, frequently causing browsers to emit 2–3 blank pages after the 80mm slip; lacks `@page` sizing; if mounted on a page with another print target, global `body *` rule conflicts.
2. `resources/js/Pages/DCC/CommandCenter.tsx` (lines 2329–2349):
   - Verbatim duplicate of #1 with hardcoded `"Dominguez Dental Aesthetics"` branding.

### 3.3 Related Non-Print Export & Email Receipt Routes (`routes/web.php`)
Currently, there are **no server-side PDF/Blade print routes**. Related document delivery routes are:
- `POST /app/clinical/encounters/{visit}/receipt/send` (`ClinicalWorkspaceController@sendReceipt`) — transactional email receipt.
- `POST /app/billing/invoices/{invoice}/email-receipt` (`BillingInvoiceController@emailReceipt`) — transactional email receipt.
- `POST /app/foundation/exports` & `GET /app/foundation/exports/{export}/download` — cryptographic clinic data archive export.
- `GET /app/platform/monitoring/audit/export` (`PlatformMonitoringController@exportAuditCsv`) — platform audit CSV export.

---

## 4. Required Print Architecture & Standardized Document Layouts

To eliminate broken chrome output, page-clipping, and brand/receipt inconsistencies, Phase 2 reconstruction must establish a **centralized `@media print` stylesheet layer** in `resources/css/app.css` (or imported `resources/css/print.css`) plus **dedicated, reusable printable document components**.

### 4.1 Global Print CSS Architecture (`resources/css/print.css` imported by `app.css`)
- **Shell Suppression:** Hide `#clinic-sidebar-nav`, `header.dentra-glass-header`, `[data-testid="mobile-bottom-nav"]`, `#calendarSidebar`, `[data-testid="admin-breadcrumb"]`, modal backdrops, and any `.no-print` / `print:hidden` control via `display: none !important` (NOT `visibility: hidden`, preventing ghost blank pages).
- **Active Print Surface Isolation:** Use a declarative root attribute or container pattern (e.g., `body[data-print-mode="thermal-80mm"]`, `body[data-print-mode="document-a4"]`, `body[data-print-mode="landscape-a4"]`) so only the active `.dentra-print-sheet` renders with `display: block !important; position: static !important; max-height: none !important; overflow: visible !important;`.
- **Page Break & Typography Hygiene:**
  - `thead { display: table-header-group; }` (repeats table headers across multi-page tables).
  - `tr, .print-keep-together { break-inside: avoid; page-break-inside: avoid; }`.
  - `-webkit-print-color-adjust: exact; print-color-adjust: exact;` for subtle brand navy/gold accents & status indicators while keeping backgrounds crisp white for toner efficiency.
  - Standardize every print trigger icon to `<i className="bi bi-printer" aria-hidden="true" />`.

### 4.2 Required Standardized Print Document Layouts

| # | Document Layout | Paper / `@page` Spec | Consumers | Required Sections & Compliance Standards |
|---|---|---|---|---|
| **P-1** | **80mm Thermal Queue Ticket Slip** (`ThermalTicketSlip.tsx`) | `@page { size: 80mm auto; margin: 2mm; }` (monochrome high-contrast thermal) | `Staff/Dashboard.tsx`, `DCC/CommandCenter.tsx` *(remove inline duplicate!)* | Dynamic `tenant.name` + `branch.name` (zero hardcoded clinic names), dashed dividers, bold `QUEUE TICKET`, large `36px` monospace queue code (`Q-001`), position in line, arrival time, attending doctor, zero-PHI privacy notice (no patient full name on public-facing slip unless explicitly required). |
| **P-2** | **Philippine BIR Official Receipt / Sales Invoice** (`PrintableOfficialReceipt.tsx`) | `@page { size: A4 portrait; margin: 12mm; }` (with clean compact half-page/A5 option) | `Billing/Index.tsx` (Receipt Modal), `Billing/InvoiceShow.tsx`, `Clinical/VisitReceiptModal.tsx` | Unified BIR RR 18-2012 / R.A. 11976 format across all 3 entry points: Clinic Name, Branch Address & Contact, dynamic TIN (from tenant/branch config, no `000-000-000-000` placeholder), Document Type badge (`OFFICIAL RECEIPT / SALES INVOICE`), Invoice/OR #, Issue Date (`en-PH`), Patient Name & Chart #, Attending Dentist, Itemized Procedures table (`Procedure`, `Tooth #`, `Qty`, `Gross`, `Discount`, `Net` with `tabular-nums`), BIR Tax Breakdown (`VATable`, `VAT-Exempt Medical/Dental`, `Zero-Rated`, `12% VAT`), Settlement Summary (`Gross`, `Paid`, `Balance Due`), Recorded Payments ledger, Authorized Cashier signature line, and BIR compliance footer disclaimer. |
| **P-3** | **Patient Digital Treatment Index Card** (`PrintableIndexCard.tsx`) | `@page { size: A4 landscape; margin: 10mm; }` | `Clinical/TreatmentLedger.tsx`, `Patients/RegistryShell.tsx` (Patient Profile Index Card tab) | Works even when collapsible history panel is closed! Clinic/Branch letterhead, Patient identity header (Full Name, Chart #, DOB/Age, Primary Doctor, Generated Timestamp), Running Financial Summary bar (Total Charges, Total Paid, Outstanding Balance), Full chronological 10–12 column ledger with repeating `thead` across pages, tooth number badges, clinician attribution, and clinical confidentiality footer (`CONFIDENTIAL DENTAL RECORD`). |
| **P-4** | **Clinical Visit Summary & Follow-Up Slip** *(optional/combined with P-2)* | `@page { size: A4 portrait; margin: 12mm; }` | `Clinical/VisitReceiptModal.tsx` | Extends P-2 with scheduled Follow-Up appointment date/type/notes box and post-operative care reminder block without printing modal chrome or `Return to DCC →` buttons. |
| **P-5** | **Operational / Management Summary Report** *(new gap closure)* | `@page { size: A4 landscape; margin: 12mm; }` | `Admin/Reports.tsx`, `Appointments/Calendar.tsx` (Daily Schedule print) | Clinic letterhead, reporting period & branch filter metadata, KPI summary strip, Branch Performance table (with repeating headers and right-aligned `tabular-nums` PHP totals), generated-by actor & timestamp footer. |

---

## 5. Print Verification Checklist for Implementation Phase

- [ ] Replace inline `#thermal-ticket-print` in `DCC/CommandCenter.tsx:2329–2383` with `<ThermalTicketSlip>` using dynamic `tenant?.name` & `branch?.name` (0 occurrences of `"Dominguez"` remaining).
- [ ] Create `resources/css/print.css` imported by `resources/css/app.css` and add `print:hidden` to `AppShellLayout` chrome (`#clinic-sidebar-nav`, header, `MobileBottomNav`, banners).
- [ ] Build shared `PrintableOfficialReceipt` and wire into `Billing/Index.tsx`, `Billing/InvoiceShow.tsx`, and `VisitReceiptModal.tsx` (single BIR-compliant format).
- [ ] Build `PrintableIndexCard` (A4 landscape) and wire into `TreatmentLedger.tsx` (and `Patients/RegistryShell.tsx`), decoupling print output from collapsible `showHistory` UI state.
- [ ] Standardize all 6+ print buttons to `bi-printer` (removing `🖨️` emoji and inline print SVGs).
- [ ] Validate every printable workflow via Chromium `page.emulateMedia({ media: 'print' })` Playwright PDF/screenshot checks confirming zero sidebar/header/modal-backdrop leakage and zero clipped rows.
