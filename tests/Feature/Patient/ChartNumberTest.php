<?php

namespace Tests\Feature\Patient;

use App\Domains\Patient\Services\ChartNumberService;
use App\Models\Tenant;
use App\Models\TenantChartSequence;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ChartNumberTest extends TestCase
{
    use RefreshDatabase;

    private ChartNumberService $chartService;
    private Tenant $tenantA;
    private Tenant $tenantB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->chartService = app(ChartNumberService::class);

        $this->tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'clinic-alpha']);
        $this->tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'clinic-beta']);
    }

    public function test_monotonic_chart_number_generation_with_padding(): void
    {
        // First generation initializes sequence at 1
        $chart1 = $this->chartService->generate($this->tenantA->id, 2026);
        $this->assertSame('2026-00001', $chart1);

        $chart2 = $this->chartService->generate($this->tenantA->id, 2026);
        $this->assertSame('2026-00002', $chart2);

        $chart3 = $this->chartService->generate($this->tenantA->id, 2026);
        $this->assertSame('2026-00003', $chart3);
    }

    public function test_custom_prefix_formatting(): void
    {
        TenantChartSequence::updateOrCreate(
            ['tenant_id' => $this->tenantA->id],
            [
                'prefix' => 'ALPHA',
                'next_value' => 42,
            ]
        );

        $chart = $this->chartService->generate($this->tenantA->id, 2026);
        $this->assertSame('ALPHA-2026-00042', $chart);

        $nextChart = $this->chartService->generate($this->tenantA->id, 2026);
        $this->assertSame('ALPHA-2026-00043', $nextChart);
    }

    public function test_independent_tenant_sequences(): void
    {
        // Tenant A sequence
        $chartA1 = $this->chartService->generate($this->tenantA->id, 2026);
        $chartA2 = $this->chartService->generate($this->tenantA->id, 2026);

        // Tenant B sequence starts independently at 1
        $chartB1 = $this->chartService->generate($this->tenantB->id, 2026);

        $this->assertSame('2026-00001', $chartA1);
        $this->assertSame('2026-00002', $chartA2);
        $this->assertSame('2026-00001', $chartB1);
    }

    public function test_transaction_rollback_does_not_consume_sequence(): void
    {
        // Generate initial chart number
        $chart1 = $this->chartService->generate($this->tenantA->id, 2026);
        $this->assertSame('2026-00001', $chart1);

        // Attempt a registration transaction that generates a chart number but rolls back
        try {
            DB::transaction(function () {
                $chart2 = $this->chartService->generate($this->tenantA->id, 2026);
                $this->assertSame('2026-00002', $chart2);

                throw new \RuntimeException('Simulated registration rollback');
            });
        } catch (\RuntimeException) {
            // Expected rollback
        }

        // Because the transaction was rolled back, the sequence row rolled back to next_value = 2!
        $seq = $this->chartService->peek($this->tenantA->id);
        $this->assertSame(2, (int) $seq->next_value);

        // The next generation successfully claims 2026-00002 without gaps
        $claimedChart = $this->chartService->generate($this->tenantA->id, 2026);
        $this->assertSame('2026-00002', $claimedChart);
    }

    public function test_20_concurrent_transactions_generate_strictly_unique_monotonic_numbers(): void
    {
        // Commit PHPUnit's transaction so child processes can see this tenant in MySQL
        DB::commit();

        $totalWorkers = 20;
        $workerScript = __DIR__ . '/concurrent_chart_worker.php';
        $cmd = escapeshellcmd(PHP_BINARY) . ' ' . escapeshellarg($workerScript) . ' ' . $this->tenantA->id . ' 2026';

        try {
            $processes = [];
            $pipes = [];

            // Launch all 20 worker processes simultaneously
            for ($i = 0; $i < $totalWorkers; $i++) {
                $descriptors = [
                    0 => ['pipe', 'r'],
                    1 => ['pipe', 'w'],
                    2 => ['pipe', 'w'],
                ];

                $activeTestDb = (string) config('database.connections.mysql.database', 'clinic_v2_phpunit_test');
                $workerEnv = array_merge($_ENV, [
                    'APP_ENV' => 'testing',
                    'DB_CONNECTION' => 'mysql',
                    'DB_DATABASE' => $activeTestDb,
                    'SystemRoot' => getenv('SystemRoot') ?: 'C:\Windows',
                    'PATH' => getenv('PATH') ?: '/bin:/usr/bin',
                ]);
                foreach (['DB_HOST', 'DB_PORT', 'DB_USERNAME', 'DB_PASSWORD'] as $var) {
                    if (getenv($var) !== false) {
                        $workerEnv[$var] = getenv($var);
                    }
                }

                $proc = proc_open($cmd, $descriptors, $procPipes, base_path(), $workerEnv);

                $this->assertIsResource($proc, "Worker process {$i} must start successfully.");
                $processes[$i] = $proc;
                $pipes[$i] = $procPipes;
            }

            $results = [];
            $errors = [];

            // Wait for and collect outputs from all 20 workers
            foreach ($processes as $i => $proc) {
                fclose($pipes[$i][0]);
                $stdout = stream_get_contents($pipes[$i][1]);
                $stderr = stream_get_contents($pipes[$i][2]);
                fclose($pipes[$i][1]);
                fclose($pipes[$i][2]);

                $exitCode = proc_close($proc);
                if ($exitCode !== 0) {
                    $errors[] = "Worker {$i} exited with {$exitCode}: {$stderr}";
                } else {
                    $results[] = trim($stdout);
                }
            }

            $this->assertEmpty($errors, 'All concurrent workers must exit with code 0: ' . implode('; ', $errors));
            $this->assertCount($totalWorkers, $results, 'Exactly 20 chart numbers must be returned.');

            // Verify strictly unique numbers (no collisions)
            $uniqueNumbers = array_unique($results);
            $this->assertCount($totalWorkers, $uniqueNumbers, 'Every concurrent transaction must generate a unique chart number.');

            // Sort results to verify sequence monotonicity without gaps
            sort($results);
            for ($k = 0; $k < $totalWorkers; $k++) {
                $expected = sprintf('2026-%05d', $k + 1);
                $this->assertSame($expected, $results[$k], "Expected sequence item {$k} to be {$expected}.");
            }

            // Verify sequence next_value in database
            $seq = $this->chartService->peek($this->tenantA->id);
            $this->assertSame($totalWorkers + 1, (int) $seq->next_value, 'Database sequence next_value must be 21.');
        } finally {
            // Clean up rows committed to MySQL
            TenantChartSequence::whereIn('tenant_id', [$this->tenantA->id, $this->tenantB->id])->delete();
            Tenant::whereIn('id', [$this->tenantA->id, $this->tenantB->id])->delete();

            // Restart transaction so RefreshDatabase tearDown does not complain
            DB::beginTransaction();
        }
    }
}
