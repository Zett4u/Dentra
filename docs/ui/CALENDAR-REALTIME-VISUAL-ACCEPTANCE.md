# UI Specification & Visual Acceptance: Real-Time Calendar & Drag Rescheduling

## 1. Visual Token Alignment (Legacy V1 Parity)
- **Primary Navy**: `#122a50` (Headers, active day badges, primary buttons).
- **Accent Gold**: `#c5a059` (Today indicator tab, appointment accent borders).
- **Status Green**: `#10b981` / `bg-emerald-500` (Live connection pulse, confirmed status).
- **Warning Amber**: `#f59e0b` / `bg-amber-500` (Reconnecting state pulse).
- **Error Rose**: `#e11d48` / `bg-rose-500` (Offline state, conflict alert banner).

## 2. Connection State Badge Specification

### Desktop Placement (`CalendarToolbar.tsx`)
Rendered inline next to the main header title:
- **`live`**: Light green pill (`bg-emerald-50 text-emerald-800 border-emerald-200`) with animated green ping dot (`animate-ping`).
- **`synchronizing`**: Light sky pill (`bg-sky-50 text-sky-800 border-sky-200`) with static blue dot.
- **`reconnecting`**: Light amber pill (`bg-amber-50 text-amber-800 border-amber-200`) with pulsing amber dot (`animate-pulse`).
- **`offline`**: Slate pill (`bg-slate-100 text-slate-700 border-slate-300`) with "Reconnect" text button.

### Mobile Placement
Compact dot rendered directly in the single-row mobile header next to the search icon.

## 3. Drag Reschedule Confirmation Modal (`[data-testid="drag-reschedule-confirm-modal"]`)
- **Backdrop**: Semi-transparent slate (`bg-slate-900/60 backdrop-blur-xs`).
- **Container**: Rounded modal (`rounded-xl bg-white shadow-2xl max-w-md w-full border border-slate-200`).
- **Header**: Navy title "Reschedule Appointment" with calendar icon.
- **Body Details**:
  - Patient Name & Chart Number.
  - Doctor & Branch context.
  - Original Schedule vs Proposed Schedule.
- **Actions**:
  - Cancel Button: `data-testid="confirmRescheduleCancelBtn"` (calls `info.revert()`).
  - Confirm Button: `data-testid="confirmRescheduleSubmitBtn"` (navy/gold primary action button).

## 4. Month Popover Viewport Containment
- Popovers triggered by `+N more` links in FullCalendar Month view are constrained to `max-height: min(480px, calc(100vh - 120px))`.
- Internal appointment list enables thin scrollbar (`overflow-y: auto`).
- A `MutationObserver` repositions popover `top` if it extends past `window.innerHeight - 16`.

