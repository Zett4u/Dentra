# Legacy Calendar End-to-End Workflow Reconstruction

**Document:** `docs/quality-control/calendar-finalization/02-legacy-calendar-e2e-workflow.md`  
**Scope:** Complete behavioral and operational workflow reconstruction of the legacy clinic appointment management and calendar system from `/home/zendrick/projects/ProjectClinic - Copy` and `/mnt/c/Users/Zendrick/Downloads/legacy/calendar,dcc,followupcenter.docx`.  

---

## 1. User Journey 1: Calendar Navigation & Multi-View Filtering

```
[ User Lands on /app/appointments ]
              │
              ▼
   ┌──────────────────────────────────────────────┐
   │ 1. Month View (Default or Saved View)        │
   │    - 35/42 day cells with day headers        │
   │    - Up to 3 event pills per day cell        │
   │    - "+N more" popover trigger on overflow   │
   └──────────────────────────────────────────────┘
              │
    ┌─────────┴───────────────────────┬─────────────────────────┐
    ▼                                 ▼                         ▼
[ Select "Week" View ]     [ Select "Day" View ]     [ Select "Agenda" View ]
    │                                 │                         │
    ▼                                 ▼                         ▼
timeGridWeek              timeGridDay               listWeek
08:00 - 18:00             Practitioner timeline     Chronological listing
All-Day "Open Time"       1-hour fixed grid slots   Grouped by date
```

### Navigation Controls
1. **Today Button:** Immediately scrolls/navigates the calendar to the current date in the clinic's local timezone (`Asia/Manila`).
2. **Previous (<) / Next (>):** Steps backwards/forwards by one month in Month view, one week in Week view, or one day in Day view.
3. **Mini Calendar Datepicker:** In the calendar sidebar, clicking any calendar day performs a direct jump (`calendar.gotoDate(date)`) and highlights the selected day.
4. **Universal Search:**
   - Filters active patients by name or patient number.
   - Selecting a patient immediately opens the Schedule Appointment modal with the patient prefilled.
5. **Doctor & Status Filters:**
   - Staff can filter by **All Doctors** or select a specific practitioner.
   - Doctors default to their own schedule.
   - Status filters toggle visibility of Pending, Confirmed, Checked-in, In-chair, Completed, Cancelled, and No-show appointments.

---

## 2. User Journey 2: Schedule New Appointment Workflow

```
[ User clicks "New Appointment" or (+) Floating Button ]
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 1. Open Schedule Appointment Drawer / Modal            │
│    - Title: "Schedule Appointment"                     │
│    - Default Date: Selected calendar day (or Today)    │
│    - Default Time: 09:00 AM (or clicked slot)          │
└────────────────────────────────────────────────────────┘
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 2. Patient Search & Attending Doctor Assignment        │
│    - Search patient registry by name or chart number   │
│    - Attending doctor locked if logged in as Doctor    │
│    - Staff selects practitioner from active roster     │
└────────────────────────────────────────────────────────┘
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 3. Select Scheduling Paradigm                          │
│    ├─ [ Fixed Slot (1 Hour) ]                          │
│    │  - Calls /app/calendar/slots                      │
│    │  - Evaluates working hours & lunch break          │
│    │  - Disables conflicting/booked hours              │
│    └─ [ Open Time (Flexible Visit) ]                   │
│       - Date-only assignment (no time slot)            │
│       - Places visit into the All-Day lane             │
└────────────────────────────────────────────────────────┘
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 4. Purpose of Visit & Clinical Notes                   │
│    - Quick chips: Consultation, Cleaning, Extraction...│
│    - Freeform clinical notes & requirements            │
│    - "Patients Booked Today" counter displayed         │
└────────────────────────────────────────────────────────┘
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 5. Save & Transactional Commit                         │
│    - Pessimistic lock on doctor profile & appointments │
│    - Verifies no double-booking                        │
│    - DB commit -> DB::afterCommit -> Email Dispatched  │
└────────────────────────────────────────────────────────┘
```

---

## 3. User Journey 3: Drag-and-Drop Rescheduling Workflow

