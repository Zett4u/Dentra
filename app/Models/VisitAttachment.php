<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class VisitAttachment extends Model
{
    use BelongsToTenant, HasFactory;

    public const SCAN_STATUS_PENDING = 'pending';

    public const SCAN_STATUS_CLEAN = 'clean';

    public const SCAN_STATUS_INFECTED = 'infected';

    public const SCAN_STATUS_SCAN_ERROR = 'scan_error';

    public const ALLOWED_SCAN_STATUSES = [
        self::SCAN_STATUS_PENDING,
        self::SCAN_STATUS_CLEAN,
        self::SCAN_STATUS_INFECTED,
        self::SCAN_STATUS_SCAN_ERROR,
    ];

    protected $table = 'visit_attachments';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'visit_id',
        'patient_id',
        'uploaded_by_user_id',
        'attachment_type',
        'caption',
        'description',
        'file_path',
        'file_name',
        'file_size',
        'mime_type',
        'sha256',
        'scan_status',
        'scanned_at',
        'scan_engine',
        'scan_error_reason',
    ];

    protected $casts = [
        'file_size' => 'integer',
        'scanned_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function isScanClean(): bool
    {
        return $this->scan_status === self::SCAN_STATUS_CLEAN
            && ! str_starts_with((string) $this->file_path, 'quarantine/');
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'visit_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function uploader(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by_user_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }
}
