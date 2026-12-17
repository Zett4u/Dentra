<?php

declare(strict_types=1);

namespace App\Domains\Security\Services;

use App\Domains\Notification\Services\CredentialEncryptionService;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Database\Schema\Builder as SchemaBuilder;
use Illuminate\Encryption\Encrypter;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

class DentraStagingToProductionMigrationService
{
    public const MODE_REHEARSAL = 'rehearsal';

    public const MODE_PRODUCTION = 'production';

    private const FORBIDDEN_DATABASES = [
        'dentra_staging',
        'xoftware_staging',
        'xoftware_prod',
        'mysql',
        'information_schema',
        'performance_schema',
        'sys',
    ];

    public const REQUIRED_KEYS = [
        'APP_KEY',
        'EMAIL_ENC_KEY_V1',
        'EMAIL_LOOKUP_KEY_V1',
        'PHONE_ENC_KEY_V1',
        'PHONE_LOOKUP_KEY_V1',
        'PATIENT_EMAIL_ENC_KEY_V1',
        'PATIENT_EMAIL_LOOKUP_KEY_V1',
        'PATIENT_PHONE_ENC_KEY_V1',
        'PATIENT_PHONE_LOOKUP_KEY_V1',
        'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1',
        'CLINICAL_ENC_KEY_V1',
    ];

    /**
     * All 69 persistent business, clinical, financial, consent, audit, and config tables across DENTRA.
     *
     * @var array<int, string>
     */
    public const PRESERVED_COUNT_TABLES = DentraMigrationIntegrityInspector::PERSISTENT_TABLES;

    /**
     * All 16 ephemeral, queue, cache, push, bearer-token, and staging-pairing tables scrubbed during migration.
     *
     * @var array<int, string>
     */
    private const EPHEMERAL_TABLES = DentraMigrationIntegrityInspector::EPHEMERAL_TABLES;

    private readonly DentraMigrationIntegrityInspector $inspector;

    public function __construct(?DentraMigrationIntegrityInspector $inspector = null)
    {
        $this->inspector = $inspector ?? new DentraMigrationIntegrityInspector;
    }

    /**
     * Execute fail-closed, idempotent, recoverable staging-to-production DB & storage migration.
     *
     * @param  array<string, string>  $sourceKeys
     * @param  array<string, string>  $destKeys
     * @param  array<string, mixed>  $options
     * @return array<string, mixed>
     */
    public function execute(
        array $sourceKeys,
        array $destKeys,
        string $targetUrl,
        ?string $storageSourceRoot = null,
        ?string $storageDestRoot = null,
        string $mode = self::MODE_PRODUCTION,
        bool $authorizeProduction = false,
        ?string $expectedDatabase = null,
    ): array {
        return $this->executeWithOptions(
            $sourceKeys,
            $destKeys,
            $targetUrl,
            $storageSourceRoot,
            $storageDestRoot,
            $mode,
            $authorizeProduction,
            $expectedDatabase,
            []
        );
    }

    /**
     * Execute full staging-to-production DB & storage migration with dry-run, identity map, collision & strict storage options.
     *
     * @param  array<string, string>  $sourceKeys
     * @param  array<string, string>  $destKeys
     * @param  array<string, mixed>  $options
     * @return array<string, mixed>
     */
    public function executeWithOptions(
        array $sourceKeys,
        array $destKeys,
        string $targetUrl,
        ?string $storageSourceRoot = null,
        ?string $storageDestRoot = null,
        string $mode = self::MODE_PRODUCTION,
        bool $authorizeProduction = false,
        ?string $expectedDatabase = null,
        array $options = [],
    ): array {
        $dryRun = (bool) ($options['dry_run'] ?? false);
        $identityMap = isset($options['identity_map']) && is_array($options['identity_map'])
            ? $options['identity_map']
            : null;
        $collisionBaseline = isset($options['collision_baseline']) && is_array($options['collision_baseline'])
            ? $options['collision_baseline']
            : null;
        $strictOrphanStorage = (bool) ($options['strict_orphan_storage'] ?? false);
        $srcAppKeyString = (string) ($options['source_app_key_string'] ?? ($sourceKeys['APP_KEY'] ?? ''));
        $dstAppKeyString = (string) ($options['dest_app_key_string'] ?? ($destKeys['APP_KEY'] ?? ''));

        $checkpoints = [];
        $recordCheckpoint = static function (string $stage, string $status, array $meta = []) use (&$checkpoints): void {
            $checkpoints[] = [
                'stage' => $stage,
                'status' => $status,
                'timestamp' => date('c'),
                'meta' => $meta,
            ];
        };

        $this->assertExecutionModeAndAuthorization($mode, $authorizeProduction);
        $this->assertSafeTargetUrl($targetUrl, $mode);

        $connection = DB::connection();
        if ($mode === self::MODE_REHEARSAL) {
            $this->assertRehearsalSideEffectsSuppressed($connection);
        }

        $actualDatabase = $this->assertConnectedDatabaseIdentity($mode, $expectedDatabase, $connection);
        $recordCheckpoint('preflight_environment_and_db', 'passed', ['database' => $actualDatabase, 'dry_run' => $dryRun]);

        $schemaSummary = $this->inspector->assertKnownSchema($connection);
        $collisionReport = $this->inspector->detectCollisions($connection, $collisionBaseline);
        $preIntegrity = $this->inspector->verifyRelationalIntegrity($connection);
        $recordCheckpoint('schema_collision_and_fk_preflight', 'passed', [
            'tables' => $schemaSummary['total_tables'],
            'rules_checked' => $preIntegrity['rules_checked'],
        ]);

        $srcRaw = $this->decodeAndValidateKeySet($sourceKeys, 'source');
        $dstRaw = $this->decodeAndValidateKeySet($destKeys, 'destination');
        $this->assertKeysAreDistinct($srcRaw, $dstRaw);

        [$sourceRoot, $destCanonicalPath] = $this->validateDistinctStoragePaths(
            $storageSourceRoot,
            $storageDestRoot
        );

        $srcEncrypter = new Encrypter($srcRaw['APP_KEY'], 'AES-256-CBC');
        $dstEncrypter = new Encrypter($dstRaw['APP_KEY'], 'AES-256-CBC');

        $sourceCounts = $this->collectPreservedCounts($connection);
        $recordCheckpoint('source_inventory_captured', 'passed', ['persistent_tables' => count($sourceCounts)]);

        if ($dryRun) {
            return $this->executeDryRun(
                $connection,
                $actualDatabase,
                $targetUrl,
                $mode,
                $sourceRoot,
                $destCanonicalPath,
                $srcRaw,
                $dstRaw,
                $srcAppKeyString,
                $dstAppKeyString,
                $sourceCounts,
                $schemaSummary,
                $collisionReport,
                $preIntegrity,
                $identityMap,
                $strictOrphanStorage,
                $checkpoints,
                $recordCheckpoint
            );
        }

        if (
            is_dir($destCanonicalPath)
            && $this->detectAlreadyRekeyedToDestination(
                $srcRaw,
                $dstRaw,
                $srcEncrypter,
                $dstEncrypter,
                $destCanonicalPath,
                $connection,
                $srcAppKeyString,
                $dstAppKeyString,
                $identityMap
            )
        ) {
            $attachmentVerification = $this->verifyVisitAttachmentsOnDisk($destCanonicalPath, $connection);
            $orphanFiles = $this->findOrphanPrivateFiles($destCanonicalPath, $connection);
            if ($strictOrphanStorage && $orphanFiles !== []) {
                throw new RuntimeException('Unreferenced orphan private files detected: '.count($orphanFiles));
            }
            $seqReport = $this->inspector->inspectAndSyncSequences($connection, false);
            $recordCheckpoint('idempotency_verified', 'passed');

            return [
                'status' => 'already_migrated_idempotent',
                'mode' => $mode,
                'dry_run' => false,
                'connected_database' => $actualDatabase,
                'target_url' => $targetUrl,
                'idempotent_already_migrated' => true,
                'schema' => $schemaSummary,
                'rekeyed' => [
                    'users_email' => 0,
                    'users_phone' => 0,
                    'workforce_invitations_email' => 0,
                    'patients_email' => 0,
                    'patients_phone' => 0,
                    'patients_emergency_phone' => 0,
                    'patients_allergies' => 0,
                    'patients_medical_alerts' => 0,
                    'tenant_provider_credentials' => 0,
                    'data_exports_reencrypted' => 0,
                    'communication_consents' => 0,
                    'communication_consent_events' => 0,
                ],
                'sanitized' => [
                    'satellite_pairing_trust_cleared' => 0,
                    'push_subscriptions_cleared' => 0,
                    'staging_custom_domains_cleared' => 0,
                    'ephemeral_tables_cleared' => [],
                ],
                'storage' => [
                    'copied_files' => 0,
                    'exports_active_reencrypted' => 0,
                    'exports_expired_without_file' => 0,
                    'orphan_files' => $orphanFiles,
                    'visit_attachments' => $attachmentVerification,
                ],
                'reconciliation' => [
                    'source_counts' => $sourceCounts,
                    'destination_counts' => $this->collectPreservedCounts($connection),
                    'count_parity_verified' => true,
                    'external_identities_preserved' => $sourceCounts['external_identities'] ?? 0,
                    'relational_integrity' => $preIntegrity,
                    'collisions' => $collisionReport,
                    'identity_reconciliation' => ['organizations_reconciled' => 0, 'external_identities_reconciled' => 0, 'already_reconciled' => 0],
                    'sequences' => $seqReport,
                ],
                'checkpoints' => $checkpoints,
            ];
        }

        $destRoot = $this->ensureSafeDirectoryRoot((string) $storageDestRoot, 'storage_dest');

        // Phase C: Stage and verify all file copies & re-encrypted export archives before DB mutation
        $stagedStorage = $this->stageStorageMigration(
            $sourceRoot,
            $destRoot,
            $srcRaw['CLINICAL_ENC_KEY_V1'],
            $dstRaw['CLINICAL_ENC_KEY_V1'],
            $connection,
            $strictOrphanStorage
        );
        $recordCheckpoint('storage_staged', 'passed', ['copied_files' => count($stagedStorage['copied_files'] ?? [])]);

        try {
            if ($stagedStorage !== null) {
                $this->applyStagedStorage($stagedStorage);
                $recordCheckpoint('storage_applied', 'passed');
            }

            $connection->beginTransaction();

            // Revalidate connected DB identity inside the active transaction before mutating data
            $this->assertConnectedDatabaseIdentity($mode, $expectedDatabase, $connection, true);

            $consentRekey = $this->inspector->rekeyCommunicationConsents(
                $srcAppKeyString,
                $dstAppKeyString,
                $srcRaw,
                $dstRaw,
                fn (string $envelope, string $rawKey): ?string => $this->tryDecryptEnvelope($envelope, $rawKey),
                $connection,
                false
            );

            $rekeyed = [
                'users_email' => $this->rekeyUsersEmail($srcRaw, $dstRaw, $connection),
                'users_phone' => $this->rekeyUsersPhone($srcRaw, $dstRaw, $connection),
                'workforce_invitations_email' => $this->rekeyWorkforceInvitations($srcRaw, $dstRaw, $connection),
                'patients_email' => $this->rekeyPatientEmail($srcRaw, $dstRaw, $connection),
                'patients_phone' => $this->rekeyPatientPhone($srcRaw, $dstRaw, $connection),
                'patients_emergency_phone' => $this->rekeyPatientSingleEnvelopeColumn(
                    'emergency_contact_phone_ciphertext',
                    'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1',
                    $srcRaw['PATIENT_EMERGENCY_PHONE_ENC_KEY_V1'],
                    $dstRaw['PATIENT_EMERGENCY_PHONE_ENC_KEY_V1'],
                    $connection
                ),
                'patients_allergies' => $this->rekeyPatientSingleEnvelopeColumn(
                    'allergies_ciphertext',
                    'CLINICAL_ENC_KEY_V1',
                    $srcRaw['CLINICAL_ENC_KEY_V1'],
                    $dstRaw['CLINICAL_ENC_KEY_V1'],
                    $connection
                ),
                'patients_medical_alerts' => $this->rekeyPatientSingleEnvelopeColumn(
                    'medical_alerts_ciphertext',
                    'CLINICAL_ENC_KEY_V1',
                    $srcRaw['CLINICAL_ENC_KEY_V1'],
                    $dstRaw['CLINICAL_ENC_KEY_V1'],
                    $connection
                ),
                'tenant_provider_credentials' => $this->rekeyProviderCredentials($srcRaw['APP_KEY'], $dstRaw['APP_KEY'], $connection),
                'data_exports_reencrypted' => $this->updateRekeyedExportsInDatabase($stagedStorage['export_updates'] ?? [], $connection),
                'communication_consents' => $consentRekey['consents_rekeyed'],
                'communication_consent_events' => $consentRekey['events_rekeyed'],
            ];

            $identityReconciliation = $identityMap !== null
                ? $this->inspector->reconcileCentralIdentities($connection, $identityMap, false)
                : ['organizations_reconciled' => 0, 'external_identities_reconciled' => 0, 'already_reconciled' => 0];

            $sanitized = $this->sanitizeStagingOnlyArtifacts($connection);

            // Verify 100% of re-keyed rows decrypt under destination keys before committing
            $this->verifyDestinationDatabaseCrypto($dstRaw, $dstEncrypter, $connection);
            if (! $this->inspector->areConsentsAlreadyRekeyed(
                $srcAppKeyString,
                $dstAppKeyString,
                $srcRaw,
                $dstRaw,
                fn (string $envelope, string $rawKey): ?string => $this->tryDecryptEnvelope($envelope, $rawKey),
                $connection
            )) {
                throw new RuntimeException('Post-rekey verification failed: communication_consents contact_hmac still references source APP_KEY.');
            }

            $destinationCounts = $this->collectPreservedCounts($connection);
            $this->assertCountParity($sourceCounts, $destinationCounts);
            $postIntegrity = $this->inspector->verifyRelationalIntegrity($connection);

            $attachmentVerification = $destRoot !== null
                ? $this->verifyVisitAttachmentsOnDisk($destRoot, $connection)
                : ['checked' => 0, 'verified' => 0, 'items' => []];

            // Final pre-commit DB identity guard to reject mid-transaction reconnection/switching
            $this->assertConnectedDatabaseIdentity($mode, $expectedDatabase, $connection, true);

            $connection->commit();
            $recordCheckpoint('database_committed', 'passed', ['rekeyed' => $rekeyed]);

            if ($stagedStorage !== null) {
                $this->finalizeStagedStorage($stagedStorage);
                $recordCheckpoint('storage_finalized', 'passed');
            }

            $seqReport = $this->inspector->inspectAndSyncSequences($connection, $connection->transactionLevel() === 0);
            $schema = $this->schemaFor($connection);

            return [
                'status' => 'completed',
                'mode' => $mode,
                'dry_run' => false,
                'connected_database' => $actualDatabase,
                'target_url' => $targetUrl,
                'idempotent_already_migrated' => false,
                'schema' => $schemaSummary,
                'rekeyed' => $rekeyed,
                'sanitized' => $sanitized,
                'storage' => [
                    'source_root' => $sourceRoot,
                    'dest_root' => $destRoot,
                    'copied_files' => count($stagedStorage['copied_files'] ?? []),
                    'exports_active_reencrypted' => count($stagedStorage['export_updates'] ?? []),
                    'exports_expired_without_file' => count($stagedStorage['expired_without_file'] ?? []),
                    'orphan_files' => $stagedStorage['orphan_files'] ?? [],
                    'file_manifest' => $stagedStorage['file_manifest'] ?? [],
                    'visit_attachments' => $attachmentVerification,
                ],
                'reconciliation' => [
                    'source_counts' => $sourceCounts,
                    'destination_counts' => $destinationCounts,
                    'count_parity_verified' => true,
                    'external_identities_preserved' => $destinationCounts['external_identities'] ?? 0,
                    'relational_integrity' => $postIntegrity,
                    'collisions' => $collisionReport,
                    'identity_reconciliation' => $identityReconciliation,
                    'sequences' => $seqReport,
                    'clinical_signatures' => [
                        'visit_treatment_ledgers_signed' => $schema->hasTable('visit_treatment_ledgers')
                            ? $connection->table('visit_treatment_ledgers')->whereNotNull('signed_by_user_id')->count()
                            : 0,
                        'clinical_notes_locked' => $schema->hasTable('clinical_notes')
                            ? $connection->table('clinical_notes')->whereNotNull('locked_at')->count()
                            : 0,
                    ],
                ],
                'checkpoints' => $checkpoints,
            ];
        } catch (Throwable $e) {
            if ($connection->transactionLevel() > 0) {
                $connection->rollBack();
            }
            if ($stagedStorage !== null) {
                $this->rollbackStagedStorage($stagedStorage, $e->getMessage());
            }

            throw $e;
        }
    }

