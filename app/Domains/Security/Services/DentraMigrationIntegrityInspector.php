<?php

declare(strict_types=1);

namespace App\Domains\Security\Services;

use Illuminate\Database\ConnectionInterface;
use Illuminate\Database\Schema\Builder as SchemaBuilder;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

class DentraMigrationIntegrityInspector
{
    /**
     * All 69 persistent business, clinical, financial, consent, audit, and config tables across DENTRA.
     *
     * @var array<int, string>
     */
    public const PERSISTENT_TABLES = [
        'tenants',
        'users',
        'external_identities',
        'branches',
        'tenant_subscriptions',
        'custom_roles',
        'tenant_memberships',
        'branch_memberships',
        'dentist_profiles',
        'workforce_invitations',
        'dentist_schedules',
        'tenant_provider_configs',
        'clinic_packages',
        'procedure_templates',
        'notification_templates',
        'tenant_chart_sequences',
        'tenant_invoice_sequences',
        'tenant_message_quotas',
        'tenant_provider_credentials',
        'households',
        'patients',
        'household_members',
        'patient_branch_assignments',
        'patient_doctor_assignments',
        'patient_release_logs',
        'patient_portal_delegations',
        'appointments',
        'appointment_status_histories',
        'appointment_reschedule_requests',
        'patient_availability_invitations',
        'patient_portal_invitations',
        'walk_in_intakes',
        'queue_ticket_counters',
        'queue_tickets',
        'patient_visits',
        'dentist_chair_sessions',
        'clinical_notes',
        'clinical_note_amendments',
        'patient_tooth_records',
        'visit_treatment_ledgers',
        'ledger_edit_logs',
        'treatment_plan_items',
        'visit_attachments',
        'patient_packages',
        'package_payments',
        'invoices',
        'invoice_items',
        'payment_transactions',
        'clinical_follow_ups',
        'clinical_followup_logs',
        'action_items',
        'action_item_events',
        'communication_consents',
        'communication_consent_events',
        'user_notification_preferences',
        'notifications',
        'notification_deliveries',
        'reminder_instances',
        'provider_delivery_events',
        'platform_support_tickets',
        'platform_support_messages',
        'legacy_id_crosswalks',
        'security_audit_events',
        'dentist_status_logs',
        'queue_assignment_logs',
        'data_exports',
        'platform_incidents',
        'platform_incident_updates',
        'tenant_support_access_grants',
    ];

    /**
     * All 16 ephemeral, queue, cache, push, bearer-token, and staging-pairing tables scrubbed during migration.
     *
     * @var array<int, string>
     */
    public const EPHEMERAL_TABLES = [
        'sessions',
        'cache',
        'cache_locks',
        'jobs',
        'failed_jobs',
        'job_batches',
        'password_reset_tokens',
        'personal_access_tokens',
        'appointment_tokens',
        'push_subscriptions',
        'satellite_pairing_trust',
        'satellite_connection_logs',
        'sse_events',
        'calendar_change_events',
        'processed_webhook_events',
        'appointment_idempotency_keys',
    ];

    /**
     * System schema tables outside migration mutation.
     *
     * @var array<int, string>
     */
    public const SYSTEM_TABLES = [
        'migrations',
    ];

