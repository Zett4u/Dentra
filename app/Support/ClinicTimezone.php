<?php

namespace App\Support;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\Branch;
use App\Models\Tenant;
use Carbon\CarbonImmutable;
use DateTimeInterface;
use DateTimeZone;

/**
 * Authoritative clinic timezone resolver and timestamp converter.
 *
 * Strategy:
 *  - Absolute operational event instants (`check_in_time`, `started_at`, `completed_time`, `completed_at`,
 *    `recorded_at`, `issued_at`, `finalized_at`, `voided_at`, `occurred_at`, `created_at`, `updated_at`) are
 *    persisted in UTC and converted once to the active branch IANA timezone when formatted or serialized.
 *  - Clinic-entered wall-clock datetimes (`scheduled_start_at`, `scheduled_end_at`, `walk_in_intakes.arrived_at`)
 *    already represent branch-local wall-clock time; when serialized to ISO-8601 they are tagged with the branch
 *    timezone offset without shifting their wall-clock hour numerals.
 *  - Date-only values (`Y-m-d`) are kept separate from timestamps.
 *
 * Fallback hierarchy:
 *  1. Selected branch's configured IANA timezone (attribute or `operating_hours['timezone']`)
 *  2. Active clinic / tenant configured IANA timezone (`tenants.timezone`)
 *  3. `Asia/Manila`
 */
final class ClinicTimezone
{
    public const DEFAULT_TIMEZONE = 'Asia/Manila';

    /** @var array<string, bool>|null */
    private static ?array $validZones = null;

    public static function isValid(?string $timezone): bool
    {
        if (! is_string($timezone) || trim($timezone) === '') {
            return false;
        }

        if (self::$validZones === null) {
            self::$validZones = array_fill_keys(DateTimeZone::listIdentifiers(), true);
        }

        return isset(self::$validZones[trim($timezone)]);
    }

    /**
     * Resolve the authoritative IANA timezone for clinic operations.
     */
    public static function resolve(?Branch $branch = null, ?int $tenantId = null): string
    {
        if ($branch !== null) {
            $branchTz = $branch->getTimezone();
            if (self::isValid($branchTz)) {
                return $branchTz;
            }
        }

        $activeBranch = BranchContext::current()?->getBranch();
        if ($activeBranch !== null) {
            $branchTz = $activeBranch->getTimezone();
            if (self::isValid($branchTz)) {
                return $branchTz;
            }
        }

        $tenantCtx = TenantContext::current();
        if ($tenantCtx !== null && ($tenantId === null || $tenantCtx->getTenantId() === $tenantId)) {
            $ctxTz = $tenantCtx->getTimezone();
            if (self::isValid($ctxTz)) {
                return $ctxTz;
            }
        }

        if ($tenantId !== null && $tenantId > 0) {
            $dbTz = Tenant::withoutGlobalScopes()->whereKey($tenantId)->value('timezone');
            if (is_string($dbTz) && self::isValid($dbTz)) {
                return trim($dbTz);
            }
        }

        return self::DEFAULT_TIMEZONE;
    }

    public static function normalize(?string $timezone, ?Branch $branch = null, ?int $tenantId = null): string
    {
        if (self::isValid($timezone)) {
            return trim((string) $timezone);
        }

        return self::resolve($branch, $tenantId);
    }

    public static function now(?string $timezone = null): CarbonImmutable
    {
        return CarbonImmutable::now(self::normalize($timezone));
    }

    public static function today(?string $timezone = null): string
    {
        return self::now($timezone)->toDateString();
    }

    /**
     * Convert an absolute UTC timestamp into the clinic's IANA timezone and format it.
     */
    public static function formatInstant(?DateTimeInterface $utcInstant, string $format, ?string $timezone = null): ?string
    {
        if ($utcInstant === null) {
            return null;
        }

        $tz = self::normalize($timezone);

        return CarbonImmutable::instance($utcInstant)->setTimezone($tz)->format($format);
    }

    /**
     * Convert an absolute UTC timestamp into an ISO-8601 string carrying the clinic's timezone offset.
     */
    public static function toIso8601(?DateTimeInterface $utcInstant, ?string $timezone = null): ?string
    {
        if ($utcInstant === null) {
            return null;
        }

        $tz = self::normalize($timezone);

        return CarbonImmutable::instance($utcInstant)->setTimezone($tz)->toIso8601String();
    }

    /**
     * Interpret a branch-local wall-clock datetime (`Y-m-d H:i:s`) in the clinic timezone and return ISO-8601
     * with the clinic offset (never appending a false UTC `Z` to a clinic-local wall-clock value).
     */
    public static function wallClockToIso8601(DateTimeInterface|string|null $wallClock, ?string $timezone = null): ?string
    {
        if ($wallClock === null || $wallClock === '') {
            return null;
        }

        $tz = self::normalize($timezone);
        $raw = $wallClock instanceof DateTimeInterface
            ? $wallClock->format('Y-m-d H:i:s')
            : trim((string) $wallClock);

        $parsed = CarbonImmutable::createFromFormat('Y-m-d H:i:s', substr($raw, 0, 19), $tz);
        if ($parsed === false) {
            return CarbonImmutable::parse($raw, $tz)->toIso8601String();
        }

        return $parsed->toIso8601String();
    }
}
