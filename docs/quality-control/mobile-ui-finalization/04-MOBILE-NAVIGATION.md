# DENTRA V2 — Mobile Navigation & Shell Architecture

**Milestone:** Mobile UI Finalization  
**Repository:** `/home/zendrick/projects/Clinic`

---

## 1. Persistent 5-Destination Bottom Navigation (`MobileBottomNav.tsx`)

The bottom navigation bar docks persistently on mobile viewports (< 1024px / `lg`), providing one-touch access to the clinic's core operational pillars:

```
[ 🏠 Home ]  [ 📅 Calendar ]  [ 🦷 DCC / Work ]  [ 👥 Patients ]  [ ⋯ More ]
```

### Destination Mapping by Role & Operations Mode

1. **Home (`/app/dashboard` or `/app/admin`)**:
   - Executive & clinical operational overview.
   - Live queue snapshot, quick links, today's schedule summary.
2. **Calendar (`/app/appointments`)**:
   - Google Calendar-inspired responsive scheduling interface.
   - Day / Week / Month / Agenda view switcher with touch date navigation.
3. **Workspace / DCC (`/app/dcc` or `/app/patients`)**:
   - For clinical users (doctors, solo practitioners): Direct link to Doctor Command Center.
   - For staff / admin: Direct link to Reception Queue or Patient Workspace.
4. **Patients (`/app/patients`)**:
   - Patient search, registration, directory, and medical/treatment profiles.
5. **More (Drawer / Bottom Sheet)**:
   - Reveals all secondary authorized destinations:
     - Follow-Up Center (`/app/follow-ups`)
     - Billing & Collections (`/app/billing`)
     - Packages & Services (`/app/admin/packages-services`)
     - Workforce & Schedules (`/app/admin/workforce`)
     - Branch Management (`/app/admin/branches`)
     - Clinic Settings & Audit Logs (`/app/admin/settings`, `/app/audit-logs`)
     - Active Branch Switcher
     - User Profile & Logout

---

## 2. Compact Top Mobile Header

All application screens feature a standardized top mobile app bar:
- **Left**: Branch indicator pill (e.g. `Makati Branch ▾`) or Back navigation button when inside nested drawers/subviews.
- **Center**: Current page title (e.g. "Appointments", "Treatment Ledger", "Patient Profile").
- **Right**: Notification bell (with unread count badge) and quick user avatar.
- **Safe Area**: Uses `pt-[env(safe-area-inset-top)]` with `sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200`.

---

## 3. Keyboard & Inset Handling

To prevent mobile action buttons or navigation tabs from conflicting with the on-screen virtual keyboard:
- Inputs scroll smoothly into view on focus (`scrollIntoView({ behavior: 'smooth', block: 'center' })`).
- Modal sheets use `dvh` (dynamic viewport height) units (`max-h-[90dvh]`) to automatically adapt when the keyboard slides up.
- Bottom padding `pb-24` on scroll containers ensures no card or action is cut off by the fixed bottom navigation.