    /**
     * Strict relational parent checks: [childTable, childCol, parentTable, nullable, enforceSameTenant].
     *
     * @var array<int, array{0: string, 1: string, 2: string, 3: bool, 4: bool}>
     */
    private const FOREIGN_KEY_RULES = [
        ['branches', 'tenant_id', 'tenants', false, false],
        ['tenant_memberships', 'tenant_id', 'tenants', false, false],
        ['tenant_memberships', 'user_id', 'users', false, false],
        ['branch_memberships', 'tenant_id', 'tenants', false, false],
        ['branch_memberships', 'branch_id', 'branches', false, true],
        ['branch_memberships', 'user_id', 'users', false, false],
        ['tenant_subscriptions', 'tenant_id', 'tenants', false, false],
        ['custom_roles', 'tenant_id', 'tenants', false, false],
        ['dentist_profiles', 'tenant_id', 'tenants', false, false],
        ['dentist_profiles', 'user_id', 'users', false, false],
        ['workforce_invitations', 'tenant_id', 'tenants', false, false],
        ['dentist_schedules', 'tenant_id', 'tenants', false, false],
        ['dentist_schedules', 'branch_id', 'branches', false, true],
        ['tenant_provider_configs', 'tenant_id', 'tenants', false, false],
        ['tenant_provider_credentials', 'provider_config_id', 'tenant_provider_configs', false, false],
        ['clinic_packages', 'tenant_id', 'tenants', false, false],
        ['patients', 'tenant_id', 'tenants', false, false],
        ['patient_branch_assignments', 'tenant_id', 'tenants', false, false],
        ['patient_branch_assignments', 'patient_id', 'patients', false, true],
        ['patient_branch_assignments', 'branch_id', 'branches', false, true],
        ['patient_doctor_assignments', 'patient_id', 'patients', false, true],
        ['appointments', 'tenant_id', 'tenants', false, false],
        ['appointments', 'branch_id', 'branches', false, true],
        ['appointments', 'patient_id', 'patients', true, true],
        ['appointment_status_histories', 'appointment_id', 'appointments', false, true],
        ['appointment_reschedule_requests', 'tenant_id', 'tenants', false, false],
        ['appointment_reschedule_requests', 'branch_id', 'branches', false, true],
        ['appointment_reschedule_requests', 'appointment_id', 'appointments', false, true],
        ['appointment_reschedule_requests', 'patient_id', 'patients', false, true],
        ['queue_tickets', 'tenant_id', 'tenants', false, false],
        ['queue_tickets', 'branch_id', 'branches', false, true],
        ['queue_tickets', 'patient_id', 'patients', false, true],
        ['patient_visits', 'tenant_id', 'tenants', false, false],
        ['patient_visits', 'branch_id', 'branches', false, true],
        ['patient_visits', 'patient_id', 'patients', false, true],
        ['clinical_notes', 'visit_id', 'patient_visits', false, true],
        ['clinical_notes', 'patient_id', 'patients', false, true],
        ['clinical_note_amendments', 'clinical_note_id', 'clinical_notes', false, true],
        ['patient_tooth_records', 'patient_id', 'patients', false, true],
        ['visit_treatment_ledgers', 'visit_id', 'patient_visits', true, true],
        ['visit_treatment_ledgers', 'patient_id', 'patients', false, true],
        ['treatment_plan_items', 'patient_id', 'patients', false, true],
        ['visit_attachments', 'tenant_id', 'tenants', false, false],
        ['visit_attachments', 'branch_id', 'branches', true, true],
        ['visit_attachments', 'visit_id', 'patient_visits', false, true],
        ['visit_attachments', 'patient_id', 'patients', false, true],
        ['patient_packages', 'patient_id', 'patients', false, true],
        ['patient_packages', 'package_id', 'clinic_packages', false, true],
        ['package_payments', 'patient_package_id', 'patient_packages', false, true],
        ['invoices', 'tenant_id', 'tenants', false, false],
        ['invoices', 'patient_id', 'patients', false, true],
        ['invoice_items', 'invoice_id', 'invoices', false, true],
        ['payment_transactions', 'invoice_id', 'invoices', true, true],
        ['payment_transactions', 'patient_id', 'patients', false, true],
        ['clinical_follow_ups', 'patient_id', 'patients', false, true],
        ['clinical_followup_logs', 'clinical_follow_up_id', 'clinical_follow_ups', false, true],
        ['action_items', 'tenant_id', 'tenants', false, false],
        ['action_item_events', 'action_item_id', 'action_items', false, true],
        ['communication_consents', 'tenant_id', 'tenants', false, false],
        ['communication_consents', 'patient_id', 'patients', false, true],
        ['external_identities', 'user_id', 'users', false, false],
        ['legacy_id_crosswalks', 'tenant_id', 'tenants', false, false],
        ['data_exports', 'tenant_id', 'tenants', false, false],
    ];

