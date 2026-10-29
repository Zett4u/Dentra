<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PatientBranchAssignment extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'patient_branch_assignments';

    public $timestamps = false;

    protected $fillable = [
        'tenant_id',
        'patient_id',
        'branch_id',
        'assignment_type',
        'assigned_at',
        'assigned_by_user_id',
        'notes',
    ];

    protected $casts = [
        'assigned_at' => 'datetime',
        'primary_flag' => 'integer',
    ];

    protected static function booted(): void
    {
        static::saved(function (PatientBranchAssignment $assignment): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $assignment->tenant_id);
            }
        });

        static::deleted(function (PatientBranchAssignment $assignment): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $assignment->tenant_id);
            }
        });
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function assignedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_by_user_id');
    }

    public function isPrimary(): bool
    {
        return $this->assignment_type === 'primary';
    }

    public function isSecondary(): bool
    {
        return $this->assignment_type === 'secondary';
    }
}
