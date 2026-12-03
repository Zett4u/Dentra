# 05 — Open Record Navigation & Access Integrity

- **Single Row Action:** List View exposes only **`Open Record`** (`data-testid="patient-record-btn-{id}"`) plus matching single-line accessible activation on the Patient Name button, both routing through `handleOpenProfile(pt)` -> `router.visit('/app/patients/' + row.id + '?tab=overview')`.
- **Canonical Route & Permissions:** No new route or permission bypass was created. Clicking **Open Record** hits `PatientDirectoryController::show` / `PatientWorkspaceController` with full tenant isolation, branch scoping, and capability enforcement.
- **Verified Live Local Redirect:** Playwright click on first row `Open Record` navigated cleanly to `http://127.0.0.1:8000/app/patients/1?tab=overview`.
