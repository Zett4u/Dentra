# 04 — Clinic Settings Cleanup

**Domain:** Administrative UI Simplification & Anti-Duplication  
**Scope:** `/app/admin/settings` (`resources/js/Pages/Admin/Preferences.tsx`)  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Executive Summary

In accordance with architectural standards and the user prompt, redundant and conflicting configuration sections have been permanently removed from the Clinic Settings page:

1. **Transactional Email & Reply-To Routing Section Removed:**
   - *Previous state:* Exposed a redundant `Clinic Reply-To Mailbox (Optional)` field in Clinic Settings.
   - *New state:* Completely removed from `/app/admin/settings`.
   - *Canonical Source of Truth:* Branch-level Reply-To configuration lives authoritatively in **Operational Branch Management** (`/app/admin/branches` via `branches.reply_to_email`). The shared notification resolver (`ClinicEmailIdentityResolver`) continues to route patient replies to the active operational branch.

2. **Clinical Workspace Preference Display Removed:**
   - *Previous state:* Displayed "Clinical workspace: Digital Index Card" and an obsolete "Save Clinical Preferences" button.
   - *New state:* Removed from settings. The Digital Index Card (DIC) is the standardized, authoritative clinical workspace across DENTRA V2. Users cannot toggle or misconfigure clinical chart views from this page.
   - *Button Updated:* Standardized to "Save Clinic Settings".

3. **Service & Procedure Fee Catalog Section Removed:**
   - *Previous state:* Displayed a duplicate Service & Procedure Fee Catalog card on the settings page.
   - *New state:* The catalog has been removed from `/app/admin/settings`.
   - *Canonical Location:* Accessible in the unified console: **Clinic Packages & Services** (`/app/admin/packages-services?tab=services`). No underlying models or APIs were deleted; only the redundant presentation was removed.

4. **Removal of `custom` ("Custom / Hybrid Mode"):**
   - The obsolete `custom` mode button has been removed from the visible Operations Mode radio cards, leaving the two canonical options:
     - `solo_practice` ("Solo Practice / All-in-One")
     - `team_based` ("Team-Based Practice")

---

## 2. Preserved Practice Profile Settings

The cleaned `/app/admin/settings` page now focuses exclusively on essential practice governance:
- **Practice Name:** Display name used across the system (`tenants.name`).
- **Clinic Timezone:** Authoritative default timezone for the practice (`tenants.timezone`).
- **Currency:** Financial billing currency code (`tenants.currency`, e.g. `PHP`).
- **Clinic Operations Mode:** Selectable between `solo_practice` and `team_based`.
- **Clinic Practice Logo:** Authorized logo upload for receipts and email headers.

---

## 3. UI Implementation Reference (`Preferences.tsx`)

```tsx
// Operations Mode Cards - Cleaned to the two real modes:
<label
    data-testid="radio-ops-solo"
    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-all ${
        form.operations_mode === 'solo_practice'
            ? 'border-[#0d9488] bg-teal-50/40 ring-1 ring-[#0d9488]'
            : 'border-slate-200 bg-white hover:border-slate-300'
    }`}
>
    ...
</label>

<label
    data-testid="radio-ops-team"
    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-all ${
        form.operations_mode === 'team_based'
            ? 'border-[#0d9488] bg-teal-50/40 ring-1 ring-[#0d9488]'
            : 'border-slate-200 bg-white hover:border-slate-300'
    }`}
>
    ...
</label>
```

---

## 4. Verification

- Verified via automated feature test `test_clinic_settings_page_and_update_without_reply_to_or_chart_selector`:
  - `GET /app/admin/settings` returns HTTP 200 without reply-to fields or chart selectors.
  - `POST /app/foundation/preferences` cleanly updates `operations_mode`, `name`, `timezone`, and `currency`.
