# S1-07.1 Appointment Foundation — Scope & Boundaries

## 1. Executive Summary & Objective

Phase **S1-07.1** delivers the first bounded **Legacy-First Appointment Scheduling Vertical Slice** in DENTRA V2. The objective of this phase is to establish the core scheduling domain, database schema, availability computation, transactional double-booking prevention, structured security auditing, and Legacy V1 exact UI mirroring in Inertia v2 + React 19.

### Primary Business Workflow
**An authorized receptionist selects an existing patient, chooses a branch and eligible verified dentist, views available fixed 1-hour appointment slots, and creates an appointment that appears in the clinic calendar.**

---

## 2. In-Scope Deliverables

1. **Database Schema & Migrations**:
   - `dentist_schedules`: Working days/hours, lunch break interval (default 12:00:00 - 13:00:00), slot duration (60m), and branch assignment.
   - `appointments`: Tenant, branch, patient, and dentist foreign keys; scheduling type enum (`fixed_one_hour`, `open_time`); half-open interval datetime fields `[scheduled_start_at, scheduled_end_at)`; appointment status enum; booked by user foreign key; soft deletes.
   - High-performance composite indexes: `idx_appt_tenant_branch_day`, `idx_appt_dentist_range`, `idx_appt_patient_day`.

2. **Domain Architecture (`app/Domains/Appointment/`)**:
   - `DentistAvailabilityService`: Computes available 1-hour slots for a given dentist, branch, and date. Excludes lunch breaks, off-duty days (Sundays by default), past dates, and overlapping active appointments.
   - `CreateAppointmentAction`: Enforces multi-tenant scoping, branch boundaries, verified dentist credentialing (`dentist_profiles.verification_status = 'verified'`), and transactional locking (`lockForUpdate`).
   - Concurrency & Double-Booking Prevention: Enforces half-open interval overlap check $S_{existing} < E_{new} \land E_{existing} > S_{new}$ and patient-day duplicate prevention.
   - PHI-Scrubbed Structured Audit Logging: Emits `appointment.created` audit records via `SecurityAuditService` with zero patient plaintext.

3. **Web Controllers & Form Requests**:
   - `AppointmentCalendarController`:
     - `GET /app/calendar`: Monthly calendar view, branch selector, dentist filter, appointments list.
     - `GET /app/calendar/slots`: Dynamic available slot calculation JSON endpoint.
     - `POST /app/appointments`: Atomic appointment creation.
   - `StoreAppointmentRequest`: Validates strict input types, dates, slot format, and verifies `appointments.create` capability.

4. **Frontend UI Mirroring (Legacy V1 Visual Authority)**:
   - `resources/js/Pages/Appointments/Calendar.tsx`: Legacy V1 navy-and-gold theme (`#0e2238`, `#122a50`, `#354a78`, `#c5a059`), month navigation, dentist filter, appointment chips with status pills.
   - `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`: Patient dropdown, verified dentist selector, scheduling type radio, date picker, dynamic slot dropdown, conflict warning alert banner.
   - Active navigation sidebar integration in `AppShellLayout.tsx` linking to `/app/calendar`.

5. **Automated Verification**:
   - 21 PHPUnit feature tests in `AppointmentSchedulingTest.php` (70 assertions).
   - 4 Vitest component tests in `AppointmentCalendar.test.tsx`.
   - Playwright end-to-end browser test in `appointment-scheduling.spec.ts` capturing 6 synthetic screenshots.

---

## 3. Strict Out-of-Scope Boundaries

The following capabilities are strictly deferred to future bounded milestones:
- Open-time queue progression, walk-in ticket dispensing, and check-in kiosks (S1-07.2 / S1-08).
- Rescheduling, appointment cancellation modals, and patient self-cancellation.
- SMS, email, and Viber automated appointment reminders.
- Treatment plan links, odontogram charting, and clinical visit initiation.
- Billing, invoices, and payment processing.
- Odontogram, Smile Studio, and live OIDC patient self-service portal.
- Modification of read-only reference repositories (`ProjectClinic - Copy`, `Xoftware_X`).
