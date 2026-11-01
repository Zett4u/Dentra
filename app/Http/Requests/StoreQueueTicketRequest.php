<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class StoreQueueTicketRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            return false;
        }

        $branchContext = BranchContext::current();
        $resolver = app(CapabilityResolver::class);

        return $resolver->can($this->user(), 'appointments.create', $tenantContext, $branchContext)
            || $resolver->can($this->user(), 'appointments.manage_status', $tenantContext, $branchContext);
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
            'notes' => ['nullable', 'string', 'max:1000'],
            'idempotency_key' => ['nullable', 'string', 'max:64'],
        ];
    }
}
