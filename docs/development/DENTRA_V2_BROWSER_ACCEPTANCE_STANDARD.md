# DENTRA V2 — Browser Acceptance Standard

**Date:** 2026-11-25  
**Tools:** Antigravity Native Browser (`chrome_devtools` MCP when available) + Browser Use (`browser-use==1.0.8`)

---

## 1. Browser Tool Precedence
1. **Prefer Antigravity's native browser (`chrome_devtools` MCP)** when exposed in the session.
2. **Use Browser Use (`~/.local/bin/browser-use`)** via Python stdin (`new_tab`, `page_info`, `capture_screenshot`, `js`, `click_at_xy`, `fill_input`) as the reproducible CLI browser runner when native DevTools is unavailable or scripted multi-step verification is needed.

---

## 2. Required Verification Scope for Feature Changes
Every browser acceptance pass against the running local application (`http://127.0.0.1:8000`) must use **synthetic patients and isolated test data only** and verify:
- Authentication & session handling
- Role-specific dashboards (Reception, Doctor Command Center, Admin)
- Shared DCC + Reception queue operations and doctor appointment priority
- Appointment creation, check-in, walk-in intake, and rescheduling
- Patient Workspace & Patient Records (Digital Index Card, Treatment Ledger, SOAP Notes, 5-image attachments)
- Billing, invoices, payments, and encounter completion receipts
- Desktop (`1440px`), Tablet (`768px`), and Mobile (`390px`) responsiveness

During every run, inspect: screenshots, console errors, failed network requests (`4xx`/`5xx`), loading/empty states, responsive overflow, and displayed financial totals.

---

## 3. Truthful Reporting Categories
Every report must explicitly separate:
1. **Automated test pass** (PHPUnit, Vitest, `tsc --noEmit`, Vite build)
2. **Browser workflow pass** (observed in live Chromium/Chrome)
3. **Human acceptance** (operator sign-off)
4. **Blocked or untested functionality** (exact environment blocker, never marked as passed)
