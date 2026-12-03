# 06 — Responsive Browser Acceptance & Visual Screenshots

Executed against live local Docker (`http://127.0.0.1:8000/app/patients`, synthetic dev tenant `dentra-dev-clinic`, `playwright-core` Chromium 1255, `tests/e2e/patient_directory_dual_view_acceptance.mjs`):

- **Console / Page / HTTP Errors:** `consoleErrors: []`, `pageErrors: []`, `httpErrors: []`.
- **Measured Viewport Metrics (List View):**
  - **Desktop `1440x900`:** `scrollWidth: 1440`, `docOverflow: false`, `headerCount: 4`, `chartVisible: true`, row heights `53px`, `openBtnVisible: true`, `hasDisallowedAction: false`.
  - **Laptop `1366x768`:** `scrollWidth: 1366`, `docOverflow: false`, `headerCount: 4`, `chartVisible: true`, row heights `53px`.
  - **Tablet `768x1024`:** `scrollWidth: 768`, `docOverflow: false`, `headerCount: 4`, `chartVisible: true`, row heights `53px`.
  - **Mobile `390x844`:** `scrollWidth: 390`, `docOverflow: false`, `headerCount: 3`, `chartVisible: false` (`MobilePatientCard` hidden in List View), row heights `51px`, `openBtnVisible: true`.

## Screenshots (`docs/patient-directory-dual-view/screenshots/`)
1. `01-desktop-card-view-1440.png`
2. `02-desktop-list-view-1440.png`
3. `03-tablet-card-view-768.png`
4. `04-tablet-list-view-768.png`
5. `05-mobile-card-view-390.png`
6. `06-mobile-list-view-390.png`
7. `07-filter-all-list-1440.png`
8. `08-filter-assign-list-1440.png`
9. `09-filter-unassign-list-1440.png`
