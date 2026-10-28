<?php

putenv('APP_ENV=testing');
putenv('DB_CONNECTION=mysql');
putenv('DB_DATABASE=clinic_v2_testing');
$_ENV['APP_ENV'] = 'testing';
$_ENV['DB_CONNECTION'] = 'mysql';
$_ENV['DB_DATABASE'] = 'clinic_v2_testing';

require __DIR__ . '/../../../vendor/autoload.php';

$app = require_once __DIR__ . '/../../../bootstrap/app.php';
$kernel = $app->make(\Illuminate\Contracts\Console\Kernel::class);
$kernel->bootstrap();

\Tests\TestCase::enforceSafeTestDatabase();
\Tests\TestCase::verifyConnectedDatabaseInstance();

$tenantId = (int) ($argv[1] ?? 1);
$year = (int) ($argv[2] ?? 2026);

try {
    $service = app(\App\Domains\Patient\Services\ChartNumberService::class);
    $chartNumber = $service->generate($tenantId, $year);
    echo trim($chartNumber);
    exit(0);
} catch (\Throwable $e) {
    fwrite(STDERR, $e->getMessage() . PHP_EOL);
    exit(1);
}
