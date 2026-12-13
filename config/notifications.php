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

    /*
    |--------------------------------------------------------------------------
    | Web Push (VAPID RFC 8291 / 8292) Configuration
    |--------------------------------------------------------------------------
    */
    'web_push' => [
        'enabled' => filter_var(env('WEB_PUSH_ENABLED', false), FILTER_VALIDATE_BOOLEAN),
        'vapid' => [
            'subject' => env('VAPID_SUBJECT', 'mailto:support@xoftwarex.com'),
            'public_key' => env('VAPID_PUBLIC_KEY'),
            'private_key' => env('VAPID_PRIVATE_KEY'),
        ],
        'ttl' => (int) env('WEB_PUSH_TTL', 3600),
        'urgency' => env('WEB_PUSH_URGENCY', 'normal'),
        'max_attempts' => (int) env('WEB_PUSH_MAX_ATTEMPTS', 3),
        'max_consecutive_failures' => (int) env('WEB_PUSH_MAX_CONSECUTIVE_FAILURES', 5),
        'stale_days' => (int) env('WEB_PUSH_STALE_DAYS', 90),
        'eligible_categories' => [
            'appointments',
            'availability',
            'followups',
            'billing',
            'tasks',
            'deliveries',
            'security',
        ],
        'excluded_events' => [
            'action_item.claimed',
            'action_item.completed',
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | External Gate 5 Delivery Guardrails (REM-15)
    |--------------------------------------------------------------------------
    | Placeholder/stub external drivers fail closed in staging & production
    | until real provider transports are wired and explicitly enabled.
    */
    'external_drivers' => [
        'allow_stubs' => filter_var(
            env('NOTIFICATION_ALLOW_STUB_DRIVERS', env('APP_ENV', 'production') === 'testing'),
            FILTER_VALIDATE_BOOLEAN
        ),
        'channels' => [
            'messenger' => filter_var(env('GATE5_MESSENGER_ENABLED', env('APP_ENV', 'production') === 'testing'), FILTER_VALIDATE_BOOLEAN),
            'sms' => filter_var(env('GATE5_SMS_ENABLED', env('APP_ENV', 'production') === 'testing'), FILTER_VALIDATE_BOOLEAN),
            'email' => filter_var(env('GATE5_EMAIL_ENABLED', true), FILTER_VALIDATE_BOOLEAN),
        ],
    ],
];
