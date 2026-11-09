<?php

namespace App\Domains\Patient\Services;

use App\Services\Crypto\CryptoService;
use InvalidArgumentException;

class PatientCryptoService
{
    public function __construct(
        private readonly CryptoService $cryptoService,
        private readonly PhoneNormalizationService $phoneNormalizer
    ) {}

    /**
     * Encrypt email and compute deterministic search HMAC.
     *
     * @return array{ciphertext: string, hmac: string, canonical: string}
     */
    public function encryptEmail(string $email): array
    {
        $canonical = strtolower(trim($email));
        if ($canonical === '') {
            throw new InvalidArgumentException('Email cannot be empty.');
        }

        $ciphertext = $this->cryptoService->encryptEnvelope($canonical, 'PATIENT_EMAIL_ENC_KEY_V1');
        $hmac = $this->cryptoService->computeLookupHmac($canonical, 'PATIENT_EMAIL_LOOKUP_KEY_V1');

        return [
            'ciphertext' => $ciphertext,
            'hmac' => $hmac,
            'canonical' => $canonical,
        ];
    }

    /**
     * Decrypt email envelope.
     */
    public function decryptEmail(?string $ciphertext): ?string
    {
        if ($ciphertext === null || trim($ciphertext) === '') {
            return null;
        }

        return $this->cryptoService->decryptEnvelope($ciphertext);
    }

    /**
     * Compute lookup HMAC for email search.
     */
    public function computeEmailHmac(string $email): string
    {
        $canonical = strtolower(trim($email));

        return $this->cryptoService->computeLookupHmac($canonical, 'PATIENT_EMAIL_LOOKUP_KEY_V1');
    }

    /**
     * Normalize, encrypt phone, and compute deterministic search HMAC.
     *
     * @return array{ciphertext: string, hmac: string, normalized: string}
     */
    public function encryptPhone(string $rawPhone, ?string $countryContext = PhoneNormalizationService::DEFAULT_COUNTRY): array
    {
        $normalized = $this->phoneNormalizer->normalize($rawPhone, $countryContext);
        $ciphertext = $this->cryptoService->encryptEnvelope($normalized, 'PATIENT_PHONE_ENC_KEY_V1');
        $hmac = $this->cryptoService->computeLookupHmac($normalized, 'PATIENT_PHONE_LOOKUP_KEY_V1');

        return [
            'ciphertext' => $ciphertext,
            'hmac' => $hmac,
            'normalized' => $normalized,
        ];
    }

    /**
     * Decrypt phone envelope.
     */
    public function decryptPhone(?string $ciphertext): ?string
    {
        if ($ciphertext === null || trim($ciphertext) === '') {
            return null;
        }

        return $this->cryptoService->decryptEnvelope($ciphertext);
    }

    /**
     * Compute lookup HMAC for phone search.
     */
    public function computePhoneHmac(string $rawPhone, ?string $countryContext = PhoneNormalizationService::DEFAULT_COUNTRY): string
    {
        $normalized = $this->phoneNormalizer->normalize($rawPhone, $countryContext);

        return $this->cryptoService->computeLookupHmac($normalized, 'PATIENT_PHONE_LOOKUP_KEY_V1');
    }

    /**
     * Normalize and encrypt emergency contact phone (no HMAC - non-searchable).
     *
     * @return array{ciphertext: string, normalized: string}
     */
    public function encryptEmergencyPhone(string $rawPhone, ?string $countryContext = PhoneNormalizationService::DEFAULT_COUNTRY): array
    {
        $normalized = $this->phoneNormalizer->normalize($rawPhone, $countryContext);
        $ciphertext = $this->cryptoService->encryptEnvelope($normalized, 'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1');

        return [
            'ciphertext' => $ciphertext,
            'normalized' => $normalized,
        ];
    }

    /**
     * Decrypt emergency contact phone envelope.
     */
    public function decryptEmergencyPhone(?string $ciphertext): ?string
    {
        if ($ciphertext === null || trim($ciphertext) === '') {
            return null;
        }

        return $this->cryptoService->decryptEnvelope($ciphertext);
    }

    /**
     * Encrypt chairside allergies or medical alert text using the Clinical SPI envelope key.
     */
    public function encryptClinicalText(?string $plaintext): ?string
    {
        if ($plaintext === null || trim($plaintext) === '') {
            return null;
        }

        return $this->cryptoService->encryptEnvelope(trim($plaintext), 'CLINICAL_ENC_KEY_V1');
    }

    /**
     * Decrypt chairside allergies or medical alert text.
     */
    public function decryptClinicalText(?string $ciphertext): ?string
    {
        if ($ciphertext === null || trim($ciphertext) === '') {
            return null;
        }

        return $this->cryptoService->decryptEnvelope($ciphertext);
    }
}
