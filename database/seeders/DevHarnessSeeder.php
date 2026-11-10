<?php

namespace Database\Seeders;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class DevHarnessSeeder extends Seeder
{
    /**
     * Run the multi-tenant synthetic staging seed harness.
     * Guaranteed safe, idempotent, and non-destructive.
     */
    public function run(): void
    {
        $crypto = app(PatientCryptoService::class);
        $hashedPassword = Hash::make('DentraStaging2026!');

        // ---------------------------------------------------------------------
        // 1. Tenant A: Dentra Manila Dental Center
        // ---------------------------------------------------------------------
        $tenantA = Tenant::firstOrCreate(
            ['slug' => 'dentra-manila'],
            [
                'name' => 'Dentra Manila Dental Center',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
            ]
        );

        $branchA1 = Branch::withoutGlobalScopes()->firstOrCreate(
            ['tenant_id' => $tenantA->id, 'slug' => 'makati-main'],
            [
                'name' => 'Makati Flagship Branch',
                'status' => 'active',
                'address' => 'Ayala Ave, Makati City',
                'phone' => '+63288123456',
            ]
        );

        $branchA2 = Branch::withoutGlobalScopes()->firstOrCreate(
            ['tenant_id' => $tenantA->id, 'slug' => 'bgc-main'],
            [
                'name' => 'BGC Taguig Branch',
                'status' => 'active',
                'address' => 'High Street, BGC, Taguig City',
                'phone' => '+63288987654',
            ]
        );

        // ---------------------------------------------------------------------
        // 2. Tenant B: Smile Studio Cebu (for tenant isolation testing)
        // ---------------------------------------------------------------------
        $tenantB = Tenant::firstOrCreate(
            ['slug' => 'smile-cebu'],
            [
                'name' => 'Smile Studio Cebu',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
            ]
        );

        $branchB1 = Branch::withoutGlobalScopes()->firstOrCreate(
            ['tenant_id' => $tenantB->id, 'slug' => 'cebu-it-park'],
            [
                'name' => 'Cebu IT Park Clinic',
                'status' => 'active',
                'address' => 'IT Park, Lahug, Cebu City',
                'phone' => '+63322345678',
            ]
        );

        // ---------------------------------------------------------------------
        // 3. Synthetic Users — Tenant A
        // ---------------------------------------------------------------------
        $adminA = $this->createOrGetUser(
            'Roberto', 'Carlos', 'admin@dentra-manila.test', 'admin', $hashedPassword,
            $tenantA, $branchA1
        );

        // Establish Tenant & Branch Context for Tenant A operations
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenantA->id,
            tenantSlug: (string) $tenantA->slug,
            tenantName: (string) $tenantA->name,
            status: (string) $tenantA->status,
            userId: (int) $adminA->id,
            role: 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenantA
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branchA1->id,
            tenantId: (int) $tenantA->id,
            branchName: (string) $branchA1->name,
            status: (string) $branchA1->status,
            userId: (int) $adminA->id,
            role: 'branch_admin',
            isOrgAdminBypass: true,
            branch: $branchA1
        ));

        $staffA = $this->createOrGetUser(
            'Anna', 'Reyes', 'staff@dentra-manila.test', 'staff', $hashedPassword,
            $tenantA, $branchA1
        );

        $doctorSantos = $this->createOrGetUser(
            'Maria', 'Santos', 'dr.santos@dentra-manila.test', 'doctor', $hashedPassword,
            $tenantA, $branchA1
        );

        $doctorReyes = $this->createOrGetUser(
            'Juan', 'Reyes', 'dr.reyes@dentra-manila.test', 'doctor', $hashedPassword,
            $tenantA, $branchA1
        );

        // Assign Dr. Santos to Branch A2 as secondary
        BranchMembership::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA2->id,
            'user_id' => $doctorSantos->id,
        ], ['role' => 'doctor', 'status' => 'active']);

        // Dentist Profiles & Schedules
        $profileSantos = DentistProfile::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'user_id' => $doctorSantos->id,
        ], [
            'license_number' => 'D-10294',
            'specialization' => 'General Dentistry & Orthodontics',
            'verification_status' => 'unverified',
            'can_prescribe' => true,
            'can_supervise' => true,
            'status' => 'active',
        ]);

        if ($profileSantos->verification_status !== 'verified') {
            $profileSantos->verify($adminA);
        }

        DentistSchedule::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'dentist_user_id' => $doctorSantos->id,
            'branch_id' => $branchA1->id,
        ], [
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]);

        $profileReyes = DentistProfile::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'user_id' => $doctorReyes->id,
        ], [
            'license_number' => 'D-20481',
            'specialization' => 'Endodontics & Oral Surgery',
            'verification_status' => 'unverified',
            'can_prescribe' => true,
            'can_supervise' => false,
            'status' => 'active',
        ]);

        if ($profileReyes->verification_status !== 'verified') {
            $profileReyes->verify($adminA);
        }

        DentistSchedule::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'dentist_user_id' => $doctorReyes->id,
            'branch_id' => $branchA1->id,
        ], [
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => false,
            'sun_working' => false,
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]);

        // ---------------------------------------------------------------------
        // 4. Synthetic Users — Tenant B
        // ---------------------------------------------------------------------
        $this->createOrGetUser(
            'Paul', 'Tan', 'admin@smile-cebu.test', 'admin', $hashedPassword,
            $tenantB, $branchB1
        );

        $this->createOrGetUser(
            'Maria', 'Staff', 'staff@smile-cebu.test', 'staff', $hashedPassword,
            $tenantB, $branchB1
        );

        // ---------------------------------------------------------------------
        // 5. Seed Procedure Templates for All Tenants
        // ---------------------------------------------------------------------
        $this->call(ProcedureTemplateSeeder::class);

        // ---------------------------------------------------------------------
        // 6. Clinic Packages Catalog — Tenant A
        // ---------------------------------------------------------------------
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenantA->id,
            tenantSlug: (string) $tenantA->slug,
            tenantName: (string) $tenantA->name,
            status: (string) $tenantA->status,
            userId: (int) $adminA->id,
            role: 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenantA
        ));

        ClinicPackage::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'package_name' => 'Comprehensive Orthodontics (Braces)',
        ], [
            'payment_type' => 'Installment',
            'discount_percent' => 0.00,
            'contract_amount' => 45000.00,
            'status' => 'ACTIVE',
            'created_by' => $adminA->id,
        ]);

        ClinicPackage::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'package_name' => 'Full Mouth Oral Prophylaxis & Bleaching',
        ], [
            'payment_type' => 'Full Payment',
            'discount_percent' => 10.00,
            'contract_amount' => 8500.00,
            'status' => 'ACTIVE',
            'created_by' => $adminA->id,
        ]);

        ClinicPackage::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'package_name' => 'Premium Dental Implant System',
        ], [
            'payment_type' => 'Installment',
            'discount_percent' => 5.00,
            'contract_amount' => 65000.00,
            'status' => 'ACTIVE',
            'created_by' => $adminA->id,
        ]);

        // ---------------------------------------------------------------------
        // 7. Synthetic Patients — Tenant A
        // ---------------------------------------------------------------------
        $patient1 = $this->createOrGetPatient(
            $tenantA, $branchA1, $crypto,
            'Juan', 'Cruz', '1988-04-12', 'male', 'LDC-0001',
            '+639171234567', 'juan.cruz.synthetic@example.com'
        );

        $patient2 = $this->createOrGetPatient(
            $tenantA, $branchA1, $crypto,
            'Maria', 'Dela Cruz', '1992-09-21', 'female', 'LDC-0002',
            '+639189876543', 'maria.delacruz.synthetic@example.com'
        );

        $patient3 = $this->createOrGetPatient(
            $tenantA, $branchA1, $crypto,
            'Gabriel', 'Santos', '2001-11-05', 'male', 'LDC-0003',
            '+639201112233', 'gabriel.santos.synthetic@example.com'
        );

        // ---------------------------------------------------------------------
        // 8. Synthetic Operational Encounters / Queue for Demonstration
        // ---------------------------------------------------------------------
        $today = Carbon::today('Asia/Manila');

        // Confirmed Appointment for Patient 1 with Dr. Santos today at 10:00 AM
        $aptStart = $today->copy()->setTime(10, 0, 0);
        $aptEnd = $today->copy()->setTime(11, 0, 0);

        Appointment::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'patient_id' => $patient1->id,
            'appointment_day' => $today->toDateString(),
            'scheduled_start_at' => $aptStart,
        ], [
            'branch_id' => $branchA1->id,
            'dentist_user_id' => $doctorSantos->id,
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_end_at' => $aptEnd,
            'status' => 'confirmed',
            'notes' => 'Synthetic checkup and cleaning appointment',
            'booked_by_user_id' => $staffA->id,
        ]);

        // Walk-in ticket for Patient 2 in waiting room (TV display & reception)
        $walkInTicket = QueueTicket::withoutGlobalScopes()->withTrashed()->firstOrNew([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA1->id,
            'queue_code' => 'W-01',
        ]);
        $walkInTicket->fill([
            'queue_date' => $today->toDateString(),
            'queue_number' => 1,
            'patient_id' => $patient2->id,
            'dentist_user_id' => $doctorSantos->id,
            'scheduled_dentist_user_id' => $doctorSantos->id,
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'status' => 'waiting',
            'checked_in_by_user_id' => $staffA->id,
            'check_in_time' => now(),
            'notes' => 'Synthetic walk-in patient in waiting room',
            'deleted_at' => null,
        ]);
        $walkInTicket->save();

        // In-Chair Visit for Patient 3 with Dr. Santos (demonstrating DCC active chair session)
        $visit3 = PatientVisit::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'patient_id' => $patient3->id,
            'status' => 'open',
        ], [
            'branch_id' => $branchA1->id,
            'doctor_id' => $doctorSantos->id,
            'treating_doctor_id' => $doctorSantos->id,
            'visit_type' => 'consultation',
            'started_at' => now()->subMinutes(20),
            'chief_complaint' => 'Routine dental prophylaxis and checkup',
            'notes' => 'Synthetic ongoing clinical encounter',
        ]);

        DentistChairSession::firstOrCreate([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA1->id,
            'dentist_user_id' => $doctorSantos->id,
            'chair_number' => 1,
        ], [
            'status' => 'occupied',
            'patient_id' => $patient3->id,
            'visit_id' => $visit3->id,
            'occupied_at' => now()->subMinutes(20),
        ]);
    }

    private function createOrGetUser(
        string $firstName,
        string $lastName,
        string $email,
        string $role,
        string $hashedPassword,
        Tenant $tenant,
        Branch $branch
    ): User {
        $user = User::findByEmail($email);
        if (! $user) {
            $user = new User([
                'first_name' => $firstName,
                'last_name' => $lastName,
                'role' => $role === 'admin' ? 'admin' : ($role === 'doctor' ? 'doctor' : 'staff'),
                'status' => 'active',
            ]);
            $user->setEmailAddress($email);
            $user->setRawHashedPassword($hashedPassword);
            $user->save();
        }

        TenantMembership::firstOrCreate([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
        ], [
            'role' => $role,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $branchRole = ($role === 'admin' || $role === 'org_owner') ? 'branch_admin' : ($role === 'doctor' ? 'doctor' : 'staff');

        BranchMembership::firstOrCreate([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
        ], [
            'role' => $branchRole,
            'status' => 'active',
        ]);

        return $user;
    }

    private function createOrGetPatient(
        Tenant $tenant,
        Branch $branch,
        PatientCryptoService $crypto,
        string $firstName,
        string $lastName,
        string $dob,
        string $gender,
        string $chartNumber,
        string $phone,
        string $email
    ): Patient {
        $emailEnc = $crypto->encryptEmail($email);
        $phoneEnc = $crypto->encryptPhone($phone);

        $patient = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)
            ->where('chart_number', $chartNumber)
            ->first();

        if (! $patient) {
            $patient = Patient::create([
                'tenant_id' => $tenant->id,
                'first_name' => $firstName,
                'last_name' => $lastName,
                'dob' => $dob,
                'gender' => $gender,
                'chart_number' => $chartNumber,
                'phone_ciphertext' => $phoneEnc['ciphertext'],
                'phone_lookup_hmac' => $phoneEnc['hmac'],
                'email_ciphertext' => $emailEnc['ciphertext'],
                'email_lookup_hmac' => $emailEnc['hmac'],
                'status' => 'active',
            ]);

            PatientBranchAssignment::create([
                'tenant_id' => $tenant->id,
                'patient_id' => $patient->id,
                'branch_id' => $branch->id,
                'assignment_type' => 'primary',
                'assigned_at' => now(),
            ]);
        }

        return $patient;
    }
}
