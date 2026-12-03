# 05 — Encounter Follow-Up Reuse of Calendar Create Appointment Modal

## Files Modified
- `resources/js/Components/Clinical/CompleteVisitModal.tsx`
- `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`
- `resources/js/Pages/Clinical/Workspace.tsx`
- `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php`
- `app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php`
- `app/Http/Controllers/Web/ClinicalWorkspaceController.php`

## Implemented Behavior
1. Inside `CompleteVisitModal`, selecting **Schedule Follow-Up** or **6-Month Recall** launches the canonical `<CreateAppointmentModal />` (`#staffCreateAppointmentModal`) with locked patient context and branch/doctor scheduling rules (`POST /app/appointments`).
2. Removed duplicate inline time pickers from `CompleteVisitModal` (`input[type="time"]` count = `0`).
3. Submitting the booking links the returned `linked_appointment_id` directly to `/app/clinical/encounters/{visit}/complete`, preventing duplicate `Appointment` creation and creating the corresponding `ClinicalFollowUp` record (`followup_type = 'post_treatment'`, double-completion blocked with HTTP 409).
