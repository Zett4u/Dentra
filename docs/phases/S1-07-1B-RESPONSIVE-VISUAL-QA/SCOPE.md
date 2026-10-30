# S1-07.1B — Master Responsive Visual QA & Security Containment Gate: Scope

## 1. Bounded Objective
1. **Security & Data-Safety Containment Gate:** Contain the ad-hoc Legacy V1 runtime (`projectclinic_legacy_web` on `127.0.0.1:8090`), classify `clinic_db` using metadata-only queries, revoke `dentra_tester` privileges on `clinic_db`, quarantine all Legacy V1 screenshots/artifacts outside the Git repository, and document the containment in `docs/security/LEGACY-V1-VISUAL-INSPECTION-DATA-SAFETY.md`.
2. **Targeted UI, Responsive, Accessibility & Resilience Corrections:** Fix all layout, clipping, overflow, FullCalendar v7 CSS selector, keyboard navigation, contrast, CSP, and error-handling defects discovered in `S1-07.1A`.
3. **Comprehensive Multi-Viewport & Multi-State Verification:** Execute automated layout, geometry, accessibility, and functional verification across `17` viewports, `9` breakpoint boundary sweeps, `4` zoom levels, `3` DPR ratios, reduced-motion, touch emulation, keyboard navigation, and `4` end-to-end clinical journeys.
4. **Owner Visual Acceptance Pack:** Generate `4` high-resolution visual contact sheets (`Desktop`, `Tablet`, `Mobile`, `Modals/Failures`) using 100% synthetic records and withhold automatic owner sign-off (`OWNER VISUAL ACCEPTANCE: PENDING`).

## 2. Out of Scope
- Merging, pushing, or deploying any branch.
- Adding FullCalendar Premium / commercial plugins.
- Enabling client-side drag-and-drop or resizing (`editable={false}` strictly enforced).
- Implementing appointment cancellation, rescheduling, check-in, queue, visits, or billing.

