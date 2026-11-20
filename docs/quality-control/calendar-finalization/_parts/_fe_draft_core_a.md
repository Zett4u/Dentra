## A. calendar-core.js lines 1-1330 (draft notes)
Paths: C = assets/js/calendar/calendar-core.js. FullCalendar v6 (`new FullCalendar.Calendar`, C:241). Init guard `window.__ClinicCalendarCoreInitialized` C:7. Aborts if `#calendar` or `FullCalendar` missing C:16.

### Config (C:241-712)
- headerToolbar:false (custom toolbar) C:244; height '100%'; initialView = savedView (server pref `view` default `timeGridWeek`) C:184, but on <768px, `timeGridDay|day|listWeek|agenda` -> `dayGridMonth` C:236-238 (mobile day/agenda custom-rendered by MobileCalendarController).
- firstDay = serverPrefs.firstDay (int, default 0) C:185; timeFormat pref '12'|'24' C:186 (affects only slot labels C:250-269: '9 AM' or '09:00').
- slotDuration '01:00:00' (1 row per hour), slotLabelInterval 1h C:246-247 — i.e. grid slots are hourly, NOT configurable here. slotMinTime/MaxTime = prefs.slotMin/slotMax else doctorAvailability.mon_start/mon_end (HH:MM) else `06:00`/`21:00` C:188-192, 248-249. localStorage `clinic_calendar_prefs` is used only if server prefs empty C:194-206.
- allDaySlot:true, allDayText 'Open Time' C:295-296 (Open Time appointments live in all-day row).
- selectable:true, unselectAuto:true; selectAllow rejects start < now-60s (no past booking by drag-select) C:297-302. editable/eventStartEditable/eventDurationEditable/droppable true C:303-306; slotEventOverlap true; dayMaxEvents 3 / dayMaxEventRows 3 (month: 3) C:307-315.
- moreLinkContent: mobile '•••', desktop '+N more' C:317-322.
- nowIndicator true C:459.
- Views: Month=dayGridMonth, Week=timeGridWeek, Day=timeGridDay, Agenda=listWeek (toolbar data-view attrs).
- Week-view mobile header: custom `fc-mobile-week-col-header` with day name + number C:270-289.
- dateClick (mobile only) -> MobileCalendarController.goToDay(date,null,'DRILL_DOWN_MONTH_DAY') C:290-294.

### Event fetch (C:324-458)
- `fetch('calendar.php?action=events&start=<fetchInfo.startStr>&end=<fetchInfo.endStr>')` (GET, no credentials option, `res.json()` with NO res.ok check) C:336-337. Response treated as array of FullCalendar event objects with `extendedProps` (fields used: doctor_id, status, scheduling_type, patient_name, purpose, remainingCount...). Stores raw array in `window.clinicCalendarData.initialEvents` C:339-340.
- Client-side filtering after fetch (server returns all): doctorFilter checkboxes `input[name=doctorFilter]:checked` (value '0' = all doctors; also treated as all when none checked or all checked) and statusFilter checkboxes (lower-cased); match `extendedProps.doctor_id` (default '0') and `extendedProps.status` (default 'confirmed') C:342-360.
- Agenda (`list*` view): no bucketing, sorted by start, remainingCount=0 C:362-378.
- **Bucketing** for grid views C:380-441: (1) Fixed events grouped by key `Y-M-D-H` (start hour). The earliest in the bucket becomes the "primary" event rendered; `extendedProps.remainingCount = n-1`, `extendedProps.allAppointments = arr` C:409-426. On mobile primary end is forced to start+1h C:418-423. (2) `scheduling_type==='open_time'` events grouped per day `open-Y-M-D`, sorted by numeric id; primary forced `allDay=true`, `isOpenTimeGroup=true` C:429-441. => Multiple appointments in same hour appear as ONE card + "+N more" link (desktop) which calls `window.showSlotMorePopover(e, allAppointments)` C:470-511 (not on month/list/mobile C:466).
- On error: falls back to `window.clinicCalendarData.initialEvents` (server-embedded) else failureCallback C:449-457. After success calls `MobileCalendarController.sync()` after 50ms C:445-447.
- Refetch is triggered by filter changes `applyCalendarFilters` -> `refetchEvents()` C:768-779 (checkbox change + ClinicEvents 'filters:apply').

### Event rendering (C:461-622)
- Status dot/left-border colour `getStatusIndicatorColor` C:49-61: pending/pending_confirmation #f59e0b; confirmed #10b981; arrived #06b6d4; checked_in/waiting #0284c7; in_treatment/in_progress/started #8b5cf6; completed #64748b; cancelled #ef4444; no_show #991b1b; needs_reschedule/reschedule #f97316; default #0284c7.
- Procedure icon by purpose keyword C:24-33 (clean/prophylaxis 🪥, x-ray 📸, extract/pull 🦷, brace/ortho 😁, crown/bridge/veneer 👑, check/consult 🩺, default 🦷).
- Mobile pastel palette by purpose keyword (cleaning amber, fill/surg/extract/root/urgent rose, consult/follow green, check/exam blue, ortho/brace purple), status fallback C:64-156.
- Week (desktop): left border 4px status colour; line1 status dot + patient full name + "Open Time" tag if open_time; line2 icon + purpose truncated at 18 chars C:557-567. Week (mobile): pastel card with name, time range (`formatTimeRange`, 12h without am/pm), purpose, "+N" badge C:529-556. Month: dot + time (`toLocaleTimeString` hour/min, ':00' stripped, lower-case) + name (desktop: full; mobile: 10 chars; open time label "Open Time"/"Open") C:568-606. Else (day/list): same as week desktop with 30-char purpose C:607-619.
- Patient name fallback: `extendedProps.patient_name` or `event.title.split(' (')[0]` or 'Patient'; purpose default 'Dental Visit'; status default 'confirmed' C:517-520. Names escaped via `escapeHtml`.