```
[ User drags an event card in timeGrid or dayGrid ]
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 1. Client-Side Eligibility Check                       │
│    - Is appointment draggable?                         │
│      Allowed: pending, confirmed, needs_reschedule,    │
│               reschedule, no_show                      │
│      Forbidden: completed, cancelled, checked_in,      │
│                 seated, in_progress, open_time         │
│    - Is drop target in the past?                       │
│      If start < now - 60s -> REVERT & alert            │
│    - Doctor permission check:                          │
│      Doctors cannot drag other doctors' appointments   │
└────────────────────────────────────────────────────────┘
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 2. Drag Confirmation Modal                             │
│    - Displays: Patient Name, Doctor, Current Time vs   │
│      Proposed New Time, Revision badge                 │
│    - Notice: "Status will reset to Pending Confirmation"│
│    ├─ [ User clicks Cancel ] ───► Call info.revert()   │
│    └─ [ User clicks Confirm Move ]                     │
└────────────────────────────────────────────────────────┘
                         │
                         ▼
┌────────────────────────────────────────────────────────┐
│ 3. Server-Side Execution (PATCH /reschedule)           │
│    - Enforce business hours (08:00 - 18:00)            │
│    - Enforce lunch break (12:00 - 13:00)               │
│    - Lock rows with SELECT ... FOR UPDATE              │
│    - Verify optimistic revision check                  │
│    - Check interval overlap [start, end)               │
│    - Verify 1 active appointment/patient/day           │
└────────────────────────────────────────────────────────┘
                         │
             ┌───────────┴───────────┐
             ▼                       ▼
      [ Conflict / Fail ]     [ Success 200 OK ]
             │                       │
             ▼                       ▼
      info.revert()           DB Commit
      Show error banner       Invalidate old tokens
      Refetch active range    DB::afterCommit -> Send Email
                              Update UI State & Toast
```

---

## 4. User Journey 4: Appointment Details & Billing Drawer

When clicking an appointment card, the slide-over drawer opens with two main tabs:
1. **Details Tab:**
   - **Patient Profile Snapshot:** Name, Patient ID, Age, Gender, Contact number, Email.
   - **Practitioner Information:** Attending Doctor, Specialization, Availability Status.
   - **Visit Information:** Date, Duration, Purpose, Status Badge.
   - **Clinical Notes:** Freeform notes entered during booking.
   - **Quick Actions:**
     - *Send Reminder:* Generates fresh token and queues reminder email.
     - *Reschedule:* Opens the editor drawer in reschedule mode.
     - *Cancel:* Prompts for structured cancellation reason (`patient_request`, `scheduling_conflict`, `emergency`, etc.).
2. **Billing & Payments Tab:**
   - **Financial Summary Cards:**
     - Treatment Total ($\text{Total}$)
     - Amount Paid ($\text{Paid}$)
     - Balance Due ($\text{Balance} = \text{Total} - \text{Paid}$)
   - **Invoice Records Table:** Displays invoices associated with the visit or patient, including invoice number, status, date, and balance due.
3. **Primary Action Footer:**
   - **Check In:** Changes appointment status to `checked_in`, assigns live queue ticket, and notifies doctor.
   - **Start Visit:** Transitions appointment to `in_chair` and opens the Doctor Clinical Encounter workspace (`/app/clinical/encounters/{id}`).
   - **Copy Link:** Copies secure patient confirmation link to clipboard.
   - **Duplicate:** Duplicates appointment details to schedule a follow-up visit.
   - **Close:** Closes the drawer and restores keyboard focus.

---

## 5. Status State Machine Transitions

| From Status | Allowed Transition | Trigger Action | Required Role | Side Effects |
|---|---|---|---|---|
| `pending_confirmation` | `confirmed` | Patient confirms link / Staff clicks Confirm | Patient, Staff, Doctor | Generates confirmed calendar event. |
| `pending_confirmation` | `cancelled` | Staff/Patient clicks Cancel | Staff, Doctor, Patient | Frees slot; dispatches cancellation notice. |
| `confirmed` | `checked_in` | Staff/Doctor clicks "Check In" | Staff, Doctor | Creates Queue Ticket; sets arrival timestamp. |
| `checked_in` | `in_chair` | Doctor clicks "Start Visit" | Doctor | Directs doctor to Clinical Encounter Workspace (DCC). |
| `in_chair` | `completed` | Doctor clicks "Complete" in DCC | Doctor | Closes encounter, unlocks treatment records. |
| `scheduled` / `confirmed` | `no_show` | Elapsed time trigger or manual No Show | Staff, Doctor | Marks missed visit; frees practitioner time. |
| `no_show` | `pending_confirmation` | Reschedule No-Show visit | Staff | Moves to new date; resets status to pending. |
