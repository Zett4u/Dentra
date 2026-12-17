<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'xoftware_x' => [
        'enabled' => filter_var(env('XOFTWARE_INTEGRATION_ENABLED', false), FILTER_VALIDATE_BOOLEAN),
        'issuer' => env('XOFTWARE_ISSUER'),
        'identity_url' => env('XOFTWARE_IDENTITY_URL'),
        'billing_url' => env('XOFTWARE_BILLING_URL'),
        'billing_self_service_enabled' => filter_var(env('BILLING_SELF_SERVICE_ENABLED', false), FILTER_VALIDATE_BOOLEAN),
        'token_url' => env('XOFTWARE_TOKEN_URL'),
        'client_id' => env('XOFTWARE_CLIENT_ID'),
        'client_secret' => env('XOFTWARE_CLIENT_SECRET'),
        'redirect_uri' => env('XOFTWARE_REDIRECT_URI'),
        'jwks_url' => env('XOFTWARE_JWKS_URL'),
        'jwks_keys' => [],
    ],

    'xoftware' => [
        'webhook_secret' => env('XOFTWARE_WEBHOOK_SECRET'),
        'webhook_previous_secret' => env('XOFTWARE_WEBHOOK_PREVIOUS_SECRET'),
        'issuer' => env('XOFTWARE_WEBHOOK_ISSUER', 'xoftware_x'),
    ],

    'sse' => [
        'gateway_secret' => env('SSE_GATEWAY_SECRET', ''),
    ],

    'provider_webhooks' => [
        'secret' => env('PROVIDER_WEBHOOK_SECRET'),
        'drivers' => [
            'generic' => env('PROVIDER_WEBHOOK_SECRET_GENERIC'),
            'semaphore' => env('PROVIDER_WEBHOOK_SECRET_SEMAPHORE'),
            'twilio' => env('PROVIDER_WEBHOOK_SECRET_TWILIO'),
            'mailgun' => env('PROVIDER_WEBHOOK_SECRET_MAILGUN'),
            'postmark' => env('PROVIDER_WEBHOOK_SECRET_POSTMARK'),
            'ses' => env('PROVIDER_WEBHOOK_SECRET_SES'),
            'smtp' => env('PROVIDER_WEBHOOK_SECRET_SMTP'),
        ],
    ],

];
