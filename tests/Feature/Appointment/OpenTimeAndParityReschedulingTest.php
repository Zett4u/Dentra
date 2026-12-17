<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\CreateOpenTimeAppointmentAction;
use App\Domains\Appointment\Actions\ReviewPatientRescheduleRequestAction;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Mail\AppointmentConfirmationMail;
use App\Mail\ClinicTransactionalMail;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class OpenTimeAndParityReschedulingTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private Tenant $otherTenant;

    private Branch $branchA;

    private Branch $branchB;

    private Branch $otherTenantBranch;

    private User $owner;

    private User $dentist;

    private User $otherTenantAdmin;

    private Patient $patient;

    private Patient $blockerPatient;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
        MockSubscriptionProvider::clearOverrides();

        $this->tenant = Tenant::create([
            'name' => 'Dominguez Dental',
            'slug' => 'dominguez-ot-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'subscription_status' => 'active',
        ]);

        $this->otherTenant = Tenant::create([
            'name' => 'Other Clinic',
            'slug' => 'other-ot-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'subscription_status' => 'active',
        ]);

        $hours = [
            'mon' => ['open' => true, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
            'tue' => ['open' => true, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
            'wed' => ['open' => true, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
            'thu' => ['open' => true, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
            'fri' => ['open' => true, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
            'sat' => ['open' => true, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
            'sun' => ['open' => false, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
        ];

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Silang Flagship',
            'slug' => 'silang-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => $hours,
            'blocked_dates' => [],
            'max_appointments_per_hour' => 1,
            'default_appointment_duration_minutes' => 60,
            'booking_interval_minutes' => 60,
            'min_advance_booking_minutes' => 0,
            'max_booking_horizon_days' => 90,
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Satellite',
            'slug' => 'makati-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => $hours,
            'blocked_dates' => [],
            'max_appointments_per_hour' => 2,
            'default_appointment_duration_minutes' => 60,
            'booking_interval_minutes' => 60,
            'min_advance_booking_minutes' => 0,
            'max_booking_horizon_days' => 90,
        ]);

        $this->otherTenantBranch = Branch::create([
            'tenant_id' => $this->otherTenant->id,
            'name' => 'Other Branch',
            'slug' => 'other-br-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => $hours,
            'max_appointments_per_hour' => 1,
        ]);

        $this->owner = User::factory()->create(['first_name' => 'Owner', 'last_name' => 'Dominguez', 'role' => 'admin']);
        $this->owner->tenants()->attach($this->tenant->id, ['role' => 'admin', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branchA->id, 'user_id' => $this->owner->id, 'role' => 'staff', 'status' => 'active']);
        BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branchB->id, 'user_id' => $this->owner->id, 'role' => 'staff', 'status' => 'active']);

        $this->dentist = User::factory()->create(['first_name' => 'Victoria', 'last_name' => 'Dominguez', 'role' => 'doctor']);
        $this->dentist->tenants()->attach($this->tenant->id, ['role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branchA->id, 'user_id' => $this->dentist->id, 'role' => 'doctor', 'status' => 'active']);
        BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branchB->id, 'user_id' => $this->dentist->id, 'role' => 'doctor', 'status' => 'active']);
        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist->id,
            'license_number' => 'PRC-OT-01',
            'specialization' => 'General Dentistry',
        ]);
        $profile->verify($this->owner);

        $this->otherTenantAdmin = User::factory()->create(['first_name' => 'Other', 'last_name' => 'Admin', 'role' => 'admin']);
        $this->otherTenantAdmin->tenants()->attach($this->otherTenant->id, ['role' => 'admin', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->otherTenant->id, 'branch_id' => $this->otherTenantBranch->id, 'user_id' => $this->otherTenantAdmin->id, 'role' => 'staff', 'status' => 'active']);

        $crypto = app(PatientCryptoService::class);
        $p1Enc = $crypto->encryptEmail('marco.reyes@example.com');
        $p2Enc = $crypto->encryptEmail('clara.bautista@example.com');

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'chart_number' => 'CHT-OT-1',
            'first_name' => 'Marco',
            'last_name' => 'Reyes',
            'email_ciphertext' => $p1Enc['ciphertext'],
            'email_lookup_hmac' => $p1Enc['hmac'],
            'status' => 'active',
        ]);

        $this->blockerPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'chart_number' => 'CHT-OT-2',
            'first_name' => 'Clara',
            'last_name' => 'Bautista',
            'email_ciphertext' => $p2Enc['ciphertext'],
            'email_lookup_hmac' => $p2Enc['hmac'],
            'status' => 'active',
        ]);
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    private function tenantCtx(?Tenant $tenant = null, ?User $actor = null): TenantContext
    {
        $t = $tenant ?? $this->tenant;
        $u = $actor ?? $this->owner;

        return new TenantContext(
            tenantId: (int) $t->id,
            tenantSlug: (string) $t->slug,
            tenantName: (string) $t->name,
            status: 'active',
            userId: (int) $u->id,
            role: 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $t,
        );
    }

    private function branchCtx(?Branch $branch = null, ?User $actor = null): BranchContext
    {
        $b = $branch ?? $this->branchA;
        $u = $actor ?? $this->owner;

        return new BranchContext(
            branchId: (int) $b->id,
            tenantId: (int) $b->tenant_id,
            branchName: (string) $b->name,
            status: (string) $b->status,
            userId: (int) $u->id,
            role: 'staff',
            isOrgAdminBypass: true,
            branch: $b,
        );
    }

    public function test_open_time_emails_and_confirmation_portal_provide_working_reschedule_flow(): void
    {
        Mail::fake();
        $origDay = CarbonImmutable::now('Asia/Manila')->next(CarbonImmutable::TUESDAY);
        $targetDay = $origDay->addDay(); // Wednesday

        $tCtx = $this->tenantCtx();
        $bCtx = $this->branchCtx();
        TenantContext::set($tCtx);
        BranchContext::set($bCtx);

        try {
            // 1. Create pending_confirmation open_time appointment -> confirmation email MUST include working reschedule_url
            $pendingAppt = app(CreateOpenTimeAppointmentAction::class)->execute([
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->dentist->id,
                'appointment_day' => $origDay->format('Y-m-d'),
                'scheduling_type' => 'open_time',
                'purpose' => 'Oral Prophylaxis',
                'requires_confirmation' => true,
            ], $this->owner, $tCtx, $bCtx);
        } finally {
            TenantContext::clear();
            BranchContext::clear();
        }

        Mail::assertSent(AppointmentConfirmationMail::class, function (AppointmentConfirmationMail $mail) use ($pendingAppt) {
            return (int) $mail->appointment->id === (int) $pendingAppt->id
                && is_string($mail->rescheduleUrl)
                && str_contains($mail->rescheduleUrl, '/reschedule-appointment?token=');
        });

        // 2. Check delivery record was created for appointment
        $deliveryCount = NotificationDelivery::where('resource_id', $pendingAppt->id)->count();
        $this->assertGreaterThanOrEqual(1, $deliveryCount);

        // Create a second confirmation token for portal tests (GET /confirm-appointment and /confirm-appointment/reschedule-session)
        $tokenService = app(AppointmentTokenService::class);
        $confirmToken = $tokenService->createConfirmationToken($pendingAppt, $this->owner->id);

        $confirmPage = $this->get('/confirm-appointment?token='.$confirmToken['raw_token']);
        $confirmPage->assertStatus(200)
            ->assertInertia(fn ($page) => $page
                ->component('Appointments/PatientConfirmation')
                ->where('viewState', 'confirm')
                ->where('appointment.canReschedule', true)
                ->where('appointment.schedulingType', 'open_time')
            );

        // Start reschedule directly from confirmation portal
        $startRes = $this->postJson('/confirm-appointment/reschedule-session', [
            'token' => $confirmToken['raw_token'],
        ]);
        $startRes->assertStatus(200)->assertJson(['success' => true]);
        $rescheduleUrl = (string) $startRes->json('reschedule_url');
        $this->assertStringContainsString('/reschedule-appointment?token=', $rescheduleUrl);

        parse_str((string) parse_url($rescheduleUrl, PHP_URL_QUERY), $query);
        $rawReschedToken = (string) ($query['token'] ?? '');
        $this->assertNotEmpty($rawReschedToken);

        // Open reschedule portal page -> must render Open Time label and active viewState (no APPT_OPEN_TIME_UNSUPPORTED)
        $reschedPage = $this->get('/reschedule-appointment?token='.$rawReschedToken);
        $reschedPage->assertStatus(200)
            ->assertInertia(fn ($page) => $page
                ->component('Appointments/PatientReschedule')
                ->where('viewState', 'reschedule')
                ->where('appointment.schedulingType', 'open_time')
                ->where('appointment.timeLabel', 'Open Time — Visit Anytime')
            );

        // Also check confirmed appointment transactional email includes reschedule link
        $tCtx = $this->tenantCtx();
        TenantContext::set($tCtx);
        try {
            app(TransactionalEmailService::class)->dispatchAppointmentEmail(
                $pendingAppt->fresh(['patient', 'dentist', 'branch', 'tenant']),
                'appointment.confirmed',
                $this->owner->id
            );
        } finally {
            TenantContext::clear();
        }

        Mail::assertSent(ClinicTransactionalMail::class, function (ClinicTransactionalMail $mail) {
            return is_string($mail->secondaryActionUrl)
                && str_contains($mail->secondaryActionUrl, '/reschedule-appointment?token=');
        });
    }

    public function test_open_time_ignores_full_hourly_slots_and_dentist_leave_while_respecting_clinic_open_rules(): void
    {
        TenantContext::set($this->tenantCtx());
        BranchContext::set($this->branchCtx());

        $mon = CarbonImmutable::now('Asia/Manila')->next(CarbonImmutable::MONDAY);
        $wed = $mon->addDays(2); // target open day
        $sun = $mon->addDays(6); // closed weekday unless overridden
        $specialSun = $sun->addWeek(); // date_override open = true on Sunday
        $blockedThu = $mon->addDays(3);

        // Dentist does NOT work on Wednesday, AND Wednesday is in dentist's leave_dates!
        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'dentist_user_id' => $this->dentist->id,
            'mon_working' => true, 'mon_start' => '09:00', 'mon_end' => '12:00',
            'tue_working' => true, 'tue_start' => '09:00', 'tue_end' => '12:00',
            'wed_working' => false, 'wed_start' => '09:00', 'wed_end' => '12:00',
            'thu_working' => true, 'thu_start' => '09:00', 'thu_end' => '12:00',
            'fri_working' => true, 'fri_start' => '09:00', 'fri_end' => '12:00',
            'sat_working' => true, 'sat_start' => '09:00', 'sat_end' => '12:00',
            'sun_working' => false,
            'slot_duration_minutes' => 60,
        ]);

        $profile = DentistProfile::where('tenant_id', $this->tenant->id)->where('user_id', $this->dentist->id)->firstOrFail();
        $profile->update(['leave_dates' => [$wed->format('Y-m-d')]]);

        // Set blocked holiday on Thursday and open Sunday override on $specialSun
        $hours = $this->branchA->operating_hours;
        $hours['date_overrides'] = [
            $specialSun->format('Y-m-d') => ['open' => true, 'start' => '10:00', 'end' => '14:00', 'reason' => 'Special Sunday Clinic'],
        ];
        $this->branchA->update([
            'operating_hours' => $hours,
            'blocked_dates' => [['date' => $blockedThu->format('Y-m-d'), 'reason' => 'Public Holiday']],
        ]);

        // Fill ALL 3 fixed hours on Wednesday (09:00-12:00 with max_appointments_per_hour = 1)
        foreach (['09:00:00', '10:00:00', '11:00:00'] as $idx => $slot) {
            $other = Patient::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branchA->id,
                'chart_number' => 'CHT-FILL-'.$idx,
                'first_name' => 'Fill'.$idx,
                'last_name' => 'Patient',
                'status' => 'active',
            ]);
            Appointment::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branchA->id,
                'patient_id' => $other->id,
                'dentist_user_id' => $this->dentist->id,
                'scheduling_type' => 'fixed_one_hour',
                'appointment_day' => $wed->format('Y-m-d'),
                'scheduled_start_at' => $wed->format('Y-m-d').' '.$slot,
                'scheduled_end_at' => CarbonImmutable::parse($wed->format('Y-m-d').' '.$slot)->addHour()->format('Y-m-d H:i:s'),
                'duration_minutes' => 60,
                'status' => 'confirmed',
                'revision' => 1,
                'booked_by_user_id' => $this->owner->id,
            ]);
        }

        // Patient's OPEN appointment on Monday + comparable FIXED appointment on Tuesday for parity comparison
        $openAppt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'open_time',
            'purpose' => 'Walk-in Checkup',
            'appointment_day' => $mon->format('Y-m-d'),
            'scheduled_start_at' => null,
            'scheduled_end_at' => null,
            'duration_minutes' => null,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);

        $fixedOtherPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'chart_number' => 'CHT-FX',
            'first_name' => 'Fixed',
            'last_name' => 'Compare',
            'status' => 'active',
        ]);
        $fixedAppt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $fixedOtherPatient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'fixed_one_hour',
            'purpose' => 'Filling',
            'appointment_day' => $mon->format('Y-m-d'),
            'scheduled_start_at' => $mon->format('Y-m-d').' 09:00:00',
            'scheduled_end_at' => $mon->format('Y-m-d').' 10:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);

        $avail = app(DentistAvailabilityService::class);
        $openDates = collect($avail->evaluateAppointmentRescheduleDates($openAppt, $mon->format('Y-m-d'), $specialSun->format('Y-m-d'))['dates'])
            ->keyBy('date');
        $fixedDates = collect($avail->evaluateAppointmentRescheduleDates($fixedAppt, $mon->format('Y-m-d'), $specialSun->format('Y-m-d'))['dates'])
            ->keyBy('date');

        // Parity assertion: Wednesday (full hourly slots + dentist on leave) IS available for OPEN, unavailable for FIXED!
        $this->assertSame('available', $openDates[$wed->format('Y-m-d')]['status']);
        $this->assertSame('unavailable', $fixedDates[$wed->format('Y-m-d')]['status']);

        // Blocked holiday Thursday + regular closed Sunday are unavailable for OPEN; overridden Sunday IS available for OPEN
        $this->assertSame('unavailable', $openDates[$blockedThu->format('Y-m-d')]['status']);
        $this->assertSame('unavailable', $openDates[$sun->format('Y-m-d')]['status']);
        $this->assertSame('available', $openDates[$specialSun->format('Y-m-d')]['status']);

        // dateOptions for OPEN must NOT emit alternative time slots
        $openToken = app(AppointmentTokenService::class)->createRescheduleToken($openAppt, $this->owner->id);
        $optRes = $this->getJson('/reschedule-appointment/date-options?token='.$openToken['raw_token'].'&date='.$wed->format('Y-m-d'));
        $optRes->assertStatus(200)
            ->assertJson([
                'success' => true,
                'original_time_available' => true,
                'original_time' => 'open_time',
                'alternative_slots' => [],
            ]);

        // Reject closed Sunday submission
        $closedSubmit = $this->postJson('/reschedule-appointment', [
            'token' => $openToken['raw_token'],
            'requested_day' => $sun->format('Y-m-d'),
            'expected_revision' => 1,
        ]);
        $closedSubmit->assertStatus(409);

        // Reject alternative_slot supplied for OPEN appointment
        $slotReject = $this->postJson('/reschedule-appointment', [
            'token' => $openToken['raw_token'],
            'requested_day' => $wed->format('Y-m-d'),
            'alternative_slot' => '10:00',
            'expected_revision' => 1,
        ]);
        $slotReject->assertStatus(422)->assertJson(['error' => 'APPOINTMENT_ATTRIBUTES_IMMUTABLE']);

        // Valid OPEN submission on full+dentist-leave Wednesday succeeds without consuming slot or mutating appointment yet
        $okSubmit = $this->postJson('/reschedule-appointment', [
            'token' => $openToken['raw_token'],
            'requested_day' => $wed->format('Y-m-d'),
            'expected_revision' => 1,
            'reason' => 'Prefer Wednesday walk-in',
        ]);
        $okSubmit->assertStatus(200)
            ->assertJson([
                'success' => true,
                'request' => [
                    'schedulingType' => 'open_time',
                    'requestedDay' => $wed->format('Y-m-d'),
                    'timeLabel' => 'Open Time — Visit Anytime',
                    'durationMinutes' => null,
                ],
            ]);

        $reqRow = AppointmentRescheduleRequest::firstOrFail();
        $this->assertSame('open_time', $reqRow->scheduling_type);
        $this->assertNull($reqRow->original_start_at);
        $this->assertNull($reqRow->requested_start_at);
        $openAppt->refresh();
        $this->assertSame($mon->format('Y-m-d'), $openAppt->appointment_day->format('Y-m-d'));

        // Tenant isolation: other clinic admin CANNOT approve
        try {
            app(ReviewPatientRescheduleRequestAction::class)->approve(
                requestId: (int) $reqRow->id,
                actor: $this->otherTenantAdmin,
                tenantContext: $this->tenantCtx($this->otherTenant, $this->otherTenantAdmin),
                branchContext: $this->branchCtx($this->otherTenantBranch, $this->otherTenantAdmin)
            );
            $this->fail('Expected cross-tenant approval rejection.');
        } catch (HttpResponseException $e) {
            $this->assertSame(404, $e->getResponse()->getStatusCode());
        }

        // Staff approval preserves scheduling_type = 'open_time' and null timestamps
        $approved = app(ReviewPatientRescheduleRequestAction::class)->approve(
            requestId: (int) $reqRow->id,
            actor: $this->owner,
            tenantContext: $this->tenantCtx(),
            branchContext: $this->branchCtx(),
            notes: 'Approved Wednesday walk-in'
        );

        $freshAppt = $approved['appointment'];
        $this->assertSame('open_time', $freshAppt->scheduling_type);
        $this->assertSame($wed->format('Y-m-d'), $freshAppt->appointment_day->format('Y-m-d'));
        $this->assertNull($freshAppt->scheduled_start_at);
        $this->assertNull($freshAppt->scheduled_end_at);
        $this->assertSame('confirmed', $freshAppt->status);
        $this->assertSame(2, (int) $freshAppt->revision);
    }

    public function test_max_one_active_appointment_per_patient_per_clinic_day_enforced_across_all_mode_combinations_and_branches(): void
    {
        TenantContext::set($this->tenantCtx());
        BranchContext::set($this->branchCtx());

        $mon = CarbonImmutable::now('Asia/Manila')->next(CarbonImmutable::MONDAY);
        $tue = $mon->addDay();
        $wed = $mon->addDays(2);
        $thu = $mon->addDays(3);
        $fri = $mon->addDays(4);

        // Existing active OPEN on Tue (Branch B) & FIXED on Wed (Branch B), plus CANCELLED on Thu (Branch A)
        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $tue->format('Y-m-d'),
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);

        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $wed->format('Y-m-d'),
            'scheduled_start_at' => $wed->format('Y-m-d').' 10:00:00',
            'scheduled_end_at' => $wed->format('Y-m-d').' 11:00:00',
            'duration_minutes' => 60,
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);

        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $thu->format('Y-m-d'),
            'scheduled_start_at' => $thu->format('Y-m-d').' 09:00:00',
            'scheduled_end_at' => $thu->format('Y-m-d').' 10:00:00',
            'duration_minutes' => 60,
            'status' => 'cancelled',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);

        // Source OPEN appointment on Mon (Branch A) and source FIXED appointment on Fri (Branch A)
        $sourceOpen = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $mon->format('Y-m-d'),
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);
        $sourceFixed = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $fri->format('Y-m-d'),
            'scheduled_start_at' => $fri->format('Y-m-d').' 09:00:00',
            'scheduled_end_at' => $fri->format('Y-m-d').' 10:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);

        $tokenService = app(AppointmentTokenService::class);
        $openToken = $tokenService->createRescheduleToken($sourceOpen, $this->owner->id);
        $fixedToken = $tokenService->createRescheduleToken($sourceFixed, $this->owner->id);

        // OPEN + OPEN (Branch A -> Branch B existing OPEN on Tue) -> blocked
        $this->postJson('/reschedule-appointment', [
            'token' => $openToken['raw_token'],
            'requested_day' => $tue->format('Y-m-d'),
            'expected_revision' => 1,
        ])->assertStatus(409)->assertJson(['error' => 'duplicate_appointment']);

        // OPEN + FIXED (Branch A -> Branch B existing FIXED on Wed) -> blocked
        $this->postJson('/reschedule-appointment', [
            'token' => $openToken['raw_token'],
            'requested_day' => $wed->format('Y-m-d'),
            'expected_revision' => 1,
        ])->assertStatus(409)->assertJson(['error' => 'duplicate_appointment']);

        // FIXED + OPEN (Branch A -> Branch B existing OPEN on Tue) -> blocked
        $this->postJson('/reschedule-appointment', [
            'token' => $fixedToken['raw_token'],
            'requested_day' => $tue->format('Y-m-d'),
            'expected_revision' => 1,
        ])->assertStatus(409)->assertJson(['error' => 'duplicate_appointment']);

        // FIXED + FIXED (Branch A -> Branch B existing FIXED on Wed) -> blocked
        $this->postJson('/reschedule-appointment', [
            'token' => $fixedToken['raw_token'],
            'requested_day' => $wed->format('Y-m-d'),
            'expected_revision' => 1,
        ])->assertStatus(409)->assertJson(['error' => 'duplicate_appointment']);

        // Cancelled appointment on Thu MUST NOT block rescheduling OPEN to Thu
        $this->postJson('/reschedule-appointment', [
            'token' => $openToken['raw_token'],
            'requested_day' => $thu->format('Y-m-d'),
            'expected_revision' => 1,
        ])->assertStatus(200)->assertJson(['success' => true]);

        // Simulate race: another active booking lands on Thu BEFORE staff approves the pending request
        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $thu->format('Y-m-d'),
            'scheduled_start_at' => $thu->format('Y-m-d').' 11:00:00',
            'scheduled_end_at' => $thu->format('Y-m-d').' 12:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->owner->id,
        ]);

        $pendingReq = AppointmentRescheduleRequest::firstOrFail();
        try {
            app(ReviewPatientRescheduleRequestAction::class)->approve(
                requestId: (int) $pendingReq->id,
                actor: $this->owner,
                tenantContext: $this->tenantCtx(),
                branchContext: $this->branchCtx()
            );
            $this->fail('Expected approval revalidation to reject duplicate patient-day booking.');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
        }

        // Staff fixed/open creation on a patient's already booked Tue also fails regardless of branch/mode
        $tCtx = $this->tenantCtx();
        $bCtxA = $this->branchCtx($this->branchA);
        TenantContext::set($tCtx);
        BranchContext::set($bCtxA);
        try {
            try {
                app(CreateAppointmentAction::class)->execute([
                    'patient_id' => $this->patient->id,
                    'dentist_user_id' => $this->dentist->id,
                    'appointment_day' => $tue->format('Y-m-d'),
                    'selected_slot' => '09:00',
                    'scheduling_type' => 'fixed_one_hour',
                ], $this->owner, $tCtx, $bCtxA);
                $this->fail('Expected fixed creation to fail on existing OPEN day.');
            } catch (HttpResponseException $e) {
                $this->assertSame(409, $e->getResponse()->getStatusCode());
            }
        } finally {
            TenantContext::clear();
            BranchContext::clear();
        }
    }

    public function test_open_time_reschedule_token_honors_clinic_timezone_midnight_boundary(): void
    {
        TenantContext::set($this->tenantCtx());
        BranchContext::set($this->branchCtx());

        // Set test clock to 2026-12-16 00:30:00 Asia/Manila (= 2026-12-15 16:30:00 UTC)
        $nowManila = CarbonImmutable::parse('2026-12-16 00:30:00', 'Asia/Manila');
        CarbonImmutable::setTestNow($nowManila);

        try {
            $yesterdayManila = '2026-12-15'; // Past in Asia/Manila even though still 2026-12-15 in UTC!
            $todayManila = '2026-12-16';

            $pastOpen = Appointment::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branchA->id,
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->dentist->id,
                'scheduling_type' => 'open_time',
                'appointment_day' => $yesterdayManila,
                'status' => 'confirmed',
                'revision' => 1,
                'booked_by_user_id' => $this->owner->id,
            ]);

            $todayOpen = Appointment::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branchA->id,
                'patient_id' => $this->blockerPatient->id,
                'dentist_user_id' => $this->dentist->id,
                'scheduling_type' => 'open_time',
                'appointment_day' => $todayManila,
                'status' => 'confirmed',
                'revision' => 1,
                'booked_by_user_id' => $this->owner->id,
            ]);

            $tokenService = app(AppointmentTokenService::class);
            $pastToken = $tokenService->createRescheduleToken($pastOpen, $this->owner->id);
            $todayToken = $tokenService->createRescheduleToken($todayOpen, $this->owner->id);

            $this->assertFalse($tokenService->validateRescheduleToken($pastToken['raw_token'])['valid']);
            $this->assertTrue($tokenService->validateRescheduleToken($todayToken['raw_token'])['valid']);
        } finally {
            CarbonImmutable::setTestNow();
        }
    }
}
