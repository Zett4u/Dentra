# DENTRA V2 — Device and Viewport Testing Matrix

**Milestone:** Mobile UI Finalization  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Target Viewport Verification Matrix

All core application views were evaluated against standard mobile and tablet viewport resolutions:

| Viewport Width | Typical Devices | Layout Strategy | Status | Observations |
|---|---|---|---|---|
| **320px** | iPhone SE (1st gen), small Android | Single-column cards, compact font scale (11–12px) | **PASS** | No horizontal overflow; treatment card financial grid wraps cleanly; header icons fit. |
| **360px** | Samsung Galaxy S-series, standard Android | Single-column cards, 4-pillar financial grid | **PASS** | Touch targets >= 44px; bottom nav 5 tabs properly spaced with labels. |
| **375px** | iPhone 12/13 Mini, iPhone SE (2nd/3rd gen) | Native card layout, FullCalendar Day view | **PASS** | Fluid typography, calendar time slots scroll smoothly without pinching. |
| **390px** | iPhone 12/13/14/15/16 | Native card layout, Day & Week grid | **PASS** | Optimal touch comfort; Google Calendar date header displays full month name and pills. |
| **412px** | Google Pixel 7/8/9, Galaxy S23/S24 | Fluid card layout, 2-column dashboard metrics | **PASS** | Clean card elevation, treatment card edit mode inputs perfectly centered. |
| **430px** | iPhone 14/15/16 Pro Max | Fluid card layout | **PASS** | Ample breathing room, high touch accuracy on procedure catalog items. |
| **600px** | Small Android tablets, large foldables | 2-column cards, FullCalendar Day/Week grid | **PASS** | Smooth adaptive transition from single-column to dual-column metrics. |
| **768px** | iPad Mini, iPad (portrait), tablet breakpoints | Tablet hybrid: bottom nav visible, split controls | **PASS** | FullCalendar week grid renders cleanly; Digital Index Card table transitions to desktop mode. |
| **1024px+** | iPad Pro (landscape), laptops, desktop monitors | **Desktop Viewport**: left sidebar, multi-column tables | **PASS** | **Desktop Protected**: Identical to accepted baseline, zero visual changes. |

---

## 2. Dynamic Viewport & Edge Conditions Tested

1. **Safe-Area Insets (`env(safe-area-inset-bottom)`)**:
   - Tested on notched iPhones and Android gestural navigation bars.
   - `MobileBottomNav` properly applies bottom padding (`pb-[env(safe-area-inset-bottom,16px)]`), ensuring navigation icons are never blocked by the iOS Home Bar.
   - Page containers use `pb-24` so content scrolls fully above the navigation bar.

2. **Virtual Keyboard Handling**:
   - Verified that on input focus in the mobile treatment card editor, fields scroll into center view without hiding form action buttons behind the virtual keyboard.
   - Dynamic viewport height (`max-h-[90dvh]`) prevents sheet cutoffs.

3. **Orientation Changes (Portrait vs Landscape)**:
   - In portrait mode: day-first calendar grid with segmented switcher; vertical treatment card stack.
   - In landscape mode: expanded time grid and wider card columns with zero text clipping.

4. **Empty and Loading States**:
   - Clean empty states with icon and action button when no appointments, procedures, or patients match the active search/filters.
