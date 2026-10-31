# DENTRA V2 — Phase S1-07.1A Security & Privacy Audit

### 1. Multi-Tenant and Branch Isolation
- Calendar events query in `AppointmentCalendarController` strictly filters by authenticated tenant context (`tenant_id = $tenantId`) and active branch context (`branch_id = $branchId`).
- Missing or invalid tenant/branch context immediately aborts with 403 `TENANT_CONTEXT_REQUIRED` or `BRANCH_CONTEXT_REQUIRED`.
- Practitioner filter enforces verified membership within the active branch.

### 2. PHI Leak Prevention & Minimal Data Exposure
- Event titles in calendar grids and JSON event payloads expose only relational identifiers or high-level labels (`Patient Name (Dentist Name)`).
- Chief complaints, sensitive medical notes, contact phone numbers, and home addresses are never exposed in event card tooltips, summaries, or client-side metadata.
- Detailed patient records can only be accessed via authorized navigation to `/app/patients/{patient_id}`, governed by role capability checks.

### 3. Client-Side Mutation Prevention (Drag-and-Drop Disabled)
- FullCalendar client editing options are hardcoded to false:
  - `editable={false}`
  - `droppable={false}`
  - `eventStartEditable={false}`
  - `eventDurationEditable={false}`
  - `eventResizableFromStart={false}`
- All appointment modifications remain strictly gated by authenticated backend domain actions (`CreateAppointmentAction`).

### 4. HTTP Headers & Caching Controls
- The `/app/calendar/events` JSON endpoint enforces:
  - `Cache-Control: must-revalidate, no-cache, no-store, private`
  - Zero browser token storage (session-based authentication only).
