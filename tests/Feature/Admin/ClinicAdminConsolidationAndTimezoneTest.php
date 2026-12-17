<?php

namespace Tests\Feature\Admin;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\ProcedureTemplate;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ClinicAdminConsolidationAndTimezoneTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $admin;
    private User $reception;
    private User $doctor;
    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Dentra Manila Dental Center',
            'slug' => 'dentra-manila-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'default_clinical_chart' => 'split',
            'operations_mode' => 'team_based',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Flagship Branch',
            'slug' => 'makati-' . uniqid(),
            'status' => 'active',
        ]);

        $this->admin = User::create([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'name' => 'Dr. Victoria Dominguez',
            'email' => 'owner.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        $this->reception = User::create([
            'first_name' => 'Diana',
            'last_name' => 'Reyes',
            'name' => 'Diana Reyes',
            'email' => 'reception.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'David',
            'last_name' => 'Domingo',
            'name' => 'Dr. David Domingo',
            'email' => 'doctor.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        foreach ([
            [$this->admin, 'org_owner', 'branch_admin', null],
            [$this->reception, 'staff', 'staff', 'receptionist'],
            [$this->doctor, 'doctor', 'doctor', null],
        ] as [$u, $tRole, $bRole, $cat]) {
            TenantMembership::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $u->id,
                'role' => $tRole,
                'staff_category' => $cat,
                'status' => 'active',
            ]);
            BranchMembership::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'user_id' => $u->id,
                'role' => $bRole,
                'status' => 'active',
            ]);
        }

        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'primary_branch_id' => $this->branch->id,
            'license_number' => 'PRC-0077889',
            'specialization' => 'General Dentistry',
            'can_prescribe' => true,
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profile->verify($this->admin);

        TenantContext::set(new TenantContext(
            tenantId: (int) $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: 'active',
            userId: (int) $this->admin->id,
            role: 'org_owner',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant,
        ));

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-2026-0001',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'gender' => 'female',
            'dob' => '1992-05-14',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
    }

    private function actingInBranch(User $user)
    {
        $membership = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $user->id)->firstOrFail();
        $branchMem = BranchMembership::where('tenant_id', $this->tenant->id)
            ->where('branch_id', $this->branch->id)
            ->where('user_id', $user->id)
            ->firstOrFail();

        TenantContext::set(new TenantContext(
            tenantId: (int) $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: 'active',
            userId: (int) $user->id,
            role: $membership->role,
            timezone: $this->tenant->timezone,
            currency: $this->tenant->currency,
            tenant: $this->tenant,
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $this->branch->id,
            tenantId: (int) $this->tenant->id,
            branchName: $this->branch->name,
            status: $this->branch->status,
            userId: (int) $user->id,
            role: $branchMem->role,
            isOrgAdminBypass: in_array($membership->role, ['org_owner', 'admin'], true),
            branch: $this->branch,
        ));

        return $this->actingAs($user)->withSession([
            'active_tenant_id' => $this->tenant->id,
            'active_branch_id' => $this->branch->id,
        ]);
    }

    public function test_admin_overview_and_unified_packages_services_console_enforce_role_authorization(): void
    {
        // 1. Clinic Admin can access Admin Overview and Clinic Packages & Services
        $this->actingInBranch($this->admin)
            ->get('/app/admin')
            ->assertOk();

        $this->actingInBranch($this->admin)
            ->get('/app/admin/packages-services')
            ->assertOk();

        // Legacy /app/billing/packages redirects authorized admins to the unified console
        $this->actingInBranch($this->admin)
            ->get('/app/billing/packages')
            ->assertRedirect('/app/admin/packages-services?tab=packages');

        // 2. Reception cannot access Clinic Packages & Services, legacy /app/billing/packages, or Clinic Settings
        $this->actingInBranch($this->reception)
            ->get('/app/admin/packages-services')
            ->assertStatus(403);

        $this->actingInBranch($this->reception)
            ->get('/app/billing/packages')
            ->assertStatus(403);

        $this->actingInBranch($this->reception)
            ->postJson('/app/billing/packages', [
                'package_name' => 'Reception Unauthorized Package',
                'payment_type' => 'Full Payment',
                'contract_amount' => 5000,
            ])
            ->assertStatus(403);

        $this->actingInBranch($this->reception)
            ->get('/app/admin/settings')
            ->assertStatus(403);

        $this->actingInBranch($this->reception)
            ->get('/app/admin/preferences')
            ->assertStatus(403);

        // 3. Doctor cannot access Clinic Packages & Services, legacy /app/billing/packages, or Clinic Settings
        $this->actingInBranch($this->doctor)
            ->get('/app/admin/packages-services')
            ->assertStatus(403);

        $this->actingInBranch($this->doctor)
            ->get('/app/billing/packages')
            ->assertStatus(403);

        $this->actingInBranch($this->doctor)
            ->get('/app/admin/settings')
            ->assertStatus(403);

        $this->actingInBranch($this->doctor)
            ->postJson('/app/admin/service-catalog', [
                'trigger_keyword' => 'unauth',
                'finding_text' => 'Unauthorized Service',
                'default_fee' => 500,
            ])
            ->assertStatus(403);
    }

    public function test_unified_service_catalog_crud_feeds_dic_quick_add_and_preserves_historical_treatment_fees(): void
    {
        // 1. Admin adds a service to the catalog
        $createRes = $this->actingInBranch($this->admin)
            ->postJson('/app/admin/service-catalog', [
                'trigger_keyword' => 'PROPHY',
                'finding_text' => 'Oral Prophylaxis (Scaling & Polishing)',
                'default_fee' => 1000.00,
            ]);

        $createRes->assertStatus(201)
            ->assertJsonPath('template.trigger_keyword', 'prophy')
            ->assertJsonPath('template.default_fee', 1000);

        $templateId = (int) $createRes->json('template.id');

        // 2. Record a historical treatment row at the original PHP 1,000 fee
        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'started_at' => now(),
        ]);

        $historicalLedgerRow = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'ledger_date' => '2026-11-21',
            'finding' => 'Oral Prophylaxis (Scaling & Polishing)',
            'status' => 'completed',
            'fee' => 1000.00,
            'discount_amount' => 0,
            'paid_amount' => 1000.00,
            'previous_balance' => 0,
        ]);

        // 3. Doctor queries DIC Procedure Catalog / Quick Add -> sees the active service
        $catalogRes = $this->actingInBranch($this->doctor)
            ->getJson('/app/clinical/procedure-templates?q=prophy');

        $catalogRes->assertOk()
            ->assertJsonPath('templates.0.keyword', 'prophy')
            ->assertJsonPath('templates.0.default_fee', 1000);

        // 4. Admin updates the default fee to PHP 1,500
        $this->actingInBranch($this->admin)
            ->putJson("/app/admin/service-catalog/{$templateId}", [
                'trigger_keyword' => 'prophy',
                'finding_text' => 'Oral Prophylaxis (Scaling & Polishing)',
                'default_fee' => 1500.00,
            ])
            ->assertOk()
            ->assertJsonPath('template.default_fee', 1500);

        // Historical treatment ledger row MUST remain at 1000.00
        $this->assertEquals(1000.00, (float) $historicalLedgerRow->fresh()->fee);

        // 5. Admin deactivates the service -> excluded from DIC Quick Add / Procedure Catalog
        $this->actingInBranch($this->admin)
            ->postJson("/app/admin/service-catalog/{$templateId}/active", [
                'is_active' => false,
            ])
            ->assertOk()
            ->assertJsonPath('template.is_active', false);

        $afterDeactivate = $this->actingInBranch($this->doctor)
            ->getJson('/app/clinical/procedure-templates?q=prophy');

        $afterDeactivate->assertOk();
        $this->assertCount(0, $afterDeactivate->json('templates'));

        // 6. Complete CRUD: Reception and Doctor cannot DELETE catalog services (403)
        $this->actingInBranch($this->reception)
            ->deleteJson("/app/admin/service-catalog/{$templateId}")
            ->assertStatus(403);

        $this->actingInBranch($this->doctor)
            ->deleteJson("/app/admin/service-catalog/{$templateId}")
            ->assertStatus(403);

        // Authorized Admin deletes the service permanently (complete lifecycle)
        $this->actingInBranch($this->admin)
            ->deleteJson("/app/admin/service-catalog/{$templateId}")
            ->assertOk()
            ->assertJsonPath('success', true);

        $this->assertDatabaseMissing('procedure_templates', ['id' => $templateId]);

        // Historical treatment ledger records remain untouched and immutable
        $this->assertEquals(1000.00, (float) $historicalLedgerRow->fresh()->fee);
    }

    public function test_digital_index_card_is_the_only_supported_clinical_chart_presentation(): void
    {
        // Even if the database column holds 'odontogram' or 'split', encounters open in 'digital_index_card'
        $this->tenant->update(['default_clinical_chart' => 'odontogram']);

        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'started_at' => now(),
        ]);

        $this->actingInBranch($this->doctor);
        $encounter = app(InitializeClinicalEncounterAction::class)->execute((int) $visit->id, $this->doctor);
        $this->assertSame('digital_index_card', $encounter['default_clinical_chart']);
    }

    public function test_walk_in_and_operational_timestamps_convert_utc_to_branch_timezone_exactly_once(): void
    {
        // Freeze UTC time at 2026-11-21 04:50:00 UTC == 2026-11-21 12:50:00 PM Asia/Manila (UTC+8)
        Carbon::setTestNow(Carbon::parse('2026-11-21 04:50:00', 'UTC'));

        try {
            // 1. Reception admits a walk-in patient
            $walkInRes = $this->actingInBranch($this->reception)
                ->postJson('/app/queue/tickets', [
                    'patient_id' => $this->patient->id,
                    'dentist_user_id' => $this->doctor->id,
                    'is_walk_in' => true,
                    'queue_type' => 'walk_in',
                ]);

            $walkInRes->assertStatus(201)
                ->assertJsonPath('check_in_time_label', '12:50 PM');

            $ticketId = (int) $walkInRes->json('ticket_id');
            $ticket = QueueTicket::withoutGlobalScopes()->findOrFail($ticketId);

            // 2. Database stores absolute UTC instant (04:50:00)
            $this->assertSame('2026-11-21 04:50:00', $ticket->getRawOriginal('check_in_time'));
            $this->assertSame('2026-11-21', $ticket->queue_date->format('Y-m-d'));

            // 3. Reception dashboard displays 12:50 PM (Asia/Manila), never 04:50 AM (UTC)
            $receptionDash = $this->actingInBranch($this->reception)
                ->getJson('/app/staff/dashboard');

            $receptionDash->assertOk()
                ->assertJsonPath('queueTickets.0.check_in_time', '12:50 PM');

            // 4. Doctor Command Center displays 12:50 PM (Asia/Manila)
            $dccDash = $this->actingInBranch($this->doctor)
                ->getJson('/app/dcc');

            $dccDash->assertOk()
                ->assertJsonPath('waitingQueue.0.check_in_time', '12:50 PM');

            // 5. Midnight boundary + DST-aware timezone verification (America/New_York)
            $this->actingInBranch($this->admin);
            $this->branch->update([
                'operating_hours' => array_merge(Branch::getDefaultOperatingHours(), [
                    'timezone' => 'America/New_York',
                ]),
            ]);

            $freshBranch = Branch::withoutGlobalScopes()->findOrFail($this->branch->id);
            $this->assertSame('America/New_York', $freshBranch->getTimezone());
            // 2026-11-21 04:50:00 UTC in America/New_York (EST, UTC-5) is 2026-11-20 11:50 PM
            $this->assertSame(
                '2026-11-20 11:50 PM',
                \App\Support\ClinicTimezone::formatInstant($ticket->check_in_time, 'Y-m-d h:i A', $freshBranch->getTimezone())
            );
        } finally {
            Carbon::setTestNow();
        }
    }
}
