<?php

declare(strict_types=1);

namespace App\Domains\Platform\Services;

use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\Patient;
use App\Models\PlatformSupportTicket;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\CarbonImmutable;

class PlatformClinicDirectoryService
{
    /**
     * Get list of all clinics with high-level operational and workforce aggregates.
     *
     * @return array<int, array<string, mixed>>
     */
    public function getAllClinics(): array
    {
        $tenants = Tenant::withoutGlobalScopes()
            ->with(['branches' => fn ($q) => $q->withoutGlobalScopes()])
            ->orderBy('name', 'asc')
            ->get();

        return $tenants->map(function (Tenant $tenant) {
            $sub = TenantSubscription::where('tenant_id', $tenant->id)->latest('id')->first();
            $subState = $sub?->status?->value ?? ($sub?->status ?? 'none');

            $memberships = TenantMembership::where('tenant_id', $tenant->id)->where('status', 'active')->get();
            $adminCount = $memberships->filter(fn ($m) => in_array($m->role, ['org_owner', 'admin', 'branch_admin'], true))->pluck('user_id')->unique()->count();
            $doctorCount = $memberships->filter(fn ($m) => $m->role === 'doctor')->pluck('user_id')->unique()->count();
            $staffCount = $memberships->filter(fn ($m) => in_array($m->role, ['staff', 'receptionist'], true))->pluck('user_id')->unique()->count();

            $patientCount = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->count();

            return [
                'id' => $tenant->id,
                'name' => $tenant->name,
                'slug' => $tenant->slug,
                'status' => $tenant->status,
                'currency' => $tenant->currency,
                'timezone' => $tenant->timezone,
                'branding_logo' => $tenant->logo_url ?? null,
                'subscription' => [
                    'plan_code' => $sub?->plan_code ?? 'clinic-starter',
                    'status' => $subState,
                    'expires_at' => $sub?->expires_at?->toIso8601String(),
                ],
                'branch_count' => $tenant->branches->count(),
                'active_branch_count' => $tenant->branches->where('status', 'active')->count(),
                'workforce_summary' => [
                    'administrators' => $adminCount,
                    'doctors' => $doctorCount,
                    'receptionists' => $staffCount,
                    'total_active' => $memberships->pluck('user_id')->unique()->count(),
                ],
                'patient_count' => $patientCount,
                'created_at' => $tenant->created_at?->toIso8601String(),
            ];
        })->all();
    }

    /**
     * Get detailed metadata for a single clinic.
     *
     * @return array<string, mixed>
     */
    public function getClinicDetail(int $tenantId): array
    {
        $tenant = Tenant::withoutGlobalScopes()->findOrFail($tenantId);
        $branches = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->orderBy('name')->get();
        $sub = TenantSubscription::where('tenant_id', $tenant->id)->latest('id')->first();

        $memberships = TenantMembership::where('tenant_id', $tenant->id)
            ->with(['user:id,first_name,last_name,email_ciphertext,status,role,is_platform_operator', 'user.externalIdentities'])
            ->get();

        $branchRows = $branches->map(function (Branch $b) use ($tenant) {
            $patientCount = Appointment::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('branch_id', $b->id)->distinct('patient_id')->count('patient_id');
            $assignedStaff = BranchMembership::where('tenant_id', $tenant->id)->where('branch_id', $b->id)->where('status', 'active')->count();

            return [
                'id' => $b->id,
                'name' => $b->name,
                'slug' => $b->slug,
                'status' => $b->status,
                'phone' => $b->phone,
                'address' => $b->address,
                'assigned_staff_count' => $assignedStaff,
                'patient_count' => $patientCount,
                'created_at' => $b->created_at?->toIso8601String(),
            ];
        });

        $tickets = PlatformSupportTicket::where('tenant_id', $tenant->id)
            ->with(['createdByUser:id,first_name,last_name'])
            ->latest('created_at')
            ->limit(10)
            ->get()
            ->map(fn ($t) => [
                'id' => $t->id,
                'ticket_number' => $t->ticket_number,
                'subject' => $t->subject,
                'category' => $t->category,
                'priority' => $t->priority,
                'status' => $t->status,
                'created_by' => $t->createdByUser?->name,
                'created_at' => $t->created_at?->toIso8601String(),
            ]);

        return [
            'id' => $tenant->id,
            'name' => $tenant->name,
            'slug' => $tenant->slug,
            'status' => $tenant->status,
            'currency' => $tenant->currency,
            'timezone' => $tenant->timezone,
            'xoftware_org_id' => $tenant->xoftware_org_id,
            'subscription' => [
                'plan_code' => $sub?->plan_code ?? 'clinic-starter',
                'status' => $sub?->status?->value ?? ($sub?->status ?? 'none'),
                'expires_at' => $sub?->expires_at?->toIso8601String(),
                'entitlements' => $sub?->entitlements ?? [],
            ],
            'branches' => $branchRows,
            'workforce' => $memberships->map(function ($m) {
                $centralIdentity = $m->user?->externalIdentities?->firstWhere('issuer', 'xoftware_x');
                $isSuper = (bool) ($m->user?->is_platform_operator ?? false) || $m->user?->role === 'system';
                $isCentral = $centralIdentity !== null || $isSuper;

                return [
                    'id' => $m->id,
                    'user_id' => $m->user_id,
                    'name' => $m->user?->name,
                    'email' => $m->user?->email,
                    'role' => $m->role,
                    'staff_category' => $m->staff_category,
                    'status' => $m->status,
                    'is_central_identity' => $isCentral,
                    'central_subject' => $centralIdentity?->subject,
                    'identity_authority' => $isCentral ? 'xoftware_x' : 'local_legacy',
                    'joined_at' => $m->joined_at?->toIso8601String(),
                ];
            }),
            'support_tickets' => $tickets,
            'created_at' => $tenant->created_at?->toIso8601String(),
        ];
    }

