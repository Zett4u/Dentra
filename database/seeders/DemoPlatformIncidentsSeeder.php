<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\PlatformIncident;
use App\Models\PlatformIncidentUpdate;
use App\Models\User;
use Illuminate\Database\Seeder;
use RuntimeException;

/**
 * TEST / DEMO FIXTURE SEEDER ONLY.
 *
 * Never call this seeder automatically during application reads or production/staging requests.
 * Intended strictly for local development or automated test suites that explicitly seed demo incidents.
 */
class DemoPlatformIncidentsSeeder extends Seeder
{
    public function run(): void
    {
        if (app()->environment('production')) {
            throw new RuntimeException('DemoPlatformIncidentsSeeder cannot be executed in production.');
        }

        $operator = User::where('is_platform_operator', true)->first() ?? User::first();
        if (! $operator) {
            return;
        }

        $fixtures = [
            [
                'incident_number' => 'DEMO-INC-AUTH-001',
                'title' => '[DEMO FIXTURE] Central M2M Replay Guard Nonce Alignment',
                'category' => 'auth',
                'severity' => 'p1',
                'status' => 'resolved',
                'description' => 'Synthetic demo fixture for testing incident timeline rendering.',
                'impact_summary' => 'Synthetic test fixture only.',
                'root_cause' => 'Synthetic test fixture only.',
                'mitigation_notes' => 'Synthetic test fixture only.',
                'started_at' => now()->subHours(24),
                'resolved_at' => now()->subHours(18),
                'updates' => [
                    ['status' => 'investigating', 'message' => '[DEMO] Investigating synthetic replay collision.'],
                    ['status' => 'resolved', 'message' => '[DEMO] Synthetic fixture resolved.'],
                ],
            ],
        ];

        foreach ($fixtures as $incData) {
            $updates = $incData['updates'];
            unset($incData['updates']);
            $incData['created_by_user_id'] = $operator->id;
            $incData['assigned_user_id'] = $operator->id;

            $incident = PlatformIncident::firstOrCreate(
                ['incident_number' => $incData['incident_number']],
                $incData
            );

            if ($incident->wasRecentlyCreated) {
                foreach ($updates as $upd) {
                    PlatformIncidentUpdate::create([
                        'incident_id' => $incident->id,
                        'user_id' => $operator->id,
                        'status' => $upd['status'],
                        'message' => $upd['message'],
                    ]);
                }
            }
        }
    }
}

