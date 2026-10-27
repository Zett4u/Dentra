<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class HouseholdMember extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'household_members';

    public $timestamps = false;

    protected $fillable = [
        'household_id',
        'patient_id',
        'tenant_id',
        'relationship_type',
        'joined_at',
        'added_by_user_id',
    ];

    protected $casts = [
        'joined_at' => 'datetime',
    ];

    public function household(): BelongsTo
    {
        return $this->belongsTo(Household::class, 'household_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function addedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'added_by_user_id');
    }
}
