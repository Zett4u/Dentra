<?php

namespace Tests\Feature\Mobile;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DentistProfile;
use App\Models\ExternalIdentity;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class Stage8MobileHomeAndMoreTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Branch $branchA1;
    private Branch $branchA2;
    private User $ownerA;
    private User $doctorA;
    private User $doctorA2;
    private User $staffA;
    private Patient $patientA;

    private Tenant $tenantB;
    private Branch $branchB;
    private User $ownerB;
    private User $doctorB;
    private Patient $patientB;

    private function makeUser(string $first, string $last, string $role, string $emailPrefix, bool $isPlatformOperator = false): User
    {
        $u = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $role,
            'status' => 'active',
            'password' => 'central-sso-only',
            'is_platform_operator' => $isPlatformOperator,
        ]);
        $u->setEmailAddress($emailPrefix . '.' . uniqid() . '@dentra-test.ph');
        $u->save();

        return $u;
    }

    protected function setUp(): void
    {
        parent::setUp();

        // ---------------------------------------------------------------------
        // Tenant A (Pro Plan, 2 Branches)
        // ---------------------------------------------------------------------
        $this->tenantA = Tenant::create([
            'name' => 'Apex Dental Manila',
            'slug' => 'apex-dental-' . uniqid(),
            'xoftware_org_id' => 'org-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => [
                'max_users' => 15,
                'max_doctors' => 5,
                'max_branches' => 5,
            ],
            'subscription_version' => 1,
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Flagship',
            'slug' => 'makati-flagship',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => 'Mon–Sat • 9:00 AM – 6:00 PM',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Satellite',
            'slug' => 'bgc-satellite',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => 'Mon–Fri • 10:00 AM – 7:00 PM',
        ]);

        // Owner A (Admin)
        $this->ownerA = $this->makeUser('Victoria', 'Dominguez', 'admin', 'owner.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'role' => 'org_owner',
            'staff_category' => 'clinic_owner',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->ownerA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // Verified Doctor A
        $this->doctorA = $this->makeUser('Elena', 'Lim', 'doctor', 'doc.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'license_number' => 'PRC-001122',
            'specialization' => 'Orthodontics',
            'primary_branch_id' => $this->branchA1->id,
            'expires_at' => now()->addDays(365),
            'queue_status' => 'available',
        ]);

        // Doctor A2 (Peer Doctor in same branch)
        $this->doctorA2 = $this->makeUser('Ramon', 'Valdez', 'doctor', 'doc.a2');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA2->id,
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA2->id,
            'license_number' => 'PRC-002233',
            'specialization' => 'Periodontics',
            'primary_branch_id' => $this->branchA1->id,
            'expires_at' => now()->addDays(365),
            'queue_status' => 'available',
        ]);

        // Staff A (Receptionist)
        $this->staffA = $this->makeUser('Anna', 'Reyes', 'staff', 'staff.a');
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'primary_branch_id' => $this->branchA1->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Patient A
        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'chart_number' => 'CHT-A001',
            'status' => 'active',
        ]);

        // ---------------------------------------------------------------------
        // Tenant B (Competitor Clinic)
        // ---------------------------------------------------------------------
        $this->tenantB = Tenant::create([
            'name' => 'Summit Dental Oasis',
            'slug' => 'summit-dental-' . uniqid(),
            'xoftware_org_id' => 'org-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'dentra_pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['max_users' => 10, 'max_doctors' => 3, 'max_branches' => 1],
            'subscription_version' => 1,
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Quezon City Main',
            'slug' => 'qc-main',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->ownerB = $this->makeUser('Bernardo', 'Santos', 'admin', 'owner.b');
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->ownerB->id,
            'role' => 'org_owner',
            'primary_branch_id' => $this->branchB->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->ownerB->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->doctorB = $this->makeUser('Bianca', 'Tan', 'doctor', 'doc.b');
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->doctorB->id,
            'role' => 'doctor',
            'primary_branch_id' => $this->branchB->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->doctorB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->patientB = Patient::create([
            'tenant_id' => $this->tenantB->id,
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'dob' => '1995-05-15',
            'gender' => 'female',
            'chart_number' => 'CHT-B001',
            'status' => 'active',
        ]);
    }

    public function test_unauthenticated_requests_redirect_to_login(): void
    {
        $this->get('/app/home')->assertRedirect(route('login'));
        $this->get('/app/more')->assertRedirect(route('login'));
    }

    public function test_platform_super_admin_cannot_access_clinic_home_and_is_redirected_to_platform(): void
    {
        $platformAdmin = $this->makeUser('Platform', 'Operator', 'system', 'sysadmin', isPlatformOperator: true);

        ExternalIdentity::create([
            'user_id' => $platformAdmin->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_superadmin_' . uniqid(),
            'status' => 'active',
            'linked_at' => now(),
        ]);

        // 1. Unassigned platform operator is blocked from clinic home
        $blockedHome = $this->actingAs($platformAdmin)->get('/app/home');
        $this->assertTrue(in_array($blockedHome->getStatusCode(), [403, 302], true));

        // 2. Even if assigned a clinic session, MobileHomeController immediately redirects to platform
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $platformAdmin->id,
            'role' => 'staff',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $platformAdmin->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $responseHome = $this->actingAs($platformAdmin)->withSession([
            'active_tenant_id' => $this->tenantA->id,
            'active_branch_id' => $this->branchA1->id,
        ])->get('/app/home');
        $responseHome->assertRedirect(route('app.platform.index'));

        $responseMore = $this->actingAs($platformAdmin)->withSession([
            'active_tenant_id' => $this->tenantA->id,
            'active_branch_id' => $this->branchA1->id,
        ])->get('/app/more');
        $responseMore->assertRedirect(route('app.platform.index'));

        // 3. Retains full access to /app/platform
        $this->actingAs($platformAdmin)->withSession([
            'platform_operator_auth' => [
                'sub' => 'usr_superadmin_' . $platformAdmin->id,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'mfa_verified' => true,
                'verified_at' => now()->timestamp,
            ],
        ])->get('/app/platform')->assertOk();
    }

    public function test_verified_doctor_receives_doctor_scoped_home_data_and_workspace_dcc(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        // 1. Doctor A appointment
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'appointment_day' => $today,
            'scheduled_start_at' => now()->setTime(10, 0),
            'scheduled_end_at' => now()->setTime(11, 0),
            'status' => 'confirmed',
        ]);

        // 2. Doctor A2 appointment (should NOT count in Doctor A's myApptsCount)
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA2->id,
            'appointment_day' => $today,
            'scheduled_start_at' => now()->setTime(14, 0),
            'scheduled_end_at' => now()->setTime(15, 0),
            'status' => 'confirmed',
        ]);

        // 3. Doctor A active queue ticket
        QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->doctorA->id,
            'patient_id' => $this->patientA->id,
            'checked_in_by_user_id' => $this->staffA->id,
            'queue_number' => 1,
            'queue_code' => 'A-01',
            'queue_date' => $today,
            'status' => 'current',
            'check_in_time' => now()->subMinutes(20),
            'started_at' => now()->subMinutes(10),
        ]);

        // 4. Doctor A open visit encounter
        PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'open',
            'started_at' => now()->subMinutes(30),
        ]);

        // 5. Invoice payment (Doctor must NEVER see clinic cash collections)
        $invoice = Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'created_by_user_id' => $this->ownerA->id,
            'invoice_number' => 'INV-001',
            'invoice_status' => 'paid',
            'total_amount' => 5000.00,
            'issued_at' => now(),
        ]);
        PaymentTransaction::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'invoice_id' => $invoice->id,
            'patient_id' => $this->patientA->id,
            'payment_number' => 'PAY-001',
            'amount' => 5000.00,
            'method' => 'cash',
            'action' => 'payment',
            'recorded_by_user_id' => $this->ownerA->id,
            'recorded_at' => now(),
        ]);

        $response = $this->actingAs($this->doctorA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/home');

        $response->assertOk();

        // Cache-Control assertions
        $cacheControl = $response->headers->get('Cache-Control');
        $this->assertNotNull($cacheControl);
        $this->assertStringContainsString('no-store', $cacheControl);
        $this->assertStringContainsString('private', $cacheControl);

        // Inertia Prop Assertions
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Home/Index')
            ->has('homeData')
            ->where('homeData.greetingContext.role', 'doctor')
            ->where('homeData.greetingContext.workspaceRoute', route('app.dcc.index'))
            ->where('homeData.greetingContext.workspaceLabel', 'Doctor Command Center')
            ->where('homeData.metrics.todayAppointments', 1) // Only Doctor A's, not Doctor A2's!
            ->where('homeData.metrics.myQueue', 1)
            ->where('homeData.metrics.openVisits', 1)
            ->missing('homeData.metrics.todayCollected') // ZERO clinic cash collection totals!
            ->has('homeData.summaryCards', 4)
            ->where('homeData.summaryCards.0.id', 'my_appointments')
            ->where('homeData.summaryCards.1.id', 'my_queue')
            ->where('homeData.summaryCards.2.id', 'open_encounters')
            ->where('homeData.summaryCards.3.id', 'pending_confirmations')
            ->where('homeData.upcomingAppointments.0.dentist_name', 'Dr. Elena Lim')
        );
    }

    public function test_staff_reception_receives_branch_operational_metrics_and_zero_clinical_soap(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        // 1. Branch appointments
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'appointment_day' => $today,
            'scheduled_start_at' => now()->setTime(9, 30),
            'scheduled_end_at' => now()->setTime(10, 30),
            'status' => 'confirmed',
        ]);

        // 2. Waiting queue ticket
        QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->doctorA->id,
            'patient_id' => $this->patientA->id,
            'checked_in_by_user_id' => $this->staffA->id,
            'queue_number' => 2,
            'queue_code' => 'W-02',
            'queue_date' => $today,
            'status' => 'waiting',
            'check_in_time' => now()->subMinutes(15),
        ]);

        // 3. Walk-in intake
        WalkInIntake::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'arrival_day' => $today,
            'arrived_at' => now(),
            'chief_complaint' => 'Tooth sensitivity',
        ]);

        // 4. Clinical Visit with SOAP notes
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'open',
            'started_at' => now()->subHour(),
        ]);

        $response = $this->actingAs($this->staffA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/home');

        $response->assertOk();

        $response->assertInertia(fn (Assert $page) => $page
            ->component('Home/Index')
            ->where('homeData.greetingContext.role', 'staff')
            ->where('homeData.greetingContext.workspaceRoute', route('app.staff.dashboard'))
            ->where('homeData.greetingContext.workspaceLabel', 'Reception & Queue')
            ->where('homeData.metrics.todayAppointments', 1)
            ->where('homeData.metrics.waitingQueue', 1)
            ->where('homeData.metrics.todayWalkIns', 1)
            ->missing('homeData.metrics.openVisits')
            ->missing('homeData.metrics.todayCollected')
        );

        // Staff direct clinical encounter access is strictly forbidden (DEC-01)
        $encounterResponse = $this->actingAs($this->staffA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get("/app/clinical/encounters/{$visit->id}");

        $encounterResponse->assertStatus(403);
    }

    public function test_admin_and_org_owner_receive_operational_kpis_and_clean_more_sections(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        // 1. Completed Visit
        PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'completed',
            'started_at' => now()->subHours(2),
            'completed_at' => now(),
        ]);

        // 2. Cash collection
        $invoice = Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'created_by_user_id' => $this->ownerA->id,
            'invoice_number' => 'INV-002',
            'invoice_status' => 'paid',
            'total_amount' => 7500.50,
            'issued_at' => now(),
        ]);
        PaymentTransaction::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'invoice_id' => $invoice->id,
            'patient_id' => $this->patientA->id,
            'payment_number' => 'PAY-002',
            'amount' => 7500.50,
            'method' => 'card',
            'action' => 'payment',
            'recorded_by_user_id' => $this->ownerA->id,
            'recorded_at' => now(),
        ]);

        // Check /app/home
        $responseHome = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/home');

        $responseHome->assertOk();
        $responseHome->assertInertia(fn (Assert $page) => $page
            ->component('Home/Index')
            ->where('homeData.greetingContext.role', 'org_owner')
            ->where('homeData.metrics.completedVisits', 1)
            ->where('homeData.metrics.todayCollected', 7500.5)
            ->has('homeData.summaryCards', 5)
        );

        // Check /app/more
        $responseMore = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/more');

        $responseMore->assertOk();
        $responseMore->assertInertia(function (Assert $page) {
            $page->component('More/Index')
                ->has('moreSummary')
                ->where('moreSummary.role', 'org_owner')
                ->has('moreSummary.sections');

            $propData = $page->toArray()['props']['moreSummary'];
            $sections = $propData['sections'];

            // Assert zero platform routes and zero non-existent modules
            foreach ($sections as $sec) {
                foreach ($sec['items'] as $item) {
                    $this->assertStringNotContainsString('/app/platform', $item['href']);
                    $this->assertStringNotContainsString('Inventory', $item['label']);
                    $this->assertStringNotContainsString('Payroll', $item['label']);
                    $this->assertStringNotContainsString('Insurance', $item['label']);
                }
            }
        });
    }

    public function test_clinic_starter_plan_workspace_route_degrades_safely(): void
    {
        $starterTenant = Tenant::create([
            'name' => 'Starter Family Dental',
            'slug' => 'starter-dental-' . uniqid(),
            'xoftware_org_id' => 'org-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $starterTenant->id,
            'plan_code' => 'clinic-starter',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(2),
            'expires_at' => now()->addDays(28),
            'entitlements' => ['max_users' => 3, 'max_doctors' => 1, 'max_branches' => 1],
            'subscription_version' => 1,
        ]);

        $starterBranch = Branch::create([
            'tenant_id' => $starterTenant->id,
            'name' => 'Starter Branch',
            'slug' => 'starter-branch',
            'status' => 'active',
        ]);

        $starterStaff = $this->makeUser('Sam', 'Cruz', 'staff', 'starter.staff');
        TenantMembership::create([
            'tenant_id' => $starterTenant->id,
            'user_id' => $starterStaff->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'primary_branch_id' => $starterBranch->id,
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $starterTenant->id,
            'branch_id' => $starterBranch->id,
            'user_id' => $starterStaff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $response = $this->actingAs($starterStaff)
            ->withSession([
                'active_tenant_id' => $starterTenant->id,
                'active_branch_id' => $starterBranch->id,
            ])
            ->get('/app/home');

        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Home/Index')
            ->where('homeData.greetingContext.workspaceRoute', route('app.calendar.index'))
            ->where('homeData.greetingContext.workspaceLabel', 'Appointments Calendar')
        );
    }

    public function test_cross_tenant_and_cross_branch_isolation_never_leaks_data(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        // 1. Tenant A - Branch 1 data
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'appointment_day' => $today,
            'scheduled_start_at' => now()->setTime(10, 0),
            'scheduled_end_at' => now()->setTime(11, 0),
            'status' => 'confirmed',
        ]);

        // 2. Tenant A - Branch 2 data (same tenant, different branch)
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'appointment_day' => $today,
            'scheduled_start_at' => now()->setTime(13, 0),
            'scheduled_end_at' => now()->setTime(14, 0),
            'status' => 'confirmed',
        ]);

        // 3. Tenant B data (completely different tenant)
        Appointment::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patientB->id,
            'dentist_user_id' => $this->doctorB->id,
            'appointment_day' => $today,
            'scheduled_start_at' => now()->setTime(11, 0),
            'scheduled_end_at' => now()->setTime(12, 0),
            'status' => 'confirmed',
        ]);

        QueueTicket::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'dentist_user_id' => $this->doctorB->id,
            'patient_id' => $this->patientB->id,
            'checked_in_by_user_id' => $this->ownerB->id,
            'queue_number' => 99,
            'queue_code' => 'B-99',
            'queue_date' => $today,
            'status' => 'waiting',
            'check_in_time' => now(),
        ]);

        // Query Tenant A, Branch 1
        $response = $this->actingAs($this->staffA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/home');

        $response->assertOk();
        $response->assertInertia(function (Assert $page) {
            $page->component('Home/Index')
                ->where('homeData.metrics.todayAppointments', 1) // Strictly Branch A1 count!
                ->where('homeData.metrics.waitingQueue', 0) // Tenant B's queue ticket is NOT counted!
                ->has('homeData.upcomingAppointments', 1)
                ->where('homeData.upcomingAppointments.0.patient_name', 'Juan Dela Cruz');

            $data = $page->toArray()['props']['homeData'];
            foreach ($data['upcomingAppointments'] as $appt) {
                $this->assertNotEquals('Maria Clara', $appt['patient_name']);
            }
        });
    }

    public function test_all_clinic_accounts_can_access_audit_logs(): void
    {
        // Doctor access to audit logs
        $docResp = $this->actingAs($this->doctorA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/audit-logs');
        $docResp->assertOk();

        // Staff / Receptionist access to audit logs
        $staffResp = $this->actingAs($this->staffA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/audit-logs');
        $staffResp->assertOk();

        // Admin / Owner access to audit logs
        $ownerResp = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/audit-logs');
        $ownerResp->assertOk();
    }
}