    /**
     * Polymorphic reference_type -> owning table map for notifications.
     *
     * @var array<string, string>
     */
    private const NOTIFICATION_POLYMORPHIC_MAP = [
        'patient' => 'patients',
        'appointment' => 'appointments',
        'visit' => 'patient_visits',
        'patient_visit' => 'patient_visits',
        'invoice' => 'invoices',
        'action_item' => 'action_items',
        'clinical_follow_up' => 'clinical_follow_ups',
        'availability_invitation' => 'patient_availability_invitations',
    ];

    private function schemaFor(ConnectionInterface $connection): SchemaBuilder
    {
        return Schema::connection($connection->getName());
    }

    /**
     * Fail closed if any unknown / unclassified table exists in the connected schema.
     *
     * @return array{total_tables: int, persistent: int, ephemeral: int, system: int}
     */
    public function assertKnownSchema(ConnectionInterface $connection): array
    {
        $driver = $connection->getDriverName();
        if (in_array($driver, ['mysql', 'mariadb'], true)) {
            $rows = $connection->select(
                "SELECT TABLE_NAME AS tbl FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'"
            );
            $rawNames = array_map(static fn (object $r): string => (string) ($r->tbl ?? ''), $rows);
        } elseif ($driver === 'sqlite') {
            $rows = $connection->select(
                "SELECT name AS tbl FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
            );
            $rawNames = array_map(static fn (object $r): string => (string) ($r->tbl ?? ''), $rows);
        } else {
            $rawNames = $this->schemaFor($connection)->getTableListing(schemaQualified: false);
        }

        $actualTables = array_values(array_unique(array_filter(array_map(
            static fn (string $t): string => strtolower(trim($t)),
            $rawNames
        ))));

        $expectedTables = array_merge(
            self::PERSISTENT_TABLES,
            self::EPHEMERAL_TABLES,
            self::SYSTEM_TABLES
        );
        $knownMap = array_flip($expectedTables);

        $unknown = [];
        foreach ($actualTables as $tbl) {
            if (! isset($knownMap[$tbl])) {
                $unknown[] = $tbl;
            }
        }

        if ($unknown !== []) {
            sort($unknown);
            throw new RuntimeException('Unclassified schema table(s) detected (fail-closed schema guard): '.implode(', ', $unknown));
        }

        $missing = array_values(array_diff($expectedTables, $actualTables));
        if ($missing !== []) {
            sort($missing);
            throw new RuntimeException('Missing expected schema table(s) detected (fail-closed schema guard): '.implode(', ', $missing));
        }

        return [
            'total_tables' => count($actualTables),
            'persistent' => count(array_intersect($actualTables, self::PERSISTENT_TABLES)),
            'ephemeral' => count(array_intersect($actualTables, self::EPHEMERAL_TABLES)),
            'system' => count(array_intersect($actualTables, self::SYSTEM_TABLES)),
        ];
    }