    /**
     * Execute full validation, in-memory decryption, consent/identity dry-run, and storage SHA-256 checks without mutating DB or storage.
     *
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     * @param  array<string, int>  $sourceCounts
     * @param  array<string, int>  $schemaSummary
     * @param  array<string, int>  $collisionReport
     * @param  array<string, int>  $preIntegrity
     * @param  array<string, mixed>|null  $identityMap
     * @param  array<int, array<string, mixed>>  $checkpoints
     * @param  callable(string, string, array<string, mixed>=): void  $recordCheckpoint
     * @return array<string, mixed>
     */
    private function executeDryRun(
        ConnectionInterface $connection,
        string $actualDatabase,
        string $targetUrl,
        string $mode,
        string $sourceRoot,
        string $destCanonicalPath,
        array $srcRaw,
        array $dstRaw,
        string $srcAppKeyString,
        string $dstAppKeyString,
        array $sourceCounts,
        array $schemaSummary,
        array $collisionReport,
        array $preIntegrity,
        ?array $identityMap,
        bool $strictOrphanStorage,
        array &$checkpoints,
        callable $recordCheckpoint
    ): array {
        $storagePreview = $this->verifySourceStorageReadOnly(
            $sourceRoot,
            $connection,
            $srcRaw['CLINICAL_ENC_KEY_V1'],
            $strictOrphanStorage
        );
        $recordCheckpoint('dry_run_storage_verified', 'passed', [
            'files_scanned' => $storagePreview['files_scanned'],
            'attachments_verified' => $storagePreview['visit_attachments']['verified'],
        ]);

        // Verify all source DB encrypted columns decrypt cleanly without mutating DB
        $this->verifySourceDatabaseDecryptsCleanly($srcRaw, $connection);
        $consentPreview = $this->inspector->rekeyCommunicationConsents(
            $srcAppKeyString,
            $dstAppKeyString,
            $srcRaw,
            $dstRaw,
            fn (string $envelope, string $rawKey): ?string => $this->tryDecryptEnvelope($envelope, $rawKey),
            $connection,
            true
        );
        $identityPreview = $identityMap !== null
            ? $this->inspector->reconcileCentralIdentities($connection, $identityMap, true)
            : ['organizations_reconciled' => 0, 'external_identities_reconciled' => 0, 'already_reconciled' => 0];
        $seqPreview = $this->inspector->inspectAndSyncSequences($connection, false);
        $recordCheckpoint('dry_run_completed', 'passed');

        return [
            'status' => 'dry_run_passed',
            'mode' => $mode,
            'dry_run' => true,
            'connected_database' => $actualDatabase,
            'target_url' => $targetUrl,
            'idempotent_already_migrated' => false,
            'schema' => $schemaSummary,
            'rekeyed' => [
                'users_email' => 0,
                'users_phone' => 0,
                'workforce_invitations_email' => 0,
                'patients_email' => 0,
                'patients_phone' => 0,
                'patients_emergency_phone' => 0,
                'patients_allergies' => 0,
                'patients_medical_alerts' => 0,
                'tenant_provider_credentials' => 0,
                'data_exports_reencrypted' => 0,
                'communication_consents_planned' => $consentPreview['consents_rekeyed'],
                'communication_consent_events_planned' => $consentPreview['events_rekeyed'],
            ],
            'sanitized' => [
                'satellite_pairing_trust_cleared' => 0,
                'push_subscriptions_cleared' => 0,
                'staging_custom_domains_cleared' => 0,
                'ephemeral_tables_cleared' => [],
            ],
            'storage' => [
                'source_root' => $sourceRoot,
                'dest_root' => $destCanonicalPath,
                'copied_files' => 0,
                'files_scanned' => $storagePreview['files_scanned'],
                'exports_active_verified' => $storagePreview['exports_active_verified'],
                'exports_expired_without_file' => $storagePreview['exports_expired_without_file'],
                'orphan_files' => $storagePreview['orphan_files'],
                'visit_attachments' => $storagePreview['visit_attachments'],
            ],
            'reconciliation' => [
                'source_counts' => $sourceCounts,
                'destination_counts' => $sourceCounts,
                'count_parity_verified' => true,
                'external_identities_preserved' => $sourceCounts['external_identities'] ?? 0,
                'relational_integrity' => $preIntegrity,
                'collisions' => $collisionReport,
                'identity_reconciliation' => $identityPreview,
                'sequences' => $seqPreview,
            ],
            'checkpoints' => $checkpoints,
        ];
    }

    private function assertExecutionModeAndAuthorization(string $mode, bool $authorizeProduction): void
    {
        if (! in_array($mode, [self::MODE_REHEARSAL, self::MODE_PRODUCTION], true)) {
            throw new RuntimeException("Invalid migration execution mode '{$mode}'.");
        }

        if ($mode === self::MODE_PRODUCTION && ! $authorizeProduction) {
            throw new RuntimeException('Production migration requires explicit authorization (authorizeProduction=true / --authorize-production).');
        }

        if ($mode === self::MODE_PRODUCTION && ! app()->environment('production')) {
            throw new RuntimeException('Production migration requires APP_ENV=production. Current environment: '.app()->environment().'.');
        }

        if ($mode === self::MODE_REHEARSAL && $authorizeProduction) {
            throw new RuntimeException('Rehearsal mode cannot be combined with production authorization.');
        }
    }

    private function assertSafeTargetUrl(string $targetUrl, string $mode): void
    {
        $trimmed = trim($targetUrl);
        if ($trimmed === '' || ! str_starts_with(strtolower($trimmed), 'https://')) {
            throw new RuntimeException('Migration target URL must be an explicit HTTPS origin.');
        }

        $host = strtolower((string) parse_url($trimmed, PHP_URL_HOST));
        if ($host === '' || str_contains($host, 'clinicstaging') || str_contains($host, 'staging.')) {
            throw new RuntimeException("Refusing migration targeting staging host '{$host}'.");
        }

        $isRehearsalHost = $host === 'localhost'
            || $host === '127.0.0.1'
            || str_ends_with($host, '.internal')
            || str_ends_with($host, '.local')
            || str_ends_with($host, '.test');

        if ($mode === self::MODE_REHEARSAL) {
            if (! $isRehearsalHost || str_contains($host, 'xoftwarex.com')) {
                throw new RuntimeException("Rehearsal mode refuses production or external target host '{$host}'. Use an isolated internal origin (e.g. https://rehearsal.dentra.internal).");
            }

            return;
        }

        if ($isRehearsalHost || str_contains($host, 'rehearsal') || str_contains($host, 'scratch')) {
            throw new RuntimeException("Production mode refuses non-production target host '{$host}'.");
        }
    }

    private function schemaFor(ConnectionInterface $connection): SchemaBuilder
    {
        return Schema::connection($connection->getName());
    }

    private function assertRehearsalSideEffectsSuppressed(ConnectionInterface $connection): void
    {
        $mailer = strtolower((string) config('mail.default', 'log'));
        if (! in_array($mailer, ['log', 'array', 'null'], true)) {
            throw new RuntimeException("Rehearsal mode requires outbound mail suppressed (mail.default in [log, array, null]; got '{$mailer}').");
        }

        if (config('notifications.web_push.enabled') !== false) {
            throw new RuntimeException('Rehearsal mode requires WEB_PUSH_ENABLED=false so no real push notifications can fire.');
        }

        $xoftwareServices = config('services.xoftware_x');
        if (! is_array($xoftwareServices) || ! array_key_exists('enabled', $xoftwareServices) || ! is_bool($xoftwareServices['enabled']) || $xoftwareServices['enabled'] !== false) {
            throw new RuntimeException('Rehearsal mode requires XOFTWARE_INTEGRATION_ENABLED=false so central OIDC/webhooks stay disabled.');
        }

        $redisTargets = [];
        $pinnedDbName = $connection->getName();

        $defaultQueue = trim((string) config('queue.default', ''));
        $this->validateRehearsalQueueConnection('queue.default', $defaultQueue, $pinnedDbName, $redisTargets);

        $notifQueue = trim((string) config('notifications.queue_connection', $defaultQueue));
        if ($notifQueue === '') {
            $notifQueue = $defaultQueue;
        }
        $this->validateRehearsalQueueConnection('notifications.queue_connection', $notifQueue, $pinnedDbName, $redisTargets);

        $this->validateRehearsalCacheIsolation($pinnedDbName, $redisTargets);
        $this->validateRehearsalSessionIsolation($pinnedDbName, $redisTargets);

        if (strtolower(trim((string) config('broadcasting.default', 'null'))) === 'redis') {
            $broadcastConn = trim((string) config('broadcasting.connections.redis.connection', 'default')) ?: 'default';
            $redisTargets[] = ['source' => 'broadcasting.default', 'connection' => $broadcastConn];
        }

        if ($redisTargets !== []) {
            $redisTargets[] = ['source' => 'redis.default_stream', 'connection' => 'default'];
            $this->assertIsolatedRehearsalRedis($redisTargets);
        }
    }

