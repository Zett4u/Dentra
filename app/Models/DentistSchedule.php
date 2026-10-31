<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DentistSchedule extends Model
{
    use BelongsToTenant, HasFactory;

    protected $fillable = [
        'tenant_id',
        'dentist_user_id',
        'branch_id',
        'mon_working',
        'mon_start',
        'mon_end',
        'tue_working',
        'tue_start',
        'tue_end',
        'wed_working',
        'wed_start',
        'wed_end',
        'thu_working',
        'thu_start',
        'thu_end',
        'fri_working',
        'fri_start',
        'fri_end',
        'sat_working',
        'sat_start',
        'sat_end',
        'sun_working',
        'sun_start',
        'sun_end',
        'lunch_start',
        'lunch_end',
        'slot_duration_minutes',
        'appointment_buffer_minutes',
        'emergency_slots_enabled',
        'max_patients_per_day',
    ];

    protected $casts = [
        'mon_working' => 'boolean',
        'tue_working' => 'boolean',
        'wed_working' => 'boolean',
        'thu_working' => 'boolean',
        'fri_working' => 'boolean',
        'sat_working' => 'boolean',
        'sun_working' => 'boolean',
        'emergency_slots_enabled' => 'boolean',
        'slot_duration_minutes' => 'integer',
        'appointment_buffer_minutes' => 'integer',
        'max_patients_per_day' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    /**
     * Determine if a given day code ('mon', 'tue', etc.) is marked working.
     */
    public function isWorkingDay(string $dayCode): bool
    {
        $dayCode = strtolower(substr($dayCode, 0, 3));
        $field = "{$dayCode}_working";

        return (bool) ($this->{$field} ?? false);
    }

    /**
     * Get start time string for a given day code.
     */
    public function getDayStart(string $dayCode): string
    {
        $dayCode = strtolower(substr($dayCode, 0, 3));
        $field = "{$dayCode}_start";

        return (string) ($this->{$field} ?? '09:00:00');
    }

    /**
     * Get end time string for a given day code.
     */
    public function getDayEnd(string $dayCode): string
    {
        $dayCode = strtolower(substr($dayCode, 0, 3));
        $field = "{$dayCode}_end";

        return (string) ($this->{$field} ?? '17:00:00');
    }
}