    /**
     * Verify foreign-key integrity, tenant alignment, and polymorphic parent targets.
     *
     * @return array{rules_checked: int, polymorphic_checked: int, orphan_violations: int}
     */
    public function verifyRelationalIntegrity(ConnectionInterface $connection): array
    {
        $schema = $this->schemaFor($connection);
        $rulesChecked = 0;

        foreach (self::FOREIGN_KEY_RULES as [$child, $col, $parent, $nullable, $sameTenant]) {
            if (! $schema->hasTable($child) || ! $schema->hasTable($parent) || ! $schema->hasColumn($child, $col)) {
                continue;
            }
            $rulesChecked++;

            $base = $connection->table("{$child} as c")
                ->leftJoin("{$parent} as p", "c.{$col}", '=', 'p.id')
                ->whereNotNull("c.{$col}")
                ->whereNull('p.id');
            if ($nullable) {
                $base->where("c.{$col}", '>', 0);
            }
            $orphanCount = (int) $base->count();
            if ($orphanCount > 0) {
                $firstId = $base->value('c.id');
                throw new RuntimeException("Relational integrity failure: {$child}#{$firstId}.{$col} references missing {$parent}.id (total_orphans={$orphanCount}).");
            }

            if ($sameTenant && $schema->hasColumn($child, 'tenant_id') && $schema->hasColumn($parent, 'tenant_id')) {
                $mismatchQ = $connection->table("{$child} as c")
                    ->join("{$parent} as p", "c.{$col}", '=', 'p.id')
                    ->whereColumn('c.tenant_id', '!=', 'p.tenant_id');
                if ((int) $mismatchQ->count() > 0) {
                    $badId = $mismatchQ->value('c.id');
                    throw new RuntimeException("Cross-tenant foreign key violation detected: {$child}#{$badId}.{$col} tenant_id != {$parent}.tenant_id.");
                }
            }
        }

        // Handle communication_consent_events allowing patient_id=0 only for external provider opt-outs
        if ($schema->hasTable('communication_consent_events') && $schema->hasTable('patients')) {
            $rulesChecked++;
            $badConsentEvents = $connection->table('communication_consent_events as e')
                ->leftJoin('patients as p', 'e.patient_id', '=', 'p.id')
                ->where('e.patient_id', '>', 0)
                ->whereNull('p.id');
            if ((int) $badConsentEvents->count() > 0) {
                $badId = $badConsentEvents->value('e.id');
                throw new RuntimeException("Relational integrity failure: communication_consent_events#{$badId}.patient_id references missing patient.");
            }
        }

        // Enforce cross-branch and patient alignment between appointment_reschedule_requests and parent appointments
        if ($schema->hasTable('appointment_reschedule_requests') && $schema->hasTable('appointments')) {
            $rulesChecked++;
            $crossBranch = $connection->table('appointment_reschedule_requests as arr')
                ->join('appointments as a', 'arr.appointment_id', '=', 'a.id')
                ->whereColumn('arr.branch_id', '!=', 'a.branch_id');
            if ((int) $crossBranch->count() > 0) {
                $badId = $crossBranch->value('arr.id');
                throw new RuntimeException("Cross-branch foreign key violation detected: appointment_reschedule_requests#{$badId}.branch_id != appointments.branch_id.");
            }

            $patientMismatch = $connection->table('appointment_reschedule_requests as arr')
                ->join('appointments as a', 'arr.appointment_id', '=', 'a.id')
                ->where(static function ($q): void {
                    $q->whereNull('a.patient_id')
                        ->orWhereColumn('arr.patient_id', '!=', 'a.patient_id');
                });
            if ((int) $patientMismatch->count() > 0) {
                $badId = $patientMismatch->value('arr.id');
                throw new RuntimeException("Relational integrity failure: appointment_reschedule_requests#{$badId}.patient_id does not match appointments.patient_id.");
            }
        }

        $polyChecked = $this->verifyPolymorphicReferences($connection, $schema);

        return [
            'rules_checked' => $rulesChecked,
            'polymorphic_checked' => $polyChecked,
            'orphan_violations' => 0,
        ];
    }

    private function verifyPolymorphicReferences(ConnectionInterface $connection, SchemaBuilder $schema): int
    {
        if (! $schema->hasTable('notifications')) {
            return 0;
        }

        $checked = 0;
        foreach ($connection->table('notifications')->whereNotNull('reference_type')->whereNotNull('reference_id')->select('id', 'tenant_id', 'reference_type', 'reference_id')->cursor() as $notif) {
            $checked++;
            $refType = strtolower(trim((string) $notif->reference_type));
            $targetTable = self::NOTIFICATION_POLYMORPHIC_MAP[$refType] ?? null;
            if ($targetTable === null || ! $schema->hasTable($targetTable)) {
                continue;
            }
            $row = $connection->table($targetTable)->where('id', (int) $notif->reference_id)->first(['id', 'tenant_id']);
            if (! $row) {
                throw new RuntimeException("Polymorphic reference failure: notifications#{$notif->id} ({$refType}#{$notif->reference_id}) missing in {$targetTable}.");
            }
            if (isset($row->tenant_id) && (int) $row->tenant_id !== (int) $notif->tenant_id) {
                throw new RuntimeException("Cross-tenant polymorphic notification reference: notifications#{$notif->id} tenant {$notif->tenant_id} != {$targetTable}#{$row->id} tenant {$row->tenant_id}.");
            }
        }

        return $checked;
    }

