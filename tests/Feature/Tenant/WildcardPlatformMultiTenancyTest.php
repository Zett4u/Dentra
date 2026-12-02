<?php

namespace Tests\Feature\Tenant;

use App\Context\TenantContext;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\ProcedureTemplate;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WildcardPlatformMultiTenancyTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA;
    private Branch $branchB;
    private User $doctorA;
    private User $doctorB;

    protected function setUp(): void
    {
        parent::setUp();

        // 1. Setup Tenant A
        $this->tenantA = Tenant::create([
            'name' => 'Zen Dental Aesthetic Studio',
            'slug' => 'zen-dental',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'reply_to_email' => 'contact@zendental.ph',
            'clinical_preferences' => [
                'public_headline' => 'Excellence in Cosmetic Dentistry at Zen Dental',
            ],
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Zen Makati Flagship',
            'slug' => 'zen-makati',
            'address' => 'Ayala Avenue, Makati City',
            'phone' => '+63 2 8111 2222',
            'status' => 'active',
            'operating_hours' => 'Mon–Sat: 9:00 AM – 6:00 PM',
        ]);

        $this->doctorA = new User([
            'first_name' => 'Carlos',
            'last_name' => 'Dominguez',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $this->doctorA->setEmailAddress('dr.carlos@zendental.ph');
        $this->doctorA->save();

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'specialization' => 'Aesthetic Prosthodontics',
            'prc_license_number' => '0089211',
            'bio' => 'Senior aesthetic specialist at Zen Dental.',
        ]);

        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'trigger_keyword' => 'Zen Porcelain Veneer',
            'finding_text' => 'Porcelain veneer aesthetic restoration',
            'clinical_summary' => 'Comprehensive veneer consultation and digital preview',
            'default_fee' => 25000.00,
            'is_active' => true,
        ]);

        // 2. Setup Tenant B
        $this->tenantB = Tenant::create([
            'name' => 'Manila Aesthetic Center',
            'slug' => 'manila-aesthetic',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'reply_to_email' => 'hello@manilaaesthetic.ph',
            'clinical_preferences' => [
                'public_headline' => 'Precision Orthodontics at Manila Aesthetic',
            ],
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'BGC Dental Lounge',
            'slug' => 'bgc-lounge',
            'address' => 'High Street, Taguig City',
            'phone' => '+63 2 8333 4444',
            'status' => 'active',
            'operating_hours' => 'Mon–Sun: 10:00 AM – 8:00 PM',
        ]);

        $this->doctorB = new User([
            'first_name' => 'Bea',
            'last_name' => 'Alonzo-Reyes',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $this->doctorB->setEmailAddress('dr.bea@manilaaesthetic.ph');
        $this->doctorB->save();

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->doctorB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        DentistProfile::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->doctorB->id,
            'specialization' => 'Orthodontics & Clear Aligners',
            'prc_license_number' => '0091452',
            'bio' => 'Senior orthodontist at Manila Aesthetic.',
        ]);

        ProcedureTemplate::create([
            'tenant_id' => $this->tenantB->id,
            'trigger_keyword' => 'Manila Invisible Aligners Assessment',
            'finding_text' => 'Clear aligner orthodontic evaluation',
            'clinical_summary' => 'Digital 3D malocclusion scan and treatment timeline',
            'default_fee' => 3500.00,
            'is_active' => true,
        ]);
    }

    public function test_corporate_homepage_loads_at_main_root(): void
    {
        $response = $this->get('/');
        $response->assertOk();
        $response->assertSee('DENTRA');
    }

    public function test_clinic_a_subdomain_renders_strictly_clinic_a_data(): void
    {
        $response = $this->get('http://zen-dental.dentra.com/');

        $response->assertOk();
        $response->assertSee('Zen Dental Aesthetic Studio');
        $response->assertSee('Zen Makati Flagship');
        $response->assertSee('Dr. Carlos Dominguez');
        $response->assertSee('Zen Porcelain Veneer');

        // Zero Clinic B data must leak
        $response->assertDontSee('Manila Aesthetic Center');
        $response->assertDontSee('BGC Dental Lounge');
        $response->assertDontSee('Dr. Bea Alonzo-Reyes');
        $response->assertDontSee('Manila Invisible Aligners Assessment');
    }

    public function test_clinic_b_subdomain_renders_strictly_clinic_b_data(): void
    {
        $response = $this->get('http://manila-aesthetic.dentra.com/');

        $response->assertOk();
        $response->assertSee('Manila Aesthetic Center');
        $response->assertSee('BGC Dental Lounge');
        $response->assertSee('Dr. Bea Alonzo-Reyes');
        $response->assertSee('Manila Invisible Aligners Assessment');

        // Zero Clinic A data must leak
        $response->assertDontSee('Zen Dental Aesthetic Studio');
        $response->assertDontSee('Zen Makati Flagship');
        $response->assertDontSee('Dr. Carlos Dominguez');
        $response->assertDontSee('Zen Porcelain Veneer');
    }

    public function test_local_path_fallback_renders_clinic_websites_cleanly(): void
    {
        // Clinic A via path
        $resA = $this->get('/clinic/zen-dental');
        $resA->assertOk();
        $resA->assertSee('Zen Dental Aesthetic Studio');
        $resA->assertDontSee('Manila Aesthetic Center');

        // Clinic B via path
        $resB = $this->get('/clinic/manila-aesthetic');
        $resB->assertOk();
        $resB->assertSee('Manila Aesthetic Center');
        $resB->assertDontSee('Zen Dental Aesthetic Studio');
    }

    public function test_unknown_subdomain_returns_clean_404_clinic_not_found(): void
    {
        $response = $this->get('http://non-existent-practice.dentra.com/');

        $response->assertStatus(404);
        $response->assertSee('Clinic Organization Unavailable');
    }

    public function test_patient_can_book_appointment_on_clinic_subdomain(): void
    {
        $payload = [
            'branch_id' => $this->branchA->id,
            'dentist_user_id' => $this->doctorA->id,
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'maria.santos@test.ph',
            'phone' => '+63 917 555 1234',
            'appointment_day' => now()->addDays(2)->format('Y-m-d'),
            'preferred_time' => '10:30',
            'chief_complaint' => 'Consultation for cosmetic porcelain veneers.',
        ];

        $response = $this->postJson('http://zen-dental.dentra.com/book', $payload);

        $response->assertOk();
        $response->assertJson([
            'success' => true,
        ]);

        $patient = Patient::where('tenant_id', $this->tenantA->id)
            ->where('first_name', 'Maria')
            ->where('last_name', 'Santos')
            ->first();

        $this->assertNotNull($patient);
        $this->assertSame('maria.santos@test.ph', $patient->email);
        $this->assertSame('+639175551234', $patient->phone);

        $this->assertDatabaseHas('appointments', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'dentist_user_id' => $this->doctorA->id,
            'status' => 'pending_confirmation',
        ]);
    }

    public function test_cross_tenant_branch_tampering_is_strictly_rejected(): void
    {
        // Malicious client attempts to book on Clinic A using Clinic B's branch_id
        $payload = [
            'branch_id' => $this->branchB->id, // Branch belongs to Tenant B!
            'first_name' => 'Hacker',
            'last_name' => 'Test',
            'email' => 'hacker@test.ph',
            'phone' => '+63 917 000 0000',
            'appointment_day' => now()->addDays(2)->format('Y-m-d'),
            'preferred_time' => '10:30',
            'chief_complaint' => 'Cross-tenant probe',
        ];

        $response = $this->postJson('http://zen-dental.dentra.com/book', $payload);

        $response->assertStatus(422);
        $response->assertJson([
            'error' => 'INVALID_BRANCH',
        ]);

        // Verify zero cross-tenant records were inserted
        $this->assertDatabaseMissing('appointments', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchB->id,
        ]);
    }
}
