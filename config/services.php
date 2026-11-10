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
        'enabled' => env('XOFTWARE_INTEGRATION_ENABLED', false),
        'issuer' => env('XOFTWARE_ISSUER'),
        'identity_url' => env('XOFTWARE_IDENTITY_URL'),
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

];
