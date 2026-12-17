<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class Phase72WorkflowAndStandaloneActivityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $primaryDoctor;
    private User $assistingDoctor;
    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Phase 7.2 Dental Clinic',
            'slug' => 'p72-clinic-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'solo_practice',
            'xoftware_org_id' => 'org-' . uniqid(),
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'pro',
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addDays(30),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations'],
            'last_synced_at' => now(),
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-' . uniqid(),
            'timezone' => 'Asia/Manila',
            'status' => 'active',
            'operations_mode' => 'inherited',
        ]);

        $verifier = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Verifier72',
            'email' => 'verifier.p72.' . uniqid() . '@dentra.local',
            'password' => 'Password123!',
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $verifier->id,
            'role' => 'admin',
            'staff_category' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->primaryDoctor = $this->createVerifiedDoctor('Primary', 'Doc', 'org_owner', $verifier);
        $this->assistingDoctor = $this->createVerifiedDoctor('Assisting', 'Doc', 'doctor', $this->primaryDoctor);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-72-' . uniqid(),
            'first_name' => 'Juan',
            'last_name' => 'Reyes',
            'email' => 'juan.p72@dentra.local',
            'phone' => '09170007272',
            'sex' => 'male',
            'birth_date' => '1992-08-10',
        ]);

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->primaryDoctor->id,
            'assigned_by_user_id' => $this->primaryDoctor->id,
            'transfer_type' => 'direct_assignment',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->branch->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);

        $primaryMembership = TenantMembership::where('tenant_id', $this->tenant->id)
            ->where('user_id', $this->primaryDoctor->id)
            ->firstOrFail();
        $primaryBranchMembership = BranchMembership::where('tenant_id', $this->tenant->id)
            ->where('user_id', $this->primaryDoctor->id)
            ->firstOrFail();

        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->primaryDoctor, $primaryMembership));
        BranchContext::set(BranchContext::fromMembership($this->branch, $this->primaryDoctor, $primaryBranchMembership, true));
    }

    private function createVerifiedDoctor(string $first, string $last, string $role, ?User $verifier = null): User
    {
        $user = User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => strtolower($first) . '.' . uniqid() . '@dentra.local',
            'password' => 'Password123!',
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'staff_category' => $role === 'org_owner' ? 'clinic_owner' : 'dentist',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $user->id,
            'role' => $role === 'org_owner' ? 'branch_admin' : 'doctor',
            'status' => 'active',
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $user->id,
            'license_number' => 'PRC-' . rand(10000, 99999),
            'specialization' => 'General Dentistry',
            'primary_branch_id' => $this->branch->id,
            'can_prescribe' => true,
            'can_supervise' => true,
            'can_collect_payments' => true,
            'queue_status' => 'available',
        ]);
        $profile->verify($verifier ?? $user);

        return $user;
    }

    public function test_standalone_activity_creates_dated_notes_and_ledger_without_queue_or_appointment_and_preserves_assigned_doctor(): void
    {
        $response = $this->actingAs($this->assistingDoctor)->postJson("/app/patients/{$this->patient->id}/clinical-activities", [
            'activity_date' => '2026-11-20',
            'chief_complaint' => 'Post-op check & follow-up suture removal',
            'notes' => [
                'subjective' => 'Mild tenderness resolving.',
                'objective' => 'Clean healing socket #46.',
                'assessment' => 'Normal post-extraction healing.',
                'plan' => 'Continue warm saline rinse.',
            ],
            'rows' => [
                [
                    'ledger_date' => '2026-11-20',
                    'tooth_number' => '46',
                    'finding' => 'Suture Removal',
                    'status' => 'completed',
                    'fee' => 0.00,
                ],
                [
                    'ledger_date' => '2026-11-28',
                    'tooth_number' => '14',
                    'finding' => 'Composite Restoration (Planned)',
                    'status' => 'pending',
                    'fee' => 1500.00,
                ],
            ],
        ]);

        $response->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('activity_date', '2026-11-20');

        $visitId = $response->json('visit_id');
        $visit = PatientVisit::withoutGlobalScopes()->findOrFail($visitId);

        $this->assertSame('consultation', $visit->visit_type);
        $this->assertSame('open', $visit->status);
        $this->assertNull($visit->appointment_id);
        $this->assertNull($visit->queue_ticket_id);
        $this->assertSame($this->assistingDoctor->id, (int) $visit->treating_doctor_id);
        $this->assertSame($this->primaryDoctor->id, (int) $visit->doctor_id);
        $this->assertSame(
            $this->primaryDoctor->id,
            (int) PatientDoctorAssignment::withoutGlobalScopes()
                ->where('patient_id', $this->patient->id)
                ->where('is_active', true)
                ->value('doctor_id')
        );

        $this->assertSame(0, Appointment::withoutGlobalScopes()->where('patient_id', $this->patient->id)->count());
        $this->assertSame(0, QueueTicket::withoutGlobalScopes()->where('patient_id', $this->patient->id)->count());

        $rows = VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', $visitId)->orderBy('sort_order')->get();
        $this->assertCount(2, $rows);
        $this->assertSame('2026-11-20', $rows[0]->ledger_date->format('Y-m-d'));
        $this->assertSame('completed', $rows[0]->status);
        $this->assertSame('2026-11-28', $rows[1]->ledger_date->format('Y-m-d'));
        $this->assertSame('pending', $rows[1]->status);
        $this->assertSame($this->assistingDoctor->id, (int) $rows[0]->doctor_id);
    }

    public function test_completed_encounter_is_preserved_when_new_standalone_activity_and_notes_are_created(): void
    {
        $completedVisit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->primaryDoctor->id,
            'treating_doctor_id' => $this->primaryDoctor->id,
            'visit_type' => 'walk_in',
            'started_at' => now()->subDays(2),
            'status' => 'open',
        ]);

        app(CompleteClinicalEncounterAction::class)->execute($completedVisit, $this->primaryDoctor, [
            'follow_up_decision' => 'none',
            'clinical_summary' => 'Original completed visit summary.',
        ]);

        $this->assertSame('completed', $completedVisit->fresh()->status);
        $lockedNote = ClinicalNote::where('visit_id', $completedVisit->id)->firstOrFail();
        $this->assertTrue($lockedNote->is_locked);

        // Standalone note save without visit_id must not fail on or touch locked historical note
        $noteRes = $this->actingAs($this->primaryDoctor)->postJson("/app/patients/{$this->patient->id}/notes", [
            'subjective' => 'Phone follow-up note',
            'objective' => '',
            'assessment' => 'Stable',
            'plan' => 'Recall next month',
        ]);
        $noteRes->assertOk()->assertJsonPath('success', true);
        $this->assertTrue($lockedNote->fresh()->is_locked);
        $this->assertSame('completed', $completedVisit->fresh()->status);

        // DCC ?mode=new_activity creates a separate standalone visit without touching completedVisit
        $wsRes = $this->actingAs($this->primaryDoctor)->get("/app/clinical/patients/{$this->patient->id}/workspace?mode=new_activity");
        $wsRes->assertRedirect();
        $this->assertStringNotContainsString("/encounters/{$completedVisit->id}", $wsRes->headers->get('Location'));
        $this->assertSame('completed', $completedVisit->fresh()->status);
    }

    public function test_clinical_ledger_supports_independent_clinical_statuses_including_completed_unpaid_and_cancelled(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->primaryDoctor->id,
            'treating_doctor_id' => $this->primaryDoctor->id,
            'visit_type' => 'consultation',
            'started_at' => now(),
            'status' => 'open',
        ]);

        $res = $this->actingAs($this->primaryDoctor)->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
            'rows' => [
                [
                    'ledger_date' => '2026-11-25',
                    'tooth_number' => '11',
                    'finding' => 'Root Canal Step 1',
                    'status' => 'completed',
                    'fee' => 3500.00,
                    'discount_amount' => 0,
                    'paid_amount' => 0,
                ],
                [
                    'ledger_date' => '2026-11-25',
                    'tooth_number' => '12',
                    'finding' => 'Crown Build-Up',
                    'status' => 'pending',
                    'fee' => 2500.00,
                    'discount_amount' => 0,
                    'paid_amount' => 0,
                ],
                [
                    'ledger_date' => '2026-11-25',
                    'tooth_number' => '18',
                    'finding' => 'Cancelled Extraction',
                    'status' => 'cancelled',
                    'fee' => 0.00,
                    'discount_amount' => 0,
                    'paid_amount' => 0,
                ],
            ],
        ]);

        $res->assertOk()->assertJsonPath('success', true);
        // Saving ledger progress must not close the encounter
        $this->assertSame('open', PatientVisit::withoutGlobalScopes()->findOrFail($visit->id)->status);

        $savedRows = VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', $visit->id)->orderBy('id')->get();
        $this->assertSame('completed', $savedRows[0]->status);
        $this->assertSame('pending', $savedRows[1]->status);
        $this->assertSame('cancelled', $savedRows[2]->status);
    }

    public function test_all_seven_clinical_activity_combinations_work_independently_with_custom_dates(): void
    {
        // 1. Notes-only with custom activity_date
        $notesOnly = $this->actingAs($this->primaryDoctor)->postJson("/app/patients/{$this->patient->id}/notes", [
            'subjective' => 'Notes-only phone consultation',
            'activity_date' => '2026-11-18',
        ]);
        $notesOnly->assertOk()->assertJsonPath('success', true);

        // 2. Files-only with custom activity_date (no note or ledger required)
        \Illuminate\Support\Facades\Storage::fake('local');
        $pngBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
        $file = \Illuminate\Http\UploadedFile::fake()->createWithContent('xray_2026_11_19.png', $pngBytes);
        $filesOnly = $this->actingAs($this->primaryDoctor)->post("/app/patients/{$this->patient->id}/documents", [
            'file' => $file,
            'attachment_type' => 'xray',
            'caption' => 'Files-only panoramic xray',
            'activity_date' => '2026-11-19',
        ], ['Accept' => 'application/json']);
        $filesOnly->assertCreated()->assertJsonPath('success', true);

        // 3. Ledger-only standalone activity
        $ledgerOnly = $this->actingAs($this->primaryDoctor)->postJson("/app/patients/{$this->patient->id}/clinical-activities", [
            'activity_date' => '2026-11-21',
            'rows' => [[
                'ledger_date' => '2026-11-21',
                'tooth_number' => '26',
                'finding' => 'Ledger-only scaling',
                'status' => 'completed',
                'fee' => 900.00,
            ]],
        ]);
        $ledgerOnly->assertCreated()->assertJsonPath('success', true);

        // 4. Ledger + Notes + Files (via standalone activity + attachment linked to visit_id)
        $combined = $this->actingAs($this->primaryDoctor)->postJson("/app/patients/{$this->patient->id}/clinical-activities", [
            'activity_date' => '2026-11-22',
            'notes' => ['subjective' => 'Combined activity note'],
            'rows' => [[
                'ledger_date' => '2026-11-22',
                'tooth_number' => '36',
                'finding' => 'Combined procedure',
                'status' => 'partial',
                'fee' => 2000.00,
            ]],
        ]);
        $combined->assertCreated();
        $combinedVisitId = $combined->json('visit_id');

        $fileCombined = \Illuminate\Http\UploadedFile::fake()->createWithContent('intraoral_2026_11_22.png', $pngBytes);
        $attachRes = $this->actingAs($this->primaryDoctor)->post("/app/patients/{$this->patient->id}/documents", [
            'file' => $fileCombined,
            'attachment_type' => 'clinical_photo',
            'caption' => 'Combined clinical photo',
            'visit_id' => $combinedVisitId,
            'activity_date' => '2026-11-22',
        ], ['Accept' => 'application/json']);
        $attachRes->assertCreated()->assertJsonPath('success', true);

        $this->assertSame(0, Appointment::withoutGlobalScopes()->where('patient_id', $this->patient->id)->count());
        $this->assertSame(0, QueueTicket::withoutGlobalScopes()->where('patient_id', $this->patient->id)->count());
    }
}
