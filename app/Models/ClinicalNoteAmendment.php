<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ClinicalNoteAmendment extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'clinical_note_amendments';

    protected $fillable = [
        'tenant_id',
        'clinical_note_id',
        'doctor_id',
        'amendment_text',
        'reason',
        'signed_at',
    ];

    protected $casts = [
        'signed_at' => 'datetime',
    ];

    public function clinicalNote(): BelongsTo
    {
        return $this->belongsTo(ClinicalNote::class, 'clinical_note_id');
    }

    public function doctor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'doctor_id');
    }
}