    /**
     * @param  array<int, array{source: string, connection: string}>  $redisTargets
     */
    private function validateRehearsalQueueConnection(string $label, string $queueConn, string $pinnedDbName, array &$redisTargets): void
    {
        $cfg = config("queue.connections.{$queueConn}");
        if ($queueConn === '' || ! is_array($cfg)) {
            throw new RuntimeException("Rehearsal mode refuses undefined queue connection '{$queueConn}' ({$label}).");
        }

        $driver = strtolower(trim((string) ($cfg['driver'] ?? '')));
        if (! in_array($driver, ['sync', 'null', 'database', 'redis'], true)) {
            throw new RuntimeException("Rehearsal mode refuses external queue driver '{$driver}' on {$label}.");
        }

        if ($driver === 'database') {
            $queueDbConn = trim((string) ($cfg['connection'] ?? ''));
            if ($queueDbConn !== '' && $queueDbConn !== $pinnedDbName) {
                throw new RuntimeException("Rehearsal database queue connection '{$queueDbConn}' must not point outside the verified rehearsal database.");
            }
        }

        if ($driver === 'redis') {
            $queueName = strtolower(trim((string) ($cfg['queue'] ?? '')));
            if ($queueName === '' || preg_match('/(prod|staging)/', $queueName) === 1) {
                throw new RuntimeException("Rehearsal Redis queue '{$queueName}' on {$label} must not reference production or staging queues.");
            }

            if ($label === 'notifications.queue_connection') {
                $notifQueueName = strtolower(trim((string) config('notifications.queue_name', 'notifications')));
                if ($notifQueueName === '' || preg_match('/(prod|staging)/', $notifQueueName) === 1) {
                    throw new RuntimeException("Rehearsal notifications.queue_name '{$notifQueueName}' must not reference production or staging.");
                }
            }

            $redisConn = trim((string) ($cfg['connection'] ?? 'default')) ?: 'default';
            $redisTargets[] = ['source' => $label, 'connection' => $redisConn];
        }
    }

    /**
     * @param  array<int, array{source: string, connection: string}>  $redisTargets
     */
    private function validateRehearsalCacheIsolation(string $pinnedDbName, array &$redisTargets): void
    {
        $cacheStore = trim((string) config('cache.default', ''));
        $cacheCfg = config("cache.stores.{$cacheStore}");
        if ($cacheStore === '' || ! is_array($cacheCfg)) {
            throw new RuntimeException("Rehearsal mode refuses undefined cache store '{$cacheStore}'.");
        }

        $cacheDriver = strtolower(trim((string) ($cacheCfg['driver'] ?? '')));
        if (! in_array($cacheDriver, ['array', 'null', 'file', 'database', 'redis'], true)) {
            throw new RuntimeException("Rehearsal mode refuses shared or external cache driver '{$cacheDriver}'.");
        }

        if ($cacheDriver === 'database') {
            foreach (['connection', 'lock_connection'] as $field) {
                $conn = trim((string) ($cacheCfg[$field] ?? ''));
                if ($conn !== '' && $conn !== $pinnedDbName) {
                    throw new RuntimeException("Rehearsal database cache {$field} '{$conn}' must not point outside the verified rehearsal database.");
                }
            }
        }

        if ($cacheDriver === 'redis') {
            $cachePrefix = strtolower(trim((string) config('cache.prefix', '')));
            if (! $this->isIsolatedRehearsalToken($cachePrefix)) {
                throw new RuntimeException("Rehearsal mode requires an isolated CACHE_PREFIX without prod/staging tokens when cache uses Redis (got '{$cachePrefix}').");
            }

            $redisTargets[] = ['source' => 'cache.connection', 'connection' => trim((string) ($cacheCfg['connection'] ?? 'cache')) ?: 'cache'];
            $redisTargets[] = ['source' => 'cache.lock_connection', 'connection' => trim((string) ($cacheCfg['lock_connection'] ?? 'default')) ?: 'default'];
        }
    }

    /**
     * @param  array<int, array{source: string, connection: string}>  $redisTargets
     */
    private function validateRehearsalSessionIsolation(string $pinnedDbName, array &$redisTargets): void
    {
        $sessionDriver = strtolower(trim((string) config('session.driver', '')));
        if (! in_array($sessionDriver, ['array', 'cookie', 'file', 'database', 'redis'], true)) {
            throw new RuntimeException("Rehearsal mode refuses shared or external session driver '{$sessionDriver}'.");
        }

        if ($sessionDriver === 'database') {
            $sessionConn = trim((string) config('session.connection', ''));
            if ($sessionConn !== '' && $sessionConn !== $pinnedDbName) {
                throw new RuntimeException("Rehearsal database session connection '{$sessionConn}' must not point outside the verified rehearsal database.");
            }
        }

        if ($sessionDriver === 'redis') {
            $sessionCookie = strtolower(trim((string) config('session.cookie', '')));
            if (! $this->isIsolatedRehearsalToken($sessionCookie)) {
                throw new RuntimeException("Rehearsal mode requires an isolated SESSION_COOKIE without prod/staging tokens when session uses Redis (got '{$sessionCookie}').");
            }

            $sessionStore = trim((string) config('session.store', ''));
            if ($sessionStore !== '') {
                $storeCfg = config("cache.stores.{$sessionStore}");
                if (! is_array($storeCfg) || strtolower(trim((string) ($storeCfg['driver'] ?? ''))) !== 'redis') {
                    throw new RuntimeException("Rehearsal session.store '{$sessionStore}' is invalid for Redis sessions.");
                }
                $cachePrefix = strtolower(trim((string) config('cache.prefix', '')));
                if (! $this->isIsolatedRehearsalToken($cachePrefix)) {
                    throw new RuntimeException("Rehearsal mode requires an isolated CACHE_PREFIX when Redis sessions use cache store '{$sessionStore}'.");
                }
                $redisTargets[] = ['source' => 'session.store', 'connection' => trim((string) ($storeCfg['connection'] ?? 'cache')) ?: 'cache'];
            } else {
                $redisTargets[] = ['source' => 'session.connection', 'connection' => trim((string) config('session.connection', 'default')) ?: 'default'];
            }
        }
    }

    /**
     * @param  array<int, array{source: string, connection: string}>  $redisTargets
     */
    private function assertIsolatedRehearsalRedis(array $redisTargets): void
    {
        $redisPrefix = strtolower(trim((string) config('database.redis.options.prefix', '')));
        if (! $this->isIsolatedRehearsalToken($redisPrefix)) {
            throw new RuntimeException("Rehearsal mode requires a dedicated isolated REDIS_PREFIX without prod/staging tokens when Redis is configured (got '{$redisPrefix}').");
        }

        $checked = [];
        foreach ($redisTargets as $target) {
            $connName = $target['connection'];
            if (isset($checked[$connName])) {
                continue;
            }
            $checked[$connName] = true;

            if (config("database.redis.clusters.{$connName}") !== null) {
                throw new RuntimeException("Rehearsal mode refuses Redis cluster connection '{$connName}' ({$target['source']}).");
            }

            $cfg = config("database.redis.{$connName}");
            if (! is_array($cfg)) {
                throw new RuntimeException("Rehearsal Redis connection '{$connName}' ({$target['source']}) is not configured.");
            }

            if (array_key_exists('prefix', $cfg)) {
                $connPrefix = strtolower(trim((string) ($cfg['prefix'] ?? '')));
                if (! $this->isIsolatedRehearsalToken($connPrefix)) {
                    throw new RuntimeException("Rehearsal Redis connection '{$connName}' prefix override must use an isolated rehearsal token without prod/staging references (got '{$connPrefix}').");
                }
            }

            if (isset($cfg['options']) && is_array($cfg['options']) && array_key_exists('prefix', $cfg['options'])) {
                $connOptPrefix = strtolower(trim((string) ($cfg['options']['prefix'] ?? '')));
                if (! $this->isIsolatedRehearsalToken($connOptPrefix)) {
                    throw new RuntimeException("Rehearsal Redis connection '{$connName}' options.prefix override must use an isolated rehearsal token without prod/staging references (got '{$connOptPrefix}').");
                }
            }

            $url = trim((string) ($cfg['url'] ?? ''));
            $host = strtolower(trim((string) ($cfg['host'] ?? '')));
            $port = (int) ($cfg['port'] ?? 0);
            $scheme = strtolower(trim((string) ($cfg['scheme'] ?? 'tcp')));
            $dbIndex = trim((string) ($cfg['database'] ?? '0'));

            if ($url !== '') {
                $parsed = parse_url($url);
                if (! is_array($parsed) || empty($parsed['host'])) {
                    throw new RuntimeException("Rehearsal Redis connection '{$connName}' has an invalid URL.");
                }
                $scheme = strtolower((string) ($parsed['scheme'] ?? $scheme));
                $host = strtolower((string) $parsed['host']);
                if (isset($parsed['port'])) {
                    $port = (int) $parsed['port'];
                }
                $urlDb = ltrim((string) ($parsed['path'] ?? ''), '/');
                if ($urlDb !== '') {
                    $dbIndex = $urlDb;
                }
            }

            if (! in_array($scheme, ['redis', 'rediss', 'tcp', 'tls'], true) || $host === '' || $port < 1 || $port > 65535 || ! ctype_digit($dbIndex)) {
                throw new RuntimeException("Rehearsal Redis connection '{$connName}' ({$target['source']}) has incomplete or invalid endpoint configuration.");
            }

            $referencesForbidden = preg_match('/(prod|production|staging|clinicstaging|xoftwarex\.com)/', $host) === 1
                || preg_match('/(prod|production|staging|clinicstaging|xoftwarex\.com)/', strtolower($url)) === 1
                || $host === 'redis';

            $isApprovedHost = in_array($host, ['127.0.0.1', '::1', 'localhost'], true)
                || (
                    preg_match('/(rehearsal|scratch|drill|phpunit)/', $host) === 1
                    && (str_contains($host, 'redis') || str_contains($host, '.internal') || str_contains($host, '.local') || str_contains($host, '.test'))
                );

            if ($referencesForbidden || ! $isApprovedHost) {
                throw new RuntimeException("Rehearsal mode refuses non-isolated Redis endpoint '{$host}:{$port}' on connection '{$connName}' ({$target['source']}).");
            }
        }
    }

    private function isIsolatedRehearsalToken(string $value): bool
    {
        if ($value === '' || preg_match('/(prod|production|staging|clinicstaging)/', $value) === 1) {
            return false;
        }

        return preg_match('/(rehearsal|scratch|drill|test)/', $value) === 1;
    }

