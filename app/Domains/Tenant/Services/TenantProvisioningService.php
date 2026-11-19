<?php

declare(strict_types=1);

namespace App\Domains\Tenant\Services;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Models\Branch;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;

class TenantProvisioningService
{
    public function __construct(
        private readonly CentralEntitlementClient $entitlementClient
    ) {}

    /**
     * Idempotently provision or update a DENTRA clinic tenant and owner membership from verified Central claims.
     *
     * @param  array<string, mixed>  $assertionData
     * @return array{success: bool, tenant: Tenant, is_new: bool, membership: TenantMembership}
     */
    public function provisionFromCentralAssertion(
        string $organizationUuid,
        string $organizationName,
        User $ownerUser,
        array $assertionData
    ): array {
        if (empty($organizationUuid)) {
            throw new RuntimeException('ORGANIZATION_UUID_REQUIRED');
        }

        if (empty($assertionData['authorized'])) {
            throw new RuntimeException('UNAUTHORIZED_COMMERCIAL_ENTITLEMENT: Central assertion indicates organization is not authorized for clinic provisioning.');
        }

        return DB::transaction(function () use ($organizationUuid, $organizationName, $ownerUser, $assertionData): array {
            $isNew = false;
            $tenant = Tenant::where('xoftware_org_id', $organizationUuid)->first();

            if (! $tenant) {
                // Generate unique URL slug
                $baseSlug = Str::slug($organizationName);
                if (empty($baseSlug)) {
                    $baseSlug = 'clinic-' . substr($organizationUuid, 0, 8);
                }

                $slug = $baseSlug;
                $counter = 1;
                while (Tenant::where('slug', $slug)->exists()) {
                    $slug = "{$baseSlug}-{$counter}";
                    $counter++;
                }

                $tenant = Tenant::create([
                    'name' => $organizationName,
                    'slug' => $slug,
                    'status' => 'active',
                    'timezone' => 'Asia/Manila',
                    'currency' => 'PHP',
                    'default_clinical_chart' => 'split',
                    'operations_mode' => 'team_based',
                    'xoftware_org_id' => $organizationUuid,
                ]);

                $isNew = true;
                Log::info("TenantProvisioningService: Created new DENTRA tenant #{$tenant->id} [{$tenant->slug}] for org {$organizationUuid}");
            } else {
                // Tenant already exists: update name/status if active
                if ($tenant->status === 'closed') {
                    $tenant->status = 'active';
                    $tenant->save();
                }
            }

            // Provision or update TenantSubscription
            $planCode = (string) ($assertionData['plan_code'] ?? 'clinic-pro');
            $validUntil = ! empty($assertionData['valid_until']) ? Carbon::parse($assertionData['valid_until']) : null;
            $subUuid = (string) ($assertionData['subscription_uuid'] ?? Str::uuid());
            $entitlements = (array) ($assertionData['entitlements'] ?? []);

            // Normalize status to SubscriptionState
            $commStatus = (string) ($assertionData['commercial_status'] ?? 'active');
            $subState = match (strtolower($commStatus)) {
                'active' => SubscriptionState::ACTIVE,
                'trial' => SubscriptionState::TRIAL,
                'past_due' => SubscriptionState::GRACE_PERIOD,
                'suspended' => SubscriptionState::SUSPENDED,
                'expired' => SubscriptionState::EXPIRED,
                'canceled', 'cancelled' => SubscriptionState::CANCELLED,
                default => SubscriptionState::ACTIVE,
            };

            $subscription = TenantSubscription::where('tenant_id', $tenant->id)->first();
            if ($subscription) {
                $subscription->update([
                    'status' => $subState,
                    'plan_code' => $planCode,
                    'expires_at' => $validUntil,
                    'external_subscription_id' => $subUuid ?: $subscription->external_subscription_id,
                    'entitlements' => $entitlements ?: $subscription->entitlements,
                    'last_synced_at' => now(),
                ]);
            } else {
                $subscription = TenantSubscription::create([
                    'tenant_id' => $tenant->id,
                    'status' => $subState,
                    'plan_code' => $planCode,
                    'subscription_version' => 1,
                    'external_subscription_id' => $subUuid,
                    'effective_from' => now(),
                    'expires_at' => $validUntil ?? now()->addYear(),
                    'entitlements' => $entitlements,
                    'last_synced_at' => now(),
                ]);
            }

            // Provision or update Owner TenantMembership
            $membership = TenantMembership::where('tenant_id', $tenant->id)
                ->where('user_id', $ownerUser->id)
                ->first();

            if ($membership) {
                if ($membership->status !== 'active') {
                    $membership->status = 'active';
                }
                if ($membership->role !== 'org_owner') {
                    $membership->role = 'org_owner';
                }
                $membership->save();
            } else {
                $membership = TenantMembership::create([
                    'tenant_id' => $tenant->id,
                    'user_id' => $ownerUser->id,
                    'role' => 'org_owner',
                    'staff_category' => 'clinic_owner',
                    'operational_preset' => 'clinic_owner',
                    'status' => 'active',
                    'joined_at' => now(),
                ]);
            }

            // Ensure local user has tenant-admin role (without conferring platform operator privileges)
            if (! $ownerUser->is_platform_operator && $ownerUser->role !== 'system') {
                $ownerUser->role = 'admin';
                $ownerUser->save();
            }

            // Record security audit event via SecurityAuditService (no raw owner email PII)
            app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
                actorType: 'platform_integration',
                actorId: (int) $ownerUser->id,
                action: $isNew ? 'tenant.central_provisioning_bootstrap' : 'tenant.central_provisioning_reconciled',
                tenantId: (int) $tenant->id,
                resourceType: 'tenant',
                resourceId: (string) $tenant->id,
                context: [
                    'organization_uuid' => $organizationUuid,
                    'organization_name' => $organizationName,
                    'plan_code' => $planCode,
                    'subscription_status' => $subState->value,
                    'is_legacy' => $assertionData['is_legacy'] ?? false,
                    'owner_user_id' => $ownerUser->id,
                    'owner_email_masked' => \App\Domains\Notification\Services\TransactionalEmailService::maskEmail($ownerUser->email),
                    'is_new_tenant' => $isNew,
                ]
            );

            return [
                'success' => true,
                'tenant' => $tenant,
                'is_new' => $isNew,
                'membership' => $membership,
            ];
        });
    }

    /**
     * Reconcile an existing Central organization by querying Central entitlement assertion and bootstrapping DENTRA clinic.
     *
     * @return array{
     *     organization_uuid: string,
     *     status: string,
     *     tenant_id: ?int,
     *     tenant_name: ?string,
     *     is_new: bool,
     *     plan_code: ?string,
     *     owner_id: ?int,
     *     owner_email: ?string,
     *     message: string
     * }
     */
    public function reconcileOrganization(
        string $organizationUuid,
        bool $dryRun = false,
        ?string $ownerSub = null,
        ?string $ownerEmail = null,
        ?string $orgNameOverride = null
    ): array {
        $assertion = $this->entitlementClient->assertEntitlements($organizationUuid, bypassCache: true);

        if (! $assertion['authorized']) {
            return [
                'organization_uuid' => $organizationUuid,
                'status' => 'unauthorized',
                'tenant_id' => null,
                'tenant_name' => null,
                'is_new' => false,
                'plan_code' => null,
                'owner_id' => null,
                'owner_email' => null,
                'message' => 'Central reported organization is not authorized: ' . ($assertion['reason'] ?? 'Access denied'),
            ];
        }

        // Locate owner user in DENTRA by external identity or central backchannel
        // First check external identities mapped to central users
        $existingTenant = Tenant::where('xoftware_org_id', $organizationUuid)->first();

        // Search for user in DENTRA whose external identity sub belongs to this organization
        // Or user whose email matches Central organization billing/owner email
        $ownerUser = null;
        if ($existingTenant) {
            $ownerMembership = TenantMembership::where('tenant_id', $existingTenant->id)
                ->whereIn('role', ['org_owner', 'admin'])
                ->first();
            if ($ownerMembership) {
                $ownerUser = User::find($ownerMembership->user_id);
            }
        }

        // If explicit Central subject or email provided via CLI reconciliation, resolve by immutable sub first
        if (! $ownerUser && $ownerSub) {
            $ext = DB::table('external_identities')
                ->where('issuer', 'xoftware_x')
                ->where('subject', $ownerSub)
                ->first();
            if ($ext) {
                $ownerUser = User::withoutGlobalScopes()->find($ext->user_id);
            }
        }

        if (! $ownerUser && $ownerEmail) {
            $ownerUser = User::withoutGlobalScopes()
                ->where('email_blind_index', User::generateEmailBlindIndex($ownerEmail))
                ->first();
        }

        // If not found from membership, query Central for the organization owner
        if (! $ownerUser) {
            $ownerUser = $this->resolveOwnerUserForOrganization($organizationUuid);
        }

        if (! $ownerUser) {
            return [
                'organization_uuid' => $organizationUuid,
                'status' => 'missing_owner',
                'tenant_id' => $existingTenant?->id,
                'tenant_name' => $existingTenant?->name,
                'is_new' => false,
                'plan_code' => $assertion['plan_code'],
                'owner_id' => null,
                'owner_email' => null,
                'message' => 'Could not resolve authoritative organization owner in DENTRA. Owner must log in via Central SSO first to link identity.',
            ];
        }

        $orgName = $orgNameOverride ?: ($existingTenant?->name ?? 'Clinic ' . substr($organizationUuid, 0, 8));

        if ($dryRun) {
            return [
                'organization_uuid' => $organizationUuid,
                'status' => 'dry_run_ready',
                'tenant_id' => $existingTenant?->id,
                'tenant_name' => $orgName,
                'is_new' => $existingTenant === null,
                'plan_code' => $assertion['plan_code'],
                'owner_id' => $ownerUser->id,
                'owner_email' => $ownerUser->email,
                'message' => 'Dry run: Organization is entitled. Ready to ' . ($existingTenant ? 'reconcile' : 'provision') . ' clinic.',
            ];
        }

        $result = $this->provisionFromCentralAssertion(
            organizationUuid: $organizationUuid,
            organizationName: $orgName,
            ownerUser: $ownerUser,
            assertionData: $assertion
        );

        return [
            'organization_uuid' => $organizationUuid,
            'status' => 'reconciled',
            'tenant_id' => $result['tenant']->id,
            'tenant_name' => $result['tenant']->name,
            'is_new' => $result['is_new'],
            'plan_code' => $assertion['plan_code'],
            'owner_id' => $ownerUser->id,
            'owner_email' => $ownerUser->email,
            'message' => $result['is_new'] ? 'Successfully provisioned new clinic tenant and linked owner.' : 'Successfully reconciled existing clinic tenant and updated subscription.',
        ];
    }

    /**
     * Resolve owner user in DENTRA from Central organization metadata.
     */
    private function resolveOwnerUserForOrganization(string $organizationUuid): ?User
    {
        // Check users who authenticated via external identity
        $extIdentities = DB::table('external_identities')
            ->where('issuer', 'xoftware_x')
            ->get();

        foreach ($extIdentities as $ext) {
            $user = User::withoutGlobalScopes()->find($ext->user_id);
            if (! $user) {
                continue;
            }

            // Check if claims projection includes this organization as owner
            $claims = json_decode((string) ($ext->claims ?? '{}'), true);
            $orgs = $claims['organizations'] ?? [];
            if (is_array($orgs)) {
                foreach ($orgs as $org) {
                    if (($org['uuid'] ?? '') === $organizationUuid && in_array($org['role'] ?? '', ['owner', 'org_owner'], true)) {
                        return $user;
                    }
                }
            }
        }

        return null;
    }
}

