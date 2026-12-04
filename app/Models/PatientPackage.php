<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PatientPackage extends Model
{
    use BelongsToTenant, HasFactory;

    public const STATUS_ACTIVE = 'ACTIVE';
    public const STATUS_COMPLETED = 'COMPLETED';
    public const STATUS_CANCELLED = 'CANCELLED';
    public const STATUS_VOIDED = 'VOIDED';
    public const STATUS_EXPIRED = 'EXPIRED';

    public const ALL_STATUSES = [
        self::STATUS_ACTIVE,
        self::STATUS_COMPLETED,
        self::STATUS_CANCELLED,
        self::STATUS_VOIDED,
        self::STATUS_EXPIRED,
    ];

    protected $table = 'patient_packages';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'package_id',
        'contract_amount',
        'discount_percent',
        'discount_amount',
        'total_payable',
        'amount_paid',
        'remaining_balance',
        'status',
        'enrolled_by_user_id',
        'enrolled_at',
        'completed_at',
        'cancelled_at',
        'cancelled_by_user_id',
        'cancellation_reason',
        'voided_at',
        'voided_by_user_id',
        'void_reason',
        'notes',
    ];

    protected $casts = [
        'contract_amount' => 'decimal:2',
        'discount_percent' => 'decimal:2',
        'discount_amount' => 'decimal:2',
        'total_payable' => 'decimal:2',
        'amount_paid' => 'decimal:2',
        'remaining_balance' => 'decimal:2',
        'enrolled_at' => 'datetime',
        'completed_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'voided_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function package(): BelongsTo
    {
        return $this->belongsTo(ClinicPackage::class, 'package_id');
    }

    public function enrolledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'enrolled_by_user_id');
    }

    public function cancelledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by_user_id');
    }

    public function voidedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'voided_by_user_id');
    }

    public function payments(): HasMany
    {
        return $this->hasMany(PackagePayment::class, 'patient_package_id')->orderBy('id', 'desc');
    }
}

