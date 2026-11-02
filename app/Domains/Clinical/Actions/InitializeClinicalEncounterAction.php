<?php

namespace App\Domains\Clinical\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\ClinicalNote;
use App\Models\PatientVisit;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class InitializeClinicalEncounterAction
{
    /**
     * Initializes or loads an authorized clinical encounter and workspace context.
     * Enforces tenant boundaries, role privileges, and provides clinical note scaffolding.
     */
    public function execute(int $visitId, User $actor): array
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = (int) BranchContext::current()->getBranchId();

        $visit = PatientVisit::where('id', $visitId)
            ->where('tenant_id', $tenantId)
            ->with([
                'patient',
                'treatingDoctor',
                'scheduledDoctor',
                'queueTicket',
                'appointment',
            ])
            ->first();

        if (! $visit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        // Branch boundary check (actor must have permission in this branch or be tenant admin)
        if ($actor->role !== 'admin' && $branchId && (int) $branchId !== (int) $visit->branch_id) {
            throw new AccessDeniedHttpException('You do not have permission to view encounters for this branch.');
        }

        // Initialize Clinical Note if not already created
        $note = DB::transaction(function () use ($visit) {
            return ClinicalNote::firstOrCreate(
                [
                    'tenant_id' => $visit->tenant_id,
                    'visit_id' => $visit->id,
                ],
                [
                    'branch_id' => $visit->branch_id,
                    'patient_id' => $visit->patient_id,
                    'doctor_id' => $visit->treating_doctor_id,
                    'subjective' => $visit->chief_complaint ?? '',
                    'objective' => '',
                    'assessment' => '',
                    'plan' => '',
                    'is_locked' => $visit->status === 'completed',
                    'version' => 1,
                ]
            );
        });

        $note->load(['amendments.doctor', 'doctor']);

        return [
            'visit' => [
                'id' => $visit->id,
                'tenant_id' => $visit->tenant_id,
                'branch_id' => $visit->branch_id,
                'status' => $visit->status,
                'visit_type' => $visit->visit_type,
                'started_at' => $visit->started_at?->toIso8601String(),
                'completed_at' => $visit->completed_at?->toIso8601String(),
                'chief_complaint' => $visit->chief_complaint,
                'notes' => $visit->notes,
            ],
            'patient' => [
                'id' => $visit->patient->id,
                'name' => $visit->patient->full_name,
                'first_name' => $visit->patient->first_name,
                'last_name' => $visit->patient->last_name,
                'chart_number' => $visit->patient->chart_number,
                'date_of_birth' => $visit->patient->dob?->format('Y-m-d'),
                'gender' => $visit->patient->gender,
                'contact_number' => $visit->patient->phone,
                'emergency_contact' => $visit->patient->emergency_contact_name,
                'allergies' => [],
                'medical_alerts' => [],
            ],
            'treating_doctor' => [
                'id' => $visit->treatingDoctor->id,
                'name' => $visit->treatingDoctor->name,
                'email' => $visit->treatingDoctor->email,
            ],
            'scheduled_doctor' => [
                'id' => $visit->scheduledDoctor->id,
                'name' => $visit->scheduledDoctor->name,
                'email' => $visit->scheduledDoctor->email,
            ],
            'queue_ticket' => $visit->queueTicket ? [
                'id' => $visit->queueTicket->id,
                'queue_code' => $visit->queueTicket->queue_code,
                'ticket_number' => $visit->queueTicket->ticket_number,
                'status' => $visit->queueTicket->status,
                'is_walk_in' => (bool) $visit->queueTicket->is_walk_in,
                'checkin_time' => $visit->queueTicket->checkin_time?->toIso8601String(),
            ] : null,
            'appointment' => $visit->appointment ? [
                'id' => $visit->appointment->id,
                'scheduled_start_at' => $visit->appointment->scheduled_start_at?->toIso8601String(),
                'scheduled_end_at' => $visit->appointment->scheduled_end_at?->toIso8601String(),
                'service_name' => $visit->appointment->service_name ?? 'Consultation',
            ] : null,
            'clinical_note' => [
                'id' => $note->id,
                'subjective' => $note->subjective ?? '',
                'objective' => $note->objective ?? '',
                'assessment' => $note->assessment ?? '',
                'plan' => $note->plan ?? '',
                'is_locked' => (bool) $note->is_locked,
                'locked_at' => $note->locked_at?->toIso8601String(),
                'version' => $note->version,
                'amendments' => $note->amendments->map(fn ($a) => [
                    'id' => $a->id,
                    'amendment_text' => $a->amendment_text,
                    'reason' => $a->reason,
                    'signed_at' => $a->signed_at?->toIso8601String(),
                    'doctor_name' => $a->doctor->name,
                ])->values()->all(),
            ],
        ];
    }
}