    private function assertConnectedDatabaseIdentity(
        string $mode,
        ?string $expectedDatabase,
        ConnectionInterface $connection,
        bool $verifyDefaultUnchanged = false
    ): string {
        if ($verifyDefaultUnchanged && DB::connection() !== $connection) {
            throw new RuntimeException('Active database connection changed unexpectedly during migration execution.');
        }

        if ($connection->getName() !== DB::getDefaultConnection()) {
            throw new RuntimeException("Active connection '{$connection->getName()}' does not match default database connection.");
        }

        $driver = $connection->getDriverName();
        if (! in_array($driver, ['mysql', 'mariadb'], true)) {
            throw new RuntimeException("Unsupported database driver '{$driver}'. Live DB identity verification requires mysql or mariadb.");
        }

        $actualDb = $this->resolveConnectedDatabaseName($connection);
        if ($actualDb === '') {
            throw new RuntimeException('Unable to verify connected database identity from SELECT DATABASE().');
        }

        $normalizedActual = strtolower($actualDb);
        $configuredDb = trim((string) config('database.connections.'.$connection->getName().'.database', ''));
        $resolvedConfig = method_exists($connection, 'getConfig') ? $connection->getConfig() : null;
        $resolvedDb = is_array($resolvedConfig) ? strtolower(trim((string) ($resolvedConfig['database'] ?? ''))) : '';
        if ($configuredDb === '' || strtolower($configuredDb) !== $normalizedActual || ($resolvedDb !== '' && $resolvedDb !== $normalizedActual)) {
            throw new RuntimeException("Connected database '{$actualDb}' does not match configured database '{$configuredDb}'.");
        }

        $this->assertDatabaseEndpointIdentity($connection, $mode);

        if ($expectedDatabase !== null && trim($expectedDatabase) !== '' && strtolower(trim($expectedDatabase)) !== $normalizedActual) {
            throw new RuntimeException("Connected database '{$actualDb}' does not match expected database '{$expectedDatabase}'.");
        }

        if (in_array($normalizedActual, self::FORBIDDEN_DATABASES, true) || str_contains($normalizedActual, 'staging')) {
            throw new RuntimeException("Refusing migration against forbidden database '{$actualDb}'.");
        }

        if ($mode === self::MODE_REHEARSAL) {
            $isSafeRehearsalDb = preg_match('/^(dentra_prod_rehearsal|dentra_prod_scratch|dentra_prod002_drill|clinic_v2_phpunit_test|.*_(rehearsal|scratch|drill|test))$/', $normalizedActual) === 1;
            if ($normalizedActual === 'dentra_prod' || ! $isSafeRehearsalDb) {
                throw new RuntimeException("Rehearsal mode refuses connected database '{$actualDb}'. Rehearsal requires an isolated disposable rehearsal/scratch database.");
            }

            return $actualDb;
        }

        if (defined('PHPUNIT_COMPOSER_INSTALL')) {
            if (getenv('DB_DATABASE') !== 'clinic_v2_phpunit_test' || $normalizedActual !== 'clinic_v2_phpunit_test') {
                throw new RuntimeException("Refusing production migration under PHPUnit outside disposable 'clinic_v2_phpunit_test' database (got '{$actualDb}').");
            }
        } elseif ($normalizedActual !== 'dentra_prod') {
            throw new RuntimeException("Production mode refuses unexpected connected database '{$actualDb}'.");
        }

        return $actualDb;
    }

    private function assertDatabaseEndpointIdentity(ConnectionInterface $connection, string $mode): void
    {
        $connName = $connection->getName();
        $resolvedConfig = method_exists($connection, 'getConfig') ? $connection->getConfig() : null;
        $runtimeConfig = config("database.connections.{$connName}");

        if (! is_array($resolvedConfig) || $resolvedConfig === []) {
            throw new RuntimeException("Database connection '{$connName}' resolved configuration is missing.");
        }

        $resolvedPrimary = $this->validateDatabaseEndpointConfigTree($connName, 'resolved', $resolvedConfig, $mode);

        if (is_array($runtimeConfig)) {
            $runtimePrimary = $this->validateDatabaseEndpointConfigTree($connName, 'configured', $runtimeConfig, $mode);
            if ($resolvedPrimary !== $runtimePrimary) {
                throw new RuntimeException("Database connection '{$connName}' resolved endpoint diverges from configured runtime endpoint.");
            }
        }
    }

    /**
     * Validate primary, read, and write endpoint trees (handling Laravel URL parsing, array hosts, and Unix sockets).
     *
     * @param  array<string, mixed>  $cfg
     * @return array{hosts: array<int, string>, port: ?int, socket: string, database: string}
     */
    private function validateDatabaseEndpointConfigTree(string $connName, string $label, array $cfg, string $mode): array
    {
        $base = array_diff_key($cfg, ['read' => 1, 'write' => 1]);
        $primarySpec = $this->validateSingleDatabaseEndpoint($connName, $label, $base, $mode);

        $readSpecs = $this->extractReadWriteSpecs($connName, $label, 'read', $base, $cfg['read'] ?? null, $mode);
        $writeSpecs = $this->extractReadWriteSpecs($connName, $label, 'write', $base, $cfg['write'] ?? null, $mode);

        if ($readSpecs !== [] || $writeSpecs !== []) {
            $baseline = $writeSpecs[0] ?? $readSpecs[0];
            foreach (array_merge($writeSpecs, $readSpecs) as $rwSpec) {
                if ($rwSpec !== $baseline) {
                    throw new RuntimeException("Database connection '{$connName}' ({$label}) read/write endpoint divergence rejected.");
                }
            }
        }

        return $primarySpec;
    }

    /**
     * @param  array<string, mixed>  $base
     * @return array<int, array{hosts: array<int, string>, port: ?int, socket: string, database: string}>
     */
    private function extractReadWriteSpecs(
        string $connName,
        string $label,
        string $side,
        array $base,
        mixed $rwSection,
        string $mode
    ): array {
        if ($rwSection === null) {
            return [];
        }
        if (! is_array($rwSection)) {
            throw new RuntimeException("Database connection '{$connName}' ({$label}.{$side}) configuration must be an array.");
        }

        $entries = array_is_list($rwSection) ? $rwSection : [$rwSection];
        $specs = [];
        foreach ($entries as $idx => $entry) {
            if (! is_array($entry)) {
                throw new RuntimeException("Database connection '{$connName}' ({$label}.{$side}[{$idx}]) must be an array.");
            }
            $specs[] = $this->validateSingleDatabaseEndpoint($connName, "{$label}.{$side}", array_merge($base, $entry), $mode);
        }

        return $specs;
    }

    /**
     * @param  array<string, mixed>  $cfg
     * @return array{hosts: array<int, string>, port: ?int, socket: string, database: string}
     */
    private function validateSingleDatabaseEndpoint(string $connName, string $label, array $cfg, string $mode): array
    {
        $url = trim((string) ($cfg['url'] ?? ''));
        $socket = trim((string) ($cfg['unix_socket'] ?? ''));
        $rawHost = $cfg['host'] ?? '';
        $rawPort = $cfg['port'] ?? null;
        $port = $rawPort !== null && $rawPort !== '' ? (int) $rawPort : null;
        $database = strtolower(trim((string) ($cfg['database'] ?? '')));

        $hosts = [];
        if ($url !== '') {
            $parsed = parse_url($url);
            if (! is_array($parsed) || empty($parsed['host'])) {
                throw new RuntimeException("Database connection '{$connName}' ({$label}) has an invalid connection URL.");
            }
            $scheme = strtolower((string) ($parsed['scheme'] ?? ''));
            if (! in_array($scheme, ['mysql', 'mysql2', 'mariadb'], true)) {
                throw new RuntimeException("Database connection '{$connName}' ({$label}) has unsupported URL scheme '{$scheme}'.");
            }
            $hosts = [strtolower(trim((string) $parsed['host']))];
            if (isset($parsed['port'])) {
                $port = (int) $parsed['port'];
            }
            $urlDb = strtolower(trim(ltrim((string) ($parsed['path'] ?? ''), '/')));
            if ($urlDb !== '') {
                $database = $urlDb;
            }
            $socket = '';
        } elseif ($socket !== '') {
            $this->assertSafeDatabaseSocket($connName, $label, $socket, $mode);
            $hosts = [];
        } else {
            $rawHosts = is_array($rawHost) ? $rawHost : [$rawHost];
            foreach ($rawHosts as $h) {
                $normalized = strtolower(trim((string) $h));
                if ($normalized === '') {
                    throw new RuntimeException("Database connection '{$connName}' ({$label}) must define a valid host and port (got empty host).");
                }
                $hosts[] = $normalized;
            }
            if ($hosts === [] || $port === null || $port < 1 || $port > 65535) {
                throw new RuntimeException("Database connection '{$connName}' ({$label}) must define a valid host and port (got host='".implode(',', $hosts)."', port='".($port ?? 0)."').");
            }
        }

        if ($url !== '' && ($port === null || $port < 1 || $port > 65535)) {
            $port = 3306;
        }

        foreach ($hosts as $host) {
            if (str_contains($host, 'staging') || str_contains($host, 'clinicstaging') || str_contains($host, 'xoftwarex.com')) {
                throw new RuntimeException("Refusing migration against forbidden staging/external database host '{$host}' ({$label}).");
            }

            if ($mode === self::MODE_REHEARSAL) {
                $isApprovedRehearsalDbHost = in_array($host, ['127.0.0.1', '::1', 'localhost', 'dentra-s0-mysql'], true)
                    || preg_match('/(rehearsal|scratch|drill|phpunit)/', $host) === 1;

                if (str_contains($host, 'prod') || $host === 'mysql' || ! $isApprovedRehearsalDbHost) {
                    throw new RuntimeException("Rehearsal mode refuses production or unapproved database host '{$host}' ({$label}).");
                }
            }

            if ($mode === self::MODE_PRODUCTION && (str_contains($host, 'rehearsal') || str_contains($host, 'scratch') || str_contains($host, 'drill') || str_contains($host, 'phpunit'))) {
                throw new RuntimeException("Production mode refuses rehearsal database host '{$host}' ({$label}).");
            }
        }

        sort($hosts);

        return [
            'hosts' => $hosts,
            'port' => $socket !== '' ? null : $port,
            'socket' => $socket,
            'database' => $database,
        ];
    }

    private function assertSafeDatabaseSocket(string $connName, string $label, string $socket, string $mode): void
    {
        if (str_contains($socket, "\0") || str_contains($socket, '..') || ! str_starts_with($socket, '/') || is_link($socket)) {
            throw new RuntimeException("Database connection '{$connName}' ({$label}) refuses unsafe unix_socket path '{$socket}'.");
        }

        $approvedPrefixes = ['/var/run/mysqld/', '/run/mysqld/', '/var/lib/mysql/', '/tmp/mysql'];
        $hasApprovedPrefix = false;
        foreach ($approvedPrefixes as $prefix) {
            if (str_starts_with($socket, $prefix)) {
                $hasApprovedPrefix = true;
                break;
            }
        }
        if (! $hasApprovedPrefix) {
            throw new RuntimeException("Database connection '{$connName}' ({$label}) refuses unapproved unix_socket directory '{$socket}'.");
        }

        $lower = strtolower($socket);
        if (str_contains($lower, 'staging') || str_contains($lower, 'clinicstaging')) {
            throw new RuntimeException("Database connection '{$connName}' ({$label}) refuses staging unix_socket '{$socket}'.");
        }
        if ($mode === self::MODE_REHEARSAL && str_contains($lower, 'prod')) {
            throw new RuntimeException("Rehearsal mode refuses production unix_socket '{$socket}' ({$label}).");
        }
        if ($mode === self::MODE_PRODUCTION && preg_match('/(rehearsal|scratch|drill|phpunit)/', $lower) === 1) {
            throw new RuntimeException("Production mode refuses rehearsal unix_socket '{$socket}' ({$label}).");
        }
    }

    protected function resolveConnectedDatabaseName(ConnectionInterface $connection): string
    {
        $row = $connection->selectOne('SELECT DATABASE() AS db_name');

        return trim((string) ($row->db_name ?? ''));
    }

    /**
     * @return array{0: string, 1: string}
     */
    private function validateDistinctStoragePaths(?string $storageSourceRoot, ?string $storageDestRoot): array
    {
        if ($storageSourceRoot === null || trim($storageSourceRoot) === '') {
            throw new RuntimeException('Missing required --storage-source path.');
        }
        if ($storageDestRoot === null || trim($storageDestRoot) === '') {
            throw new RuntimeException('Missing required --storage-dest path. Destination never defaults to source.');
        }

        $sourceCanonical = $this->assertSafeDirectoryRoot(trim($storageSourceRoot), 'storage_source');
        $destCanonical = $this->resolveDestinationPathWithoutMutating(trim($storageDestRoot), 'storage_dest');

        if ($sourceCanonical === $destCanonical) {
            throw new RuntimeException('Destination storage path must be distinct from source storage path.');
        }

        if (str_starts_with($destCanonical, $sourceCanonical.'/') || str_starts_with($sourceCanonical, $destCanonical.'/')) {
            throw new RuntimeException('Overlapping storage paths rejected: source and destination directories cannot contain one another.');
        }

        return [$sourceCanonical, $destCanonical];
    }

    private function resolveDestinationPathWithoutMutating(string $dir, string $label): string
    {
        if ($dir === '' || str_contains($dir, "\0") || str_contains($dir, '\\')) {
            throw new RuntimeException("Invalid path for '{$label}'.");
        }

        foreach (explode('/', trim($dir, '/')) as $segment) {
            if ($segment === '.' || $segment === '..') {
                throw new RuntimeException("Traversal or dot segment in '{$label}' path rejected: {$dir}");
            }
        }

        if (is_link($dir)) {
            throw new RuntimeException("Refusing symlink directory for '{$label}'.");
        }

        if (file_exists($dir)) {
            return $this->assertSafeDirectoryRoot($dir, $label);
        }

        $probe = rtrim($dir, '/');
        $pendingSegments = [];

        while ($probe !== '' && $probe !== '/' && ! file_exists($probe)) {
            if (is_link($probe)) {
                throw new RuntimeException("Refusing symlink ancestor for '{$label}': {$probe}");
            }
            $base = basename($probe);
            if ($base === '' || $base === '.' || $base === '..') {
                throw new RuntimeException("Traversal or empty segment in '{$label}' path rejected: {$dir}");
            }
            array_unshift($pendingSegments, $base);
            $parent = dirname($probe);
            if ($parent === $probe) {
                break;
            }
            $probe = $parent;
        }

        $ancestorReal = $this->assertSafeDirectoryRoot($probe, $label);

        return rtrim($ancestorReal.'/'.implode('/', $pendingSegments), '/');
    }

