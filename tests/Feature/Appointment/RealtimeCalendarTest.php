<?php

namespace Tests\Feature\Appointment;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Http\Controllers\Web\CalendarStreamController;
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
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

/**
 * S1-07.1C: SSE stream authorization/replay/privacy + secure reschedule (revision, idempotency, policy).
 */
class RealtimeCalendarTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $staff;

    private User $staffOtherBranch;

    private User $staffB;

    private User $dentist;

    private User $patientUser;

    private Patient $patient1;

    private Patient $patient2;

    protected function setUp(): void
    {
        parent::setUp();
        DB::table('calendar_change_events')->delete();
        MockSubscriptionProvider::clearOverrides();

        config([
            'calendar_sse.max_lifetime_seconds' => 1,
            'calendar_sse.poll_interval_ms' => 100,
            'calendar_sse.heartbeat_seconds' => 1,
            'calendar_sse.reauthorize_seconds' => 1,
            'calendar_sse.max_concurrent_streams' => 6,
            'calendar_sse.max_streams_per_user' => 3,
        ]);

        $this->tenantA = $this->makeTenant('Metro Dental');
        $this->tenantB = $this->makeTenant('Cebu Dental');
        $this->branchA1 = $this->makeBranch($this->tenantA, 'Makati');
        $this->branchA2 = $this->makeBranch($this->tenantA, 'BGC');
        $this->branchB = $this->makeBranch($this->tenantB, 'Cebu');

        $this->staff = $this->makeUser('staff', $this->tenantA, $this->branchA1);
        $this->staffOtherBranch = $this->makeUser('staff', $this->tenantA, $this->branchA2);
        $this->staffB = $this->makeUser('staff', $this->tenantB, $this->branchB);
        $this->dentist = $this->makeUser('doctor', $this->tenantA, $this->branchA1);
        $this->patientUser = $this->makeUser('patient', $this->tenantA, null);

        $admin = $this->makeUser('admin', $this->tenantA, null, 'org_owner');
        $profile = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentist->id,
            'license_number' => 'PRC-DENT-'.rand(100000, 999999),
            'specialization' => 'General Dentistry',
        ]);
        $profile->verify($admin);

        DentistSchedule::create([
            'tenant_id' => $this->tenantA->id,
            'dentist_user_id' => $this->dentist->id,
            'branch_id' => $this->branchA1->id,
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00', 'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]);

        $this->patient1 = $this->makePatient('Mateo', 'Santos');
        $this->patient2 = $this->makePatient('Clara', 'Ocampo');
    }

    // ---------------------------------------------------------------- helpers

    private function makeTenant(string $name): Tenant
    {
        return Tenant::create([
            'name' => $name, 'slug' => 'rt-'.uniqid(), 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP',
        ]);
    }

    private function makeBranch(Tenant $tenant, string $name): Branch
    {
        return Branch::create([
            'tenant_id' => $tenant->id,
            'name' => $name,
            'slug' => 'b-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'max_appointments_per_hour' => 1,
        ]);
    }

    private function makeUser(string $role, Tenant $tenant, ?Branch $branch, ?string $tenantRole = null): User
    {
        $user = User::create([
            'first_name' => ucfirst($role), 'last_name' => 'Synthetic',
            'email' => $role.'.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'), 'role' => $role, 'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id, 'user_id' => $user->id, 'role' => $tenantRole ?? $role,
            'status' => 'active', 'joined_at' => now(),
        ]);
        if ($branch) {
            BranchMembership::create([
                'tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $user->id,
                'role' => $role, 'status' => 'active',
            ]);
        }

        return $user;
    }

    private function makePatient(string $first, string $last): Patient
    {
        $crypto = app(PatientCryptoService::class);
        $rand = rand(1000000, 9999999);
        $phone = $crypto->encryptPhone("0917{$rand}");
        $email = $crypto->encryptEmail("p.{$rand}@example.local");

        $patient = Patient::create([
            'tenant_id' => $this->tenantA->id, 'chart_number' => 'SYNTH-'.rand(1000, 9999).$rand,
            'first_name' => $first, 'last_name' => $last, 'dob' => '1990-01-01', 'gender' => 'other',
            'phone_ciphertext' => $phone['ciphertext'], 'phone_lookup_hmac' => $phone['hmac'],
            'email_ciphertext' => $email['ciphertext'], 'email_lookup_hmac' => $email['hmac'], 'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id, 'patient_id' => $patient->id, 'branch_id' => $this->branchA1->id,
            'assignment_type' => 'primary', 'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function day(): string
    {
        $d = Carbon::now('Asia/Manila')->addDays(3);
        while ($d->isSunday()) {
            $d->addDay();
        }

        return $d->format('Y-m-d');
    }

    private function appt(Patient $patient, string $startHour, array $over = []): Appointment
    {
        $day = $over['day'] ?? $this->day();
        unset($over['day']);
        $start = sprintf('%s %s:00:00', $day, $startHour);
        $end = sprintf('%s %02d:00:00', $day, (int) $startHour + 1);

        return Appointment::create(array_merge([
            'tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id, 'dentist_user_id' => $this->dentist->id,
            'scheduling_type' => 'fixed_one_hour', 'appointment_day' => $day,
            'scheduled_start_at' => $start, 'scheduled_end_at' => $end, 'status' => 'confirmed',
        ], $over));
    }

    private function as(User $user, Tenant $tenant, ?Branch $branch)
    {
        $t = $this->actingAs($user)->withSession(['active_tenant_id' => $tenant->id]);

        return $branch ? $t->withHeader('X-Branch-Id', (string) $branch->id) : $t;
    }

    private function move(User $u, Appointment $a, string $slot, int $rev, array $extra = [], array $headers = [])
    {
        $this->flushHeaders(); // withHeader() is sticky across requests in a test; keep each call independent
        $req = $this->as($u, $this->tenantA, $this->branchA1);
        foreach ($headers as $k => $v) {
            $req = $req->withHeader($k, $v);
        }

        return $req->patchJson("/app/appointments/{$a->id}/reschedule", array_merge([
            'appointment_day' => $this->day(), 'selected_slot' => $slot, 'expected_revision' => $rev,
        ], $extra));
    }

    private function streamBody(User $u, Tenant $t, ?Branch $b, array $headers = [], string $query = ''): array
    {
        $this->flushHeaders();
        $req = $this->as($u, $t, $b);
        foreach ($headers as $k => $v) {
            $req = $req->withHeader($k, $v);
        }
        $res = $req->get('/app/calendar/stream'.$query);

        return [$res, $res->baseResponse instanceof StreamedResponse ? $res->streamedContent() : $res->getContent()];
    }

    private function outbox(Tenant $t, Branch $b, string $type = 'appointment.rescheduled', ?int $apptId = 1): int
    {
        return (int) DB::table('calendar_change_events')->insertGetId([
            'tenant_id' => $t->id, 'branch_id' => $b->id, 'change_type' => $type, 'appointment_id' => $apptId, 'appointment_revision' => 2,
        ]);
    }

    // ------------------------------------------------------------ SSE stream

    public function test_unauthenticated_stream_is_rejected(): void
    {
        $this->getJson('/app/calendar/stream')->assertStatus(401);
    }

    public function test_patient_role_cannot_open_staff_stream(): void
    {
        $res = $this->as($this->patientUser, $this->tenantA, null)->getJson('/app/calendar/stream');
        $this->assertContains($res->getStatusCode(), [403]);
    }

    public function test_authorized_staff_receives_sse_headers_ready_event_and_heartbeat(): void
    {
        [$res, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1);

        $res->assertStatus(200);
        $this->assertStringContainsString('text/event-stream', $res->headers->get('Content-Type'));
        $this->assertStringContainsString('no-store', $res->headers->get('Cache-Control'));
        $this->assertSame('no', $res->headers->get('X-Accel-Buffering'));
        $this->assertStringContainsString('event: calendar.ready', $body);
        $this->assertStringContainsString('retry: ', $body);
        $this->assertStringContainsString('event: calendar.rotate', $body, 'bounded stream must end with a planned rotation');
    }

    public function test_stream_replays_missed_events_after_last_event_id_and_payload_is_phi_free(): void
    {
        $appt = $this->appt($this->patient1, '09');
        $first = $this->outbox($this->tenantA, $this->branchA1, 'appointment.created', $appt->id);
        $second = $this->outbox($this->tenantA, $this->branchA1, 'appointment.rescheduled', $appt->id);

        [, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1, ['Last-Event-ID' => (string) ($first - 1)]);

        $this->assertStringContainsString("id: {$second}", $body);
        $this->assertStringContainsString('event: calendar.changed', $body);
        $this->assertStringContainsString('"change":"appointment.rescheduled"', $body);
        $this->assertSame(2, substr_count($body, 'event: calendar.changed'), 'each outbox row delivered exactly once in a stream');

        foreach (['Mateo', 'Santos', 'Clara', 'Ocampo', 'SYNTH-', '0917', '@example'] as $needle) {
            $this->assertStringNotContainsString($needle, $body, 'SSE payload must not leak PHI');
        }
    }

    public function test_stream_without_cursor_does_not_replay_history(): void
    {
        $this->outbox($this->tenantA, $this->branchA1);
        // Make the historical row older than the overlap window so it is truly "history".
        DB::table('calendar_change_events')->update(['created_at' => now()->subHour()]);

        [, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1);

        $this->assertStringNotContainsString('event: calendar.changed', $body);
    }

    public function test_unknown_future_cursor_forces_full_resync(): void
    {
        [, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1, ['Last-Event-ID' => '999999999']);

        $this->assertStringContainsString('event: calendar.resync_required', $body);
        $this->assertStringContainsString('cursor_unknown', $body);
    }

    public function test_expired_cursor_after_pruning_forces_full_resync(): void
    {
        $id = $this->outbox($this->tenantA, $this->branchA1);
        $this->outbox($this->tenantA, $this->branchA1);
        Cache::forever('calendar_sse.pruned_through', $id + 1);

        [, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1, ['Last-Event-ID' => (string) max(0, $id - 1)]);

        $this->assertStringContainsString('cursor_expired', $body);
    }

    public function test_oversized_replay_forces_full_resync(): void
    {
        config(['calendar_sse.replay_limit' => 2]);
        for ($i = 0; $i < 5; $i++) {
            $this->outbox($this->tenantA, $this->branchA1);
        }

        [, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1, ['Last-Event-ID' => '0']);

        $this->assertStringContainsString('replay_too_large', $body);
    }

    public function test_stream_never_delivers_other_tenant_or_branch_events(): void
    {
        $this->outbox($this->tenantB, $this->branchB, 'appointment.created', 777);
        $this->outbox($this->tenantA, $this->branchA2, 'appointment.created', 888);
        $mine = $this->outbox($this->tenantA, $this->branchA1, 'appointment.created', 999);

        [, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1, ['Last-Event-ID' => '0']);

        $this->assertStringContainsString('"appointment_id":999', $body);
        $this->assertStringNotContainsString('"appointment_id":777', $body);
        $this->assertStringNotContainsString('"appointment_id":888', $body);
        $this->assertGreaterThan(0, $mine);
    }

    public function test_client_supplied_branch_or_tenant_query_params_are_ignored(): void
    {
        $this->outbox($this->tenantB, $this->branchB, 'appointment.created', 555);

        [, $body] = $this->streamBody(
            $this->staff, $this->tenantA, null, [], '?tenant_id='.$this->tenantB->id.'&branch_id='.$this->branchB->id.'&cursor=0'
        );

        $this->assertStringNotContainsString('"appointment_id":555', $body);
    }

    public function test_staff_cannot_open_stream_for_unassigned_branch(): void
    {
        $res = $this->as($this->staff, $this->tenantA, $this->branchA2)->getJson('/app/calendar/stream');
        $res->assertStatus(403);
    }

    public function test_cross_tenant_user_cannot_use_other_tenant_branch_header(): void
    {
        $res = $this->as($this->staffB, $this->tenantB, $this->branchA1)->getJson('/app/calendar/stream');
        $this->assertContains($res->getStatusCode(), [403, 404]);
    }

    public function test_stream_capacity_budget_returns_503_with_retry_after(): void
    {
        config(['calendar_sse.max_concurrent_streams' => 0]);

        $res = $this->as($this->staff, $this->tenantA, $this->branchA1)->getJson('/app/calendar/stream');

        $res->assertStatus(503);
        $this->assertSame('5', $res->headers->get('Retry-After'));
    }

    public function test_stream_slots_are_released_after_the_stream_ends(): void
    {
        config(['calendar_sse.max_concurrent_streams' => 1]);

        $this->streamBody($this->staff, $this->tenantA, $this->branchA1);
        [$res2] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1);

        $res2->assertStatus(200);
    }

    public function test_status_probe_requires_authorization_and_is_not_cacheable(): void
    {
        $this->getJson('/app/calendar/stream/status')->assertStatus(401);

        $res = $this->as($this->staff, $this->tenantA, $this->branchA1)->getJson('/app/calendar/stream/status');
        $res->assertOk()->assertJson(['ok' => true]);
        $this->assertStringContainsString('no-store', $res->headers->get('Cache-Control'));
    }

    public function test_mid_stream_reauthorization_detects_revoked_and_changed_memberships(): void
    {
        $ctl = app(CalendarStreamController::class);
        $m = new \ReflectionMethod($ctl, 'stillAuthorized');
        $m->setAccessible(true);
        $args = fn () => [$this->tenantA->id, $this->branchA1->id, $this->staff->id, null, 'staff', 'staff', false];

        $this->assertSame('ok', $m->invoke($ctl, ...$args()));

        BranchMembership::where('user_id', $this->staff->id)->update(['status' => 'inactive']);
        $this->assertSame('revoked', $m->invoke($ctl, ...$args()), 'revoked branch membership ends delivery');
        BranchMembership::where('user_id', $this->staff->id)->update(['status' => 'active', 'role' => 'doctor']);
        $this->assertSame('rotate', $m->invoke($ctl, ...$args()), 'role change forces re-resolution on reconnect');
        BranchMembership::where('user_id', $this->staff->id)->update(['role' => 'staff']);

        TenantMembership::where('user_id', $this->staff->id)->update(['status' => 'suspended']);
        $this->assertSame('revoked', $m->invoke($ctl, ...$args()));
        TenantMembership::where('user_id', $this->staff->id)->update(['status' => 'active']);

        User::where('id', $this->staff->id)->update(['status' => 'suspended']);
        $this->assertSame('revoked', $m->invoke($ctl, ...$args()));
        User::where('id', $this->staff->id)->update(['status' => 'active']);

        Tenant::where('id', $this->tenantA->id)->update(['status' => 'suspended']);
        $this->assertSame('revoked', $m->invoke($ctl, ...$args()));
    }

    public function test_database_session_expiry_ends_stream_authorization(): void
    {
        config(['session.driver' => 'database']);
        $ctl = app(CalendarStreamController::class);
        $m = new \ReflectionMethod($ctl, 'stillAuthorized');
        $m->setAccessible(true);

        $this->assertSame('revoked', $m->invoke($ctl, $this->tenantA->id, $this->branchA1->id, $this->staff->id, 'missing-session-id', 'staff', 'staff', false));
    }

    // -------------------------------------------------------- reschedule policy

    public function test_successful_move_increments_revision_writes_outbox_and_preserves_binding(): void
    {
        $a = $this->appt($this->patient1, '09');

        $res = $this->move($this->staff, $a, '11:00:00', 1);

        $res->assertOk()->assertJson(['success' => true, 'replayed' => false, 'appointment' => ['revision' => 2]]);
        $a->refresh();
        $this->assertSame($this->day().' 11:00:00', $a->scheduled_start_at->format('Y-m-d H:i:s'));
        $this->assertSame($this->day().' 12:00:00', $a->scheduled_end_at->format('Y-m-d H:i:s'), 'duration preserved');
        $this->assertSame($this->dentist->id, (int) $a->dentist_user_id);
        $this->assertSame($this->branchA1->id, (int) $a->branch_id);
        $this->assertSame($this->patient1->id, (int) $a->patient_id);
        $this->assertSame('fixed_one_hour', $a->scheduling_type);

        $rows = DB::table('calendar_change_events')->where('appointment_id', $a->id)->get();
        $this->assertCount(1, $rows);
        $this->assertSame('appointment.rescheduled', $rows[0]->change_type);
        $this->assertSame(2, (int) $rows[0]->appointment_revision);
    }

    public function test_stale_revision_returns_409_and_does_not_overwrite_newer_state(): void
    {
        $a = $this->appt($this->patient1, '09');
        $this->move($this->staff, $a, '10:00:00', 1)->assertOk();

        $res = $this->move($this->staff, $a, '14:00:00', 1);

        $res->assertStatus(409)->assertJson(['error' => 'STALE_REVISION']);
        $a->refresh();
        $this->assertSame($this->day().' 10:00:00', $a->scheduled_start_at->format('Y-m-d H:i:s'));
        $this->assertSame(2, (int) $a->revision);
        $this->assertSame(1, DB::table('calendar_change_events')->where('appointment_id', $a->id)->count(), 'no outbox row for rejected move');
    }

    public function test_missing_expected_revision_is_rejected_with_422(): void
    {
        $a = $this->appt($this->patient1, '09');

        $this->as($this->staff, $this->tenantA, $this->branchA1)
            ->patchJson("/app/appointments/{$a->id}/reschedule", ['appointment_day' => $this->day(), 'selected_slot' => '10:00:00'])
            ->assertStatus(422);
    }

    public function test_conflict_returns_409_without_phantom_change_or_outbox_row(): void
    {
        $this->appt($this->patient2, '10');
        $a = $this->appt($this->patient1, '09');

        $this->move($this->staff, $a, '10:00:00', 1)->assertStatus(409)->assertJson(['error' => 'overlapping_appointment']);

        $this->assertSame(1, (int) $a->fresh()->revision);
        $this->assertSame(0, DB::table('calendar_change_events')->count());
    }

    public function test_adjacent_half_open_interval_is_allowed(): void
    {
        $this->appt($this->patient2, '10');
        $a = $this->appt($this->patient1, '14');

        $this->move($this->staff, $a, '09:00:00', 1)->assertOk();
        $this->move($this->staff, $a->fresh(), '11:00:00', 2)->assertOk();
    }

    public function test_open_time_appointments_cannot_be_moved(): void
    {
        $a = $this->appt($this->patient1, '09', ['scheduling_type' => 'open_time', 'scheduled_start_at' => null, 'scheduled_end_at' => null]);

        $this->move($this->staff, $a, '10:00:00', 1)->assertStatus(422)->assertJson(['error' => 'OPEN_TIME_NOT_RESCHEDULABLE']);
    }

    public function test_scheduling_type_change_is_rejected(): void
    {
        $a = $this->appt($this->patient1, '09');

        $this->move($this->staff, $a, '10:00:00', 1, ['scheduling_type' => 'open_time'])
            ->assertStatus(422)->assertJson(['error' => 'SCHEDULING_TYPE_CHANGE_NOT_ALLOWED']);
    }

    public function test_non_mutable_statuses_are_rejected(): void
    {
        foreach (['completed'] as $i => $status) {
            $p = $this->makePatient('P'.$i, 'Status');
            $d = Carbon::parse($this->day())->addDays($i + 1);
            while ($d->isSunday()) {
                $d->addDay();
            }
            $dayStr = $d->format('Y-m-d');
            $a = $this->appt($p, (string) (14 + ($i % 3)), ['status' => $status, 'day' => $dayStr]);
            $res = $this->move($this->staff, $a, '09:00:00', 1, ['appointment_day' => $dayStr]);
            $this->assertContains($res->getStatusCode(), [422], "status {$status}");
        }
    }

    public function test_dentist_lunch_and_working_hours_are_enforced(): void
    {
        $a = $this->appt($this->patient1, '09');

        $this->move($this->staff, $a, '12:00:00', 1)->assertStatus(409)->assertJson(['error' => 'LUNCH_BREAK_CONFLICT']);
        $this->move($this->staff, $a, '17:00:00', 1)->assertStatus(409)->assertJson(['error' => 'OUTSIDE_WORKING_HOURS']);
        $this->move($this->staff, $a, '08:00:00', 1)->assertStatus(409)->assertJson(['error' => 'OUTSIDE_BRANCH_OPERATING_HOURS']);
    }

    public function test_duplicate_patient_day_rule_is_enforced_excluding_self(): void
    {
        $a = $this->appt($this->patient1, '09');
        $this->appt($this->patient1, '14', ['status' => 'confirmed']);
        // Same patient already booked that day: move must be rejected.
        $this->move($this->staff, $a, '10:00:00', 1)->assertStatus(409)->assertJson(['error' => 'duplicate_appointment']);
    }

    public function test_past_time_is_rejected(): void
    {
        $yesterday = Carbon::now('Asia/Manila')->subDay()->format('Y-m-d');
        $a = $this->appt($this->patient1, '09');

        $this->move($this->staff, $a, '10:00:00', 1, ['appointment_day' => $yesterday])->assertStatus(422);
    }

    public function test_cross_tenant_actor_gets_404_and_patient_role_gets_403(): void
    {
        $a = $this->appt($this->patient1, '09');

        $res = $this->as($this->staffB, $this->tenantB, $this->branchB)
            ->patchJson("/app/appointments/{$a->id}/reschedule", ['appointment_day' => $this->day(), 'selected_slot' => '10:00:00', 'expected_revision' => 1]);
        $this->assertContains($res->getStatusCode(), [403, 404]);

        $res = $this->as($this->patientUser, $this->tenantA, null)
            ->patchJson("/app/appointments/{$a->id}/reschedule", ['appointment_day' => $this->day(), 'selected_slot' => '10:00:00', 'expected_revision' => 1]);
        $res->assertStatus(403);

        $this->assertSame(1, (int) $a->fresh()->revision);
    }

    public function test_other_branch_staff_cannot_move_appointment(): void
    {
        $a = $this->appt($this->patient1, '09');

        $res = $this->as($this->staffOtherBranch, $this->tenantA, $this->branchA2)
            ->patchJson("/app/appointments/{$a->id}/reschedule", ['appointment_day' => $this->day(), 'selected_slot' => '10:00:00', 'expected_revision' => 1]);

        $this->assertContains($res->getStatusCode(), [403, 404]);
        $this->assertSame(1, (int) $a->fresh()->revision);
    }

    // ----------------------------------------------------------- idempotency

    public function test_same_idempotency_key_replays_without_second_reschedule(): void
    {
        $a = $this->appt($this->patient1, '09');
        $h = ['Idempotency-Key' => 'idem-key-0001-abcd'];

        $this->move($this->staff, $a, '10:00:00', 1, [], $h)->assertOk()->assertJson(['replayed' => false]);
        $res = $this->move($this->staff, $a, '10:00:00', 1, [], $h);

        $res->assertOk()->assertJson(['replayed' => true]);
        $this->assertSame(2, (int) $a->fresh()->revision, 'exactly one revision bump');
        $this->assertSame(1, DB::table('calendar_change_events')->where('appointment_id', $a->id)->count());
    }

    public function test_old_replayed_request_cannot_move_appointment_back(): void
    {
        $a = $this->appt($this->patient1, '09');
        $h = ['Idempotency-Key' => 'idem-key-0002-abcd'];

        $this->move($this->staff, $a, '10:00:00', 1, [], $h)->assertOk();
        $this->move($this->staff, $a->fresh(), '14:00:00', 2)->assertOk();

        // Late retry of the first request arrives after the appointment moved on.
        $this->move($this->staff, $a, '10:00:00', 1, [], $h)->assertOk()->assertJson(['replayed' => true]);

        $this->assertSame($this->day().' 14:00:00', $a->fresh()->scheduled_start_at->format('Y-m-d H:i:s'));
    }

    public function test_idempotency_key_reused_for_different_payload_is_rejected(): void
    {
        $a = $this->appt($this->patient1, '09');
        $h = ['Idempotency-Key' => 'idem-key-0003-abcd'];

        $this->move($this->staff, $a, '10:00:00', 1, [], $h)->assertOk();
        $this->move($this->staff, $a, '14:00:00', 1, [], $h)->assertStatus(422)->assertJson(['error' => 'IDEMPOTENCY_KEY_REUSED']);
    }

    public function test_malformed_idempotency_key_is_rejected(): void
    {
        $a = $this->appt($this->patient1, '09');

        $this->move($this->staff, $a, '10:00:00', 1, [], ['Idempotency-Key' => 'bad key!'])->assertStatus(422);
    }

    // -------------------------------------------------------------- create path

    public function test_booking_publishes_created_outbox_row_exactly_once_and_failed_booking_publishes_none(): void
    {
        $day = $this->day();

        $this->as($this->staff, $this->tenantA, $this->branchA1)->postJson('/app/appointments', [
            'patient_id' => $this->patient1->id, 'dentist_user_id' => $this->dentist->id,
            'appointment_day' => $day, 'scheduling_type' => 'fixed_one_hour', 'selected_slot' => '10:00:00',
        ])->assertStatus(201);

        $this->as($this->staff, $this->tenantA, $this->branchA1)->postJson('/app/appointments', [
            'patient_id' => $this->patient2->id, 'dentist_user_id' => $this->dentist->id,
            'appointment_day' => $day, 'scheduling_type' => 'fixed_one_hour', 'selected_slot' => '10:00:00',
        ])->assertStatus(409);

        $rows = DB::table('calendar_change_events')->get();
        $this->assertCount(1, $rows);
        $this->assertSame('appointment.created', $rows[0]->change_type);
        $this->assertSame(1, Appointment::withoutGlobalScopes()->where('dentist_user_id', $this->dentist->id)->where('scheduled_start_at', "{$day} 10:00:00")->count());
    }

    public function test_events_feed_exposes_revision_for_optimistic_concurrency(): void
    {
        $this->appt($this->patient1, '09');

        $json = $this->as($this->staff, $this->tenantA, $this->branchA1)
            ->getJson('/app/calendar/events?start='.$this->day().'&end='.$this->day())->json();

        $this->assertSame(1, $json[0]['extendedProps']['revision']);
    }

    public function test_prune_command_removes_expired_rows_and_records_high_water_mark(): void
    {
        $old = $this->outbox($this->tenantA, $this->branchA1);
        DB::table('calendar_change_events')->where('id', $old)->update(['created_at' => now()->subHours(48)]);
        $fresh = $this->outbox($this->tenantA, $this->branchA1);

        $this->artisan('calendar:prune-changes')->assertSuccessful();

        $this->assertSame(0, DB::table('calendar_change_events')->where('id', $old)->count());
        $this->assertSame(1, DB::table('calendar_change_events')->where('id', $fresh)->count());
        $this->assertSame($old, (int) Cache::get('calendar_sse.pruned_through'));
    }

    public function test_calendar_sse_probe_returns_204_and_releases_slots(): void
    {
        config(['calendar_sse.max_streams_per_user' => 1]);

        for ($i = 0; $i < 3; $i++) {
            $this->as($this->staff, $this->tenantA, $this->branchA1)
                ->withHeaders(['X-SSE-Probe' => '1'])
                ->get('/app/calendar/stream')
                ->assertStatus(204);
        }

        // Subsequent actual stream must still acquire a slot cleanly (probe did not leak slots).
        [$res, $body] = $this->streamBody($this->staff, $this->tenantA, $this->branchA1);
        $res->assertStatus(200);
        $this->assertStringContainsString('event: calendar.ready', $body);
    }
}
