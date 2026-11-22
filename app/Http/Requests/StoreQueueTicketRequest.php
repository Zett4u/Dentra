<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Appointment;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class StoreQueueTicketRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        $user = $this->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || ! $branchContext) {
            return false;
        }

        $resolver = app(CapabilityResolver::class);

        if ($resolver->can($user, 'queue.manage', $tenantContext, $branchContext)) {
            return true;
        }

        // Strict legacy DCC parity: allow a doctor without queue.manage to:
        // 1. Directly admit a walk-in assigned to their own chair in DCC
        // 2. Directly check in their own scheduled or unassigned branch appointment
        if ($tenantContext->getRole() !== 'doctor') {
            return false;
        }

        if (! $resolver->can($user, 'appointments.manage_status', $tenantContext, $branchContext)) {
            return false;
        }

        $dentistUserId = $this->filled('dentist_user_id') ? (int) $this->input('dentist_user_id') : null;
        if ($dentistUserId !== null && $dentistUserId !== (int) $user->id) {
            return false;
        }

        // Direct chairside walk-in admittance for the doctor's own chair in DCC
        $isWalkIn = $this->boolean('is_walk_in') || $this->input('queue_type') === 'walk_in';
        $appointmentId = $this->integer('appointment_id');

        if ($appointmentId <= 0) {
            if ($isWalkIn && $dentistUserId === (int) $user->id && ! $this->filled('walk_in_intake_id')) {
                return true;
            }

            return false;
        }

        $appointmentQuery = Appointment::query()
            ->where('id', $appointmentId)
            ->where('tenant_id', $tenantContext->getTenantId())
            ->where('branch_id', $branchContext->getBranchId())
            ->where(function ($query) use ($user) {
                $query->where('dentist_user_id', (int) $user->id)
                    ->orWhereNull('dentist_user_id');
            });

        if ($this->filled('patient_id')) {
            $appointmentQuery->where('patient_id', $this->integer('patient_id'));
        }

        return $appointmentQuery->exists();
    }

    /**
     * Get the validation rules that apply to the request.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'patient_id' => ['required', 'integer', 'min:1'],
            'dentist_user_id' => ['nullable', 'integer', 'min:1'],
            'appointment_id' => ['nullable', 'integer', 'min:1'],
            'walk_in_intake_id' => ['nullable', 'integer', 'min:1'],
            'is_walk_in' => ['nullable', 'boolean'],
            'queue_type' => ['nullable', 'string', 'in:fixed_one_hour,open_time,walk_in'],
            'status' => ['nullable', 'string', 'in:pending,waiting'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'idempotency_key' => ['nullable', 'string', 'max:64'],
        ];
    }
}
