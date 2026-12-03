<?php

namespace App\Domains\Notification\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Notification\Data\ClinicEmailIdentity;
use App\Models\Branch;
use App\Models\Tenant;

class ClinicEmailIdentityResolver
{
    /**
     * Resolve the authoritative clinic email identity from tenant and branch models or context.
     * Enforces tenant isolation: branch must belong to tenant, and identity never derives
     * from any individual actor, staff member, doctor, or user.
     */
    public function resolve(
        Tenant|int|null $tenant = null,
        Branch|int|null $branch = null
    ): ClinicEmailIdentity {
        // 1. Resolve Tenant model (use withoutGlobalScopes to remain safe in background/queue contexts)
        if (is_int($tenant)) {
            $tenant = Tenant::withoutGlobalScopes()->find($tenant);
        }
        if (! $tenant && TenantContext::current()) {
            $tenant = TenantContext::current()->getTenant()
                ?? ($tenantId = TenantContext::current()->getTenantId() ? Tenant::withoutGlobalScopes()->find($tenantId) : null);
        }

        // 2. Resolve Branch model (use withoutGlobalScopes to remain safe in background/queue contexts where TenantContext may be unset)
        if (is_int($branch)) {
            $branch = Branch::withoutGlobalScopes()->find($branch);
        }
        if (! $branch && $tenant && BranchContext::current()) {
            $activeBranchId = BranchContext::current()->getBranchId();
            $candidateBranch = Branch::withoutGlobalScopes()->find($activeBranchId);
            if ($candidateBranch && (int) $candidateBranch->tenant_id === (int) $tenant->id) {
                $branch = $candidateBranch;
            }
        }

        // 3. Strict tenant isolation check: branch must belong to tenant
        if ($branch && $tenant && (int) $branch->tenant_id !== (int) $tenant->id) {
            $branch = null;
        }

        // 4. Resolve Clinic Name (Hierarchy: Tenant name -> Config fallback -> Safe default)
        $rawClinicName = $tenant ? trim((string) $tenant->name) : '';
        if ($rawClinicName === '') {
            $rawClinicName = trim((string) config('app.clinic_name', config('mail.from.name', 'Dentra Dental Clinic')));
        }
        $rawClinicName = $rawClinicName !== '' ? $rawClinicName : 'Dentra Dental Clinic';

        // Strip development, test, and staging environment tags so all patient emails remain pristine
        $clinicName = trim((string) preg_replace('/\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]/i', '', $rawClinicName));
        if ($clinicName === '') {
            $clinicName = 'Dentra Dental Clinic';
        }

        // 5. Resolve Branch Name
        $branchName = ($branch && trim((string) $branch->name) !== '')
            ? trim((string) $branch->name)
            : null;

        // 6. Resolve Sender Display Name (Always clinic-branded with dynamic branch identity, never an individual person)
        $cleanBranchForSender = $branchName !== null
            ? trim((string) preg_replace('/(?:\s*[\(\[]\s*(dev|development|test|qa|staging)\s*[\)\]]|\s+(dev|development|test|qa|staging))$/i', '', $branchName))
            : null;
        if ($cleanBranchForSender && ! str_contains(strtolower($clinicName), strtolower($cleanBranchForSender))) {
            $senderName = "{$clinicName} — {$cleanBranchForSender}";
        } else {
            $senderName = $clinicName;
        }

        // 7. Resolve Sender Address
        $senderEmail = (string) config('mail.from.address', 'dentra@xoftwarex.com');

        // 8. Resolve Reply-To Email & Name (Branch first -> Tenant -> Global)
        $replyToEmail = null;
        $branchReply = $branch ? trim((string) ($branch->reply_to_email ?? '')) : '';
        if ($branchReply !== '' && filter_var($branchReply, FILTER_VALIDATE_EMAIL)) {
            $replyToEmail = $branchReply;
        } else {
            $tenantReply = $tenant ? trim((string) ($tenant->reply_to_email ?? '')) : '';
            if ($tenantReply !== '' && filter_var($tenantReply, FILTER_VALIDATE_EMAIL)) {
                $replyToEmail = $tenantReply;
            }
        }
        $replyToName = $senderName;

        // 9. Resolve Optional Branding & Contact Details (Never fabricated, only from verified records)
        $logoUrl = $tenant?->logo_url;
        $clinicAddress = ($branch && trim((string) $branch->address) !== '') ? trim((string) $branch->address) : null;
        $clinicPhone = ($branch && trim((string) $branch->phone) !== '') ? trim((string) $branch->phone) : null;

        return new ClinicEmailIdentity(
            clinicName: $clinicName,
            branchName: $branchName,
            senderName: $senderName,
            senderEmail: $senderEmail,
            replyToEmail: $replyToEmail,
            replyToName: $replyToName,
            logoUrl: $logoUrl,
            clinicAddress: $clinicAddress,
            clinicPhone: $clinicPhone
        );
    }
}
