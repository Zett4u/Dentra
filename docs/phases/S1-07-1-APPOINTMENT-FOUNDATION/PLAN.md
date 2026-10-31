# S1-07.1 Appointment Foundation — Execution Plan

## 1. Plan Overview

The implementation follows a strict 6-stage sequential pattern:

1. **Stage 1: Legacy V1 Reverse Engineering & Parity Analysis**
   - Inspect `calendar.php`, `create_appointments.php`, `appointment_creation_service.php`, `DoctorAvailabilityRepository.php`, and `includes/staff/create_appointment_modal.php` in `ProjectClinic - Copy`.
   - Extract Legacy V1 color tokens, modal form geometries, lunch break exclusion rules, and interval arithmetic.

2. **Stage 2: Additive Database Schema & Eloquent Models**
   - Migration `2026_01_01_000035_create_dentist_schedules_table.php`.
   - Migration `2026_01_01_000036_create_appointments_table.php`.
   - Eloquent models `DentistSchedule.php` and `Appointment.php` with `BelongsToTenant`, date casting, and soft deletes.

3. **Stage 3: Domain Services & Actions**
   - `DentistAvailabilityService`: Deterministic slot generation with lunch break and off-duty exclusion.
   - `CreateAppointmentAction`: Transactional locking (`lockForUpdate`), duplicate patient-day check, half-open interval overlap check, and ISO 27001 audit event emission.
   - Capability updates in `CapabilityResolverService` for `appointments.view` and `appointments.create`.

4. **Stage 4: Web Layer & Routing**
   - Form request `StoreAppointmentRequest.php`.
   - Controller `AppointmentCalendarController.php` (`index`, `slots`, `store`).
   - Route registration in `routes/web.php` under `['auth', 'tenant.context', 'branch.context']`.

5. **Stage 5: Frontend Legacy V1 UI Mirroring**
   - `CreateAppointmentModal.tsx` matching `create_appointment_modal.php`.
   - `Calendar.tsx` matching `calendar.php`.
   - Active navigation item in `AppShellLayout.tsx`.

6. **Stage 6: Multi-Layer Verification & Documentation**
   - PHPUnit feature test suite covering 21 scenarios.
   - Vitest component tests covering 4 scenarios.
   - Playwright end-to-end browser test capturing 6 screenshots.
   - 10-file Flexzone-standard documentation package.
