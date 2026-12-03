# 07 — Security, Tenant Isolation, Concurrency & Data Integrity

## Tenant & Branch Isolation
- Every query inside `OvernightQueueEncounterReconciler`, `PatientProfileService`, `PatientDoctorAssignmentService`, `ClinicalWorkspaceController`, and `MobileHomeController` enforces explicit `tenant_id` and `branch_id` predicates.
- Automated multi-tenant isolation verified in `OvernightEncounterLifecycleTest::test_scenario_6_7_and_8_isolation_completed_preservation_and_active_same_day_protection`: running `--tenant=A --branch=BranchA1` reconciles only stale items inside `BranchA1` while leaving `BranchA2` (Tenant A) and `BranchB1` (Tenant B, `America/New_York`) untouched.

## Concurrency & Idempotency Controls
- Scheduled execution runs `withoutOverlapping()`.
- Every visit, ticket, chair session, and appointment transition executes inside `DB::transaction(...)` with `lockForUpdate()`.
- Repeat executions of `clinic:reconcile-queue` produce zero duplicate transitions, zero duplicate `[Interrupted: ...]` markers, zero duplicate `AppointmentStatusHistory` entries, and zero duplicate `encounter.overnight_interrupted` audit events.

## Non-Destructive Clinical Integrity
- No clinical records, SOAP notes (`ClinicalNote`), prescriptions, treatment ledger items (`VisitTreatmentLedger`), or billing entries are ever deleted or auto-completed during overnight recovery.
- `completed_at` stays `NULL` on unfinished interrupted encounters; clinicians retain full read access at `/app/clinical/encounters/{id}` and clear `Incomplete / Interrupted` labeling.
- `SecurityAuditService` records `encounter.overnight_interrupted`, `chair.stale_session_released`, and `queue.reconciliation_audit` (only when dry-run or actionable findings occur).
