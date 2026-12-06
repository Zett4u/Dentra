<?php

return [
    /*
    |--------------------------------------------------------------------------
    | Isolated Queue & Concurrency Configuration
    |--------------------------------------------------------------------------
    */
    'queue_connection' => env('NOTIFICATION_QUEUE_CONNECTION', env('QUEUE_CONNECTION', 'redis')),
    'queue_name' => env('NOTIFICATION_QUEUE', 'notifications'),

    /*
    |--------------------------------------------------------------------------
    | Retention & Catch-Up Bounds
    |--------------------------------------------------------------------------
    */
    'retention_days' => (int) env('NOTIFICATION_RETENTION_DAYS', 90),
    'inbox_page_limit' => 20,
    'inbox_max_limit' => 50,
    'bell_preview_limit' => 15,

    /*
    |--------------------------------------------------------------------------
    | Availability Invitation Escalation Windows (Elapsed Hours, UTC)
    |--------------------------------------------------------------------------
    */
    'availability_day3_hours' => 72,
    'availability_day7_hours' => 168,
    'scheduler_chunk_size' => 100,
    'scheduler_lock_seconds' => 300,
];
