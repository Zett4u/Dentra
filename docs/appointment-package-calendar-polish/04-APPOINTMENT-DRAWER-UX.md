# Appointment Details Drawer & Mobile Sheet UX (`docs/appointment-package-calendar-polish`)

## Visual Alignment & Design Cleanup (`resources/js/Pages/Appointments/Components/AppointmentQuickView.tsx`)

1. **Unified Seamless White Header (Desktop & Mobile)**
   - Replaced stacked dark-navy divs (which produced a horizontal anti-aliasing seam on rounded mobile sheets) with a single unified `bg-white border-b border-slate-100 rounded-t-3xl sm:rounded-none` header matching `CreateAppointmentModal`.
   - Displays crisp `Appointment Details` title, `Active Branch: {branchName}` subtitle, optional `Read-Only` indicator, and rounded close button without decorative icons.

2. **Noise-Free Enterprise Hierarchy**
   - Removed repetitive section/tab/button icons across Patient Summary, Details/Billing tabs, Schedule, Practitioner, Branch, Purpose of Visit, Clinical Notes, and action buttons.
   - Desktop renders a focused `460px–496px` right slide-over; Mobile renders a native `92dvh` safe-area bottom sheet (`overscroll-contain`) with sticky action bar.

3. **Logical Action Grouping & Preserved State Guards**
   - **Primary Sticky Dock (`Close` + 1 primary CTA)**: `Confirm` (`pending_confirmation`), `Check In` (`confirmed`/`pending_confirmation`/`needs_reschedule` when authorized), or `Start Visit` (verified assigned doctor).
   - **Secondary Appointment Tools Grid (`2-column`)**: `Reschedule` (respects `NON_RESCHEDULABLE_STATUSES`), `Send Reminder`, `View Patient Record`, and `Duplicate`.
   - **Separated Exceptional / Destructive Actions**: `No-Show` (past un-cancelled eligible appointments) and `Cancel Appointment` (non-terminal authorized appointments, opening structured `cancelAppointmentModal`).
   - Empty `Purpose of Visit` and `Clinical Notes` sections are omitted cleanly rather than rendered as blank placeholders.
