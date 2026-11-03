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

    public function payments(): HasMany
    {
        return $this->hasMany(PackagePayment::class, 'patient_package_id')->orderBy('id', 'desc');
    }
}