    /**
     * Get operational summary for a specific branch.
     *
     * @return array<string, mixed>
     */
    public function getBranchDetail(int $tenantId, int $branchId): array
    {
        $tenant = Tenant::withoutGlobalScopes()->findOrFail($tenantId);
        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->findOrFail($branchId);

        $todayStart = CarbonImmutable::now($tenant->timezone)->startOfDay();
        $todayEnd = CarbonImmutable::now($tenant->timezone)->endOfDay();

        // High-level operational aggregates (Zero-PHI)
        $todayAppointmentsCount = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $branch->id)
            ->whereBetween('scheduled_start_at', [$todayStart, $todayEnd])
            ->count();

        $activeQueueCount = QueueTicket::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $branch->id)
            ->whereIn('status', ['waiting', 'pending', 'current', 'in_consultation'])
            ->count();

        $pendingFollowupsCount = ClinicalFollowUp::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $branch->id)
            ->whereIn('status', [ClinicalFollowUp::STATUS_SCHEDULED, ClinicalFollowUp::STATUS_CONTACTED])
            ->count();

        $assignedMembers = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $branch->id)
            ->with(['user:id,first_name,last_name,email_ciphertext'])
            ->get()
            ->map(fn ($bm) => [
                'user_id' => $bm->user_id,
                'name' => $bm->user?->name,
                'email' => $bm->user?->email,
                'role' => $bm->role,
                'status' => $bm->status,
            ]);

        return [
            'tenant' => [
                'id' => $tenant->id,
                'name' => $tenant->name,
            ],
            'branch' => [
                'id' => $branch->id,
                'name' => $branch->name,
                'slug' => $branch->slug,
                'status' => $branch->status,
                'address' => $branch->address,
                'phone' => $branch->phone,
                'created_at' => $branch->created_at?->toIso8601String(),
            ],
            'operational_summary' => [
                'today_appointments' => $todayAppointmentsCount,
                'active_queue_tickets' => $activeQueueCount,
                'pending_followups' => $pendingFollowupsCount,
                'total_assigned_staff' => $assignedMembers->count(),
            ],
            'assigned_staff' => $assignedMembers,
        ];
    }

    /**
     * Update clinic status (e.g. active, suspended)
     */
    public function updateClinicStatus(int $tenantId, string $status, User $actor): Tenant
    {
        $tenant = Tenant::withoutGlobalScopes()->findOrFail($tenantId);
        $tenant->update(['status' => $status]);

        SecurityAuditEvent::create([
            'tenant_id' => $tenant->id,
            'actor_type' => 'platform_operator',
            'actor_id' => $actor->id,
            'action' => 'platform.clinic.status_updated',
            'resource_type' => 'tenant',
            'resource_id' => (string) $tenant->id,
            'context' => [
                'tenant_name' => $tenant->name,
                'new_status' => $status,
            ],
            'occurred_at' => now(),
        ]);

        return $tenant;
    }
}
