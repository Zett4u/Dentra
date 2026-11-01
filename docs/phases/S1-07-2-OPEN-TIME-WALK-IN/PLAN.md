# S1-07.2 Open-Time Appointments & Walk-In Intake — Plan & Execution Strategy

## 1. Execution Roadmap

The implementation was executed in two disciplined stages in accordance with the DENTRA V2 Master Development Directive:

```mermaid
flowchart TD
    subgraph STAGE_A["Stage A: Baseline Integration"]
        A1["Inspect Commit Ancestry & Git Tree"] --> A2["Merge Feature Chain 83dae59 into sprint0/audit-and-foundation"]
        A2 --> A3["Verify Full Test Baseline (337 PHPUnit, 24 Vitest, Vite Build)"]
        A3 --> A4["Branch feature/s1-07-2-open-time-walk-in"]
    end

    subgraph STAGE_B["Stage B: Feature Implementation"]
        B1["Analyze Legacy V1 Workflows (ProjectClinic - Copy)"] --> B2["Database Migration: walk_in_intakes"]
        B2 --> B3["Domain Models: WalkInIntake, Patient & Appointment Relations"]
        B3 --> B4["Domain Actions: CreateOpenTimeAppointmentAction & RegisterWalkInArrivalAction"]
        B4 --> B5["Web Controllers & Requests: WalkInIntakeController & AppointmentCalendarController"]
        B5 --> B6["UI Integration: CreateAppointmentModal Open-Time & Walk-In Modes"]
        B6 --> B7["Verification Battery: PHPUnit (15 new, 352 total), Vitest (24), Playwright E2E"]
        B7 --> B8["Phase Documentation & Clean Git Commit"]
    end

    STAGE_A --> STAGE_B
```

---

## 2. Risk Mitigation & Invariants

| Risk Area | Mitigation Strategy | Verification Result |
| :--- | :--- | :--- |
| **Double Booking / Slot Conflict** | Open-time appointments set `scheduled_start_at = null`, ensuring `DentistAvailabilityService` never flags them as hourly interval overlaps. | Verified via `test_open_time_does_not_block_hourly_slot_availability`. |
| **Multi-Tenant / Cross-Branch Leakage** | All queries enforce `TenantScope` and `branch_id` matches. Foreign tenant requests return 404; unauthorized branch staff return 403. | Verified via `test_cross_tenant_open_time_booking_rejected_with_404` and `test_cross_branch_walk_in_rejected_with_403`. |
| **PHI Plaintext in Outbox / Logs** | Audit logs and SSE outbox payloads contain zero patient names, chart numbers, or contact details; only synthetic IDs and timestamps. | Verified via `assertDatabaseHas('calendar_change_events')` and log inspection. |
| **Idempotency & Race Conditions** | Client sends `idempotency_key` stored with unique tenant index. Replay returns existing record without duplicating intake rows. | Verified via `test_idempotent_walk_in_submission_returns_existing_record`. |
| **Visual Regression on Calendar** | Strictly preserved FullCalendar Standard v7 layout, 7-day mobile week, and Legacy V1 navy/gold styling. Zero CSS modifications to core calendar. | Verified via 9 Playwright screenshots across viewports 320px to 1440px. |
