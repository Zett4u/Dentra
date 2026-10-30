<?php

/**
 * S1-07.1C SSE transport tunables. All limits are deliberately bounded so a stream can
 * never occupy a PHP worker indefinitely.
 */
return [
    // Hard lifetime of one stream request; the browser's EventSource transparently reconnects.
    'max_lifetime_seconds' => (int) env('CALENDAR_SSE_MAX_LIFETIME', 25),

    // DB poll cadence while a stream is open (indexed range scan on calendar_change_events).
    'poll_interval_ms' => (int) env('CALENDAR_SSE_POLL_MS', 1000),

    // Comment heartbeat so proxies with idle timeouts do not cut quiet streams.
    'heartbeat_seconds' => (int) env('CALENDAR_SSE_HEARTBEAT', 10),

    // Authorization + session are re-evaluated this often during a stream.
    'reauthorize_seconds' => (int) env('CALENDAR_SSE_REAUTH', 3),

    // Browser-visible reconnect delay hint.
    'retry_ms' => (int) env('CALENDAR_SSE_RETRY_MS', 1500),

    // Concurrency budget (worker protection). Over budget => 503 + Retry-After, client falls back to bounded polling.
    'max_concurrent_streams' => (int) env('CALENDAR_SSE_MAX_STREAMS', 6),
    'max_streams_per_user' => (int) env('CALENDAR_SSE_MAX_PER_USER', 3),

    // Outbox retention and replay bounds.
    'retention_hours' => (int) env('CALENDAR_SSE_RETENTION_HOURS', 24),
    'replay_limit' => (int) env('CALENDAR_SSE_REPLAY_LIMIT', 200),

    // Re-deliver rows newer than this on resume, to cover out-of-order commit visibility (clients dedupe by id).
    'overlap_seconds' => (int) env('CALENDAR_SSE_OVERLAP', 10),
];