    /**
     * @param  array<string, string>  $keys
     * @return array<string, string>
     */
    private function decodeAndValidateKeySet(array $keys, string $label): array
    {
        $decoded = [];
        foreach (self::REQUIRED_KEYS as $keyId) {
            $value = trim((string) ($keys[$keyId] ?? ''));
            if ($value === '') {
                throw new RuntimeException("Missing {$label} cryptographic key '{$keyId}'. Migration aborted fail-closed.");
            }
            $raw = $this->decodeRaw256BitKey($value, "{$label}.{$keyId}");
            $decoded[$keyId] = $raw;
        }

        return $decoded;
    }

    private function decodeRaw256BitKey(string $configured, string $label): string
    {
        $raw = $configured;
        if (str_starts_with($configured, 'base64:')) {
            $bytes = base64_decode(substr($configured, 7), true);
            if ($bytes === false) {
                throw new RuntimeException("Invalid base64 encoding for key '{$label}'.");
            }
            $raw = $bytes;
        }

        if (strlen($raw) !== 32) {
            throw new RuntimeException("Key '{$label}' must be exactly 32 bytes (256-bit); got ".strlen($raw).' bytes.');
        }

        return $raw;
    }

    /**
     * @param  array<string, string>  $source
     * @param  array<string, string>  $dest
     */
    private function assertKeysAreDistinct(array $source, array $dest): void
    {
        foreach (self::REQUIRED_KEYS as $keyId) {
            if (hash_equals($source[$keyId], $dest[$keyId])) {
                throw new RuntimeException("Destination key '{$keyId}' matches source staging key. Independent key rotation is mandatory.");
            }
        }
    }

    /**
     * @return array<string, int>
     */
    private function collectPreservedCounts(ConnectionInterface $connection): array
    {
        $schema = $this->schemaFor($connection);
        $counts = [];
        foreach (self::PRESERVED_COUNT_TABLES as $table) {
            if ($schema->hasTable($table)) {
                $counts[$table] = (int) $connection->table($table)->count();
            }
        }

        return $counts;
    }

    /**
     * @param  array<string, int>  $source
     * @param  array<string, int>  $dest
     */
    private function assertCountParity(array $source, array $dest): void
    {
        foreach ($source as $table => $count) {
            $actual = $dest[$table] ?? -1;
            if ($actual !== $count) {
                throw new RuntimeException("Reconciliation count mismatch on '{$table}': source={$count}, destination={$actual}.");
            }
        }
    }