    /**
     * Verify uniqueness invariants and detect collisions against an optional destination baseline manifest.
     *
     * @param  array<string, mixed>|null  $collisionBaseline
     * @return array{checked_tables: int, collisions_detected: int}
     */
    public function detectCollisions(ConnectionInterface $connection, ?array $collisionBaseline = null): array
    {
        $schema = $this->schemaFor($connection);
        $checked = 0;

        // Intra-database duplicate uniqueness checks
        if ($schema->hasTable('tenants')) {
            $checked++;
            $dupSlugs = $connection->table('tenants')->select('slug')->groupBy('slug')->havingRaw('COUNT(*) > 1')->count();
            if ($dupSlugs > 0) {
                throw new RuntimeException('Duplicate tenant slug collision detected.');
            }
            $dupOrgs = $connection->table('tenants')->whereNotNull('xoftware_org_id')->select('xoftware_org_id')->groupBy('xoftware_org_id')->havingRaw('COUNT(*) > 1')->count();
            if ($dupOrgs > 0) {
                throw new RuntimeException('Duplicate tenants.xoftware_org_id collision detected.');
            }
        }

        if ($schema->hasTable('external_identities')) {
            $checked++;
            $dupSubjects = $connection->table('external_identities')->select('issuer', 'subject')->groupBy('issuer', 'subject')->havingRaw('COUNT(*) > 1')->count();
            if ($dupSubjects > 0) {
                throw new RuntimeException('Duplicate external_identities (issuer, subject) collision detected.');
            }
        }

        if ($collisionBaseline !== null) {
            $checked++;
            $existingTenantIds = array_map('intval', (array) ($collisionBaseline['tenant_ids'] ?? []));
            $existingSlugs = array_map('strval', (array) ($collisionBaseline['tenant_slugs'] ?? []));
            $existingUserEmails = array_map('strval', (array) ($collisionBaseline['user_email_lookup_hmacs'] ?? []));

            if ($existingTenantIds !== [] && $schema->hasTable('tenants')) {
                $hit = $connection->table('tenants')->whereIn('id', $existingTenantIds)->value('id');
                if ($hit !== null) {
                    throw new RuntimeException("Destination tenant ID collision detected: tenant#{$hit} already exists at destination.");
                }
            }
            if ($existingSlugs !== [] && $schema->hasTable('tenants')) {
                $hit = $connection->table('tenants')->whereIn('slug', $existingSlugs)->value('slug');
                if ($hit !== null) {
                    throw new RuntimeException("Destination tenant slug collision detected: '{$hit}' already exists at destination.");
                }
            }
            if ($existingUserEmails !== [] && $schema->hasTable('users')) {
                $hit = $connection->table('users')->whereIn('email_lookup_hmac', $existingUserEmails)->value('id');
                if ($hit !== null) {
                    throw new RuntimeException("Destination user email HMAC collision detected: user#{$hit} conflicts with existing destination user.");
                }
            }
        }

        $sharedEmailGroups = 0;
        $sharedEmailRows = 0;
        if ($schema->hasTable('patients') && $schema->hasColumn('patients', 'email_lookup_hmac')) {
            $dups = $connection->table('patients')
                ->whereNotNull('email_lookup_hmac')
                ->selectRaw('tenant_id, email_lookup_hmac, COUNT(*) as dup_count')
                ->groupBy('tenant_id', 'email_lookup_hmac')
                ->havingRaw('COUNT(*) > 1')
                ->get();
            $sharedEmailGroups = $dups->count();
            $sharedEmailRows = (int) $dups->sum('dup_count');
        }

        return [
            'checked_tables' => $checked,
            'collisions_detected' => 0,
            'patient_shared_email_hmac_groups' => $sharedEmailGroups,
            'patient_shared_email_hmac_rows' => $sharedEmailRows,
        ];
    }

