# Quality Control: Unified Workforce Scheduling Implementation
**Module:** Unified Workforce Management (`/app/admin/workforce`)  
**Tab:** Workforce Schedules (`activeTab=schedules`)  
**Workspace:** WS1 — DENTRA V2

---

## 1. Overview & Generalization to Non-Doctor Staff
The legacy scheduling module (`/app/admin/schedules`) was historically restricted to doctors only. However, clinic operations require scheduling **all workforce members**, especially **Receptionists and Dental Assistants**, to ensure coverage across operating hours and prevent understaffed shifts.

Under this consolidation:
1. **Workforce Schedules supports both Doctors AND Reception/Assistant Staff.**
2. Weekly shifts (Monday through Sunday) and lunch/break hours are configured per assigned branch.
3. Doctor-specific appointment settings (slot duration, buffer time, max patients per day) are dynamically shown only for doctors, preventing confusion when scheduling administrative staff.

---

## 2. Backend Generalization
- **Controller:** `FrontendFoundationController::updateDentistSchedule`
  - Replaced restrictive `if ($targetMembership->role !== 'doctor')` check with `in_array($targetMembership->role, ['doctor', 'staff', 'admin', 'branch_admin', 'org_owner'], true)`.
  - Conditioned `DentistProfile.leave_dates` update so it only applies when the employee holds a doctor role.
- **Service:** `ClinicAdminWorkspaceService::getMembersData`
  - Eager-loads and attaches `DentistSchedule` records for every workforce member in `$userIds`, allowing the frontend to render configured weekly shifts for receptionists, assistants, and doctors alike.
- **Appointment Slot Safety:**
  - `DentistAvailabilityService` only evaluates users with `role === 'doctor'`. Receptionist shifts stored in `DentistSchedule` are never exposed as bookable appointment slots or patient booking options.

---

## 3. Modal Adaptation (`DentistScheduleModal.tsx`)
The modal accepts `SchedulableSubject = FoundationDentist | FoundationMember`:
- **For Doctors:** Title displays `Doctor Weekly Working Hours · [Name]`. Form includes slot duration, appointment buffer minutes, max patients per day, and leave dates.
- **For Non-Doctor Staff (Receptionists, Assistants):** Title displays `Workforce Shift Hours · [Name]`. Doctor booking fields (buffer, max patients) are cleanly hidden, presenting a clean 7-day working hours and lunch break editor.

---

## 4. Verification Evidence
- **Vitest Suite:** `resources/js/__tests__/UnifiedWorkforceManagement.test.tsx` (`navigates to Workforce Schedules tab and supports scheduling both Doctors AND Receptionists`).
- **Feature Test:** `tests/Feature/Admin/UnifiedWorkforceManagementTest.php`:
  - `test_workforce_schedules_persists_shifts_for_non_doctor_reception_staff` (Status 200, shift persisted in database).
  - `test_workforce_schedules_persists_shifts_and_leave_dates_for_doctors` (Status 200, shifts and leave dates persisted).
