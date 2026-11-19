# DENTRA V2 — Phase 2: Queue Priority Specification

## 1. Queue Priority Business Rules
DENTRA enforces clinical queue fairness and patient SLA commitments through deterministic queue prioritization:

1. **Appointment Priority Over Walk-ins**:
   - Confirmed, checked-in appointment patients are called ahead of walk-in patients when claiming the next available patient.
   - SQL Order Clause: `ORDER BY (CASE WHEN is_walk_in = false THEN 0 ELSE 1 END) ASC`.
2. **First-In, First-Out (FIFO) Within Category**:
   - Within the same priority category (e.g. among waiting appointments, or among waiting walk-ins), patients are queued by check-in timestamp: `created_at ASC`, followed by `ticket_number ASC`.
3. **Doctor-Assigned vs Unassigned Queue**:
   - If a doctor calls `callNext()` with their user ID, the system queries tickets specifically assigned to that doctor first.
   - If no assigned tickets exist, or if the doctor requests an open queue claim, unassigned tickets are claimed in priority order.

---

## 2. Concurrency Control & Race Condition Prevention
- All queue claiming operations (`ClaimNextQueuePatientAction`) execute inside an atomic database transaction:
  ```php
  return DB::transaction(function () use ($tenantId, $branchId, $dentistUserId, $autoAssign) {
      $ticket = QueueTicket::query()
          ->where('tenant_id', $tenantId)
          ->where('branch_id', $branchId)
          ->where('status', 'waiting')
          ->orderByRaw('CASE WHEN is_walk_in = false THEN 0 ELSE 1 END ASC')
          ->orderBy('created_at', 'asc')
          ->orderBy('ticket_number', 'asc')
          ->lockForUpdate()
          ->first();
      // ...
  });
  ```
- `lockForUpdate()` acquires row-level pessimistic locks, preventing two simultaneous doctors or staff members from claiming or serving the same ticket.

---

## 3. Patient Privacy and HIPAA / Data Privacy Compliance
On public waiting screens and public displays:
- **Strict Anonymization**: No full patient legal names, contact information, date of birth, medical records, or treatment procedures are ever broadcast.
- **Display Name Formatting**:
  - `formatPublicName($fullName)` formats patient names as `LAST NAME, F.` (e.g. `Valdez, A.`, `Cruz, M.`).
  - Single names format as `LASTNAME` (e.g. `SMITH`).
- **Ticket Codes**: Public displays use anonymized ticket codes (`Q-001`, `W-004`) for callouts and auditory cues.
