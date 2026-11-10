<?php

use App\Domains\Patient\Services\ChartNumberService;
use Illuminate\Contracts\Console\Kernel;
use Tests\TestCase;

$targetDatabase = getenv('DB_DATABASE') ?: ($_ENV['DB_DATABASE'] ?? 'clinic_v2_phpunit_test');
putenv('APP_ENV=testing');
putenv('DB_CONNECTION=mysql');
putenv("DB_DATABASE={$targetDatabase}");
$_ENV['APP_ENV'] = 'testing';
$_ENV['DB_CONNECTION'] = 'mysql';
$_ENV['DB_DATABASE'] = $targetDatabase;

require __DIR__.'/../../../vendor/autoload.php';

$app = require_once __DIR__.'/../../../bootstrap/app.php';
$kernel = $app->make(Kernel::class);
$kernel->bootstrap();

TestCase::enforceSafeTestDatabase();
TestCase::verifyConnectedDatabaseInstance();

$tenantId = (int) ($argv[1] ?? 1);
$year = (int) ($argv[2] ?? 2026);

try {
    $service = app(ChartNumberService::class);
    $chartNumber = $service->generate($tenantId, $year);
    echo trim($chartNumber);
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, $e->getMessage().PHP_EOL);
    exit(1);
}
