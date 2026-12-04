# 07 — Live Browser Acceptance

Live Playwright verification was executed against `http://localhost:8000` (`verify_global_branch_flow.mjs`) across desktop, laptop, tablet, and mobile viewports after building the frontend bundle.

## End-to-End Flow Verified

1. **Desktop Profile Switch (`1440×900`)**: Opened the Profile dropdown (`[data-testid="switch-branch-select"]`), verified Makati Flagship Branch initial context, switched globally to `BGC Satellite Branch`, and confirmed `Calendar` and `Create Appointment` synchronized to `Active Branch: BGC Satellite Branch` with `3 / 3 remaining` per hourly slot and `secondary_branch_dropdowns=0`.
2. **Global Switch Back & Multi-Hour Booking (`1440×900`)**: Switched globally back to `Makati Flagship Branch`, confirmed `Active Branch: Makati Flagship Branch` in the creation drawer, selected 3 consecutive hourly slots (`09:00 AM - 12:00 PM`), and verified `3 hrs (180 min)` duration preview.
3. **Laptop (`1366×768`) & Tablet (`768×1024`)**: Verified clean calendar and modal framing with zero horizontal overflow.
4. **Mobile (`390×844`)**: Opened the Clinic Navigation Hub (`More` -> `#mobile-switch-branch`), verified active branch control, and opened the mobile bottom-sheet `Create Appointment` modal confirming clean mobile layout and zero overflow.

Summary from Playwright run: `Errors: NONE`, `Overflow issues: NONE`.

## Captured Screenshots

- `docs/branch-aware-appointment-scheduling/screenshots/01-desktop-profile-branch-switch-1440.png`
- `docs/branch-aware-appointment-scheduling/screenshots/02-desktop-bgc-booking-modal-1440.png`
- `docs/branch-aware-appointment-scheduling/screenshots/03-desktop-makati-multihour-1440.png`
- `docs/branch-aware-appointment-scheduling/screenshots/04-laptop-calendar-1366.png`
- `docs/branch-aware-appointment-scheduling/screenshots/05-tablet-calendar-768.png`
- `docs/branch-aware-appointment-scheduling/screenshots/06-mobile-calendar-390.png`
- `docs/branch-aware-appointment-scheduling/screenshots/07-mobile-hub-switch-branch-390.png`
- `docs/branch-aware-appointment-scheduling/screenshots/08-mobile-bottom-sheet-booking-390.png`