    /**
     * Recompute APP_KEY-dependent communication_consents & communication_consent_events contact_hmac safely & idempotently.
     *
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     * @param  callable(string, string): ?string  $tryDecryptFn
     * @return array{consents_rekeyed: int, events_rekeyed: int, already_transformed: int}
     */
    public function rekeyCommunicationConsents(
        string $srcAppKeyString,
        string $dstAppKeyString,
        array $srcRaw,
        array $dstRaw,
        callable $tryDecryptFn,
        ConnectionInterface $connection,
        bool $dryRun = false
    ): array {
        $schema = $this->schemaFor($connection);
        if (! $schema->hasTable('communication_consents') && ! $schema->hasTable('communication_consent_events')) {
            return ['consents_rekeyed' => 0, 'events_rekeyed' => 0, 'already_transformed' => 0];
        }

        // Build per-patient candidate contact values (decrypted email, phone, emergency phone, plus "patient_{id}")
        $candidateCache = [];
        $getCandidates = function (int $patientId) use (&$candidateCache, $connection, $srcRaw, $dstRaw, $tryDecryptFn): array {
            if (isset($candidateCache[$patientId])) {
                return $candidateCache[$patientId];
            }
            $candidates = ["patient_{$patientId}"];
            if ($patientId > 0) {
                $p = $connection->table('patients')->where('id', $patientId)->first([
                    'email_ciphertext',
                    'phone_ciphertext',
                    'emergency_contact_phone_ciphertext',
                ]);
                if ($p) {
                    foreach ([
                        ['col' => 'email_ciphertext', 'kid' => 'PATIENT_EMAIL_ENC_KEY_V1'],
                        ['col' => 'phone_ciphertext', 'kid' => 'PATIENT_PHONE_ENC_KEY_V1'],
                        ['col' => 'emergency_contact_phone_ciphertext', 'kid' => 'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1'],
                    ] as $spec) {
                        $ct = $p->{$spec['col']} ?? null;
                        if (is_string($ct) && $ct !== '') {
                            $plain = $tryDecryptFn($ct, $dstRaw[$spec['kid']]) ?? $tryDecryptFn($ct, $srcRaw[$spec['kid']]);
                            if (is_string($plain) && trim($plain) !== '') {
                                $candidates[] = $plain;
                            }
                        }
                    }
                }
            }

            return $candidateCache[$patientId] = array_values(array_unique(array_map(
                static fn (string $v): string => strtolower(trim($v)),
                $candidates
            )));
        };

        $consentsRekeyed = 0;
        $eventsRekeyed = 0;
        $alreadyTransformed = 0;

        foreach (['communication_consents', 'communication_consent_events'] as $table) {
            if (! $schema->hasTable($table)) {
                continue;
            }
            foreach ($connection->table($table)->select('id', 'patient_id', 'contact_hmac')->cursor() as $row) {
                $stored = (string) ($row->contact_hmac ?? '');
                if ($stored === '') {
                    continue;
                }
                $patientId = (int) ($row->patient_id ?? 0);
                $candidates = $getCandidates($patientId);

                $matchedDest = false;
                $newHmac = null;
                foreach ($candidates as $cand) {
                    $dstHash = hash_hmac('sha256', $cand, $dstAppKeyString);
                    $srcHash = hash_hmac('sha256', $cand, $srcAppKeyString);
                    if (hash_equals($stored, $srcHash)) {
                        $newHmac = $dstHash;
                        break;
                    }
                    if (hash_equals($stored, $dstHash)) {
                        $matchedDest = true;
                        break;
                    }
                }

                if ($matchedDest) {
                    $alreadyTransformed++;

                    continue;
                }

                if ($newHmac === null) {
                    throw new RuntimeException("Unresolvable contact_hmac on {$table}#{$row->id} (patient_id={$patientId}); cannot verify source HMAC for rotation.");
                }

                if (! $dryRun) {
                    $connection->table($table)->where('id', $row->id)->update(['contact_hmac' => $newHmac]);
                }

                if ($table === 'communication_consents') {
                    $consentsRekeyed++;
                } else {
                    $eventsRekeyed++;
                }
            }
        }

        return [
            'consents_rekeyed' => $consentsRekeyed,
            'events_rekeyed' => $eventsRekeyed,
            'already_transformed' => $alreadyTransformed,
        ];
    }

