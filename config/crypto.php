<?php

return [
    'keys' => [
        'EMAIL_ENC_KEY_V1' => env('EMAIL_ENC_KEY_V1', 'base64:'.base64_encode('clinic_email_enc_key_v1_32bytes!')),
        'EMAIL_LOOKUP_KEY_V1' => env('EMAIL_LOOKUP_KEY_V1', 'base64:'.base64_encode('clinic_email_hmac_key_v1_32bytes!')),
        'PHONE_ENC_KEY_V1' => env('PHONE_ENC_KEY_V1', 'base64:'.base64_encode('clinic_phone_enc_key_v1_32bytes!')),
        'PHONE_LOOKUP_KEY_V1' => env('PHONE_LOOKUP_KEY_V1', 'base64:'.base64_encode('clinic_phone_hmac_key_v1_32bytes!')),
        'CLINICAL_ENC_KEY_V1' => env('CLINICAL_ENC_KEY_V1', 'base64:'.base64_encode('clinic_clinical_key_v1_32bytes!')),
    ],
];
