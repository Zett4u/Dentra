<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class StoreAppointmentRequest extends FormRequest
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

        return $resolver->can($this->user(), 'appointments.create', $tenantContext, $branchContext);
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
            'dentist_user_id' => ['required', 'integer', 'min:1'],
            'appointment_day' => ['required', 'date_format:Y-m-d'],
            'scheduling_type' => ['nullable', 'string', 'in:fixed_one_hour,open_time'],
            'purpose' => ['nullable', 'string', 'max:255'],
            'selected_slot' => ['nullable', 'string', 'max:10'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'requires_confirmation' => ['nullable', 'boolean'],
            'status' => ['nullable', 'string', 'in:confirmed,pending_confirmation,needs_reschedule'],
            'reschedule_ticket_id' => ['nullable', 'integer', 'min:1'],
        ];
    }
}
