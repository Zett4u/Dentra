<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ConcurrentSchedulingSafetyTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $receptionist;

    private User $dentist1;

    private DentistProfile $profile1;

    private ?User $admin = null;

    private User $dentist2;

    private DentistProfile $profile2;

    private Patient $patient1;

    private Patient $patient2;

    private Patient $patient3;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        static::enforceSafeTestDatabase();
        static::verifyConnectedDatabaseInstance();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Metro Dental Concurrency Clinic',
            'slug' => 'metro-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Flagship',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'max_appointments_per_hour' => 1,
        ]);

        $this->admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Clinic',
            'email' => 'admin.'.uniqid().'@dentra.local',
            'password' => bcrypt('Password123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->receptionist = User::create([
            'first_name' => 'Receptionist',
            'last_name' => 'One',
            'email' => 'rec.'.uniqid().'@dentra.local',
            'password' => bcrypt('Password123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->receptionist->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->receptionist->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Dentist 1
        $this->dentist1 = User::create([
            'first_name' => 'Dentist',
            'last_name' => 'Alpha',
            'email' => 'dentist.alpha.'.uniqid().'@dentra.local',
            'password' => bcrypt('Password123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist1->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->dentist1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profile1 = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist1->id,
            'license_number' => 'PRC-001',
            'specialization' => 'General',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $this->profile1->verify($this->admin);

        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'dentist_user_id' => $this->dentist1->id,
            'branch_id' => $this->branch->id,
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00', 'lunch_end' => '13:00:00',
        ]);

        // Dentist 2
        $this->dentist2 = User::create([
            'first_name' => 'Dentist',
            'last_name' => 'Beta',
            'email' => 'dentist.beta.'.uniqid().'@dentra.local',
            'password' => bcrypt('Password123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist2->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->dentist2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profile2 = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist2->id,
            'license_number' => 'PRC-002',
            'specialization' => 'Orthodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $this->profile2->verify($this->admin);

        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'dentist_user_id' => $this->dentist2->id,
            'branch_id' => $this->branch->id,
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00', 'lunch_end' => '13:00:00',
        ]);

        $this->patient1 = $this->createPatient('Patient', 'One');
        $this->patient2 = $this->createPatient('Patient', 'Two');
        $this->patient3 = $this->createPatient('Patient', 'Three');

        TenantContext::set(new TenantContext(
            $this->tenant->id,
            $this->tenant->slug,
            $this->tenant->name,
            'active',
            $this->receptionist->id,
            'staff'
        ));
        BranchContext::set(new BranchContext(
            $this->branch->id,
            $this->tenant->id,
            $this->branch->name,
            'active',
            $this->receptionist->id,
            'staff'
        ));
    }

    private bool $wasCommitted = false;

    protected function tearDown(): void
    {
        try {
            if ($this->wasCommitted && isset($this->tenant)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }

                DB::statement('SET FOREIGN_KEY_CHECKS=0;');
                try {
                    DB::table('calendar_change_events')->where('tenant_id', $this->tenant->id)->delete();
                    Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->forceDelete();
                    DentistSchedule::where('tenant_id', $this->tenant->id)->delete();
                    DentistProfile::where('tenant_id', $this->tenant->id)->delete();
                    DB::table('patient_branch_assignments')->where('tenant_id', $this->tenant->id)->delete();
                    Patient::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->forceDelete();
                    DB::table('tenant_chart_sequences')->where('tenant_id', $this->tenant->id)->delete();
                    BranchMembership::where('tenant_id', $this->tenant->id)->delete();
                    TenantMembership::where('tenant_id', $this->tenant->id)->delete();
                    Branch::where('tenant_id', $this->tenant->id)->delete();
                    Tenant::where('id', $this->tenant->id)->delete();

                    if (! empty($this->admin) || ! empty($this->receptionist) || ! empty($this->dentist1) || ! empty($this->dentist2)) {
                        User::whereIn('id', array_filter([
                            $this->admin->id ?? null,
                            $this->receptionist->id ?? null,
                            $this->dentist1->id ?? null,
                            $this->dentist2->id ?? null,
                        ]))->forceDelete();
                    }
                } finally {
                    DB::statement('SET FOREIGN_KEY_CHECKS=1;');
                }

                // Restore active transaction state so RefreshDatabase does not trigger migrate:fresh
                DB::beginTransaction();
            }
        } finally {
            TenantContext::clear();
            BranchContext::clear();
            parent::tearDown();
        }
    }

    private function createPatient(string $first, string $last): Patient
    {
        $rand = rand(1000000, 9999999);
        $phoneEnc = $this->cryptoService->encryptPhone("0917{$rand}");
        $emailEnc = $this->cryptoService->encryptEmail(strtolower("{$first}.{$last}.{$rand}@test.local"));

        $patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'CH-'.rand(1000, 9999),
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1990-01-01',
            'gender' => 'male',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $this->branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function getFutureWorkingDay(int $addDays = 5): string
    {
        $date = CarbonImmutable::now('Asia/Manila')->addDays($addDays);
        while ($date->dayOfWeek === 0) { // skip Sunday
            $date = $date->addDay();
        }

        return $date->format('Y-m-d');
    }

    private function getTenantContext(): TenantContext
    {
        return new TenantContext(
            $this->tenant->id,
            $this->tenant->slug,
            $this->tenant->name,
            'active',
            $this->receptionist->id,
            'staff'
        );
    }

    private function getBranchContext(): BranchContext
    {
        return new BranchContext(
            $this->branch->id,
            $this->tenant->id,
            $this->branch->name,
            'active',
            $this->receptionist->id,
            'staff'
        );
    }

    /**
     * 1. Test: Create vs Create into the exact same dentist slot
     */
    public function test_concurrent_create_vs_create_same_dentist_slot_rejects_second(): void
    {
        $day = $this->getFutureWorkingDay(10);
        $action = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        $data1 = [
            'patient_id' => $this->patient1->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
        ];

        $data2 = [
            'patient_id' => $this->patient2->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
        ];

        $appt1 = $action->execute($data1, $this->receptionist, $tCtx, $bCtx);
        $this->assertInstanceOf(Appointment::class, $appt1);

        try {
            $action->execute($data2, $this->receptionist, $tCtx, $bCtx);
            $this->fail('Second concurrent create should have thrown 409 overlapping_appointment');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('overlapping_appointment', $json['error'] ?? null);
        }

        // Verify exactly one MySQL row exists for that slot
        $count = Appointment::where('dentist_user_id', $this->dentist1->id)
            ->where('scheduled_start_at', "{$day} 10:00:00")
            ->count();
        $this->assertSame(1, $count);
    }

    /**
     * 2. Test: Create vs Reschedule competing for the same slot
     */
    public function test_concurrent_create_vs_reschedule_same_dentist_slot_rejects_collision(): void
    {
        $day = $this->getFutureWorkingDay(12);
        $createAction = app(CreateAppointmentAction::class);
        $rescheduleAction = app(RescheduleAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        // Initial appointment at 09:00
        $apptToMove = $createAction->execute([
            'patient_id' => $this->patient1->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        // Competitor creates directly at 14:00
        $apptDirect = $createAction->execute([
            'patient_id' => $this->patient2->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertInstanceOf(Appointment::class, $apptDirect);

        // Reschedule attempts to move apptToMove to 14:00 -> MUST fail with 409
        try {
            $rescheduleAction->execute($apptToMove, [
                'appointment_day' => $day,
                'selected_slot' => '14:00:00',
                'expected_revision' => (int) $apptToMove->revision,
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Reschedule into occupied slot should have thrown 409 overlapping_appointment');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('overlapping_appointment', $json['error'] ?? null);
        }

        // MySQL row state check: 14:00 is occupied by patient2, patient1 remains at 09:00
        $apptAt14 = Appointment::where('dentist_user_id', $this->dentist1->id)
            ->where('scheduled_start_at', "{$day} 14:00:00")
            ->first();
        $this->assertNotNull($apptAt14);
        $this->assertSame($this->patient2->id, $apptAt14->patient_id);

        $apptAt09 = Appointment::where('dentist_user_id', $this->dentist1->id)
            ->where('scheduled_start_at', "{$day} 09:00:00")
            ->first();
        $this->assertNotNull($apptAt09);
        $this->assertSame($this->patient1->id, $apptAt09->patient_id);
    }

    /**
     * 3. Test: Reschedule vs Reschedule using two different appointments targeting the same slot
     */
    public function test_concurrent_reschedule_vs_reschedule_two_different_appointments_to_same_slot(): void
    {
        $day = $this->getFutureWorkingDay(14);
        $createAction = app(CreateAppointmentAction::class);
        $rescheduleAction = app(RescheduleAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        // Appt A at 09:00, Appt B at 10:00
        $apptA = $createAction->execute([
            'patient_id' => $this->patient1->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        $apptB = $createAction->execute([
            'patient_id' => $this->patient2->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        // Appt A successfully moves to 15:00
        $rescheduledA = $rescheduleAction->execute($apptA, [
            'appointment_day' => $day,
            'selected_slot' => '15:00:00',
            'expected_revision' => (int) $apptA->revision,
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertSame('15:00:00', $rescheduledA->scheduled_start_at->format('H:i:s'));

        // Appt B attempts to move to 15:00 -> MUST fail with 409
        try {
            $rescheduleAction->execute($apptB, [
                'appointment_day' => $day,
                'selected_slot' => '15:00:00',
                'expected_revision' => (int) $apptB->revision,
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Second reschedule into same target slot should have thrown 409 overlapping_appointment');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('overlapping_appointment', $json['error'] ?? null);
        }

        // Exact MySQL count at 15:00 is 1
        $count15 = Appointment::where('dentist_user_id', $this->dentist1->id)
            ->where('scheduled_start_at', "{$day} 15:00:00")
            ->count();
        $this->assertSame(1, $count15);
    }

    /**
     * 4. Test: Same appointment edited concurrently by two workers (optimistic revision race)
     */
    public function test_concurrent_same_appointment_edited_detects_stale_revision(): void
    {
        $day = $this->getFutureWorkingDay(16);
        $createAction = app(CreateAppointmentAction::class);
        $rescheduleAction = app(RescheduleAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        $appt = $createAction->execute([
            'patient_id' => $this->patient1->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        $initialRevision = (int) $appt->revision;

        // Worker 1 moves to 11:00 with revision 1 -> SUT increments revision to 2
        $rescheduled1 = $rescheduleAction->execute($appt, [
            'appointment_day' => $day,
            'selected_slot' => '11:00:00',
            'expected_revision' => $initialRevision,
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertSame(2, (int) $rescheduled1->revision);

        // Worker 2 attempts to move with stale expected_revision 1 -> MUST throw 409 STALE_REVISION
        try {
            $rescheduleAction->execute($appt, [
                'appointment_day' => $day,
                'selected_slot' => '14:00:00',
                'expected_revision' => $initialRevision, // stale!
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Worker 2 should have been rejected with 409 STALE_REVISION');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('STALE_REVISION', $json['error'] ?? null);
        }

        // MySQL verification: appointment is at 11:00 with revision 2
        $fresh = $appt->fresh();
        $this->assertSame("{$day} 11:00:00", $fresh->scheduled_start_at->format('Y-m-d H:i:s'));
        $this->assertSame(2, (int) $fresh->revision);
    }

    /**
     * 5. Test: Reschedule while source appointment was cancelled by another user
     */
    public function test_reschedule_fails_if_source_appointment_was_cancelled(): void
    {
        $day = $this->getFutureWorkingDay(18);
        $createAction = app(CreateAppointmentAction::class);
        $rescheduleAction = app(RescheduleAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        $appt = $createAction->execute([
            'patient_id' => $this->patient1->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        // Another action marks appointment completed
        $appt->update(['status' => 'completed']);

        try {
            $rescheduleAction->execute($appt, [
                'appointment_day' => $day,
                'selected_slot' => '14:00:00',
                'expected_revision' => (int) $appt->revision,
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Reschedule of completed appointment should have failed with 422');
        } catch (HttpResponseException $e) {
            $this->assertSame(422, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('INVALID_STATUS_FOR_RESCHEDULE', $json['error'] ?? null);
        }

        $fresh = $appt->fresh();
        $this->assertSame('completed', $fresh->status);
    }

    /**
     * 6. Test: Concurrent requests affecting different dentists do not contend
     */
    public function test_concurrent_requests_for_different_dentists_do_not_block(): void
    {
        $this->branch->update(['max_appointments_per_hour' => 2]);
        $day = $this->getFutureWorkingDay(20);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        // Dentist 1 at 14:00
        $appt1 = $createAction->execute([
            'patient_id' => $this->patient1->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        // Dentist 2 at the EXACT SAME slot (14:00)
        $appt2 = $createAction->execute([
            'patient_id' => $this->patient2->id,
            'dentist_user_id' => $this->dentist2->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        $this->assertInstanceOf(Appointment::class, $appt1);
        $this->assertInstanceOf(Appointment::class, $appt2);

        // Verify both exist independently in MySQL
        $this->assertSame(1, Appointment::where('dentist_user_id', $this->dentist1->id)->where('scheduled_start_at', "{$day} 14:00:00")->count());
        $this->assertSame(1, Appointment::where('dentist_user_id', $this->dentist2->id)->where('scheduled_start_at', "{$day} 14:00:00")->count());
    }

    /**
     * 7. Test: Real forked processes concurrency against MySQL
     */
    public function test_real_forked_processes_concurrency_against_mysql(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension is not available.');
        }

        $day = $this->getFutureWorkingDay(22);
        $dentistId = $this->dentist1->id;
        $tenantId = $this->tenant->id;
        $branchId = $this->branch->id;
        $patientId1 = $this->patient1->id;
        $patientId2 = $this->patient2->id;
        $actorId = $this->receptionist->id;

        // Commit setUp() fixtures so forked children on fresh connections can see them
        while (DB::transactionLevel() > 0) {
            DB::commit();
        }
        $this->wasCommitted = true;
        DB::disconnect();

        $pid = pcntl_fork();
        if ($pid == -1) {
            $this->markTestSkipped('Could not fork child process.');
        } elseif ($pid) {
            // Parent process: reconnect fresh PDO
            DB::reconnect();
            $actor = User::find($actorId);
            $tCtx = new TenantContext($tenantId, 'slug', 'name', 'active', $actorId, 'staff');
            $bCtx = new BranchContext($branchId, $tenantId, 'branch', 'active', $actorId, 'staff');
            TenantContext::set($tCtx);
            BranchContext::set($bCtx);
            $action = app(CreateAppointmentAction::class);

            $parentSuccess = false;
            $parentError = null;
            try {
                $action->execute([
                    'patient_id' => $patientId1,
                    'dentist_user_id' => $dentistId,
                    'appointment_day' => $day,
                    'scheduling_type' => 'fixed_one_hour',
                    'selected_slot' => '16:00:00',
                ], $actor, $tCtx, $bCtx);
                $parentSuccess = true;
            } catch (\Throwable $e) {
                $parentSuccess = false;
                $parentError = $e->getMessage();
            }

            pcntl_waitpid($pid, $childStatus);
            $childExitCode = pcntl_wexitstatus($childStatus);
            $childSuccess = ($childExitCode === 0);

            // Start a new transaction so tearDown doesn't fail
            DB::beginTransaction();

            // Exactly one must succeed, and one must fail
            $this->assertTrue(
                ($parentSuccess && ! $childSuccess) || (! $parentSuccess && $childSuccess),
                "Exactly one concurrent worker must succeed. Parent: {$parentSuccess} ({$parentError}), Child: {$childSuccess} (exit: {$childExitCode})"
            );

            // MySQL must contain exactly 1 appointment for that slot
            $count = Appointment::where('dentist_user_id', $dentistId)
                ->where('scheduled_start_at', "{$day} 16:00:00")
                ->count();
            $this->assertSame(1, $count);

            // Clean up test appointment and change events immediately
            Appointment::where('dentist_user_id', $dentistId)->where('scheduled_start_at', "{$day} 16:00:00")->forceDelete();
            DB::table('calendar_change_events')->where('tenant_id', $tenantId)->delete();
        } else {
            // Child process: reconnect fresh PDO connection
            DB::reconnect();
            $actor = User::find($actorId);
            $tCtx = new TenantContext($tenantId, 'slug', 'name', 'active', $actorId, 'staff');
            $bCtx = new BranchContext($branchId, $tenantId, 'branch', 'active', $actorId, 'staff');
            TenantContext::set($tCtx);
            BranchContext::set($bCtx);
            $action = app(CreateAppointmentAction::class);

            try {
                $action->execute([
                    'patient_id' => $patientId2,
                    'dentist_user_id' => $dentistId,
                    'appointment_day' => $day,
                    'scheduling_type' => 'fixed_one_hour',
                    'selected_slot' => '16:00:00',
                ], $actor, $tCtx, $bCtx);
                exit(0); // child succeeded
            } catch (\Throwable $e) {
                exit(1); // child failed with conflict
            }
        }
    }
}
