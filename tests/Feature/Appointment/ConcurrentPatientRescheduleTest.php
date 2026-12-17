<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\PatientSelfServiceRescheduleAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Actions\ReviewPatientRescheduleRequestAction;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\DatabaseTruncation;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ConcurrentPatientRescheduleTest extends BaseTestCase
{
    use DatabaseTruncation;
    use SeedsOperationalClinicSubscription;

    protected function setUp(): void
    {
        parent::setUp();
        TestCase::enforceSafeTestDatabase();
        TestCase::verifyConnectedDatabaseInstance();
        MockSubscriptionProvider::clearOverrides();
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        $this->truncateTablesForAllConnections();
        parent::tearDown();
    }

    /**
     * @return array{
     *   tenant: Tenant,
     *   branch: Branch,
     *   admin: User,
     *   doctor: User,
     *   patients: array<int, Patient>,
     *   tenantCtx: TenantContext,
     *   branchCtx: BranchContext,
     *   sourceDay: string,
     *   targetDay: string
     * }
     */
    private function createConcurrencyWorld(int $maxPerHour = 2): array
    {
        $tenant = Tenant::create([
            'name' => 'Concurrency Dental Clinic',
            'slug' => 'concur-resched-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Race Test Branch',
            'slug' => 'race-branch-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'max_appointments_per_hour' => $maxPerHour,
            'operating_hours' => [
                'timezone' => 'Asia/Manila',
                'days' => [
                    'mon' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'tue' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'wed' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'thu' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'fri' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'sat' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'sun' => ['open' => false, 'start' => '09:00:00', 'end' => '17:00:00'],
                ],
            ],
        ]);

        $admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'User',
            'email' => 'admin.race.'.uniqid().'@dentra.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $doctor = User::create([
            'first_name' => 'Dr. Race',
            'last_name' => 'Doctor',
            'email' => 'doc.race.'.uniqid().'@dentra.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'license_number' => 'PRC-'.rand(100000, 999999),
            'specialization' => 'General',
        ]);
        $profile->verify($admin);

        DentistSchedule::create([
            'tenant_id' => $tenant->id,
            'dentist_user_id' => $doctor->id,
            'branch_id' => $branch->id,
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'slot_duration_minutes' => 60,
        ]);

        $crypto = app(PatientCryptoService::class);
        $patients = [];
        for ($i = 1; $i <= 4; $i++) {
            $encEmail = $crypto->encryptEmail("race.p{$i}.".uniqid().'@dentra.local');
            $encPhone = $crypto->encryptPhone('0917'.rand(1000000, 9999999));
            $patients[] = Patient::create([
                'tenant_id' => $tenant->id,
                'chart_number' => 'RC-'.rand(10000, 99999),
                'first_name' => "Patient{$i}",
                'last_name' => 'Tester',
                'email_ciphertext' => $encEmail['ciphertext'],
                'email_lookup_hmac' => $encEmail['hmac'],
                'phone_ciphertext' => $encPhone['ciphertext'],
                'phone_lookup_hmac' => $encPhone['hmac'],
                'status' => 'active',
            ]);
        }

        $sourceDay = CarbonImmutable::now('Asia/Manila')->addDays(3);
        while ($sourceDay->isSunday()) {
            $sourceDay = $sourceDay->addDay();
        }
        $targetDay = $sourceDay->addDays(4);
        while ($targetDay->isSunday()) {
            $targetDay = $targetDay->addDay();
        }

        $tenantCtx = new TenantContext((int) $tenant->id, $tenant->slug, $tenant->name, 'active', (int) $admin->id, 'org_owner');
        $branchCtx = new BranchContext((int) $branch->id, (int) $tenant->id, $branch->name, 'active', (int) $admin->id, 'org_owner', isOrgAdminBypass: true);
        TenantContext::set($tenantCtx);
        BranchContext::set($branchCtx);

        return [
            'tenant' => $tenant,
            'branch' => $branch,
            'admin' => $admin,
            'doctor' => $doctor,
            'patients' => $patients,
            'tenantCtx' => $tenantCtx,
            'branchCtx' => $branchCtx,
            'sourceDay' => $sourceDay->toDateString(),
            'targetDay' => $targetDay->toDateString(),
        ];
    }

    /**
     * @return array{parentWon: bool, childWon: bool}
     */
    private function runForkedRace(callable $parentFn, callable $childFn): array
    {
        DB::disconnect();

        $pid = pcntl_fork();
        if ($pid === -1) {
            $this->markTestSkipped('Could not fork worker process.');
        }

        if ($pid > 0) {
            DB::reconnect();
            Mail::fake();
            Queue::fake();

            $parentWon = false;
            try {
                $parentFn();
                $parentWon = true;
            } catch (\Throwable) {
                $parentWon = false;
            }

            pcntl_waitpid($pid, $status);
            $childWon = (pcntl_wexitstatus($status) === 0);

            return ['parentWon' => $parentWon, 'childWon' => $childWon];
        }

        DB::reconnect();
        Mail::fake();
        Queue::fake();

        try {
            $childFn();
            exit(0);
        } catch (\Throwable) {
            exit(1);
        }
    }

    public function test_forked_duplicate_token_submissions_create_only_one_pending_request(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension required.');
        }

        Mail::fake();
        Queue::fake();
        $w = $this->createConcurrencyWorld(2);

        $appt = Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][0]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['sourceDay'],
            'scheduled_start_at' => "{$w['sourceDay']} 15:00:00",
            'scheduled_end_at' => "{$w['sourceDay']} 16:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $raw = app(AppointmentTokenService::class)->createRescheduleToken($appt, $w['admin']->id)['raw_token'];

        $race = $this->runForkedRace(
            fn () => app(PatientSelfServiceRescheduleAction::class)->execute([
                'token' => $raw,
                'requested_day' => $w['targetDay'],
                'expected_revision' => 1,
            ]),
            fn () => app(PatientSelfServiceRescheduleAction::class)->execute([
                'token' => $raw,
                'requested_day' => $w['targetDay'],
                'expected_revision' => 1,
            ])
        );

        $this->assertTrue(($race['parentWon'] && ! $race['childWon']) || (! $race['parentWon'] && $race['childWon']));
        $this->assertSame(1, AppointmentRescheduleRequest::withoutGlobalScopes()->where('appointment_id', $appt->id)->count());
    }

    public function test_forked_clinic_approvals_racing_final_capacity_seat_allow_only_one_and_preserve_loser(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension required.');
        }

        Mail::fake();
        Queue::fake();
        $w = $this->createConcurrencyWorld(2);
        $source2 = CarbonImmutable::parse($w['sourceDay'], 'Asia/Manila')->addDay();
        if ($source2->isSunday()) {
            $source2 = $source2->addDay();
        }
        $sourceDay2 = $source2->toDateString();

        // Occupy 1 of 2 seats on targetDay 15:00-16:00
        Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][0]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['targetDay'],
            'scheduled_start_at' => "{$w['targetDay']} 15:00:00",
            'scheduled_end_at' => "{$w['targetDay']} 16:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $appt1 = Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][1]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['sourceDay'],
            'scheduled_start_at' => "{$w['sourceDay']} 15:00:00",
            'scheduled_end_at' => "{$w['sourceDay']} 16:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);
        $appt2 = Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][2]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $sourceDay2,
            'scheduled_start_at' => "{$sourceDay2} 15:00:00",
            'scheduled_end_at' => "{$sourceDay2} 16:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $tokenService = app(AppointmentTokenService::class);
        $req1 = app(PatientSelfServiceRescheduleAction::class)->execute([
            'token' => $tokenService->createRescheduleToken($appt1, $w['admin']->id)['raw_token'],
            'requested_day' => $w['targetDay'],
            'expected_revision' => 1,
        ])['request'];
        $req2 = app(PatientSelfServiceRescheduleAction::class)->execute([
            'token' => $tokenService->createRescheduleToken($appt2, $w['admin']->id)['raw_token'],
            'requested_day' => $w['targetDay'],
            'expected_revision' => 1,
        ])['request'];

        $race = $this->runForkedRace(
            fn () => app(ReviewPatientRescheduleRequestAction::class)->approve($req1->id, $w['admin'], $w['tenantCtx'], $w['branchCtx']),
            fn () => app(ReviewPatientRescheduleRequestAction::class)->approve($req2->id, $w['admin'], $w['tenantCtx'], $w['branchCtx'])
        );

        $this->assertTrue(($race['parentWon'] && ! $race['childWon']) || (! $race['parentWon'] && $race['childWon']));

        // Target hour strictly capped at max_appointments_per_hour=2
        $targetCount = Appointment::withoutGlobalScopes()
            ->where('branch_id', $w['branch']->id)
            ->where('scheduled_start_at', "{$w['targetDay']} 15:00:00")
            ->count();
        $this->assertSame(2, $targetCount);

        // Loser appointment kept completely untouched on its original day
        if ($race['parentWon']) {
            $this->assertSame($sourceDay2, $appt2->fresh()->appointment_day->format('Y-m-d'));
        } else {
            $this->assertSame($w['sourceDay'], $appt1->fresh()->appointment_day->format('Y-m-d'));
        }
    }

    public function test_forked_clinic_approval_vs_staff_new_booking_respects_capacity(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension required.');
        }

        Mail::fake();
        Queue::fake();
        $w = $this->createConcurrencyWorld(2);

        Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][0]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['targetDay'],
            'scheduled_start_at' => "{$w['targetDay']} 14:00:00",
            'scheduled_end_at' => "{$w['targetDay']} 15:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $appt = Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][1]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['sourceDay'],
            'scheduled_start_at' => "{$w['sourceDay']} 14:00:00",
            'scheduled_end_at' => "{$w['sourceDay']} 15:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $req = app(PatientSelfServiceRescheduleAction::class)->execute([
            'token' => app(AppointmentTokenService::class)->createRescheduleToken($appt, $w['admin']->id)['raw_token'],
            'requested_day' => $w['targetDay'],
            'expected_revision' => 1,
        ])['request'];

        $race = $this->runForkedRace(
            fn () => app(ReviewPatientRescheduleRequestAction::class)->approve($req->id, $w['admin'], $w['tenantCtx'], $w['branchCtx']),
            fn () => app(CreateAppointmentAction::class)->execute([
                'patient_id' => $w['patients'][2]->id,
                'dentist_user_id' => $w['doctor']->id,
                'appointment_day' => $w['targetDay'],
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '14:00:00',
            ], $w['admin'], $w['tenantCtx'], $w['branchCtx'])
        );

        $this->assertTrue(($race['parentWon'] && ! $race['childWon']) || (! $race['parentWon'] && $race['childWon']));
        $this->assertSame(
            2,
            Appointment::withoutGlobalScopes()
                ->where('branch_id', $w['branch']->id)
                ->where('scheduled_start_at', "{$w['targetDay']} 14:00:00")
                ->count()
        );
    }

    public function test_forked_clinic_approval_vs_staff_reschedule_respects_capacity(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension required.');
        }

        Mail::fake();
        Queue::fake();
        $w = $this->createConcurrencyWorld(2);

        Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][0]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['targetDay'],
            'scheduled_start_at' => "{$w['targetDay']} 11:00:00",
            'scheduled_end_at' => "{$w['targetDay']} 12:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $apptPatient = Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][1]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['sourceDay'],
            'scheduled_start_at' => "{$w['sourceDay']} 11:00:00",
            'scheduled_end_at' => "{$w['sourceDay']} 12:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $apptStaff = Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][2]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['sourceDay'],
            'scheduled_start_at' => "{$w['sourceDay']} 09:00:00",
            'scheduled_end_at' => "{$w['sourceDay']} 10:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $req = app(PatientSelfServiceRescheduleAction::class)->execute([
            'token' => app(AppointmentTokenService::class)->createRescheduleToken($apptPatient, $w['admin']->id)['raw_token'],
            'requested_day' => $w['targetDay'],
            'expected_revision' => 1,
        ])['request'];

        $race = $this->runForkedRace(
            fn () => app(ReviewPatientRescheduleRequestAction::class)->approve($req->id, $w['admin'], $w['tenantCtx'], $w['branchCtx']),
            fn () => app(RescheduleAppointmentAction::class)->execute($apptStaff->id, [
                'appointment_day' => $w['targetDay'],
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '11:00:00',
                'expected_revision' => 1,
            ], $w['admin'], $w['tenantCtx'], $w['branchCtx'])
        );

        $this->assertTrue(($race['parentWon'] && ! $race['childWon']) || (! $race['parentWon'] && $race['childWon']));
        $this->assertSame(
            2,
            Appointment::withoutGlobalScopes()
                ->where('branch_id', $w['branch']->id)
                ->where('scheduled_start_at', "{$w['targetDay']} 11:00:00")
                ->count()
        );
    }

    public function test_capacity_consumed_between_patient_submission_and_clinic_approval_preserves_original_appointment(): void
    {
        Mail::fake();
        Queue::fake();
        $w = $this->createConcurrencyWorld(1);

        $appt = Appointment::create([
            'tenant_id' => $w['tenant']->id,
            'branch_id' => $w['branch']->id,
            'patient_id' => $w['patients'][0]->id,
            'dentist_user_id' => $w['doctor']->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $w['sourceDay'],
            'scheduled_start_at' => "{$w['sourceDay']} 10:00:00",
            'scheduled_end_at' => "{$w['sourceDay']} 11:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $w['admin']->id,
        ]);

        $req = app(PatientSelfServiceRescheduleAction::class)->execute([
            'token' => app(AppointmentTokenService::class)->createRescheduleToken($appt, $w['admin']->id)['raw_token'],
            'requested_day' => $w['targetDay'],
            'expected_revision' => 1,
        ])['request'];

        // Later, staff books the only seat on targetDay at 10:00 BEFORE clinic approves req
        app(CreateAppointmentAction::class)->execute([
            'patient_id' => $w['patients'][1]->id,
            'dentist_user_id' => $w['doctor']->id,
            'appointment_day' => $w['targetDay'],
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
        ], $w['admin'], $w['tenantCtx'], $w['branchCtx']);

        $blocked = false;
        try {
            app(ReviewPatientRescheduleRequestAction::class)->approve($req->id, $w['admin'], $w['tenantCtx'], $w['branchCtx']);
        } catch (\Throwable $e) {
            $blocked = true;
        }

        $this->assertTrue($blocked, 'Clinic approval MUST fail when capacity is consumed before approval.');
        $fresh = $appt->fresh();
        $this->assertSame($w['sourceDay'], $fresh->appointment_day->format('Y-m-d'));
        $this->assertSame("{$w['sourceDay']} 10:00:00", $fresh->getRawOriginal('scheduled_start_at'));
        $this->assertSame(1, (int) $fresh->revision);
        $this->assertSame('pending', $req->fresh()->status);
    }
}
