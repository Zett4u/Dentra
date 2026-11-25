<?php

namespace Tests\Feature\Security;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\LedgerEditLog;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * P0 — Role-Based and Team-Based Access Control Verification
 *
 * Tests concrete fixes for DEF-P0-01 .. DEF-P0-06:
 * - ClinicalWorkspaceController::resolvePatientWorkspace capability/branch/read-only enforcement
 * - PatientProfileService clinical PHI redaction (odontogram, clinical_summary, ledger finding, edit_logs)
 * - DentistStatusController capability & verified standing enforcement
 * - FollowUpCenterController capability_overrides & dental_assistant billing separation
 * - AuditTrailController admin governance event filtering for non-admins
 * - team_based default when operations_mode is unset
 */
class P0RoleAndTeamAuthorizationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Tenant $otherTenant;

    private Branch $branch1;

    private Branch $branch2;

    private User $owner;

    private User $doctor;

    private User $unverifiedDoctor;

    private User $reception;

    private User $dentalAssistant;

    private Patient $patientB1;

    private Patient $patientB2;

    private Patient $otherTenantPatient;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'P0 Stabilization Dental',
            'slug' => 'p0-stab-'.uniqid(),
            'xoftware_org_id' => 'org-p0-'.uniqid(),
            'status' => 'active',
            'operations_mode' => 'team_based',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addDays(30),
            'entitlements' => [
                'max_users' => 20,
                'max_doctors' => 10,
                'max_branches' => 5,
                'modules' => ['emr', 'queue', 'clinic_billing', 'billing', 'patient_management', 'appointments', 'multi_branch'],
            ],
            'subscription_version' => 1,
        ]);

        $this->otherTenant = Tenant::create([
            'name' => 'Competitor Dental',
            'slug' => 'comp-'.uniqid(),
            'xoftware_org_id' => 'org-comp-'.uniqid(),
            'status' => 'active',
            'operations_mode' => 'team_based',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->otherTenant->id,
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addDays(30),
            'subscription_version' => 1,
        ]);

        $this->branch1 = Branch::create(['tenant_id' => $this->tenant->id, 'name' => 'Branch One', 'slug' => 'b1', 'status' => 'active']);
        $this->branch2 = Branch::create(['tenant_id' => $this->tenant->id, 'name' => 'Branch Two', 'slug' => 'b2', 'status' => 'active']);
        $otherBranch = Branch::create(['tenant_id' => $this->otherTenant->id, 'name' => 'Other Branch', 'slug' => 'ob', 'status' => 'active']);

        $this->owner = $this->makeMember('org_owner', 'admin', 'admin', $this->branch1, 'branch_admin');
        $this->doctor = $this->makeMember('doctor', 'doctor', 'doctor', $this->branch1, 'doctor');
        $docProfile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-P0-100',
            'status' => 'active',
        ]);
        $docProfile->verify($this->owner);

        $this->unverifiedDoctor = $this->makeMember('doctor', 'doctor', 'doctor', $this->branch1, 'doctor');
        DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->unverifiedDoctor->id,
            'license_number' => 'PENDING-P0',
            'status' => 'active',
        ]);

        $this->reception = $this->makeMember('staff', 'staff', 'receptionist', $this->branch1, 'staff');
        $this->dentalAssistant = $this->makeMember('staff', 'staff', 'dental_assistant', $this->branch1, 'staff');

        $this->patientB1 = $this->makePatient($this->tenant, $this->branch1, '2026-P001', 'Elena', 'Navarro');
        $this->patientB2 = $this->makePatient($this->tenant, $this->branch2, '2026-P002', 'Marco', 'Tolentino');
        $this->otherTenantPatient = $this->makePatient($this->otherTenant, $otherBranch, '2026-P999', 'Foreign', 'Patient');
    }

    private function makeMember(string $membershipRole, string $userRole, string $category, Branch $b, string $branchRole): User
    {
        $u = new User([
            'first_name' => ucfirst($category),
            'last_name' => 'User',
            'role' => $userRole,
            'status' => 'active',
            'password' => 'SecretPass123!',
        ]);
        $u->setEmailAddress($category.'.'.uniqid().'@p0.test');
        $u->save();

        TenantMembership::create([
            'tenant_id' => $b->tenant_id,
            'user_id' => $u->id,
            'role' => $membershipRole,
            'staff_category' => $category,
            'primary_branch_id' => $b->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $b->tenant_id,
            'branch_id' => $b->id,
            'user_id' => $u->id,
            'role' => $branchRole,
            'status' => 'active',
        ]);

        return $u;
    }

    private function makePatient(Tenant $t, Branch $b, string $chart, string $first, string $last): Patient
    {
        $p = Patient::create([
            'tenant_id' => $t->id,
            'chart_number' => $chart,
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1991-03-14',
            'gender' => 'female',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $t->id,
            'patient_id' => $p->id,
            'branch_id' => $b->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $p;
    }

    private function sessionFor(Branch $b): array
    {
        return ['active_tenant_id' => $b->tenant_id, 'active_branch_id' => $b->id];
    }

    public function test_def_p0_01_resolve_patient_workspace_blocks_non_clinicians_unverified_doctors_and_cross_branch_without_mutating_db(): void
    {
        $visitCountBefore = PatientVisit::withoutGlobalScopes()->where('patient_id', $this->patientB1->id)->count();

        // Receptionist, dental assistant, and unverified doctor MUST NOT open or auto-create a clinical encounter
        foreach ([$this->reception, $this->dentalAssistant, $this->unverifiedDoctor] as $unauthorized) {
            $this->actingAs($unauthorized)
                ->withSession($this->sessionFor($this->branch1))
                ->get("/app/clinical/patients/{$this->patientB1->id}/workspace")
                ->assertForbidden();
        }

        // Cross-branch access to Branch 2 patient from Branch 1 session is denied
        $this->actingAs($this->doctor)
            ->withSession($this->sessionFor($this->branch1))
            ->get("/app/clinical/patients/{$this->patientB2->id}/workspace")
            ->assertForbidden();

        // Cross-tenant access fails closed with 404
        $this->actingAs($this->doctor)
            ->withSession($this->sessionFor($this->branch1))
            ->get("/app/clinical/patients/{$this->otherTenantPatient->id}/workspace")
            ->assertNotFound();

        $this->assertSame(
            $visitCountBefore,
            PatientVisit::withoutGlobalScopes()->where('patient_id', $this->patientB1->id)->count(),
            'Unauthorized workspace resolution must not auto-create PatientVisit rows.'
        );

        // Verified doctor in matching branch CAN resolve/initialize workspace
        $this->actingAs($this->doctor)
            ->withSession($this->sessionFor($this->branch1))
            ->get("/app/clinical/patients/{$this->patientB1->id}/workspace")
            ->assertRedirect();
    }

    public function test_def_p0_02_patient_profile_redacts_odontogram_clinical_notes_and_ledger_findings_for_non_clinicians(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patientB1->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'completed',
            'chief_complaint' => 'SECRET_TOOTHACHE_COMPLAINT',
            'clinical_summary' => 'SECRET_RCT_SUMMARY',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
        ]);

        ClinicalNote::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientB1->id,
            'doctor_id' => $this->doctor->id,
            'subjective' => 'SECRET_SUBJECTIVE_SOAP',
            'objective' => 'SECRET_OBJECTIVE_SOAP',
            'assessment' => 'SECRET_ASSESSMENT_SOAP',
            'plan' => 'SECRET_PLAN_SOAP',
            'is_locked' => true,
            'version' => 1,
        ]);

        PatientToothRecord::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patientB1->id,
            'visit_id' => $visit->id,
            'recorded_by_user_id' => $this->doctor->id,
            'tooth_number' => 16,
            'surface' => 'Occlusal',
            'condition' => 'Deep Caries',
            'notes' => 'SECRET_ODONTOGRAM_NOTE',
            'is_active' => true,
        ]);

        $ledger = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientB1->id,
            'doctor_id' => $this->doctor->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '16',
            'finding' => 'SECRET_IRREVERSIBLE_PULPITIS',
            'fee' => 3500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1000.00,
            'remarks' => 'SECRET_CLINICAL_REMARK',
            'status' => 'in_progress',
            'is_deleted' => false,
        ]);

        LedgerEditLog::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientB1->id,
            'ledger_id' => $ledger->id,
            'doctor_id' => $this->doctor->id,
            'edited_by_user_id' => $this->doctor->id,
            'field_changed' => 'procedure_added',
            'new_value' => json_encode(['finding' => 'SECRET_IRREVERSIBLE_PULPITIS', 'tooth_number' => '16', 'fee' => 3500]),
            'edit_reason' => 'SECRET_EDIT_REASON',
        ]);

        // Receptionist sees financial balances cleanly but ZERO clinical secrets
        $staffRes = $this->actingAs($this->reception)
            ->withSession($this->sessionFor($this->branch1))
            ->getJson("/app/patients/{$this->patientB1->id}");
        $staffRes->assertOk();
        $raw = $staffRes->getContent();
        $this->assertStringNotContainsString('SECRET_TOOTHACHE_COMPLAINT', $raw);
        $this->assertStringNotContainsString('SECRET_RCT_SUMMARY', $raw);
        $this->assertStringNotContainsString('SECRET_SUBJECTIVE_SOAP', $raw);
        $this->assertStringNotContainsString('SECRET_ODONTOGRAM_NOTE', $raw);
        $this->assertStringNotContainsString('SECRET_IRREVERSIBLE_PULPITIS', $raw);
        $this->assertStringNotContainsString('SECRET_CLINICAL_REMARK', $raw);
        $this->assertStringNotContainsString('SECRET_EDIT_REASON', $raw);
        $this->assertSame([], $staffRes->json('patient.odontogram_summary'));
        $this->assertNull($staffRes->json('patient.encounters.0.workspace_url'));
        $this->assertEquals(3500.00, $staffRes->json('patient.index_card.0.fee'));

        // Verified clinician sees full clinical picture
        $docRes = $this->actingAs($this->doctor)
            ->withSession($this->sessionFor($this->branch1))
            ->getJson("/app/patients/{$this->patientB1->id}");
        $docRes->assertOk();
        $this->assertCount(1, $docRes->json('patient.odontogram_summary'));
        $this->assertSame('SECRET_RCT_SUMMARY', $docRes->json('patient.encounters.0.clinical_summary'));
        $this->assertSame('SECRET_IRREVERSIBLE_PULPITIS', $docRes->json('patient.index_card.0.finding'));

        // DEF-P0-02 (ClinicalLedgerController::index): Staff financial read redacts clinical PHI while keeping fees
        $staffLedger = $this->actingAs($this->reception)
            ->withSession($this->sessionFor($this->branch1))
            ->getJson("/app/clinical/encounters/{$visit->id}/ledger");
        $staffLedger->assertOk();
        $staffLedgerRaw = $staffLedger->getContent();
        $this->assertStringNotContainsString('SECRET_IRREVERSIBLE_PULPITIS', $staffLedgerRaw);
        $this->assertStringNotContainsString('SECRET_CLINICAL_REMARK', $staffLedgerRaw);
        $this->assertStringNotContainsString('SECRET_EDIT_REASON', $staffLedgerRaw);
        $this->assertSame('[REDACTED_CLINICAL_PHI]', $staffLedger->json('rows.0.finding'));
        $this->assertEquals(3500.00, $staffLedger->json('rows.0.fee'));

        $docLedger = $this->actingAs($this->doctor)
            ->withSession($this->sessionFor($this->branch1))
            ->getJson("/app/clinical/encounters/{$visit->id}/ledger");
        $docLedger->assertOk();
        $this->assertSame('SECRET_IRREVERSIBLE_PULPITIS', $docLedger->json('rows.0.finding'));
    }

    public function test_def_p0_03_04_05_06_dentist_status_followup_overrides_dental_assistant_billing_and_audit_separation(): void
    {
        // DEF-P0-03: Unverified doctor cannot change own chair status; staff cannot self-target even in solo_practice; revoked queue.manage blocks staff
        $this->actingAs($this->unverifiedDoctor)
            ->withSession($this->sessionFor($this->branch1))
            ->patchJson('/app/dentists/status', ['status' => 'available'])
            ->assertForbidden();

        $this->actingAs($this->reception)
            ->withSession($this->sessionFor($this->branch1))
            ->patchJson('/app/dentists/status', ['status' => 'break_time'])
            ->assertForbidden();

        $this->branch1->update(['operations_mode' => 'solo_practice']);
        $this->actingAs($this->reception)
            ->withSession($this->sessionFor($this->branch1))
            ->patchJson('/app/dentists/status', ['status' => 'break_time'])
            ->assertForbidden();
        $this->assertDatabaseMissing('dentist_profiles', ['tenant_id' => $this->tenant->id, 'user_id' => $this->reception->id]);
        $this->branch1->update(['operations_mode' => 'team_based']);

        TenantMembership::where('tenant_id', $this->tenant->id)
            ->where('user_id', $this->reception->id)
            ->update(['capability_overrides' => ['queue.manage' => false, 'reminders.manage' => false, 'appointments.manage_status' => false]]);

        $this->actingAs($this->reception)
            ->withSession($this->sessionFor($this->branch1))
            ->patchJson('/app/dentists/status', ['dentist_user_id' => $this->doctor->id, 'status' => 'break_time'])
            ->assertForbidden();

        // DEF-P0-05: Revoked overrides immediately block FollowUp mutations
        $this->actingAs($this->reception)
            ->withSession($this->sessionFor($this->branch1))
            ->postJson('/app/follow-ups', ['patient_id' => $this->patientB1->id, 'followup_type' => 'recall', 'recommended_due_date' => now()->addDays(7)->toDateString()])
            ->assertForbidden();

        // Dental assistant without billing.write / reminders.manage cannot fire payment reminders
        $this->actingAs($this->dentalAssistant)
            ->withSession($this->sessionFor($this->branch1))
            ->postJson('/app/follow-ups/payment-remind', ['patient_id' => $this->patientB1->id])
            ->assertForbidden();

        // Dental assistant cannot view/record billing invoices by default
        $inv = Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patientB1->id,
            'invoice_number' => 'INV-P0-001',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 500,
            'discount_amount' => 0,
            'tax_amount' => 0,
            'total_amount' => 500,
            'amount_paid' => 0,
            'balance_due' => 500,
            'created_by_user_id' => $this->owner->id,
        ]);

        $this->actingAs($this->dentalAssistant)
            ->withSession($this->sessionFor($this->branch1))
            ->postJson("/app/billing/invoices/{$inv->id}/payments", ['amount' => 500, 'payment_method' => 'cash'])
            ->assertForbidden();

        // DEF-P0-06: Admin governance events in security_audit_events are hidden from non-admin staff/doctors on /app/audit-logs
        SecurityAuditEvent::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'actor_type' => 'user',
            'actor_id' => $this->owner->id,
            'action' => 'workforce.invitation.sent',
            'resource_type' => 'workforce_invitation',
            'resource_id' => '999',
            'context' => ['marker' => 'ADMIN_GOVERNANCE_ONLY'],
            'occurred_at' => now(),
        ]);

        $docAudit = $this->actingAs($this->doctor)
            ->withSession($this->sessionFor($this->branch1))
            ->getJson('/app/audit-logs');
        $docAudit->assertOk();
        $this->assertStringNotContainsString('ADMIN_GOVERNANCE_ONLY', $docAudit->getContent());

        $ownerAudit = $this->actingAs($this->owner)
            ->withSession($this->sessionFor($this->branch1))
            ->getJson('/app/audit-logs');
        $ownerAudit->assertOk();
        $this->assertStringContainsString('ADMIN_GOVERNANCE_ONLY', $ownerAudit->getContent());

        // High #1: Solo-practice staff cannot call-next or auto-provision DentistProfile
        $this->branch1->update(['operations_mode' => 'solo_practice']);
        $this->actingAs($this->owner)
            ->withSession($this->sessionFor($this->branch1))
            ->postJson('/app/queue/call-next', ['dentist_user_id' => $this->dentalAssistant->id])
            ->assertForbidden();
        $this->assertDatabaseMissing('dentist_profiles', [
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentalAssistant->id,
        ]);
        $this->branch1->update(['operations_mode' => 'team_based']);

        // Medium #6: Revoking clinical_records.write immediately blocks odontogram writes for verified doctor
        $openVisit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patientB1->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'started_at' => now(),
        ]);
        TenantMembership::where('tenant_id', $this->tenant->id)
            ->where('user_id', $this->doctor->id)
            ->update(['capability_overrides' => ['clinical_records.write' => false]]);
        $this->actingAs($this->doctor)
            ->withSession($this->sessionFor($this->branch1))
            ->postJson("/app/clinical/encounters/{$openVisit->id}/odontogram/conditions", [
                'tooth_numbers' => [16],
                'condition' => 'caries',
            ])
            ->assertForbidden();
    }
}
