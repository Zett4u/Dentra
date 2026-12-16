<?php

namespace App\Domains\Subscription\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\CustomRole;
use App\Models\Patient;
use App\Models\PatientPortalDelegation;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class CapabilityResolverService implements CapabilityResolver
{
    /**
     * Request-scoped standing snapshots keyed by spl_object_id(request()) on read-only HTTP requests.
     * Flushed immediately on invalidateUser/invalidateTenant/clearCache and never shared across requests.
     *
     * @var array<string, array<string, mixed>>
     */
    private array $requestSnapshots = [];

    public function __construct(
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    /**
     * Define which capabilities require operational write access.
     */
    protected const WRITE_CAPABILITIES = [
        'patients.create',
        'patients.edit',
        'patients.archive',
        'patients.restore',
        'patients.link_user',
        'patients.unlink_user',
        'households.manage',
        'portal_delegations.grant',
        'portal_delegations.revoke',
        'appointments.create',
        'appointments.reschedule',
        'appointments.manage_status',
        'appointments.cancel',
        'appointments.create_portal',
        'queue.manage',
        'visits.open',
        'visits.complete',
        'clinical_records.write',
        'clinical_records.sign',
        'clinical_notes.write',
        'odontogram.write',
        'xrays.upload',
        'treatment_plans.create',
        'treatment_plans.approve',
        'billing.write',
        'billing.process_payment',
        'billing.void_invoice',
        'services.manage',
        'settings.manage',
        'users.manage',
        'branches.manage',
        'reminders.manage',
        'reminders.email',
        'reminders.sms',
        'reminders.messenger',
    ];

    /**
     * Clinical workflow & professional capabilities.
     */
    public const CLINICAL_WORKFLOW_CAPABILITIES = [
        'clinical_records.read',
        'clinical_records.write',
        'clinical_notes.read',
        'clinical_notes.write',
        'odontogram.read',
        'odontogram.write',
        'xrays.view',
        'xrays.upload',
        'treatment_plans.create',
        'visits.open',
    ];

    /**
     * Capabilities representing regulated professional dental authority (signing, approving, completing clinical records).
     * Strictly requires an independently verified, unexpired, unrevoked PRC DentistProfile.
     */
    public const PROFESSIONAL_AUTHORITY_CAPABILITIES = [
        'clinical_records.sign',
        'treatment_plans.approve',
        'visits.complete',
    ];

    public const CLINICAL_CAPABILITIES = [
        'clinical_records.read',
        'clinical_records.write',
        'clinical_records.sign',
        'clinical_notes.read',
        'clinical_notes.write',
        'odontogram.read',
        'odontogram.write',
        'xrays.view',
        'xrays.upload',
        'treatment_plans.create',
        'treatment_plans.approve',
        'visits.open',
        'visits.complete',
    ];

    /**
     * Operational capabilities that Clinic Owners / Administrators may delegate or restrict
     * for non-patient workforce members (never includes clinical signing/prescribing, invoice voiding, or tenant ownership).
     */
    public const DELEGABLE_CAPABILITIES = [
        'patients.view',
        'patients.list',
        'patients.create',
        'patients.edit',
        'households.view',
        'households.manage',
        'appointments.view',
        'appointments.create',
        'appointments.reschedule',
        'appointments.manage_status',
        'appointments.cancel',
        'queue.view',
        'queue.manage',
        'billing.view',
        'billing.write',
        'billing.process_payment',
        'reports.view',
        'reminders.view',
        'reminders.manage',
        'reminders.email',
        'reminders.sms',
        'reminders.messenger',
        'services.manage',
    ];

    /**
     * Granular capabilities assignable through an Owner-managed Custom Checklist Role.
     * Combines non-governance operational capabilities and non-signing clinical workflow preparation.
     * Never includes Owner governance or regulated professional authority.
     */
    public const CUSTOM_ROLE_DELEGABLE_CAPABILITIES = [
        ...self::DELEGABLE_CAPABILITIES,
        ...self::CLINICAL_WORKFLOW_CAPABILITIES,
    ];

    /**
     * Single backend source of truth for grouped checklist permissions exposed to the Role Builder & Workforce UI.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function groupedChecklistCatalog(): array
    {
        return [
            [
                'id' => 'patients',
                'label' => 'Patients & Households',
                'clinical_workflow' => false,
                'capabilities' => [
                    ['key' => 'patients.view', 'label' => 'View Patient Profiles'],
                    ['key' => 'patients.list', 'label' => 'List & Search Patients'],
                    ['key' => 'patients.create', 'label' => 'Create Patients'],
                    ['key' => 'patients.edit', 'label' => 'Edit Patient Profiles'],
                    ['key' => 'households.view', 'label' => 'View Households'],
                    ['key' => 'households.manage', 'label' => 'Manage Households'],
                ],
            ],
            [
                'id' => 'scheduling',
                'label' => 'Appointments & Queue',
                'clinical_workflow' => false,
                'capabilities' => [
                    ['key' => 'appointments.view', 'label' => 'View Appointments'],
                    ['key' => 'appointments.create', 'label' => 'Book Appointments'],
                    ['key' => 'appointments.reschedule', 'label' => 'Reschedule Appointments'],
                    ['key' => 'appointments.manage_status', 'label' => 'Manage Appointment Status'],
                    ['key' => 'appointments.cancel', 'label' => 'Cancel Appointments'],
                    ['key' => 'queue.view', 'label' => 'View Clinic Queue'],
                    ['key' => 'queue.manage', 'label' => 'Manage Clinic Queue'],
                ],
            ],
            [
                'id' => 'clinical_prep',
                'label' => 'Clinical Workflow Preparation (Non-Signing)',
                'clinical_workflow' => true,
                'capabilities' => [
                    ['key' => 'visits.open', 'label' => 'Open & Stage Visits', 'custom_role_only' => true],
                    ['key' => 'clinical_records.read', 'label' => 'View Clinical Records', 'custom_role_only' => true],
                    ['key' => 'clinical_records.write', 'label' => 'Prepare Clinical Records', 'custom_role_only' => true],
                    ['key' => 'clinical_notes.read', 'label' => 'View Clinical Notes', 'custom_role_only' => true],
                    ['key' => 'clinical_notes.write', 'label' => 'Draft Clinical Notes', 'custom_role_only' => true],
                    ['key' => 'odontogram.read', 'label' => 'View Odontogram', 'custom_role_only' => true],
                    ['key' => 'odontogram.write', 'label' => 'Chart Odontogram Drafts', 'custom_role_only' => true],
                    ['key' => 'xrays.view', 'label' => 'View Clinical X-Rays & Attachments', 'custom_role_only' => true],
                    ['key' => 'xrays.upload', 'label' => 'Upload Clinical X-Rays & Attachments', 'custom_role_only' => true],
                    ['key' => 'treatment_plans.create', 'label' => 'Prepare Draft Treatment Plans', 'custom_role_only' => true],
                ],
            ],
            [
                'id' => 'billing',
                'label' => 'Billing & Services',
                'clinical_workflow' => false,
                'capabilities' => [
                    ['key' => 'billing.view', 'label' => 'View Invoices & Balances'],
                    ['key' => 'billing.write', 'label' => 'Create & Edit Invoices'],
                    ['key' => 'billing.process_payment', 'label' => 'Process Payments'],
                    ['key' => 'services.manage', 'label' => 'Manage Service Catalog'],
                ],
            ],
            [
                'id' => 'followups_reports',
                'label' => 'Follow-Ups & Reports',
                'clinical_workflow' => false,
                'capabilities' => [
                    ['key' => 'reminders.view', 'label' => 'View Follow-Up Reminders'],
                    ['key' => 'reminders.manage', 'label' => 'Manage Follow-Up Reminders'],
                    ['key' => 'reminders.email', 'label' => 'Send Email Reminders'],
                    ['key' => 'reminders.sms', 'label' => 'Send SMS Reminders'],
                    ['key' => 'reminders.messenger', 'label' => 'Send Messenger Reminders'],
                    ['key' => 'reports.view', 'label' => 'View Clinic Reports'],
                ],
            ],
        ];
    }

    /**
     * Governance & regulated professional capabilities that Custom Roles can NEVER grant.
     *
     * @return array<int, array<string, string>>
     */
    public static function protectedCapabilitiesCatalog(): array
    {
        return [
            ['key' => 'users.manage', 'label' => 'Manage Workforce & Roles', 'category' => 'owner_governance'],
            ['key' => 'branches.manage', 'label' => 'Manage Clinic Branches', 'category' => 'owner_governance'],
            ['key' => 'settings.manage', 'label' => 'Manage Clinic Settings', 'category' => 'owner_governance'],
            ['key' => 'billing.void_invoice', 'label' => 'Void Invoices', 'category' => 'owner_governance'],
            ['key' => 'data.export', 'label' => 'Export Clinic Data', 'category' => 'owner_governance'],
            ['key' => 'patients.link_user', 'label' => 'Link Patient Portal Accounts', 'category' => 'owner_governance'],
            ['key' => 'patients.unlink_user', 'label' => 'Unlink Patient Portal Accounts', 'category' => 'owner_governance'],
            ['key' => 'patients.archive', 'label' => 'Archive Patient Records', 'category' => 'owner_governance'],
            ['key' => 'patients.restore', 'label' => 'Restore Archived Patient Records', 'category' => 'owner_governance'],
            ['key' => 'portal_delegations.grant', 'label' => 'Grant Portal Delegations', 'category' => 'owner_governance'],
            ['key' => 'portal_delegations.revoke', 'label' => 'Revoke Portal Delegations', 'category' => 'owner_governance'],
            ['key' => 'clinical_records.sign', 'label' => 'Sign Clinical Records', 'category' => 'professional_authority'],
            ['key' => 'treatment_plans.approve', 'label' => 'Approve Treatment Plans', 'category' => 'professional_authority'],
            ['key' => 'visits.complete', 'label' => 'Complete & Sign Off Visits', 'category' => 'professional_authority'],
            ['key' => 'can_prescribe', 'label' => 'Issue & Sign Prescriptions (PRC)', 'category' => 'professional_authority'],
        ];
    }

    /**
     * Operational Presets for Flexible Clinic Operations Modes (Solo Practice vs Team-Based vs Custom).
     */
    public const PRESET_SOLO_PRACTICE_ALL_IN_ONE = 'all_in_one';

    public const PRESET_DOCTOR_ONLY = 'doctor_only';

    public const PRESET_RECEPTION_ONLY = 'reception_only';

    public const PRESET_CUSTOM = 'custom';

    /**
     * Operational & clinical workflow capabilities delegable to an All-in-One account (Doctor or Clinic Owner/Admin).
     * Never grants Owner governance (users.manage, branches.manage, settings.manage, billing.void_invoice, data.export)
     * or professional signing/prescribing authority (clinical_records.sign, visits.complete, treatment_plans.approve).
     */
    public const ALL_IN_ONE_CAPABILITIES = [
        'queue.view',
        'queue.manage',
        'patients.view',
        'patients.list',
        'patients.create',
        'patients.edit',
        'appointments.view',
        'appointments.create',
        'appointments.reschedule',
        'appointments.manage_status',
        'appointments.cancel',
        'reminders.view',
        'reminders.manage',
        'reminders.email',
        'reminders.sms',
        'billing.view',
        'billing.write',
        'billing.process_payment',
        'reports.view',
        'services.manage',
        'visits.open',
        'clinical_records.read',
        'clinical_records.write',
        'clinical_notes.read',
        'clinical_notes.write',
        'odontogram.read',
        'odontogram.write',
        'xrays.view',
        'xrays.upload',
        'treatment_plans.create',
    ];

    /**
     * Baseline role permission mappings per approved Gate 0 / Gate 2 / S1-03 matrix.
     */
    protected const ROLE_PERMISSIONS = [
        'view_own_profile' => ['patient', 'staff', 'doctor', 'admin', 'org_owner'],
        'patients.view' => ['staff', 'doctor', 'admin', 'org_owner', 'patient'],
        'patients.list' => ['staff', 'doctor', 'admin', 'org_owner'],
        'patients.create' => ['staff', 'doctor', 'admin', 'org_owner'],
        'patients.edit' => ['staff', 'doctor', 'admin', 'org_owner', 'patient'],
        'patients.archive' => ['admin', 'org_owner'],
        'patients.restore' => ['admin', 'org_owner'],
        'patients.link_user' => ['admin', 'org_owner'],
        'patients.unlink_user' => ['admin', 'org_owner'],
        'households.view' => ['staff', 'doctor', 'admin', 'org_owner', 'patient'],
        'households.manage' => ['staff', 'admin', 'org_owner'],
        'portal_delegations.grant' => ['admin', 'org_owner'],
        'portal_delegations.revoke' => ['admin', 'org_owner'],
        'appointments.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'appointments.view_own' => ['patient'],
        'appointments.create_portal' => ['patient'],
        'appointments.create' => ['staff', 'doctor', 'admin', 'org_owner'],
        // S1-07.1C development default mirrors create; clinic policy for who may reschedule is PENDING.
        'appointments.reschedule' => ['staff', 'doctor', 'admin', 'org_owner'],
        'appointments.manage_status' => ['staff', 'doctor', 'admin', 'org_owner'],
        'appointments.cancel' => ['staff', 'doctor', 'admin', 'org_owner'],
        'queue.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'queue.manage' => ['staff', 'admin', 'org_owner'],
        'visits.open' => ['doctor'],
        'visits.complete' => ['doctor'],
        'clinical_records.write' => ['doctor'],
        'clinical_records.sign' => ['doctor'],
        'clinical_records.read' => ['doctor'],
        'clinical_records.read_limited' => ['staff'],
        'clinical_records.read_own' => ['patient'],
        'clinical_notes.read' => ['doctor'],
        'clinical_notes.write' => ['doctor'],
        'odontogram.read' => ['doctor'],
        'odontogram.write' => ['doctor'],
        'xrays.view' => ['doctor'],
        'xrays.upload' => ['doctor'],
        'treatment_plans.create' => ['doctor'],
        'treatment_plans.approve' => ['doctor'],
        'billing.write' => ['staff', 'admin', 'org_owner'],
        'billing.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'billing.view_own' => ['patient'],
        'billing.process_payment' => ['staff', 'admin', 'org_owner'],
        'billing.void_invoice' => ['admin', 'org_owner'],
        'services.manage' => ['admin', 'org_owner'],
        'settings.manage' => ['admin', 'org_owner'],
        'reports.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'users.manage' => ['admin', 'org_owner'],
        'branches.manage' => ['org_owner'],
        'data.export' => ['admin', 'org_owner'],
        'reminders.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'reminders.manage' => ['staff', 'admin', 'org_owner'],
        'reminders.sms' => ['staff', 'admin', 'org_owner'],
        'reminders.email' => ['staff', 'admin', 'org_owner'],
        'reminders.messenger' => ['staff', 'admin', 'org_owner'],
        'notifications.view' => ['patient', 'staff', 'doctor', 'admin', 'org_owner'],
    ];

    public function can(
        User $user,
        string $capability,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null,
        mixed $resource = null
    ): bool {
        // --- Factor 1: Fast local identity & operator guard ---
        if ($user->status !== 'active') {
            return false;
        }

        // Platform administrator (system) is strictly segregated to operator plane.
        // Zero access to clinical records, notes, odontograms, x-rays, or patient profiles.
        if ($user->role === 'system') {
            if (
                str_starts_with($capability, 'clinical_') ||
                str_starts_with($capability, 'clinical_notes.') ||
                str_starts_with($capability, 'odontogram.') ||
                str_starts_with($capability, 'xrays.') ||
                str_starts_with($capability, 'treatment_plans.') ||
                str_starts_with($capability, 'visits.') ||
                str_starts_with($capability, 'patients.') ||
                str_starts_with($capability, 'patient_portal.') ||
                str_starts_with($capability, 'appointments.') ||
                str_starts_with($capability, 'households.')
            ) {
                return false;
            }
        }

        $tenantCtx = $tenantContext ?? TenantContext::current();
        if ($tenantCtx === null) {
            return false;
        }

        $branchCtx = $branchContext ?? BranchContext::current();
        $snapshot = $this->getStandingSnapshot($user, $tenantCtx, $branchCtx);

        return $this->evaluateCanWithSnapshot($user, $capability, $tenantCtx, $branchCtx, $resource, $snapshot);
    }

    /**
     * Evaluate a single capability against a caller-supplied preloaded standing snapshot
     * (used by NotificationRecipientResolver to prevent N+1 queries during fanout).
     *
     * @param  array<string, mixed>  $snapshot
     */
    public function evaluateWithPreloadedSnapshot(
        User $user,
        string $capability,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx,
        mixed $resource,
        array $snapshot
    ): bool {
        return $this->evaluateCanWithSnapshot($user, $capability, $tenantCtx, $branchCtx, $resource, $snapshot);
    }

    /**
     * Evaluate a single capability against a pre-loaded live standing snapshot (PERF-01).
     *
     * @param  array<string, mixed>  $snapshot
     */
    protected function evaluateCanWithSnapshot(
        User $user,
        string $capability,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx,
        mixed $resource,
        array $snapshot
    ): bool {
        // --- Factor 1: Identity & Operator Check ---
        if ($user->status !== 'active') {
            return false;
        }

        if ($user->exists) {
            $dbUser = $snapshot['db_user'];
            if ($dbUser === null || $dbUser->status !== 'active' || $dbUser->deleted_at !== null) {
                return false;
            }
        }

        if ($user->role === 'system') {
            if (
                str_starts_with($capability, 'clinical_') ||
                str_starts_with($capability, 'clinical_notes.') ||
                str_starts_with($capability, 'odontogram.') ||
                str_starts_with($capability, 'xrays.') ||
                str_starts_with($capability, 'treatment_plans.') ||
                str_starts_with($capability, 'visits.') ||
                str_starts_with($capability, 'patients.') ||
                str_starts_with($capability, 'patient_portal.') ||
                str_starts_with($capability, 'appointments.') ||
                str_starts_with($capability, 'households.')
            ) {
                return false;
            }
        }

        // --- Factor 2: Tenant Membership ---
        $dbTenantStatus = $snapshot['db_tenant_status'];

        if ($tenantCtx->getStatus() === 'closed' || $dbTenantStatus === 'closed') {
            return false;
        }

        if (($tenantCtx->getStatus() === 'suspended' || $dbTenantStatus === 'suspended') && $capability !== 'data.export') {
            return false;
        }

        // Verify active tenant membership directly from local database if memberships exist for this user
        $membership = $snapshot['active_membership'];
        if ($snapshot['has_any_membership']) {
            if ($membership === null) {
                return false;
            }
            $userRole = $membership->role;
        } else {
            $userRole = $tenantCtx->getRole();
        }

        if (empty($userRole)) {
            return false;
        }

        // Patient portal identity (L5) is strictly segregated from staff/doctor/admin standing (L2)
        if ($user->role === 'patient' && $userRole !== 'patient') {
            return false;
        }

        // --- Factor 3: Conditional Branch Context ---
        $tenantTracksBranches = $snapshot['tenant_tracks_branches'];
        $branchMembership = $snapshot['branch_membership'];

        if ($branchCtx !== null) {
            if ($branchCtx->getTenantId() !== $tenantCtx->getTenantId()) {
                return false; // Cross-tenant branch mismatch
            }

            // Organization admin branch bypass can never grant or bypass branch checks for clinical capabilities,
            // EXCEPT when the clinic is in Solo Practice mode where an authorized Clinic Administrator has an operational override.
            $tenantOperationsMode = $snapshot['tenant_ops_mode'] ?: 'team_based';
            $branchOperationsMode = $snapshot['branch_ops_mode'] ?: 'inherited';
            $effectiveMode = ($branchOperationsMode !== 'inherited' && ! empty($branchOperationsMode))
                ? $branchOperationsMode
                : $tenantOperationsMode;
            $isBypassAllowedWorkflow = ! in_array($capability, self::PROFESSIONAL_AUTHORITY_CAPABILITIES, true)
                && in_array($userRole, ['org_owner', 'admin', 'branch_admin'], true)
                && (
                    $effectiveMode === 'solo_practice'
                    || (($membership?->operational_preset ?? null) === self::PRESET_SOLO_PRACTICE_ALL_IN_ONE)
                );

            $isAdminBypass = $branchCtx->isOrgAdminBypass()
                && in_array($userRole, ['org_owner', 'admin', 'branch_admin'], true);

            if (in_array($capability, self::CLINICAL_CAPABILITIES, true) && $isAdminBypass && ! $isBypassAllowedWorkflow) {
                return false;
            }

            $dbBranchStatus = $snapshot['db_branch_status'];

            if (! $isAdminBypass && ($branchCtx->getStatus() !== 'active' || ($dbBranchStatus !== null && $dbBranchStatus !== 'active'))) {
                return false;
            }

            // Doctor and Staff must hold active branch membership in this branch if branch memberships are tracked for this tenant
            if (in_array($userRole, ['doctor', 'staff'], true) && ! $isAdminBypass) {
                if ($tenantTracksBranches && $branchMembership === null) {
                    return false;
                }
            }
        } elseif (in_array($userRole, ['doctor', 'staff'], true) && $tenantTracksBranches) {
            // Unassigned staff/doctors with zero active branch memberships in a branch-tracked tenant fail closed
            if (! $snapshot['has_any_active_branch']) {
                return false;
            }
        }

        // Special Path: patient_portal.delegated_view (Section 6.1.1 - Formalized Capability Path)
        if ($capability === 'patient_portal.delegated_view') {
            return $this->resolveDelegatedView($user, $tenantCtx, $resource);
        }

        // --- Factor 4: Role / Permission & Delegated Capability Overrides ---
        $effectiveLookupRole = $userRole === 'branch_admin' ? 'admin' : $userRole;
        if ($capability === 'branches.manage' && $userRole === 'branch_admin') {
            $effectiveLookupRole = 'branch_admin';
        }

        $allowedRoles = self::ROLE_PERMISSIONS[$capability] ?? [];
        $hasRolePermission = in_array($effectiveLookupRole, $allowedRoles, true);

        $tenantOperationsMode = $snapshot['tenant_ops_mode'] ?: 'team_based';
        $branchOperationsMode = $snapshot['branch_ops_mode'] ?: 'inherited';

        $effectiveMode = ($branchOperationsMode !== 'inherited' && ! empty($branchOperationsMode))
            ? $branchOperationsMode
            : $tenantOperationsMode;

        // Resolve effective operational preset:
        // Priority: branch_membership -> tenant_membership -> clinic operations_mode fallback
        // Resolve effective operational preset independently of doctor-only role restrictions
        $effectivePreset = null;
        if ($branchMembership && ! empty($branchMembership->operational_preset)) {
            $effectivePreset = $branchMembership->operational_preset;
        } elseif ($membership && ! empty($membership->operational_preset)) {
            $effectivePreset = $membership->operational_preset;
        } elseif ($effectiveMode === 'solo_practice' && in_array($userRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
            $effectivePreset = self::PRESET_SOLO_PRACTICE_ALL_IN_ONE;
        } elseif ($userRole === 'doctor') {
            $effectivePreset = self::PRESET_DOCTOR_ONLY;
        }

        $isProfessionallySanctioned = in_array(
            (string) ($snapshot['dentist_profile']?->verification_status ?? ''),
            ['suspended', 'revoked'],
            true
        );

        $hasAllInOneWorkflowEntitlement = ! $isProfessionallySanctioned
            && in_array($userRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)
            && (
                $effectivePreset === self::PRESET_SOLO_PRACTICE_ALL_IN_ONE
                || ($effectiveMode === 'solo_practice' && in_array($userRole, ['org_owner', 'admin', 'branch_admin'], true))
            );

        // Apply All-in-One operational & clinical preparation expansion (never grants Owner governance or professional signing)
        if ($hasAllInOneWorkflowEntitlement && in_array($capability, self::ALL_IN_ONE_CAPABILITIES, true)) {
            $hasRolePermission = true;
        }

        // Combined Verified Dentist + Owner/Admin: verified PRC standing grants full clinical + signing capabilities
        if ($snapshot['is_verified_dentist']
            && in_array($userRole, ['doctor', 'org_owner', 'admin', 'branch_admin'], true)
            && in_array($capability, self::CLINICAL_CAPABILITIES, true)) {
            $hasRolePermission = true;
        }

        // Doctor financial collection delegation from DentistProfile
        if ($userRole === 'doctor' && in_array($capability, ['billing.process_payment', 'billing.write'], true)) {
            $dentistProfile = $snapshot['dentist_profile'];
            if ($dentistProfile && $dentistProfile->can_collect_payments) {
                $hasRolePermission = true;
            }
        }

        // Dental assistant default restriction: cannot independently record billing writes unless explicitly delegated
        if ($userRole === 'staff' && ($membership?->staff_category === 'dental_assistant') && in_array($capability, ['billing.process_payment', 'billing.write'], true)) {
            $hasRolePermission = false;
        }

        // Apply active Custom Checklist Role (never grants Owner governance, All-in-One, or professional signing)
        /** @var CustomRole|null $customRole */
        $customRole = $snapshot['custom_role'] ?? null;
        $hasCustomRolePermission = ! $isProfessionallySanctioned
            && $customRole !== null
            && $customRole->isActive()
            && ! in_array($userRole, ['patient', 'guest'], true)
            && in_array($capability, self::CUSTOM_ROLE_DELEGABLE_CAPABILITIES, true)
            && $customRole->hasPermission($capability);

        if ($hasCustomRolePermission) {
            $hasRolePermission = true;
        }

        // Merge tenant overrides and branch overrides with strict explicit DENY precedence:
        // An explicit false (DENY) at either tenant or branch level can NEVER be bypassed by an ALLOW override.
        $tenantOverrides = is_array($membership?->capability_overrides) ? $membership->capability_overrides : [];
        $branchOverrides = is_array($branchMembership?->capability_overrides) ? $branchMembership->capability_overrides : [];
        $hasExplicitDeny = (($tenantOverrides[$capability] ?? null) === false)
            || (($branchOverrides[$capability] ?? null) === false);

        if ($hasExplicitDeny) {
            $hasRolePermission = false;
        } else {
            $explicitAllow = (($branchOverrides[$capability] ?? null) === true)
                || (($tenantOverrides[$capability] ?? null) === true);

            if (
                $explicitAllow
                && in_array($capability, self::DELEGABLE_CAPABILITIES, true)
                && ! in_array($userRole, ['patient', 'guest'], true)
            ) {
                $hasRolePermission = true;
            }
        }

        if (! $hasRolePermission) {
            return false;
        }

        // Clinical capabilities ALWAYS require a verified, active DentistProfile for regulated professional authority (Option A).
        // Non-signing clinical workflow preparation requires verified standing, All-in-One entitlement, or an active Custom Role granting that workflow permission.
        $hasCustomRoleClinicalWorkflow = $hasCustomRolePermission && in_array($capability, self::CLINICAL_WORKFLOW_CAPABILITIES, true);
        if (in_array($capability, self::CLINICAL_CAPABILITIES, true)) {
            if (in_array($capability, self::PROFESSIONAL_AUTHORITY_CAPABILITIES, true)) {
                if (! $snapshot['is_verified_dentist'] || ! in_array($userRole, ['doctor', 'org_owner', 'admin', 'branch_admin'], true)) {
                    return false;
                }
            } elseif (! $snapshot['is_verified_dentist'] && ! $hasAllInOneWorkflowEntitlement && ! $hasCustomRoleClinicalWorkflow) {
                return false;
            } elseif (! $hasCustomRoleClinicalWorkflow && ! in_array($userRole, ['doctor', 'org_owner', 'admin', 'branch_admin'], true)) {
                return false;
            }
        }

        // --- Factor 5: Resource Authorization ---
        if ($resource !== null) {
            if (! $this->authorizeResource($user, $capability, $resource, $tenantCtx, $branchCtx, $userRole)) {
                return false;
            }
        }

        // --- Factor 6 & 7: Entitlement & Subscription State ---
        $effectiveAccess = $snapshot['effective_access'];
        $subState = $effectiveAccess->getSubscriptionState();

        // Section 14, Item 16: patients.list in EXPIRED, SUSPENDED, or CANCELLED subscription state is BLOCKED
        if ($capability === 'patients.list' && ($subState === SubscriptionState::EXPIRED || $subState === SubscriptionState::CANCELLED || $subState === SubscriptionState::SUSPENDED)) {
            return false;
        }

        // Expired or cancelled: Block write operations
        if (in_array($capability, self::WRITE_CAPABILITIES, true)) {
            if (! $subState->allowsOperationalWrites()) {
                return false;
            }
        }

        // Data export is permitted for admins/owners when included in the plan (including expired Pro/Enterprise portability)
        if ($capability === 'data.export') {
            if (! $effectiveAccess->hasFeature('data_export')) {
                return false;
            }

            return $subState->allowsDataExport();
        }

        if ($capability === 'reports.view' && ! $effectiveAccess->hasFeature('reports')) {
            return false;
        }

        // Plan capability gating (Starter vs Pro / mixed list & associative entitlements via hasFeature)
        if (
            str_starts_with($capability, 'clinical_') ||
            str_starts_with($capability, 'clinical_notes.') ||
            str_starts_with($capability, 'odontogram.') ||
            str_starts_with($capability, 'xrays.') ||
            str_starts_with($capability, 'treatment_plans.') ||
            str_starts_with($capability, 'visits.')
        ) {
            if (! $effectiveAccess->hasFeature('emr')) {
                return false;
            }
        }

        if (str_starts_with($capability, 'billing.')) {
            if (! $effectiveAccess->hasFeature('clinic_billing') && ! $effectiveAccess->hasFeature('billing')) {
                return false;
            }
        }

        if (str_starts_with($capability, 'queue.')) {
            if (! $effectiveAccess->hasFeature('queue') && ! $effectiveAccess->hasFeature('emr')) {
                return false;
            }
        }

        return true;
    }

    public function invalidateUser(int $userId): void
    {
        $this->requestSnapshots = [];
        $this->incrementVersionKey("cap_u_ver:{$userId}");
    }

    public function invalidateTenant(int $tenantId): void
    {
        $this->requestSnapshots = [];
        $this->incrementVersionKey("cap_t_ver:{$tenantId}");
    }

    public function clearCache(): void
    {
        $this->requestSnapshots = [];

        // Bump only the capability global version key so unrelated tenants and subsystems keep their cache entries intact.
        $this->incrementVersionKey('cap_g_ver');
    }

    protected function incrementVersionKey(string $key): void
    {
        $this->incrementVersionKeyNow($key);

        try {
            if (DB::transactionLevel() > 0) {
                DB::afterCommit(function () use ($key): void {
                    $this->incrementVersionKeyNow($key);
                });
            }
        } catch (\Throwable) {
            // Ignore transaction hook registration failures when DB is unavailable
        }
    }

    protected function incrementVersionKeyNow(string $key): void
    {
        try {
            if (! Cache::add($key, 2, 86400 * 30)) {
                $newVal = Cache::increment($key);
                if ($newVal === false || ! is_numeric($newVal)) {
                    $current = (int) Cache::get($key, 1);
                    Cache::put($key, $current + 1, 86400 * 30);
                }
            }
        } catch (\Throwable) {
            // Cache outage is handled fail-closed on capability resolution
        }
    }

    public function resolveCapabilities(
        User $user,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null
    ): array {
        $tenantCtx = $tenantContext ?? TenantContext::current();
        if ($tenantCtx === null) {
            return [];
        }

        $branchCtx = $branchContext ?? BranchContext::current();
        $branchId = $branchCtx?->getBranchId() ?? 0;
        $tenantId = $tenantCtx->getTenantId();
        $userId = (int) $user->id;
        $snapshot = null;

        try {
            $gVer = (int) Cache::get('cap_g_ver', 1);
            $tVer = (int) Cache::get("cap_t_ver:{$tenantId}", 1);
            $uVer = (int) Cache::get("cap_u_ver:{$userId}", 1);
            $snapshot = $this->getStandingSnapshot($user, $tenantCtx, $branchCtx);
            $standingHash = $this->fingerprintFromSnapshot($user, $tenantCtx, $branchCtx, $snapshot);
            $cacheKey = "user_caps:t{$tenantId}_u{$userId}_b{$branchId}:gv{$gVer}_tv{$tVer}_uv{$uVer}_sf{$standingHash}";

            $capabilities = Cache::remember($cacheKey, 300, function () use ($user, $tenantCtx, $branchCtx, $snapshot) {
                $resolved = [];
                foreach (array_keys(self::ROLE_PERMISSIONS) as $capability) {
                    $resolved[$capability] = $this->evaluateCanWithSnapshot($user, $capability, $tenantCtx, $branchCtx, null, $snapshot);
                }

                return $resolved;
            });

            // Fail-closed defense-in-depth for professional clinical signing/finalization authority:
            // Verified PRC credentials are mandatory even for All-in-One / solo_practice accounts.
            if (! $snapshot['is_verified_dentist']) {
                foreach (self::PROFESSIONAL_AUTHORITY_CAPABILITIES as $authorityCap) {
                    $capabilities[$authorityCap] = false;
                }
            }

            return $capabilities;
        } catch (\Throwable) {
            // Fail-closed on cache outage: deny all high-risk clinical and operational write capabilities
            $snapshot ??= $this->getStandingSnapshot($user, $tenantCtx, $branchCtx);
            $capabilities = [];
            foreach (array_keys(self::ROLE_PERMISSIONS) as $capability) {
                if (
                    in_array($capability, self::CLINICAL_CAPABILITIES, true) ||
                    in_array($capability, self::WRITE_CAPABILITIES, true)
                ) {
                    $capabilities[$capability] = false;
                } else {
                    $capabilities[$capability] = $this->evaluateCanWithSnapshot($user, $capability, $tenantCtx, $branchCtx, null, $snapshot);
                }
            }

            return $capabilities;
        }
    }

    /**
     * Load live standing snapshot once per read-only HTTP request (keyed strictly by spl_object_id(request())),
     * or live per invocation for mutating HTTP requests and direct non-HTTP test calls (PERF-01).
     *
     * @return array<string, mixed>
     */
    protected function getStandingSnapshot(
        User $user,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): array {
        $req = app()->bound('request') ? request() : null;
        $canMemoize = $req !== null
            && $req->route() !== null
            && in_array($req->getMethod(), ['GET', 'HEAD'], true);

        if ($canMemoize) {
            $cacheKey = implode(':', [
                spl_object_id($req),
                (int) $user->id,
                (string) $user->status,
                (string) $user->role,
                $tenantCtx->getTenantId(),
                $tenantCtx->getStatus(),
                (string) $tenantCtx->getRole(),
                $branchCtx?->getTenantId() ?? 0,
                $branchCtx?->getBranchId() ?? 0,
                $branchCtx?->getStatus() ?? 'none',
                $branchCtx?->isOrgAdminBypass() ? '1' : '0',
                DB::transactionLevel(),
            ]);

            if (isset($this->requestSnapshots[$cacheKey])) {
                return $this->requestSnapshots[$cacheKey];
            }

            // Cap array size to guard long-lived workers against memory growth
            if (count($this->requestSnapshots) > 32) {
                $this->requestSnapshots = [];
            }

            return $this->requestSnapshots[$cacheKey] = $this->loadStandingSnapshot($user, $tenantCtx, $branchCtx);
        }

        return $this->loadStandingSnapshot($user, $tenantCtx, $branchCtx);
    }

    /**
     * Fetch all live DB standing records in one consolidated, duplicate-free pass.
     *
     * @return array<string, mixed>
     */
    protected function loadStandingSnapshot(
        User $user,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): array {
        $tenantId = $tenantCtx->getTenantId();
        $branchId = $branchCtx?->getBranchId() ?? 0;
        $userId = (int) $user->id;

        $dbUser = User::withoutGlobalScopes()
            ->whereKey($userId)
            ->first(['status', 'role', 'deleted_at']);

        $dbTenant = Tenant::withoutGlobalScopes()
            ->whereKey($tenantId)
            ->first(['status', 'operations_mode']);

        $activeMembership = $user->getActiveTenantMembership($tenantId);
        $hasAnyMembership = $activeMembership !== null
            || $user->getRequestActiveTenantMemberships()->isNotEmpty()
            || $user->tenantMemberships()->exists();

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        $dbBranch = null;
        $branchMembership = null;
        $hasAnyActiveBranch = false;

        if ($branchCtx !== null) {
            $dbBranch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereKey($branchId)
                ->first(['status', 'operations_mode']);
            $branchMembership = $user->getActiveBranchMembership($tenantId, $branchId);
        } elseif ($tenantTracksBranches) {
            $hasAnyActiveBranch = $user->getRequestActiveBranchMemberships($tenantId)->isNotEmpty();
        }

        $tenantOpsMode = $dbTenant?->operations_mode ?? 'team_based';
        $branchOpsMode = $dbBranch?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOpsMode !== 'inherited' && ! empty($branchOpsMode)) ? $branchOpsMode : $tenantOpsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        $dentistProfile = $user->getDentistProfile($tenantId);
        $userRole = $activeMembership?->role ?? $dbUser?->role;
        // Option A: Professional verification is strictly backed by an active, verified PRC DentistProfile (never by solo_practice or org_owner role)
        $isVerifiedDentist = $dentistProfile !== null && $dentistProfile->isVerified();
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);

        $customRole = null;
        if ($activeMembership !== null && $activeMembership->custom_role_id) {
            $customRole = CustomRole::where('tenant_id', $tenantId)
                ->where('id', (int) $activeMembership->custom_role_id)
                ->first(['id', 'tenant_id', 'name', 'slug', 'status', 'permissions']);
        }

        return [
            'db_user' => $dbUser,
            'db_tenant_status' => $dbTenant?->status,
            'tenant_ops_mode' => $dbTenant?->operations_mode ?? 'team_based',
            'active_membership' => $activeMembership,
            'has_any_membership' => $hasAnyMembership,
            'custom_role' => $customRole,
            'tenant_tracks_branches' => $tenantTracksBranches,
            'db_branch_status' => $dbBranch?->status,
            'branch_ops_mode' => $dbBranch?->operations_mode ?? 'inherited',
            'branch_membership' => $branchMembership,
            'has_any_active_branch' => $hasAnyActiveBranch,
            'dentist_profile' => $dentistProfile,
            'is_verified_dentist' => $isVerifiedDentist,
            'effective_access' => $effectiveAccess,
            'tx_level' => DB::transactionLevel(),
        ];
    }

    /**
     * Compute a lightweight authoritative standing fingerprint from live database state
     * and active transaction depth. Ensures query-builder bulk updates (which bypass Eloquent
     * model events) and rolled-back transactions never serve stale or uncommitted privileges.
     */
    protected function computeStandingFingerprint(
        User $user,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): string {
        $snapshot = $this->getStandingSnapshot($user, $tenantCtx, $branchCtx);

        return $this->fingerprintFromSnapshot($user, $tenantCtx, $branchCtx, $snapshot);
    }

    /**
     * @param  array<string, mixed>  $snapshot
     */
    protected function fingerprintFromSnapshot(
        User $user,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx,
        array $snapshot
    ): string {
        $branchId = $branchCtx?->getBranchId() ?? 0;
        $dbUser = $snapshot['db_user'];

        $userState = $dbUser
            ? sprintf('%s:%s:%s', $dbUser->status, $dbUser->role, $dbUser->deleted_at !== null ? 'del' : 'ok')
            : sprintf('mem:%s:%s', $user->status, $user->role);

        $tenantState = sprintf('%s:%s', $tenantCtx->getStatus(), (string) ($snapshot['db_tenant_status'] ?? ''));

        $activeMembership = $snapshot['active_membership'];
        $hasAnyMembership = (bool) $snapshot['has_any_membership'];
        $overridesHash = $activeMembership && ! empty($activeMembership->capability_overrides)
            ? substr(md5((string) json_encode($activeMembership->capability_overrides)), 0, 8)
            : 'noov';
        $membershipState = $activeMembership
            ? sprintf('m:%s:%s:%s:%s', $activeMembership->role, $activeMembership->status, (string) $activeMembership->staff_category, $overridesHash)
            : sprintf('nom:%d:%s', $hasAnyMembership ? 1 : 0, (string) $tenantCtx->getRole());

        $tenantTracksBranches = (bool) $snapshot['tenant_tracks_branches'];
        $bm = $snapshot['branch_membership'];
        if ($branchCtx !== null) {
            $branchState = sprintf(
                'b:%d:%d:%s:%s:%d:%s',
                $branchCtx->getTenantId(),
                $branchId,
                $branchCtx->getStatus(),
                (string) ($snapshot['db_branch_status'] ?? ''),
                $branchCtx->isOrgAdminBypass() ? 1 : 0,
                $bm ? ($bm->role.':'.$bm->status) : ($tenantTracksBranches ? 'none' : 'untracked')
            );
        } else {
            $hasAnyActiveBranch = (bool) $snapshot['has_any_active_branch'];
            $branchState = sprintf('nob:%d:%d', $tenantTracksBranches ? 1 : 0, $hasAnyActiveBranch ? 1 : 0);
        }

        $branchOverridesHash = ($bm && ! empty($bm->capability_overrides))
            ? substr(md5((string) json_encode($bm->capability_overrides)), 0, 8)
            : 'nobov';
        $branchPreset = $bm ? (string) $bm->operational_preset : 'nobp';
        $tenantPreset = $activeMembership ? (string) $activeMembership->operational_preset : 'notp';
        $tenantOpsMode = (string) ($snapshot['tenant_ops_mode'] ?? '');
        $branchOpsMode = ($branchCtx !== null)
            ? (string) ($snapshot['branch_ops_mode'] ?? '')
            : 'nobop';

        $dentistProfile = $snapshot['dentist_profile'];
        $isVerifiedDentist = $snapshot['is_verified_dentist'] ? 1 : 0;
        $canCollectPayments = ($dentistProfile && $dentistProfile->can_collect_payments) ? 1 : 0;
        $effectiveAccess = $snapshot['effective_access'];
        $subState = $effectiveAccess->getSubscriptionState()->value;
        $subPlanCode = $effectiveAccess->getPlanCode();
        $subEntitlementsHash = substr(md5((string) json_encode($effectiveAccess->getEntitlements())), 0, 8);
        $txLevel = (int) $snapshot['tx_level'];

        /** @var CustomRole|null $customRole */
        $customRole = $snapshot['custom_role'] ?? null;
        $customRoleState = $customRole
            ? sprintf('%d:%s:%s', (int) $customRole->id, (string) $customRole->status, substr(md5((string) json_encode($customRole->permissions ?? [])), 0, 8))
            : 'nocr';

        return substr(sha1(implode('|', [
            $userState,
            $tenantState,
            $membershipState,
            $branchState,
            "cr:{$customRoleState}",
            "presets:{$tenantPreset}:{$branchPreset}:{$tenantOpsMode}:{$branchOpsMode}:{$branchOverridesHash}",
            "dentist:{$isVerifiedDentist}:{$canCollectPayments}",
            "sub:{$subState}:{$subPlanCode}:{$subEntitlementsHash}",
            "tx:{$txLevel}",
        ])), 0, 16);
    }

    protected function authorizeResource(
        User $user,
        string $capability,
        mixed $resource,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null,
        ?string $verifiedRole = null
    ): bool {
        $effectiveRole = $verifiedRole ?? $tenantCtx->getRole();

        // Enforce tenant boundary on resource
        if (is_object($resource) && isset($resource->tenant_id)) {
            if ((int) $resource->tenant_id !== $tenantCtx->getTenantId()) {
                return false;
            }
        }

        // Check ownership for patient-scoped resources
        if (in_array($capability, ['clinical_records.read_own', 'appointments.view_own', 'billing.view_own'], true)) {
            if (is_object($resource)) {
                return isset($resource->user_id) && (int) $resource->user_id === (int) $user->id;
            }

            return false;
        }

        // Section 6.1: Patient self-access (patients.view and patients.edit for own record)
        if (in_array($capability, ['patients.view', 'patients.edit'], true)) {
            if ($effectiveRole === 'patient') {
                if (is_object($resource) && isset($resource->user_id)) {
                    return (int) $resource->user_id === (int) $user->id;
                }

                return false;
            }
        }

        // Branch-scoped patient record check for doctor/staff (use eager-loaded relation when available to prevent N+1)
        if ($resource instanceof Patient && in_array($effectiveRole, ['doctor', 'staff'], true)) {
            $tenantId = $tenantCtx->getTenantId();
            if ($resource->relationLoaded('branchAssignments')) {
                $tenantAssignments = $resource->getRelation('branchAssignments')
                    ->where('tenant_id', $tenantId);
                $patientHasBranches = $tenantAssignments->isNotEmpty();

                if ($patientHasBranches) {
                    if ($branchCtx !== null && ! $branchCtx->isOrgAdminBypass()) {
                        if (! $tenantAssignments->contains('branch_id', $branchCtx->getBranchId())) {
                            return false;
                        }
                    } else {
                        $assignedBranchIds = $tenantAssignments->pluck('branch_id')->all();
                        $hasMatchingMembership = $user->getRequestActiveBranchMemberships($tenantId)
                            ->whereIn('branch_id', $assignedBranchIds)
                            ->isNotEmpty();

                        if (! $hasMatchingMembership) {
                            return false;
                        }
                    }
                }
            } else {
                $patientHasBranches = $resource->branchAssignments()
                    ->withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->exists();

                if ($patientHasBranches) {
                    if ($branchCtx !== null && ! $branchCtx->isOrgAdminBypass()) {
                        $hasBranch = $resource->branchAssignments()
                            ->withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('branch_id', $branchCtx->getBranchId())
                            ->exists();
                        if (! $hasBranch) {
                            return false;
                        }
                    } else {
                        $assignedBranchIds = $resource->branchAssignments()
                            ->withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->pluck('branch_id')
                            ->all();

                        $hasMatchingMembership = $user->getRequestActiveBranchMemberships($tenantId)
                            ->whereIn('branch_id', $assignedBranchIds)
                            ->isNotEmpty();

                        if (! $hasMatchingMembership) {
                            return false;
                        }
                    }
                }
            }
        }

        return true;
    }

    /**
     * Resolve guardian delegated view capability (Section 6.1.1).
     *
     * Queries patient_portal_delegations for an active, unexpired delegation granting
     * guardian access to the dependent patient within the resolved tenant.
     */
    protected function resolveDelegatedView(User $user, TenantContext $tenantCtx, mixed $resource): bool
    {
        if ($resource === null) {
            return false;
        }

        if (is_object($resource) && isset($resource->tenant_id) && (int) $resource->tenant_id !== $tenantCtx->getTenantId()) {
            return false;
        }

        $dependentPatientId = is_object($resource) && isset($resource->id)
            ? (int) $resource->id
            : (int) $resource;

        if ($dependentPatientId <= 0) {
            return false;
        }

        $tenantId = $tenantCtx->getTenantId();

        if (! Patient::withoutGlobalScopes()->where('id', $dependentPatientId)->where('tenant_id', $tenantId)->exists()) {
            return false;
        }

        $delegations = PatientPortalDelegation::withoutGlobalScopes()
            ->where('guardian_user_id', $user->id)
            ->where('dependent_patient_id', $dependentPatientId)
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->where(function ($query) {
                $query->whereNull('expires_at')
                    ->orWhere('expires_at', '>', now());
            })
            ->get();

        foreach ($delegations as $delegation) {
            if ($delegation->hasScope('read_profile') || $delegation->hasScope('full_portal')) {
                return true;
            }
        }

        return false;
    }

    /**
     * Explain effective permissions and their exact origin for administrative auditability.
     *
     * @return array<string, array{allowed: bool, source: string}>
     */
    public function resolveCapabilitySources(
        User $user,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null
    ): array {
        $tenantCtx = $tenantContext ?? TenantContext::current();
        if ($tenantCtx === null) {
            return [];
        }
        $branchCtx = $branchContext ?? BranchContext::current();
        $tenantId = $tenantCtx->getTenantId();
        $snapshot = $this->getStandingSnapshot($user, $tenantCtx, $branchCtx);
        $membership = $user->getActiveTenantMembership($tenantId);
        $branchMembership = $branchCtx ? $user->getActiveBranchMembership($tenantId, $branchCtx->getBranchId()) : null;
        $customRole = $snapshot['custom_role'] ?? null;
        $tenantOverrides = is_array($membership?->capability_overrides) ? $membership->capability_overrides : [];
        $branchOverrides = is_array($branchMembership?->capability_overrides) ? $branchMembership->capability_overrides : [];

        $out = [];
        foreach (array_keys(self::ROLE_PERMISSIONS) as $cap) {
            $allowed = $this->can($user, $cap, $tenantCtx, $branchCtx);
            $source = 'denied';
            if (($tenantOverrides[$cap] ?? null) === false) {
                $source = 'tenant_override_deny';
            } elseif (($branchOverrides[$cap] ?? null) === false) {
                $source = 'branch_override_deny';
            } elseif (! $allowed) {
                $source = 'denied';
            } elseif (($branchOverrides[$cap] ?? null) === true) {
                $source = 'branch_override_allow';
            } elseif (($tenantOverrides[$cap] ?? null) === true) {
                $source = 'tenant_override_allow';
            } elseif ($customRole && $customRole->isActive() && $customRole->hasPermission($cap)) {
                $source = 'custom_role';
            } elseif ($snapshot['is_verified_dentist'] && in_array($cap, self::CLINICAL_CAPABILITIES, true)) {
                $source = 'verified_dentist';
            } else {
                $source = 'role_preset';
            }
            $out[$cap] = ['allowed' => $allowed, 'source' => $source];
        }

        return $out;
    }
}
