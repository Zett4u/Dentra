<?php

namespace App\Domains\Appointment\Services;

use App\Context\TenantContext;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class PatientAvailabilityService
{
    public const TOKEN_EXPIRATION_DAYS = 7;

    /**
     * Create an availability invitation for an inactive/missed patient.
     * Revokes any pending invitations for the same patient in this clinic.
     *
     * @return array{invitation: PatientAvailabilityInvitation, raw_token: string, token_hash: string, expires_at: string, url: string}
     */
    public function createInvitation(
        Patient $patient,
        ?int $invitedByUserId,
        int $tenantId,
        int $branchId,
        ?int $parentInvitationId = null,
        int $version = 1
    ): array {
        return DB::transaction(function () use ($patient, $invitedByUserId, $tenantId, $branchId, $parentInvitationId, $version) {
            // Revoke older pending invitations for this patient in this tenant/branch
            PatientAvailabilityInvitation::where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('status', PatientAvailabilityInvitation::STATUS_PENDING)
                ->whereNull('revoked_at')
                ->update([
                    'revoked_at' => Carbon::now(),
                    'status' => PatientAvailabilityInvitation::STATUS_CANCELLED,
                ]);

            $rawToken = bin2hex(random_bytes(32));
            $tokenHash = hash('sha256', $rawToken);
            $expiresAt = Carbon::now()->addDays(self::TOKEN_EXPIRATION_DAYS);

            $invitation = PatientAvailabilityInvitation::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'patient_id' => (int) $patient->id,
                'invited_by_user_id' => $invitedByUserId,
                'parent_invitation_id' => $parentInvitationId,
                'version' => max(1, $version),
                'token_hash' => $tokenHash,
                'expires_at' => $expiresAt,
                'status' => PatientAvailabilityInvitation::STATUS_PENDING,
                'today_morning' => false,
                'today_afternoon' => false,
                'today_evening' => false,
            ]);

            $url = url("/portal/availability/{$rawToken}");

            return [
                'invitation' => $invitation,
                'raw_token' => $rawToken,
                'token_hash' => $tokenHash,
                'expires_at' => $expiresAt->toDateTimeString(),
                'url' => $url,
            ];
        });
    }

    /**
     * Validate raw token and return detailed validation result.
     *
     * @return array{valid: bool, invitation: ?PatientAvailabilityInvitation, error: ?string, message: string}
     */
    public function validateToken(string $rawToken): array
    {
        $rawToken = trim($rawToken);
        if ($rawToken === '' || strlen($rawToken) < 16) {
            return [
                'valid' => false,
                'invitation' => null,
                'error' => 'INVALID_TOKEN_FORMAT',
                'message' => 'The availability link is invalid or malformed.',
            ];
        }

        $hash = hash('sha256', $rawToken);
        $invitation = PatientAvailabilityInvitation::where('token_hash', $hash)->first();

        if (! $invitation) {
            return [
                'valid' => false,
                'invitation' => null,
                'error' => 'TOKEN_NOT_FOUND',
                'message' => 'This availability invitation was not found or has been removed.',
            ];
        }

        // Set guest TenantContext for public patient portal access so Patient and Branch load under TenantScope
        $tenant = \App\Models\Tenant::find($invitation->tenant_id);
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

            try {
                $invitation->setRelation('tenant', $tenant);
                $invitation->load(['patient', 'branch', 'invitedBy']);
            } finally {
                if ($prevContext !== null) {
                    TenantContext::set($prevContext);
                } else {
                    TenantContext::clear();
                }
            }
        }

        if ($invitation->status === PatientAvailabilityInvitation::STATUS_SUPERSEDED) {
            return [
                'valid' => false,
                'invitation' => $invitation,
                'error' => 'TOKEN_SUPERSEDED',
                'message' => 'A newer availability request has been sent to you. Please use your latest invitation link.',
            ];
        }

        if ($invitation->status === PatientAvailabilityInvitation::STATUS_DECLINED) {
            return [
                'valid' => false,
                'invitation' => $invitation,
                'error' => 'TOKEN_DECLINED',
                'message' => 'This availability request has been closed by the clinic. Please contact reception for assistance.',
            ];
        }

        if ($invitation->revoked_at !== null || $invitation->status === PatientAvailabilityInvitation::STATUS_CANCELLED) {
            return [
                'valid' => false,
                'invitation' => $invitation,
                'error' => 'TOKEN_REVOKED',
                'message' => 'This invitation has been cancelled. Please contact the clinic for an updated link.',
            ];
        }

        if ($invitation->isExpired()) {
            if ($invitation->status === PatientAvailabilityInvitation::STATUS_PENDING) {
                $invitation->update(['status' => PatientAvailabilityInvitation::STATUS_EXPIRED]);
            }

            return [
                'valid' => false,
                'invitation' => $invitation,
                'error' => 'TOKEN_EXPIRED',
                'message' => 'This availability link has expired. Please contact the clinic to receive a new request.',
            ];
        }

        if ($invitation->used_at !== null) {
            return [
                'valid' => false,
                'invitation' => $invitation,
                'error' => 'TOKEN_ALREADY_USED',
                'message' => 'An appointment has already been scheduled from this availability submission.',
            ];
        }

        return [
            'valid' => true,
            'invitation' => $invitation,
            'error' => null,
            'message' => 'Valid availability invitation.',
        ];
    }

    /**
     * Helper to verify raw token and return invitation or null.
     */
    public function verifyToken(string $rawToken): ?PatientAvailabilityInvitation
    {
        $validation = $this->validateToken($rawToken);

        return $validation['valid'] ? $validation['invitation'] : null;
    }

    /**
     * Submit availability choices from patient.
     *
     * @param array{
     *   today_morning?: bool,
     *   today_afternoon?: bool,
     *   today_evening?: bool,
     *   preferred_dates?: array,
     *   patient_notes?: ?string
     * } $payload
     */
    public function submitAvailability(
        PatientAvailabilityInvitation $invitation,
        array $payload
    ): PatientAvailabilityInvitation {
        $morning = (bool) ($payload['today_morning'] ?? false);
        $afternoon = (bool) ($payload['today_afternoon'] ?? false);
        $evening = (bool) ($payload['today_evening'] ?? false);
        $preferredDates = $payload['preferred_dates'] ?? null;
        $notes = ! empty($payload['patient_notes']) ? trim((string) $payload['patient_notes']) : null;

        if (is_array($preferredDates)) {
            // Sanitize preferred dates
            $sanitized = [];
            foreach ($preferredDates as $slot) {
                if (is_array($slot) && ! empty($slot['date'])) {
                    $sanitized[] = [
                        'date' => (string) $slot['date'],
                        'time_of_day' => in_array($slot['time_of_day'] ?? 'any', ['morning', 'afternoon', 'evening', 'any'], true)
                            ? $slot['time_of_day']
                            : 'any',
                    ];
                }
            }
            $preferredDates = ! empty($sanitized) ? $sanitized : null;
        } else {
            $preferredDates = null;
        }

        $invitation->markSubmitted($morning, $afternoon, $evening, $preferredDates, $notes);

        return $invitation->fresh();
    }

    /**
     * Mark invitation as reviewed by staff/doctor.
     */
    public function markReviewed(PatientAvailabilityInvitation $invitation, int $reviewerUserId): PatientAvailabilityInvitation
    {
        $invitation->markReviewed($reviewerUserId);

        return $invitation->fresh();
    }

    /**
     * Cancel an active availability invitation.
     */
    public function cancelInvitation(PatientAvailabilityInvitation $invitation): void
    {
        $invitation->revoke();
    }

    /**
     * Decline a patient's submitted availability without creating any appointment.
     */
    public function declineInvitation(
        PatientAvailabilityInvitation $invitation,
        int $actorUserId,
        ?string $reason = null
    ): PatientAvailabilityInvitation {
        return DB::transaction(function () use ($invitation, $actorUserId, $reason) {
            $locked = PatientAvailabilityInvitation::where('tenant_id', $invitation->tenant_id)
                ->lockForUpdate()
                ->findOrFail($invitation->id);

            if ($locked->appointment_id !== null || $locked->decision_status === PatientAvailabilityInvitation::DECISION_CONFIRMED) {
                throw new \Illuminate\Http\Exceptions\HttpResponseException(response()->json([
                    'message' => 'An appointment has already been confirmed from this availability submission.',
                    'error' => 'AVAILABILITY_ALREADY_CONFIRMED',
                ], 409));
            }

            if ($locked->status !== PatientAvailabilityInvitation::STATUS_DECLINED) {
                $locked->markDeclined($actorUserId, $reason);
            }

            return $locked->fresh(['patient', 'branch', 'tenant', 'decisionBy']);
        });
    }

    /**
     * Preserve prior submission history, mark current invitation superseded,
     * and issue a fresh secure availability link for the patient.
     *
     * @return array{previous: PatientAvailabilityInvitation, invitation: PatientAvailabilityInvitation, raw_token: string, token_hash: string, expires_at: string, url: string}
     */
    public function requestNewAvailability(
        PatientAvailabilityInvitation $invitation,
        int $actorUserId,
        ?string $reason = null
    ): array {
        return DB::transaction(function () use ($invitation, $actorUserId, $reason) {
            $locked = PatientAvailabilityInvitation::where('tenant_id', $invitation->tenant_id)
                ->lockForUpdate()
                ->findOrFail($invitation->id);

            if ($locked->appointment_id !== null || $locked->decision_status === PatientAvailabilityInvitation::DECISION_CONFIRMED) {
                throw new \Illuminate\Http\Exceptions\HttpResponseException(response()->json([
                    'message' => 'Cannot request new availability after an appointment was already confirmed.',
                    'error' => 'AVAILABILITY_ALREADY_CONFIRMED',
                ], 409));
            }

            $locked->loadMissing('patient');
            $patient = $locked->patient;
            if (! $patient) {
                throw new \Illuminate\Http\Exceptions\HttpResponseException(response()->json([
                    'message' => 'Patient record for this availability request no longer exists.',
                    'error' => 'PATIENT_NOT_FOUND',
                ], 404));
            }

            $locked->markSupersededForNewRequest($actorUserId, $reason);

            $nextVersion = max(1, (int) ($locked->version ?? 1)) + 1;
            $created = $this->createInvitation(
                patient: $patient,
                invitedByUserId: $actorUserId,
                tenantId: (int) $locked->tenant_id,
                branchId: (int) $locked->branch_id,
                parentInvitationId: (int) $locked->id,
                version: $nextVersion
            );

            return array_merge($created, ['previous' => $locked->fresh()]);
        });
    }
}
