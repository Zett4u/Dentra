# S1-07.1 Appointment Foundation — Defects, Remediations & Technical Discoveries

## 1. Discovered Defects and Remediations

### Defect 1: Phone Normalization in Synthetic Test Fixture
- **Symptom:** `Invalid Philippine phone number: 0917738194` thrown during test fixture setup.
- **Root Cause:** Helper used `rand(100000, 999999)` (6 digits), resulting in a 10-digit number starting with 0 instead of the standard 11-digit Philippine mobile format (0917 + 7 digits).
- **Remediation:** Updated `$rand` to `rand(1000000, 9999999)` (7 digits), producing standard 11-digit numbers conforming to `PhoneNormalizationService`.

### Defect 2: Missing Column in `PatientBranchAssignment`
- **Symptom:** `SQLSTATE[42S22]: Unknown column 'status' in 'where clause'`.
- **Root Cause:** `patient_branch_assignments` table schema defines `assignment_type` (`primary` or `secondary`), but no `status` column.
- **Remediation:** Removed `->where('status', 'active')` from `CreateAppointmentAction.php` and fixture creation.

### Defect 3: Missing Method `Branch::getTimezone()`
- **Symptom:** `Call to undefined method App\Models\Branch::getTimezone()`.
- **Root Cause:** Branch model lacked helper method to return branch timezone.
- **Remediation:** Implemented `public function getTimezone(): string { return $this->timezone ?? 'Asia/Manila'; }` in `Branch.php`.

### Defect 4: TenantContext Fail-Closed Guard in Direct Action Invocations
- **Symptom:** `TenantContext is required but has not been resolved. Operation denied (fail-closed)`.
- **Root Cause:** In feature tests executing `CreateAppointmentAction` directly (outside HTTP request pipeline), `TenantContext::set(...)` was not invoked, triggering fail-closed tenant scoping guards.
- **Remediation:** Added explicit `TenantContext::set(...)` and `BranchContext::set(...)` in test cases.

### Defect 5: Role Permission Omission for `org_owner` on `appointments.create`
- **Symptom:** Clinic Administrator / Org Owner booking returned HTTP 403 `UNAUTHORIZED_CAPABILITY`.
- **Root Cause:** `CapabilityResolverService::ROLE_PERMISSIONS['appointments.create']` was defined as `['staff', 'doctor', 'admin']` without `org_owner`.
- **Remediation:** Added `'org_owner'` to `appointments.create` in `CapabilityResolverService.php`.

### Defect 6: Timezone Shift in Carbon Slot Overlap Comparison
- **Symptom:** Slot 09:00 was reported as available despite existing 09:00 appointment in unit test.
- **Root Cause:** Passing already-cast Carbon objects to `Carbon::parse($existing->scheduled_start_at, $timezone)` caused unexpected timezone offset shifts.
- **Remediation:** Normalized timestamps to canonical ISO string formats (`'Y-m-d H:i:s'`) and evaluated monotonic lexicographical interval overlap `$startAtStr < $exEndStr && $endAtStr > $exStartStr`.

### Defect 7: Duplicate React Calendar Grid Keys
- **Symptom:** React warning: `Encountered two children with the same key, '2026-11-30'`.
- **Root Cause:** `new Date(...).toISOString()` shifted dates based on local UTC offset.
- **Remediation:** Built local year/month/day strings from date components and appended grid index to element keys (`${day.dateStr}-${idx}`).