    /**
     * True only if 100% of re-keyed rows & active exports already use destination keys and staging artifacts are already scrubbed.
     *
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     * @param  array<string, mixed>|null  $identityMap
     */
    private function detectAlreadyRekeyedToDestination(
        array $srcRaw,
        array $dstRaw,
        Encrypter $srcEncrypter,
        Encrypter $dstEncrypter,
        ?string $destRoot,
        ConnectionInterface $connection,
        string $srcAppKeyString = '',
        string $dstAppKeyString = '',
        ?array $identityMap = null
    ): bool {
        $schema = $this->schemaFor($connection);

        foreach (self::EPHEMERAL_TABLES as $ephTable) {
            if ($ephTable === 'satellite_pairing_trust') {
                continue;
            }
            if ($schema->hasTable($ephTable) && $connection->table($ephTable)->count() > 0) {
                return false;
            }
        }

        if ($schema->hasTable('satellite_pairing_trust')) {
            $hasStagingTrust = $connection->table('satellite_pairing_trust')
                ->where(function ($q) {
                    $q->where('environment', 'staging')
                        ->orWhere('central_issuer', 'like', '%staging%');
                })
                ->exists();
            if ($hasStagingTrust) {
                return false;
            }
        }

        if ($schema->hasTable('tenants') && $this->hasStagingCustomDomains($connection)) {
            return false;
        }

        if ($srcAppKeyString !== '' && $dstAppKeyString !== '' && ! $this->inspector->areConsentsAlreadyRekeyed(
            $srcAppKeyString,
            $dstAppKeyString,
            $srcRaw,
            $dstRaw,
            fn (string $envelope, string $rawKey): ?string => $this->tryDecryptEnvelope($envelope, $rawKey),
            $connection
        )) {
            return false;
        }

        if ($identityMap !== null) {
            $idCheck = $this->inspector->reconcileCentralIdentities($connection, $identityMap, true);
            if ($idCheck['organizations_reconciled'] > 0 || $idCheck['external_identities_reconciled'] > 0) {
                return false;
            }
        }

        $checks = [
            ['table' => 'users', 'ct' => 'email_ciphertext', 'kid' => 'EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'users', 'ct' => 'phone_ciphertext', 'kid' => 'PHONE_ENC_KEY_V1', 'hmac' => 'phone_lookup_hmac', 'hkid' => 'PHONE_LOOKUP_KEY_V1'],
            ['table' => 'workforce_invitations', 'ct' => 'email_ciphertext', 'kid' => 'EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'email_ciphertext', 'kid' => 'PATIENT_EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'PATIENT_EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'phone_ciphertext', 'kid' => 'PATIENT_PHONE_ENC_KEY_V1', 'hmac' => 'phone_lookup_hmac', 'hkid' => 'PATIENT_PHONE_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'emergency_contact_phone_ciphertext', 'kid' => 'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
            ['table' => 'patients', 'ct' => 'allergies_ciphertext', 'kid' => 'CLINICAL_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
            ['table' => 'patients', 'ct' => 'medical_alerts_ciphertext', 'kid' => 'CLINICAL_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
        ];

        $sawAnyRow = false;
        $srcCount = 0;
        $dstCount = 0;

        foreach ($checks as $spec) {
            if (! $schema->hasTable($spec['table'])) {
                continue;
            }
            $cols = array_filter(['id', $spec['ct'], $spec['hmac']]);
            foreach ($connection->table($spec['table'])->whereNotNull($spec['ct'])->select($cols)->cursor() as $row) {
                $sawAnyRow = true;
                $ct = (string) $row->{$spec['ct']};
                if ($this->tryDecryptEnvelope($ct, $dstRaw[$spec['kid']]) !== null) {
                    $plaintext = $this->decryptEnvelopeStrict($ct, $dstRaw[$spec['kid']], $spec['kid']);
                    if ($spec['hmac'] !== null && $row->{$spec['hmac']} !== null) {
                        $expectedHmac = $this->computeLookupHmac($plaintext, $dstRaw[$spec['hkid']]);
                        if (! hash_equals((string) $row->{$spec['hmac']}, $expectedHmac)) {
                            throw new RuntimeException("Partial/inconsistent HMAC state on {$spec['table']}#{$row->id} ({$spec['hmac']}).");
                        }
                    }
                    $dstCount++;
                } elseif ($this->tryDecryptEnvelope($ct, $srcRaw[$spec['kid']]) !== null) {
                    $srcCount++;
                } else {
                    throw new RuntimeException("Row {$spec['table']}#{$row->id} ({$spec['ct']}) failed decryption under both source and destination keys.");
                }
            }
        }

        if ($schema->hasTable('tenant_provider_credentials')) {
            foreach ($connection->table('tenant_provider_credentials')->whereNotNull('credentials_enc')->select('id', 'credentials_enc')->cursor() as $cred) {
                $sawAnyRow = true;
                if ($this->tryDecryptProviderEnvelope((string) $cred->credentials_enc, $dstRaw['APP_KEY']) !== null) {
                    $dstCount++;
                } elseif ($this->tryDecryptProviderEnvelope((string) $cred->credentials_enc, $srcRaw['APP_KEY']) !== null) {
                    $srcCount++;
                } else {
                    throw new RuntimeException("Credential tenant_provider_credentials#{$cred->id} failed decryption under both source and destination APP_KEY.");
                }
            }
        }

        if ($destRoot !== null && $schema->hasTable('data_exports')) {
            foreach ($connection->table('data_exports')->whereNotNull('archive_path')->select('id', 'archive_path')->cursor() as $exp) {
                $rel = $this->normalizeSafeRelativePath((string) $exp->archive_path);
                $full = $this->resolveExistingContainmentPath($destRoot.'/private', $rel, false);
                if ($full !== null && is_file($full)) {
                    $sawAnyRow = true;
                    $content = (string) file_get_contents($full);
                    if ($this->tryDecryptEnvelope($content, $dstRaw['CLINICAL_ENC_KEY_V1']) !== null) {
                        $dstCount++;
                    } elseif ($this->tryDecryptEnvelope($content, $srcRaw['CLINICAL_ENC_KEY_V1']) !== null) {
                        $srcCount++;
                    } else {
                        throw new RuntimeException("Export archive data_exports#{$exp->id} failed decryption under both source and destination CLINICAL_ENC_KEY_V1.");
                    }
                }
            }
        }

        if ($srcCount > 0 && $dstCount > 0) {
            throw new RuntimeException("Partial mixed-key state detected: {$srcCount} source-encrypted and {$dstCount} destination-encrypted items.");
        }

        return $sawAnyRow && $srcCount === 0 && $dstCount > 0;
    }

    /**
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     */
    private function rekeyUsersEmail(array $srcRaw, array $dstRaw, ConnectionInterface $connection): int
    {
        $count = 0;
        foreach ($connection->table('users')->whereNotNull('email_ciphertext')->select('id', 'email_ciphertext', 'email_lookup_hmac')->cursor() as $row) {
            $email = $this->decryptEnvelopeStrict((string) $row->email_ciphertext, $srcRaw['EMAIL_ENC_KEY_V1'], 'EMAIL_ENC_KEY_V1');
            $update = [
                'email_ciphertext' => $this->encryptEnvelopeRaw($email, 'EMAIL_ENC_KEY_V1', $dstRaw['EMAIL_ENC_KEY_V1']),
                'email_lookup_hmac' => $this->computeLookupHmac($email, $dstRaw['EMAIL_LOOKUP_KEY_V1']),
            ];
            $connection->table('users')->where('id', $row->id)->update($update);
            $count++;
        }

        return $count;
    }

    /**
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     */
    private function rekeyUsersPhone(array $srcRaw, array $dstRaw, ConnectionInterface $connection): int
    {
        $count = 0;
        foreach ($connection->table('users')->whereNotNull('phone_ciphertext')->select('id', 'phone_ciphertext', 'phone_lookup_hmac')->cursor() as $row) {
            $phone = $this->decryptEnvelopeStrict((string) $row->phone_ciphertext, $srcRaw['PHONE_ENC_KEY_V1'], 'PHONE_ENC_KEY_V1');
            $connection->table('users')->where('id', $row->id)->update([
                'phone_ciphertext' => $this->encryptEnvelopeRaw($phone, 'PHONE_ENC_KEY_V1', $dstRaw['PHONE_ENC_KEY_V1']),
                'phone_lookup_hmac' => $row->phone_lookup_hmac !== null
                    ? $this->computeLookupHmac($phone, $dstRaw['PHONE_LOOKUP_KEY_V1'])
                    : null,
            ]);
            $count++;
        }

        return $count;
    }

    /**
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     */
    private function rekeyWorkforceInvitations(array $srcRaw, array $dstRaw, ConnectionInterface $connection): int
    {
        if (! $this->schemaFor($connection)->hasTable('workforce_invitations')) {
            return 0;
        }
        $count = 0;
        foreach ($connection->table('workforce_invitations')->whereNotNull('email_ciphertext')->select('id', 'email_ciphertext')->cursor() as $row) {
            $email = $this->decryptEnvelopeStrict((string) $row->email_ciphertext, $srcRaw['EMAIL_ENC_KEY_V1'], 'EMAIL_ENC_KEY_V1');
            $connection->table('workforce_invitations')->where('id', $row->id)->update([
                'email_ciphertext' => $this->encryptEnvelopeRaw($email, 'EMAIL_ENC_KEY_V1', $dstRaw['EMAIL_ENC_KEY_V1']),
                'email_lookup_hmac' => $this->computeLookupHmac($email, $dstRaw['EMAIL_LOOKUP_KEY_V1']),
            ]);
            $count++;
        }

        return $count;
    }

    /**
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     */
    private function rekeyPatientEmail(array $srcRaw, array $dstRaw, ConnectionInterface $connection): int
    {
        $count = 0;
        foreach ($connection->table('patients')->whereNotNull('email_ciphertext')->select('id', 'email_ciphertext', 'email_lookup_hmac')->cursor() as $row) {
            $email = $this->decryptEnvelopeStrict((string) $row->email_ciphertext, $srcRaw['PATIENT_EMAIL_ENC_KEY_V1'], 'PATIENT_EMAIL_ENC_KEY_V1');
            $connection->table('patients')->where('id', $row->id)->update([
                'email_ciphertext' => $this->encryptEnvelopeRaw($email, 'PATIENT_EMAIL_ENC_KEY_V1', $dstRaw['PATIENT_EMAIL_ENC_KEY_V1']),
                'email_lookup_hmac' => $row->email_lookup_hmac !== null
                    ? $this->computeLookupHmac($email, $dstRaw['PATIENT_EMAIL_LOOKUP_KEY_V1'])
                    : null,
            ]);
            $count++;
        }

        return $count;
    }

    /**
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     */
    private function rekeyPatientPhone(array $srcRaw, array $dstRaw, ConnectionInterface $connection): int
    {
        $count = 0;
        foreach ($connection->table('patients')->whereNotNull('phone_ciphertext')->select('id', 'phone_ciphertext', 'phone_lookup_hmac')->cursor() as $row) {
            $phone = $this->decryptEnvelopeStrict((string) $row->phone_ciphertext, $srcRaw['PATIENT_PHONE_ENC_KEY_V1'], 'PATIENT_PHONE_ENC_KEY_V1');
            $connection->table('patients')->where('id', $row->id)->update([
                'phone_ciphertext' => $this->encryptEnvelopeRaw($phone, 'PATIENT_PHONE_ENC_KEY_V1', $dstRaw['PATIENT_PHONE_ENC_KEY_V1']),
                'phone_lookup_hmac' => $row->phone_lookup_hmac !== null
                    ? $this->computeLookupHmac($phone, $dstRaw['PATIENT_PHONE_LOOKUP_KEY_V1'])
                    : null,
            ]);
            $count++;
        }

        return $count;
    }

    private function rekeyPatientSingleEnvelopeColumn(
        string $column,
        string $kid,
        string $srcRawKey,
        string $dstRawKey,
        ConnectionInterface $connection
    ): int {
        if (! $this->schemaFor($connection)->hasColumn('patients', $column)) {
            return 0;
        }
        $count = 0;
        foreach ($connection->table('patients')->whereNotNull($column)->select('id', $column)->cursor() as $row) {
            $plaintext = $this->decryptEnvelopeStrict((string) $row->{$column}, $srcRawKey, $kid);
            $connection->table('patients')->where('id', $row->id)->update([
                $column => $this->encryptEnvelopeRaw($plaintext, $kid, $dstRawKey),
            ]);
            $count++;
        }

        return $count;
    }

    private function rekeyProviderCredentials(string $srcAppRawKey, string $dstAppRawKey, ConnectionInterface $connection): int
    {
        if (! $this->schemaFor($connection)->hasTable('tenant_provider_credentials')) {
            return 0;
        }

        $count = 0;
        foreach ($connection->table('tenant_provider_credentials')->whereNotNull('credentials_enc')->select('id', 'credentials_enc')->cursor() as $row) {
            $decoded = $this->decryptProviderEnvelope((string) $row->credentials_enc, $srcAppRawKey);
            $newEnvelope = $this->encryptProviderEnvelope(
                $decoded['payload'],
                $dstAppRawKey,
                $decoded['credential_version'],
                $decoded['key_version']
            );
            $connection->table('tenant_provider_credentials')->where('id', $row->id)->update([
                'credentials_enc' => $newEnvelope,
            ]);
            $count++;
        }

        return $count;
    }

    /**
     * @param  array<int, array{id: int, checksum: string, file_size_bytes: int}>  $exportUpdates
     */
    private function updateRekeyedExportsInDatabase(array $exportUpdates, ConnectionInterface $connection): int
    {
        if (! $this->schemaFor($connection)->hasTable('data_exports')) {
            return 0;
        }

        $count = 0;
        foreach ($exportUpdates as $upd) {
            $connection->table('data_exports')->where('id', $upd['id'])->update([
                'checksum' => $upd['checksum'],
                'file_size_bytes' => $upd['file_size_bytes'],
            ]);
            $count++;
        }

        return $count;
    }

    /**
     * @return array<string, mixed>
     */
    private function sanitizeStagingOnlyArtifacts(ConnectionInterface $connection): array
    {
        $schema = $this->schemaFor($connection);

        $trustDeleted = 0;
        if ($schema->hasTable('satellite_pairing_trust')) {
            $trustDeleted = (int) $connection->table('satellite_pairing_trust')
                ->where(function ($q) {
                    $q->where('environment', 'staging')
                        ->orWhere('central_issuer', 'like', '%staging%');
                })
                ->delete();
        }

        $pushCleared = 0;
        if ($schema->hasTable('push_subscriptions')) {
            $pushCleared = (int) $connection->table('push_subscriptions')->count();
            $connection->table('push_subscriptions')->delete();
        }

        $stagingDomainsCleared = 0;
        if ($schema->hasTable('tenants') && $schema->hasColumn('tenants', 'custom_domain')) {
            $stagingDomainsCleared = (int) $connection->table('tenants')
                ->whereNotNull('custom_domain')
                ->where(function ($q) {
                    $q->where('custom_domain', 'like', '%staging%')
                        ->orWhere('custom_domain', 'like', '%localhost%')
                        ->orWhere('custom_domain', 'like', '%127.0.0.1%');
                })
                ->update(['custom_domain' => null]);
        }

        $clearedEphemeral = [];
        foreach (self::EPHEMERAL_TABLES as $table) {
            if (in_array($table, ['push_subscriptions', 'satellite_pairing_trust'], true)) {
                continue;
            }
            if ($schema->hasTable($table)) {
                $clearedEphemeral[$table] = (int) $connection->table($table)->count();
                $connection->table($table)->delete();
            }
        }

        return [
            'satellite_pairing_trust_cleared' => $trustDeleted,
            'push_subscriptions_cleared' => $pushCleared,
            'staging_custom_domains_cleared' => $stagingDomainsCleared,
            'ephemeral_tables_cleared' => $clearedEphemeral,
        ];
    }

    private function hasStagingCustomDomains(ConnectionInterface $connection): bool
    {
        if (! $this->schemaFor($connection)->hasColumn('tenants', 'custom_domain')) {
            return false;
        }

        return $connection->table('tenants')
            ->whereNotNull('custom_domain')
            ->where(function ($q) {
                $q->where('custom_domain', 'like', '%staging%')
                    ->orWhere('custom_domain', 'like', '%localhost%')
                    ->orWhere('custom_domain', 'like', '%127.0.0.1%');
            })
            ->exists();
    }

    /**
     * @param  array<string, string>  $srcRaw
     */
    private function verifySourceDatabaseDecryptsCleanly(array $srcRaw, ConnectionInterface $connection): void
    {
        $schema = $this->schemaFor($connection);
        $specs = [
            ['table' => 'users', 'ct' => 'email_ciphertext', 'kid' => 'EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'users', 'ct' => 'phone_ciphertext', 'kid' => 'PHONE_ENC_KEY_V1', 'hmac' => 'phone_lookup_hmac', 'hkid' => 'PHONE_LOOKUP_KEY_V1'],
            ['table' => 'workforce_invitations', 'ct' => 'email_ciphertext', 'kid' => 'EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'email_ciphertext', 'kid' => 'PATIENT_EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'PATIENT_EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'phone_ciphertext', 'kid' => 'PATIENT_PHONE_ENC_KEY_V1', 'hmac' => 'phone_lookup_hmac', 'hkid' => 'PATIENT_PHONE_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'emergency_contact_phone_ciphertext', 'kid' => 'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
            ['table' => 'patients', 'ct' => 'allergies_ciphertext', 'kid' => 'CLINICAL_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
            ['table' => 'patients', 'ct' => 'medical_alerts_ciphertext', 'kid' => 'CLINICAL_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
        ];

        foreach ($specs as $spec) {
            if (! $schema->hasTable($spec['table'])) {
                continue;
            }
            $cols = array_filter(['id', $spec['ct'], $spec['hmac']]);
            foreach ($connection->table($spec['table'])->whereNotNull($spec['ct'])->select($cols)->cursor() as $row) {
                $this->decryptEnvelopeStrict((string) $row->{$spec['ct']}, $srcRaw[$spec['kid']], $spec['kid']);
            }
        }

        if ($schema->hasTable('tenant_provider_credentials')) {
            foreach ($connection->table('tenant_provider_credentials')->whereNotNull('credentials_enc')->select('id', 'credentials_enc')->cursor() as $cred) {
                $this->decryptProviderEnvelope((string) $cred->credentials_enc, $srcRaw['APP_KEY']);
            }
        }
    }

    /**
     * @param  array<string, string>  $dstRaw
     */
    private function verifyDestinationDatabaseCrypto(array $dstRaw, Encrypter $dstEncrypter, ConnectionInterface $connection): void
    {
        $schema = $this->schemaFor($connection);
        $specs = [
            ['table' => 'users', 'ct' => 'email_ciphertext', 'kid' => 'EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'users', 'ct' => 'phone_ciphertext', 'kid' => 'PHONE_ENC_KEY_V1', 'hmac' => 'phone_lookup_hmac', 'hkid' => 'PHONE_LOOKUP_KEY_V1'],
            ['table' => 'workforce_invitations', 'ct' => 'email_ciphertext', 'kid' => 'EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'email_ciphertext', 'kid' => 'PATIENT_EMAIL_ENC_KEY_V1', 'hmac' => 'email_lookup_hmac', 'hkid' => 'PATIENT_EMAIL_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'phone_ciphertext', 'kid' => 'PATIENT_PHONE_ENC_KEY_V1', 'hmac' => 'phone_lookup_hmac', 'hkid' => 'PATIENT_PHONE_LOOKUP_KEY_V1'],
            ['table' => 'patients', 'ct' => 'emergency_contact_phone_ciphertext', 'kid' => 'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
            ['table' => 'patients', 'ct' => 'allergies_ciphertext', 'kid' => 'CLINICAL_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
            ['table' => 'patients', 'ct' => 'medical_alerts_ciphertext', 'kid' => 'CLINICAL_ENC_KEY_V1', 'hmac' => null, 'hkid' => null],
        ];

        foreach ($specs as $spec) {
            if (! $schema->hasTable($spec['table'])) {
                continue;
            }
            $cols = array_filter(['id', $spec['ct'], $spec['hmac']]);
            foreach ($connection->table($spec['table'])->whereNotNull($spec['ct'])->select($cols)->cursor() as $row) {
                $pt = $this->decryptEnvelopeStrict((string) $row->{$spec['ct']}, $dstRaw[$spec['kid']], $spec['kid']);
                if ($spec['hmac'] !== null && $row->{$spec['hmac']} !== null) {
                    $expectedHmac = $this->computeLookupHmac($pt, $dstRaw[$spec['hkid']]);
                    if (! hash_equals((string) $row->{$spec['hmac']}, $expectedHmac)) {
                        throw new RuntimeException("Post-rekey HMAC mismatch on {$spec['table']}#{$row->id} ({$spec['hmac']}).");
                    }
                }
            }
        }

        if ($schema->hasTable('tenant_provider_credentials')) {
            foreach ($connection->table('tenant_provider_credentials')->whereNotNull('credentials_enc')->select('id', 'credentials_enc')->cursor() as $row) {
                $this->decryptProviderEnvelope((string) $row->credentials_enc, $dstRaw['APP_KEY']);
            }
        }

        if ($schema->hasTable('satellite_pairing_trust')) {
            $stagingRemaining = $connection->table('satellite_pairing_trust')
                ->where(function ($q) {
                    $q->where('environment', 'staging')
                        ->orWhere('central_issuer', 'like', '%staging%');
                })
                ->exists();
            if ($stagingRemaining) {
                throw new RuntimeException('Staging satellite_pairing_trust row survived sanitization.');
            }
        }

        if ($schema->hasTable('push_subscriptions') && $connection->table('push_subscriptions')->count() > 0) {
            throw new RuntimeException('Staging push_subscriptions rows survived sanitization.');
        }

        // Smoke-check destination Encrypter round-trip for APP_KEY-dependent features (SSE / Crypt)
        if ($dstEncrypter->decryptString($dstEncrypter->encryptString('dentra-app-key-check')) !== 'dentra-app-key-check') {
            throw new RuntimeException('Destination APP_KEY Encrypter self-check failed.');
        }
    }

    /**
     * Build staged directory under destRoot containing verified storage copies & re-encrypted active exports.
     *
     * @return array<string, mixed>
     */
    private function stageStorageMigration(
        string $sourceRoot,
        string $destRoot,
        string $srcClinicalKey,
        string $dstClinicalKey,
        ConnectionInterface $connection,
        bool $strictOrphanStorage = false
    ): array {
        $schema = $this->schemaFor($connection);
        $runId = date('Ymd_His').'_'.Str::lower(Str::random(8));
        $workDir = $destRoot.'/.prod_migration_'.$runId;
        $stageDir = $workDir.'/staged';
        $backupDir = $workDir.'/backup';

        if (! mkdir($stageDir, 0770, true) || ! mkdir($backupDir, 0770, true)) {
            throw new RuntimeException("Unable to create storage staging directories inside '{$destRoot}'.");
        }

        $markerPath = $workDir.'/commit-marker.json';
        $sourceFiles = $this->enumerateSafeStorageFiles($sourceRoot);
        $exportByRelativePath = [];
        $expiredWithoutFile = [];

        if ($schema->hasTable('data_exports')) {
            foreach ($connection->table('data_exports')->get() as $exp) {
                if (empty($exp->archive_path)) {
                    $expiredWithoutFile[] = [
                        'id' => (int) $exp->id,
                        'tenant_id' => (int) $exp->tenant_id,
                        'status' => (string) $exp->status,
                    ];

                    continue;
                }

                $safeArchive = $this->normalizeSafeRelativePath((string) $exp->archive_path);
                $fullRel = 'private/'.$safeArchive;
                $srcPath = $this->resolveExistingContainmentPath($sourceRoot, $fullRel, false);
                $isExpired = ! empty($exp->expires_at) && strtotime((string) $exp->expires_at) <= time();

                if ($srcPath === null || ! is_file($srcPath)) {
                    if ($isExpired) {
                        $expiredWithoutFile[] = [
                            'id' => (int) $exp->id,
                            'tenant_id' => (int) $exp->tenant_id,
                            'status' => 'expired_missing_file',
                        ];

                        continue;
                    }
                    throw new RuntimeException("Missing active encrypted export on disk: data_exports#{$exp->id} ({$fullRel}).");
                }

                $exportByRelativePath[$fullRel] = $exp;
            }
        }

        // Verify all visit_attachments exist cleanly on source disk with expected file_size before copying
        if ($schema->hasTable('visit_attachments')) {
            foreach ($connection->table('visit_attachments')->select('id', 'file_path', 'file_size')->cursor() as $att) {
                $safeAtt = $this->normalizeSafeRelativePath((string) $att->file_path);
                $fullRel = 'private/'.$safeAtt;
                $srcAtt = $this->resolveExistingContainmentPath($sourceRoot, $fullRel, false);
                if ($srcAtt === null || ! is_file($srcAtt)) {
                    throw new RuntimeException("Missing visit_attachment file on source disk: visit_attachments#{$att->id} ({$fullRel}).");
                }
                if (isset($att->file_size) && (int) $att->file_size > 0 && (int) filesize($srcAtt) !== (int) $att->file_size) {
                    throw new RuntimeException("File size mismatch for visit_attachments#{$att->id} ({$fullRel}).");
                }
            }
        }

        $orphanFiles = $this->findOrphanPrivateFilesFromMap($sourceFiles, $connection);
        if ($strictOrphanStorage && $orphanFiles !== []) {
            throw new RuntimeException('Unreferenced orphan private files detected on source storage: '.count($orphanFiles));
        }

        $copiedFiles = [];
        $exportUpdates = [];
        $fileManifest = [];

        foreach ($sourceFiles as $relPath => $absSourcePath) {
            $stagedTarget = $stageDir.'/'.$relPath;
            $parentDir = dirname($stagedTarget);
            if (! is_dir($parentDir) && ! mkdir($parentDir, 0770, true)) {
                throw new RuntimeException("Unable to create staged parent directory for '{$relPath}'.");
            }

            $sourceSha = (string) hash_file('sha256', $absSourcePath);
            $sourceSize = (int) filesize($absSourcePath);

            if (isset($exportByRelativePath[$relPath])) {
                $exp = $exportByRelativePath[$relPath];
                $rawEnvelope = (string) file_get_contents($absSourcePath);
                $plaintextJson = $this->decryptEnvelopeStrict($rawEnvelope, $srcClinicalKey, 'CLINICAL_ENC_KEY_V1');

                // Validate JSON format integrity before re-encrypting
                json_decode($plaintextJson, true, 512, JSON_THROW_ON_ERROR);

                $destEnvelope = $this->encryptEnvelopeRaw($plaintextJson, 'CLINICAL_ENC_KEY_V1', $dstClinicalKey);
                $roundTrip = $this->decryptEnvelopeStrict($destEnvelope, $dstClinicalKey, 'CLINICAL_ENC_KEY_V1');
                if ($roundTrip !== $plaintextJson) {
                    throw new RuntimeException("Export destination round-trip verification failed for '{$relPath}'.");
                }

                if (file_put_contents($stagedTarget, $destEnvelope) === false) {
                    throw new RuntimeException("Failed writing staged re-encrypted export '{$relPath}'.");
                }

                $destSha = (string) hash('sha256', $destEnvelope);
                $destSize = strlen($destEnvelope);
                $exportUpdates[] = [
                    'id' => (int) $exp->id,
                    'checksum' => $destSha,
                    'file_size_bytes' => $destSize,
                ];
                $copiedFiles[] = $relPath;
                $fileManifest[] = [
                    'path' => $relPath,
                    'kind' => 'encrypted_export',
                    'source_sha256' => $sourceSha,
                    'dest_sha256' => $destSha,
                    'source_bytes' => $sourceSize,
                    'dest_bytes' => $destSize,
                ];
            } else {
                if (! copy($absSourcePath, $stagedTarget)) {
                    throw new RuntimeException("Failed copying storage file '{$relPath}' into staging area.");
                }
                $destSha = (string) hash_file('sha256', $stagedTarget);
                if (! hash_equals($sourceSha, $destSha)) {
                    throw new RuntimeException("Checksum mismatch after staging file copy '{$relPath}'.");
                }
                $copiedFiles[] = $relPath;
                $fileManifest[] = [
                    'path' => $relPath,
                    'kind' => str_starts_with($relPath, 'public/') ? 'public_asset' : 'private_clinical_file',
                    'source_sha256' => $sourceSha,
                    'dest_sha256' => $destSha,
                    'source_bytes' => $sourceSize,
                    'dest_bytes' => (int) filesize($stagedTarget),
                ];
            }
        }

        file_put_contents($markerPath, json_encode([
            'run_id' => $runId,
            'status' => 'staged',
            'created_at' => date('c'),
            'files_count' => count($copiedFiles),
        ], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));

        return [
            'run_id' => $runId,
            'work_dir' => $workDir,
            'stage_dir' => $stageDir,
            'backup_dir' => $backupDir,
            'marker_path' => $markerPath,
            'source_root' => $sourceRoot,
            'dest_root' => $destRoot,
            'copied_files' => $copiedFiles,
            'newly_created' => [],
            'overwritten_backups' => [],
            'export_updates' => $exportUpdates,
            'expired_without_file' => $expiredWithoutFile,
            'orphan_files' => $orphanFiles,
            'file_manifest' => $fileManifest,
        ];
    }

    /**
     * Validate storage files, export archives, and visit attachments read-only for dry-run inspection.
     *
     * @return array<string, mixed>
     */
    private function verifySourceStorageReadOnly(
        string $sourceRoot,
        ConnectionInterface $connection,
        string $srcClinicalKey,
        bool $strictOrphanStorage
    ): array {
        $schema = $this->schemaFor($connection);
        $sourceFiles = $this->enumerateSafeStorageFiles($sourceRoot);
        $exportsVerified = 0;
        $expiredWithoutFile = 0;

        if ($schema->hasTable('data_exports')) {
            foreach ($connection->table('data_exports')->get() as $exp) {
                if (empty($exp->archive_path)) {
                    $expiredWithoutFile++;

                    continue;
                }
                $fullRel = 'private/'.$this->normalizeSafeRelativePath((string) $exp->archive_path);
                $srcPath = $this->resolveExistingContainmentPath($sourceRoot, $fullRel, false);
                $isExpired = ! empty($exp->expires_at) && strtotime((string) $exp->expires_at) <= time();
                if ($srcPath === null || ! is_file($srcPath)) {
                    if ($isExpired) {
                        $expiredWithoutFile++;

                        continue;
                    }
                    throw new RuntimeException("Missing active encrypted export on disk: data_exports#{$exp->id} ({$fullRel}).");
                }
                $this->decryptEnvelopeStrict((string) file_get_contents($srcPath), $srcClinicalKey, 'CLINICAL_ENC_KEY_V1');
                $exportsVerified++;
            }
        }

        $attachments = $this->verifyVisitAttachmentsOnDisk($sourceRoot, $connection);
        $orphanFiles = $this->findOrphanPrivateFilesFromMap($sourceFiles, $connection);
        if ($strictOrphanStorage && $orphanFiles !== []) {
            throw new RuntimeException('Unreferenced orphan private files detected on source storage: '.count($orphanFiles));
        }

        return [
            'files_scanned' => count($sourceFiles),
            'exports_active_verified' => $exportsVerified,
            'exports_expired_without_file' => $expiredWithoutFile,
            'orphan_files' => $orphanFiles,
            'visit_attachments' => $attachments,
        ];
    }

    /**
     * @param  array<string, string>  $storageFiles
     * @return array<int, string>
     */
    private function findOrphanPrivateFilesFromMap(array $storageFiles, ConnectionInterface $connection): array
    {
        $schema = $this->schemaFor($connection);
        $tracked = [];

        if ($schema->hasTable('visit_attachments')) {
            foreach ($connection->table('visit_attachments')->select('file_path')->cursor() as $att) {
                $tracked['private/'.$this->normalizeSafeRelativePath((string) $att->file_path)] = true;
            }
        }
        if ($schema->hasTable('data_exports')) {
            foreach ($connection->table('data_exports')->whereNotNull('archive_path')->select('archive_path')->cursor() as $exp) {
                $tracked['private/'.$this->normalizeSafeRelativePath((string) $exp->archive_path)] = true;
            }
        }

        $orphans = [];
        foreach (array_keys($storageFiles) as $rel) {
            if (str_starts_with($rel, 'private/') && ! isset($tracked[$rel])) {
                $orphans[] = $rel;
            }
        }

        return $orphans;
    }

    /**
     * @return array<int, string>
     */
    private function findOrphanPrivateFiles(string $root, ConnectionInterface $connection): array
    {
        return $this->findOrphanPrivateFilesFromMap($this->enumerateSafeStorageFiles($root), $connection);
    }

    /**
     * @param  array<string, mixed>  $staged
     */
    private function applyStagedStorage(array &$staged): void
    {
        $destRoot = $staged['dest_root'];
        $stageDir = $staged['stage_dir'];
        $backupDir = $staged['backup_dir'];

        foreach ($staged['copied_files'] as $relPath) {
            $src = $stageDir.'/'.$relPath;
            $dst = $destRoot.'/'.$relPath;
            $dstParent = dirname($dst);
            if (! is_dir($dstParent) && ! mkdir($dstParent, 0775, true)) {
                throw new RuntimeException("Failed creating destination directory for '{$relPath}'.");
            }

            if (is_link($dst)) {
                throw new RuntimeException("Refusing to overwrite symlink at destination '{$relPath}'.");
            }

            if (file_exists($dst)) {
                $bak = $backupDir.'/'.$relPath;
                $bakParent = dirname($bak);
                if (! is_dir($bakParent) && ! mkdir($bakParent, 0770, true)) {
                    throw new RuntimeException("Failed creating backup directory for '{$relPath}'.");
                }
                if (! copy($dst, $bak)) {
                    throw new RuntimeException("Failed backing up existing destination file '{$relPath}'.");
                }
                $staged['overwritten_backups'][] = $relPath;
            } else {
                $staged['newly_created'][] = $relPath;
            }

            if (! copy($src, $dst)) {
                throw new RuntimeException("Failed applying staged file '{$relPath}' to '{$dst}'.");
            }
        }

        file_put_contents($staged['marker_path'], json_encode([
            'run_id' => $staged['run_id'],
            'status' => 'files_applied',
            'updated_at' => date('c'),
        ], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));
    }

    /**
     * @param  array<string, mixed>  $staged
     */
    private function finalizeStagedStorage(array $staged): void
    {
        file_put_contents($staged['marker_path'], json_encode([
            'run_id' => $staged['run_id'],
            'status' => 'committed',
            'committed_at' => date('c'),
        ], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR));

        $this->deleteDirectoryRecursive($staged['work_dir']);
    }

    /**
     * @param  array<string, mixed>  $staged
     */
    private function rollbackStagedStorage(array $staged, string $reason): void
    {
        $destRoot = $staged['dest_root'];
        $backupDir = $staged['backup_dir'];

        foreach ($staged['overwritten_backups'] as $relPath) {
            $bak = $backupDir.'/'.$relPath;
            $dst = $destRoot.'/'.$relPath;
            if (is_file($bak)) {
                @copy($bak, $dst);
            }
        }

        foreach ($staged['newly_created'] as $relPath) {
            $dst = $destRoot.'/'.$relPath;
            if (is_file($dst)) {
                @unlink($dst);
            }
        }

        @file_put_contents($staged['marker_path'], json_encode([
            'run_id' => $staged['run_id'],
            'status' => 'rolled_back',
            'reason' => $reason,
            'rolled_back_at' => date('c'),
        ], JSON_PRETTY_PRINT));
    }

    /**
     * @return array<string, mixed>
     */
    private function verifyVisitAttachmentsOnDisk(string $destRoot, ConnectionInterface $connection): array
    {
        if (! $this->schemaFor($connection)->hasTable('visit_attachments')) {
            return ['checked' => 0, 'verified' => 0, 'items' => []];
        }

        $items = [];
        $checked = 0;
        $verified = 0;
        $hasScanStatus = $this->schemaFor($connection)->hasColumn('visit_attachments', 'scan_status');
        $hasSha256 = $this->schemaFor($connection)->hasColumn('visit_attachments', 'sha256');
        $selectCols = ['id', 'tenant_id', 'file_path', 'file_size'];
        if ($hasScanStatus) {
            $selectCols[] = 'scan_status';
        }
        if ($hasSha256) {
            $selectCols[] = 'sha256';
        }

        foreach ($connection->table('visit_attachments')->select($selectCols)->cursor() as $att) {
            $checked++;
            $rel = 'private/'.$this->normalizeSafeRelativePath((string) $att->file_path);
            $full = $this->resolveExistingContainmentPath($destRoot, $rel, false);
            if ($full === null || ! is_file($full)) {
                throw new RuntimeException("Destination visit_attachment#{$att->id} missing at '{$rel}'.");
            }
            if ($hasScanStatus && ($att->scan_status ?? 'pending') !== 'clean') {
                throw new RuntimeException("Destination visit_attachment#{$att->id} is not scanned clean (scan_status=".(string) ($att->scan_status ?? 'null').').');
            }
            $computedSha256 = (string) hash_file('sha256', $full);
            if ($hasSha256 && ! empty($att->sha256) && ! hash_equals((string) $att->sha256, $computedSha256)) {
                throw new RuntimeException("Destination visit_attachment#{$att->id} SHA-256 mismatch.");
            }
            $verified++;
            $items[] = [
                'id' => (int) $att->id,
                'tenant_id' => (int) $att->tenant_id,
                'path' => $rel,
                'bytes' => (int) filesize($full),
                'sha256' => $computedSha256,
            ];
        }

        return [
            'checked' => $checked,
            'verified' => $verified,
            'items' => $items,
        ];
    }

    /**
     * @return array<string, string>
     */
    private function enumerateSafeStorageFiles(string $root): array
    {
        $files = [];
        $iterator = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::SELF_FIRST
        );

        foreach ($iterator as $item) {
            /** @var \SplFileInfo $item */
            $pathName = $item->getPathname();
            if ($item->isLink()) {
                throw new RuntimeException("Refusing symlink inside storage migration root: {$pathName}");
            }

            $rel = ltrim(str_replace('\\', '/', substr($pathName, strlen($root))), '/');
            if ($rel === '' || str_starts_with($rel, '.prod_migration_') || str_starts_with($rel, 'framework/') || str_starts_with($rel, 'logs/') || $rel === '.gitignore') {
                continue;
            }

            $real = realpath($pathName);
            if ($real === false || ! str_starts_with($real, $root.'/') && $real !== $root) {
                throw new RuntimeException("Path escapes storage root: {$pathName}");
            }

            if ($item->isFile()) {
                $files[$this->normalizeSafeRelativePath($rel)] = $real;
            }
        }

        ksort($files);

        return $files;
    }

    private function assertSafeDirectoryRoot(string $dir, string $label): string
    {
        if (is_link($dir)) {
            throw new RuntimeException("Refusing symlink directory for '{$label}'.");
        }
        $real = realpath($dir);
        if ($real === false || ! is_dir($real)) {
            throw new RuntimeException("Directory '{$label}' does not exist: {$dir}");
        }

        return rtrim($real, '/');
    }

    private function ensureSafeDirectoryRoot(string $dir, string $label): string
    {
        if (! file_exists($dir) && ! mkdir($dir, 0775, true)) {
            throw new RuntimeException("Unable to create '{$label}' directory: {$dir}");
        }

        return $this->assertSafeDirectoryRoot($dir, $label);
    }

    private function normalizeSafeRelativePath(string $path): string
    {
        if ($path === '' || str_contains($path, "\0") || str_contains($path, '\\') || str_starts_with($path, '/')) {
            throw new RuntimeException("Unsafe relative storage path rejected: {$path}");
        }

        $segments = explode('/', $path);
        foreach ($segments as $seg) {
            if ($seg === '' || $seg === '.' || $seg === '..') {
                throw new RuntimeException("Traversal or empty segment in storage path rejected: {$path}");
            }
        }

        return implode('/', $segments);
    }

    private function resolveExistingContainmentPath(string $baseDir, string $relativePath, bool $mustExist = true): ?string
    {
        $baseReal = realpath($baseDir);
        if ($baseReal === false) {
            return null;
        }
        $candidate = $baseReal.'/'.$relativePath;
        if (is_link($candidate)) {
            throw new RuntimeException("Refusing symlink target inside storage: {$candidate}");
        }
        $real = realpath($candidate);
        if ($real === false) {
            if ($mustExist) {
                throw new RuntimeException("Missing file at '{$candidate}'.");
            }

            return null;
        }
        if (! str_starts_with($real, $baseReal.'/')) {
            throw new RuntimeException("Path escapes root boundary: {$candidate}");
        }

        return $real;
    }

    private function deleteDirectoryRecursive(string $dir): void
    {
        if (! is_dir($dir)) {
            return;
        }
        $items = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($items as $item) {
            /** @var \SplFileInfo $item */
            if ($item->isDir() && ! $item->isLink()) {
                @rmdir($item->getPathname());
            } else {
                @unlink($item->getPathname());
            }
        }
        @rmdir($dir);
    }

    private function tryDecryptEnvelope(string $envelopeJson, string $rawKey): ?string
    {
        try {
            return $this->decryptEnvelopeStrict($envelopeJson, $rawKey);
        } catch (Throwable) {
            return null;
        }
    }

    private function decryptEnvelopeStrict(string $envelopeJson, string $rawKey, ?string $expectedKid = null): string
    {
        $data = json_decode($envelopeJson, true);
        if (
            ! is_array($data)
            || (array_key_exists('v', $data) && $data['v'] !== 1)
            || ($data['alg'] ?? null) !== 'AES-256-GCM'
            || ! is_string($data['kid'] ?? null)
            || ! is_string($data['nonce'] ?? null)
            || ! is_string($data['ct'] ?? null)
            || ! is_string($data['tag'] ?? null)
        ) {
            throw new RuntimeException('Invalid cryptographic envelope format.');
        }

        if ($expectedKid !== null && $data['kid'] !== $expectedKid) {
            throw new RuntimeException("Unexpected envelope kid '{$data['kid']}'; expected '{$expectedKid}'.");
        }

        $nonce = base64_decode($data['nonce'], true);
        $ct = base64_decode($data['ct'], true);
        $tag = base64_decode($data['tag'], true);
        if ($nonce === false || $ct === false || $tag === false || strlen($nonce) !== 12 || strlen($tag) !== 16) {
            throw new RuntimeException('Corrupted AES-256-GCM envelope parameters.');
        }

        $plaintext = openssl_decrypt($ct, 'aes-256-gcm', $rawKey, OPENSSL_RAW_DATA, $nonce, $tag);
        if ($plaintext === false) {
            throw new RuntimeException('AES-256-GCM decryption failed.');
        }

        return $plaintext;
    }

    private function encryptEnvelopeRaw(string $plaintext, string $kid, string $rawKey): string
    {
        $nonce = random_bytes(12);
        $tag = '';
        $ct = openssl_encrypt($plaintext, 'aes-256-gcm', $rawKey, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        if ($ct === false) {
            throw new RuntimeException('AES-256-GCM encryption failed.');
        }

        return json_encode([
            'v' => 1,
            'alg' => 'AES-256-GCM',
            'kid' => $kid,
            'nonce' => base64_encode($nonce),
            'ct' => base64_encode($ct),
            'tag' => base64_encode($tag),
        ], JSON_THROW_ON_ERROR);
    }

    private function computeLookupHmac(string $value, string $rawKey): string
    {
        return hash_hmac('sha256', strtolower(trim($value)), $rawKey);
    }

    /**
     * @return array{payload: array<string, mixed>, credential_version: int, key_version: string}|null
     */
    private function tryDecryptProviderEnvelope(string $envelopeJson, string $appRawKey): ?array
    {
        try {
            return $this->decryptProviderEnvelope($envelopeJson, $appRawKey);
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Matches CredentialEncryptionService envelope format exactly without reading global config('app.key').
     *
     * @return array{payload: array<string, mixed>, credential_version: int, key_version: string}
     */
    private function decryptProviderEnvelope(string $envelopeJson, string $appRawKey): array
    {
        $envelope = json_decode($envelopeJson, true, 512, JSON_THROW_ON_ERROR);
        if (! is_array($envelope) || ($envelope['alg'] ?? '') !== 'AES-256-GCM') {
            throw new RuntimeException('Unsupported provider credential envelope format.');
        }

        $keyVersion = is_string($envelope['key_version'] ?? null)
            ? $envelope['key_version']
            : CredentialEncryptionService::DEFAULT_KEY_VERSION;
        $credVersion = (int) ($envelope['credential_version'] ?? 1);
        $masterKey = hash('sha256', $appRawKey.':'.$keyVersion, true);

        $iv = is_string($envelope['iv'] ?? null) ? base64_decode($envelope['iv'], true) : false;
        $tag = is_string($envelope['tag'] ?? null) ? base64_decode($envelope['tag'], true) : false;
        $ct = is_string($envelope['ciphertext'] ?? null) ? base64_decode($envelope['ciphertext'], true) : false;
        if ($iv === false || $tag === false || $ct === false || strlen($iv) !== 12 || strlen($tag) !== 16 || $ct === '') {
            throw new RuntimeException('Malformed provider credential encryption envelope.');
        }

        $plaintext = openssl_decrypt($ct, 'aes-256-gcm', $masterKey, OPENSSL_RAW_DATA, $iv, $tag);
        if ($plaintext === false) {
            throw new RuntimeException('Provider credential decryption failed.');
        }

        $payload = json_decode($plaintext, true, 512, JSON_THROW_ON_ERROR);
        if (! is_array($payload)) {
            throw new RuntimeException('Invalid provider credential payload.');
        }

        return [
            'payload' => $payload,
            'credential_version' => $credVersion,
            'key_version' => $keyVersion,
        ];
    }

    /**
     * @param  array<string, mixed>  $credentials
     */
    private function encryptProviderEnvelope(
        array $credentials,
        string $appRawKey,
        int $credentialVersion,
        string $keyVersion
    ): string {
        $masterKey = hash('sha256', $appRawKey.':'.$keyVersion, true);
        $iv = random_bytes(12);
        $tag = '';
        $plaintext = json_encode($credentials, JSON_THROW_ON_ERROR);
        $ct = openssl_encrypt($plaintext, 'aes-256-gcm', $masterKey, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
        if ($ct === false) {
            throw new RuntimeException('Failed encrypting provider credentials.');
        }

        return json_encode([
            'alg' => 'AES-256-GCM',
            'key_purpose' => 'provider_credential',
            'key_version' => $keyVersion,
            'credential_version' => $credentialVersion,
            'iv' => base64_encode($iv),
            'tag' => base64_encode($tag),
            'ciphertext' => base64_encode($ct),
        ], JSON_THROW_ON_ERROR);
    }
}
