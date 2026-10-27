<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Octane Server
    |--------------------------------------------------------------------------
    |
    | This value determines the default "server" that will be used by Octane
    | when starting, restarting, or stopping your server via the CLI.
    | Dedicated SSE Runtime Architecture (ADR-RUNTIME-001 & ADR-RUNTIME-002).
    |
    | Supported: "roadrunner", "swoole", "frankenphp"
    |
    */

    'server' => env('OCTANE_SERVER', 'frankenphp'),

    /*
    |--------------------------------------------------------------------------
    | Force HTTPS
    |--------------------------------------------------------------------------
    |
    | When this configuration value is set to "true", all incoming requests will
    | be forced to use HTTPS protocol.
    |
    */

    'https' => (bool) env('OCTANE_HTTPS', false),

    /*
    |--------------------------------------------------------------------------
    | Octane Listeners
    |--------------------------------------------------------------------------
    |
    | All of the event listeners for Octane's events. Octane handles state
    | management by resetting the application state between requests.
    |
    */

    'listeners' => [
        'Laravel\Octane\Events\WorkerStarting' => [],

        'Laravel\Octane\Events\RequestReceived' => [],

        'Laravel\Octane\Events\RequestHandled' => [],

        'Laravel\Octane\Events\RequestTerminated' => [
            \App\Listeners\Octane\FlushContextListener::class,
        ],

        'Laravel\Octane\Events\TaskReceived' => [],

        'Laravel\Octane\Events\TaskTerminated' => [
            \App\Listeners\Octane\FlushContextListener::class,
        ],

        'Laravel\Octane\Events\TickReceived' => [],

        'Laravel\Octane\Events\TickTerminated' => [
            \App\Listeners\Octane\FlushContextListener::class,
        ],

        'Laravel\Octane\Events\WorkerErrorOccurred' => [],

        'Laravel\Octane\Events\WorkerStopping' => [
            \App\Listeners\Octane\FlushContextListener::class,
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Warm / Flush Bindings
    |--------------------------------------------------------------------------
    |
    | The bindings listed below will be refreshed or flushed on each request
    | cycle to maintain clean memory isolation and prevent cross-request leakage.
    |
    */

    'warm' => class_exists('Laravel\Octane\Octane') ? \Laravel\Octane\Octane::defaultServicesToWarm() : [
        'auth',
        'cache',
        'cache.store',
        'config',
        'cookie',
        'db',
        'db.factory',
        'encrypter',
        'files',
        'hash',
        'log',
        'router',
        'routes',
        'session',
        'session.store',
        'translator',
        'url',
        'view',
    ],

    'flush' => [
        \App\Context\TenantContext::class,
        \App\Context\BranchContext::class,
    ],

    /*
    |--------------------------------------------------------------------------
    | Garbage Collection Threshold
    |--------------------------------------------------------------------------
    |
    | Max requests before cycling worker memory.
    |
    */

    'garbage' => (int) env('OCTANE_GARBAGE', 1000),

    /*
    |--------------------------------------------------------------------------
    | Maximum Execution Time
    |--------------------------------------------------------------------------
    |
    | The number of seconds each request is allowed to execute. For long-lived
    | SSE streams, SSE workers are configured with persistent streaming loops.
    |
    */

    'max_execution_time' => (int) env('OCTANE_MAX_EXECUTION_TIME', 60),

];
