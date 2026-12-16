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
     * Resolve effective operating schedule for a specific calendar date (YYYY-MM-DD),
     * honoring blocked_dates, date_overrides (special/extended hours or temporary closures),
     * effective-dated schedules, and regular weekday operating hours.
     *
     * @return array{open: bool, start: string, end: string, break_start: ?string, break_end: ?string, source: string, reason: ?string}
     */
    public function getDayScheduleForDate(string $dateYmd): array
    {
        $dayCode = strtolower(date('D', strtotime($dateYmd) ?: time()));
        $base = $this->getDaySchedule($dayCode) ?? ['open' => false, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null];

        if ($this->isDateBlocked($dateYmd)) {
            return [
                'open' => false,
                'start' => (string) ($base['start'] ?? '09:00'),
                'end' => (string) ($base['end'] ?? '18:00'),
                'break_start' => $base['break_start'] ?? null,
                'break_end' => $base['break_end'] ?? null,
                'source' => 'blocked_date',
                'reason' => $this->getBlockedDateReason($dateYmd),
            ];
        }

        $raw = is_array($this->operating_hours) ? $this->operating_hours : [];

        // Check date-specific overrides (special hours / extended hours / temporary closure)
        $overrides = $raw['date_overrides'] ?? ($raw['special_hours'] ?? null);
        if (is_array($overrides) && isset($overrides[$dateYmd]) && is_array($overrides[$dateYmd])) {
            $ov = $overrides[$dateYmd];

            return [
                'open' => (bool) ($ov['open'] ?? true),
                'start' => (string) ($ov['start'] ?? $base['start'] ?? '09:00'),
                'end' => (string) ($ov['end'] ?? $base['end'] ?? '18:00'),
                'break_start' => array_key_exists('break_start', $ov) ? ($ov['break_start'] ?: null) : ($base['break_start'] ?? null),
                'break_end' => array_key_exists('break_end', $ov) ? ($ov['break_end'] ?: null) : ($base['break_end'] ?? null),
                'source' => 'date_override',
                'reason' => isset($ov['reason']) && trim((string) $ov['reason']) !== '' ? trim((string) $ov['reason']) : null,
            ];
        }

        // Check effective-dated schedule windows
        $effectiveSchedules = $raw['effective_schedules'] ?? null;
        if (is_array($effectiveSchedules)) {
            foreach ($effectiveSchedules as $eff) {
                if (! is_array($eff)) {
                    continue;
                }
                $from = (string) ($eff['effective_from'] ?? '');
                $to = (string) ($eff['effective_to'] ?? '9999-12-31');
                if ($from !== '' && $dateYmd >= $from && $dateYmd <= $to && isset($eff['hours'][$dayCode]) && is_array($eff['hours'][$dayCode])) {
                    $eh = $eff['hours'][$dayCode];

                    return [
                        'open' => (bool) ($eh['open'] ?? false),
                        'start' => (string) ($eh['start'] ?? $base['start'] ?? '09:00'),
                        'end' => (string) ($eh['end'] ?? $base['end'] ?? '18:00'),
                        'break_start' => $eh['break_start'] ?? null,
                        'break_end' => $eh['break_end'] ?? null,
                        'source' => 'effective_schedule',
                        'reason' => null,
                    ];
                }
            }
        }

        return [
            'open' => (bool) ($base['open'] ?? false),
            'start' => (string) ($base['start'] ?? '09:00'),
            'end' => (string) ($base['end'] ?? '18:00'),
            'break_start' => $base['break_start'] ?? null,
            'break_end' => $base['break_end'] ?? null,
            'source' => 'weekly',
            'reason' => null,
        ];
    }

    public function isDateOpen(string $dateYmd): bool
    {
        return $this->getDayScheduleForDate($dateYmd)['open'];
    }

    /**
     * Return branch-effective settings with explicit inheritance origin (`system_default` | `tenant_default` | `branch_override`)
     * for administrative auditability and reset-to-inherited workflows.
     *
     * @return array<string, array{value: mixed, origin: string}>
     */
    public function getEffectiveSettingsSummary(): array
    {
        $tenant = $this->relationLoaded('tenant') ? $this->tenant : Tenant::find($this->tenant_id);
        $explicitTz = $this->attributes['timezone'] ?? null;
        $explicitOps = $this->attributes['operations_mode'] ?? 'inherited';

        return [
            'timezone' => [
                'value' => $this->getTimezone(),
                'origin' => is_string($explicitTz) && trim($explicitTz) !== ''
                    ? 'branch_override'
                    : ($tenant && ! empty($tenant->timezone) ? 'tenant_default' : 'system_default'),
            ],
            'operations_mode' => [
                'value' => ($explicitOps !== 'inherited' && ! empty($explicitOps))
                    ? $explicitOps
                    : ($tenant?->operations_mode ?? 'team_based'),
                'origin' => ($explicitOps !== 'inherited' && ! empty($explicitOps))
                    ? 'branch_override'
                    : ($tenant ? 'tenant_default' : 'system_default'),
            ],
            'max_appointments_per_hour' => [
                'value' => $this->getMaxAppointmentsPerHour(),
                'origin' => ($this->attributes['max_appointments_per_hour'] ?? null) !== null ? 'branch_override' : 'system_default',
            ],
            'default_appointment_duration_minutes' => [
                'value' => $this->getDefaultAppointmentDurationMinutes(),
                'origin' => ($this->attributes['default_appointment_duration_minutes'] ?? null) !== null ? 'branch_override' : 'system_default',
            ],
            'booking_interval_minutes' => [
                'value' => $this->getBookingIntervalMinutes(),
                'origin' => ($this->attributes['booking_interval_minutes'] ?? null) !== null ? 'branch_override' : 'system_default',
            ],
            'min_advance_booking_minutes' => [
                'value' => $this->getMinAdvanceBookingMinutes(),
                'origin' => ($this->attributes['min_advance_booking_minutes'] ?? null) !== null ? 'branch_override' : 'system_default',
            ],
            'max_booking_horizon_days' => [
                'value' => $this->getMaxBookingHorizonDays(),
                'origin' => ($this->attributes['max_booking_horizon_days'] ?? null) !== null ? 'branch_override' : 'system_default',
            ],
        ];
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
