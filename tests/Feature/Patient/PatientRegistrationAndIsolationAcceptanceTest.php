<?php

namespace Tests\Feature\Patient;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientRegistrationAndIsolationAcceptanceTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    private Tenant $clinicA;

    private Tenant $clinicB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB1;

    private User $adminA;

    private User $doctorA1;

    private User $staffA1;

    private User $staffA2;

    private User $adminB;

    private User $doctorB1;

    private User $staffB1;

    protected function setUp(): void
    {
        parent::setUp();
        $pinnedNow = Carbon::parse('2026-12-14 10:00:00', 'Asia/Manila');
        Carbon::setTestNow($pinnedNow);
        CarbonImmutable::setTestNow($pinnedNow);
        MockSubscriptionProvider::clearOverrides();

        // 1. Clinic A (Multi-Branch Competing Clinic)
        $this->clinicA = Tenant::create([
            'name' => 'Alpha Dental Clinic',
            'slug' => 'alpha-dental-'.uniqid(),
            'status' => 'active',
        ]);

        // 2. Clinic B (Independent Competing Clinic)
        $this->clinicB = Tenant::create([
            'name' => 'Bravo Dental Studio',
            'slug' => 'bravo-dental-'.uniqid(),
            'status' => 'active',
        ]);

        // Set up Clinic A workforce & branches
        $this->adminA = User::create([
            'first_name' => 'Alice',
            'last_name' => 'Owner',
            'email' => 'alice.owner@alphadental.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        $this->doctorA1 = User::create([
            'first_name' => 'Marco',
            'last_name' => 'Reyes',
            'email' => 'dr.marco@alphadental.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->staffA1 = User::create([
            'first_name' => 'Sofia',
            'last_name' => 'Santos',
            'email' => 'sofia.staff@alphadental.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->staffA2 = User::create([
            'first_name' => 'Paolo',
            'last_name' => 'Gomez',
            'email' => 'paolo.staff@alphadental.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $memAdminA = TenantMembership::create([
            'tenant_id' => $this->clinicA->id,
            'user_id' => $this->adminA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantMembership::create([
            'tenant_id' => $this->clinicA->id,
            'user_id' => $this->doctorA1->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantMembership::create([
            'tenant_id' => $this->clinicA->id,
            'user_id' => $this->staffA1->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantMembership::create([
            'tenant_id' => $this->clinicA->id,
            'user_id' => $this->staffA2->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($this->clinicA, $this->adminA, $memAdminA));

        $this->branchA1 = Branch::create([
            'name' => 'Alpha Makati Main',
            'slug' => 'alpha-makati',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'name' => 'Alpha BGC Annex',
            'slug' => 'alpha-bgc',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->clinicA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->clinicA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->clinicA->id,
            'branch_id' => $this->branchA2->id,
            'user_id' => $this->staffA2->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $profileA1 = DentistProfile::create([
            'tenant_id' => $this->clinicA->id,
            'user_id' => $this->doctorA1->id,
            'license_number' => 'PRC-A1-'.uniqid(),
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profileA1->verify($this->adminA);

        // Set up Clinic B workforce & branch
        $this->adminB = User::create([
            'first_name' => 'Bruno',
            'last_name' => 'Director',
            'email' => 'bruno@bravodental.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        $this->doctorB1 = User::create([
            'first_name' => 'Elena',
            'last_name' => 'Tan',
            'email' => 'dr.elena@bravodental.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->staffB1 = User::create([
            'first_name' => 'Miguel',
            'last_name' => 'Lim',
            'email' => 'miguel.staff@bravodental.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $memAdminB = TenantMembership::create([
            'tenant_id' => $this->clinicB->id,
            'user_id' => $this->adminB->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantMembership::create([
            'tenant_id' => $this->clinicB->id,
            'user_id' => $this->doctorB1->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantMembership::create([
            'tenant_id' => $this->clinicB->id,
            'user_id' => $this->staffB1->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($this->clinicB, $this->adminB, $memAdminB));

        $this->branchB1 = Branch::create([
            'name' => 'Bravo Ortigas Center',
            'slug' => 'bravo-ortigas',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->clinicB->id,
            'branch_id' => $this->branchB1->id,
            'user_id' => $this->doctorB1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->clinicB->id,
            'branch_id' => $this->branchB1->id,
            'user_id' => $this->staffB1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $profileB1 = DentistProfile::create([
            'tenant_id' => $this->clinicB->id,
            'user_id' => $this->doctorB1->id,
            'license_number' => 'PRC-B1-'.uniqid(),
            'specialization' => 'Prosthodontics',
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profileB1->verify($this->adminB);

        TenantContext::clear();
        BranchContext::clear();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        MockSubscriptionProvider::clearOverrides();
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    /**
     * SCENARIO A — Clinic-owned patient registration and complete clinical lifecycle:
     * 1. Clinic A staff registers a patient.
     * 2. Verify patient record is NOT created as a workforce User or TenantMembership.
     * 3. Clinic A doctor/staff books an appointment and checks patient into queue.
     * 4. Clinic A doctor calls patient into clinical encounter, updates Odontogram,
     *    records treatments on Digital Index Card, and records partial payment.
     * 5. Patient profile endpoint returns full linked appointments, encounter, odontogram,
     *    Digital Index Card, and invoice/balance state.
     */
    public function test_scenario_a_clinic_owned_patient_registration_and_complete_clinical_lifecycle(): void
    {
        $userCountBefore = User::count();
        $membershipCountBefore = TenantMembership::count();

        // 1. Clinic A receptionist registers patient
        $regRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'Camille',
                'middle_name' => 'Reyes',
                'last_name' => 'Villanueva',
                'phone' => '09175551122',
                'email' => 'camille.villanueva@patient.local',
                'dob' => '1993-04-18',
                'gender' => 'female',
                'address' => '120 Ayala Ave, Makati City',
                'emergency_contact_name' => 'Roberto Villanueva',
                'emergency_contact_phone' => '09185559900',
                'intake_source' => 'walk_in',
            ]);

        $regRes->assertStatus(201);
        $patientId = (int) $regRes->json('patient.id');
        $this->assertGreaterThan(0, $patientId);

        // Verify separation of identities: no User or TenantMembership created for patient
        $this->assertSame($userCountBefore, User::count());
        $this->assertSame($membershipCountBefore, TenantMembership::count());
        $patientModel = Patient::withoutGlobalScopes()->findOrFail($patientId);
        $this->assertSame($this->clinicA->id, (int) $patientModel->tenant_id);
        $this->assertNull($patientModel->user_id);

        // 2. Schedule an Open-Time Appointment for today & check patient into queue
        $today = now('Asia/Manila')->format('Y-m-d');
        $apptRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $this->doctorA1->id,
                'appointment_day' => $today,
                'scheduling_type' => 'open_time',
                'notes' => 'Composite restoration and prophylaxis',
            ]);
        $apptRes->assertStatus(201);
        $appointmentId = (int) $apptRes->json('appointment.id');

        $queueRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $patientId,
                'dentist_user_id' => $this->doctorA1->id,
                'appointment_id' => $appointmentId,
                'queue_type' => 'open_time',
            ]);
        $queueRes->assertStatus(201);
        $ticketId = (int) $queueRes->json('ticket_id');

        // 3. Clinic A Doctor calls next patient in DCC -> creates PatientVisit encounter
        $callRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/call-next', [
                'dentist_user_id' => $this->doctorA1->id,
            ]);
        $callRes->assertStatus(200)->assertJsonPath('success', true);
        $visitId = (int) $callRes->json('visit_id');
        $this->assertGreaterThan(0, $visitId);

        // 4. Clinic A Doctor opens clinical encounter workspace (initializes SOAP note) and saves SOAP notes
        $openRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/clinical/encounters/{$visitId}");
        $openRes->assertStatus(200)->assertJsonPath('success', true);

        $notesRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/clinical/encounters/{$visitId}/notes", [
                'subjective' => 'Sensitivity on lower right molar #46.',
                'objective' => 'Class I occlusal caries on FDI #46; mild calculus.',
                'assessment' => 'Dental caries #46 and gingivitis.',
                'plan' => 'Composite restoration #46 and oral prophylaxis.',
            ]);
        $notesRes->assertStatus(200)->assertJsonPath('success', true);

        // 5. Clinic A Doctor records Odontogram tooth conditions (#46 and #11)
        $odonRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/clinical/encounters/{$visitId}/odontogram/conditions", [
                'tooth_numbers' => [46],
                'condition' => 'restored',
                'surfaces' => ['O'],
                'severity' => 'moderate',
                'notes' => 'Composite resin restoration completed on #46 occlusal.',
            ]);
        $odonRes->assertStatus(200)->assertJsonPath('success', true);

        // 6. Clinic A Doctor records treatment rows on Digital Index Card (Gross 2500, Discount 300, Net 2200, Paid 1000, Balance 1200)
        $ledgerRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/clinical/encounters/{$visitId}/ledger", [
                'rows' => [
                    [
                        'ledger_date' => $today,
                        'tooth_number' => '46',
                        'finding' => 'Light-cured composite restoration Class I (#46)',
                        'fee' => 1500.00,
                        'discount_amount' => 300.00,
                        'paid_amount' => 1000.00,
                    ],
                    [
                        'ledger_date' => $today,
                        'tooth_number' => '',
                        'finding' => 'Full-mouth oral prophylaxis and scaling',
                        'fee' => 1000.00,
                        'discount_amount' => 0.00,
                        'paid_amount' => 0.00,
                    ],
                ],
            ]);
        $ledgerRes->assertStatus(200)->assertJsonPath('success', true);
        $this->assertEquals(2500.00, $ledgerRes->json('visit_totals.fee'));
        $this->assertEquals(300.00, $ledgerRes->json('visit_totals.discount'));
        $this->assertEquals(2200.00, $ledgerRes->json('visit_totals.net'));
        $this->assertEquals(1000.00, $ledgerRes->json('visit_totals.paid'));
        $this->assertEquals(1200.00, $ledgerRes->json('visit_totals.balance'));

        // 7. Compile official invoice from visit and verify partial payment & remaining balance
        $invRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/billing/invoices/generate-from-visit/{$visitId}", [
                'payment_method' => 'cash',
                'notes' => 'Initial downpayment recorded at chairside.',
            ]);
        $invRes->assertStatus(200)->assertJsonPath('success', true);
        $this->assertEquals(2500.00, $invRes->json('invoice.subtotal'));
        $this->assertEquals(300.00, $invRes->json('invoice.discount_amount'));
        $this->assertEquals(2200.00, $invRes->json('invoice.total_amount'));
        $this->assertEquals(1000.00, $invRes->json('invoice.amount_paid'));
        $this->assertEquals(1200.00, $invRes->json('invoice.balance_due'));

        // 8. Complete clinical encounter
        $compRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/clinical/encounters/{$visitId}/complete", [
                'clinical_summary' => 'Completed #46 restoration and oral prophylaxis.',
                'follow_up_decision' => 'none',
            ]);
        $compRes->assertStatus(200)->assertJsonPath('success', true);

        // 9. Open Patient Profile (`GET /app/patients/{patientId}`) and verify all linked clinical & billing records
        $profileRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/patients/{$patientId}");

        $profileRes->assertStatus(200);
        $this->assertSame($visitId, $profileRes->json('patient.latest_visit_id'));
        $this->assertCount(1, $profileRes->json('patient.appointments'));
        $this->assertCount(1, $profileRes->json('patient.encounters'));
        $this->assertCount(1, $profileRes->json('patient.odontogram_summary'));
        $this->assertSame(46, $profileRes->json('patient.odontogram_summary.0.tooth_number'));
        $this->assertCount(2, $profileRes->json('patient.index_card'));
        $this->assertSame('V2 Clinical Ledger', $profileRes->json('patient.index_card.0.provenance'));
        $this->assertEquals(2200.00, $profileRes->json('patient.index_card_totals.net'));
        $this->assertEquals(1000.00, $profileRes->json('patient.index_card_totals.paid'));
        $this->assertEquals(1200.00, $profileRes->json('patient.index_card_totals.balance'));
        $this->assertCount(1, $profileRes->json('patient.billing'));
        $this->assertEquals(1200.00, $profileRes->json('patient.billing_totals.balance_due'));
    }

    /**
     * SCENARIO B — Cross-clinic and cross-branch isolation:
     * Clinic B staff/doctor attempts to access Clinic A's patient, encounter, odontogram,
     * Digital Index Card, appointment, queue, and invoice by ID or forged tenant headers/params.
     * Every attempt must be denied without leaking metadata.
     */
    public function test_scenario_b_cross_clinic_and_cross_branch_access_strictly_denied(): void
    {
        // Register patient in Clinic A (Branch A1)
        $regRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'Secret',
                'last_name' => 'AlphaPatient',
                'phone' => '09178887766',
                'email' => 'secret.alpha@patient.local',
                'dob' => '1988-11-11',
                'gender' => 'male',
            ]);
        $regRes->assertStatus(201);
        $patientAId = (int) $regRes->json('patient.id');

        // Create encounter & invoice in Clinic A
        TenantContext::set(new TenantContext($this->clinicA->id, $this->clinicA->slug, $this->clinicA->name, 'active', $this->doctorA1->id, 'doctor'));
        $visitA = PatientVisit::create([
            'tenant_id' => $this->clinicA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patientAId,
            'doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);
        $invoiceA = Invoice::create([
            'tenant_id' => $this->clinicA->id,
            'branch_id' => $this->branchA1->id,
            'invoice_number' => 'INV-A-0001',
            'patient_id' => $patientAId,
            'doctor_id' => $this->doctorA1->id,
            'visit_id' => $visitA->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 1500,
            'discount_amount' => 0,
            'tax_amount' => 0,
            'total_amount' => 1500,
            'amount_paid' => 0,
            'balance_due' => 1500,
            'created_by_user_id' => $this->doctorA1->id,
        ]);
        TenantContext::clear();

        // 1. Clinic B Doctor attempts to view Clinic A patient profile (even with forged ?tenant_id= and X-Tenant-Id)
        $this->actingAs($this->doctorB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->withHeader('X-Tenant-Id', (string) $this->clinicA->id)
            ->getJson("/app/patients/{$patientAId}?tenant_id={$this->clinicA->id}")
            ->assertStatus(404);

        // 2. Clinic B Staff attempts to update Clinic A patient
        $this->actingAs($this->staffB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->patchJson("/app/patients/{$patientAId}", [
                'first_name' => 'Hacked',
                'last_name' => 'Name',
                'phone' => '09178887766',
                'dob' => '1988-11-11',
                'gender' => 'male',
                'expected_updated_at' => now()->toIso8601String(),
            ])
            ->assertStatus(404);

        // 3. Clinic B Staff attempts to book appointment or queue ticket for Clinic A patient
        $this->actingAs($this->staffB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $patientAId,
                'dentist_user_id' => $this->doctorB1->id,
                'appointment_day' => now()->addDay()->format('Y-m-d'),
                'scheduling_type' => 'open_time',
            ])
            ->assertStatus(404);

        $this->actingAs($this->staffB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $patientAId,
                'dentist_user_id' => $this->doctorB1->id,
                'is_walk_in' => true,
            ])
            ->assertStatus(422);

        // 4. Clinic B Doctor attempts to open Clinic A clinical encounter, odontogram, ledger, and invoice
        $this->actingAs($this->doctorB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->getJson("/app/clinical/encounters/{$visitA->id}")
            ->assertStatus(404);

        $this->actingAs($this->doctorB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->getJson("/app/clinical/encounters/{$visitA->id}/odontogram")
            ->assertStatus(404);

        $this->actingAs($this->doctorB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->getJson("/app/clinical/encounters/{$visitA->id}/ledger")
            ->assertStatus(404);

        $this->actingAs($this->doctorB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->getJson("/app/billing/invoices/{$invoiceA->id}")
            ->assertStatus(404);

        // 5. Intra-tenant cross-branch check: Staff A2 (assigned only to Branch A2) cannot view or check in Branch A1 patient
        $this->actingAs($this->staffA2)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA2->id)
            ->getJson("/app/patients/{$patientAId}")
            ->assertStatus(403);

        $this->actingAs($this->staffA2)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA2->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $patientAId,
                'is_walk_in' => true,
            ])
            ->assertStatus(422)
            ->assertJsonPath('error', 'Patient belongs to another clinic branch and cannot be checked in here.');
    }

    /**
     * SCENARIO C — Same real-world person visits two competing clinics:
     * Clinic A and Clinic B both register a patient with the exact same name, phone, and email.
     * Both succeed independently without cross-clinic duplicate warning or record merging.
     */
    public function test_scenario_c_same_person_in_two_competing_clinics_is_independently_isolated(): void
    {
        $sharedPayload = [
            'first_name' => 'Gabriel',
            'middle_name' => 'Cruz',
            'last_name' => 'Mendoza',
            'phone' => '09171239876',
            'email' => 'gabriel.mendoza@sharedperson.ph',
            'dob' => '1990-07-15',
            'gender' => 'male',
            'address' => '88 Paseo de Roxas, Makati',
        ];

        // 1. Register in Clinic A
        $resA = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', $sharedPayload);

        $resA->assertStatus(201);
        $patientAId = (int) $resA->json('patient.id');
        $chartA = $resA->json('patient.chart_number');

        // 2. Register the exact same person in competing Clinic B -> succeeds with ZERO duplicate warning!
        $resB = $this->actingAs($this->staffB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->postJson('/app/patients', $sharedPayload);

        $resB->assertStatus(201);
        $patientBId = (int) $resB->json('patient.id');
        $chartB = $resB->json('patient.chart_number');

        // Distinct records, distinct tenant_ids, independent chart sequences
        $this->assertNotSame($patientAId, $patientBId);
        $this->assertSame('2026-00001', $chartA);
        $this->assertSame('2026-00001', $chartB);

        // 3. Searching by email or phone in Clinic A returns ONLY Clinic A's record
        $searchA = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=gabriel.mendoza@sharedperson.ph');

        $searchA->assertStatus(200);
        $this->assertCount(1, $searchA->json('data'));
        $this->assertSame($patientAId, $searchA->json('data.0.id'));

        // 4. Searching by email or phone in Clinic B returns ONLY Clinic B's record
        $searchB = $this->actingAs($this->staffB1)
            ->withSession(['active_tenant_id' => $this->clinicB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB1->id)
            ->getJson('/app/patients?search=09171239876');

        $searchB->assertStatus(200);
        $this->assertCount(1, $searchB->json('data'));
        $this->assertSame($patientBId, $searchB->json('data.0.id'));
    }

    /**
     * SCENARIO D — Walk-in patient without email or online account:
     * Staff registers a walk-in patient without an email address.
     * Registration, walk-in queue check-in, clinical encounter, Odontogram,
     * Digital Index Card, and cash billing work end-to-end without a portal account.
     */
    public function test_scenario_d_walk_in_patient_without_email_or_portal_account_works_end_to_end(): void
    {
        // 1. Register walk-in patient without email
        $regRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'Lolo',
                'last_name' => 'Dalisay',
                'phone' => '09192223344',
                'email' => null,
                'dob' => '1955-02-10',
                'gender' => 'male',
                'intake_source' => 'walk_in',
            ]);

        $regRes->assertStatus(201);
        $patientId = (int) $regRes->json('patient.id');

        $patient = Patient::withoutGlobalScopes()->findOrFail($patientId);
        $this->assertNull($patient->email_ciphertext);
        $this->assertNull($patient->email_lookup_hmac);
        $this->assertNull($patient->user_id);

        // 2. Check patient directly into walk-in queue
        $queueRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $patientId,
                'dentist_user_id' => $this->doctorA1->id,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ]);
        $queueRes->assertStatus(201);

        // 3. Doctor calls walk-in patient -> creates encounter
        $callRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/call-next', [
                'dentist_user_id' => $this->doctorA1->id,
            ]);
        $callRes->assertStatus(200);
        $visitId = (int) $callRes->json('visit_id');

        // 4. Record ledger row & full cash payment
        $today = now('Asia/Manila')->format('Y-m-d');
        $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/clinical/encounters/{$visitId}/ledger", [
                'rows' => [
                    [
                        'ledger_date' => $today,
                        'tooth_number' => '36',
                        'finding' => 'Simple tooth extraction #36',
                        'fee' => 1200.00,
                        'discount_amount' => 200.00,
                        'paid_amount' => 1000.00,
                    ],
                ],
            ])
            ->assertStatus(200);

        $invRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/billing/invoices/generate-from-visit/{$visitId}", [
                'payment_method' => 'cash',
            ]);
        $invRes->assertStatus(200);
        $this->assertEquals(1000.00, $invRes->json('invoice.total_amount'));
        $this->assertEquals(1000.00, $invRes->json('invoice.amount_paid'));
        $this->assertEquals(0.00, $invRes->json('invoice.balance_due'));
        $this->assertSame('paid', $invRes->json('invoice.payment_status'));
    }

    /**
     * SCENARIO E — Workforce membership or user account revocation:
     * When a clinic employee's TenantMembership, BranchMembership, or User status is revoked/suspended,
     * active sessions are immediately denied access to protected clinic operations.
     */
    public function test_scenario_e_revoked_workforce_membership_immediately_blocks_clinic_operations(): void
    {
        // 1. Verify staffA1 initially has access to Clinic A patient directory
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients')
            ->assertStatus(200);

        // 2. Revoke staffA1's BranchMembership -> branch operations fail closed with 403 BRANCH_ACCESS_DENIED
        BranchMembership::where('tenant_id', $this->clinicA->id)
            ->where('user_id', $this->staffA1->id)
            ->update(['status' => 'inactive']);

        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients')
            ->assertStatus(403)
            ->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');

        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->getJson('/app/staff/dashboard')
            ->assertStatus(403);

        // 3. Revoke staffA1's TenantMembership -> tenant operations fail closed with 403 TENANT_MEMBERSHIP_REQUIRED
        TenantMembership::where('tenant_id', $this->clinicA->id)
            ->where('user_id', $this->staffA1->id)
            ->update(['status' => 'suspended']);

        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->getJson('/app/patients')
            ->assertStatus(403)
            ->assertJsonPath('error', 'TENANT_MEMBERSHIP_REQUIRED');

        // 4. Suspend doctorA1's User account -> all protected routes fail closed with 403 USER_ACCOUNT_INACTIVE
        $this->doctorA1->update(['status' => 'suspended']);

        $this->actingAs($this->doctorA1->fresh())
            ->withSession(['active_tenant_id' => $this->clinicA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/dcc')
            ->assertStatus(403)
            ->assertJsonPath('error', 'USER_ACCOUNT_INACTIVE');
    }
}

