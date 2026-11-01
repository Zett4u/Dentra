<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;

class AssignQueueDentistRequest extends FormRequest
{
    public function authorize(): bool
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            return false;
        }

        $branchContext = BranchContext::current();
        $resolver = app(CapabilityResolver::class);

        return $resolver->can($this->user(), 'appointments.manage_status', $tenantContext, $branchContext);
    }

    /**
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'dentist_user_id' => ['nullable', 'integer', 'min:1'],
            'reason' => ['nullable', 'string', 'max:500'],
        ];
    }
}
