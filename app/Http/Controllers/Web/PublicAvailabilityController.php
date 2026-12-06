<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\PatientAvailabilityService;
use App\Http\Controllers\Controller;
use App\Models\PatientAvailabilityInvitation;
use App\Models\Tenant;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Inertia\Response;

class PublicAvailabilityController extends Controller
{
    public function __construct(
        private readonly PatientAvailabilityService $availabilityService,
        private readonly SecurityAuditService $auditService
    ) {}

    /**
     * Show the public patient availability view (Zero-PHI token guarded).
     */
    public function show(Request $request, string $token): Response|JsonResponse
    {
        $validation = $this->availabilityService->validateToken($token);

        if (! $validation['valid']) {
            if ($request->wantsJson()) {
                return response()->json([
                    'success' => false,
                    'error' => $validation['error'],
                    'message' => $validation['message'],
                ], in_array($validation['error'], ['TOKEN_EXPIRED', 'TOKEN_REVOKED', 'TOKEN_ALREADY_USED', 'TOKEN_DECLINED', 'TOKEN_SUPERSEDED'], true) ? 410 : 404);
            }

            $invitation = $validation['invitation'] ?? null;
            $tenant = $invitation?->tenant ?? ($invitation?->tenant_id ? Tenant::find($invitation->tenant_id) : null);
            $identity = $tenant ? app(\App\Domains\Notification\Services\ClinicEmailIdentityResolver::class)->resolve($tenant) : null;
            $clinicName = $identity?->clinicName ?? 'Dentra Manila Dental Center';

            return Inertia::render('Public/PatientAvailability', [
                'viewState' => 'notice',
                'status' => $validation['error'] ?? 'INVALID',
                'message' => $validation['message'],
                'clinicName' => $clinicName,
                'clinicLogoUrl' => $identity?->logoUrl,
                'invitation' => null,
            ]);
        }

        /** @var PatientAvailabilityInvitation $invitation */
        $invitation = $validation['invitation'];
        $patient = $invitation->patient;
        $tenant = $invitation->tenant;
        $branch = $invitation->branch;

        $identity = app(\App\Domains\Notification\Services\ClinicEmailIdentityResolver::class)->resolve($tenant, $branch);
        $clinicName = $identity->clinicName;
        $branchName = $identity->branchName ?? ($branch?->name ?: 'Makati Flagship Branch');

        $isSubmitted = in_array($invitation->status, [PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::STATUS_REVIEWED], true)
            || $invitation->submitted_at !== null
            || $invitation->used_at !== null;

        $payload = [
            'viewState' => $isSubmitted ? 'notice' : 'form',
            'status' => $invitation->status,
            'message' => $isSubmitted
                ? 'Thank you! We have already received your schedule preferences. Our clinic team will reach out shortly to finalize your appointment.'
                : 'Please select your preferred visit times below.',
            'clinicName' => $clinicName,
            'branchName' => $branchName,
            'clinicLogoUrl' => $identity->logoUrl,
            'invitation' => [
                'id' => (int) $invitation->id,
                'version' => (int) ($invitation->version ?? 1),
                'patientFirstName' => $patient?->first_name ?? 'Valued Patient',
                'rawToken' => $token,
                'expiresAt' => $invitation->expires_at?->toIso8601String(),
                'todayMorning' => (bool) $invitation->today_morning,
                'todayAfternoon' => (bool) $invitation->today_afternoon,
                'todayEvening' => (bool) $invitation->today_evening,
                'preferredDates' => $invitation->preferred_dates ?? [],
                'patientNotes' => $invitation->patient_notes,
                'isSubmitted' => $isSubmitted,
                'submittedAt' => $invitation->submitted_at?->toIso8601String(),
            ],
        ];

        if ($request->wantsJson()) {
            return response()->json($payload);
        }

        return Inertia::render('Public/PatientAvailability', $payload);
    }

