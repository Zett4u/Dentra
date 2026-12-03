<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Invoice extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'invoices';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'invoice_number',
        'patient_id',
        'doctor_id',
        'visit_id',
        'appointment_id',
        'queue_ticket_id',
        'invoice_status',
        'payment_status',
        'subtotal',
        'discount_amount',
        'tax_amount',
        'total_amount',
        'amount_paid',
        'balance_due',
        'notes',
        'created_by_user_id',
        'finalized_at',
        'voided_at',
    ];

    protected $casts = [
        'subtotal' => 'decimal:2',
        'discount_amount' => 'decimal:2',
        'tax_amount' => 'decimal:2',
        'total_amount' => 'decimal:2',
        'amount_paid' => 'decimal:2',
        'balance_due' => 'decimal:2',
        'finalized_at' => 'datetime',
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

    public function doctor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'doctor_id');
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'visit_id');
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class, 'appointment_id');
    }

    public function queueTicket(): BelongsTo
    {
        return $this->belongsTo(QueueTicket::class, 'queue_ticket_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function items(): HasMany
    {
        return $this->hasMany(InvoiceItem::class, 'invoice_id');
    }

    public function payments(): HasMany
    {
        return $this->hasMany(PaymentTransaction::class, 'invoice_id')->orderBy('recorded_at', 'desc');
    }

    /**
     * Resolve net verified payments in pesos using loaded transactions when present,
     * preserving historical header-only package/zero-value settlements when no tx exist.
     */
    public function resolvedVerifiedPaid(): float
    {
        if ($this->relationLoaded('payments') && $this->payments->isNotEmpty()) {
            $paid = (float) $this->payments
                ->filter(fn ($p) => ($p->action ?? 'payment') === 'payment')
                ->sum(fn ($p) => (float) $p->amount);
            $refunded = (float) $this->payments
                ->filter(fn ($p) => in_array($p->action ?? '', ['refund', 'void'], true))
                ->sum(fn ($p) => (float) $p->amount);

            return max(0.00, round($paid - $refunded, 2));
        }

        return max(0.00, round((float) $this->amount_paid, 2));
    }

    /**
     * Canonical invoice payment status derived from verified payment evidence and total due.
     */
    public static function resolveCanonicalPaymentStatus(
        string $invoiceStatus,
        float $totalAmount,
        float $verifiedPaid,
        ?string $storedStatus = null,
    ): string {
        $normalizedInvoiceStatus = strtolower(trim($invoiceStatus));
        if (in_array($normalizedInvoiceStatus, ['void', 'voided'], true)) {
            return 'void';
        }

        $totalCents = max(0, (int) round($totalAmount * 100, 0, PHP_ROUND_HALF_UP));
        $paidCents = max(0, (int) round($verifiedPaid * 100, 0, PHP_ROUND_HALF_UP));

        if ($paidCents > $totalCents && $paidCents > 0) {
            return 'credit';
        }

        if ($totalCents === 0) {
            $normalizedStored = strtolower(trim((string) $storedStatus));

            return ($normalizedStored === 'paid' || $normalizedInvoiceStatus === 'finalized')
                ? 'paid'
                : 'unpaid';
        }

        if ($paidCents >= $totalCents) {
            return 'paid';
        }

        if ($paidCents > 0) {
            return 'partial';
        }

        return 'unpaid';
    }

    public function canonicalPaymentStatus(): string
    {
        return self::resolveCanonicalPaymentStatus(
            (string) $this->invoice_status,
            (float) $this->total_amount,
            $this->resolvedVerifiedPaid(),
            (string) $this->payment_status,
        );
    }
}