### Navigation / interactions
- datesSet: sets `#calendarTitle` text to view.title; syncs `.calendar-view-btn` and `.calendar-sidebar-nav-item` active/aria-selected; `updateMiniCalendarActive`; mobile title sync C:625-657.
- select (drag/click empty slot): desktop -> `openQuickEditor(info.startStr, info.endStr)`; mobile -> goToDay C:660-669.
- eventClick: mobile+month -> goToDay; else `openDetailsDrawer(info.event)` C:672-688.
- eventDrop / eventResize -> `handleEventReschedule(info)` C:691-698 (see section B).
- Deep link `?appointment_id=N`: `GET calendar.php?action=get_appointment&id=N` -> `{success, event}`; `gotoDate(event.start)`, after 300ms open details drawer (live FC event by id if exists) C:720-765.
- View switching: `.calendar-view-btn` / `.calendar-sidebar-nav-item` click delegate -> `handleViewSwitch(data-view)` C:782-813: mobile -> `MobileCalendarController.setView`; desktop `calendar.changeView(agenda->listWeek)`; refetches when toggling to/from listWeek (bucketing differs); writes localStorage `clinic_calendar_default_view` C:797.
- Toolbar: `#btnToday` today(), `#btnPrev`/`#btnNext` prev/next; mobile delegate to MobileCalendarController.goToToday/periodBackward/periodForward C:978-998; `#btnTodayBadge` C:923-930.
- Sidebar (`#calendarSidebar`) toggle `#btnToggleSidebar`, backdrop `#calendarSidebarBackdrop`, close `#btnCloseCalendarSidebar`; state persisted in localStorage+cookie `calendar_sidebar_collapsed` (desktop only); opening the calendar sidebar on desktop auto-closes main app sidebar (`sidebar-closed`, localStorage/cookie `saas_sidebar_open=false`); default open on desktop, collapsed <768 C:816-907. `#btnSidebarSettings` opens settings modal via `ClinicPopoverManager.openSettingsModal()` fallback click `#btnCalendarSettings` C:908-918.
- Mobile search toggle `#btnMobileSearchToggle` toggles `.mobile-search-active` on `#calendarToolbarCenter` C:933-946. Mobile fallback delegation: tap on week header or month day cell -> goToDay C:949-976.
- New appointment triggers: `#btnNewAppointmentToolbar, #btnNewAppointmentSidebar, #btnNewAppointment, #mobileFabBtn, #btnEmptyStateNewAppt, [data-action=new-appointment]` -> base date = MobileCalendarController.getActiveDate() | calendar.getDate() | now, set to 09:00, emit `ClinicEvents 'appointment:create' {start, date}` or `openQuickEditor(startIso)` C:1012-1040. Handler of that event calls `openQuickEditor(start,end)`.
- Keyboard (when focus not in input/textarea/select): `/` focus search; `t` today; ←/→ prev/next; `d` `w` `m` `a` change view; `n` new appointment (openQuickEditor()); `Escape` closeAllDrawers. In inputs, Escape blurs, hides search dropdown, closes drawers C:1047-1081. (note: modifier keys not checked.)

### Universal search (C:1083-1170)
- Input `#calendarUniversalSearch`, min 2 chars, 280ms debounce, AbortController, loading/empty/error states. Request `GET calendar.php?action=patients&q=<query>`; accepts array or `{data:[...]}`; each result shows `full_name`, `phone||email`, 'Patient' tag. Click -> `openQuickEditor()` then sets `#formPatientId = p.id` and `#patientSearchInput = p.full_name` (NOTE: does not go through the editor's patient-selection function; it only fills 2 fields, so it does not fill phone/email/lock badge) C:1135-1143.
- Placeholder differs by role: doctor -> 'Search assigned patients... (/)'; else 'Search patient, procedure, doctor... (/)' (toolbar.php:48) but only patients endpoint is actually queried.

### openQuickEditor(startIso,endIso) C:1188-1326
Resets `#appointmentForm`, `formAppointmentId='0'`, clears patient selection state, title 'Schedule Appointment', save button text 'Save Appointment', unlocks patient search/doctor/contact/email fields, clears purpose/notes, sets `formStartAt` (datetime), `formStartDateOnly` (YYYY-MM-DD), `formEndTimeOnly` (end or start+1h default), calls `syncScheduleTimestamps()`, `window.syncAllDisplays()`, dispatches change events, `formStatus='pending_confirmation'` with summary badge 'Pending', then `ClinicDrawerManager.open('editorDrawer',{startIso,endIso})`. Default start when none: current calendar date at 09:00.