    /**
     * Submit availability from the public form (Replay-safe & idempotent).
     */
    public function submit(Request $request, string $token): JsonResponse
    {
        $validation = $this->availabilityService->validateToken($token);

        if (! $validation['valid']) {
            return response()->json([
                'success' => false,
                'error' => $validation['error'],
                'message' => $validation['message'],
            ], in_array($validation['error'], ['TOKEN_EXPIRED', 'TOKEN_REVOKED', 'TOKEN_ALREADY_USED', 'TOKEN_DECLINED', 'TOKEN_SUPERSEDED'], true) ? 410 : 404);
        }

        /** @var PatientAvailabilityInvitation $invitation */
        $invitation = $validation['invitation'];

        // Prevent duplicate overwriting or duplicate email dispatch when patient replays form submission
        if (in_array($invitation->status, [PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::STATUS_REVIEWED], true) || $invitation->submitted_at !== null) {
            return response()->json([
                'success' => true,
                'already_submitted' => true,
                'message' => 'Your availability preferences have already been submitted and are under review by our clinic team.',
                'invitation' => [
                    'id' => (int) $invitation->id,
                    'version' => (int) ($invitation->version ?? 1),
                    'status' => $invitation->status,
                    'submitted_at' => $invitation->submitted_at?->toIso8601String(),
                ],
            ]);
        }

        $validated = $request->validate([
            'today_morning' => ['nullable', 'boolean'],
            'today_afternoon' => ['nullable', 'boolean'],
            'today_evening' => ['nullable', 'boolean'],
            'preferred_dates' => ['nullable', 'array'],
            'preferred_dates.*.date' => ['required_with:preferred_dates', 'date_format:Y-m-d'],
            'preferred_dates.*.time_of_day' => ['nullable', 'string', 'in:morning,afternoon,evening,any'],
            'patient_notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $tenant = $invitation->tenant ?? Tenant::find($invitation->tenant_id);
        $prevContext = TenantContext::current();

        if ($tenant) {
            TenantContext::set(new TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: (string) $tenant->slug,
                tenantName: (string) $tenant->name,
                status: (string) $tenant->status,
                userId: 0,
                role: 'guest',
                timezone: $tenant->timezone ?? 'Asia/Manila',
                currency: $tenant->currency ?? 'PHP',
                tenant: $tenant
            ));
        }

        try {
            $submitResult = DB::transaction(function () use ($invitation, $validated): array {
                $locked = PatientAvailabilityInvitation::where('tenant_id', $invitation->tenant_id)
                    ->where('id', $invitation->id)
                    ->lockForUpdate()
                    ->firstOrFail();

                if (in_array($locked->status, [PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::STATUS_REVIEWED], true) || $locked->submitted_at !== null) {
                    return ['already_submitted' => true, 'invitation' => $locked];
                }

                return [
                    'already_submitted' => false,
                    'invitation' => $this->availabilityService->submitAvailability($locked, $validated),
                ];
            });

            if ($submitResult['already_submitted']) {
                $already = $submitResult['invitation'];

                return response()->json([
                    'success' => true,
                    'already_submitted' => true,
                    'message' => 'Your availability preferences have already been submitted and are under review by our clinic team.',
                    'invitation' => [
                        'id' => (int) $already->id,
                        'version' => (int) ($already->version ?? 1),
                        'status' => $already->status,
                        'submitted_at' => $already->submitted_at?->toIso8601String(),
                    ],
                ]);
            }

            $updatedInvitation = $submitResult['invitation'];

            // Dispatch clinic-branded patient confirmation email post-commit
            app(\App\Domains\Notification\Services\TransactionalEmailService::class)
                ->dispatchAvailabilityConfirmationEmail($updatedInvitation);

            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                ->dispatchAvailabilityEvent($updatedInvitation, 'availability.submitted');

            $this->auditService->logSecurityEvent(
                actorType: 'patient_portal',
                actorId: (int) $invitation->patient_id,
                action: 'availability.submitted',
                tenantId: (int) $invitation->tenant_id,
                resourceType: 'patient_availability_invitation',
                resourceId: (int) $invitation->id,
                context: [
                    'invitation_id' => $invitation->id,
                    'patient_id' => $invitation->patient_id,
                    'today_morning' => $updatedInvitation->today_morning,
                    'today_afternoon' => $updatedInvitation->today_afternoon,
                    'today_evening' => $updatedInvitation->today_evening,
                ]
            );
        } finally {
            if ($prevContext !== null) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }

        return response()->json([
            'success' => true,
            'message' => 'Thank you! Your availability has been submitted. Our clinic team will reach out with your appointment slot.',
            'invitation' => [
                'id' => (int) $updatedInvitation->id,
                'status' => $updatedInvitation->status,
                'submitted_at' => $updatedInvitation->submitted_at?->toIso8601String(),
            ],
        ]);
    }
}
