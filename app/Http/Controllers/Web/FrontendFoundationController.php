<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientDirectoryService;
use App\Domains\Realtime\Services\RedisPubSubPublisher;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\DatabaseEntitlementResolver;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Domains\Tenant\Services\PwaBrandingService;
use App\Domains\Workforce\Services\CustomRoleService;
use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\CustomRole;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\ProcedureTemplate;
use App\Models\QueueTicket;
use App\Models\SatellitePairingTrust;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Services\Audit\SecurityAuditService;
use App\Services\Crypto\CryptoService;
use App\Support\ClinicTimezone;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class FrontendFoundationController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
    ) {}

    /**
     * Allowlisted public login error codes that may be accepted via query parameter.
     */
    private const ALLOWED_LOGIN_ERROR_CODES = [
        'ERR_NO_CLINIC_ENTITLEMENT',
        'ERR_SUBSCRIPTION_PAYMENT_REQUIRED',
        'ERR_SUBSCRIPTION_EXPIRED',
        'ERR_TENANT_PROVISIONING_PENDING',
        'UNAUTHORIZED_TENANT',
        'UNAUTHORIZED_ROLE',
        'INVALID_OAUTH_STATE',
        'MISSING_AUTHORIZATION_CODE',
        'TOKEN_EXCHANGE_FAILED',
        'IDP_UNREACHABLE',
        'ACCOUNT_LINKING_REQUIRED',
        'access_denied',
        'INVITATION_NOT_FOUND',
        'INVITATION_EXPIRED',
        'INVITATION_REVOKED',
        'INVITATION_ACCEPTED',
        'XOFTWARE_INTEGRATION_DISABLED',
        'MISCONFIGURED_INTEGRATION',
        'MISSING_ID_TOKEN',
        'INVALID_TOKEN',
        'NONCE_MISMATCH',
        'IDENTITY_RESOLUTION_FAILED',
        'PLATFORM_AUTHORIZATION_DENIED',
        'ERR_ACCESS_REVOKED',
        'PLATFORM_OPERATOR_REVOKED',
    ];

    /**
     * Allowlisted public login notice codes that may be accepted via query parameter.
     */
    private const ALLOWED_LOGIN_NOTICES = [
        'logged_out',
        'workforce_invitation_ready',
        'password_reset_success',
    ];

    /**
     * Determine if the incoming request originates from a mobile client.
     */
    public static function isMobileDevice(Request $request): bool
    {
        if ($request->query('device') === 'mobile' || $request->cookie('device_type') === 'mobile') {
            return true;
        }

        if ($request->query('device') === 'desktop' || $request->cookie('device_type') === 'desktop') {
            return false;
        }

        $userAgent = $request->userAgent() ?? '';

        return (bool) preg_match('/(android|avantgo|blackberry|bolt|boost|cricket|docomo|fone|hiptop|mini|mobi|palm|phone|pie|tablet|up\.browser|up\.link|webos|wos)/i', $userAgent);
    }

    /**
     * Redirect root traffic to the appropriate clinic dashboard or authentication gateway.
     * On desktop: doctor -> DCC, staff -> Reception, admin -> Foundation.
     * On mobile: all clinical and administrative roles redirect to the mobile home page (/app/home).
     */
    public function root(Request $request): RedirectResponse
    {
        if (! Auth::check()) {
            return redirect()->route('login');
        }

        $user = $request->user();
        if (! $user) {
            return redirect()->route('login');
        }

        // BE-DB-P1-05: Route authenticated Platform Super-Admins directly to Platform Control Center
        if ((bool) ($user->is_platform_operator ?? false) && $user->role === 'system') {
            return redirect()->route('app.platform.index');
        }

        $role = $user->role ?? null;

        $tenantId = $request->session()->get('active_tenant_id');
        if ($tenantId) {
            $membership = $user->getActiveTenantMembership((int) $tenantId);
            if ($membership && ! empty($membership->role)) {
                $role = $membership->role;
            }
        } elseif ($firstMembership = $user->tenantMemberships()->where('status', 'active')->first()) {
            $role = $firstMembership->role;
        }

        if (self::isMobileDevice($request)) {
            return redirect()->route('app.home');
        }

        return match ($role) {
            'doctor' => redirect()->route('app.dcc.index'),
            'staff' => redirect()->route('app.staff.dashboard'),
            'admin', 'org_owner', 'branch_admin' => redirect()->route('app.foundation'),
            default => redirect()->route('login', ['error' => 'UNAUTHORIZED_ROLE']),
        };
    }

    /**
     * Render the public authentication gateway page.
     * Never exposes authenticated tenant/branch/capability props.
     */
    public function loginNotice(Request $request): Response
    {
        $sessionError = $request->session()->get('error');
        $queryError = $request->query('error');
        $error = null;
        if (is_string($sessionError) && $sessionError !== '') {
            $error = $sessionError;
        } elseif (is_string($queryError) && in_array($queryError, self::ALLOWED_LOGIN_ERROR_CODES, true)) {
            $error = $queryError;
        }

        // Only reflect server-flashed error descriptions (blocks reflected arbitrary query strings)
        $sessionErrorDescription = $request->session()->get('error_description');
        $errorDescription = is_string($sessionErrorDescription) && $sessionErrorDescription !== ''
            ? $sessionErrorDescription
            : null;

        $sessionNotice = $request->session()->get('notice');
        $queryNotice = $request->query('notice');
        $notice = null;
        if (is_string($sessionNotice) && $sessionNotice !== '') {
            $notice = $sessionNotice;
        } elseif (is_string($queryNotice) && in_array($queryNotice, self::ALLOWED_LOGIN_NOTICES, true)) {
            $notice = $queryNotice;
        }

        $sessionSuccess = $request->session()->get('success');
        $success = is_string($sessionSuccess) && $sessionSuccess !== '' ? $sessionSuccess : null;

        // Prefer server-flashed login_hint; allow sanitized valid email fallback from query string
        $rawHint = $request->session()->get('login_hint') ?? $request->query('login_hint');
        $loginHint = null;
        if (is_string($rawHint)) {
            $trimmedHint = trim($rawHint);
            if ($trimmedHint !== '' && strlen($trimmedHint) <= 255 && filter_var($trimmedHint, FILTER_VALIDATE_EMAIL)) {
                $loginHint = $trimmedHint;
            }
        }

        $rawInvitationToken = $request->query('token')
            ?? $request->query('invitation_token')
            ?? $request->session()->get('invitation_token');

        $invitationClinic = $request->session()->get('invitation_clinic');
        $invitationRole = $request->session()->get('invitation_role');
        $invitationCategory = $request->session()->get('invitation_category');
        $invitationFirstName = $request->session()->get('invitation_first_name');
        $invitationLastName = $request->session()->get('invitation_last_name');
        $invitationToken = null;

        if (is_string($rawInvitationToken) && trim($rawInvitationToken) !== '') {
            $tokenClean = trim($rawInvitationToken);
            $tokenHash = hash('sha256', $tokenClean);
            $invite = WorkforceInvitation::with(['tenant'])
                ->where('token_hash', $tokenHash)
                ->first();

            if ($invite && $invite->isPendingValid()) {
                $invitationToken = $tokenClean;
                $invitationClinic = $invite->tenant?->name;
                $invitationRole = $invite->role;
                $invitationCategory = $invite->staff_category;
                $invitationFirstName = $invite->first_name;
                $invitationLastName = $invite->last_name;
                $loginHint = $invite->email;
                $notice = 'workforce_invitation_ready';

                $request->session()->put('invitation_token', $tokenClean);
                $request->session()->put('login_hint', $invite->email);
                $request->session()->put('invitation_clinic', $invite->tenant?->name);
                $request->session()->put('invitation_role', $invite->role);
                $request->session()->put('invitation_category', $invite->staff_category);
                $request->session()->put('invitation_first_name', $invite->first_name);
                $request->session()->put('invitation_last_name', $invite->last_name);
            } elseif ($invite) {
                $error = 'INVITATION_'.strtoupper($invite->status);
                $errorDescription = "This workforce invitation is {$invite->status}.";
            }
        }

        return Inertia::render('Auth/LoginNotice', [
            'devAuthEnabled' => $this->isDevAuthAllowed(),
            'error' => $error,
            'errorDescription' => $errorDescription,
            'notice' => $notice,
            'success' => $success,
            'loginHint' => $loginHint,
            'invitationToken' => $invitationToken,
            'invitationClinic' => $invitationClinic,
            'invitationRole' => $invitationRole,
            'invitationCategory' => $invitationCategory,
            'invitationFirstName' => $invitationFirstName,
            'invitationLastName' => $invitationLastName,
            'ssoUrl' => route('web.auth.xoftware.redirect', array_filter([
                'redirect_to' => $request->query('redirect_to') ?: $request->session()->get('url.intended'),
            ])),
        ]);
    }

    /**
     * Render the Frontend Foundation & Clinical Administration Hub.
     */
    public function foundation(Request $request): Response
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $tenantId = (int) $tenantContext->getTenantId();

        // 1. Operational Branches
        $allBranchMemberships = BranchMembership::where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->get();

        $branches = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->orderBy('id')
            ->get()
            ->map(function ($b) use ($allBranchMemberships) {
                $branchMems = $allBranchMemberships->where('branch_id', $b->id);

                return [
                    'id' => (int) $b->id,
                    'name' => $b->name,
                    'slug' => $b->slug,
                    'status' => $b->status,
                    'address' => $b->address,
                    'phone' => $b->phone,
                    'reply_to_email' => $b->reply_to_email,
                    'operations_mode' => $b->operations_mode ?? 'inherited',
                    'operating_hours' => $b->operating_hours ?? 'Mon–Sat • 9:00 AM – 6:00 PM',
                    'effective_settings' => $b->getEffectiveSettingsSummary(),
                    'memberships_count' => $branchMems->count(),
                    'doctors_count' => $branchMems->where('role', 'doctor')->count(),
                    'staff_count' => $branchMems->whereIn('role', ['staff', 'branch_admin'])->count(),
                    'created_at' => $b->created_at?->toIso8601String(),
                ];
            });

        // 2. Doctor Credentialing, Branch Assignments, Weekly Schedules & Leave Dates
        $doctorMemberships = TenantMembership::where('tenant_id', $tenantId)
            ->where('role', 'doctor')
            ->with(['user.dentistProfiles'])
            ->get();

        $allSchedules = DentistSchedule::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->get();

        $dentists = $doctorMemberships->map(function ($m) use ($tenantId, $allBranchMemberships, $allSchedules) {
            $u = $m->user;
            $profile = $u?->getDentistProfile($tenantId);
            $assignedBranchIds = $allBranchMemberships
                ->where('user_id', $u->id)
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->values()
                ->all();

            $docSchedules = $allSchedules
                ->where('dentist_user_id', $u->id)
                ->map(fn (DentistSchedule $s) => [
                    'id' => (int) $s->id,
                    'branch_id' => (int) $s->branch_id,
                    'mon_working' => (bool) $s->mon_working,
                    'mon_start' => substr((string) $s->mon_start, 0, 5),
                    'mon_end' => substr((string) $s->mon_end, 0, 5),
                    'tue_working' => (bool) $s->tue_working,
                    'tue_start' => substr((string) $s->tue_start, 0, 5),
                    'tue_end' => substr((string) $s->tue_end, 0, 5),
                    'wed_working' => (bool) $s->wed_working,
                    'wed_start' => substr((string) $s->wed_start, 0, 5),
                    'wed_end' => substr((string) $s->wed_end, 0, 5),
                    'thu_working' => (bool) $s->thu_working,
                    'thu_start' => substr((string) $s->thu_start, 0, 5),
                    'thu_end' => substr((string) $s->thu_end, 0, 5),
                    'fri_working' => (bool) $s->fri_working,
                    'fri_start' => substr((string) $s->fri_start, 0, 5),
                    'fri_end' => substr((string) $s->fri_end, 0, 5),
                    'sat_working' => (bool) $s->sat_working,
                    'sat_start' => substr((string) $s->sat_start, 0, 5),
                    'sat_end' => substr((string) $s->sat_end, 0, 5),
                    'sun_working' => (bool) $s->sun_working,
                    'sun_start' => substr((string) $s->sun_start, 0, 5),
                    'sun_end' => substr((string) $s->sun_end, 0, 5),
                    'lunch_start' => $s->lunch_start ? substr((string) $s->lunch_start, 0, 5) : '12:00',
                    'lunch_end' => $s->lunch_end ? substr((string) $s->lunch_end, 0, 5) : '13:00',
                    'slot_duration_minutes' => (int) ($s->slot_duration_minutes ?: 30),
                    'appointment_buffer_minutes' => (int) ($s->appointment_buffer_minutes ?: 0),
                    'max_patients_per_day' => (int) ($s->max_patients_per_day ?: 16),
                ])
                ->values()
                ->all();

            $upcomingAppointmentsCount = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('dentist_user_id', $u->id)
                ->whereIn('status', ['scheduled', 'confirmed', 'rescheduled'])
                ->count();

            return [
                'user_id' => (int) $u->id,
                'name' => $u->name,
                'email' => $u->getEmailAddress(),
                'membership_status' => $m->status,
                'dentist_profile_id' => $profile?->id,
                'license_number' => $profile?->license_number ?? '',
                'specialization' => $profile?->specialization ?? 'General Dentistry',
                'primary_branch_id' => $profile?->primary_branch_id
                    ? (int) $profile->primary_branch_id
                    : ($m->primary_branch_id ? (int) $m->primary_branch_id : ($assignedBranchIds[0] ?? null)),
                'assigned_branch_ids' => $assignedBranchIds,
                'chair_assignment' => $profile?->chair_assignment ?? '',
                'can_collect_payments' => (bool) ($profile?->can_collect_payments ?? false),
                'queue_status' => $profile?->queue_status ?? 'available',
                'can_prescribe' => (bool) ($profile?->canPrescribe() ?? false),
                'can_supervise' => (bool) ($profile?->can_supervise ?? false),
                'verification_status' => $profile?->verification_status ?? 'unverified',
                'is_verified' => (bool) ($profile?->isVerified() ?? false),
                'verified_at' => $profile?->verified_at?->toIso8601String(),
                'verified_by_name' => $profile?->verifiedBy?->name,
                'expires_at' => $profile?->expires_at?->format('Y-m-d'),
                'leave_dates' => is_array($profile?->leave_dates) ? array_values($profile->leave_dates) : [],
                'schedules' => $docSchedules,
                'upcoming_appointments_count' => $upcomingAppointmentsCount,
            ];
        })->values();

        // 3. Unified Team Members & Staff Directory
        $allTenantMemberships = TenantMembership::where('tenant_id', $tenantId)
            ->with(['user'])
            ->orderBy('id')
            ->get();

        $recentAuditByActor = SecurityAuditEvent::where('tenant_id', $tenantId)
            ->orderByDesc('id')
            ->limit(100)
            ->get();

        $members = $allTenantMemberships->map(function (TenantMembership $m) use ($tenantContext, $allBranchMemberships, $dentists, $recentAuditByActor) {
            $u = $m->user;
            if (! $u) {
                return null;
            }
            $assignedBranchIds = $allBranchMemberships
                ->where('user_id', $u->id)
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->values()
                ->all();

            $resolvedMap = $m->status === 'active'
                ? $this->capabilityResolver->resolveCapabilities($u, $tenantContext, null)
                : [];
            $effectiveCaps = array_keys(array_filter($resolvedMap, fn ($allowed) => (bool) $allowed));
            $capabilitySources = $m->status === 'active'
                ? $this->capabilityResolver->resolveCapabilitySources($u, $tenantContext, null)
                : [];

            $docInfo = $dentists->firstWhere('user_id', (int) $u->id);

            $memberLogs = $recentAuditByActor
                ->filter(function (SecurityAuditEvent $log) use ($u) {
                    $ctx = is_array($log->context) ? $log->context : [];

                    return (int) $log->actor_id === (int) $u->id
                        || (isset($ctx['target_user_id']) && (int) $ctx['target_user_id'] === (int) $u->id);
                })
                ->take(5)
                ->map(fn (SecurityAuditEvent $log) => [
                    'id' => (int) $log->id,
                    'action' => $log->action,
                    'created_at' => ($log->occurred_at ?? $log->created_at)?->toIso8601String(),
                    'context' => $log->context,
                ])
                ->values()
                ->all();

            $staffCategory = $m->staff_category ?: match ($m->role) {
                'org_owner' => 'clinic_owner',
                'admin' => 'clinic_manager',
                'branch_admin' => 'clinic_manager',
                'doctor' => 'dentist',
                default => 'receptionist',
            };

            return [
                'membership_id' => (int) $m->id,
                'user_id' => (int) $u->id,
                'name' => $u->name,
                'first_name' => $u->first_name,
                'last_name' => $u->last_name,
                'email' => $u->getEmailAddress(),
                'phone' => $u->phone,
                'workforce_code' => $m->workforce_code ?: ('WF-'.str_pad((string) $u->id, 4, '0', STR_PAD_LEFT)),
                'tenant_role' => $m->role,
                'staff_category' => $staffCategory,
                'operational_preset' => $m->operational_preset ?? ($m->role === 'doctor' ? 'doctor_only' : 'team_based'),
                'status' => $m->status,
                'suspension_reason' => $m->suspension_reason,
                'primary_branch_id' => $m->primary_branch_id ? (int) $m->primary_branch_id : ($assignedBranchIds[0] ?? null),
                'assigned_branch_ids' => $assignedBranchIds,
                'branch_assignments' => $allBranchMemberships
                    ->where('user_id', $u->id)
                    ->map(fn (BranchMembership $bm) => [
                        'branch_id' => (int) $bm->branch_id,
                        'role' => $bm->role,
                        'operational_preset' => $bm->operational_preset,
                        'capability_overrides' => is_array($bm->capability_overrides) ? $bm->capability_overrides : [],
                    ])
                    ->values()
                    ->all(),
                'capability_overrides' => is_array($m->capability_overrides) ? $m->capability_overrides : [],
                'effective_capabilities' => $effectiveCaps,
                'capability_sources' => $capabilitySources,
                'dentist_profile' => $docInfo,
                'joined_at' => ($m->joined_at ?? $m->created_at)?->toIso8601String(),
                'revoked_at' => $m->revoked_at?->toIso8601String(),
                'recent_activity' => $memberLogs,
            ];
        })->filter()->values();

        $staff = $members;

        // 4. Workforce Invitations
        $invitations = WorkforceInvitation::where('tenant_id', $tenantId)
            ->with(['invitedBy', 'primaryBranch'])
            ->orderByDesc('id')
            ->get()
            ->map(function (WorkforceInvitation $inv) {
                if ($inv->status === 'pending' && $inv->isExpired()) {
                    $inv->update(['status' => 'expired']);
                }

                return [
                    'id' => (int) $inv->id,
                    'email' => $inv->email,
                    'first_name' => $inv->first_name,
                    'last_name' => $inv->last_name,
                    'full_name' => trim(($inv->first_name ?? '').' '.($inv->last_name ?? '')) ?: $inv->email,
                    'role' => $inv->role,
                    'staff_category' => $inv->staff_category,
                    'branch_ids' => is_array($inv->branch_ids) ? array_map('intval', $inv->branch_ids) : [],
                    'primary_branch_id' => $inv->primary_branch_id ? (int) $inv->primary_branch_id : null,
                    'primary_branch_name' => $inv->primaryBranch?->name,
                    'license_number' => $inv->license_number,
                    'specialization' => $inv->specialization,
                    'status' => $inv->status,
                    'sent_count' => (int) $inv->sent_count,
                    'last_sent_at' => $inv->last_sent_at?->toIso8601String(),
                    'expires_at' => $inv->expires_at?->toIso8601String(),
                    'accepted_at' => $inv->accepted_at?->toIso8601String(),
                    'revoked_at' => $inv->revoked_at?->toIso8601String(),
                    'invited_by_name' => $inv->invitedBy?->name ?? 'Clinic Administrator',
                ];
            });

        // 5. Seat & Branch Quota Governance + Role/Permission Matrix
        $quotaInfo = $this->resolveTenantQuotas($tenantId);

        // 6. Data Exports
        $exports = DataExport::where('tenant_id', $tenantId)
            ->orderBy('id', 'desc')
            ->take(10)
            ->get()
            ->map(fn ($exp) => [
                'id' => (int) $exp->id,
                'status' => $exp->status,
                'checksum' => $exp->checksum,
                'file_size_bytes' => $exp->file_size_bytes,
                'created_at' => $exp->created_at?->toIso8601String(),
                'completed_at' => $exp->completed_at?->toIso8601String(),
                'download_url' => route('app.foundation.exports.download', ['export' => $exp->id]),
            ]);

        // 7. Clinic Preferences & Procedure Catalog
        $tenantModel = Tenant::find($tenantId);
        $clinicSettings = [
            'name' => $tenantModel?->name ?? 'DENTRA Clinic',
            'timezone' => $tenantModel?->timezone ?? 'Asia/Manila',
            'currency' => $tenantModel?->currency ?? 'PHP',
            'operations_mode' => $tenantModel?->operations_mode ?? 'team_based',
            'reply_to_email' => $tenantModel?->reply_to_email,
        ];

        $procedureTemplates = ProcedureTemplate::where('tenant_id', $tenantId)
            ->orderBy('sort_order')
            ->orderBy('finding_text')
            ->get()
            ->map(fn (ProcedureTemplate $pt) => [
                'id' => (int) $pt->id,
                'trigger_keyword' => $pt->trigger_keyword,
                'finding_text' => $pt->finding_text,
                'default_fee' => (float) $pt->default_fee,
                'clinical_summary' => $pt->clinical_summary,
                'tooth_number_hint' => $pt->tooth_number_hint,
                'is_active' => (bool) $pt->is_active,
            ]);

        return Inertia::render('Foundation/Index', [
            'branches' => $branches,
            'dentists' => $dentists,
            'staff' => $staff,
            'members' => $members,
            'invitations' => $invitations,
            'seatGovernance' => $quotaInfo,
            'exports' => $exports,
            'clinicSettings' => $clinicSettings,
            'procedureTemplates' => $procedureTemplates,
            'architecture' => [
                'adr' => 'ADR-002',
                'stack' => [
                    'backend' => 'Laravel 12.70.2',
                    'bridge' => 'Inertia.js v2',
                    'ui' => 'React 19 + TypeScript (strict)',
                    'styling' => 'Tailwind CSS v4 + Vite 7',
                ],
                'tokenStoragePolicy' => 'Strictly HttpOnly session cookies; zero localStorage/sessionStorage tokens.',
                'sharedPropsPolicy' => 'Strictly non-PHI operational context; patient data forbidden in shared props.',
            ],
        ]);
    }

    /**
     * Resolve plan seat/branch quotas and the authoritative role-permission matrix for the tenant.
     *
     * @return array<string, mixed>
     */
    private function resolveTenantQuotas(int $tenantId): array
    {
        return app(ClinicAdminWorkspaceService::class)->resolveTenantQuotas($tenantId);
    }

    /**
     * Switch the authenticated user's active operational branch within the current clinic tenant.
     * Never terminates session or logs out the user.
     */
    public function switchBranch(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $user = $request->user();

        $validated = $request->validate([
            'branch_id' => 'required|integer',
        ]);

        $targetBranchId = (int) $validated['branch_id'];
        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('id', $targetBranchId)
            ->where('status', 'active')
            ->first();

        if (! $branch) {
            abort(403, 'BRANCH_NOT_AVAILABLE: Target branch does not exist or is inactive in this clinic.');
        }

        $tenantMembership = $user->getActiveTenantMembership($tenantId);
        if (! $tenantMembership) {
            abort(403, 'UNAUTHORIZED_TENANT_MEMBERSHIP');
        }

        $isAdminOrOwner = in_array($tenantMembership->role, ['org_owner', 'admin'], true);
        $hasBranchMembership = BranchMembership::where('tenant_id', $tenantId)
            ->where('branch_id', $branch->id)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->exists();

        if (! $isAdminOrOwner && ! $hasBranchMembership) {
            abort(403, 'UNAUTHORIZED_BRANCH_SWITCH: You are not assigned to this clinic branch.');
        }

        $request->session()->put('active_branch_id', (int) $branch->id);
        RedisPubSubPublisher::publish('dentra:sse:revoke', [
            'type' => 'user',
            'id' => (int) $user->id,
            'tenant_id' => $tenantId,
            'reason' => 'branch_switched',
        ]);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'context.branch_switched',
            tenantId: $tenantId,
            resourceType: 'branch',
            resourceId: (int) $branch->id,
            context: [
                'branch_name' => $branch->name,
                'branch_slug' => $branch->slug,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'active_branch_id' => (int) $branch->id,
                'branch_name' => $branch->name,
                'message' => "Switched active branch to {$branch->name}.",
            ]);
        }

        return redirect()->back()->with('success', "Switched active branch to {$branch->name}.");
    }

    /**
     * Switch the authenticated user's active clinic organization (Tenant) when authorized in multiple clinics.
     * Never terminates session or logs out the user.
     */
    public function switchTenant(Request $request): JsonResponse|RedirectResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'tenant_id' => 'required|integer',
        ]);

        $targetTenantId = (int) $validated['tenant_id'];
        $membership = TenantMembership::where('tenant_id', $targetTenantId)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->first();

        if (! $membership) {
            abort(403, 'UNAUTHORIZED_TENANT_SWITCH: You do not hold an active membership in the requested clinic organization.');
        }

        $tenant = Tenant::where('id', $targetTenantId)->where('status', '!=', 'closed')->first();
        if (! $tenant) {
            abort(403, 'TENANT_UNAVAILABLE: Target clinic organization is not available.');
        }

        $branchMembership = BranchMembership::where('tenant_id', $tenant->id)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->first();

        $branch = null;
        if ($membership->primary_branch_id) {
            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->where('id', $membership->primary_branch_id)
                ->where('status', 'active')
                ->first();
        }
        if (! $branch && $branchMembership) {
            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->where('id', $branchMembership->branch_id)
                ->where('status', 'active')
                ->first();
        }
        if (! $branch && in_array($membership->role, ['org_owner', 'admin'], true)) {
            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active')
                ->first();
        }

        $previousTenantId = (int) ($request->session()->get('active_tenant_id') ?? TenantContext::current()?->getTenantId() ?? 0);
        $request->session()->put('active_tenant_id', (int) $tenant->id);
        if ($branch) {
            $request->session()->put('active_branch_id', (int) $branch->id);
        } else {
            $request->session()->forget('active_branch_id');
        }
        if ($previousTenantId > 0 && $previousTenantId !== (int) $tenant->id) {
            RedisPubSubPublisher::publish('dentra:sse:revoke', [
                'type' => 'user',
                'id' => (int) $user->id,
                'tenant_id' => $previousTenantId,
                'reason' => 'tenant_switched',
            ]);
        }
        RedisPubSubPublisher::publish('dentra:sse:revoke', [
            'type' => 'user',
            'id' => (int) $user->id,
            'tenant_id' => (int) $tenant->id,
            'reason' => 'tenant_switched',
        ]);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'context.tenant_switched',
            tenantId: (int) $tenant->id,
            resourceType: 'tenant',
            resourceId: (int) $tenant->id,
            context: [
                'tenant_name' => $tenant->name,
                'role' => $membership->role,
                'active_branch_id' => $branch?->id,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'active_tenant_id' => (int) $tenant->id,
                'active_branch_id' => $branch?->id,
                'tenant_name' => $tenant->name,
                'message' => "Switched active clinic to {$tenant->name}.",
            ]);
        }

        return redirect()->back()->with('success', "Switched active clinic to {$tenant->name}.");
    }

    /**
     * Update Clinic Settings & Clinical Preferences (including Default Clinical Chart mode).
     */
    public function updateClinicalPreferences(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Owner or Clinic Administrator standing required to update clinic-wide settings and clinical preferences.');
        }

        $validated = $request->validate([
            // Legacy field: accepted for backward compatibility with older clients but intentionally ignored.
            'default_clinical_chart' => 'sometimes|nullable|string|in:digital_index_card,odontogram,split',
            'operations_mode' => 'nullable|string|in:solo_practice,team_based,custom',
            'reply_to_email' => 'nullable|email|max:150',
            'name' => 'nullable|string|min:2|max:255',
            'short_name' => 'nullable|string|max:16',
            'timezone' => 'nullable|string|timezone:all',
            'currency' => 'nullable|string|size:3',
        ]);

        $tenant = Tenant::findOrFail($tenantId);
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
        $prefs['profile_completed_at'] = now()->toIso8601String();
        if (array_key_exists('short_name', $validated)) {
            $cleanShort = trim((string) ($validated['short_name'] ?? ''));
            if ($cleanShort !== '') {
                $prefs['short_name'] = mb_substr($cleanShort, 0, 16);
            } else {
                unset($prefs['short_name']);
            }
        }

        // The Digital Index Card is the only clinical workspace presentation; `default_clinical_chart` is no longer
        // configurable and any stored legacy value is left untouched (never read, never overwritten).
        $updates = [
            'clinical_preferences' => $prefs,
        ];
        if (array_key_exists('reply_to_email', $validated)) {
            $updates['reply_to_email'] = ! empty($validated['reply_to_email']) ? trim($validated['reply_to_email']) : null;
        }
        if (! empty($validated['operations_mode'])) {
            $updates['operations_mode'] = $validated['operations_mode'];
        }
        if (! empty($validated['name'])) {
            $updates['name'] = trim($validated['name']);
        }
        if (! empty($validated['timezone'])) {
            $updates['timezone'] = trim($validated['timezone']);
        }
        if (! empty($validated['currency'])) {
            $updates['currency'] = strtoupper(trim($validated['currency']));
        }

        $tenant->update($updates);

        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: ! empty($validated['operations_mode']) ? 'clinic.operations_mode.updated' : 'clinic.preferences.updated',
            tenantId: $tenantId,
            resourceType: 'tenant',
            resourceId: (int) $tenant->id,
            context: [
                'operations_mode' => $tenant->operations_mode,
                'timezone' => $tenant->timezone,
                'currency' => $tenant->currency,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'name' => $tenant->name,
                'timezone' => $tenant->timezone,
                'currency' => $tenant->currency,
                'reply_to_email' => $tenant->reply_to_email,
                'operations_mode' => $tenant->operations_mode,
                'message' => 'Clinical preferences and operations mode updated.',
            ]);
        }

        return redirect()->back()->with('success', 'Clinical preferences updated.');
    }

    /**
     * Upload and activate clinic branding logo image (strictly validated raster images only).
     */
    public function storeClinicBranding(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to upload clinic branding.');
        }

        $request->validate([
            'logo' => 'required|file|image|mimes:jpeg,png,jpg,webp|max:2048',
        ]);

        $file = $request->file('logo');
        if (! $file || ! $file->isValid()) {
            abort(422, 'INVALID_IMAGE: Uploaded branding file is corrupt or invalid.');
        }

        // Verify actual raster image headers so SVG or spoofed files cannot bypass extension/MIME checks
        $imageInfo = @getimagesize($file->getRealPath());
        $allowedImageTypes = [
            IMAGETYPE_JPEG => 'jpg',
            IMAGETYPE_PNG => 'png',
            IMAGETYPE_WEBP => 'webp',
        ];
        if ($imageInfo === false || ! isset($allowedImageTypes[$imageInfo[2]])) {
            throw ValidationException::withMessages([
                'logo' => 'Only valid PNG, JPG, and WebP raster images are permitted. SVG and spoofed files are rejected.',
            ]);
        }

        $ext = $allowedImageTypes[$imageInfo[2]];
        $filename = 'logo_'.time().'_'.Str::random(8).'.'.$ext;
        $dir = "tenant_branding/{$tenantId}";
        $path = $file->storeAs($dir, $filename, 'public');

        $tenant = Tenant::findOrFail($tenantId);
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];

        // Delete old logo file if exists within this tenant's branding folder
        if (
            ! empty($prefs['logo_path']) &&
            str_starts_with((string) $prefs['logo_path'], "tenant_branding/{$tenantId}/") &&
            Storage::disk('public')->exists($prefs['logo_path'])
        ) {
            Storage::disk('public')->delete($prefs['logo_path']);
        }

        $pwaBranding = app(PwaBrandingService::class);
        $pwaBranding->cleanupTenantPwaIcons($tenantId, $prefs);
        $pwaIcons = $pwaBranding->generateTenantPwaIcons($tenantId, Storage::disk('public')->path($path));

        $publicUrl = Storage::disk('public')->url($path);
        $prefs['logo_url'] = $publicUrl;
        $prefs['logo_path'] = $path;
        foreach (['pwa_icon_192_path', 'pwa_icon_512_path', 'pwa_apple_icon_path', 'brand_primary_color'] as $iconKey) {
            if (isset($pwaIcons[$iconKey])) {
                $prefs[$iconKey] = $pwaIcons[$iconKey];
            } else {
                unset($prefs[$iconKey]);
            }
        }
        $tenant->update(['clinical_preferences' => $prefs]);

        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinic.branding.updated',
            tenantId: $tenantId,
            resourceType: 'tenant',
            resourceId: (int) $tenant->id,
            context: [
                'logo_url' => $publicUrl,
                'file_name' => $filename,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'logo_url' => $publicUrl,
                'message' => 'Clinic branding logo uploaded and activated successfully.',
            ]);
        }

        return redirect()->back()->with('success', 'Clinic branding logo uploaded and activated successfully.');
    }

    /**
     * Remove the clinic's active branding logo and clear stored asset.
     */
    public function destroyClinicBranding(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to remove clinic branding.');
        }

        $tenant = Tenant::findOrFail($tenantId);
        $prefs = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
        $previousPath = $prefs['logo_path'] ?? null;

        if (
            ! empty($previousPath) &&
            str_starts_with((string) $previousPath, "tenant_branding/{$tenantId}/") &&
            Storage::disk('public')->exists($previousPath)
        ) {
            Storage::disk('public')->delete($previousPath);
        }

        app(PwaBrandingService::class)->cleanupTenantPwaIcons($tenantId, $prefs);

        unset(
            $prefs['logo_url'],
            $prefs['logo_path'],
            $prefs['pwa_icon_192_path'],
            $prefs['pwa_icon_512_path'],
            $prefs['pwa_apple_icon_path'],
            $prefs['brand_primary_color']
        );
        $tenant->update(['clinical_preferences' => $prefs]);

        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinic.branding.removed',
            tenantId: $tenantId,
            resourceType: 'tenant',
            resourceId: (int) $tenant->id,
            context: [
                'removed_logo_path' => $previousPath,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'status' => 'removed',
                'logo_url' => null,
                'message' => 'Clinic branding logo removed.',
            ]);
        }

        return redirect()->back()->with('success', 'Clinic branding logo removed.');
    }

    /**
     * Add or update a service/procedure catalog template for the clinic.
     */
    public function storeProcedureTemplate(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        // Service & procedure fee catalog management is Clinic Administrator-only (org_owner / admin).
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED: Only Clinic Owners or Clinic Administrators can manage the service & procedure fee catalog.');
        }

        $validated = $request->validate([
            'trigger_keyword' => 'required|string|max:50',
            'finding_text' => 'required|string|max:255',
            'default_fee' => 'required|numeric|min:0',
            'clinical_summary' => 'nullable|string|max:500',
            'tooth_number_hint' => 'nullable|string|max:30',
        ]);

        $template = ProcedureTemplate::updateOrCreate(
            [
                'tenant_id' => $tenantId,
                'trigger_keyword' => strtolower(trim($validated['trigger_keyword'])),
            ],
            [
                'finding_text' => trim($validated['finding_text']),
                'default_fee' => (float) $validated['default_fee'],
                'clinical_summary' => $validated['clinical_summary'] ?? null,
                'tooth_number_hint' => $validated['tooth_number_hint'] ?? null,
                'is_active' => true,
            ]
        );

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'clinic.procedure_template.saved',
            tenantId: $tenantId,
            resourceType: 'procedure_template',
            resourceId: (int) $template->id,
            context: [
                'trigger_keyword' => $template->trigger_keyword,
                'default_fee' => (float) $template->default_fee,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'template' => $template,
                'message' => "Procedure template '{$template->finding_text}' saved.",
            ]);
        }

        return redirect()->back()->with('success', 'Procedure template saved.');
    }

    /**
     * Create an operational branch for the tenant (respecting subscription state and max_branches quota).
     */
    public function storeBranch(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to configure branches.');
        }

        $quotas = $this->resolveTenantQuotas($tenantId);
        if (in_array($quotas['subscription_state'], ['grace', 'grace_period', 'expired', 'suspended', 'none', 'cancelled'], true)) {
            abort(403, 'SUBSCRIPTION_RESTRICTED: Cannot provision new branches while subscription is in '.$quotas['subscription_state'].' state.');
        }

        if ($quotas['used_branches'] >= $quotas['max_branches']) {
            abort(422, "BRANCH_QUOTA_EXCEEDED: Your current plan ({$quotas['plan_code']}) allows up to {$quotas['max_branches']} active branch(es). Please upgrade your subscription to add more branches.");
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'slug' => 'nullable|string|max:100',
            'address' => 'required|string|max:500',
            'phone' => 'nullable|string|max:50',
            'reply_to_email' => 'required|email|max:150',
            'timezone' => 'nullable|string|max:64',
            'operating_hours' => 'nullable',
            'operations_mode' => 'nullable|string|in:inherited,solo_practice,team_based,custom',
            'max_appointments_per_hour' => 'nullable|integer|min:1|max:50',
            'default_appointment_duration_minutes' => 'nullable|integer|in:15,30,45,60,90,120,180,240',
            'booking_interval_minutes' => 'nullable|integer|in:15,30,60',
            'min_advance_booking_minutes' => 'nullable|integer|min:0|max:43200',
            'max_booking_horizon_days' => 'nullable|integer|min:1|max:730',
            'blocked_dates' => 'nullable|array|max:180',
            'blocked_dates.*' => 'nullable',
        ]);

        $tz = ! empty($validated['timezone']) ? trim($validated['timezone']) : null;
        if ($tz !== null && ! ClinicTimezone::isValid($tz)) {
            throw ValidationException::withMessages([
                'timezone' => 'The provided timezone is not a valid IANA timezone identifier.',
            ]);
        }

        $slug = ! empty($validated['slug']) ? Str::slug($validated['slug']) : Str::slug($validated['name']);
        if (Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('slug', $slug)->exists()) {
            $slug .= '-'.strtolower(Str::random(4));
        }

        $branch = Branch::create([
            'tenant_id' => $tenantId,
            'name' => $validated['name'],
            'slug' => $slug,
            'status' => 'active',
            'address' => $validated['address'] ?? null,
            'phone' => ! empty($validated['phone']) ? trim($validated['phone']) : null,
            'reply_to_email' => ! empty($validated['reply_to_email']) ? trim($validated['reply_to_email']) : null,
            'timezone' => $tz,
            'operating_hours' => $validated['operating_hours'] ?? Branch::getDefaultOperatingHours(),
            'operations_mode' => $validated['operations_mode'] ?? 'inherited',
            'max_appointments_per_hour' => (int) ($validated['max_appointments_per_hour'] ?? 3),
            'default_appointment_duration_minutes' => (int) ($validated['default_appointment_duration_minutes'] ?? 60),
            'booking_interval_minutes' => (int) ($validated['booking_interval_minutes'] ?? 60),
            'min_advance_booking_minutes' => (int) ($validated['min_advance_booking_minutes'] ?? 0),
            'max_booking_horizon_days' => (int) ($validated['max_booking_horizon_days'] ?? 365),
            'blocked_dates' => array_key_exists('blocked_dates', $validated)
                ? $this->normalizeBlockedDatesInput($validated['blocked_dates'])
                : null,
        ]);

        // Assign the creating administrator to the new branch automatically
        BranchMembership::firstOrCreate(
            ['tenant_id' => $tenantId, 'branch_id' => $branch->id, 'user_id' => $actor->id],
            ['role' => 'branch_admin', 'status' => 'active']
        );

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'branch.created',
            tenantId: $tenantId,
            resourceType: 'branch',
            resourceId: (int) $branch->id,
            context: [
                'name' => $branch->name,
                'slug' => $branch->slug,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'branch' => $branch, 'message' => 'Operational branch created successfully.']);
        }

        return redirect()->back()->with('success', 'Operational branch created successfully.');
    }

    /**
     * Update an existing branch (name, address, phone, operating_hours, or active/inactive status).
     * Deactivating a branch preserves all historical clinical and financial records.
     */
    public function updateBranch(Request $request, int $branchId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to update branch configuration.');
        }

        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->findOrFail($branchId);

        if ($membership->role === 'branch_admin') {
            $hasBranch = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branch->id)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->exists();
            if (! $hasBranch) {
                abort(403, 'UNAUTHORIZED_BRANCH_ADMIN: Branch Managers can only edit their assigned branch.');
            }
        }

        $validated = $request->validate([
            'name' => 'sometimes|required|string|max:255',
            'address' => 'sometimes|required|string|max:500',
            'phone' => 'nullable|string|max:50',
            'reply_to_email' => 'sometimes|required|email|max:150',
            'timezone' => 'nullable|string|max:64',
            'operating_hours' => 'nullable',
            'operations_mode' => 'nullable|string|in:inherited,solo_practice,team_based,custom',
            'status' => 'nullable|string|in:active,inactive',
            'is_active' => 'nullable|boolean',
            'max_appointments_per_hour' => 'sometimes|integer|min:1|max:50',
            'default_appointment_duration_minutes' => 'sometimes|integer|in:15,30,45,60,90,120,180,240',
            'booking_interval_minutes' => 'sometimes|integer|in:15,30,60',
            'min_advance_booking_minutes' => 'sometimes|integer|min:0|max:43200',
            'max_booking_horizon_days' => 'sometimes|integer|min:1|max:730',
            'blocked_dates' => 'nullable|array|max:180',
            'blocked_dates.*' => 'nullable',
        ]);

        if (array_key_exists('timezone', $validated)) {
            $tz = ! empty($validated['timezone']) ? trim($validated['timezone']) : null;
            if ($tz !== null && ! ClinicTimezone::isValid($tz)) {
                throw ValidationException::withMessages([
                    'timezone' => 'The provided timezone is not a valid IANA timezone identifier.',
                ]);
            }
            $validated['timezone'] = $tz;
        }

        if (array_key_exists('is_active', $validated) && ! isset($validated['status'])) {
            $validated['status'] = $validated['is_active'] ? 'active' : 'inactive';
        }

        if (isset($validated['status']) && $validated['status'] !== $branch->status) {
            if (! in_array($membership->role, ['org_owner', 'admin'], true)) {
                abort(403, 'UNAUTHORIZED_ADMIN: Only Clinic Owners or Administrators can activate or deactivate a branch.');
            }
            if ($validated['status'] === 'active') {
                $quotas = $this->resolveTenantQuotas($tenantId);
                if ($quotas['used_branches'] >= $quotas['max_branches']) {
                    throw ValidationException::withMessages([
                        'branch' => "BRANCH_QUOTA_EXCEEDED: Your plan allows up to {$quotas['max_branches']} active branch(es).",
                    ]);
                }
            } elseif ($validated['status'] === 'inactive') {
                // Safety Guard 1: Minimum 1 active branch per clinic
                $remainingActive = Branch::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('status', 'active')
                    ->where('id', '!=', $branch->id)
                    ->count();
                if ($remainingActive === 0) {
                    throw ValidationException::withMessages([
                        'branch' => 'UNSAFE_BRANCH_DEACTIVATION: Cannot deactivate the clinic\'s only active branch. At least one operational location is required.',
                    ]);
                }

                // Safety Guard 2: Active or upcoming appointments (branch-local date, sargable DATE comparison)
                $branchToday = CarbonImmutable::now($branch->getTimezone())->format('Y-m-d');
                $activeApptsCount = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branch->id)
                    ->where('appointment_day', '>=', $branchToday)
                    ->whereIn('status', ['pending_confirmation', 'confirmed', 'checked_in', 'seated'])
                    ->count();
                if ($activeApptsCount > 0) {
                    throw ValidationException::withMessages([
                        'branch' => "UNSAFE_BRANCH_DEACTIVATION: Cannot deactivate branch '{$branch->name}'. There are {$activeApptsCount} active or upcoming appointment(s) scheduled. Reschedule or cancel them first.",
                    ]);
                }

                // Safety Guard 3: Active queue tickets today (branch-local date, sargable DATE comparison)
                $activeQueueCount = QueueTicket::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branch->id)
                    ->where('queue_date', $branchToday)
                    ->whereIn('status', ['waiting', 'current', 'pending'])
                    ->count();
                if ($activeQueueCount > 0) {
                    throw ValidationException::withMessages([
                        'branch' => "UNSAFE_BRANCH_DEACTIVATION: Cannot deactivate branch '{$branch->name}' while there are active patients in the live queue today.",
                    ]);
                }
            }
        }

        $branch->update(array_filter([
            'name' => $validated['name'] ?? $branch->name,
            'address' => array_key_exists('address', $validated) ? $validated['address'] : $branch->address,
            'phone' => array_key_exists('phone', $validated) ? (! empty($validated['phone']) ? trim($validated['phone']) : null) : $branch->phone,
            'reply_to_email' => array_key_exists('reply_to_email', $validated) ? (! empty($validated['reply_to_email']) ? trim($validated['reply_to_email']) : null) : $branch->reply_to_email,
            'timezone' => array_key_exists('timezone', $validated) ? $validated['timezone'] : $branch->timezone,
            'operating_hours' => array_key_exists('operating_hours', $validated) ? $validated['operating_hours'] : $branch->operating_hours,
            'operations_mode' => array_key_exists('operations_mode', $validated) ? $validated['operations_mode'] : $branch->operations_mode,
            'max_appointments_per_hour' => array_key_exists('max_appointments_per_hour', $validated) ? (int) $validated['max_appointments_per_hour'] : $branch->getMaxAppointmentsPerHour(),
            'default_appointment_duration_minutes' => array_key_exists('default_appointment_duration_minutes', $validated) ? (int) $validated['default_appointment_duration_minutes'] : $branch->getDefaultAppointmentDurationMinutes(),
            'booking_interval_minutes' => array_key_exists('booking_interval_minutes', $validated) ? (int) $validated['booking_interval_minutes'] : $branch->getBookingIntervalMinutes(),
            'min_advance_booking_minutes' => array_key_exists('min_advance_booking_minutes', $validated) ? (int) $validated['min_advance_booking_minutes'] : $branch->getMinAdvanceBookingMinutes(),
            'max_booking_horizon_days' => array_key_exists('max_booking_horizon_days', $validated) ? (int) $validated['max_booking_horizon_days'] : $branch->getMaxBookingHorizonDays(),
            'blocked_dates' => array_key_exists('blocked_dates', $validated) ? $this->normalizeBlockedDatesInput($validated['blocked_dates']) : $branch->blocked_dates,
            'status' => $validated['status'] ?? $branch->status,
        ], fn ($v) => true));

        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'branch.updated',
            tenantId: $tenantId,
            resourceType: 'branch',
            resourceId: (int) $branch->id,
            context: [
                'name' => $branch->name,
                'status' => $branch->status,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'branch' => $branch->fresh(),
                'message' => "Branch '{$branch->name}' updated successfully.",
            ]);
        }

        return redirect()->back()->with('success', "Branch '{$branch->name}' updated successfully.");
    }

    /**
     * Normalize branch blocked dates into deduplicated [['date' => 'YYYY-MM-DD', 'reason' => ?string]].
     *
     * @return list<array{date: string, reason: ?string}>|null
     */
    private function normalizeBlockedDatesInput(mixed $raw): ?array
    {
        if (! is_array($raw)) {
            return null;
        }

        $normalized = [];
        $seen = [];
        foreach ($raw as $entry) {
            if (is_string($entry)) {
                $date = trim($entry);
                $reason = null;
            } elseif (is_array($entry) && ! empty($entry['date'])) {
                $date = trim((string) $entry['date']);
                $reason = isset($entry['reason']) && trim((string) $entry['reason']) !== '' ? substr(trim((string) $entry['reason']), 0, 120) : null;
            } else {
                continue;
            }

            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) !== 1 || isset($seen[$date])) {
                continue;
            }
            $seen[$date] = true;
            $normalized[] = ['date' => $date, 'reason' => $reason];
        }

        usort($normalized, fn (array $a, array $b) => strcmp($a['date'], $b['date']));

        return $normalized === [] ? [] : $normalized;
    }

    /**
     * Create and dispatch a tenant-bound, email-bound workforce invitation (Section 4).
     */
    public function storeInvitation(Request $request, TransactionalEmailService $emailService): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to invite team members.');
        }

        $quotas = $this->resolveTenantQuotas($tenantId);
        if (in_array($quotas['subscription_state'], ['grace', 'grace_period', 'expired', 'suspended', 'none', 'cancelled'], true)) {
            abort(403, 'SUBSCRIPTION_RESTRICTED: Cannot invite new team members while subscription is in '.$quotas['subscription_state'].' state.');
        }

        $validated = $request->validate([
            'email' => 'required|email|max:255',
            'first_name' => 'required|string|max:120',
            'last_name' => 'required|string|max:120',
            'role' => 'required|string|in:admin,branch_admin,doctor,staff',
            'staff_category' => 'nullable|string|in:receptionist,dental_assistant,administrative_staff,clinic_manager,dentist',
            'branch_ids' => 'required|array|min:1',
            'branch_ids.*' => 'integer',
            'primary_branch_id' => 'nullable|integer',
            'license_number' => 'nullable|string|max:100',
            'specialization' => 'nullable|string|max:120',
            'custom_role_id' => 'nullable|integer',
            'capability_overrides' => 'nullable|array',
        ]);

        // Role hierarchy enforcement
        if ($membership->role === 'branch_admin' && in_array($validated['role'], ['admin', 'branch_admin'], true)) {
            abort(403, 'PRIVILEGE_ESCALATION_BLOCKED: Branch Managers can only invite Doctors or Staff for their assigned branches.');
        }

        // Seat quota enforcement (active members + pending valid invitations reserve seats)
        if ($quotas['reserved_seats'] >= $quotas['max_users']) {
            abort(422, "SEAT_QUOTA_EXCEEDED: Your current plan ({$quotas['plan_code']}) allows up to {$quotas['max_users']} workforce seats ({$quotas['used_users']} active + {$quotas['pending_invitations']} pending).");
        }

        if ($validated['role'] === 'doctor' && $quotas['reserved_doctor_seats'] >= $quotas['max_doctors']) {
            abort(422, "DOCTOR_QUOTA_EXCEEDED: Your current plan ({$quotas['plan_code']}) allows up to {$quotas['max_doctors']} dentist seats.");
        }

        // Verify all requested branch_ids belong to this tenant
        $validBranchIds = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('id', $validated['branch_ids'])
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->values()
            ->all();

        if (empty($validBranchIds)) {
            abort(422, 'INVALID_BRANCH_ASSIGNMENT: At least one valid clinic branch must be selected.');
        }

        if ($membership->role === 'branch_admin') {
            $actorBranchIds = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->all();
            foreach ($validBranchIds as $bId) {
                if (! in_array($bId, $actorBranchIds, true)) {
                    abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers can only invite personnel to branches they manage.');
                }
            }
        }

        $emailNormalized = WorkforceInvitation::normalizeEmail($validated['email']);
        $emailHmac = WorkforceInvitation::computeEmailHmac($emailNormalized);

        // Check if user is already an active member of this tenant
        $existingUser = User::findByEmail($emailNormalized);
        if ($existingUser) {
            $existingMem = TenantMembership::where('tenant_id', $tenantId)
                ->where('user_id', $existingUser->id)
                ->where('status', 'active')
                ->first();
            if ($existingMem) {
                abort(422, 'ALREADY_ACTIVE_MEMBER: This email already belongs to an active team member in this clinic.');
            }
        }

        // Revoke any older pending invitation for the same email in this tenant before issuing a fresh one
        WorkforceInvitation::where('tenant_id', $tenantId)
            ->where('email_lookup_hmac', $emailHmac)
            ->where('status', 'pending')
            ->update([
                'status' => 'revoked',
                'revoked_at' => now(),
                'revoked_by_user_id' => $actor->id,
            ]);

        $rawToken = bin2hex(random_bytes(32));
        $primaryBranchId = ! empty($validated['primary_branch_id']) && in_array((int) $validated['primary_branch_id'], $validBranchIds, true)
            ? (int) $validated['primary_branch_id']
            : $validBranchIds[0];

        $staffCategory = $validated['staff_category'] ?? match ($validated['role']) {
            'doctor' => 'dentist',
            'admin', 'branch_admin' => 'clinic_manager',
            default => 'receptionist',
        };

        $resolvedCustomRole = array_key_exists('custom_role_id', $validated)
            ? $this->resolveAssignableCustomRole($actor, $membership, $tenantId, $validated['custom_role_id'])
            : null;
        $sanitizedInviteOverrides = $this->sanitizeDelegableOverrides($validated['capability_overrides'] ?? null, $actor, $membership);

        $invitation = WorkforceInvitation::create([
            'tenant_id' => $tenantId,
            'email' => $emailNormalized,
            'email_lookup_hmac' => $emailHmac,
            'first_name' => trim($validated['first_name']),
            'last_name' => trim($validated['last_name']),
            'role' => $validated['role'],
            'staff_category' => $staffCategory,
            'custom_role_id' => $resolvedCustomRole?->id,
            'branch_ids' => $validBranchIds,
            'primary_branch_id' => $primaryBranchId,
            'license_number' => ! empty($validated['license_number']) ? trim($validated['license_number']) : null,
            'specialization' => ! empty($validated['specialization']) ? trim($validated['specialization']) : null,
            'capability_overrides' => $sanitizedInviteOverrides,
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
            'invited_by_user_id' => $actor->id,
            'sent_count' => 1,
            'last_sent_at' => now(),
            'expires_at' => now()->addDays(7),
        ]);

        $acceptUrl = route('web.invitations.workforce.show', ['token' => $rawToken]);
        $emailService->dispatchWorkforceInvitationEmail($invitation, $acceptUrl, (int) $actor->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'workforce.invitation.created',
            tenantId: $tenantId,
            resourceType: 'workforce_invitation',
            resourceId: (int) $invitation->id,
            context: [
                'invited_email_masked' => TransactionalEmailService::maskEmail($emailNormalized),
                'role' => $invitation->role,
                'staff_category' => $invitation->staff_category,
                'branch_ids' => $validBranchIds,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'invitation' => $invitation,
                'invitation_token' => $rawToken,
                'accept_url' => $acceptUrl,
                'message' => "Workforce invitation sent to {$emailNormalized}.",
            ], 201);
        }

        return redirect()->back()
            ->with('success', "Workforce invitation sent to {$emailNormalized}.")
            ->with('latest_invitation_accept_url', $acceptUrl);
    }

    /**
     * Resend a pending workforce invitation with a rotated token and fresh 7-day expiry.
     */
    public function resendInvitation(Request $request, int $invitationId, TransactionalEmailService $emailService): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to resend invitations.');
        }

        $invitation = WorkforceInvitation::where('tenant_id', $tenantId)->findOrFail($invitationId);
        if ($membership->role === 'branch_admin') {
            if (in_array($invitation->role, ['org_owner', 'admin', 'branch_admin'], true)) {
                abort(403, 'PRIVILEGE_ESCALATION_BLOCKED: Branch Managers can only manage invitations for Doctors or Staff.');
            }
            $actorBranchIds = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->all();
            $invBranchIds = is_array($invitation->branch_ids) ? array_map('intval', $invitation->branch_ids) : [];
            if (empty($invBranchIds) || array_diff($invBranchIds, $actorBranchIds) !== []) {
                abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers can only resend invitations within branches they manage.');
            }
        }
        if (in_array($invitation->status, ['accepted', 'revoked'], true)) {
            abort(422, "INVITATION_NOT_RESENDABLE: Cannot resend an invitation with status '{$invitation->status}'.");
        }

        $rawToken = bin2hex(random_bytes(32));
        $invitation->update([
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
            'sent_count' => (int) $invitation->sent_count + 1,
            'last_sent_at' => now(),
            'expires_at' => now()->addDays(7),
        ]);

        $acceptUrl = route('web.invitations.workforce.show', ['token' => $rawToken]);
        $emailService->dispatchWorkforceInvitationEmail($invitation, $acceptUrl, (int) $actor->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'workforce.invitation.resent',
            tenantId: $tenantId,
            resourceType: 'workforce_invitation',
            resourceId: (int) $invitation->id,
            context: [
                'sent_count' => (int) $invitation->sent_count,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'invitation' => $invitation->fresh(),
                'invitation_token' => $rawToken,
                'accept_url' => $acceptUrl,
                'message' => "Invitation resent to {$invitation->email}.",
            ]);
        }

        return redirect()->back()
            ->with('success', "Invitation resent to {$invitation->email}.")
            ->with('latest_invitation_accept_url', $acceptUrl);
    }

    /**
     * Revoke a pending workforce invitation immediately.
     */
    public function revokeInvitation(Request $request, int $invitationId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to revoke invitations.');
        }

        $invitation = WorkforceInvitation::where('tenant_id', $tenantId)->findOrFail($invitationId);
        if ($membership->role === 'branch_admin') {
            if (in_array($invitation->role, ['org_owner', 'admin', 'branch_admin'], true)) {
                abort(403, 'PRIVILEGE_ESCALATION_BLOCKED: Branch Managers can only manage invitations for Doctors or Staff.');
            }
            $actorBranchIds = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->all();
            $invBranchIds = is_array($invitation->branch_ids) ? array_map('intval', $invitation->branch_ids) : [];
            if (empty($invBranchIds) || array_diff($invBranchIds, $actorBranchIds) !== []) {
                abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers can only revoke invitations within branches they manage.');
            }
        }
        if ($invitation->status === 'accepted') {
            abort(422, 'INVITATION_ALREADY_ACCEPTED: Use Revoke Membership to remove an active member.');
        }

        $invitation->update([
            'status' => 'revoked',
            'revoked_at' => now(),
            'revoked_by_user_id' => $actor->id,
        ]);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'workforce.invitation.revoked',
            tenantId: $tenantId,
            resourceType: 'workforce_invitation',
            resourceId: (int) $invitation->id,
            context: [
                'role' => $invitation->role,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'invitation' => $invitation->fresh(),
                'message' => 'Workforce invitation revoked.',
            ]);
        }

        return redirect()->back()->with('success', 'Workforce invitation revoked.');
    }

    /**
     * Inspect a workforce invitation token (GET /invitations/workforce/{token}).
     */
    public function showWorkforceInvitation(Request $request, string $token): JsonResponse|RedirectResponse
    {
        $tokenHash = hash('sha256', trim($token));
        $invitation = WorkforceInvitation::with(['tenant', 'primaryBranch'])->where('token_hash', $tokenHash)->first();

        if (! $invitation) {
            if ($request->wantsJson()) {
                return response()->json(['valid' => false, 'reason' => 'NOT_FOUND'], 404);
            }

            return redirect()->route('login', ['error' => 'INVITATION_NOT_FOUND']);
        }

        if ($invitation->status === 'pending' && $invitation->isExpired()) {
            $invitation->update(['status' => 'expired']);
        }

        $isValid = $invitation->isPendingValid();

        if ($request->wantsJson()) {
            return response()->json([
                'valid' => $isValid,
                'status' => $invitation->status,
                'clinic_name' => $isValid ? $invitation->tenant?->name : null,
                'role' => $invitation->role,
                'staff_category' => $invitation->staff_category,
                'email_masked' => TransactionalEmailService::maskEmail($invitation->email),
                'expires_at' => $invitation->expires_at?->toIso8601String(),
            ], $isValid ? 200 : 410);
        }

        if (! $isValid) {
            return redirect()->route('login', [
                'error' => 'INVITATION_'.strtoupper($invitation->status),
            ])->with('error_description', "This workforce invitation is {$invitation->status}.");
        }

        $request->session()->put('invitation_token', $token);
        $request->session()->put('login_hint', $invitation->email);
        $request->session()->put('invitation_clinic', $invitation->tenant?->name);
        $request->session()->put('invitation_role', $invitation->role);
        $request->session()->put('invitation_category', $invitation->staff_category);
        $request->session()->put('invitation_first_name', $invitation->first_name);
        $request->session()->put('invitation_last_name', $invitation->last_name);

        return redirect()->route('login', [
            'notice' => 'workforce_invitation_ready',
        ]);
    }

    /**
     * Accept a workforce invitation token for an authenticated Central-backed user (POST /invitations/workforce/{token}/accept).
     * Strictly enforces single-use, non-expired, non-revoked, active-account, and email-matching invariants inside a locked transaction.
     */
    public function acceptWorkforceInvitation(Request $request, string $token): JsonResponse|RedirectResponse
    {
        $user = $request->user();
        if (! $user) {
            abort(401, 'CENTRAL_AUTH_REQUIRED: Please sign in through Xoftware X Central to accept this clinic invitation.');
        }

        if (($user->status ?? 'active') !== 'active') {
            abort(403, 'USER_ACCOUNT_INACTIVE: Your user account is not active and cannot accept invitations.');
        }

        $tokenHash = hash('sha256', trim($token));

        [$tenantId, $membership, $primaryBranch, $validBranchIds, $invitationId, $invitationRole] = DB::transaction(function () use ($tokenHash, $user) {
            $invitation = WorkforceInvitation::with(['tenant'])
                ->where('token_hash', $tokenHash)
                ->lockForUpdate()
                ->first();

            if (! $invitation) {
                abort(404, 'INVITATION_NOT_FOUND: Workforce invitation token is invalid.');
            }

            if ($invitation->status === 'revoked') {
                abort(422, 'INVITATION_REVOKED: This workforce invitation has been revoked by the clinic administrator.');
            }

            if ($invitation->status === 'accepted') {
                abort(422, 'INVITATION_ALREADY_USED: This workforce invitation token has already been used.');
            }

            if ($invitation->isExpired()) {
                $invitation->update(['status' => 'expired']);
                abort(422, 'INVITATION_EXPIRED: This workforce invitation has expired.');
            }

            if (! $invitation->tenant || in_array((string) $invitation->tenant->status, ['closed', 'suspended'], true)) {
                abort(403, 'TENANT_UNAVAILABLE: The clinic organization for this invitation is no longer active.');
            }

            $userEmail = WorkforceInvitation::normalizeEmail((string) $user->getEmailAddress());
            $invitedEmail = WorkforceInvitation::normalizeEmail((string) $invitation->email);

            if ($userEmail === '' || ! hash_equals($invitedEmail, $userEmail)) {
                abort(403, 'INVITATION_EMAIL_MISMATCH: This invitation was issued for a different email address and cannot be claimed by your account.');
            }

            $tenantId = (int) $invitation->tenant_id;

            // BE-DB-P1-06: Never silently overwrite a locally suspended membership via invitation acceptance
            $existingMembership = TenantMembership::where('tenant_id', $tenantId)
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->first();

            if ($existingMembership && $existingMembership->status === 'suspended') {
                abort(403, 'MEMBERSHIP_SUSPENDED: Your membership in this clinic is currently suspended. Please contact your clinic administrator to restore access.');
            }

            $membership = TenantMembership::updateOrCreate(
                ['tenant_id' => $tenantId, 'user_id' => $user->id],
                [
                    'role' => $invitation->role,
                    'staff_category' => $invitation->staff_category,
                    'custom_role_id' => $this->resolveActiveInvitationCustomRoleId($invitation, $tenantId),
                    'primary_branch_id' => $invitation->primary_branch_id,
                    'capability_overrides' => $invitation->capability_overrides,
                    'status' => 'active',
                    'suspension_reason' => null,
                    'revoked_at' => null,
                    'revoked_by_user_id' => null,
                    'joined_at' => $existingMembership?->joined_at ?? now(),
                ]
            );

            $branchRole = in_array($invitation->role, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $invitation->role;
            $branchIds = is_array($invitation->branch_ids) ? array_map('intval', $invitation->branch_ids) : [];

            $validBranches = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereIn('id', $branchIds)
                ->where('status', 'active')
                ->get();

            foreach ($validBranches as $b) {
                BranchMembership::updateOrCreate(
                    ['tenant_id' => $tenantId, 'branch_id' => $b->id, 'user_id' => $user->id],
                    ['role' => $branchRole, 'status' => 'active']
                );
            }

            $primaryBranch = $validBranches->firstWhere('id', $invitation->primary_branch_id) ?? $validBranches->first();

            // Section 5 invariant: Invited doctor starts UNVERIFIED until explicit clinic admin review
            if ($invitation->role === 'doctor') {
                DentistProfile::firstOrCreate(
                    ['tenant_id' => $tenantId, 'user_id' => $user->id],
                    [
                        'license_number' => $invitation->license_number,
                        'specialization' => $invitation->specialization ?? 'General Clinical Dentistry',
                        'primary_branch_id' => $primaryBranch?->id,
                        'verification_status' => DentistProfile::STATUS_UNVERIFIED,
                        'queue_status' => 'available',
                        'can_prescribe' => false,
                        'can_supervise' => false,
                    ]
                );
            }

            $invitation->update([
                'status' => 'accepted',
                'accepted_at' => now(),
                'accepted_by_user_id' => $user->id,
            ]);

            return [
                $tenantId,
                $membership,
                $primaryBranch,
                $validBranches->pluck('id')->all(),
                (int) $invitation->id,
                (string) $invitation->role,
            ];
        });

        $this->capabilityResolver->invalidateUser((int) $user->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'workforce.invitation.accepted',
            tenantId: $tenantId,
            resourceType: 'workforce_invitation',
            resourceId: $invitationId,
            context: [
                'role' => $invitationRole,
                'branch_ids' => $validBranchIds,
            ]
        );

        $request->session()->put('active_tenant_id', $tenantId);
        if ($primaryBranch) {
            $request->session()->put('active_branch_id', (int) $primaryBranch->id);
        }

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'tenant_id' => $tenantId,
                'role' => $membership->role,
                'branch_id' => $primaryBranch?->id,
                'message' => 'Workforce invitation accepted.',
            ]);
        }

        return redirect()->route('home')->with('success', 'Workforce invitation accepted.');
    }

    /**
     * Set up and activate a workforce member account using a verified invitation token.
     * Allows invited users (e.g. Doctors, Staff) to set their first name, last name, and password directly.
     */
    public function setupWorkforceAccount(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'token' => ['required', 'string'],
            'first_name' => ['required', 'string', 'max:100'],
            'last_name' => ['required', 'string', 'max:100'],
            'password' => ['required', 'confirmed', PasswordRule::min(8)->letters()->mixedCase()->numbers()],
        ]);

        $rawToken = trim($validated['token']);
        $tokenHash = hash('sha256', $rawToken);

        $outcome = DB::transaction(function () use ($tokenHash, $validated) {
            $invitation = WorkforceInvitation::with(['tenant'])
                ->where('token_hash', $tokenHash)
                ->lockForUpdate()
                ->first();

            if (! $invitation) {
                return [
                    'error' => 'INVITATION_NOT_FOUND',
                    'error_description' => 'Invalid or expired invitation token.',
                ];
            }

            if ($invitation->status === 'revoked') {
                return [
                    'error' => 'INVITATION_REVOKED',
                    'error_description' => 'This workforce invitation has been revoked by the clinic administrator.',
                ];
            }

            if ($invitation->status === 'accepted') {
                return [
                    'error' => 'INVITATION_ACCEPTED',
                    'error_description' => 'This invitation has already been accepted. Please sign in below.',
                ];
            }

            if ($invitation->status === 'expired' || $invitation->isExpired()) {
                if ($invitation->status !== 'expired') {
                    $invitation->update(['status' => 'expired']);
                }

                return [
                    'error' => 'INVITATION_EXPIRED',
                    'error_description' => 'This workforce invitation has expired. Please request a new invitation.',
                ];
            }

            if ($invitation->status !== 'pending') {
                return [
                    'error' => 'INVITATION_UNAVAILABLE',
                    'error_description' => 'This workforce invitation is no longer available.',
                ];
            }

            if (! $invitation->tenant || in_array((string) $invitation->tenant->status, ['closed', 'suspended'], true)) {
                return [
                    'error' => 'UNAUTHORIZED_TENANT',
                    'error_description' => 'The clinic organization is no longer active.',
                ];
            }

            if (! in_array((string) $invitation->role, ['admin', 'branch_admin', 'doctor', 'staff'], true)) {
                return [
                    'error' => 'UNAUTHORIZED_ROLE',
                    'error_description' => 'This invitation role is not eligible for local credential activation.',
                ];
            }

            $tenantId = (int) $invitation->tenant_id;
            $invitedEmail = WorkforceInvitation::normalizeEmail((string) $invitation->email);
            $emailHmac = WorkforceInvitation::computeEmailHmac($invitedEmail);

            $user = User::withoutGlobalScopes()->where('email_lookup_hmac', $emailHmac)->lockForUpdate()->first();

            if ($user) {
                if ($user->hasCentralManagedIdentity()) {
                    return [
                        'error' => 'CENTRAL_SSO_REQUIRED',
                        'error_description' => 'This account authenticates through Xoftware X Single Sign-On. Sign in via SSO to accept your clinic invitation.',
                    ];
                }

                if (($user->status ?? 'active') !== 'active') {
                    return [
                        'error' => 'USER_ACCOUNT_INACTIVE',
                        'error_description' => 'Your account is currently inactive. Please contact your clinic administrator.',
                    ];
                }

                $existingMem = TenantMembership::where('tenant_id', $tenantId)
                    ->where('user_id', $user->id)
                    ->lockForUpdate()
                    ->first();
                if ($existingMem && $existingMem->status === 'suspended') {
                    return [
                        'error' => 'MEMBERSHIP_SUSPENDED',
                        'error_description' => 'Your membership in this clinic is suspended. Please contact your clinic administrator.',
                    ];
                }

                $user->update([
                    'first_name' => trim($validated['first_name']),
                    'last_name' => trim($validated['last_name']),
                    'password' => Hash::make($validated['password']),
                ]);
                $user->revokeRememberedAccess($request->hasSession() ? $request->session()->getId() : null);
            } else {
                $user = new User([
                    'first_name' => trim($validated['first_name']),
                    'last_name' => trim($validated['last_name']),
                    'role' => $invitation->role,
                    'status' => 'active',
                    'password' => Hash::make($validated['password']),
                ]);
                if (Schema::hasColumn('users', 'auth_origin')) {
                    $user->auth_origin = User::AUTH_ORIGIN_INVITED_LOCAL;
                }
                $user->setEmailAddress($invitedEmail);
                $user->save();
            }

            // Create/update TenantMembership
            TenantMembership::updateOrCreate(
                ['tenant_id' => $tenantId, 'user_id' => $user->id],
                [
                    'role' => $invitation->role,
                    'staff_category' => $invitation->staff_category,
                    'custom_role_id' => $this->resolveActiveInvitationCustomRoleId($invitation, $tenantId),
                    'primary_branch_id' => $invitation->primary_branch_id,
                    'capability_overrides' => $invitation->capability_overrides,
                    'status' => 'active',
                    'suspension_reason' => null,
                    'revoked_at' => null,
                    'revoked_by_user_id' => null,
                    'joined_at' => now(),
                ]
            );

            // Create/update BranchMemberships
            $branchRole = in_array($invitation->role, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $invitation->role;
            $branchIds = is_array($invitation->branch_ids) ? array_map('intval', $invitation->branch_ids) : [];

            $validBranches = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereIn('id', $branchIds)
                ->where('status', 'active')
                ->get();

            foreach ($validBranches as $b) {
                BranchMembership::updateOrCreate(
                    ['tenant_id' => $tenantId, 'branch_id' => $b->id, 'user_id' => $user->id],
                    ['role' => $branchRole, 'status' => 'active']
                );
            }

            $primaryBranch = $validBranches->firstWhere('id', $invitation->primary_branch_id) ?? $validBranches->first();

            // If doctor, ensure DentistProfile exists (unverified per Section 5)
            if ($invitation->role === 'doctor') {
                DentistProfile::firstOrCreate(
                    ['tenant_id' => $tenantId, 'user_id' => $user->id],
                    [
                        'license_number' => $invitation->license_number,
                        'specialization' => $invitation->specialization ?? 'General Clinical Dentistry',
                        'primary_branch_id' => $primaryBranch?->id,
                        'verification_status' => DentistProfile::STATUS_UNVERIFIED,
                        'queue_status' => 'available',
                        'can_prescribe' => false,
                        'can_supervise' => false,
                    ]
                );
            }

            // Mark invitation accepted
            $invitation->update([
                'status' => 'accepted',
                'accepted_at' => now(),
                'accepted_by_user_id' => $user->id,
            ]);

            return [
                'user' => $user,
                'primaryBranch' => $primaryBranch,
                'tenantId' => $tenantId,
                'invitation' => $invitation,
            ];
        });

        if (isset($outcome['error'])) {
            return redirect()->route('login', ['error' => $outcome['error']])
                ->with('error_description', $outcome['error_description']);
        }

        $user = $outcome['user'];
        $primaryBranch = $outcome['primaryBranch'];
        $tenantId = $outcome['tenantId'];
        $invitation = $outcome['invitation'];

        $this->capabilityResolver->invalidateUser((int) $user->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'workforce.invitation.setup_completed',
            tenantId: $tenantId,
            resourceType: 'workforce_invitation',
            resourceId: (int) $invitation->id,
            context: [
                'role' => $invitation->role,
                'email_masked' => $invitation->email_masked,
            ]
        );

        $request->session()->forget([
            'invitation_token',
            'invitation_clinic',
            'invitation_role',
            'invitation_category',
            'invitation_first_name',
            'invitation_last_name',
        ]);

        Auth::guard('web')->login($user);
        $request->session()->regenerate();
        $request->session()->put('active_tenant_id', $tenantId);
        if ($primaryBranch) {
            $request->session()->put('active_branch_id', (int) $primaryBranch->id);
        }

        return redirect()->route('home')->with('success', 'Account activated! Welcome to '.($invitation->tenant?->name ?? 'the clinic').'.');
    }

    /**
     * Update a clinic team member's local role, staff category, branch assignments, primary branch,
     * delegable capabilities, and local profile fields (Section 3, 6, 8).
     */
    public function updateMember(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $actorMembership = $actor?->getActiveTenantMembership($tenantId);
        if (! $actorMembership || ! in_array($actorMembership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to update team members.');
        }

        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->firstOrFail();
        $targetUser = User::findOrFail($userId);

        // Governance Rule 1: Clinic Owner protection — non-owner cannot alter an org_owner
        if ($targetMembership->role === 'org_owner' && $actorMembership->role !== 'org_owner') {
            abort(403, 'OWNER_PROTECTION: Only a Clinic Owner can modify another Clinic Owner membership.');
        }

        // Governance Rule 2: Branch Manager scope — actor must share an active branch with target & cannot modify admins
        $actorBranchIds = [];
        if ($actorMembership->role === 'branch_admin') {
            if (in_array($targetMembership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
                abort(403, 'UNAUTHORIZED_BRANCH_ADMIN: Branch Managers cannot modify Owners, Administrators, or other Branch Managers.');
            }

            $actorBranchIds = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->pluck('branch_id')
                ->map(fn ($id) => (int) $id)
                ->values()
                ->all();

            $sharesBranch = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $targetUser->id)
                ->where('status', 'active')
                ->whereIn('branch_id', $actorBranchIds ?: [0])
                ->exists();

            if (! $sharesBranch) {
                abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers can only update staff and doctors assigned to their own branch.');
            }
        }

        $validated = $request->validate([
            'first_name' => 'nullable|string|max:120',
            'last_name' => 'nullable|string|max:120',
            'email' => 'nullable|string|email|max:255',
            'phone' => 'nullable|string|max:40',
            'workforce_code' => 'nullable|string|max:40',
            'role' => 'nullable|string|in:org_owner,admin,branch_admin,doctor,staff',
            'staff_category' => 'nullable|string|in:clinic_owner,clinic_manager,dentist,receptionist,dental_assistant,administrative_staff',
            'primary_branch_id' => 'nullable|integer',
            'branch_ids' => 'nullable|array',
            'branch_ids.*' => 'integer',
            'custom_role_id' => 'nullable|integer',
            'operational_preset' => 'nullable|string|in:all_in_one,doctor_only,team_based,reception_only,custom',
            'capability_overrides' => 'nullable|array',
            'branch_capabilities' => 'nullable|array',
            'branch_capabilities.*.branch_id' => 'required|integer',
            'branch_capabilities.*.operational_preset' => 'nullable|string|in:all_in_one,doctor_only,team_based,reception_only,custom',
            'branch_capabilities.*.capability_overrides' => 'nullable|array',
        ]);

        // Governance Rule 3: Prevent self-escalation of role, custom role, operational preset, or capability overrides
        if ((int) $actor->id === (int) $targetUser->id) {
            if (isset($validated['role']) && $validated['role'] !== $targetMembership->role) {
                abort(403, 'SELF_ESCALATION_BLOCKED: Users cannot change or escalate their own clinic role.');
            }
            if (
                array_key_exists('custom_role_id', $validated)
                && (($validated['custom_role_id'] !== null && $validated['custom_role_id'] !== '') ? (int) $validated['custom_role_id'] : null)
                    !== ($targetMembership->custom_role_id ? (int) $targetMembership->custom_role_id : null)
            ) {
                abort(403, 'SELF_ESCALATION_BLOCKED: Users cannot change or escalate their own custom role.');
            }
            if (array_key_exists('capability_overrides', $validated)) {
                abort(403, 'SELF_ESCALATION_BLOCKED: Users cannot modify their own capability overrides.');
            }
            if (array_key_exists('operational_preset', $validated) && $validated['operational_preset'] !== $targetMembership->operational_preset) {
                abort(403, 'SELF_ESCALATION_BLOCKED: Users cannot modify their own operational preset.');
            }
            if (array_key_exists('branch_capabilities', $validated)) {
                abort(403, 'SELF_ESCALATION_BLOCKED: Users cannot modify their own branch capabilities.');
            }
        }

        // Governance Rule 4: Role assignment hierarchy
        $newRole = $validated['role'] ?? $targetMembership->role;
        if ($newRole === 'org_owner' && $actorMembership->role !== 'org_owner') {
            abort(403, 'PRIVILEGE_ESCALATION_BLOCKED: Only a Clinic Owner can grant Clinic Owner standing.');
        }
        if ($actorMembership->role === 'branch_admin' && in_array($newRole, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'PRIVILEGE_ESCALATION_BLOCKED: Branch Managers cannot assign administrative roles.');
        }

        // Doctor seat quota check if changing non-doctor to doctor
        $oldRole = (string) $targetMembership->role;
        $removedBranchIds = [];
        if ($newRole === 'doctor' && $oldRole !== 'doctor') {
            $quotas = $this->resolveTenantQuotas($tenantId);
            if ($quotas['used_doctors'] >= $quotas['max_doctors']) {
                abort(422, "DOCTOR_QUOTA_EXCEEDED: Your plan allows up to {$quotas['max_doctors']} dentist seats.");
            }
        }

        // SEC-S7-P1-05: Avoid mutating global User profile fields across tenants when target belongs to multiple clinics
        $belongsToOtherTenants = TenantMembership::where('user_id', $targetUser->id)
            ->where('tenant_id', '!=', $tenantId)
            ->exists();

        if (! $belongsToOtherTenants || (int) $actor->id === (int) $targetUser->id) {
            $userUpdates = [];
            if (! empty($validated['first_name'])) {
                $userUpdates['first_name'] = trim($validated['first_name']);
            }
            if (! empty($validated['last_name'])) {
                $userUpdates['last_name'] = trim($validated['last_name']);
            }
            if (array_key_exists('phone', $validated)) {
                $userUpdates['phone'] = $validated['phone'];
            }
            if (! empty($userUpdates)) {
                $targetUser->update($userUpdates);
            }
            if (! empty($validated['email'])) {
                $normalizedNewEmail = WorkforceInvitation::normalizeEmail($validated['email']);
                $newEmailHmac = WorkforceInvitation::computeEmailHmac($normalizedNewEmail);
                if ($newEmailHmac !== $targetUser->email_lookup_hmac) {
                    $conflict = User::withoutGlobalScopes()
                        ->where('email_lookup_hmac', $newEmailHmac)
                        ->where('id', '!=', $targetUser->id)
                        ->exists();
                    if ($conflict) {
                        abort(422, 'EMAIL_ALREADY_EXISTS: A user with this email address already exists.');
                    }
                    $targetUser->setEmailAddress($normalizedNewEmail);
                    $targetUser->save();
                }
            }
        }

        // Sync branch assignments if provided
        if (array_key_exists('branch_ids', $validated) && is_array($validated['branch_ids'])) {
            $requestedBranchIds = array_values(array_unique(array_map('intval', $validated['branch_ids'])));

            if ($actorMembership->role === 'branch_admin') {
                foreach ($requestedBranchIds as $reqBranchId) {
                    if (! in_array($reqBranchId, $actorBranchIds, true)) {
                        abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers can only assign memberships within their own branch.');
                    }
                }
            }

            $validBranchIds = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereIn('id', $requestedBranchIds ?: [0])
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->values()
                ->all();

            $branchRole = in_array($newRole, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $newRole;

            $deleteQuery = BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $targetUser->id)
                ->whereNotIn('branch_id', $validBranchIds ?: [0]);

            if ($actorMembership->role === 'branch_admin') {
                $deleteQuery->whereIn('branch_id', $actorBranchIds ?: [0]);
            }

            $removedBranchIds = (clone $deleteQuery)->pluck('branch_id')->map(fn ($id) => (int) $id)->unique()->values()->all();
            $deleteQuery->delete();

            foreach ($validBranchIds as $bId) {
                BranchMembership::updateOrCreate(
                    ['tenant_id' => $tenantId, 'branch_id' => $bId, 'user_id' => $targetUser->id],
                    ['role' => $branchRole, 'status' => 'active']
                );
            }
        }

        if (! empty($validated['primary_branch_id'])) {
            $requestedPrimaryBranchId = (int) $validated['primary_branch_id'];
            $primaryBranchBelongsToTenant = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $requestedPrimaryBranchId)
                ->exists();

            if (! $primaryBranchBelongsToTenant) {
                abort(403, 'CROSS_TENANT_BRANCH_DENIED: Primary branch does not belong to the active clinic.');
            }

            if ($actorMembership->role === 'branch_admin' && ! in_array($requestedPrimaryBranchId, $actorBranchIds, true)) {
                abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers cannot set primary branch outside their authorized branch.');
            }
        }

        $oldCustomRoleId = $targetMembership->custom_role_id ? (int) $targetMembership->custom_role_id : null;
        $oldOverrides = is_array($targetMembership->capability_overrides) ? $targetMembership->capability_overrides : null;
        $newCustomRoleId = $oldCustomRoleId;

        if (array_key_exists('custom_role_id', $validated)) {
            $resolvedCustomRole = $this->resolveAssignableCustomRole(
                $actor,
                $actorMembership,
                $tenantId,
                $validated['custom_role_id'],
                $targetMembership
            );
            $newCustomRoleId = $resolvedCustomRole?->id ? (int) $resolvedCustomRole->id : null;
        }

        $sanitizedOverrides = array_key_exists('capability_overrides', $validated)
            ? $this->sanitizeDelegableOverrides($validated['capability_overrides'], $actor, $actorMembership)
            : $targetMembership->capability_overrides;

        $targetMembership->update([
            'role' => $newRole,
            'staff_category' => $validated['staff_category'] ?? $targetMembership->staff_category,
            'custom_role_id' => $newCustomRoleId,
            'operational_preset' => array_key_exists('operational_preset', $validated) ? $validated['operational_preset'] : $targetMembership->operational_preset,
            'workforce_code' => $validated['workforce_code'] ?? $targetMembership->workforce_code,
            'primary_branch_id' => array_key_exists('primary_branch_id', $validated) ? $validated['primary_branch_id'] : $targetMembership->primary_branch_id,
            'capability_overrides' => $sanitizedOverrides,
        ]);

        // Keep existing branch presets aligned when updating top-level operational_preset without explicit branch overrides
        if (array_key_exists('operational_preset', $validated) && ! array_key_exists('branch_capabilities', $validated)) {
            BranchMembership::where('tenant_id', $tenantId)
                ->where('user_id', $targetUser->id)
                ->update(['operational_preset' => $validated['operational_preset']]);
        }

        // Sync branch-specific presets and capability overrides
        if (array_key_exists('branch_capabilities', $validated) && is_array($validated['branch_capabilities'])) {
            foreach ($validated['branch_capabilities'] as $bCap) {
                $bId = (int) $bCap['branch_id'];
                if ($actorMembership->role === 'branch_admin' && ! in_array($bId, $actorBranchIds, true)) {
                    abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers cannot modify capabilities for another branch.');
                }
                $bm = BranchMembership::where('tenant_id', $tenantId)
                    ->where('user_id', $targetUser->id)
                    ->where('branch_id', $bId)
                    ->first();
                if ($bm) {
                    $bmUpdates = [];
                    if (array_key_exists('operational_preset', $bCap)) {
                        $bmUpdates['operational_preset'] = $bCap['operational_preset'];
                    }
                    if (array_key_exists('capability_overrides', $bCap)) {
                        $bmUpdates['capability_overrides'] = $this->sanitizeDelegableOverrides($bCap['capability_overrides'], $actor, $actorMembership);
                    }
                    if (! empty($bmUpdates)) {
                        $bm->update($bmUpdates);
                    }
                }
            }
        }

        // If promoted to doctor, ensure unverified DentistProfile exists
        if ($newRole === 'doctor') {
            DentistProfile::firstOrCreate(
                ['tenant_id' => $tenantId, 'user_id' => $targetUser->id],
                [
                    'specialization' => 'General Dentistry',
                    'verification_status' => DentistProfile::STATUS_UNVERIFIED,
                    'can_prescribe' => false,
                    'can_supervise' => false,
                ]
            );
        }

        $this->capabilityResolver->invalidateUser((int) $targetUser->id);
        $this->capabilityResolver->clearCache();

        $actionItemService = app(ActionItemService::class);
        foreach ($removedBranchIds as $removedBranchId) {
            $actionItemService->releaseTasksForDeactivatedUser($tenantId, (int) $targetUser->id, (int) $actor->id, 'Branch access removed.', $removedBranchId);
            RedisPubSubPublisher::publish('dentra:sse:revoke', [
                'type' => 'user',
                'id' => (int) $targetUser->id,
                'tenant_id' => $tenantId,
                'branch_id' => $removedBranchId,
                'reason' => 'branch_unassigned',
            ]);
        }

        if (
            $oldRole !== $newRole
            || $oldCustomRoleId !== $newCustomRoleId
            || array_key_exists('capability_overrides', $validated)
            || array_key_exists('branch_capabilities', $validated)
        ) {
            if ($oldRole !== $newRole) {
                $actionItemService->releaseTasksForDeactivatedUser($tenantId, (int) $targetUser->id, (int) $actor->id, 'Clinic role updated.');
            }
            RedisPubSubPublisher::publish('dentra:sse:revoke', [
                'type' => 'user',
                'id' => (int) $targetUser->id,
                'tenant_id' => $tenantId,
                'reason' => 'permissions_updated',
            ]);
        }

        if ($oldCustomRoleId !== $newCustomRoleId) {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: $newCustomRoleId !== null ? 'workforce.custom_role.assigned' : 'workforce.custom_role.removed',
                tenantId: $tenantId,
                resourceType: 'tenant_membership',
                resourceId: (int) $targetMembership->id,
                context: [
                    'target_user_id' => (int) $targetUser->id,
                    'previous_custom_role_id' => $oldCustomRoleId,
                    'custom_role_id' => $newCustomRoleId,
                ]
            );
        }

        if (array_key_exists('capability_overrides', $validated) && $sanitizedOverrides !== $oldOverrides) {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'workforce.capability_overrides.updated',
                tenantId: $tenantId,
                resourceType: 'tenant_membership',
                resourceId: (int) $targetMembership->id,
                context: [
                    'target_user_id' => (int) $targetUser->id,
                    'capability_overrides' => $sanitizedOverrides ?? [],
                ]
            );
        }

        if (array_key_exists('operational_preset', $validated)) {
            app(SecurityAuditService::class)->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'workforce.preset.applied',
                tenantId: $tenantId,
                resourceType: 'tenant_membership',
                resourceId: (int) $targetMembership->id,
                context: [
                    'target_user_id' => (int) $targetUser->id,
                    'preset' => $validated['operational_preset'],
                ]
            );
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'workforce.member.updated',
            tenantId: $tenantId,
            resourceType: 'tenant_membership',
            resourceId: (int) $targetMembership->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'role' => $targetMembership->role,
                'staff_category' => $targetMembership->staff_category,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'membership' => $targetMembership->fresh(),
                'message' => "Updated team member {$targetUser->name}.",
            ]);
        }

        return redirect()->back()->with('success', "Updated team member {$targetUser->name}.");
    }

    /**
     * Dedicated capability and operational preset editor for workforce members.
     */
    public function updateMemberCapabilities(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        return $this->updateMember($request, $userId);
    }

    /**
     * Suspend a clinic member's local access immediately while preserving all historical clinical/financial records.
     */
    public function suspendMember(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $actorMembership = $actor?->getActiveTenantMembership($tenantId);
        if (! $actorMembership || ! in_array($actorMembership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to suspend team members.');
        }

        if ((int) $actor->id === (int) $userId) {
            abort(403, 'CANNOT_SUSPEND_SELF: You cannot suspend your own active session.');
        }

        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->firstOrFail();

        if ($targetMembership->role === 'org_owner') {
            if ($actorMembership->role !== 'org_owner') {
                abort(403, 'OWNER_PROTECTION: An Administrator cannot suspend a Clinic Owner.');
            }

            $remainingOwners = TenantMembership::where('tenant_id', $tenantId)
                ->where('role', 'org_owner')
                ->where('status', 'active')
                ->where('id', '!=', $targetMembership->id)
                ->count();
            if ($remainingOwners === 0) {
                abort(422, 'CANNOT_SUSPEND_LAST_OWNER: Cannot suspend the last active Clinic Owner.');
            }
        }

        $validated = $request->validate([
            'reason' => 'nullable|string|max:255',
        ]);

        $targetMembership->update([
            'status' => 'suspended',
            'suspension_reason' => $validated['reason'] ?? 'Suspended by Clinic Administration',
        ]);

        $this->capabilityResolver->invalidateUser($userId);
        User::find($userId)?->revokeRememberedAccess();

        app(ActionItemService::class)
            ->releaseTasksForDeactivatedUser($tenantId, $userId, (int) $actor->id, 'Suspended by Clinic Administration');
        RedisPubSubPublisher::publish('dentra:sse:revoke', [
            'type' => 'user',
            'id' => (int) $userId,
            'tenant_id' => $tenantId,
            'reason' => 'member_suspended',
        ]);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'workforce.member.suspended',
            tenantId: $tenantId,
            resourceType: 'tenant_membership',
            resourceId: (int) $targetMembership->id,
            context: [
                'target_user_id' => $userId,
                'reason' => $targetMembership->suspension_reason,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'status' => 'suspended',
                'message' => 'Team member clinic access suspended.',
            ]);
        }

        return redirect()->back()->with('success', 'Team member clinic access suspended.');
    }

    /**
     * Restore a suspended or inactive clinic member's local access.
     */
    public function restoreMember(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $actorMembership = $actor?->getActiveTenantMembership($tenantId);
        if (! $actorMembership || ! in_array($actorMembership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to restore team members.');
        }

        if ((int) $actor->id === (int) $userId) {
            abort(403, 'CANNOT_RESTORE_SELF: You cannot restore your own membership.');
        }

        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->firstOrFail();

        if ($targetMembership->role === 'org_owner' && $actorMembership->role !== 'org_owner') {
            abort(403, 'OWNER_PROTECTION: An Administrator cannot restore a Clinic Owner membership.');
        }

        if ($targetMembership->status !== 'active') {
            $quotas = $this->resolveTenantQuotas($tenantId);
            if ($quotas['used_users'] >= $quotas['max_users']) {
                abort(422, "SEAT_QUOTA_EXCEEDED: Cannot restore member because all {$quotas['max_users']} plan seats are currently occupied.");
            }
        }

        $targetMembership->update([
            'status' => 'active',
            'suspension_reason' => null,
            'revoked_at' => null,
            'revoked_by_user_id' => null,
        ]);

        BranchMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->update(['status' => 'active']);

        $this->capabilityResolver->invalidateUser($userId);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'workforce.member.restored',
            tenantId: $tenantId,
            resourceType: 'tenant_membership',
            resourceId: (int) $targetMembership->id,
            context: [
                'target_user_id' => $userId,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'status' => 'active',
                'message' => 'Team member clinic access restored.',
            ]);
        }

        return redirect()->back()->with('success', 'Team member clinic access restored.');
    }

    /**
     * Revoke a member's clinic membership while preserving all historical encounters, invoices, and audit trails.
     */
    public function revokeMember(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $actorMembership = $actor?->getActiveTenantMembership($tenantId);
        if (! $actorMembership || ! in_array($actorMembership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to revoke clinic membership.');
        }

        if ((int) $actor->id === (int) $userId) {
            abort(403, 'CANNOT_REVOKE_SELF: You cannot revoke your own clinic membership.');
        }

        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->firstOrFail();

        if ($targetMembership->role === 'org_owner') {
            if ($actorMembership->role !== 'org_owner') {
                abort(403, 'OWNER_PROTECTION: An Administrator cannot revoke a Clinic Owner membership.');
            }

            $remainingOwners = TenantMembership::where('tenant_id', $tenantId)
                ->where('role', 'org_owner')
                ->where('status', 'active')
                ->where('id', '!=', $targetMembership->id)
                ->count();
            if ($remainingOwners === 0) {
                abort(422, 'CANNOT_REMOVE_LAST_OWNER: Cannot remove the last active Clinic Owner.');
            }
        }

        $targetMembership->update([
            'status' => 'inactive',
            'revoked_at' => now(),
            'revoked_by_user_id' => $actor->id,
        ]);

        BranchMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->update(['status' => 'inactive']);

        $dentistProfile = DentistProfile::where('tenant_id', $tenantId)->where('user_id', $userId)->first();
        if ($dentistProfile && $dentistProfile->isVerified()) {
            $dentistProfile->revoke($actor);
        }

        $this->capabilityResolver->invalidateUser($userId);
        User::find($userId)?->revokeRememberedAccess();

        app(ActionItemService::class)
            ->releaseTasksForDeactivatedUser($tenantId, $userId, (int) $actor->id, 'Clinic membership revoked');
        RedisPubSubPublisher::publish('dentra:sse:revoke', [
            'type' => 'user',
            'id' => (int) $userId,
            'tenant_id' => $tenantId,
            'reason' => 'member_revoked',
        ]);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'workforce.member.revoked',
            tenantId: $tenantId,
            resourceType: 'tenant_membership',
            resourceId: (int) $targetMembership->id,
            context: [
                'target_user_id' => $userId,
                'previous_role' => $targetMembership->role,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'status' => 'inactive',
                'message' => 'Clinic membership revoked. Historical clinical and financial records remain preserved.',
            ]);
        }

        return redirect()->back()->with('success', 'Clinic membership revoked.');
    }

    /**
     * Reset a clinic member's local password or initiate password reset dispatch.
     * Enforces strict OIDC boundary: external-only accounts cannot have local passwords created or reset from DENTRA.
     */
    public function resetMemberPassword(Request $request, int $userId): JsonResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $actorMembership = $actor?->getActiveTenantMembership($tenantId);
        if (! $actorMembership || ! in_array($actorMembership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to reset team passwords.');
        }

        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->firstOrFail();

        $targetUser = User::withoutGlobalScopes()->findOrFail($userId);

        // SEC-DENTRA-057: Prevent clinic A admins from invalidating/disrupting password reset tokens for shared multi-tenant local users.
        $belongsToOtherTenants = TenantMembership::where('user_id', $targetUser->id)
            ->where('tenant_id', '!=', $tenantId)
            ->exists();
        if ($belongsToOtherTenants && (int) $actor->id !== (int) $targetUser->id) {
            return response()->json([
                'success' => false,
                'is_multi_tenant_protected' => true,
                'message' => 'This account belongs to multiple clinic organizations. Password resets for shared accounts must be initiated by the user directly.',
            ], 422);
        }

        if ($targetUser->hasCentralManagedIdentity()) {
            return response()->json([
                'success' => false,
                'is_oidc_only' => true,
                'message' => 'This account authenticates exclusively through Xoftware X Single Sign-On. External credentials cannot be reset from DENTRA. Please instruct the user to manage their credentials through the Xoftware X Identity Provider.',
            ], 422);
        }

        // Generate standard single-use password reset token
        Password::broker()->deleteToken($targetUser);
        $token = Password::broker()->createToken($targetUser);
        $resetUrl = url('/reset-password/'.$token.'?email='.urlencode($targetUser->email));

        $emailSent = false;
        $deliveryId = null;
        $deliveryStatus = null;
        $deliveryError = null;
        try {
            $clinicName = TenantContext::current()->getTenant()?->name ?? 'DENTRA Clinic';
            $delivery = app(TransactionalEmailService::class)->dispatchPasswordResetEmail(
                targetUser: $targetUser,
                resetUrl: $resetUrl,
                requestedByLabel: (string) $actor->name,
                clinicName: $clinicName,
                tenantId: $tenantId,
                actorUserId: (int) $actor->id
            );
            $deliveryId = $delivery->id;
            $deliveryStatus = $delivery->status;
            $deliveryError = $delivery->last_error;
            $emailSent = $delivery->status !== 'failed_terminal';
        } catch (\Throwable $e) {
            $deliveryStatus = 'failed_terminal';
            $deliveryError = $e->getMessage();
            Log::warning('Staff password reset email dispatch failed: '.$e->getMessage());
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'clinic_admin',
            actorId: (int) $actor->id,
            action: 'staff.password_reset_dispatched',
            tenantId: $tenantId,
            resourceType: 'user',
            resourceId: (string) $targetUser->id,
            context: [
                'target_email_masked' => TransactionalEmailService::maskEmail($targetUser->email),
                'email_sent' => $emailSent,
                'delivery_id' => $deliveryId,
                'delivery_status' => $deliveryStatus,
                'is_oidc_only' => false,
            ]
        );

        return response()->json([
            'success' => true,
            'is_oidc_only' => false,
            'email_sent' => $emailSent,
            'delivery_id' => $deliveryId,
            'delivery_status' => $deliveryStatus,
            'message' => $emailSent
                ? "Password reset instructions have been queued for {$targetUser->email}."
                : ('Password reset link generated, but email delivery failed: '.($deliveryError ?: 'Check member email configuration.')),
        ]);
    }

    public function storeCustomRole(Request $request, CustomRoleService $customRoleService): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();
        $customRoleService->assertOwnerCanManageRoles($actor, $tenantId);

        $validated = $request->validate([
            'name' => 'required|string|max:80',
            'description' => 'nullable|string|max:255',
            'permissions' => 'present|array',
            'permissions.*' => 'string|max:80',
        ]);

        $role = $customRoleService->create($actor, $tenantId, $validated);
        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'custom_role' => $role,
                'message' => "Created custom role '{$role->name}'.",
            ], 201);
        }

        return redirect()->back()->with('success', "Created custom role '{$role->name}'.");
    }

    public function updateCustomRole(Request $request, int $roleId, CustomRoleService $customRoleService): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();
        $customRoleService->assertOwnerCanManageRoles($actor, $tenantId);

        $role = CustomRole::where('tenant_id', $tenantId)->where('id', $roleId)->firstOrFail();

        $validated = $request->validate([
            'name' => 'sometimes|required|string|max:80',
            'description' => 'nullable|string|max:255',
            'permissions' => 'sometimes|array',
            'permissions.*' => 'string|max:80',
        ]);

        $updated = $customRoleService->update($actor, $tenantId, $role, $validated);
        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'custom_role' => $updated,
                'message' => "Updated custom role '{$updated->name}'.",
            ]);
        }

        return redirect()->back()->with('success', "Updated custom role '{$updated->name}'.");
    }

    public function duplicateCustomRole(Request $request, int $roleId, CustomRoleService $customRoleService): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();
        $customRoleService->assertOwnerCanManageRoles($actor, $tenantId);

        $role = CustomRole::where('tenant_id', $tenantId)->where('id', $roleId)->firstOrFail();
        $copy = $customRoleService->duplicate($actor, $tenantId, $role);

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'custom_role' => $copy,
                'message' => "Duplicated custom role as '{$copy->name}'.",
            ], 201);
        }

        return redirect()->back()->with('success', "Duplicated custom role as '{$copy->name}'.");
    }

    public function archiveCustomRole(Request $request, int $roleId, CustomRoleService $customRoleService): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();
        $customRoleService->assertOwnerCanManageRoles($actor, $tenantId);

        $role = CustomRole::where('tenant_id', $tenantId)->where('id', $roleId)->firstOrFail();
        $archived = $customRoleService->archive($actor, $tenantId, $role);
        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'custom_role' => $archived,
                'message' => "Archived custom role '{$archived->name}'.",
            ]);
        }

        return redirect()->back()->with('success', "Archived custom role '{$archived->name}'.");
    }

    public function restoreCustomRole(Request $request, int $roleId, CustomRoleService $customRoleService): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();
        $customRoleService->assertOwnerCanManageRoles($actor, $tenantId);

        $role = CustomRole::where('tenant_id', $tenantId)->where('id', $roleId)->firstOrFail();
        $restored = $customRoleService->restore($actor, $tenantId, $role);
        $this->capabilityResolver->invalidateTenant($tenantId);
        $this->capabilityResolver->clearCache();

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'custom_role' => $restored,
                'message' => "Restored custom role '{$restored->name}'.",
            ]);
        }

        return redirect()->back()->with('success', "Restored custom role '{$restored->name}'.");
    }

    /**
     * Resolve and validate a tenant custom role assignment, blocking cross-tenant, archived, and privilege-escalating assignments.
     */
    private function resolveAssignableCustomRole(
        User $actor,
        TenantMembership $actorMembership,
        int $tenantId,
        mixed $rawCustomRoleId,
        ?TenantMembership $targetMembership = null
    ): ?CustomRole {
        if ($rawCustomRoleId === null || $rawCustomRoleId === '') {
            return null;
        }

        $role = CustomRole::where('tenant_id', $tenantId)
            ->where('id', (int) $rawCustomRoleId)
            ->first();

        if (! $role) {
            abort(422, 'INVALID_CUSTOM_ROLE: Selected custom role does not belong to this clinic.');
        }

        if (! $role->isActive()) {
            abort(422, 'ARCHIVED_CUSTOM_ROLE_FORBIDDEN: Archived custom roles cannot be assigned.');
        }

        if ($targetMembership && (int) $actor->id === (int) $targetMembership->user_id && (int) $role->id !== (int) ($targetMembership->custom_role_id ?? 0)) {
            abort(403, 'SELF_ESCALATION_BLOCKED: Users cannot assign or escalate their own custom role.');
        }

        if ($actorMembership->role !== 'org_owner') {
            $tenantCtx = TenantContext::current();
            $branchCtx = BranchContext::current();
            foreach ($role->permissions ?? [] as $perm) {
                if (! $this->capabilityResolver->can($actor, (string) $perm, $tenantCtx, $branchCtx)) {
                    abort(403, "PRIVILEGE_ESCALATION_BLOCKED: You cannot assign a custom role containing '{$perm}' because you do not hold that permission.");
                }
            }
        }

        return $role;
    }

    private function resolveActiveInvitationCustomRoleId(WorkforceInvitation $invitation, int $tenantId): ?int
    {
        if (! $invitation->custom_role_id) {
            return null;
        }

        $activeId = CustomRole::where('tenant_id', $tenantId)
            ->where('id', (int) $invitation->custom_role_id)
            ->where('status', CustomRole::STATUS_ACTIVE)
            ->value('id');

        return $activeId ? (int) $activeId : null;
    }

    /**
     * Sanitize per-member capability overrides.
     * Explicit false restrictions apply across any delegable/custom-role workflow key;
     * explicit true additions remain restricted to non-clinical delegable keys that the actor holds.
     *
     * @param  array<string, mixed>|null  $overrides
     * @return array<string, bool>|null
     */
    private function sanitizeDelegableOverrides(?array $overrides, ?User $actor = null, ?TenantMembership $actorMembership = null): ?array
    {
        if (! is_array($overrides) || empty($overrides)) {
            return null;
        }

        $clean = [];
        $tenantCtx = TenantContext::current();
        $branchCtx = BranchContext::current();

        foreach ($overrides as $cap => $val) {
            if (! is_string($cap)) {
                continue;
            }

            if ($val === false) {
                if (in_array($cap, CapabilityResolverService::CUSTOM_ROLE_DELEGABLE_CAPABILITIES, true)) {
                    $clean[$cap] = false;
                }

                continue;
            }

            if (
                in_array($cap, CapabilityResolverService::DELEGABLE_CAPABILITIES, true)
                && ! in_array($cap, CapabilityResolverService::CLINICAL_CAPABILITIES, true)
            ) {
                if (
                    $val
                    && $actor !== null
                    && $actorMembership !== null
                    && $actorMembership->role !== 'org_owner'
                    && $tenantCtx !== null
                    && ! $this->capabilityResolver->can($actor, $cap, $tenantCtx, $branchCtx)
                ) {
                    abort(403, "PRIVILEGE_ESCALATION_BLOCKED: You cannot delegate '{$cap}' because you do not hold that permission.");
                }
                $clean[$cap] = (bool) $val;
            }
        }

        return empty($clean) ? null : $clean;
    }

    /**
     * Update professional credentials for a dentist (license, specialization, prescribing/supervising flags,
     * chair assignment, payment collection flag, queue status, expiry date, and leave dates).
     * Strictly requires authorized Clinic Administrator standing. Manually entering PRC license number
     * records metadata only and does NOT grant verified standing without administrative verification.
     */
    public function updateDentistCredentials(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Invariant: Clinician cannot self-assign prescribing authority or edit credentials without admin standing
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_CREDENTIALER: Clinic Administrator standing required to manage doctor credentials.');
        }

        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        $branchCtx = BranchContext::current();
        $branchMode = $branchCtx?->getOperationsMode() ?? 'inherited';
        $effectiveMode = ($branchMode && $branchMode !== 'inherited') ? $branchMode : ($tenant?->operations_mode ?? 'team_based');
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        // Invariant: Clinicians cannot self-approve restricted privileges or edit their own credentials in team-based clinics
        if ((int) $actor->id === (int) $userId && ! $isSoloPractice) {
            abort(403, 'CLINICIAN_CANNOT_SELF_APPROVE_CREDENTIALS: Clinicians cannot modify or self-approve their own clinical credentials.');
        }

        $targetUser = User::findOrFail($userId);
        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $targetUser->id)
            ->where('status', 'active')
            ->first();

        $allowedTargetRoles = $isSoloPractice ? ['doctor', 'org_owner', 'admin', 'branch_admin'] : ['doctor'];
        if (! $targetMembership || ! in_array($targetMembership->role, $allowedTargetRoles, true)) {
            abort(403, 'CROSS_TENANT_OR_NON_DOCTOR_DENIED: Target user must hold an active doctor membership in this clinic.');
        }

        $validated = $request->validate([
            'license_number' => 'required|string|max:100',
            'specialization' => 'nullable|string|max:100',
            'can_prescribe' => 'nullable|boolean',
            'can_supervise' => 'nullable|boolean',
            'can_collect_payments' => 'nullable|boolean',
            'chair_assignment' => 'nullable|string|max:60',
            'primary_branch_id' => 'nullable|integer',
            'queue_status' => 'nullable|string|in:available,busy,on_break,offline',
            'expires_at' => 'nullable|date',
            'leave_dates' => 'nullable|array',
            'leave_dates.*' => 'date_format:Y-m-d',
        ]);

        if (! empty($validated['primary_branch_id'])) {
            $branchExists = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', (int) $validated['primary_branch_id'])
                ->exists();
            if (! $branchExists) {
                abort(403, 'CROSS_TENANT_BRANCH_DENIED: Primary branch does not belong to the active clinic.');
            }
        }

        $profile = DentistProfile::firstOrCreate(
            ['tenant_id' => $tenantId, 'user_id' => $targetUser->id],
            [
                'specialization' => 'General Dentistry',
                'can_prescribe' => false,
                'can_supervise' => false,
            ]
        );

        $newLicense = trim($validated['license_number']);
        if (DentistProfile::isSoloLicenseMarker($newLicense)) {
            throw ValidationException::withMessages([
                'license_number' => ['Reserved internal solo-practice markers cannot be entered as a PRC registration number.'],
            ]);
        }

        $licenseChanged = ((string) $profile->license_number !== $newLicense);

        if ($licenseChanged) {
            $profile->resetVerification($actor);
        }

        // Clinical Governance: Prescribing authority cannot be granted automatically on manual license number entry
        // It requires verified professional licensing standing and an unexpired license date
        $nextExpiresAt = array_key_exists('expires_at', $validated) ? $validated['expires_at'] : $profile->expires_at;
        $isExpired = $nextExpiresAt !== null && now()->greaterThanOrEqualTo(CarbonImmutable::parse($nextExpiresAt));
        $wantsPrescribe = (bool) ($validated['can_prescribe'] ?? false);
        $canPrescribe = (! $licenseChanged && ! $isExpired && $profile->isVerified()) ? $wantsPrescribe : false;

        $profile->update([
            'license_number' => $newLicense,
            'specialization' => $validated['specialization'] ?? $profile->specialization,
            'can_prescribe' => $canPrescribe,
            'can_supervise' => (bool) ($validated['can_supervise'] ?? false),
            'can_collect_payments' => array_key_exists('can_collect_payments', $validated) ? (bool) $validated['can_collect_payments'] : (bool) $profile->can_collect_payments,
            'chair_assignment' => array_key_exists('chair_assignment', $validated) ? $validated['chair_assignment'] : $profile->chair_assignment,
            'primary_branch_id' => array_key_exists('primary_branch_id', $validated) ? $validated['primary_branch_id'] : $profile->primary_branch_id,
            'queue_status' => $validated['queue_status'] ?? ($profile->queue_status ?: 'available'),
            'expires_at' => array_key_exists('expires_at', $validated) ? $validated['expires_at'] : $profile->expires_at,
            'leave_dates' => array_key_exists('leave_dates', $validated) ? array_values(array_unique($validated['leave_dates'] ?? [])) : $profile->leave_dates,
        ]);

        $this->capabilityResolver->invalidateUser((int) $targetUser->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_credentials.updated',
            tenantId: $tenantId,
            resourceType: 'dentist_profile',
            resourceId: (int) $profile->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'can_prescribe' => (bool) $profile->can_prescribe,
                'can_supervise' => (bool) $profile->can_supervise,
                'can_collect_payments' => (bool) $profile->can_collect_payments,
                'verification_status' => $profile->verification_status,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'profile' => $profile->fresh(), 'message' => 'Dentist credentials updated.']);
        }

        return redirect()->back()->with('success', 'Dentist credentials updated.');
    }

    /**
     * Configure a dentist's branch-specific weekly schedule and leave/unavailable dates (Section 5).
     */
    public function updateDentistSchedule(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to manage doctor schedules.');
        }

        $targetUser = User::findOrFail($userId);
        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $targetUser->id)
            ->where('status', 'active')
            ->first();

        if (! $targetMembership) {
            abort(403, 'CROSS_TENANT_OR_INACTIVE_DENIED: Target user must hold an active workforce membership in this clinic.');
        }

        $validated = $request->validate([
            'branch_id' => 'required|integer',
            'mon_working' => 'required|boolean',
            'mon_start' => 'required|string|max:8',
            'mon_end' => 'required|string|max:8',
            'tue_working' => 'required|boolean',
            'tue_start' => 'required|string|max:8',
            'tue_end' => 'required|string|max:8',
            'wed_working' => 'required|boolean',
            'wed_start' => 'required|string|max:8',
            'wed_end' => 'required|string|max:8',
            'thu_working' => 'required|boolean',
            'thu_start' => 'required|string|max:8',
            'thu_end' => 'required|string|max:8',
            'fri_working' => 'required|boolean',
            'fri_start' => 'required|string|max:8',
            'fri_end' => 'required|string|max:8',
            'sat_working' => 'required|boolean',
            'sat_start' => 'required|string|max:8',
            'sat_end' => 'required|string|max:8',
            'sun_working' => 'required|boolean',
            'sun_start' => 'required|string|max:8',
            'sun_end' => 'required|string|max:8',
            'lunch_start' => 'nullable|string|max:8',
            'lunch_end' => 'nullable|string|max:8',
            'slot_duration_minutes' => 'nullable|integer|min:10|max:180',
            'appointment_buffer_minutes' => 'nullable|integer|min:0|max:60',
            'max_patients_per_day' => 'nullable|integer|min:1|max:100',
            'leave_dates' => 'nullable|array',
            'leave_dates.*' => 'date_format:Y-m-d',
        ]);

        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->findOrFail((int) $validated['branch_id']);

        $timeErrors = [];
        foreach (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as $day) {
            if (! empty($validated["{$day}_working"])) {
                $start = substr(trim((string) $validated["{$day}_start"]), 0, 5);
                $end = substr(trim((string) $validated["{$day}_end"]), 0, 5);
                if ($end <= $start) {
                    $timeErrors["{$day}_end"] = strtoupper($day)." shift end time ({$end}) must be after start time ({$start}).";
                }
            }
        }
        $lunchStart = ! empty($validated['lunch_start']) ? substr(trim((string) $validated['lunch_start']), 0, 5) : null;
        $lunchEnd = ! empty($validated['lunch_end']) ? substr(trim((string) $validated['lunch_end']), 0, 5) : null;
        if ($lunchStart && $lunchEnd && $lunchEnd <= $lunchStart) {
            $timeErrors['lunch_end'] = "Lunch/break end time ({$lunchEnd}) must be after start time ({$lunchStart}).";
        }
        if (! empty($timeErrors)) {
            throw ValidationException::withMessages($timeErrors);
        }

        if ($membership->role === 'branch_admin') {
            $actorHasBranch = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branch->id)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->exists();
            if (! $actorHasBranch) {
                abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers can only update schedules for their own assigned branch.');
            }
        }

        $schedule = DentistSchedule::withoutGlobalScopes()->updateOrCreate(
            [
                'tenant_id' => $tenantId,
                'dentist_user_id' => $targetUser->id,
                'branch_id' => $branch->id,
            ],
            [
                'mon_working' => (bool) $validated['mon_working'],
                'mon_start' => $validated['mon_start'],
                'mon_end' => $validated['mon_end'],
                'tue_working' => (bool) $validated['tue_working'],
                'tue_start' => $validated['tue_start'],
                'tue_end' => $validated['tue_end'],
                'wed_working' => (bool) $validated['wed_working'],
                'wed_start' => $validated['wed_start'],
                'wed_end' => $validated['wed_end'],
                'thu_working' => (bool) $validated['thu_working'],
                'thu_start' => $validated['thu_start'],
                'thu_end' => $validated['thu_end'],
                'fri_working' => (bool) $validated['fri_working'],
                'fri_start' => $validated['fri_start'],
                'fri_end' => $validated['fri_end'],
                'sat_working' => (bool) $validated['sat_working'],
                'sat_start' => $validated['sat_start'],
                'sat_end' => $validated['sat_end'],
                'sun_working' => (bool) $validated['sun_working'],
                'sun_start' => $validated['sun_start'],
                'sun_end' => $validated['sun_end'],
                'lunch_start' => $validated['lunch_start'] ?? '12:00',
                'lunch_end' => $validated['lunch_end'] ?? '13:00',
                'slot_duration_minutes' => (int) ($validated['slot_duration_minutes'] ?? 60),
                'appointment_buffer_minutes' => (int) ($validated['appointment_buffer_minutes'] ?? 0),
                'max_patients_per_day' => (int) ($validated['max_patients_per_day'] ?? 16),
            ]
        );

        if (array_key_exists('leave_dates', $validated) && in_array($targetMembership->role, ['doctor', 'org_owner', 'admin', 'branch_admin'], true)) {
            $profile = DentistProfile::firstOrCreate(
                ['tenant_id' => $tenantId, 'user_id' => $targetUser->id],
                ['specialization' => 'General Dentistry', 'can_prescribe' => false, 'can_supervise' => false]
            );
            $profile->update([
                'leave_dates' => array_values(array_unique($validated['leave_dates'] ?? [])),
            ]);
        }

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_schedule.updated',
            tenantId: $tenantId,
            resourceType: 'dentist_schedule',
            resourceId: (int) $schedule->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'branch_id' => (int) $branch->id,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'schedule' => $schedule,
                'message' => "Updated weekly schedule for {$targetUser->name} at {$branch->name}.",
            ]);
        }

        return redirect()->back()->with('success', "Updated weekly schedule for {$targetUser->name} at {$branch->name}.");
    }

    /**
     * Verify a doctor's credentials and clinical standing.
     */
    public function verifyDentist(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_CREDENTIALER: Clinic Administrator standing required to verify credentials.');
        }

        $targetUser = User::findOrFail($userId);
        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $targetUser->id)
            ->where('status', 'active')
            ->first();
        $allowedTargetRoles = ['doctor', 'org_owner', 'admin', 'branch_admin'];
        if (! $targetMembership || ! in_array($targetMembership->role, $allowedTargetRoles, true)) {
            abort(403, 'CROSS_TENANT_OR_NON_DOCTOR_DENIED: Target user must hold an active doctor membership in this clinic.');
        }
        $profile = DentistProfile::where('tenant_id', $tenantId)->where('user_id', $targetUser->id)->firstOrFail();

        // Domain method enforces doctor cannot self-verify and platform admin cannot verify
        try {
            $profile->verify($actor);
        } catch (\DomainException $e) {
            $domainCode = $e->getMessage();
            if ($domainCode === 'DENTIST_CANNOT_SELF_VERIFY') {
                abort(403, 'DENTIST_CANNOT_SELF_VERIFY: Doctors cannot verify their own clinical credentials.');
            }
            if (in_array($domainCode, ['DENTIST_LICENSE_NUMBER_REQUIRED', 'DENTIST_CREDENTIAL_EXPIRED'], true)) {
                $humanMessage = $domainCode === 'DENTIST_LICENSE_NUMBER_REQUIRED'
                    ? 'A valid PRC license number must be saved before verifying this doctor.'
                    : 'Cannot verify credentials because the doctor license expiration date is in the past.';

                if ($request->wantsJson()) {
                    return response()->json([
                        'success' => false,
                        'error' => $domainCode,
                        'message' => $humanMessage,
                    ], 422);
                }

                return redirect()->back()->with('error', $humanMessage);
            }

            throw $e;
        }

        // Prescribing authority requires explicit grant; verification alone never silently enables prescribing
        $canPrescribe = $request->has('can_prescribe') ? $request->boolean('can_prescribe') : (bool) $profile->can_prescribe;
        $profile->update(['can_prescribe' => $canPrescribe]);

        $this->capabilityResolver->invalidateUser((int) $targetUser->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_credentials.verified',
            tenantId: $tenantId,
            resourceType: 'dentist_profile',
            resourceId: (int) $profile->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'license_number' => $profile->license_number,
                'can_prescribe' => (bool) $profile->can_prescribe,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'message' => "Doctor {$targetUser->name} credentials verified."]);
        }

        return redirect()->back()->with('success', "Doctor {$targetUser->name} credentials verified.");
    }

    /**
     * Reject doctor PRC credentials with documented reason and audit trail.
     */
    public function rejectDentistCredentials(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_CREDENTIALER: Clinic Administrator standing required to review credentials.');
        }

        $validated = $request->validate([
            'reason' => 'required|string|min:5|max:500',
        ]);

        $targetUser = User::findOrFail($userId);
        $profile = DentistProfile::where('tenant_id', $tenantId)->where('user_id', $targetUser->id)->firstOrFail();

        $profile->reject($actor, $validated['reason']);

        $this->capabilityResolver->invalidateUser((int) $targetUser->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_credentials.rejected',
            tenantId: $tenantId,
            resourceType: 'dentist_profile',
            resourceId: (int) $profile->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'reason' => $validated['reason'],
                'reviewer_id' => (int) $actor->id,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => "Doctor credentials for '{$targetUser->name}' marked rejected.",
                'profile' => $profile->fresh(),
            ]);
        }

        return redirect()->back()->with('success', "Doctor credentials for '{$targetUser->name}' marked rejected.");
    }

    /**
     * Revoke a doctor's credentials.
     * Revoking standing immediately invalidates capability cache and blocks encounters/prescriptions.
     */
    public function revokeDentist(Request $request, int $userId): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            abort(403, 'UNAUTHORIZED_CREDENTIALER: Clinic Administrator standing required to revoke credentials.');
        }

        $targetUser = User::findOrFail($userId);
        $targetMembership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $targetUser->id)
            ->where('status', 'active')
            ->first();
        $allowedTargetRoles = ['doctor', 'org_owner', 'admin', 'branch_admin'];
        if (! $targetMembership || ! in_array($targetMembership->role, $allowedTargetRoles, true)) {
            abort(403, 'CROSS_TENANT_OR_NON_DOCTOR_DENIED: Target user must hold an active doctor membership in this clinic.');
        }
        $profile = DentistProfile::where('tenant_id', $tenantId)->where('user_id', $targetUser->id)->firstOrFail();

        $profile->revoke($actor);

        $this->capabilityResolver->invalidateUser((int) $targetUser->id);
        app(ActionItemService::class)
            ->releaseTasksForDeactivatedUser($tenantId, (int) $targetUser->id, (int) $actor->id, 'Dentist credentials revoked.');
        RedisPubSubPublisher::publish('dentra:sse:revoke', [
            'type' => 'user',
            'id' => (int) $targetUser->id,
            'tenant_id' => $tenantId,
            'reason' => 'dentist_revoked',
        ]);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'dentist_credentials.revoked',
            tenantId: $tenantId,
            resourceType: 'dentist_profile',
            resourceId: (int) $profile->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'message' => "Doctor {$targetUser->name} credentials revoked."]);
        }

        return redirect()->back()->with('success', "Doctor {$targetUser->name} credentials revoked.");
    }

    /**
     * Assign or unassign staff/doctor to an operational branch.
     */
    public function assignStaffBranch(Request $request): JsonResponse|RedirectResponse
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $actor = $request->user();

        // Enforce administrative governance
        $membership = $actor?->getActiveTenantMembership($tenantId);
        if (! $membership || ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            abort(403, 'UNAUTHORIZED_ADMIN: Clinic Administrator standing required to configure branch assignments.');
        }

        $validated = $request->validate([
            'user_id' => 'required|integer',
            'branch_id' => 'required|integer',
            'assigned' => 'required|boolean',
        ]);

        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->findOrFail($validated['branch_id']);
        $targetUser = User::findOrFail($validated['user_id']);
        $targetTenantMem = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $targetUser->id)
            ->where('status', 'active')
            ->first();

        if (! $targetTenantMem) {
            abort(403, 'CROSS_TENANT_MEMBERSHIP_REQUIRED: Target user does not hold an active membership in this clinic.');
        }

        if ($targetTenantMem->role === 'org_owner' && $membership->role !== 'org_owner') {
            abort(403, 'OWNER_PROTECTION: Only a Clinic Owner can alter Clinic Owner branch assignments.');
        }

        if ($membership->role === 'branch_admin') {
            if (in_array($targetTenantMem->role, ['org_owner', 'admin', 'branch_admin'], true)) {
                abort(403, 'UNAUTHORIZED_BRANCH_ADMIN: Branch Managers cannot alter Owner or Administrator branch assignments.');
            }
            $actorHasBranch = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branch->id)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->exists();
            if (! $actorHasBranch) {
                abort(403, 'UNAUTHORIZED_BRANCH_SCOPE: Branch Managers can only manage assignments for their own branch.');
            }
        }

        $branchRole = in_array($targetTenantMem?->role, ['org_owner', 'admin', 'branch_admin'], true)
            ? 'branch_admin'
            : ($targetTenantMem?->role ?? $targetUser->role ?? 'staff');

        if ($validated['assigned']) {
            BranchMembership::updateOrCreate(
                [
                    'tenant_id' => $tenantId,
                    'branch_id' => $branch->id,
                    'user_id' => $targetUser->id,
                ],
                [
                    'role' => $branchRole,
                    'status' => 'active',
                ]
            );
        } else {
            BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branch->id)
                ->where('user_id', $targetUser->id)
                ->delete();

            app(ActionItemService::class)
                ->releaseTasksForDeactivatedUser($tenantId, (int) $targetUser->id, (int) $actor->id, 'Removed from branch.', (int) $branch->id);
            RedisPubSubPublisher::publish('dentra:sse:revoke', [
                'type' => 'user',
                'id' => (int) $targetUser->id,
                'tenant_id' => $tenantId,
                'branch_id' => (int) $branch->id,
                'reason' => 'branch_unassigned',
            ]);
        }

        $this->capabilityResolver->invalidateUser((int) $targetUser->id);

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: $validated['assigned'] ? 'workforce.branch.assigned' : 'workforce.branch.unassigned',
            tenantId: $tenantId,
            resourceType: 'branch_membership',
            resourceId: (int) $branch->id,
            context: [
                'target_user_id' => (int) $targetUser->id,
                'branch_id' => (int) $branch->id,
                'assigned' => (bool) $validated['assigned'],
            ]
        );

        if ($request->wantsJson()) {
            return response()->json(['success' => true, 'message' => 'Branch assignment updated.']);
        }

        return redirect()->back()->with('success', 'Branch assignment updated.');
    }

    /**
     * Trigger a cryptographic tenant or branch data export.
     */
    public function requestExport(Request $request, TenantDataExport $exportService): JsonResponse|RedirectResponse
    {
        $user = $request->user();
        $tenantCtx = TenantContext::current();

        $validated = $request->validate([
            'scope' => 'nullable|string|in:business,branch',
            'branch_id' => 'nullable|integer',
        ]);

        $scope = $validated['scope'] ?? 'business';
        $branchId = ! empty($validated['branch_id']) ? (int) $validated['branch_id'] : null;

        try {
            $export = $exportService->requestExport($user, $tenantCtx, $scope, $branchId);
            $exportService->processExport($export);
        } catch (\RuntimeException $e) {
            abort(403, $e->getMessage());
        }

        $scopeLabel = $scope === 'branch' ? 'Branch' : 'Complete Business';

        if ($request->wantsJson()) {
            return response()->json([
                'success' => true,
                'message' => "{$scopeLabel} data export generated successfully.",
                'export' => $export->fresh(),
            ]);
        }

        return redirect()->back()->with('success', "{$scopeLabel} data export generated successfully.");
    }

    /**
     * Download an authorized clinic data export archive with confidentiality and integrity verification.
     */
    public function downloadExport(int|string $export, DataExportAuthorization $auth, Request $request, CryptoService $crypto)
    {
        $exportModel = DataExport::findOrFail($export);
        $user = $request->user();

        if (! $auth->canDownloadExport($user, $exportModel)) {
            abort(403, 'Unauthorized download of clinic export archive.');
        }

        if ($exportModel->isExpired()) {
            abort(410, 'Export archive has expired.');
        }

        if (! Storage::disk('local')->exists($exportModel->archive_path)) {
            abort(404, 'Export archive file not found.');
        }

        $rawArchive = Storage::disk('local')->get($exportModel->archive_path);

        // Verify on-disk checksum integrity
        $calculatedChecksum = hash('sha256', $rawArchive);
        if (! hash_equals((string) $exportModel->checksum, $calculatedChecksum)) {
            abort(500, 'Export archive checksum mismatch. File integrity compromised.');
        }

        SecurityAuditEvent::create([
            'tenant_id' => $exportModel->tenant_id,
            'branch_id' => $exportModel->branch_id,
            'actor_type' => 'user',
            'actor_id' => $user->id,
            'action' => 'data_export.downloaded',
            'resource_type' => 'data_export',
            'resource_id' => (string) $exportModel->id,
            'patient_id' => null,
            'ip_address' => $request->ip() ?? '127.0.0.1',
            'context' => [
                'export_id' => $exportModel->id,
                'scope' => $exportModel->scope,
                'checksum' => $exportModel->checksum,
            ],
            'occurred_at' => now(),
        ]);

        // Structured ZIP archive package
        if (str_ends_with((string) $exportModel->archive_path, '.zip')) {
            return response($rawArchive, 200, [
                'Content-Type' => 'application/zip',
                'Content-Disposition' => 'attachment; filename="'.basename((string) $exportModel->archive_path).'"',
                'X-Checksum-SHA256' => $exportModel->checksum,
                'Cache-Control' => 'no-store, private',
                'Pragma' => 'no-cache',
            ]);
        }

        // Support authorized on-the-fly decryption if explicitly requested by authorized admin
        if ($request->boolean('decrypt')) {
            try {
                $decryptedContent = $crypto->decryptEnvelope($rawArchive);
                $downloadName = str_replace('.enc.json', '.json', basename($exportModel->archive_path));

                return response($decryptedContent, 200, [
                    'Content-Type' => 'application/json',
                    'Content-Disposition' => "attachment; filename=\"{$downloadName}\"",
                    'X-Archive-Encrypted' => 'false',
                    'X-Checksum-SHA256' => hash('sha256', $decryptedContent),
                    'Cache-Control' => 'no-store, private',
                    'Pragma' => 'no-cache',
                ]);
            } catch (\Throwable $e) {
                abort(500, 'Failed to decrypt export archive.');
            }
        }

        // Return AES-256-GCM encrypted envelope
        return response($rawArchive, 200, [
            'Content-Type' => 'application/json',
            'Content-Disposition' => 'attachment; filename="'.basename($exportModel->archive_path).'"',
            'X-Archive-Encrypted' => 'true',
            'X-Encryption-Algorithm' => 'AES-256-GCM',
            'X-Checksum-SHA256' => $exportModel->checksum,
            'Cache-Control' => 'no-store, private',
            'Pragma' => 'no-cache',
        ]);
    }

    /**
     * Render the S1-05 Patient Registry UI Shell (synthetic demonstration data only).
     *
     * Authoritative server-side policy check: requires 'patients.list' and 'patients.view' capabilities.
     */
    public function patientRegistryShell(Request $request): Response
    {
        $user = $request->user();
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();

        if (! $user || ! $tenantContext || $tenantContext->getUserId() === 0) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $canAccessDirectory = app(PatientDirectoryService::class)
            ->canAccessDirectory($user, $tenantContext, $branchContext);

        if (
            ! $canAccessDirectory
            || ! $this->capabilityResolver->can($user, 'patients.view', $tenantContext, $branchContext)
        ) {
            abort(403, 'Insufficient capability to view the Patient Registry.');
        }

        return Inertia::render('Patients/RegistryShell', [
            'shellMetadata' => [
                'phase' => 'S1-06.1',
                'targetTicket' => 'S1-06.1',
                'isSyntheticShell' => false,
                'persistenceEnabled' => true,
                'notice' => 'REAL PATIENT REGISTRATION ACTIVE — S1-06.1 registration workflow persists encrypted clinical records and allocates atomic chart numbers.',
            ],
            'permissions' => [
                'canViewPatients' => true,
                'canCreatePatient' => $this->capabilityResolver->can($user, 'patients.create', $tenantContext, $branchContext),
                'canEditPatient' => $this->capabilityResolver->can($user, 'patients.edit', $tenantContext, $branchContext),
                'canViewMedicalAlerts' => $this->capabilityResolver->can($user, 'clinical_records.read_limited', $tenantContext, $branchContext)
                    || $this->capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext),
            ],
        ]);
    }

    /**
     * Strictly non-production development session helper for browser smoke verification.
     * Hard-blocked with 404 in production or when app.debug is false.
     */
    public function establishDevSession(Request $request): RedirectResponse
    {
        abort_unless($this->isDevAuthAllowed(), 404);

        $role = (string) $request->input('role', 'staff');
        $allowedRoles = ['org_owner', 'admin', 'doctor', 'staff', 'patient', 'platform_operator'];
        if (! in_array($role, $allowedRoles, true)) {
            $role = 'staff';
        }

        $tenant = Tenant::firstOrCreate(
            ['slug' => 'dentra-dev-clinic'],
            [
                'name' => 'Dentra Manila Dental Center',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
            ]
        );

        if ($request->filled('operations_mode') && in_array($request->input('operations_mode'), ['solo_practice', 'team_based'], true)) {
            $tenant->update(['operations_mode' => $request->input('operations_mode')]);
            $this->capabilityResolver->invalidateTenant((int) $tenant->id);
            $this->capabilityResolver->clearCache();
        }

        $branch = Branch::withoutGlobalScopes()->firstOrCreate(
            [
                'tenant_id' => $tenant->id,
                'slug' => 'mnl-main',
            ],
            [
                'name' => 'Makati Flagship Branch',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'operating_hours' => 'Mon–Sat • 9:00 AM – 6:00 PM',
            ]
        );

        $secondBranch = Branch::withoutGlobalScopes()->firstOrCreate(
            [
                'tenant_id' => $tenant->id,
                'slug' => 'bgc-satellite',
            ],
            [
                'name' => 'BGC Satellite Branch',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'operating_hours' => 'Mon–Fri • 10:00 AM – 7:00 PM',
            ]
        );

        // DEF-SUB-01: Support deterministic plan_code & subscription_status injection for E2E verification
        // while defaulting local dev sandbox to an explicit trial state when creating a fresh dev subscription
        // unless an explicit plan_code / subscription_status is requested.
        $requestedPlanCode = $request->input('plan_code');
        $requestedSubStatus = $request->input('subscription_status');

        $existingDevSub = TenantSubscription::where('tenant_id', $tenant->id)->orderByDesc('id')->first();
        if (is_string($requestedPlanCode) && $requestedPlanCode !== '' || is_string($requestedSubStatus) && $requestedSubStatus !== '') {
            $resolvedPlan = is_string($requestedPlanCode) && $requestedPlanCode !== ''
                ? $requestedPlanCode
                : ($existingDevSub?->plan_code ?? 'dentra_pro');
            $resolvedState = match (strtolower((string) ($requestedSubStatus ?? 'active'))) {
                'trial' => SubscriptionState::TRIAL,
                'grace_period', 'past_due' => SubscriptionState::GRACE_PERIOD,
                'expired' => SubscriptionState::EXPIRED,
                'suspended', 'unpaid' => SubscriptionState::SUSPENDED,
                'cancelled', 'canceled' => SubscriptionState::CANCELLED,
                default => SubscriptionState::ACTIVE,
            };
            $resolvedExpiresAt = $resolvedState === SubscriptionState::EXPIRED
                ? now()->subDay()
                : ($resolvedState === SubscriptionState::TRIAL ? now()->addDays(14) : now()->addDays(25));
            $isStarterPlan = str_contains(strtolower($resolvedPlan), 'starter');
            $resolvedEntitlements = $isStarterPlan
                ? ['appointments', 'patients', 'max_users' => 5, 'max_doctors' => 2, 'max_branches' => 1]
                : ['appointments', 'clinic_billing', 'emr', 'patients', 'max_users' => 25, 'max_doctors' => 10, 'max_branches' => 5];

            if ($existingDevSub) {
                $existingDevSub->update([
                    'plan_code' => $resolvedPlan,
                    'status' => $resolvedState,
                    'expires_at' => $resolvedExpiresAt,
                    'grace_period_ends_at' => $resolvedState === SubscriptionState::GRACE_PERIOD ? now()->addDays(7) : null,
                    'entitlements' => $resolvedEntitlements,
                    'last_synced_at' => now(),
                ]);
            } else {
                TenantSubscription::create([
                    'tenant_id' => $tenant->id,
                    'plan_code' => $resolvedPlan,
                    'status' => $resolvedState,
                    'effective_from' => now()->subDays(1),
                    'expires_at' => $resolvedExpiresAt,
                    'grace_period_ends_at' => $resolvedState === SubscriptionState::GRACE_PERIOD ? now()->addDays(7) : null,
                    'entitlements' => $resolvedEntitlements,
                    'subscription_version' => 1,
                    'last_synced_at' => now(),
                ]);
            }
            DatabaseEntitlementResolver::forgetTenant((int) $tenant->id);
        } elseif (! $existingDevSub) {
            TenantSubscription::create([
                'tenant_id' => $tenant->id,
                'plan_code' => 'trial',
                'status' => SubscriptionState::TRIAL,
                'effective_from' => now(),
                'expires_at' => now()->addDays(14),
                'entitlements' => [
                    'max_users' => 5,
                    'max_doctors' => 2,
                    'max_branches' => 2,
                ],
                'subscription_version' => 1,
                'last_synced_at' => now(),
            ]);
        }

        $email = "dev.{$role}@dentra.local";
        $user = User::findByEmail($email);
        if (! $user) {
            $firstName = match ($role) {
                'doctor' => 'David',
                'staff' => 'Diana',
                'admin', 'org_owner' => 'Victoria',
                default => 'Staff',
            };
            $lastName = match ($role) {
                'doctor' => 'Domingo',
                'staff' => 'Mercado',
                'admin', 'org_owner' => 'Dominguez',
                default => 'Member',
            };
            $user = new User([
                'first_name' => $firstName,
                'last_name' => $lastName,
                'role' => $role === 'platform_operator' ? 'system' : 'staff',
                'status' => 'active',
                'password' => 'dev-only-non-production-session',
                'is_platform_operator' => $role === 'platform_operator',
            ]);
            $user->setEmailAddress($email);
            $user->save();
        } else {
            // Guarantee clean names even if account was previously seeded with dev labels
            $cleanFirst = match ($role) {
                'doctor' => 'David',
                'staff' => 'Diana',
                'admin', 'org_owner' => 'Victoria',
                default => 'Staff',
            };
            $cleanLast = match ($role) {
                'doctor' => 'Domingo',
                'staff' => 'Mercado',
                'admin', 'org_owner' => 'Dominguez',
                default => 'Member',
            };
            if ($user->first_name === 'Dev' || $user->last_name === 'Doctor' || $user->last_name === 'Staff') {
                $user->first_name = $cleanFirst;
                $user->last_name = $cleanLast;
                $user->save();
            }

            if ($role === 'platform_operator') {
                $user->role = 'system';
                $user->is_platform_operator = true;
                $user->save();
            }
        }

        if ($role === 'platform_operator') {
            BranchMembership::where('user_id', $user->id)->delete();
            TenantMembership::where('user_id', $user->id)->delete();
        } else {
            // Reset any lingering dev-fixture role overrides/presets unless explicitly supplied for the test session
            $requestedStaffCategory = $request->input('staff_category');
            $requestedPreset = $request->input('operational_preset');
            $requestedOverrides = $request->input('capability_overrides');

            $resolvedStaffCategory = is_string($requestedStaffCategory) && $requestedStaffCategory !== ''
                ? $requestedStaffCategory
                : match ($role) {
                    'doctor' => 'dentist',
                    'org_owner' => 'clinic_owner',
                    'staff' => 'receptionist',
                    default => null,
                };
            $resolvedPreset = is_string($requestedPreset) && $requestedPreset !== '' ? $requestedPreset : null;
            $resolvedOverrides = is_array($requestedOverrides) ? $requestedOverrides : null;

            TenantMembership::updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'user_id' => $user->id,
                ],
                [
                    'role' => $role,
                    'staff_category' => $resolvedStaffCategory,
                    'operational_preset' => $resolvedPreset,
                    'capability_overrides' => $resolvedOverrides,
                    'status' => 'active',
                    'joined_at' => now(),
                ]
            );

            $branchRole = in_array($role, ['org_owner', 'admin', 'branch_admin'], true)
                ? 'branch_admin'
                : (in_array($role, ['doctor', 'staff'], true) ? $role : 'staff');

            BranchMembership::updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'branch_id' => $branch->id,
                    'user_id' => $user->id,
                ],
                [
                    'role' => $branchRole,
                    'status' => 'active',
                ]
            );

            BranchMembership::updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'branch_id' => $secondBranch->id,
                    'user_id' => $user->id,
                ],
                [
                    'role' => $branchRole,
                    'status' => 'active',
                ]
            );

            if ($role === 'staff') {
                // Ensure the dev staff fixture account never carries an accidental DentistProfile from manual UI preset experiments
                DentistProfile::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('user_id', $user->id)
                    ->delete();
            }

            $this->capabilityResolver->invalidateUser((int) $user->id);
            $this->capabilityResolver->clearCache();
        }

        // Ensure 3 default verified dentists exist in dev clinic for calendar & concurrent-slot testing
        $devDoctorsConfig = [
            [
                'email' => 'dev.doctor.cruz@dentra.local',
                'first_name' => 'Danilo',
                'last_name' => 'Cruz',
                'license_number' => 'PRC-DENT-008472',
                'specialization' => 'General Dentistry & Orthodontics',
            ],
            [
                'email' => 'dev.doctor.santos@dentra.local',
                'first_name' => 'Elena',
                'last_name' => 'Santos',
                'license_number' => 'PRC-DENT-009123',
                'specialization' => 'Prosthodontics & Cosmetic Dentistry',
            ],
            [
                'email' => 'dev.doctor.reyes@dentra.local',
                'first_name' => 'Marco',
                'last_name' => 'Reyes',
                'license_number' => 'PRC-DENT-009845',
                'specialization' => 'Oral Surgery & Endodontics',
            ],
        ];

        // Ensure owner/admin verifier exists
        $adminVerifier = User::findByEmail('dev.org_owner@dentra.local');
        if (! $adminVerifier) {
            $adminVerifier = new User([
                'first_name' => 'Dr. Victoria',
                'last_name' => 'Dominguez',
                'role' => 'admin',
                'status' => 'active',
                'password' => 'dev-only-non-production-session',
            ]);
            $adminVerifier->setEmailAddress('dev.org_owner@dentra.local');
            $adminVerifier->save();
            TenantMembership::updateOrCreate(
                ['tenant_id' => $tenant->id, 'user_id' => $adminVerifier->id],
                ['role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]
            );
        }

        foreach ($devDoctorsConfig as $docSpec) {
            $devDoctor = User::findByEmail($docSpec['email']);
            if (! $devDoctor) {
                $devDoctor = new User([
                    'first_name' => $docSpec['first_name'],
                    'last_name' => $docSpec['last_name'],
                    'role' => 'doctor',
                    'status' => 'active',
                    'password' => 'dev-only-non-production-session',
                ]);
                $devDoctor->setEmailAddress($docSpec['email']);
                $devDoctor->save();
            }

            TenantMembership::updateOrCreate(
                ['tenant_id' => $tenant->id, 'user_id' => $devDoctor->id],
                ['role' => 'doctor', 'status' => 'active', 'joined_at' => now()]
            );
            BranchMembership::updateOrCreate(
                ['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $devDoctor->id],
                ['role' => 'doctor', 'status' => 'active']
            );

            $dentistProfile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $devDoctor->id)->first();
            if (! $dentistProfile) {
                $dentistProfile = DentistProfile::create([
                    'tenant_id' => $tenant->id,
                    'user_id' => $devDoctor->id,
                    'license_number' => $docSpec['license_number'],
                    'specialization' => $docSpec['specialization'],
                    'can_prescribe' => true,
                    'can_supervise' => true,
                ]);
                $dentistProfile->verify($adminVerifier);
            }
        }

        if ($role === 'doctor') {
            $userProfile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $user->id)->first();
            if (! $userProfile) {
                $userProfile = DentistProfile::create([
                    'tenant_id' => $tenant->id,
                    'user_id' => $user->id,
                    'license_number' => 'PRC-DENT-007788',
                    'specialization' => 'General Clinical Dentistry',
                    'queue_status' => 'available',
                    'can_prescribe' => true,
                    'can_supervise' => true,
                ]);
                $userProfile->verify($adminVerifier);
            }
            if ($request->has('dentist_verification_status')) {
                $requestedStatus = (string) $request->input('dentist_verification_status');
                if ($requestedStatus === 'unverified') {
                    $userProfile->resetVerification($adminVerifier);
                } elseif ($requestedStatus === 'verified') {
                    $userProfile->verify($adminVerifier);
                } elseif ($requestedStatus === 'revoked') {
                    $userProfile->revoke($adminVerifier);
                }
                $this->capabilityResolver->invalidateUser((int) $user->id);
            } elseif (! $userProfile->isVerified()) {
                // Default dev doctor login without explicit verification override restores baseline verified standing
                $userProfile->verify($adminVerifier);
                $this->capabilityResolver->invalidateUser((int) $user->id);
            }
        }

        // Ensure dev patients exist for walk-in / queue testing in local/testing environment
        $patientCount = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->count();
        if ($patientCount === 0) {
            $crypto = app(PatientCryptoService::class);
            $devPatients = [
                ['first_name' => 'Juan', 'last_name' => 'Dela Cruz', 'phone' => '09171234567'],
                ['first_name' => 'Maria', 'last_name' => 'Santos', 'phone' => '09187654321'],
                ['first_name' => 'Carlos', 'last_name' => 'Reyes', 'phone' => '09191112233'],
            ];

            foreach ($devPatients as $idx => $pData) {
                $phoneEnc = $crypto->encryptPhone($pData['phone']);
                $emailEnc = $crypto->encryptEmail("dev.patient{$idx}@dentra.local");

                $pat = Patient::create([
                    'tenant_id' => $tenant->id,
                    'chart_number' => 'DEV-'.str_pad((string) ($idx + 1), 4, '0', STR_PAD_LEFT),
                    'first_name' => $pData['first_name'],
                    'last_name' => $pData['last_name'],
                    'dob' => '1990-05-15',
                    'gender' => 'other',
                    'phone_ciphertext' => $phoneEnc['ciphertext'],
                    'phone_lookup_hmac' => $phoneEnc['hmac'],
                    'email_ciphertext' => $emailEnc['ciphertext'],
                    'email_lookup_hmac' => $emailEnc['hmac'],
                    'status' => 'active',
                ]);

                PatientBranchAssignment::create([
                    'tenant_id' => $tenant->id,
                    'patient_id' => $pat->id,
                    'branch_id' => $branch->id,
                    'assignment_type' => 'primary',
                    'assigned_at' => now(),
                ]);
            }
        }

        Auth::guard('web')->login($user);
        $request->session()->regenerate();
        if ($role === 'platform_operator') {
            $request->session()->forget(['active_tenant_id', 'active_branch_id']);
            $trust = SatellitePairingTrust::current();
            $request->session()->put('platform_operator_auth', [
                'sub' => 'usr_dev_superadmin',
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => $trust?->deployment_uuid ?? 'dev_deployment_local',
                'environment' => config('app.env', 'staging'),
                'mfa_verified' => true,
                'verified_at' => now()->timestamp,
            ]);
        } else {
            $request->session()->put('active_tenant_id', $tenant->id);
            $request->session()->put('active_branch_id', (int) $branch->id);
        }

        $isMobile = self::isMobileDevice($request);
        $roleDefaultRedirect = $isMobile
            ? '/app/home'
            : match ($role) {
                'doctor' => '/app/dcc',
                'staff' => '/app/staff/dashboard',
                'org_owner', 'admin', 'branch_admin' => '/app/foundation',
                'platform_operator' => '/app/platform',
                default => '/app/home',
            };

        $redirectTo = (string) $request->input('redirect_to', $roleDefaultRedirect);
        if (! str_starts_with($redirectTo, '/app/')) {
            $redirectTo = $roleDefaultRedirect;
        }

        if (in_array($role, ['staff', 'doctor'], true) && (str_starts_with($redirectTo, '/app/foundation') || str_starts_with($redirectTo, '/app/admin'))) {
            $redirectTo = $roleDefaultRedirect;
        }

        return redirect($redirectTo);
    }

    private function isDevAuthAllowed(): bool
    {
        return app()->environment(['local', 'testing']) && config('app.debug') === true;
    }
}
