<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Branch extends Model
{
    use BelongsToTenant, HasFactory;

    protected $fillable = [
        'tenant_id',
        'name',
        'slug',
        'status',
        'operations_mode',
        'address',
        'phone',
        'reply_to_email',
        'timezone',
        'operating_hours',
        'max_appointments_per_hour',
        'default_appointment_duration_minutes',
        'booking_interval_minutes',
        'min_advance_booking_minutes',
        'max_booking_horizon_days',
        'blocked_dates',
    ];

    protected $casts = [
        'operating_hours' => 'array',
        'max_appointments_per_hour' => 'integer',
        'default_appointment_duration_minutes' => 'integer',
        'booking_interval_minutes' => 'integer',
        'min_advance_booking_minutes' => 'integer',
        'max_booking_horizon_days' => 'integer',
        'blocked_dates' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saved(function (Branch $branch): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $branch->tenant_id);
            }
        });

        static::deleted(function (Branch $branch): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $branch->tenant_id);
            }
        });
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(BranchMembership::class);
    }

    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'branch_memberships')
            ->withPivot(['role', 'status'])
            ->withTimestamps();
    }

    public function patientAssignments(): HasMany
    {
        return $this->hasMany(PatientBranchAssignment::class);
    }

    public function getTimezone(): string
    {
        $explicit = $this->attributes['timezone'] ?? null;
        if (is_string($explicit) && \App\Support\ClinicTimezone::isValid($explicit)) {
            return trim($explicit);
        }

        $hours = $this->operating_hours;
        if (is_array($hours) && isset($hours['timezone']) && is_string($hours['timezone']) && \App\Support\ClinicTimezone::isValid($hours['timezone'])) {
            return trim($hours['timezone']);
        }

        if ($this->relationLoaded('tenant') && $this->tenant && \App\Support\ClinicTimezone::isValid($this->tenant->timezone)) {
            return trim((string) $this->tenant->timezone);
        }

        $tenantCtx = \App\Context\TenantContext::current();
        if ($tenantCtx !== null && $tenantCtx->getTenantId() === (int) $this->tenant_id && \App\Support\ClinicTimezone::isValid($tenantCtx->getTimezone())) {
            return trim($tenantCtx->getTimezone());
        }

        if (! empty($this->tenant_id)) {
            $tenantTz = Tenant::withoutGlobalScopes()->whereKey($this->tenant_id)->value('timezone');
            if (is_string($tenantTz) && \App\Support\ClinicTimezone::isValid($tenantTz)) {
                return trim($tenantTz);
            }
        }

        return \App\Support\ClinicTimezone::DEFAULT_TIMEZONE;
    }

    public function patients(): BelongsToMany
    {
        return $this->belongsToMany(Patient::class, 'patient_branch_assignments', 'branch_id', 'patient_id')
            ->withPivot(['assignment_type', 'assigned_at', 'assigned_by_user_id', 'notes']);
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }

    public function getMaxAppointmentsPerHour(): int
    {
        $val = (int) ($this->attributes['max_appointments_per_hour'] ?? $this->max_appointments_per_hour ?? 3);

        return max(1, $val > 0 ? $val : 3);
    }

    public function getDefaultAppointmentDurationMinutes(): int
    {
        $val = (int) ($this->attributes['default_appointment_duration_minutes'] ?? $this->default_appointment_duration_minutes ?? 60);

        return max(15, $val > 0 ? $val : 60);
    }

    public function getBookingIntervalMinutes(): int
    {
        $val = (int) ($this->attributes['booking_interval_minutes'] ?? $this->booking_interval_minutes ?? 60);

        return in_array($val, [15, 30, 60], true) ? $val : 60;
    }

    public function getMinAdvanceBookingMinutes(): int
    {
        return max(0, (int) ($this->attributes['min_advance_booking_minutes'] ?? $this->min_advance_booking_minutes ?? 0));
    }

    public function getMaxBookingHorizonDays(): int
    {
        $val = (int) ($this->attributes['max_booking_horizon_days'] ?? $this->max_booking_horizon_days ?? 365);

        return max(1, $val > 0 ? $val : 365);
    }

    /**
     * Normalized blocked dates list: [['date' => 'YYYY-MM-DD', 'reason' => ?string]].
     *
     * @return list<array{date: string, reason: ?string}>
     */
    public function getNormalizedBlockedDates(): array
    {
        $raw = $this->blocked_dates;
        if (! is_array($raw)) {
            return [];
        }

        $normalized = [];
        $seen = [];
        foreach ($raw as $entry) {
            if (is_string($entry)) {
                $date = trim($entry);
                $reason = null;
            } elseif (is_array($entry) && ! empty($entry['date'])) {
                $date = trim((string) $entry['date']);
                $reason = isset($entry['reason']) && trim((string) $entry['reason']) !== '' ? trim((string) $entry['reason']) : null;
            } else {
                continue;
            }

            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1 || isset($seen[$date])) {
                continue;
            }
            $seen[$date] = true;
            $normalized[] = ['date' => $date, 'reason' => $reason];
        }

        usort($normalized, fn (array $a, array $b) => strcmp($a['date'], $b['date']));

        return $normalized;
    }

    public function getBlockedDateReason(string $dateYmd): ?string
    {
        foreach ($this->getNormalizedBlockedDates() as $entry) {
            if ($entry['date'] === $dateYmd) {
                return $entry['reason'] ?? 'Branch holiday / closed date';
            }
        }

        return null;
    }

    public function isDateBlocked(string $dateYmd): bool
    {
        foreach ($this->getNormalizedBlockedDates() as $entry) {
            if ($entry['date'] === $dateYmd) {
                return true;
            }
        }

        return false;
    }

    public function isDayOpen(string $dayCode): bool
    {
        $code = strtolower(substr($dayCode, 0, 3));
        $hours = $this->getStructuredOperatingHours();

        return ! empty($hours[$code]['open']);
    }

    /**
     * @return ?array{open: bool, start: string, end: string, break_start: ?string, break_end: ?string}
     */
    public function getDaySchedule(string $dayCode): ?array
    {
        $code = strtolower(substr($dayCode, 0, 3));
        $hours = $this->getStructuredOperatingHours();

        return $hours[$code] ?? null;
    }

    /**
     * Standard default 7-day operating hours schema.
     *
     * @return array<string, array{open: bool, start: string, end: string, break_start: ?string, break_end: ?string}>
     */
    public static function getDefaultOperatingHours(): array
    {
        return [
            'mon' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            'tue' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            'wed' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            'thu' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            'fri' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            'sat' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            'sun' => ['open' => false, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
        ];
    }

    /**
     * Resolve structured 7-day operating schedule with graceful defaults.
     *
     * @return array<string, array{open: bool, start: string, end: string, break_start: ?string, break_end: ?string}>
     */
    public function getStructuredOperatingHours(): array
    {
        $raw = $this->operating_hours;
        if (is_array($raw) && isset($raw['mon'])) {
            return array_merge(self::getDefaultOperatingHours(), $raw);
        }

        if (is_string($raw) && trim($raw) !== '') {
            $parsed = self::parseLegacyHoursSummary($raw);
            if ($parsed !== null) {
                return $parsed;
            }
        }

        $rawOriginal = $this->getRawOriginal('operating_hours') ?? ($this->getAttributes()['operating_hours'] ?? null);
        if (is_string($rawOriginal) && trim($rawOriginal) !== '' && ! str_starts_with(ltrim($rawOriginal), '{')) {
            $parsed = self::parseLegacyHoursSummary(trim($rawOriginal, "\" \t\n\r\0\x0B"));
            if ($parsed !== null) {
                return $parsed;
            }
        }

        return self::getDefaultOperatingHours();
    }

    /**
     * Best-effort parser for legacy human-readable operating hour summaries (e.g. "Mon–Fri • 10:00 AM – 7:00 PM").
     *
     * @return ?array<string, array{open: bool, start: string, end: string, break_start: ?string, break_end: ?string}>
     */
    private static function parseLegacyHoursSummary(string $summary): ?array
    {
        if (! preg_match('/^(.+?)\s*[•\-]\s*(\d{1,2}(?::\d{2})?\s*(?:AM|PM)?)\s*[–\-]\s*(\d{1,2}(?::\d{2})?\s*(?:AM|PM)?)$/iu', trim($summary), $m)) {
            return null;
        }

        $startTs = strtotime("2000-01-01 {$m[2]}");
        $endTs = strtotime("2000-01-01 {$m[3]}");
        if (! $startTs || ! $endTs || $endTs <= $startTs) {
            return null;
        }

        $start = date('H:i', $startTs);
        $end = date('H:i', $endTs);
        $daysPart = strtolower(trim($m[1]));

        $allDays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
        $openSet = [];

        if (str_contains($daysPart, 'everyday')) {
            $openSet = $allDays;
        } elseif (preg_match('/(mon|tue|wed|thu|fri|sat|sun)\s*[–\-]\s*(mon|tue|wed|thu|fri|sat|sun)/', $daysPart, $dm)) {
            $i1 = array_search($dm[1], $allDays, true);
            $i2 = array_search($dm[2], $allDays, true);
            if ($i1 !== false && $i2 !== false && $i2 >= $i1) {
                $openSet = array_slice($allDays, $i1, $i2 - $i1 + 1);
            }
        } else {
            foreach ($allDays as $day) {
                if (str_contains($daysPart, $day)) {
                    $openSet[] = $day;
                }
            }
        }

        if (empty($openSet)) {
            return null;
        }

        $schedule = [];
        foreach ($allDays as $day) {
            $schedule[$day] = [
                'open' => in_array($day, $openSet, true),
                'start' => $start,
                'end' => $end,
                'break_start' => null,
                'break_end' => null,
            ];
        }

        return $schedule;
    }

    /**
     * Human-readable concise operating hours summary for badges and tables.
     */
    public function getOperatingHoursSummary(): string
    {
        $raw = $this->operating_hours;
        if (is_string($raw) && trim($raw) !== '') {
            return $raw;
        }

        if (is_array($raw) && isset($raw['mon'])) {
            $days = ['mon' => 'Mon', 'tue' => 'Tue', 'wed' => 'Wed', 'thu' => 'Thu', 'fri' => 'Fri', 'sat' => 'Sat', 'sun' => 'Sun'];
            $openDays = [];
            foreach ($days as $k => $label) {
                if (! empty($raw[$k]['open'])) {
                    $openDays[] = $label;
                }
            }

            if (empty($openDays)) {
                return 'Temporarily Closed';
            }

            $firstOpenKey = array_key_first(array_filter($days, fn ($k) => ! empty($raw[$k]['open']), ARRAY_FILTER_USE_KEY));
            $firstOpen = $raw[$firstOpenKey]['start'] ?? '09:00';
            $firstClose = $raw[$firstOpenKey]['end'] ?? '18:00';

            $fmtTime = function (?string $t): string {
                if (! $t) return '9:00 AM';
                $ts = strtotime("2000-01-01 $t");
                return $ts ? date('g:i A', $ts) : $t;
            };

            $timeRange = $fmtTime($firstOpen) . ' – ' . $fmtTime($firstClose);

            if (count($openDays) === 6 && ! in_array('Sun', $openDays, true)) {
                return "Mon–Sat • $timeRange";
            }
            if (count($openDays) === 7) {
                return "Everyday • $timeRange";
            }
            if (count($openDays) === 5 && ! in_array('Sat', $openDays, true) && ! in_array('Sun', $openDays, true)) {
                return "Mon–Fri • $timeRange";
            }

            return implode(', ', $openDays) . " • $timeRange";
        }

        $rawOriginal = $this->getRawOriginal('operating_hours') ?? ($this->getAttributes()['operating_hours'] ?? null);
        if (is_string($rawOriginal) && trim($rawOriginal) !== '') {
            return $rawOriginal;
        }

        return 'Mon–Sat • 9:00 AM – 6:00 PM';
    }
}
