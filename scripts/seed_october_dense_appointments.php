<?php

require __DIR__ . '/../vendor/autoload.php';

$app = require_once __DIR__ . '/../bootstrap/app.php';
$kernel = $app->make(Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();

use App\Models\Tenant;
use App\Models\Branch;
use App\Models\User;
use App\Models\Patient;
use App\Models\Appointment;
use App\Models\TenantMembership;
use App\Context\TenantContext;
use App\Context\BranchContext;
use Illuminate\Support\Facades\DB;
use Carbon\Carbon;

$tenant = Tenant::first();
if (!$tenant) {
    echo "No tenant found!\n";
    exit(1);
}

$user = User::first();
$membership = TenantMembership::where('tenant_id', $tenant->id)->first();
TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

$branch = Branch::where('tenant_id', $tenant->id)->first();
if (!$branch) {
    echo "No branch found!\n";
    exit(1);
}
BranchContext::set(BranchContext::forOrgAdminBypass($branch, $user, 'org_admin'));

echo "Active Tenant: {$tenant->id} - {$tenant->name}\n";
echo "Active Branch: {$branch->id} - {$branch->name}\n";

// 1. Resolve dentists
$dentists = User::join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
    ->where('dentist_profiles.tenant_id', $tenant->id)
    ->select(['users.id', 'users.first_name', 'users.last_name'])
    ->get();

if ($dentists->count() < 3) {
    echo "Need at least 3 dentists, found: " . $dentists->count() . "\n";
    exit(1);
}

$dentistIds = $dentists->pluck('id')->values()->all();
echo "Dentist IDs: " . implode(', ', $dentistIds) . "\n";

// 2. Pool of 36 distinct synthetic patients
$syntheticPatients = [
    ['chart' => 'DDA-2026-0001', 'first' => 'Mateo', 'last' => 'Dela Cruz', 'dob' => '1988-04-12', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0002', 'first' => 'Rafael', 'last' => 'Salcedo', 'dob' => '1991-03-14', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0003', 'first' => 'Camille', 'last' => 'Ilustre', 'dob' => '1997-09-30', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0004', 'first' => 'Danilo', 'last' => 'Soriano', 'dob' => '1982-01-20', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0005', 'first' => 'Gabriela Sofia', 'last' => 'Pangilinan', 'dob' => '1994-07-08', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0006', 'first' => 'Lorenzo', 'last' => 'Macapagal', 'dob' => '1985-02-19', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0007', 'first' => 'Beatriz', 'last' => 'Zobel', 'dob' => '1995-12-05', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0008', 'first' => 'Maximilian', 'last' => 'Villavicencio', 'dob' => '1979-11-23', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0009', 'first' => 'Maria Clara', 'last' => 'Santos', 'dob' => '1996-05-15', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0010', 'first' => 'Jose', 'last' => 'Mercado', 'dob' => '1986-06-19', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0011', 'first' => 'Andres', 'last' => 'Bonifacio', 'dob' => '1990-11-30', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0012', 'first' => 'Juan', 'last' => 'Luna', 'dob' => '1987-10-23', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0013', 'first' => 'Antonio', 'last' => 'Luna', 'dob' => '1989-10-29', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0014', 'first' => 'Melchora', 'last' => 'Aquino', 'dob' => '1975-01-06', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0015', 'first' => 'Emilio', 'last' => 'Aguinaldo', 'dob' => '1983-03-22', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0016', 'first' => 'Apolinario', 'last' => 'Mabini', 'dob' => '1984-07-23', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0017', 'first' => 'Teresa', 'last' => 'Magbanua', 'dob' => '1992-10-13', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0018', 'first' => 'Marcelo', 'last' => 'Del Pilar', 'dob' => '1988-08-30', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0019', 'first' => 'Gregoria', 'last' => 'De Jesus', 'dob' => '1993-05-09', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0020', 'first' => 'Corazon', 'last' => 'Cojuangco', 'dob' => '1980-01-25', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0021', 'first' => 'Fernando', 'last' => 'Amorsolo', 'dob' => '1985-05-30', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0022', 'first' => 'Lea', 'last' => 'Salonga', 'dob' => '1991-02-22', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0023', 'first' => 'Emmanuel', 'last' => 'Pacquiao', 'dob' => '1978-12-17', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0024', 'first' => 'Catriona', 'last' => 'Gray', 'dob' => '1994-01-06', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0025', 'first' => 'Carlos', 'last' => 'Yulo', 'dob' => '2000-02-16', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0026', 'first' => 'Hidilyn', 'last' => 'Diaz', 'dob' => '1991-02-20', 'gender' => 'Female'],
    ['chart' => 'DDA-2026-0027', 'first' => 'Efren', 'last' => 'Reyes', 'dob' => '1974-08-26', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0028', 'first' => 'Paeng', 'last' => 'Nepomuceno', 'dob' => '1977-03-21', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0029', 'first' => 'Ramon', 'last' => 'Magsaysay', 'dob' => '1981-08-31', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0030', 'first' => 'Manuel', 'last' => 'Quezon', 'dob' => '1982-08-19', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0031', 'first' => 'Sergio', 'last' => 'Osmeña', 'dob' => '1983-09-09', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0032', 'first' => 'Diosdado', 'last' => 'Macapagal', 'dob' => '1980-09-28', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0033', 'first' => 'Teodoro', 'last' => 'Agoncillo', 'dob' => '1984-11-09', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0034', 'first' => 'Nicomedes', 'last' => 'Joaquin', 'dob' => '1985-05-04', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0035', 'first' => 'Francisco', 'last' => 'Baltazar', 'dob' => '1988-04-02', 'gender' => 'Male'],
    ['chart' => 'DDA-2026-0036', 'first' => 'Josefa', 'last' => 'Escoda', 'dob' => '1992-09-20', 'gender' => 'Female'],
];

$patientIds = [];
foreach ($syntheticPatients as $sp) {
    $p = Patient::updateOrCreate(
        ['tenant_id' => $tenant->id, 'chart_number' => $sp['chart']],
        [
            'first_name' => $sp['first'],
            'last_name' => $sp['last'],
            'dob' => $sp['dob'],
            'gender' => $sp['gender'],
            'status' => 'active',
        ]
    );
    $patientIds[] = $p->id;
}
echo "Ensured " . count($patientIds) . " synthetic patients in database.\n";

// 3. Clear existing October 2026 appointments
$deleted = DB::table('appointments')
    ->where('tenant_id', $tenant->id)
    ->where('appointment_day', '>=', '2026-10-01')
    ->where('appointment_day', '<=', '2026-10-31')
    ->delete();
echo "Cleared {$deleted} previous appointments in October 2026.\n";

// Procedures list
$procedures = [
    'Ultrasonic scaling and prophylaxis.',
    'Composite restoration on tooth #16.',
    'Orthodontic bracket adjustment & wire change.',
    'Porcelain veneer shade matching.',
    'Root canal therapy consultation on tooth #36.',
    'Surgical extraction of impacted third molar.',
    'Routine oral evaluation and periodontal check.',
    'In-office teeth whitening treatment.',
    'Crown preparation and digital impression.',
    'Pediatric dental sealant and fluoride varnish.',
    'Deep scaling and root planing (quadrant 1).',
    'Occlusal adjustment and night guard fitting.'
];

// 4. Generate appointments: 3 per hour from 9am to 8pm (09:00 to 20:00) PLUS 2 Open-Time appointments daily
$hours = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
$newAppointments = [];
$totalAppts = 0;

for ($day = 1; $day <= 31; $day++) {
    $dayStr = sprintf('2026-10-%02d', $day);

    // A. 2 Open-Time appointments daily (walk-ins / triage / suture removal)
    $openTimeConfigs = [
        ['d' => $dentistIds[0], 'note' => 'Emergency walk-in toothache triage & evaluation.'],
        ['d' => $dentistIds[1], 'note' => 'Post-operative suture removal & healing check.'],
    ];

    foreach ($openTimeConfigs as $oIndex => $ot) {
        $patientIndex = ($day * 5 + $oIndex + 17) % count($patientIds);
        $patientId = $patientIds[$patientIndex];
        $st = ($day < 30) ? 'completed' : (($day === 30 && $oIndex === 0) ? 'seated' : 'confirmed');

        $newAppointments[] = [
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patientId,
            'dentist_user_id' => $ot['d'],
            'scheduling_type' => 'open_time',
            'appointment_day' => $dayStr,
            'scheduled_start_at' => $dayStr . ' 08:00:00',
            'scheduled_end_at' => $dayStr . ' 17:00:00',
            'status' => $st,
            'notes' => $ot['note'],
            'booked_by_user_id' => $user->id,
            'created_at' => now(),
            'updated_at' => now(),
        ];
        $totalAppts++;
    }

    // B. Hourly fixed appointments: 3 per hour (one per dentist)
    foreach ($hours as $hIndex => $hour) {
        $startStr = sprintf('%s %02d:00:00', $dayStr, $hour);
        $endStr = sprintf('%s %02d:00:00', $dayStr, $hour + 1);

        // 3 patients per hour (one per dentist)
        for ($d = 0; $d < 3; $d++) {
            $dentistId = $dentistIds[$d];
            $patientIndex = ($day * 7 + $hIndex * 3 + $d) % count($patientIds);
            $patientId = $patientIds[$patientIndex];
            $procIndex = ($hIndex * 3 + $d + $day) % count($procedures);
            $note = $procedures[$procIndex];

            // Determine status based on date & time
            if ($day < 30) {
                // Past dates: mostly completed
                $st = ($d === 2 && $hIndex % 4 === 0) ? 'cancelled' : 'completed';
            } elseif ($day === 30) {
                // Today (Oct 30): morning completed, current in_progress, evening confirmed
                if ($hour < 11) {
                    $st = 'completed';
                } elseif ($hour === 11) {
                    $st = 'seated';
                } elseif ($hour <= 14) {
                    $st = 'confirmed';
                } else {
                    $st = ($d === 1) ? 'pending_confirmation' : 'confirmed';
                }
            } else {
                // Future dates (Oct 31): confirmed / pending
                $st = ($d === 2 && $hIndex % 3 === 0) ? 'pending_confirmation' : 'confirmed';
            }

            $newAppointments[] = [
                'tenant_id' => $tenant->id,
                'branch_id' => $branch->id,
                'patient_id' => $patientId,
                'dentist_user_id' => $dentistId,
                'scheduling_type' => 'fixed_one_hour',
                'appointment_day' => $dayStr,
                'scheduled_start_at' => $startStr,
                'scheduled_end_at' => $endStr,
                'status' => $st,
                'notes' => $note,
                'booked_by_user_id' => $user->id,
                'created_at' => now(),
                'updated_at' => now(),
            ];
            $totalAppts++;

            if (count($newAppointments) >= 100) {
                DB::table('appointments')->insert($newAppointments);
                $newAppointments = [];
            }
        }
    }
}

if (!empty($newAppointments)) {
    DB::table('appointments')->insert($newAppointments);
    $newAppointments = [];
}

echo "Successfully seeded {$totalAppts} appointments for October 2026 (3 per hour, 9am - 8pm daily)!\n";
