# DENTRA V2 Calendar Implementation Architecture & Plan

**Document:** `docs/quality-control/calendar-finalization/04-v2-implementation-plan.md`  
**Scope:** Engineering blueprint and implementation tasks to finalize the Calendar and Appointment Management system in DENTRA V2.  

---

## 1. Implementation Scope & Gap Analysis

Based on our analysis of legacy specifications and the existing DENTRA V2 codebase, the following components and refinements are identified:

| Component | Current V2 State | Required Finalization Action | Priority |
|---|---|---|---|
| **FullCalendar Integration** | Fully functional with classic theme, daygrid, timegrid, list, interaction. | Add `businessHours`, `eventConstraint: 'businessHours'`, and `selectConstraint: 'businessHours'` to natively enforce operating hour constraints. | High |
| **Floating Add Button** | Present in legacy as `mobile-fab.php`; missing in V2 calendar. | Implement floating (+) action button in `Calendar.tsx` at bottom-right (`fixed bottom-6 right-6`), triggering `CreateAppointmentModal`. | High |
| **Mini-Sidebar Cleanup** | `CalendarSidebar.tsx` contains an obsolete "Calendar Settings" button (lines 309–319). | Remove the "Calendar Settings" button from `CalendarSidebar.tsx` while preserving clinic settings in global administrative views. | High |
| **Rescheduling Invariants** | `RescheduleAppointmentAction.php` enforces operating hours, lunch break, and optimistic locks. | Ensure `no_show` status is eligible for rescheduling (staff correcting missed patient). | High |
| **Drag & Drop Reversion** | `ClinicCalendar.tsx` features `clinicConfirmRescheduleOverlay` with `info.revert()`. | Verified: rollback occurs on Cancel or HTTP 409/422 failure. | Verified |
| **Email Notifications** | `DB::afterCommit` dispatches `SendAppointmentConfirmationEmailJob`. | Verified: tokens invalidated and emails sent strictly after commit. | Verified |
| **Appointment Quick View Drawer** | Two tabs: Details & Billing. Summary totals and invoice table present. | Verified: Check-in, Start Visit, Reschedule, Cancel, Duplicate, and Copy Link present. | Verified |

---

## 2. Detailed Technical Plan

### 2.1 Mini-Sidebar Cleanup
- **Target File:** `resources/js/Pages/Appointments/Components/CalendarSidebar.tsx`
- **Action:** Delete the footer item containing `#btnSidebarSettings` and the "Calendar Settings" label. The mini-calendar sidebar should focus cleanly on the calendar datepicker, status filters, attending doctor filters, and today's summary metrics.

### 2.2 Floating Add Appointment Button (FAB)
- **Target File:** `resources/js/Pages/Appointments/Calendar.tsx`
- **Action:** Add a floating action button at the bottom right of the calendar viewport.
- **Visual Design:**
  - Rounded full circular/pill button with shadow (`rounded-full shadow-lg hover:shadow-xl bg-blue-600 hover:bg-blue-700 text-white`).
  - Icon: `<i className="bi bi-plus-lg text-lg" />` with accessible label `aria-label="Add Appointment"` and text `"New Appointment"`.
  - Condition: Rendered when `effectiveCanCreate` is true and `!isPrintMode`.
  - Behavior: Clicking calls `setIsCreateModalOpen(true)` with default date set to the active calendar date.

### 2.3 FullCalendar Business Hours & Drop Constraints
- **Target File:** `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`
- **Action:** Add `businessHours`, `selectConstraint`, and `eventConstraint` props to the `<FullCalendar>` component:
  ```tsx
  businessHours={{
      daysOfWeek: [1, 2, 3, 4, 5, 6], // Mon-Sat
      startTime: '08:00',
      endTime: '18:00',
  }}
  eventConstraint="businessHours"
  selectConstraint="businessHours"
  ```
- This ensures that FullCalendar natively prohibits drops onto Sundays or outside `08:00:00` - `18:00:00`, presenting the forbidden cursor and preventing invalid drop events before network calls are even made.

### 2.4 Rescheduling Eligibility Refinement
- **Target File:** `app/Domains/Appointment/Actions/RescheduleAppointmentAction.php` and `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`
- **Action:** Ensure `no_show` appointments can be rescheduled by staff (transitioning the status to `pending_confirmation` for a new date).

---

## 3. Verification & Acceptance Criteria
1. `CalendarSidebar.tsx` renders without the "Calendar Settings" button.
2. Floating Add Button is present and triggers the appointment creation modal.
3. FullCalendar rejects drops outside operating hours via `businessHours` constraint.
4. Drag-and-drop prompts for confirmation and updates the database transactionally.
5. All TypeScript checks pass (`pnpm tsc --noEmit` $\rightarrow$ 0 errors).
6. All automated tests pass (`pnpm test`).
7. Production build succeeds cleanly (`pnpm build`).