    /**
     * Check whether all communication_consents & communication_consent_events already hold destination HMACs.
     *
     * @param  array<string, string>  $srcRaw
     * @param  array<string, string>  $dstRaw
     * @param  callable(string, string): ?string  $tryDecryptFn
     */
    public function areConsentsAlreadyRekeyed(
        string $srcAppKeyString,
        string $dstAppKeyString,
        array $srcRaw,
        array $dstRaw,
        callable $tryDecryptFn,
        ConnectionInterface $connection
    ): bool {
        $res = $this->rekeyCommunicationConsents(
            $srcAppKeyString,
            $dstAppKeyString,
            $srcRaw,
            $dstRaw,
            $tryDecryptFn,
            $connection,
            true
        );

        return $res['consents_rekeyed'] === 0 && $res['events_rekeyed'] === 0;
    }

    /**
     * Explicitly reconcile staging Xoftware X org UUIDs and external_identities (issuer, subject) to production UUIDs.
     *
     * @param  array{organizations?: array<string, string>, subjects?: array<string, string>, target_issuer?: string}  $identityMap
     * @return array{organizations_reconciled: int, external_identities_reconciled: int, already_reconciled: int}
     */
    public function reconcileCentralIdentities(
        ConnectionInterface $connection,
        array $identityMap,
        bool $dryRun = false
    ): array {
        $schema = $this->schemaFor($connection);
        $orgMap = (array) ($identityMap['organizations'] ?? []);
        $subjectMap = (array) ($identityMap['subjects'] ?? []);
        $targetIssuer = trim((string) ($identityMap['target_issuer'] ?? 'xoftware_x'));
        if ($targetIssuer === '') {
            throw new RuntimeException('Identity reconciliation target_issuer cannot be empty.');
        }

        $validateBijective = static function (array $map, string $label): void {
            $seenTargets = [];
            foreach ($map as $src => $dst) {
                if (! is_string($src) || trim($src) === '' || ! is_string($dst) || trim($dst) === '') {
                    throw new RuntimeException("Invalid empty mapping entry in identity_map.{$label}.");
                }
                if (isset($seenTargets[$dst]) && $seenTargets[$dst] !== $src) {
                    throw new RuntimeException("Ambiguous duplicate destination mapping '{$dst}' in identity_map.{$label}; automatic merge forbidden.");
                }
                $seenTargets[$dst] = $src;
            }
        };

        $validateBijective($orgMap, 'organizations');
        $validateBijective($subjectMap, 'subjects');

        $orgsUpdated = 0;
        $extUpdated = 0;
        $alreadyOk = 0;

        if ($schema->hasTable('tenants')) {
            $validProdOrgSet = array_flip(array_values($orgMap));
            foreach ($connection->table('tenants')->whereNotNull('xoftware_org_id')->select('id', 'xoftware_org_id')->cursor() as $tenant) {
                $srcOrg = trim((string) $tenant->xoftware_org_id);
                if (isset($orgMap[$srcOrg])) {
                    $dstOrg = trim($orgMap[$srcOrg]);
                    if ($dstOrg === $srcOrg) {
                        $alreadyOk++;
                    } else {
                        if (! $dryRun) {
                            $connection->table('tenants')->where('id', $tenant->id)->update(['xoftware_org_id' => $dstOrg]);
                        }
                        $orgsUpdated++;
                    }
                } elseif (isset($validProdOrgSet[$srcOrg])) {
                    $alreadyOk++;
                } else {
                    throw new RuntimeException("Unresolved staging organization mapping for tenant#{$tenant->id} (xoftware_org_id='{$srcOrg}').");
                }
            }
        }

        if ($schema->hasTable('external_identities')) {
            $validProdSubjectSet = array_flip(array_values($subjectMap));
            foreach ($connection->table('external_identities')->select('id', 'user_id', 'issuer', 'subject')->cursor() as $ext) {
                $srcSub = trim((string) $ext->subject);
                $userExists = $connection->table('users')->where('id', (int) $ext->user_id)->exists();
                if (! $userExists) {
                    throw new RuntimeException("Orphaned external_identities#{$ext->id} references missing user#{$ext->user_id}.");
                }

                if (isset($subjectMap[$srcSub])) {
                    $dstSub = trim($subjectMap[$srcSub]);
                    if ($dstSub === $srcSub && (string) $ext->issuer === $targetIssuer) {
                        $alreadyOk++;
                    } else {
                        if (! $dryRun) {
                            $connection->table('external_identities')->where('id', $ext->id)->update([
                                'issuer' => $targetIssuer,
                                'subject' => $dstSub,
                            ]);
                        }
                        $extUpdated++;
                    }
                } elseif (isset($validProdSubjectSet[$srcSub]) && (string) $ext->issuer === $targetIssuer) {
                    $alreadyOk++;
                } else {
                    throw new RuntimeException("Unresolved external_identities#{$ext->id} subject '{$srcSub}' for user#{$ext->user_id}; refusing unmapped identity or email auto-merge.");
                }
            }
        }

        return [
            'organizations_reconciled' => $orgsUpdated,
            'external_identities_reconciled' => $extUpdated,
            'already_reconciled' => $alreadyOk,
        ];
    }

