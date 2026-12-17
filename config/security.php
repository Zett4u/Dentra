<?php

return [
    'clinical_attachments' => [
        'max_bytes' => (int) env('CLINICAL_ATTACHMENT_MAX_BYTES', 10 * 1024 * 1024),
        'quarantine_prefix' => trim((string) env('CLINICAL_ATTACHMENT_QUARANTINE_PREFIX', 'quarantine'), '/'),
        'clamav' => [
            'enabled' => filter_var(
                env('CLAMAV_ENABLED', env('APP_ENV', 'production') === 'production'),
                FILTER_VALIDATE_BOOL
            ),
            'fail_closed' => filter_var(env('CLAMAV_FAIL_CLOSED', true), FILTER_VALIDATE_BOOL),
            'driver' => (string) env('CLAMAV_DRIVER', 'tcp'),
            'host' => (string) env('CLAMAV_HOST', 'clamav'),
            'port' => (int) env('CLAMAV_PORT', 3310),
            'socket' => (string) env('CLAMAV_SOCKET', '/var/run/clamav/clamd.ctl'),
            'timeout' => (float) env('CLAMAV_TIMEOUT', 10.0),
            'chunk_bytes' => (int) env('CLAMAV_CHUNK_BYTES', 65536),
        ],
    ],
];
