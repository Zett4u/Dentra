<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LegacyIdCrosswalk extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'legacy_id_crosswalks';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'migration_batch',
        'source_system',
        'source_table',
        'source_id',
        'v2_table',
        'v2_id',
        'source_checksum',
        'metadata',
        'migrated_at',
    ];

    protected $casts = [
        'v2_id' => 'integer',
        'metadata' => 'array',
        'migrated_at' => 'datetime',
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
}

