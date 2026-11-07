<?php

namespace App\Domains\Patient\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Patient;
use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Pagination\LengthAwarePaginator;

class PatientDirectoryService
{
    public const DEFAULT_PER_PAGE = 15;

    public const MAX_PER_PAGE = 50;

    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly PatientCryptoService $cryptoService,
        private readonly PhoneNormalizationService $phoneNormalizer,
    ) {}

    /**
     * Determine whether an actor can access the tenant/branch patient directory.
     *
     * Active clinics require `patients.list`.
     * Read-only (expired/suspended) clinics permit historical read-only continuity
     * for non-patient clinic workforce members who hold `patients.view` capability
     * (and have not had `patients.list` explicitly revoked via capability overrides).
     */
    public function canAccessDirectory(
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): bool {
        if ($this->capabilityResolver->can($actor, 'patients.list', $tenantCtx, $branchCtx)) {
            return true;
        }

        $tenantId = $tenantCtx->getTenantId();
        $membership = $actor->getActiveTenantMembership($tenantId);
        $role = $membership?->role ?? $tenantCtx->getRole();
        $isWorkforce = in_array($role, ['org_owner', 'admin', 'branch_admin', 'doctor', 'staff'], true)
            && $actor->role !== 'patient';

        if (! $isWorkforce) {
            return false;
        }

        // Respect explicit revocation of patients.list in capability overrides
        $tenantOverrides = is_array($membership?->capability_overrides) ? $membership->capability_overrides : [];
        $branchMembership = ($branchCtx !== null)
            ? $actor->getActiveBranchMembership($tenantId, $branchCtx->getBranchId())
            : null;
        $branchOverrides = is_array($branchMembership?->capability_overrides) ? $branchMembership->capability_overrides : [];
        $effectiveOverrides = array_merge($tenantOverrides, $branchOverrides);

        if (array_key_exists('patients.list', $effectiveOverrides) && $effectiveOverrides['patients.list'] === false) {
            return false;
        }

        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)
            ->resolveForTenant($tenantId);

        if ($effectiveAccess->isReadOnly()) {
            return $this->capabilityResolver->can($actor, 'patients.view', $tenantCtx, $branchCtx);
        }

        return false;
    }

    /**
     * Retrieve paginated, tenant-and-branch scoped patient records with field-level contact masking.
     * Enforces fail-closed authorization (patients.list or historical read-only continuity), deterministic ordering, and bounded pagination.
     *
     * @param  array{search?: ?string, per_page?: ?int, page?: ?int}  $filters
     *
     * @throws AuthorizationException
     */
    public function paginate(
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null,
        array $filters = []
    ): LengthAwarePaginator {
        // 1. Authorize directory read access
        if (! $this->canAccessDirectory($actor, $tenantCtx, $branchCtx)) {
            throw new AuthorizationException('User does not have capability to view the patient directory.');
        }

        $tenantId = $tenantCtx->getTenantId();

        // 2. Base Query: strictly scoped to active tenant
        $query = Patient::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereNull('deleted_at');

        // 3. Branch Isolation: staff and doctors are restricted to their active assigned branch
        if ($branchCtx !== null && ! $branchCtx->isOrgAdminBypass()) {
            $branchId = $branchCtx->getBranchId();
            $query->whereHas('branchAssignments', function ($q) use ($tenantId, $branchId) {
                $q->withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId);
            });
        } elseif (! $tenantCtx->isAdmin()) {
            // Staff/doctor without an active branch context or org admin bypass cannot see patients
            $assignedBranchIds = $actor->branchMemberships()
                ->where('tenant_id', $tenantId)
                ->where('status', 'active')
                ->pluck('branch_id')
                ->all();

            if (empty($assignedBranchIds)) {
                $query->whereRaw('1 = 0'); // Empty result fail-closed
            } else {
                $query->whereHas('branchAssignments', function ($q) use ($tenantId, $assignedBranchIds) {
                    $q->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->whereIn('branch_id', $assignedBranchIds);
                });
            }
        }

        // 4. Secure Search Filtering via supported indexes
        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $this->applySearchFilters($query, $search);
        }

        // 5. Deterministic Ordering and Eager Loading
        $query->orderBy('last_name', 'asc')
            ->orderBy('first_name', 'asc')
            ->orderBy('id', 'asc')
            ->with([
                'primaryBranchAssignment.branch',
                'latestVisit',
            ]);

        // 6. Bounded Pagination
        $perPage = (int) ($filters['per_page'] ?? self::DEFAULT_PER_PAGE);
        $perPage = max(5, min($perPage, self::MAX_PER_PAGE));

        $paginator = $query->paginate($perPage)->withQueryString();

        // 7. Data Minimization & Privacy Masking (Transform to array of safe presentation DTOs)
        $paginator->through(fn (Patient $patient) => $this->presentDirectoryItem($patient));

        return $paginator;
    }

    /**
     * Apply secure search filter using indexed plaintext columns and HMAC blind indexes.
     * Prevents raw ciphertext scans or unindexed full-table decryption.
     */
    private function applySearchFilters($query, string $search): void
    {
        $query->where(function ($sub) use ($search) {
            $matchedCriteria = false;

            // Mode A: Chart Number exact or prefix match (B-tree index on uq_patients_tenant_chart)
            if (preg_match('/^[A-Za-z0-9\-]+$/', $search)) {
                $sub->where('chart_number', 'like', $search.'%');
                $matchedCriteria = true;
            }

            // Mode B: Phone HMAC blind index exact search
            try {
                $normalizedPhone = $this->phoneNormalizer->normalize($search, 'PH');
                $phoneHmac = $this->cryptoService->computePhoneHmac($normalizedPhone);
                if ($matchedCriteria) {
                    $sub->orWhere('phone_lookup_hmac', $phoneHmac);
                } else {
                    $sub->where('phone_lookup_hmac', $phoneHmac);
                    $matchedCriteria = true;
                }
            } catch (\InvalidArgumentException) {
                // Not a valid phone number, skip phone HMAC search
            }

            // Mode C: Email HMAC blind index exact search
            if (str_contains($search, '@')) {
                $emailHmac = $this->cryptoService->computeEmailHmac($search);
                if ($matchedCriteria) {
                    $sub->orWhere('email_lookup_hmac', $emailHmac);
                } else {
                    $sub->where('email_lookup_hmac', $emailHmac);
                    $matchedCriteria = true;
                }
            }

            // Mode D: Name prefix search (Composite index idx_patients_tenant_name on tenant_id, last_name, first_name)
            // Strips special regex characters to prevent wildcards
            $cleanName = preg_replace('/[^\p{L}\p{M}\s\-\.]/u', '', $search);
            if ($cleanName !== '') {
                if ($matchedCriteria) {
                    $sub->orWhere('last_name', 'like', $cleanName.'%')
                        ->orWhere('first_name', 'like', $cleanName.'%');
                } else {
                    $sub->where('last_name', 'like', $cleanName.'%')
                        ->orWhere('first_name', 'like', $cleanName.'%');
                }
            }
        });
    }

    /**
     * Present a single patient record with field-level contact masking.
     * Raw ciphertexts, HMAC blind indexes, and clinical SPI are strictly excluded.
     *
     * @return array<string, mixed>
     */
    public function presentDirectoryItem(Patient $patient): array
    {
        $fullNameParts = array_filter([
            $patient->last_name.',',
            $patient->first_name,
            $patient->middle_name,
            $patient->suffix,
        ]);
        $fullName = implode(' ', $fullNameParts);

        $primaryBranch = $patient->primaryBranchAssignment?->branch;

        return [
            'id' => (int) $patient->id,
            'chart_number' => (string) $patient->chart_number,
            'first_name' => (string) $patient->first_name,
            'middle_name' => $patient->middle_name,
            'last_name' => (string) $patient->last_name,
            'suffix' => $patient->suffix,
            'full_name_formatted' => $fullName,
            'date_of_birth' => $patient->dob?->format('Y-m-d') ?? 'N/A',
            'age_years' => $patient->dob ? (int) $patient->dob->age : null,
            'gender' => (string) ($patient->gender ?? 'unspecified'),
            'masked_phone' => $this->maskPhone($patient->phone_ciphertext),
            'masked_email' => $this->maskEmail($patient->email_ciphertext),
            'branch_name' => $primaryBranch?->name ?? 'Unassigned Branch',
            'branch_code' => $primaryBranch?->slug ?? 'N/A',
            'status' => (string) $patient->status,
            'is_pediatric' => $patient->dob ? $patient->dob->age < 18 : false,
            'latest_visit_id' => $patient->relationLoaded('latestVisit') && $patient->latestVisit ? (int) $patient->latestVisit->id : null,
            'created_at' => $patient->created_at?->toIso8601String(),
        ];
    }

    /**
     * Decrypt and mask mobile phone number for safe directory display.
     * Example: +63 917 123 4567 -> +63 917 *** **67
     */
    private function maskPhone(?string $ciphertext): string
    {
        if ($ciphertext === null || trim($ciphertext) === '') {
            return '—';
        }

        try {
            $decrypted = $this->cryptoService->decryptPhone($ciphertext);
            if (! $decrypted) {
                return '—';
            }

            // Standard Philippine mobile masking: +63 917 *** **42
            if (str_starts_with($decrypted, '+63') && strlen($decrypted) === 13) {
                return '+63 '.substr($decrypted, 3, 3).' *** **'.substr($decrypted, -2);
            }

            if (strlen($decrypted) >= 7) {
                return substr($decrypted, 0, 4).' *** '.substr($decrypted, -2);
            }

            return '***';
        } catch (\Throwable) {
            return '—';
        }
    }

    /**
     * Decrypt and mask email address for safe directory display.
     *
     * Example: gabriel.bautista@synthetic.local -> g***@synthetic.local
     */
    private function maskEmail(?string $ciphertext): string
    {
        if ($ciphertext === null || trim($ciphertext) === '') {
            return '—';
        }

        try {
            $decrypted = $this->cryptoService->decryptEmail($ciphertext);
            if (! $decrypted || ! str_contains($decrypted, '@')) {
                return '—';
            }

            [$local, $domain] = explode('@', $decrypted, 2);
            $maskedLocal = strlen($local) > 1 ? substr($local, 0, 1).'***' : '***';

            return $maskedLocal.'@'.$domain;
        } catch (\Throwable) {
            return '—';
        }
    }
}
