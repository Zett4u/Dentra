<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Redis;
use RuntimeException;
use Tests\TestCase;

class AppointmentPastTimeAndAsyncEmailTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $staff;

    private User $dentist;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->tenant = Tenant::create([
            'name' => 'Clinic PastTime',
            'slug' => 'clinic-pt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::ACTIVE->value,
            'effective_from' => now()->subDays(5),
            'effective_until' => now()->addDays(25),
        ]);

        $hours = [
            'mon' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'tue' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'wed' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'thu' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'fri' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'sat' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'sun' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
        ];

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Branch',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'address' => 'Makati',
            'phone' => '+63 2 8888 0001',
            'reply_to_email' => 'desk@dentra.test',
            'operating_hours' => $hours,
            'max_appointments_per_hour' => 3,
            'booking_interval_minutes' => 60,
            'min_advance_booking_minutes' => 0,
            'max_booking_horizon_days' => 60,
        ]);

        $admin = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Admin',
            'email' => 'owner.'.uniqid().'@dentra.test',
            'password' => bcrypt('Password123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $admin->id, 'role' => 'org_owner', 'status' => 'active']);

        $this->staff = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Reception',
            'email' => 'staff.'.uniqid().'@dentra.test',
            'password' => bcrypt('Password123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        $this->dentist = User::create([
            'first_name' => 'Dr',
            'last_name' => 'Dentist',
            'email' => 'dentist.'.uniqid().'@dentra.test',
            'password' => bcrypt('Password123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        foreach ([[$this->staff, 'staff'], [$this->dentist, 'doctor']] as [$u, $r]) {
            TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $u->id, 'role' => $r, 'status' => 'active']);
            BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branch->id, 'user_id' => $u->id, 'role' => $r, 'status' => 'active']);
        }

        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist->id,
            'license_number' => 'PRC-9001',
            'specialization' => 'General',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $profile->verify($admin);

        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'dentist_user_id' => $this->dentist->id,
            'weekly_hours' => $hours,
            'slot_duration_minutes' => 60,
        ]);

        $crypto = app(PatientCryptoService::class)->encryptEmail('juan.test@example.test');
        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => '2026-0001',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1990-01-01',
            'birth_year' => 1990,
            'gender' => 'male',
            'email_ciphertext' => $crypto['ciphertext'],
            'email_lookup_hmac' => $crypto['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
            'assigned_by_user_id' => $this->staff->id,
        ]);
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function actingClinic(?User $user = null): self
    {
        $u = $user ?? $this->staff;

        return $this->actingAs($u)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $this->branch->id);
    }

    public function test_past_date_yesterday_and_earlier_time_today_are_rejected_while_future_slots_succeed(): void
    {
        Queue::fake();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-08 13:30:00', 'Asia/Manila'));

        // Yesterday rejected
        $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-07',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
        ])->assertStatus(422);

        // Earlier time today (09:00 < 13:30) rejected
        $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-08',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ])->assertStatus(422)
            ->assertJsonPath('error', 'PAST_TIME_NOT_ALLOWED');

        // Future time today (15:00 > 13:30) accepted
        $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-08',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '15:00:00',
        ])->assertStatus(201);

        // Future date accepted
        $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-09',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ])->assertStatus(201);
    }

    public function test_boundary_slot_passing_between_load_and_submit_and_reschedule_to_past_are_rejected(): void
    {
        Queue::fake();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-08 14:55:00', 'Asia/Manila'));

        // At 14:55, 15:00 is available and can be booked
        $res = $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-08',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '15:00:00',
        ])->assertStatus(201);
        $apptId = (int) $res->json('appointment.id');

        // Clock moves past 15:00 -> another booking for 15:00 is rejected
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-08 15:05:00', 'Asia/Manila'));
        $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-08',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '15:00:00',
        ])->assertStatus(422)
            ->assertJsonPath('error', 'PAST_TIME_NOT_ALLOWED');

        // Reschedule to past time today (10:00) is rejected
        $this->actingClinic()->patchJson("/app/appointments/{$apptId}/reschedule", [
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-08',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
            'expected_revision' => 1,
        ])->assertStatus(422);
    }

    public function test_clinic_timezone_is_respected_and_historical_appointments_remain_accessible(): void
    {
        Queue::fake();
        // Switch branch to America/New_York; at 2026-12-08 02:00 Asia/Manila it is 2026-12-07 13:00 EST
        $this->branch->update(['timezone' => 'America/New_York']);
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-08 02:00:00', 'Asia/Manila'));

        // 2026-12-07 15:00 EST is in the future for America/New_York
        $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-07',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '15:00:00',
        ])->assertStatus(201);

        // Historical appointment remains viewable and notes-editable
        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->staff->id, 'staff'));
        BranchContext::set(new BranchContext($this->branch->id, $this->tenant->id, $this->branch->name, 'active', $this->staff->id, 'staff'));

        $historical = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-01',
            'scheduled_start_at' => '2026-11-01 09:00:00',
            'scheduled_end_at' => '2026-11-01 10:00:00',
            'duration_minutes' => 60,
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'completed',
            'notes' => 'Historical visit',
        ]);

        $this->actingClinic()->get('/app/calendar?month=2026-11&date=2026-11-01')
            ->assertOk();
        $this->actingClinic()->get('/app/patients/'.$this->patient->id)
            ->assertOk();
        $historical->update(['notes' => 'Updated historical clinical follow-up note']);
        $this->assertSame('Updated historical clinical follow-up note', $historical->fresh()->notes);
    }

    public function test_appointment_saves_without_waiting_for_smtp_and_smtp_failure_never_rolls_back_appointment(): void
    {
        Queue::fake();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-08 09:00:00', 'Asia/Manila'));

        $res = $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-09',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
            'requires_confirmation' => true,
        ])->assertStatus(201);

        $apptId = (int) $res->json('appointment.id');
        $this->assertDatabaseHas('appointments', ['id' => $apptId, 'tenant_id' => $this->tenant->id]);
        Queue::assertPushed(SendAppointmentConfirmationEmailJob::class, 1);

        // Now force SMTP failure on a queued job -> appointment remains intact
        Mail::shouldReceive('to')->andThrow(new RuntimeException('SMTP 452 Sender is throttled'));
        $this->actingClinic()->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-10',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '11:00:00',
        ])->assertStatus(201);
        $this->assertSame(2, Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count());

        // Scenario 4 (delayed worker): appointment saved & delivery stays pending in queue
        $pendingDelivery = NotificationDelivery::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('resource_id', $apptId)
            ->first();
        $this->assertNotNull($pendingDelivery);
        $this->assertSame('pending', $pendingDelivery->status);

        // Scenario 2 (reschedule while SMTP fails): reschedule persists & returns 200
        $this->actingClinic()->patchJson("/app/appointments/{$apptId}/reschedule", [
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-12-09',
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
            'expected_revision' => 1,
        ])->assertOk();
        $this->assertDatabaseHas('appointments', ['id' => $apptId, 'appointment_day' => '2026-12-09']);

        // Scenario 3 (cancel while SMTP fails): cancellation persists & returns 200
        $this->actingClinic()->postJson("/app/appointments/{$apptId}/cancel", [
            'cancellation_reason' => 'patient_request',
            'expected_revision' => 2,
        ])->assertOk();
        $this->assertSame('cancelled', Appointment::withoutGlobalScopes()->find($apptId)->status);
    }

    public function test_rolled_back_appointment_transaction_dispatches_zero_after_commit_emails(): void
    {
        Queue::fake();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-08 09:00:00', 'Asia/Manila'));

        $beforeCount = Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count();
        try {
            DB::transaction(function (): void {
                $this->actingClinic()->postJson('/app/appointments', [
                    'patient_id' => $this->patient->id,
                    'dentist_user_id' => $this->dentist->id,
                    'appointment_day' => '2026-12-11',
                    'scheduling_type' => 'fixed_one_hour',
                    'selected_slot' => '10:00:00',
                    'requires_confirmation' => true,
                ])->assertStatus(201);

                throw new RuntimeException('Simulated DB commit failure');
            });
        } catch (RuntimeException) {
            // Expected rollback
        }

        $this->assertSame($beforeCount, Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count());
        Queue::assertNotPushed(SendAppointmentConfirmationEmailJob::class);
    }

    public function test_redis_queue_push_works_independently_when_redis_is_available(): void
    {
        try {
            Redis::connection()->ping();
        } catch (\Throwable) {
            $this->markTestSkipped('Local Redis unavailable for async queue integration check.');
        }

        config(['queue.default' => 'redis']);
        $beforeSize = Queue::connection('redis')->size('high');
        SendClinicTransactionalEmailJob::dispatch(
            deliveryId: 999999,
            tenantId: $this->tenant->id,
            recipientEmail: 'synthetic@example.test',
            clinicName: 'Clinic',
            branchName: 'Makati',
            emailSubject: 'Password Reset',
            heading: 'Test',
            patientFirstName: 'Juan',
            introMessage: 'Test'
        );
        $this->assertGreaterThan($beforeSize, Queue::connection('redis')->size('high'));
        // Drain only the synthetic test item we just pushed
        Redis::connection()->lpop('queues:high');
    }
}
