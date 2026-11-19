# DENTRA V2 — Phase 2: Design Specification

## 1. Brand Tokens & Color Palette
- **Primary Brand Navy**: `#122a50` — Used for main brand accents, headers, primary buttons, and hero highlights.
- **Secondary Accent Gold**: `#c5a059` — Used for active state indicators, badges, and brand highlights.
- **Operational Teal / Emerald**: `#0d9488` / `#10b981` — Used for positive actions, active queue badges, and available dentist statuses.
- **Warning Amber**: `#f59e0b` — Used for pending appointments, waiting time indicators, and cautionary notices.
- **Destructive Rose / Red**: `#e11d48` — Used for cancellation, no-show, sign-out, and urgent alerts.
- **Neutral Canvas**: `#f8fafc` (Slate 50) — High-legibility clinical background.
- **Surface Cards**: `#ffffff` (White) with subtle border `1px solid #cbd5e1` (Slate 300) or `#e2e8f0` (Slate 200).

---

## 2. Button Hierarchy & Interaction System
1. **Primary Action**:
   - `bg-[#122a50] hover:bg-[#1b3a6b] text-white shadow-sm font-semibold rounded-xl px-4 py-2 text-sm`
   - Example: "+ Add Walk-in" button on Reception Header.
2. **Secondary / Utility Action**:
   - `bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-semibold rounded-xl px-4 py-2 text-sm`
   - Example: "Public TV Display" button on Reception Header.
3. **Table Row Actions**:
   - Compact buttons (`px-3 py-1 text-xs rounded-lg`) with contextual styling (`View`, `Check In`, `Call Patient`).
4. **Destructive Action**:
   - `text-rose-600 hover:bg-rose-50 font-semibold rounded-xl px-3 py-2 text-xs`
   - Example: "Sign Out" button in User Dropdown Menu.

---

## 3. Typography & Spacing Standard
- **Primary Typeface**: System UI sans-serif stack (`ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto`).
- **Heading 1 (Page Title)**: `text-xl sm:text-2xl font-bold tracking-tight text-[#122a50]`
- **Section Headers**: `text-base font-bold text-[#122a50]`
- **Body / Metadata**: `text-sm text-slate-600` or `text-xs text-slate-500`
- **Spacing Units**: 4px base grid (`p-2.5`, `p-4`, `p-6`, `gap-3`, `gap-6`).

---

## 4. Public TV Display Layout Specifications
- **Aspect Ratio**: 16:9 widescreen layout with responsive scaling for 1080p / 4K monitors.
- **Header Section (h-20)**:
  - Left: Clinic brand mark, Clinic Name, Branch Name.
  - Center: Date display (`THURSDAY, NOVEMBER 19, 2026`) and Live Clock (`HH:MM:SS AM/PM`).
  - Right: Live connection indicator, Audio chime toggle button, Fullscreen toggle button.
- **Body Grid (2-Column Split)**:
  - **Left Hero Panel (5-column span)**: Dedicated "NOW CALLING" area.
    - If active calls exist: High-contrast calling cards displaying Doctor Name, Room Name ("ROOM 01"), Patient Public Code ("Q-001"), Formatted Name ("VALDEZ, A."), and directional guidance ("PLEASE PROCEED TO ROOM 01").
    - If no active calls: Calming standby card with `bi-heart-pulse` icon and "NO ACTIVE CALLS - PLEASE WAIT FOR YOUR NUMBER TO BE ANNOUNCED".
  - **Right Queue Grid (7-column span)**:
    - Left Sub-column: `APPOINTED` tickets (Green accent header badge).
    - Right Sub-column: `WALK-IN` tickets (Blue accent header badge).
    - Each ticket row displays Ticket Code (`Q-002`), Patient Privacy Name (`CRUZ, M.`), and Attending Doctor / Room.
