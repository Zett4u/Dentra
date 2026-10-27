<?php

return [
    'keys' => [
        'EMAIL_ENC_KEY_V1' => env('EMAIL_ENC_KEY_V1'),
        'EMAIL_LOOKUP_KEY_V1' => env('EMAIL_LOOKUP_KEY_V1'),
        'PHONE_ENC_KEY_V1' => env('PHONE_ENC_KEY_V1'),
        'PHONE_LOOKUP_KEY_V1' => env('PHONE_LOOKUP_KEY_V1'),
        'CLINICAL_ENC_KEY_V1' => env('CLINICAL_ENC_KEY_V1'),

        // Gate 2: Patient Domain Cryptographic Keys (Distinct keys per Gate 0 / Gate 2 Architecture)
        'PATIENT_EMAIL_ENC_KEY_V1' => env('PATIENT_EMAIL_ENC_KEY_V1'),
        'PATIENT_EMAIL_LOOKUP_KEY_V1' => env('PATIENT_EMAIL_LOOKUP_KEY_V1'),
        'PATIENT_PHONE_ENC_KEY_V1' => env('PATIENT_PHONE_ENC_KEY_V1'),
        'PATIENT_PHONE_LOOKUP_KEY_V1' => env('PATIENT_PHONE_LOOKUP_KEY_V1'),
        'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1' => env('PATIENT_EMERGENCY_PHONE_ENC_KEY_V1'),
    ],
];
