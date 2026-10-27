<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Default Hash Driver
    |--------------------------------------------------------------------------
    |
    | This option controls the default hash driver that will be used to hash
    | passwords for your application. The locked engineering standard strictly
    | mandates Argon2id for clinical security.
    |
    | Supported: "argon", "argon2id", "bcrypt"
    |
    */

    'driver' => env('HASH_DRIVER', 'argon2id'),

    /*
    |--------------------------------------------------------------------------
    | Argon Options
    |--------------------------------------------------------------------------
    |
    | Here you may specify the configuration options that should be used when
    | passwords are hashed using the Argon2i or Argon2id algorithm.
    |
    | Setting 'verify' => false allows backward-compatible verification of
    | legacy bcrypt passwords so they can be opportunistically rehashed.
    |
    */

    'argon' => [
        'memory' => (int) env('ARGON_MEMORY', 65536),
        'threads' => (int) env('ARGON_THREADS', 1),
        'time' => (int) env('ARGON_TIME', 4),
        'verify' => false,
    ],

    /*
    |--------------------------------------------------------------------------
    | Bcrypt Options
    |--------------------------------------------------------------------------
    |
    | Legacy bcrypt configuration for verifying existing credentials.
    |
    */

    'bcrypt' => [
        'rounds' => (int) env('BCRYPT_ROUNDS', 12),
        'verify' => true,
    ],

    /*
    |--------------------------------------------------------------------------
    | Rehash On Login
    |--------------------------------------------------------------------------
    |
    | When set to true, passwords will be opportunistically upgraded to the
    | default algorithm (Argon2id) upon successful authentication.
    |
    */

    'rehash_on_login' => true,

];
