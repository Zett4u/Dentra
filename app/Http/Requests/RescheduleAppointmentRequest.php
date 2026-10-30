<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class RescheduleAppointmentRequest extends FormRequest
{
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
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'appointment_day' => ['required', 'date_format:Y-m-d'],
            'scheduling_type' => ['nullable', 'string', 'in:fixed_one_hour,open_time'],
            'selected_slot' => ['nullable', 'string', 'max:10'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ];
    }
}

