<?php

namespace App\Domains\Patient\Services;

use InvalidArgumentException;

class PhoneNormalizationService
{
    /**
     * Default country context if configured or requested.
     */
    public const DEFAULT_COUNTRY = 'PH';

    /**
     * Normalize a phone number to canonical E.164 format.
     *
     * @param string $rawPhone
     * @param string|null $countryContext (e.g., 'PH', '+63', or null)
     * @return string E.164 normalized phone number
     *
     * @throws InvalidArgumentException When format is invalid or required country context is absent.
     */
    public function normalize(string $rawPhone, ?string $countryContext = null): string
    {
        $cleaned = trim($rawPhone);

        if ($cleaned === '') {
            throw new InvalidArgumentException('Phone number cannot be empty.');
        }

        // Remove standard formatting artifacts: spaces, hyphens, dots, parentheses
        $stripped = preg_replace('/[\s\-\(\)\.]/', '', $cleaned);

        // Case 1: Already has explicit international prefix '+'
        if (str_starts_with($stripped, '+')) {
            $digits = substr($stripped, 1);
            if (! ctype_digit($digits) || strlen($digits) < 7 || strlen($digits) > 15) {
                throw new InvalidArgumentException("Invalid E.164 international phone number format: {$rawPhone}");
            }

            return '+'.$digits;
        }

        // Case 2: Local number without explicit country context
        if ($countryContext === null || trim($countryContext) === '') {
            throw new InvalidArgumentException("Local format phone numbers require explicit country context: {$rawPhone}");
        }

        $normalizedCountry = strtoupper(trim($countryContext));

        // Philippine phone normalization (+63 / PH)
        if ($normalizedCountry === 'PH' || $normalizedCountry === '+63' || $normalizedCountry === '63') {
            if (str_starts_with($stripped, '0')) {
                $stripped = substr($stripped, 1);
            } elseif (str_starts_with($stripped, '63')) {
                $stripped = substr($stripped, 2);
            }

            // A valid PH mobile/geographic number contains exactly 10 digits
            if (! ctype_digit($stripped) || strlen($stripped) !== 10) {
                throw new InvalidArgumentException("Invalid Philippine phone number: {$rawPhone}");
            }

            return '+63'.$stripped;
        }

        throw new InvalidArgumentException("Unsupported country context '{$countryContext}' for phone normalization.");
    }
}
