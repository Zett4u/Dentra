<?php

namespace App\Console\Commands;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\ClinicalNote;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\ExternalIdentity;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\QueueTicketCounter;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class SeedThreeClinicStagingCommand extends Command
{
    protected $signature = 'dentra:seed-three-clinics
                            {--dry-run : Output detailed mutation manifest without executing writes}
                            {--apply : Apply the validated staging seed mutations}
                            {--scenario=all : Target scenario: QA-CLINIC-A, QA-CLINIC-B, QA-CLINIC-C, or all}';

    protected $description = 'Safely and idempotently seed the 3 authoritative Central QA staging clinics (Clinic A, B, C)';

    public const QA_BATCH_TAG = '20261106_three_clinic_staging';

    private PatientCryptoService $crypto;
    private string $defaultPasswordHash;

    public function handle(PatientCryptoService $crypto): int
    {
        $this->crypto = $crypto;
        $this->defaultPasswordHash = Hash::make('DentraStaging2026!QA');

        $isDryRun = (bool) $this->option('dry-run');
        $isApply = (bool) $this->option('apply');
        $scenario = (string) $this->option('scenario');
        $env = config('app.env');

        if ($env === 'production') {
            $this->error('CRITICAL REJECTION: Cannot seed QA clinics into PRODUCTION environment!');
            return Command::FAILURE;
        }

        if (! $isDryRun && ! $isApply) {
            $this->warn('Please specify either --dry-run to preview mutations or --apply to execute.');
            return Command::INVALID;
        }

        $this->info('========================================================================');
        $this->info('WS1 DENTRA V2 — THREE-CLINIC AUTHORITATIVE STAGING SEEDER');
        $this->info('========================================================================');
        $this->info("Environment : {$env}");
        $this->info('Database    : ' . config('database.connections.mysql.database'));
        $this->info('Mode        : ' . ($isDryRun ? 'DRY-RUN (Zero Writes / Simulation)' : 'APPLY (Live Transactional Execution)'));
        $this->info("Scenario    : {$scenario}");
        $this->info('Philippine Date: ' . Carbon::now('Asia/Manila')->toDateString());
        $this->info('------------------------------------------------------------------------');

        $manifest = $this->buildManifest($scenario);

        if ($isDryRun) {
            $this->renderManifestTable($manifest);
            $this->info('Dry-run complete. Zero records were modified in the database.');
            return Command::SUCCESS;
        }

        // Execute live seed inside atomic transaction
        return DB::transaction(function () use ($scenario, $manifest) {
            $this->applySeed($scenario);
            $this->info('------------------------------------------------------------------------');
            $this->info('SUCCESS: All authoritative three-clinic staging records successfully applied.');
            $this->info('========================================================================');
            return Command::SUCCESS;
        });
    }

