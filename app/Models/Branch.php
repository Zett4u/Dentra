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
        'operating_hours',
    ];

    protected $casts = [
        'operating_hours' => 'array',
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
        return $this->timezone ?? 'Asia/Manila';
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

    /**
     * Standard default 7-day operating hours schema.
     *
     * @return array<string, array{open: bool, start: string, end: string, break_start: ?string, break_end: ?string}>
     */
    public static function getDefaultOperatingHours(): array
    {
        return [
            'mon' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
            'tue' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
            'wed' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
            'thu' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
            'fri' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
            'sat' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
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

        return self::getDefaultOperatingHours();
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

        $rawOriginal = $this->getRawOriginal('operating_hours');
        if (is_string($rawOriginal) && trim($rawOriginal) !== '') {
            return $rawOriginal;
        }

        return 'Mon–Sat • 9:00 AM – 6:00 PM';
    }
}