    /**
     * Inspect AUTO_INCREMENT next values and optionally sync outside active transactions.
     *
     * @return array{tables_checked: int, synchronized: int, out_of_sync: array<int, string>}
     */
    public function inspectAndSyncSequences(ConnectionInterface $connection, bool $applySync = false): array
    {
        $driver = $connection->getDriverName();
        if (! in_array($driver, ['mysql', 'mariadb'], true)) {
            return ['tables_checked' => 0, 'synchronized' => 0, 'out_of_sync' => []];
        }

        $schema = $this->schemaFor($connection);
        $checked = 0;
        $synchronized = 0;
        $outOfSync = [];

        $metaRows = $connection->select(
            'SELECT TABLE_NAME, AUTO_INCREMENT FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND AUTO_INCREMENT IS NOT NULL'
        );

        foreach ($metaRows as $meta) {
            $tbl = (string) ($meta->TABLE_NAME ?? '');
            if ($tbl === '' || ! $schema->hasColumn($tbl, 'id')) {
                continue;
            }
            $checked++;
            $maxId = (int) ($connection->table($tbl)->max('id') ?? 0);
            $nextAi = (int) ($meta->AUTO_INCREMENT ?? 1);
            $expectedMin = $maxId + 1;

            if ($nextAi < $expectedMin) {
                $outOfSync[] = "{$tbl}:next={$nextAi}<min={$expectedMin}";
                if ($applySync && $connection->transactionLevel() === 0) {
                    // Validated table name comes directly from INFORMATION_SCHEMA & PERSISTENT_TABLES
                    if (in_array($tbl, self::PERSISTENT_TABLES, true)) {
                        $connection->statement("ALTER TABLE `{$tbl}` AUTO_INCREMENT = {$expectedMin}");
                        $synchronized++;
                    }
                }
            }
        }

        return [
            'tables_checked' => $checked,
            'synchronized' => $synchronized,
            'out_of_sync' => $outOfSync,
        ];
    }
}