    private function getClinicContracts(): array
    {
        return [
            'QA-CLINIC-A' => [
                'org_uuid' => 'f71680b9-fa6a-4781-8261-25961b332203',
                'name' => 'DENTRA QA Clinic A',
                'slug' => 'dentra-qa-clinic-a',
                'plan_code' => 'clinic-pro',
                'sub_uuid' => 'e0ed192c-d4c1-41ec-a185-f08098eb9264',
                'status' => 'active',
                'sub_status' => SubscriptionState::ACTIVE,
                'entitlements' => ['appointments', 'clinic_billing', 'emr', 'patients'],
                'branch_name' => 'DENTRA QA Clinic A - Makati Flagship',
                'branch_slug' => 'dentra-qa-clinic-a-main',
                'personas' => [
                    'owner' => [
                        'central_uuid' => '6ba2ba93-3af9-4bc6-9f77-aa4753d5f1a0',
                        'email' => 'qa.owner.clinica@qa.staging.xoftwarex.com',
                        'first_name' => 'Dr. Andres',
                        'last_name' => 'Santos',
                        'role' => 'admin',
                        'staff_category' => 'admin',
                    ],
                    'admin' => [
                        'central_uuid' => '300065e0-4d3f-470f-8fce-c11701f5bf58',
                        'email' => 'qa.admin.clinica@qa.staging.xoftwarex.com',
                        'first_name' => 'Clara',
                        'last_name' => 'Admin A',
                        'role' => 'admin',
                        'staff_category' => 'admin',
                    ],
                    'doctor' => [
                        'central_uuid' => 'a0edb6f4-6b57-4a3a-be01-51f09c3ab66d',
                        'email' => 'qa.doctor.clinica@qa.staging.xoftwarex.com',
                        'first_name' => 'Dr. Jose',
                        'last_name' => 'Rizal A',
                        'role' => 'doctor',
                        'staff_category' => 'doctor',
                        'license' => 'PRC-0018961',
                    ],
                    'staff' => [
                        'central_uuid' => 'b41dfb91-bfd0-4617-aa08-deb743fa1121',
                        'email' => 'qa.staff.clinica@qa.staging.xoftwarex.com',
                        'first_name' => 'Diego',
                        'last_name' => 'Silang Staff A',
                        'role' => 'staff',
                        'staff_category' => 'receptionist',
                    ],
                ],
            ],
            'QA-CLINIC-B' => [
                'org_uuid' => '15fba33b-edc5-4112-b139-944f19005790',
                'name' => 'DENTRA QA Clinic B',
                'slug' => 'dentra-qa-clinic-b',
                'plan_code' => 'clinic-pro',
                'sub_uuid' => '1fe10ba8-b3bd-41b6-b40a-400ebe05e10e',
                'status' => 'active',
                'sub_status' => SubscriptionState::EXPIRED,
                'entitlements' => [],
                'branch_name' => 'DENTRA QA Clinic B - BGC Center',
                'branch_slug' => 'dentra-qa-clinic-b-main',
                'personas' => [
                    'owner' => [
                        'central_uuid' => '19b0e159-114f-443e-9ffe-9644f10de0ef',
                        'email' => 'qa.owner.clinicb@qa.staging.xoftwarex.com',
                        'first_name' => 'Dr. Victoria',
                        'last_name' => 'Reyes',
                        'role' => 'admin',
                        'staff_category' => 'admin',
                    ],
                    'admin' => [
                        'central_uuid' => 'e85f4e8a-df19-48f5-b3d1-0208aac0e24a',
                        'email' => 'qa.admin.clinicb@qa.staging.xoftwarex.com',
                        'first_name' => 'Trinidad',
                        'last_name' => 'Tecson Admin B',
                        'role' => 'admin',
                        'staff_category' => 'admin',
                    ],
                    'doctor' => [
                        'central_uuid' => '3879cd67-a759-44a2-aa39-048c1ced313d',
                        'email' => 'qa.doctor.clinicb@qa.staging.xoftwarex.com',
                        'first_name' => 'Dr. Apolinario',
                        'last_name' => 'Mabini B',
                        'role' => 'doctor',
                        'staff_category' => 'doctor',
                        'license' => 'PRC-0018962',
                    ],
                    'staff' => [
                        'central_uuid' => '2a8caa66-198e-4020-a7b3-b16ef4e47740',
                        'email' => 'qa.staff.clinicb@qa.staging.xoftwarex.com',
                        'first_name' => 'Gregoria',
                        'last_name' => 'De Jesus Staff B',
                        'role' => 'staff',
                        'staff_category' => 'receptionist',
                    ],
                ],
            ],
            'QA-CLINIC-C' => [
                'org_uuid' => '04d2d345-7ac6-42da-acc5-07ab2a599f4a',
                'name' => 'DENTRA QA Clinic C',
                'slug' => 'dentra-qa-clinic-c',
                'plan_code' => 'clinic-starter',
                'sub_uuid' => '7c2b72ff-2af7-4bb3-8d51-2afb987f71a4',
                'status' => 'active',
                'sub_status' => SubscriptionState::ACTIVE,
                'entitlements' => ['appointments', 'patients'],
                'branch_name' => 'DENTRA QA Clinic C - Cebu Express',
                'branch_slug' => 'dentra-qa-clinic-c-main',
                'personas' => [
                    'owner' => [
                        'central_uuid' => '2e8a2ca5-9278-46a8-841e-735635f8e5c5',
                        'email' => 'qa.owner.clinicc@qa.staging.xoftwarex.com',
                        'first_name' => 'Dr. Manuel',
                        'last_name' => 'Roxas',
                        'role' => 'admin',
                        'staff_category' => 'admin',
                    ],
                    'admin' => [
                        'central_uuid' => 'd8d0ddf2-f4ca-43ed-a383-fb77503eaa48',
                        'email' => 'qa.admin.clinicc@qa.staging.xoftwarex.com',
                        'first_name' => 'Pio',
                        'last_name' => 'Valenzuela Admin C',
                        'role' => 'admin',
                        'staff_category' => 'admin',
                    ],
                    'doctor' => [
                        'central_uuid' => '894d7241-7f06-44ef-8c74-0f4adbbe565a',
                        'email' => 'qa.doctor.clinicc@qa.staging.xoftwarex.com',
                        'first_name' => 'Dr. Graciano',
                        'last_name' => 'Lopez Jaena C',
                        'role' => 'doctor',
                        'staff_category' => 'doctor',
                        'license' => 'PRC-0018963',
                    ],
                    'staff' => [
                        'central_uuid' => 'fc96dd32-f21f-41fc-a42c-7e6f6839c549',
                        'email' => 'qa.staff.clinicc@qa.staging.xoftwarex.com',
                        'first_name' => 'Teresa',
                        'last_name' => 'Magbanua Staff C',
                        'role' => 'staff',
                        'staff_category' => 'receptionist',
                    ],
                ],
            ],
        ];
    }

    private function buildManifest(string $scenario): array
    {
        $contracts = $this->getClinicContracts();
        $targetContracts = ($scenario === 'all') ? $contracts : (isset($contracts[$scenario]) ? [$scenario => $contracts[$scenario]] : []);

        $manifest = [];
        foreach ($targetContracts as $key => $spec) {
            $existingTenant = Tenant::where('xoftware_org_id', $spec['org_uuid'])->first();
            $tenantId = $existingTenant?->id;

            $manifest[$key] = [
                'org_uuid' => $spec['org_uuid'],
                'clinic_name' => $spec['name'],
                'plan_code' => $spec['plan_code'],
                'sub_status' => $spec['sub_status']->value,
                'tenant_exists' => (bool) $existingTenant,
                'branches_to_seed' => 1,
                'users_to_seed' => 4,
                'patients_to_seed' => 25,
                'appointments_to_seed' => ($key === 'QA-CLINIC-A' ? 8 : ($key === 'QA-CLINIC-B' ? 5 : 6)),
                'queue_tickets_to_seed' => ($key === 'QA-CLINIC-A' ? 6 : 0),
                'visits_to_seed' => ($key === 'QA-CLINIC-A' ? 3 : ($key === 'QA-CLINIC-B' ? 4 : 0)),
                'clinical_notes_to_seed' => ($key === 'QA-CLINIC-A' ? 3 : ($key === 'QA-CLINIC-B' ? 4 : 0)),
                'tooth_records_to_seed' => ($key === 'QA-CLINIC-A' ? 6 : ($key === 'QA-CLINIC-B' ? 8 : 0)),
                'invoices_to_seed' => ($key === 'QA-CLINIC-A' ? 3 : ($key === 'QA-CLINIC-B' ? 4 : 0)),
                'payments_to_seed' => ($key === 'QA-CLINIC-A' ? 3 : ($key === 'QA-CLINIC-B' ? 4 : 0)),
            ];
        }

        return $manifest;
    }

