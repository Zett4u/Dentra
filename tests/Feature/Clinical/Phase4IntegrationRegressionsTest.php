<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalFollowupLog;
use App\Models\DentistProfile;
use App\Models\LedgerEditLog;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\QueueAssignmentLog;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class Phase4IntegrationRegressionsTest extends TestCase
{
    use RefreshDatabase;

    public function test_doctor_sees_patients_treated_via_queue_handoff_in_followup_center_while_keeping_isolation(): void
    {
        Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);

        $tenant = Tenant::where('slug', 'dentra-qa-clinic-a')->firstOrFail();
        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('slug', 'dentra-qa-clinic-a-main')
            ->firstOrFail();

        $owner = User::findByEmail('qa.owner.clinica@qa.staging.xoftwarex.com');
        $primaryDoctor = User::findByEmail('qa.doctor.clinica@qa.staging.xoftwarex.com');
        $this->assertNotNull($owner);
        $this->assertNotNull($primaryDoctor);

        // Create an isolated second verified doctor in Clinic A to test handoff recipient visibility
        $substituteDoctor = new User([
            'first_name' => 'Dr. Gabriel',
            'last_name' => 'Handoff',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'QaTestPass!1234',
        ]);
        $substituteDoctor->setEmailAddress('qa.substitute.clinica@synthetic.local');
        $substituteDoctor->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $substituteDoctor->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $substituteDoctor->id,
            'role' => 'doctor',
            'operational_preset' => 'doctor_only',
            'status' => 'active',
            'assigned_at' => now(),
        ]);

        $subProfile = DentistProfile::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'user_id' => $substituteDoctor->id,
            'license_number' => 'PRC-SUB-9901',
            'specialization' => 'General Dentistry',
        ]);
        $subProfile->verify($owner);

        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: $tenant->slug,
            tenantName: $tenant->name,
            status: 'active',
            userId: (int) $owner->id,
            role: 'org_owner',
        ));

        $crypto = app(PatientCryptoService::class);
        $p1Phone = $crypto->encryptPhone('+639179901001');
        $handoffPatient = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-HANDOFF-901',
            'first_name' => 'AaaHandoff',
            'last_name' => 'AaaPatient',
            'dob' => '1992-05-05',
            'gender' => 'female',
            'phone_ciphertext' => $p1Phone['ciphertext'],
            'phone_lookup_hmac' => $p1Phone['hmac'],
            'status' => 'active',
        ]);

        $p2Phone = $crypto->encryptPhone('+639179901002');
        $unrelatedPatient = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-OTHER-902',
            'first_name' => 'AaaUnrelated',
            'last_name' => 'AaaOther',
            'dob' => '1993-06-06',
            'gender' => 'male',
            'phone_ciphertext' => $p2Phone['ciphertext'],
            'phone_lookup_hmac' => $p2Phone['hmac'],
            'status' => 'active',
        ]);

        // Appointment belongs to primaryDoctor, NOT substituteDoctor
        $appt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $handoffPatient->id,
            'dentist_user_id' => $primaryDoctor->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => now()->toDateString(),
            'status' => 'checked_in',
            'revision' => 1,
        ]);

        $unrelatedAppt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $unrelatedPatient->id,
            'dentist_user_id' => $primaryDoctor->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => now()->toDateString(),
            'status' => 'confirmed',
            'revision' => 1,
        ]);
        $this->assertNotNull($unrelatedAppt->id);

        // Reception handed off queue ticket & encounter visit to substituteDoctor
        $ticket = QueueTicket::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $handoffPatient->id,
            'appointment_id' => $appt->id,
            'dentist_user_id' => $substituteDoctor->id,
            'scheduled_dentist_user_id' => $primaryDoctor->id,
            'checked_in_by_user_id' => $owner->id,
            'check_in_time' => now(),
            'queue_date' => now()->toDateString(),
            'queue_number' => 91,
            'queue_code' => 'DR91-20261111-001',
            'status' => 'done',
            'queue_type' => 'open_time',
        ]);

        PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $handoffPatient->id,
            'doctor_id' => $substituteDoctor->id,
            'treating_doctor_id' => $substituteDoctor->id,
            'appointment_id' => $appt->id,
            'queue_ticket_id' => $ticket->id,
            'status' => 'completed',
            'visit_type' => 'open_time',
            'started_at' => now()->subMinutes(10),
            'completed_at' => now(),
        ]);

        TenantContext::clear();
        BranchContext::clear();

        $res = $this->actingAs($substituteDoctor)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->withHeaders(['X-Tenant-Id' => (string) $tenant->id, 'X-Branch-Id' => (string) $branch->id])
            ->getJson('/app/follow-ups');

        $res->assertOk();
        $patientIds = collect($res->json('patients'))->pluck('id')->all();

        $this->assertContains($handoffPatient->id, $patientIds);
        $this->assertNotContains($unrelatedPatient->id, $patientIds);
    }

    public function test_update_member_accepts_team_based_preset_and_audit_logs_index_renders_all_sources(): void
    {
        Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);

        $tenant = Tenant::where('slug', 'dentra-qa-clinic-a')->firstOrFail();
        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('slug', 'dentra-qa-clinic-a-main')
            ->firstOrFail();

        $owner = User::findByEmail('qa.owner.clinica@qa.staging.xoftwarex.com');
        $staff = User::findByEmail('qa.staff.clinica@qa.staging.xoftwarex.com');
        $doctor = User::findByEmail('qa.doctor.clinica@qa.staging.xoftwarex.com');
        $this->assertNotNull($owner);
        $this->assertNotNull($staff);
        $this->assertNotNull($doctor);

        // 1. Foundation member update with default 'team_based' preset must succeed (not 422)
        $patchRes = $this->actingAs($owner)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->patchJson("/app/foundation/members/{$staff->id}", [
                'staff_category' => 'administrative_staff',
                'operational_preset' => 'team_based',
            ]);

        $patchRes->assertOk()->assertJsonPath('success', true);
        $this->assertSame(
            'administrative_staff',
            TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $staff->id)->value('staff_category')
        );

        // 2. Populate all 4 secondary audit tables queried by AuditTrailController::index
        $patient = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();
        $appt = Appointment::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();
        $ticket = QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();
        $visit = PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();

        AppointmentStatusHistory::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'appointment_id' => $appt->id,
            'from_status' => 'confirmed',
            'to_status' => 'checked_in',
            'actor_user_id' => $staff->id,
            'revision' => 2,
            'reason_code' => 'PATIENT_ARRIVED',
            'notes' => 'Checked in at reception',
            'created_at' => now(),
        ]);

        QueueAssignmentLog::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'queue_ticket_id' => $ticket->id,
            'original_dentist_user_id' => $doctor->id,
            'new_dentist_user_id' => $doctor->id,
            'assigned_by_user_id' => $staff->id,
            'reason' => 'Coverage handoff',
            'created_at' => now(),
        ]);

        LedgerEditLog::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'ledger_id' => null,
            'visit_id' => $visit->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'field_changed' => 'ledger_rows_upsert',
            'old_value' => null,
            'new_value' => '{"fee":1500}',
            'edit_reason' => 'Added prophylaxis',
            'edited_by_user_id' => $doctor->id,
        ]);

        $followUp = ClinicalFollowUp::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'responsible_user_id' => $doctor->id,
            'created_by_user_id' => $doctor->id,
            'followup_type' => 'post_treatment',
            'recommended_due_date' => now()->addWeek()->toDateString(),
            'status' => ClinicalFollowUp::STATUS_SCHEDULED,
            'notes' => '1-week review',
        ]);

        ClinicalFollowupLog::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'clinical_follow_up_id' => $followUp->id,
            'actor_user_id' => $doctor->id,
            'action' => 'created',
            'from_status' => null,
            'to_status' => ClinicalFollowUp::STATUS_SCHEDULED,
            'notes' => 'Created post-treatment recall',
            'created_at' => now(),
        ]);

        $auditRes = $this->actingAs($owner)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->getJson('/app/audit-logs');

        $auditRes->assertOk()->assertJsonPath('success', true);
        $content = $auditRes->getContent();
        $this->assertStringContainsString('appointment_history', $content);
        $this->assertStringContainsString('queue_log', $content);
        $this->assertStringContainsString('ledger_audit', $content);
        $this->assertStringContainsString('followup_audit', $content);
        $this->assertStringNotContainsString('Dr. Dr.', $content);
    }
}
