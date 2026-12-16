<?php

namespace Tests\Unit\Appointment;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AppointmentTokenServiceRescheduleTest extends TestCase
{
    use RefreshDatabase;

    public function test_calculate_expiry_parses_wall_clock_in_branch_timezone(): void
    {
        $tenant = Tenant::create([
            'name' => 'Manila Clinic',
            'slug' => 'manila-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Makati',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $appointment = new Appointment([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'appointment_day' => '2026-12-20',
            'scheduled_start_at' => '2026-12-20 13:00:00',
            'scheduled_end_at' => '2026-12-20 14:00:00',
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'confirmed',
        ]);
        $appointment->setRelation('tenant', $tenant);
        $appointment->setRelation('branch', $branch);

        $service = app(AppointmentTokenService::class);
        // 09:00 Asia/Manila == 01:00 UTC; 13:00 Asia/Manila == 05:00 UTC
        $nowUtc = CarbonImmutable::parse('2026-12-20 01:00:00', 'UTC');
        $expiry = $service->calculateExpiry($appointment, $nowUtc, AppointmentTokenService::TOKEN_TYPE_CONFIRM);

        $this->assertSame('2026-12-20 05:00:00', $expiry->setTimezone('UTC')->toDateTimeString());
    }

    public function test_reschedule_token_respects_configured_max_days_and_cutoff_minutes(): void
    {
        config([
            'appointments.reschedule_token_max_days' => 14,
            'appointments.reschedule_cutoff_minutes' => 120,
        ]);

        $tenant = Tenant::create([
            'name' => 'Cutoff Clinic',
            'slug' => 'cutoff-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'BGC',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'min_advance_booking_minutes' => 60,
        ]);

        $farAppointment = new Appointment([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'appointment_day' => '2027-02-01',
            'scheduled_start_at' => '2027-02-01 10:00:00',
            'scheduled_end_at' => '2027-02-01 11:00:00',
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'confirmed',
        ]);
        $farAppointment->setRelation('tenant', $tenant);
        $farAppointment->setRelation('branch', $branch);

        $nowManila = CarbonImmutable::parse('2027-01-01 09:00:00', 'Asia/Manila');
        $service = app(AppointmentTokenService::class);
        $farExpiry = $service->calculateExpiry($farAppointment, $nowManila, AppointmentTokenService::TOKEN_TYPE_RESCHEDULE);
        $this->assertSame('2027-01-15 09:00:00', $farExpiry->setTimezone('Asia/Manila')->toDateTimeString());

        $nearAppointment = new Appointment([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'appointment_day' => '2027-01-02',
            'scheduled_start_at' => '2027-01-02 10:00:00',
            'scheduled_end_at' => '2027-01-02 11:00:00',
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'confirmed',
        ]);
        $nearAppointment->setRelation('tenant', $tenant);
        $nearAppointment->setRelation('branch', $branch);

        $nearExpiry = $service->calculateExpiry($nearAppointment, $nowManila, AppointmentTokenService::TOKEN_TYPE_RESCHEDULE);
        // 10:00 minus 120 minutes cutoff == 08:00 Asia/Manila
        $this->assertSame('2027-01-02 08:00:00', $nearExpiry->setTimezone('Asia/Manila')->toDateTimeString());
    }

    public function test_reschedule_token_hash_validation_is_read_only_and_rejects_disallowed_states(): void
    {
        $tenant = Tenant::create([
            'name' => 'ReadOnly Clinic',
            'slug' => 'ro-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: $tenant->slug,
            tenantName: $tenant->name,
            status: 'active',
            userId: 0,
            role: 'system',
        ));
        try {
            $branch = Branch::create([
                'tenant_id' => $tenant->id,
                'name' => 'Ortigas',
                'slug' => 'ort-'.uniqid(),
                'status' => 'active',
                'timezone' => 'Asia/Manila',
            ]);
            $doctor = User::create([
                'first_name' => 'Dr. Elena',
                'last_name' => 'Garcia',
                'email' => 'elena.'.uniqid().'@dentra.local',
                'password' => bcrypt('Secret123!'),
                'role' => 'doctor',
                'status' => 'active',
            ]);
            $crypto = app(PatientCryptoService::class);
            $emailEnc = $crypto->encryptEmail('paolo@example.local');
            $phoneEnc = $crypto->encryptPhone('09171234567');
            $patient = Patient::create([
                'tenant_id' => $tenant->id,
                'chart_number' => 'CHR-'.rand(10000, 99999),
                'first_name' => 'Paolo',
                'last_name' => 'Mendoza',
                'email_ciphertext' => $emailEnc['ciphertext'],
                'email_lookup_hmac' => $emailEnc['hmac'],
                'phone_ciphertext' => $phoneEnc['ciphertext'],
                'phone_lookup_hmac' => $phoneEnc['hmac'],
                'status' => 'active',
            ]);

            $day = CarbonImmutable::now('Asia/Manila')->addDays(3)->toDateString();
            $appointment = Appointment::create([
                'tenant_id' => $tenant->id,
                'branch_id' => $branch->id,
                'patient_id' => $patient->id,
                'dentist_user_id' => $doctor->id,
                'scheduling_type' => 'fixed_one_hour',
                'appointment_day' => $day,
                'scheduled_start_at' => "{$day} 10:00:00",
                'scheduled_end_at' => "{$day} 11:00:00",
                'status' => 'confirmed',
                'revision' => 1,
                'booked_by_user_id' => $doctor->id,
            ]);

            $service = app(AppointmentTokenService::class);
            $issued = $service->createRescheduleToken($appointment, $doctor->id);

            $tokenRow = AppointmentToken::findOrFail($issued['token_id']);
            $this->assertSame(hash('sha256', $issued['raw_token']), $tokenRow->token_hash);
            $this->assertSame(AppointmentTokenService::TOKEN_TYPE_RESCHEDULE, $tokenRow->token_type);

            // Multiple read-only validations do not mutate used_at or revoked_at
            $v1 = $service->validateRescheduleToken($issued['raw_token']);
            $v2 = $service->validateRescheduleToken($issued['raw_token']);
            $this->assertTrue($v1['valid']);
            $this->assertTrue($v2['valid']);
            $tokenRow->refresh();
            $this->assertNull($tokenRow->used_at);
            $this->assertNull($tokenRow->revoked_at);

            // Disallow checked_in status
            $appointment->update(['status' => 'checked_in']);
            $blocked = $service->validateRescheduleToken($issued['raw_token']);
            $this->assertFalse($blocked['valid']);
            $this->assertSame(422, $blocked['status_code']);
            $this->assertSame('APPOINTMENT_INVALID_STATE', $blocked['error']);
        } finally {
            TenantContext::clear();
        }
    }
}