    private function renderManifestTable(array $manifest): void
    {
        $headers = ['Scenario', 'Organization UUID', 'Clinic Name', 'Plan', 'Sub Status', 'Patients', 'Appointments', 'Queue', 'Encounters', 'Invoices'];
        $rows = [];
        foreach ($manifest as $key => $m) {
            $rows[] = [
                $key,
                $m['org_uuid'],
                $m['clinic_name'],
                $m['plan_code'],
                $m['sub_status'],
                $m['patients_to_seed'],
                $m['appointments_to_seed'],
                $m['queue_tickets_to_seed'],
                $m['visits_to_seed'],
                $m['invoices_to_seed'],
            ];
        }

        $this->table($headers, $rows);
    }

    private function applySeed(string $scenario): void
    {
        $contracts = $this->getClinicContracts();
        $targetContracts = ($scenario === 'all') ? $contracts : (isset($contracts[$scenario]) ? [$scenario => $contracts[$scenario]] : []);

        foreach ($targetContracts as $key => $spec) {
            $this->info("Seeding {$key}: {$spec['name']} ({$spec['org_uuid']})...");
            $this->seedSingleClinic($key, $spec);
        }
    }

    private function seedSingleClinic(string $key, array $spec): void
    {
        TenantContext::clear();
        BranchContext::clear();

        // 1. Tenant
        $tenant = Tenant::updateOrCreate(
            ['xoftware_org_id' => $spec['org_uuid']],
            [
                'name' => $spec['name'],
                'slug' => $spec['slug'],
                'status' => $spec['status'],
                'operations_mode' => 'team_based',
                'reply_to_email' => 'info@xoftwarex.com',
                'reply_to_verified' => true,
            ]
        );

        $this->setScopedContext($tenant);

        // 2. Branch
        $branch = Branch::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $tenant->id, 'slug' => $spec['branch_slug']],
            [
                'name' => $spec['branch_name'],
                'status' => 'active',
                'operations_mode' => 'inherited',
                'reply_to_email' => 'info@xoftwarex.com',
                'reply_to_verified' => true,
            ]
        );

        // 3. Subscription
        $nowManila = Carbon::now('Asia/Manila');
        $expiresAt = ($key === 'QA-CLINIC-B')
            ? Carbon::parse('2026-10-17 12:03:47', 'Asia/Manila')
            : $nowManila->copy()->addDays(15);
        $graceEndsAt = ($key === 'QA-CLINIC-B')
            ? Carbon::parse('2026-10-31 12:03:47', 'Asia/Manila')
            : null;

        TenantSubscription::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $tenant->id],
            [
                'plan_code' => $spec['plan_code'],
                'status' => $spec['sub_status'],
                'effective_from' => $nowManila->copy()->subDays(30),
                'expires_at' => $expiresAt,
                'grace_period_ends_at' => $graceEndsAt,
                'entitlements' => $spec['entitlements'],
                'last_synced_at' => $nowManila,
                'subscription_version' => 1,
                'external_subscription_id' => $spec['sub_uuid'],
            ]
        );

        // 4. Personas (Users, ExternalIdentity, Memberships, DentistProfile)
        $users = [];
        foreach ($spec['personas'] as $roleKey => $p) {
            $user = User::findByEmail($p['email']);
            if (! $user) {
                $user = new User([
                    'first_name' => $p['first_name'],
                    'last_name' => $p['last_name'],
                    'role' => $p['role'],
                    'status' => 'active',
                    'password' => $this->defaultPasswordHash,
                ]);
                $user->setEmailAddress($p['email']);
                $user->save();
            } else {
                $user->update([
                    'first_name' => $p['first_name'],
                    'last_name' => $p['last_name'],
                    'role' => $p['role'],
                    'status' => 'active',
                ]);
            }

            // External Identity (Bound to Central subject usr_<uuid>)
            $usrSubject = 'usr_' . ltrim($p['central_uuid'], 'usr_');
            ExternalIdentity::updateOrCreate(
                ['issuer' => 'xoftware_x', 'subject' => $usrSubject],
                ['user_id' => $user->id, 'linked_at' => now()]
            );

            // Tenant Membership
            TenantMembership::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'user_id' => $user->id],
                [
                    'role' => $p['role'],
                    'staff_category' => $p['staff_category'],
                    'primary_branch_id' => $branch->id,
                    'status' => 'active',
                    'joined_at' => now()->subDays(30),
                ]
            );

            // Branch Membership
            BranchMembership::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $user->id],
                [
                    'role' => in_array($p['role'], ['admin', 'org_owner'], true) ? 'branch_admin' : $p['role'],
                    'status' => 'active',
                ]
            );

            // Dentist Profile & Schedule if doctor
            if ($roleKey === 'doctor') {
                $profile = DentistProfile::withoutGlobalScopes()->updateOrCreate(
                    ['tenant_id' => $tenant->id, 'user_id' => $user->id],
                    [
                        'license_number' => $p['license'],
                        'verification_status' => 'verified',
                        'specialization' => 'General Clinical Dentistry & Prosthodontics',
                        'primary_branch_id' => $branch->id,
                        'chair_assignment' => 'Chair 1',
                        'can_prescribe' => true,
                        'can_supervise' => true,
                        'can_collect_payments' => true,
                        'status' => 'active',
                        'queue_status' => 'available',
                        'verified_at' => now()->subDays(60),
                        'verified_by_user_id' => $users['owner']->id ?? $user->id,
                    ]
                );

                DentistSchedule::withoutGlobalScopes()->updateOrCreate(
                    ['tenant_id' => $tenant->id, 'dentist_user_id' => $user->id, 'branch_id' => $branch->id],
                    [
                        'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '22:00:00',
                        'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '22:00:00',
                        'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '22:00:00',
                        'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '22:00:00',
                        'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '22:00:00',
                        'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '22:00:00',
                        'sun_working' => true, 'sun_start' => '09:00:00', 'sun_end' => '22:00:00',
                        'slot_duration_minutes' => 30,
                        'appointment_buffer_minutes' => 10,
                        'emergency_slots_enabled' => true,
                        'max_patients_per_day' => 20,
                    ]
                );
            }

            $users[$roleKey] = $user;
        }

        // Set context for child creation
        $this->setScopedContext($tenant, $branch, $users['admin']);

        // 5. Seed Patients
        $patients = $this->seedPatients($tenant, $branch, $key);

        // 6. Seed Specific Clinic Scenarios
        if ($key === 'QA-CLINIC-A') {
            $this->seedClinicAData($tenant, $branch, $users, $patients);
        } elseif ($key === 'QA-CLINIC-B') {
            $this->seedClinicBData($tenant, $branch, $users, $patients);
        } elseif ($key === 'QA-CLINIC-C') {
            $this->seedClinicCData($tenant, $branch, $users, $patients);
        }
    }

    private function seedPatients(Tenant $tenant, Branch $branch, string $clinicKey): array
    {
        $prefix = match ($clinicKey) {
            'QA-CLINIC-A' => 'QA-A-',
            'QA-CLINIC-B' => 'QA-B-',
            'QA-CLINIC-C' => 'QA-C-',
        };

        $patientNames = [
            ['Juan', 'Carlos', 'Dela Cruz', '1988-04-12', 'male'],
            ['Maria', 'Theresa', 'Santos', '1992-09-25', 'female'],
            ['Jose', 'Miguel', 'Bautista', '1985-01-18', 'male'],
            ['Ana', 'Patricia', 'Reyes', '1995-11-03', 'female'],
            ['Mark', 'Anthony', 'Gonzales', '1990-07-22', 'male'],
            ['Catherine', 'Mae', 'Aquino', '1993-03-30', 'female'],
            ['Christian', 'Paul', 'Villanueva', '1987-12-14', 'male'],
            ['Princess', 'Joy', 'Ramos', '1998-05-19', 'female'],
            ['Gabriel', 'Luis', 'Mendoza', '1991-08-08', 'male'],
            ['Stephanie', 'Anne', 'Castillo', '1994-02-15', 'female'],
            ['Angelo', 'Rafael', 'Flores', '1989-10-27', 'male'],
            ['Bea', 'Alonzo', 'Garcia', '1996-06-05', 'female'],
            ['Daniel', 'John', 'Torres', '1986-04-01', 'male'],
            ['Kathryn', 'Rose', 'Bernardo', '1997-09-11', 'female'],
            ['Jerome', 'Alexander', 'Tan', '1993-12-29', 'male'],
            ['Kylie', 'Nicole', 'Vergara', '1995-03-14', 'female'],
            ['Joshua', 'David', 'Lim', '1992-07-07', 'male'],
            ['Julia', 'Francesca', 'Barretto', '1999-08-20', 'female'],
            ['Enrique', 'Gil', 'Salvador', '1990-11-23', 'male'],
            ['Liza', 'Hope', 'Soberano', '1998-01-04', 'female'],
            ['Alden', 'Richard', 'Faulkerson', '1991-05-16', 'male'],
            ['Maine', 'Celeste', 'Mendoza', '1995-04-03', 'female'],
            ['Paulo', 'Sebastian', 'Avelino', '1988-08-31', 'male'],
            ['Janine', 'Marie', 'Gutierrez', '1992-10-02', 'female'],
            ['Dingdong', 'Jose', 'Dantes', '1984-06-17', 'male'],
        ];

        $patients = [];
        foreach ($patientNames as $idx => $p) {
            $num = str_pad((string) ($idx + 1), 4, '0', STR_PAD_LEFT);
            $chartNumber = $prefix . $num;
            $email = strtolower("{$p[0]}.{$p[2]}.{$num}@synthetic.staging.dentra.ph");
            $phone = '0917' . str_pad((string) ($idx + 1000000), 7, '0', STR_PAD_LEFT);

            $emailEnc = $this->crypto->encryptEmail($email);
            $phoneEnc = $this->crypto->encryptPhone($phone);
            $emergEnc = $this->crypto->encryptEmergencyPhone('09189998888');

            $patient = Patient::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'chart_number' => $chartNumber],
                [
                    'first_name' => $p[0],
                    'middle_name' => $p[1],
                    'last_name' => $p[2],
                    'dob' => $p[3],
                    'gender' => $p[4],
                    'address' => 'Barangay San Antonio, Makati City, Metro Manila',
                    'email_ciphertext' => $emailEnc['ciphertext'],
                    'email_lookup_hmac' => $emailEnc['hmac'],
                    'phone_ciphertext' => $phoneEnc['ciphertext'],
                    'phone_lookup_hmac' => $phoneEnc['hmac'],
                    'emergency_contact_name' => 'Corazon ' . $p[2],
                    'emergency_contact_phone_ciphertext' => $emergEnc['ciphertext'],
                    'intake_source' => 'walk_in',
                    'status' => 'active',
                ]
            );

            PatientBranchAssignment::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'patient_id' => $patient->id, 'branch_id' => $branch->id],
                ['assignment_type' => 'primary', 'assigned_at' => now()->subDays(20)]
            );

            $patients[] = $patient;
        }

        return $patients;
    }

    private function seedClinicAData(Tenant $tenant, Branch $branch, array $users, array $patients): void
    {
        $todayStr = Carbon::now('Asia/Manila')->toDateString();
        $doctor = $users['doctor'];
        $staff = $users['staff'];

        // 8 Appointments across today: 09:30 AM to 09:30 PM (before 10:00 PM cutoff)
        $slots = [
            ['time' => '09:30:00', 'end' => '10:00:00', 'status' => 'completed', 'patient_idx' => 0, 'notes' => 'Morning Oral Prophylaxis completed.'],
            ['time' => '11:00:00', 'end' => '11:45:00', 'status' => 'completed', 'patient_idx' => 1, 'notes' => 'Tooth 18 restoration completed.'],
            ['time' => '13:30:00', 'end' => '14:00:00', 'status' => 'completed', 'patient_idx' => 2, 'notes' => 'Dental consultation & X-Ray inspection.'],
            ['time' => '15:00:00', 'end' => '15:45:00', 'status' => 'completed', 'patient_idx' => 3, 'notes' => 'Tooth restoration completed.'],
            ['time' => '16:30:00', 'end' => '17:00:00', 'status' => 'completed', 'patient_idx' => 4, 'notes' => 'Consultation completed.'],
            ['time' => '18:00:00', 'end' => '18:45:00', 'status' => 'completed', 'patient_idx' => 5, 'notes' => 'Evening follow-up checkup completed.'],
            ['time' => '19:30:00', 'end' => '20:15:00', 'status' => 'completed', 'patient_idx' => 6, 'notes' => 'Scheduled regular adjustment completed.'],
            ['time' => '21:00:00', 'end' => '21:45:00', 'status' => 'seated', 'patient_idx' => 7, 'notes' => 'Currently in Chair 1 for evening checkup before 10:00 PM.'],
        ];

        $appointments = [];
        foreach ($slots as $idx => $s) {
            $patient = $patients[$s['patient_idx']];
            $app = Appointment::withoutGlobalScopes()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'patient_id' => $patient->id,
                    'scheduled_start_at' => Carbon::parse("{$todayStr} {$s['time']}", 'Asia/Manila'),
                ],
                [
                    'branch_id' => $branch->id,
                    'dentist_user_id' => $doctor->id,
                    'scheduling_type' => 'fixed_one_hour',
                    'appointment_day' => $todayStr,
                    'scheduled_end_at' => Carbon::parse("{$todayStr} {$s['end']}", 'Asia/Manila'),
                    'status' => $s['status'],
                    'revision' => 1,
                    'notes' => $s['notes'],
                    'booked_by_user_id' => $staff->id,
                ]
            );
            $appointments[] = $app;
        }

        // Live Queue Tickets for Clinic A:
        // A001: Done (patient 0)
        // A002: Done (patient 1)
        // A003: Done (patient 2)
        // A004: Done (patient 5)
        // A005: Current (patient 7, seated for 21:00 slot)
        // A006: Waiting (patient 9, walk-in waiting in lobby)
        $queueDefs = [
            ['num' => 'A001', 'status' => 'done', 'patient' => $patients[0], 'app' => $appointments[0], 'is_walk_in' => false, 'time' => '09:15:00'],
            ['num' => 'A002', 'status' => 'done', 'patient' => $patients[1], 'app' => $appointments[1], 'is_walk_in' => false, 'time' => '10:45:00'],
            ['num' => 'A003', 'status' => 'done', 'patient' => $patients[2], 'app' => $appointments[2], 'is_walk_in' => false, 'time' => '13:15:00'],
            ['num' => 'A004', 'status' => 'done', 'patient' => $patients[5], 'app' => $appointments[5], 'is_walk_in' => false, 'time' => '17:45:00'],
            ['num' => 'A005', 'status' => 'current', 'patient' => $patients[7], 'app' => $appointments[7], 'is_walk_in' => false, 'time' => '20:50:00'],
            ['num' => 'A006', 'status' => 'waiting', 'patient' => $patients[9], 'app' => null, 'is_walk_in' => true, 'time' => '21:00:00'],
        ];

        foreach ($queueDefs as $q) {
            QueueTicket::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'queue_date' => $todayStr, 'queue_code' => $q['num']],
                [
                    'dentist_user_id' => $doctor->id,
                    'scheduled_dentist_user_id' => $doctor->id,
                    'patient_id' => $q['patient']->id,
                    'appointment_id' => $q['app']?->id,
                    'queue_number' => (int) substr($q['num'], 1),
                    'status' => $q['status'],
                    'queue_type' => $q['is_walk_in'] ? 'walk_in' : 'fixed_one_hour',
                    'is_walk_in' => $q['is_walk_in'],
                    'checked_in_by_user_id' => $staff->id,
                    'check_in_time' => Carbon::parse("{$todayStr} {$q['time']}", 'Asia/Manila'),
                    'started_at' => in_array($q['status'], ['current', 'done'], true) ? Carbon::parse("{$todayStr} {$q['time']}", 'Asia/Manila')->addMinutes(5) : null,
                    'completed_time' => ($q['status'] === 'done') ? Carbon::parse("{$todayStr} {$q['time']}", 'Asia/Manila')->addMinutes(45) : null,
                    'idempotency_key' => "qt_{$tenant->id}_{$branch->id}_{$todayStr}_{$q['num']}",
                    'revision' => 1,
                ]
            );
        }

        // Clinical Encounters & SOAP Notes for Completed & In-Consultation Patients
        $encounters = [
            [
                'patient' => $patients[0],
                'status' => 'completed',
                'chief_complaint' => 'Routine dental cleaning and check-up.',
                'subjective' => 'Patient reports no pain. Wants thorough plaque removal before traveling.',
                'objective' => 'Moderate supragingival calculus on lingual of lower anteriors. Mild gingivitis.',
                'assessment' => 'Plaque-induced gingivitis.',
                'plan' => 'Oral prophylaxis performed. Oral hygiene instructions given.',
                'tooth' => 'Tooth 31-41',
                'condition' => 'calculus',
                'procedure' => 'Full Mouth Oral Prophylaxis',
                'amount' => 1800.00,
            ],
            [
                'patient' => $patients[1],
                'status' => 'completed',
                'chief_complaint' => 'Food impaction on upper right molar.',
                'subjective' => 'Mild sensitivity to cold drinks on Tooth 18 for two weeks.',
                'objective' => 'Class I occlusal caries detected on Tooth 18. Vital pulp test positive.',
                'assessment' => 'Reversible pulpitis secondary to dental caries #18.',
                'plan' => 'Light-cured composite resin restoration #18.',
                'tooth' => '18',
                'condition' => 'caries',
                'procedure' => 'Class I Composite Restoration',
                'amount' => 2500.00,
            ],
            [
                'patient' => $patients[7],
                'status' => 'open',
                'chief_complaint' => 'Broken filling on upper premolar.',
                'subjective' => 'Chipped filling while eating nuts yesterday.',
                'objective' => 'Defective mesio-occlusal composite margin on #24.',
                'assessment' => 'Defective dental restoration #24.',
                'plan' => 'Replacement with bulk-fill nano-hybrid composite #24.',
                'tooth' => '24',
                'condition' => 'defective_restoration',
                'procedure' => 'Class II Composite Restoration',
                'amount' => 3200.00,
            ],
        ];

        foreach ($encounters as $idx => $enc) {
            $startedAt = ($enc['status'] === 'open')
                ? Carbon::parse("{$todayStr} 21:05:00", 'Asia/Manila')
                : Carbon::parse("{$todayStr} 09:30:00", 'Asia/Manila')->addHours($idx * 2);
            $completedAt = ($enc['status'] === 'completed')
                ? Carbon::parse("{$todayStr} 10:15:00", 'Asia/Manila')->addHours($idx * 2)
                : null;

            $visit = PatientVisit::withoutGlobalScopes()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'branch_id' => $branch->id,
                    'patient_id' => $enc['patient']->id,
                    'doctor_id' => $doctor->id,
                ],
                [
                    'treating_doctor_id' => $doctor->id,
                    'status' => $enc['status'],
                    'visit_type' => 'consultation',
                    'started_at' => $startedAt,
                    'completed_at' => $completedAt,
                    'chief_complaint' => $enc['chief_complaint'],
                    'clinical_summary' => $enc['assessment'],
                    'total_billed' => $enc['amount'],
                    'total_paid' => ($enc['status'] === 'completed') ? $enc['amount'] : 0.00,
                    'balance_due' => ($enc['status'] === 'completed') ? 0.00 : $enc['amount'],
                ]
            );

            ClinicalNote::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'visit_id' => $visit->id],
                [
                    'branch_id' => $branch->id,
                    'patient_id' => $enc['patient']->id,
                    'doctor_id' => $doctor->id,
                    'subjective' => $enc['subjective'],
                    'objective' => $enc['objective'],
                    'assessment' => $enc['assessment'],
                    'plan' => $enc['plan'],
                    'is_locked' => ($enc['status'] === 'completed'),
                    'locked_at' => ($enc['status'] === 'completed') ? now() : null,
                    'locked_by' => ($enc['status'] === 'completed') ? $doctor->id : null,
                    'version' => 1,
                ]
            );

            PatientToothRecord::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'patient_id' => $enc['patient']->id, 'tooth_number' => (int) filter_var($enc['tooth'], FILTER_SANITIZE_NUMBER_INT) ?: 18],
                [
                    'branch_id' => $branch->id,
                    'visit_id' => $visit->id,
                    'surface' => 'O',
                    'condition' => $enc['condition'],
                    'treatment_status' => ($enc['status'] === 'completed') ? 'completed' : 'in_progress',
                    'procedure_name' => $enc['procedure'],
                    'severity' => 'moderate',
                    'notes' => $enc['plan'],
                    'recorded_by_user_id' => $doctor->id,
                    'recorded_at' => now(),
                    'is_active' => true,
                ]
            );

            // Invoice & Payments for completed visits
            if ($enc['status'] === 'completed') {
                $invNumber = 'INV-QA-A-' . str_pad((string) ($idx + 1), 4, '0', STR_PAD_LEFT);
                $invoice = Invoice::withoutGlobalScopes()->updateOrCreate(
                    ['tenant_id' => $tenant->id, 'invoice_number' => $invNumber],
                    [
                        'branch_id' => $branch->id,
                        'patient_id' => $enc['patient']->id,
                        'doctor_id' => $doctor->id,
                        'visit_id' => $visit->id,
                        'invoice_status' => 'finalized',
                        'payment_status' => 'paid',
                        'subtotal' => $enc['amount'],
                        'discount_amount' => 0.00,
                        'tax_amount' => 0.00,
                        'total_amount' => $enc['amount'],
                        'amount_paid' => $enc['amount'],
                        'balance_due' => 0.00,
                        'created_by_user_id' => $staff->id,
                        'finalized_at' => now(),
                    ]
                );

                InvoiceItem::withoutGlobalScopes()->updateOrCreate(
                    ['tenant_id' => $tenant->id, 'invoice_id' => $invoice->id, 'source_id' => $visit->id],
                    [
                        'source_type' => 'patient_visit',
                        'service_name_snapshot' => $enc['procedure'],
                        'tooth_number_snapshot' => $enc['tooth'],
                        'unit_price_snapshot' => $enc['amount'],
                        'quantity' => 1,
                        'discount_amount' => 0.00,
                        'line_total' => $enc['amount'],
                    ]
                );

                PaymentTransaction::withoutGlobalScopes()->updateOrCreate(
                    ['tenant_id' => $tenant->id, 'invoice_id' => $invoice->id, 'payment_number' => 'RCT-QA-A-' . str_pad((string) ($idx + 1), 4, '0', STR_PAD_LEFT)],
                    [
                        'branch_id' => $branch->id,
                        'action' => 'payment',
                        'amount' => $enc['amount'],
                        'payment_method' => ($idx === 0 ? 'cash' : 'maya'),
                        'reference_number' => 'REF-' . strtoupper(Str::random(8)),
                        'previous_payment_status' => 'unpaid',
                        'new_payment_status' => 'paid',
                        'recorded_by_user_id' => $staff->id,
                        'recorded_at' => now(),
                    ]
                );
            }
        }

        ClinicPackage::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $tenant->id, 'package_name' => 'Comprehensive Orthodontic Metal Braces (Upper & Lower)'],
            [
                'payment_type' => 'Installment',
                'discount_percent' => 0.00,
                'contract_amount' => 45000.00,
                'status' => 'ACTIVE',
                'created_by_user_id' => $users['owner']->id,
            ]
        );

        ClinicPackage::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $tenant->id, 'package_name' => 'Porcelain Veneers Smile Makeover (6 Anterior Units)'],
            [
                'payment_type' => 'Full Payment',
                'discount_percent' => 10.00,
                'contract_amount' => 90000.00,
                'status' => 'ACTIVE',
                'created_by_user_id' => $users['owner']->id,
            ]
        );
    }

    private function seedClinicBData(Tenant $tenant, Branch $branch, array $users, array $patients): void
    {
        // Clinic B is EXPIRED (expired Oct 17, 2026).
        // Historical records are dated in September and October 2026 (prior to Oct 17).
        // Zero active/checked-in post-expiry queue tickets!
        $doctor = $users['doctor'];
        $staff = $users['staff'];

        $historicalDates = [
            '2026-09-15',
            '2026-09-28',
            '2026-10-05',
            '2026-10-12',
        ];

        foreach ($historicalDates as $idx => $dateStr) {
            $patient = $patients[$idx];
            $app = Appointment::withoutGlobalScopes()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'patient_id' => $patient->id,
                    'scheduled_start_at' => Carbon::parse("{$dateStr} 10:00:00", 'Asia/Manila'),
                ],
                [
                    'branch_id' => $branch->id,
                    'dentist_user_id' => $doctor->id,
                    'scheduling_type' => 'fixed_one_hour',
                    'appointment_day' => $dateStr,
                    'scheduled_end_at' => Carbon::parse("{$dateStr} 10:45:00", 'Asia/Manila'),
                    'status' => 'completed',
                    'revision' => 1,
                    'notes' => 'Historical encounter prior to subscription expiration.',
                    'booked_by_user_id' => $staff->id,
                ]
            );

            // Historical queue tickets dated before Oct 17
            QueueTicket::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'queue_date' => $dateStr, 'queue_code' => "B-HIST-00" . ($idx + 1)],
                [
                    'dentist_user_id' => $doctor->id,
                    'scheduled_dentist_user_id' => $doctor->id,
                    'patient_id' => $patient->id,
                    'appointment_id' => $app->id,
                    'queue_number' => $idx + 1,
                    'status' => 'done',
                    'queue_type' => 'fixed_one_hour',
                    'is_walk_in' => false,
                    'checked_in_by_user_id' => $staff->id,
                    'check_in_time' => Carbon::parse("{$dateStr} 09:50:00", 'Asia/Manila'),
                    'started_at' => Carbon::parse("{$dateStr} 10:00:00", 'Asia/Manila'),
                    'completed_time' => Carbon::parse("{$dateStr} 10:45:00", 'Asia/Manila'),
                    'idempotency_key' => "qt_hist_{$tenant->id}_{$branch->id}_{$dateStr}_{$idx}",
                    'revision' => 1,
                ]
            );

            $visit = PatientVisit::withoutGlobalScopes()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'branch_id' => $branch->id,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctor->id,
                ],
                [
                    'treating_doctor_id' => $doctor->id,
                    'status' => 'completed',
                    'visit_type' => 'consultation',
                    'started_at' => Carbon::parse("{$dateStr} 10:00:00", 'Asia/Manila'),
                    'completed_at' => Carbon::parse("{$dateStr} 10:45:00", 'Asia/Manila'),
                    'chief_complaint' => 'Historical dental treatment.',
                    'clinical_summary' => 'Treatment concluded successfully.',
                    'total_billed' => 2200.00,
                    'total_paid' => 2200.00,
                    'balance_due' => 0.00,
                ]
            );

            ClinicalNote::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'visit_id' => $visit->id],
                [
                    'branch_id' => $branch->id,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctor->id,
                    'subjective' => 'Patient presented for routine treatment prior to Oct 17.',
                    'objective' => 'Clinical inspection completed.',
                    'assessment' => 'Stable periodontal standing.',
                    'plan' => 'Maintain 6-month recall.',
                    'is_locked' => true,
                    'locked_at' => Carbon::parse("{$dateStr} 11:00:00", 'Asia/Manila'),
                    'locked_by' => $doctor->id,
                    'version' => 1,
                ]
            );

            PatientToothRecord::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'patient_id' => $patient->id, 'tooth_number' => 16 + $idx],
                [
                    'branch_id' => $branch->id,
                    'visit_id' => $visit->id,
                    'surface' => 'MOD',
                    'condition' => 'restoration',
                    'treatment_status' => 'completed',
                    'procedure_name' => 'Amalgam/Composite Historical Restoration',
                    'severity' => 'mild',
                    'notes' => 'Historical restoration record preserved under continuity guarantee.',
                    'recorded_by_user_id' => $doctor->id,
                    'recorded_at' => Carbon::parse("{$dateStr} 10:30:00", 'Asia/Manila'),
                    'is_active' => true,
                ]
            );

            // Historical Invoice
            $invNumber = 'INV-QA-B-' . str_pad((string) ($idx + 1), 4, '0', STR_PAD_LEFT);
            $invoice = Invoice::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'invoice_number' => $invNumber],
                [
                    'branch_id' => $branch->id,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctor->id,
                    'visit_id' => $visit->id,
                    'invoice_status' => 'finalized',
                    'payment_status' => 'paid',
                    'subtotal' => 2200.00,
                    'discount_amount' => 0.00,
                    'tax_amount' => 0.00,
                    'total_amount' => 2200.00,
                    'amount_paid' => 2200.00,
                    'balance_due' => 0.00,
                    'created_by_user_id' => $staff->id,
                    'finalized_at' => Carbon::parse("{$dateStr} 11:00:00", 'Asia/Manila'),
                ]
            );

            PaymentTransaction::withoutGlobalScopes()->updateOrCreate(
                ['tenant_id' => $tenant->id, 'invoice_id' => $invoice->id, 'payment_number' => 'RCT-QA-B-' . str_pad((string) ($idx + 1), 4, '0', STR_PAD_LEFT)],
                [
                    'branch_id' => $branch->id,
                    'action' => 'payment',
                    'amount' => 2200.00,
                    'payment_method' => 'cash',
                    'reference_number' => 'HIST-REF-' . ($idx + 100),
                    'previous_payment_status' => 'unpaid',
                    'new_payment_status' => 'paid',
                    'recorded_by_user_id' => $staff->id,
                    'recorded_at' => Carbon::parse("{$dateStr} 11:05:00", 'Asia/Manila'),
                ]
            );
        }

        // Pre-booked appointments for today (booked prior to expiry, unstarted/read-only)
        $todayStr = Carbon::now('Asia/Manila')->toDateString();
        $futureSlots = [
            ['time' => '10:00:00', 'end' => '10:30:00', 'patient' => $patients[5]],
            ['time' => '14:00:00', 'end' => '14:30:00', 'patient' => $patients[6]],
            ['time' => '18:00:00', 'end' => '18:30:00', 'patient' => $patients[7]],
        ];

        foreach ($futureSlots as $fs) {
            Appointment::withoutGlobalScopes()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'patient_id' => $fs['patient']->id,
                    'scheduled_start_at' => Carbon::parse("{$todayStr} {$fs['time']}", 'Asia/Manila'),
                ],
                [
                    'branch_id' => $branch->id,
                    'dentist_user_id' => $doctor->id,
                    'scheduling_type' => 'fixed_one_hour',
                    'appointment_day' => $todayStr,
                    'scheduled_end_at' => Carbon::parse("{$todayStr} {$fs['end']}", 'Asia/Manila'),
                    'status' => 'confirmed',
                    'revision' => 1,
                    'notes' => 'Pre-booked before Oct 17. Must fail closed on check-in or modification due to expired plan.',
                    'booked_by_user_id' => $staff->id,
                ]
            );
        }

        ClinicPackage::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $tenant->id, 'package_name' => 'Comprehensive Orthodontic Metal Braces (Upper & Lower)'],
            [
                'payment_type' => 'Installment',
                'discount_percent' => 0.00,
                'contract_amount' => 45000.00,
                'status' => 'ACTIVE',
                'created_by_user_id' => $users['owner']->id,
            ]
        );
    }

    private function seedClinicCData(Tenant $tenant, Branch $branch, array $users, array $patients): void
    {
        // Clinic C is Starter plan: patients and appointments ONLY.
        // GATED: Zero encounters, zero SOAP notes, zero tooth records, zero invoices!
        $doctor = $users['doctor'];
        $staff = $users['staff'];
        $todayStr = Carbon::now('Asia/Manila')->toDateString();

        $cSlots = [
            ['time' => '09:00:00', 'end' => '09:30:00', 'status' => 'completed', 'patient' => $patients[0], 'notes' => 'Morning consultation (Starter tier).'],
            ['time' => '11:30:00', 'end' => '12:00:00', 'status' => 'completed', 'patient' => $patients[1], 'notes' => 'Patient visit concluded.'],
            ['time' => '14:00:00', 'end' => '14:30:00', 'status' => 'completed', 'patient' => $patients[2], 'notes' => 'Afternoon consultation concluded.'],
            ['time' => '16:00:00', 'end' => '16:30:00', 'status' => 'completed', 'patient' => $patients[3], 'notes' => 'Scheduled checkup concluded.'],
            ['time' => '19:00:00', 'end' => '19:30:00', 'status' => 'completed', 'patient' => $patients[4], 'notes' => 'Evening appointment concluded.'],
            ['time' => '21:00:00', 'end' => '21:30:00', 'status' => 'confirmed', 'patient' => $patients[5], 'notes' => 'Evening booking before 10:00 PM.'],
        ];

        foreach ($cSlots as $cs) {
            Appointment::withoutGlobalScopes()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'patient_id' => $cs['patient']->id,
                    'scheduled_start_at' => Carbon::parse("{$todayStr} {$cs['time']}", 'Asia/Manila'),
                ],
                [
                    'branch_id' => $branch->id,
                    'dentist_user_id' => $doctor->id,
                    'scheduling_type' => 'fixed_one_hour',
                    'appointment_day' => $todayStr,
                    'scheduled_end_at' => Carbon::parse("{$todayStr} {$cs['end']}", 'Asia/Manila'),
                    'status' => $cs['status'],
                    'revision' => 1,
                    'notes' => $cs['notes'],
                    'booked_by_user_id' => $staff->id,
                ]
            );
        }
    }

    private function setScopedContext(Tenant $tenant, ?Branch $branch = null, ?User $actor = null): void
    {
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: $actor ? (int) $actor->id : 1,
            role: $actor ? (string) $actor->role : 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenant
        ));

        if ($branch) {
            BranchContext::set(new BranchContext(
                branchId: (int) $branch->id,
                tenantId: (int) $tenant->id,
                branchName: (string) $branch->name,
                status: (string) $branch->status,
                userId: $actor ? (int) $actor->id : 1,
                role: $actor ? (string) $actor->role : 'branch_admin',
                isOrgAdminBypass: true,
                branch: $branch
            ));
        }
    }
}
