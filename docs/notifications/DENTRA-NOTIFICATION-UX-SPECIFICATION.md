# DENTRA Notification & Action Center UX Specification

1. **Design Tokens & Primitives Reused:** `#122a50` navy primary, `#0d9488` teal accent, `#c5a059` gold emphasis, `44px` minimum touch targets, `Drawer` (`z-[1100]`), `StatusBadge`, `Toaster`, existing DENTRA glass header (`z-[1020]`) & `NotificationBell` dropdown (`z-[1060]`).
2. **Notification Bell (`NotificationBell.tsx`) & Mobile Calendar Integration:**
   - Displays branch-scoped unread badge synced live via SSE `dentra:notification-created` & `dentra:notification-sync`.
   - Adds `All` / `Unread` filter pills inside dropdown, shows up to 15 previews (`title`, authorized `patient_name`, `schedule_label`, `category`, `priority` indicator, `action_label`), and links directly to `/app/notifications` + `/app/notifications?tab=actions`.
   - `CalendarToolbar.tsx` mounts `<NotificationBell className="lg:hidden" />` inside both mobile and `< lg` tablet headers where `AppShellLayout` hides its global `<header>` on Calendar.
3. **Full Center Page (`/app/notifications` -> `resources/js/Pages/Notifications/Center.tsx`):**
   - Tabbed workspace (`Inbox` | `Action Center`) registered inside `PersistentAppShell`.
   - **Inbox:** Status tabs (`All`, `Unread`, `Read`, `Archived`), search, category/priority selects, cursor `"Load Older Notifications"`, archive button, click-through via `/app/notifications/{id}/open`.
   - **Action Center:** `Team Queue`, `My Assigned / Claimed`, `Overdue / Escalated`, `Completed History`, queue filter, Claim / Release / Reassign / Complete controls, HTTP `409` conflict banner, Task Detail & Event History `Drawer`.
   - **Preferences `Drawer`:** `all` / `important_only` / `muted` sound mode, overnight quiet hours (`HH:MM`–`HH:MM`), IANA timezone, synthesized Web Audio API chime (`resources/js/lib/notificationSound.ts`) unlocked silently on gesture, `NotAllowedError`-safe, never plays during initial load or reconnect catch-up.
4. **Calendar & Workflow Click-Through:**
   - Appointment click-through navigates to `/app/calendar?date={day}&appointment_id={id}&source=notification`. `AppointmentCalendarController` resolves `deepLinkAppointment` directly (jumping to rescheduled months and rendering cancelled/no-show states inside `AppointmentQuickView` rather than dropping via `->active()`, or surfacing `deepLinkNotice` cleanly when unavailable in the active branch).
   - Follow-Up / Availability links open `/app/follow-ups?tab=ready_to_schedule&invitation_id={id}` (auto-opening `AvailabilityReviewDrawer`) or `/app/follow-ups?section=clinical_recalls&followup_id={id}`; billing links open `/app/billing/invoices/{invoiceId}`.
