<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class UpdateDentistStatusRequest extends FormRequest
{
    public function authorize(): bool
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            return false;
        }

        $branchContext = BranchContext::current();
        $resolver = app(CapabilityResolver::class);

        // Staff, admin, org_owner can manage doctor statuses
        if ($resolver->can($this->user(), 'appointments.manage_status', $tenantContext, $branchContext)) {
            return true;
        }

        // A dentist can always update their own status
        $targetDentistId = (int) ($this->input('dentist_user_id') ?: $this->user()->id);

        return (int) $this->user()->id === $targetDentistId;
    }

    protected function prepareForValidation(): void
    {
        if (! $this->has('status') && $this->has('queue_status')) {
            $this->merge(['status' => $this->input('queue_status')]);
        }
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'dentist_user_id' => ['nullable', 'integer', 'min:1'],
            'status' => ['required', 'string', 'in:available,idle,break_time,rest_day'],
            'queue_status' => ['nullable', 'string', 'in:available,idle,break_time,rest_day'],
            'notes' => ['nullable', 'string', 'max:500'],
        ];
    }
}
