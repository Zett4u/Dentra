<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Patient Self-Service Rescheduling Settings
    |--------------------------------------------------------------------------
    |
    | Centralized controls for email-based patient appointment rescheduling.
    | All scheduling capacity, operating hours, and dentist slot rules still
    | defer to BranchCapacityService and DentistAvailabilityService.
    |
    */
    'reschedule_token_max_days' => max(1, (int) env('APPOINTMENT_RESCHEDULE_TOKEN_MAX_DAYS', 30)),
    'reschedule_cutoff_minutes' => max(0, (int) env('APPOINTMENT_RESCHEDULE_CUTOFF_MINUTES', 0)),
    'reschedulable_statuses' => [
        'pending_confirmation',
        'confirmed',
    ],
];
