<?php

namespace App\Domains\Migration\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Document\Services\ClinicalAttachmentScannerService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalNote;
use App\Models\ClinicPackage;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\LegacyIdCrosswalk;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientPackage;
use App\Models\PatientReleaseLog;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PackagePayment;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\QueueTicketCounter;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use App\Services\Audit\SecurityAuditService;
use App\Services\Crypto\CryptoService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

class LegacyMigrationService
{
    public const SOURCE_SYSTEM = 'legacy_v1';

    /**
     * Valid FDI Permanent (11-48) and Primary/Deciduous (51-85) tooth numbers.
     *
     * @var array<int, int>
     */
    private const VALID_FDI_TEETH = [
        11, 12, 13, 14, 15, 16, 17, 18,
        21, 22, 23, 24, 25, 26, 27, 28,
        31, 32, 33, 34, 35, 36, 37, 38,
        41, 42, 43, 44, 45, 46, 47, 48,
        51, 52, 53, 54, 55,
        61, 62, 63, 64, 65,
        71, 72, 73, 74, 75,
        81, 82, 83, 84, 85,
    ];

    /**
     * Universal permanent (1-32) to FDI permanent (11-48) standard ISO-3950 map.
     *
     * @var array<int, int>
     */
    private const UNIVERSAL_PERMANENT_TO_FDI = [
        1 => 18, 2 => 17, 3 => 16, 4 => 15, 5 => 14, 6 => 13, 7 => 12, 8 => 11,
        9 => 21, 10 => 22, 11 => 23, 12 => 24, 13 => 25, 14 => 26, 15 => 27, 16 => 28,
        17 => 38, 18 => 37, 19 => 36, 20 => 35, 21 => 34, 22 => 33, 23 => 32, 24 => 31,
        25 => 41, 26 => 42, 27 => 43, 28 => 44, 29 => 45, 30 => 46, 31 => 47, 32 => 48,
    ];

    /**
     * Universal primary/deciduous (A-T) to FDI primary (51-85) standard ISO-3950 map.
     *
     * @var array<string, int>
     */
    private const UNIVERSAL_PRIMARY_TO_FDI = [
        'A' => 55, 'B' => 54, 'C' => 53, 'D' => 52, 'E' => 51,
        'F' => 61, 'G' => 62, 'H' => 63, 'I' => 64, 'J' => 65,
        'K' => 75, 'L' => 74, 'M' => 73, 'N' => 72, 'O' => 71,
        'P' => 81, 'Q' => 82, 'R' => 83, 'S' => 84, 'T' => 85,
    ];

    public function __construct(
        private readonly PatientCryptoService $cryptoService,
        private readonly CryptoService $envelopeCrypto,
        private readonly SecurityAuditService $auditService,
        private readonly LegacySqlDumpParser $sqlParser,
    ) {}

    /**
     * Parse a real Legacy V1 MySQL SQL dump (`clinic_db.sql`), map all entities to V2 schema,
     * verify & copy attachments with SHA-256 verification, persist deterministic crosswalks,
     * detect orphans/anomalies, and reconcile entity counts & peso totals.
     *
     * @return array<string, mixed>
     */
    public function migrateFromSqlDump(
        int $tenantId,
        int $branchId,
        int $defaultDoctorId,
        string $sqlPath,
        ?string $attachmentsRoot = null,
        bool $dryRun = true,
        bool $sanitize = false,
        ?string $batchId = null,
        ?array $backupManifest = null
    ): array {
        $parsed = $this->sqlParser->parseFile($sqlPath);
        $resolvedBatchId = $batchId ?: ('MIG-' . now()->format('YmdHis') . '-' . substr($parsed['source_file_sha256'], 0, 8));

        [$tenant, $branch, $doctor] = $this->bootstrapContext($tenantId, $branchId, $defaultDoctorId, $dryRun);
        $effectiveTenantId = (int) ($tenant?->id ?? $tenantId);
        $effectiveBranchId = (int) ($branch?->id ?? $branchId);
        $effectiveDoctorId = (int) ($doctor?->id ?? $defaultDoctorId);

        $tables = $parsed['tables'];
        $anomalies = [];
        $conflicts = [];

        foreach ($parsed['parse_warnings'] as $warning) {
            $anomalies[] = [
                'code' => 'SQL_PARSE_WARNING',
                'table' => 'sql_dump',
                'source_id' => null,
                'detail' => $warning,
            ];
        }

        // Partition users into workforce vs patients
        $allLegacyUsers = $tables['users'] ?? [];
        $legacyWorkforce = [];
        $legacyPatients = [];
        $legacyPatientSet = [];
        $legacyWorkforceSet = [];
        $seenPatientIds = [];
        $seenWorkforceIds = [];

        foreach ($allLegacyUsers as $idx => $uRow) {
            $legacyId = (string) ($uRow['id'] ?? '');
            if ($legacyId === '') {
                $conflicts[] = "Legacy users row #{$idx} is missing deterministic id.";

                continue;
            }
            $role = strtolower(trim((string) ($uRow['role'] ?? 'patient')));
            if ($role === 'patient') {
                if (isset($seenPatientIds[$legacyId])) {
                    $conflicts[] = "Duplicate legacy patient id '{$legacyId}' detected in users dump.";

                    continue;
                }
                $seenPatientIds[$legacyId] = true;
                $legacyPatients[] = $uRow;
                $legacyPatientSet[$legacyId] = true;
            } else {
                if (isset($seenWorkforceIds[$legacyId])) {
                    $conflicts[] = "Duplicate legacy workforce id '{$legacyId}' detected in users dump.";

                    continue;
                }
                $seenWorkforceIds[$legacyId] = true;
                $legacyWorkforce[] = $uRow;
                $legacyWorkforceSet[$legacyId] = true;
            }
        }

        $rawAssignments = $tables['patient_assignments'] ?? [];
        $rawReleaseLogs = $tables['patient_release_logs'] ?? [];
        $rawAppointments = $tables['appointments'] ?? [];
        $rawQueueTickets = $tables['queue_tickets'] ?? [];
        $rawVisits = $tables['patient_visits'] ?? [];
        $rawMedicalRecords = $tables['medical_records'] ?? [];
        $rawPrescriptions = $tables['prescriptions'] ?? [];
        $rawVisitLedger = $tables['visit_treatment_ledger'] ?? [];
        $rawLedgerEditLogs = $tables['ledger_edit_log'] ?? [];
        $rawVisitServices = $tables['visit_services'] ?? [];
        $rawTreatmentCards = $tables['treatment_cards'] ?? [];
        $rawTreatmentFindings = $tables['treatment_findings'] ?? [];
        $rawTreatmentSessions = $tables['treatment_sessions'] ?? [];
        $rawTreatmentSessionItems = $tables['treatment_session_items'] ?? [];
        $rawTreatmentPlanItems = $tables['treatment_plan_items'] ?? [];
        $rawTreatmentHistory = $tables['treatment_history'] ?? [];
        $rawVisitAttachments = $tables['visit_attachments'] ?? [];
        $rawClinicPackages = $tables['clinic_packages'] ?? [];
        $rawPatientPackages = $tables['patient_packages'] ?? [];
        $rawPackagePayments = $tables['package_payments'] ?? [];
        $rawInvoices = $tables['invoices'] ?? [];
        $rawInvoiceItems = $tables['invoice_items'] ?? [];
        $rawPaymentTransactions = $tables['payment_transactions'] ?? [];
        $rawAvailabilityInvitations = $tables['patient_availability_invitations'] ?? [];
        $rawDoctorAvailability = $tables['doctor_availability_settings'] ?? [];
        $rawDoctorWeeklySchedules = $tables['doctor_weekly_schedules'] ?? [];
        $rawQueueTicketCounters = $tables['queue_ticket_counters'] ?? [];
        $rawUserPreferences = $tables['user_preferences'] ?? [];
        $rawAuditLogs = $tables['audit_logs'] ?? [];
        $rawPushSubscriptions = $tables['push_subscriptions'] ?? [];
        $rawEmailJobs = $tables['email_jobs'] ?? [];
        $rawAppointmentEmailDeliveries = $tables['appointment_email_deliveries'] ?? [];
        $rawNotifications = $tables['notifications'] ?? [];
        $rawAppointmentTokens = $tables['appointment_tokens'] ?? [];

        // Index legacy parent tables for relational & orphan checks
        $apptIdSet = [];
        foreach ($rawAppointments as $r) {
            if (! empty($r['appointment_id'])) {
                $apptIdSet[(string) $r['appointment_id']] = true;
            }
        }
        $qtIdSet = [];
        foreach ($rawQueueTickets as $r) {
            if (! empty($r['queue_id'])) {
                $qtIdSet[(string) $r['queue_id']] = true;
            }
        }
        $visitById = [];
        $visitIdByApptId = [];
        foreach ($rawVisits as $r) {
            if (! empty($r['visit_id'])) {
                $vid = (string) $r['visit_id'];
                $visitById[$vid] = $r;
                if (! empty($r['appointment_id'])) {
                    $visitIdByApptId[(string) $r['appointment_id']] = $vid;
                }
            }
        }
        $mrIdSet = [];
        foreach ($rawMedicalRecords as $r) {
            if (! empty($r['record_id'])) {
                $mrIdSet[(string) $r['record_id']] = $r;
            }
        }
        $ledgerIdSet = [];
        foreach ($rawVisitLedger as $r) {
            if (! empty($r['ledger_id'])) {
                $ledgerIdSet[(string) $r['ledger_id']] = true;
            }
        }
        $tcMap = [];
        foreach ($rawTreatmentCards as $r) {
            if (! empty($r['id'])) {
                $tcMap[(string) $r['id']] = $r;
            }
        }
        $tsLinkedMap = [];
        foreach ($rawTreatmentSessions as $r) {
            $vid = (string) ($r['visit_id'] ?? '');
            $cardId = (string) ($r['card_id'] ?? '');
            if (($vid !== '' && isset($visitById[$vid])) || ($cardId !== '' && isset($tcMap[$cardId]))) {
                $tsLinkedMap[(string) $r['id']] = $r;
            }
        }
        $tpiById = [];
        foreach ($rawTreatmentPlanItems as $r) {
            if (! empty($r['id'])) {
                $tpiById[(string) $r['id']] = $r;
            }
        }
        $pkgCatalogSet = [];
        foreach ($rawClinicPackages as $r) {
            if (! empty($r['id'])) {
                $pkgCatalogSet[(string) $r['id']] = true;
            }
        }
        $patientPkgMap = [];
        foreach ($rawPatientPackages as $r) {
            if (! empty($r['id'])) {
                $patientPkgMap[(string) $r['id']] = $r;
            }
        }
        $invoiceById = [];
        foreach ($rawInvoices as $r) {
            if (! empty($r['invoice_id'])) {
                $invoiceById[(string) $r['invoice_id']] = $r;
            }
        }

        // Precompute source counts & preflight validation (attachments, orphans, financials, teeth)
        $validAssignments = [];
        foreach ($rawAssignments as $r) {
            $pid = (string) ($r['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'PATIENT_ASSIGNMENT_ORPHAN_PATIENT',
                    'table' => 'patient_assignments',
                    'source_id' => (string) ($r['assignment_id'] ?? ''),
                    'detail' => "Skipped assignment referencing non-patient/deleted user ID {$pid}.",
                ];

                continue;
            }
            $validAssignments[] = $r;
        }

        $validReleaseLogs = [];
        foreach ($rawReleaseLogs as $r) {
            $pid = (string) ($r['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'RELEASE_LOG_ORPHAN_PATIENT',
                    'table' => 'patient_release_logs',
                    'source_id' => (string) ($r['release_id'] ?? ''),
                    'detail' => "Skipped release log referencing deleted patient ID {$pid}.",
                ];

                continue;
            }
            $validReleaseLogs[] = $r;
        }

        $validAppointments = [];
        foreach ($rawAppointments as $r) {
            $pid = (string) ($r['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'APPOINTMENT_ORPHAN_PATIENT',
                    'table' => 'appointments',
                    'source_id' => (string) ($r['appointment_id'] ?? ''),
                    'detail' => "Skipped appointment referencing missing patient ID {$pid}.",
                ];

                continue;
            }
            if (($r['scheduling_type'] ?? '') === 'legacy_unknown') {
                $anomalies[] = [
                    'code' => 'APPT_LEGACY_UNKNOWN_SCHEDULING_TYPE',
                    'table' => 'appointments',
                    'source_id' => (string) ($r['appointment_id'] ?? ''),
                    'detail' => 'Mapped legacy_unknown scheduling_type deterministically based on scheduled_start_at.',
                ];
            }
            if (($r['status'] ?? '') === 'transferred') {
                $anomalies[] = [
                    'code' => 'APPT_TRANSFERRED_STATUS_MAPPED',
                    'table' => 'appointments',
                    'source_id' => (string) ($r['appointment_id'] ?? ''),
                    'detail' => "Mapped legacy appointment status 'transferred' to V2 'needs_reschedule'.",
                ];
            }
            $validAppointments[] = $r;
        }

        $validQueueTickets = [];
        foreach ($rawQueueTickets as $r) {
            $pid = (string) ($r['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'QUEUE_ORPHAN_PATIENT',
                    'table' => 'queue_tickets',
                    'source_id' => (string) ($r['queue_id'] ?? ''),
                    'detail' => "Skipped queue ticket referencing missing patient ID {$pid}.",
                ];

                continue;
            }
            if (trim((string) ($r['status'] ?? '')) === '') {
                $anomalies[] = [
                    'code' => 'QUEUE_BLANK_STATUS',
                    'table' => 'queue_tickets',
                    'source_id' => (string) ($r['queue_id'] ?? ''),
                    'detail' => "Blank legacy queue status mapped safely (non-active).",
                ];
            }
            $validQueueTickets[] = $r;
        }

        $validVisits = [];
        foreach ($rawVisits as $r) {
            $pid = (string) ($r['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'VISIT_ORPHAN_PATIENT',
                    'table' => 'patient_visits',
                    'source_id' => (string) ($r['visit_id'] ?? ''),
                    'detail' => "Skipped visit referencing missing patient ID {$pid}.",
                ];

                continue;
            }
            if (! empty($r['appointment_id']) && ! isset($apptIdSet[(string) $r['appointment_id']])) {
                $anomalies[] = [
                    'code' => 'VISIT_ORPHAN_APPOINTMENT_REF',
                    'table' => 'patient_visits',
                    'source_id' => (string) ($r['visit_id'] ?? ''),
                    'detail' => "Cleared missing appointment_id={$r['appointment_id']} reference on visit.",
                ];
            }
            if (! empty($r['queue_id']) && ! isset($qtIdSet[(string) $r['queue_id']])) {
                $anomalies[] = [
                    'code' => 'VISIT_ORPHAN_QUEUE_REF',
                    'table' => 'patient_visits',
                    'source_id' => (string) ($r['visit_id'] ?? ''),
                    'detail' => "Cleared missing queue_id={$r['queue_id']} reference on visit.",
                ];
            }
            $validVisits[] = $r;
        }

        // Partition medical_records into matched (links to existing visit by appointment_id) vs standalone
        $medicalRecordsByVisitId = [];
        $standaloneMedicalRecords = [];
        foreach ($rawMedicalRecords as $mr) {
            $mrId = (string) ($mr['record_id'] ?? '');
            $pid = (string) ($mr['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'MEDICAL_RECORD_ORPHAN_PATIENT',
                    'table' => 'medical_records',
                    'source_id' => $mrId,
                    'detail' => "Skipped medical record referencing missing patient ID {$pid}.",
                ];

                continue;
            }
            if (! empty($mr['doctor_id']) && ! isset($legacyWorkforceSet[(string) $mr['doctor_id']])) {
                $anomalies[] = [
                    'code' => 'MEDICAL_RECORD_ORPHAN_DOCTOR_REF',
                    'table' => 'medical_records',
                    'source_id' => $mrId,
                    'detail' => "Substituted default doctor for deleted doctor_id={$mr['doctor_id']} on medical record.",
                ];
            }
            $apptId = (string) ($mr['appointment_id'] ?? '');
            if ($apptId !== '' && isset($visitIdByApptId[$apptId])) {
                $medicalRecordsByVisitId[$visitIdByApptId[$apptId]][] = $mr;
            } else {
                $standaloneMedicalRecords[] = $mr;
            }
        }

        foreach ($rawPrescriptions as $pr) {
            $recId = (string) ($pr['record_id'] ?? '');
            if (! isset($mrIdSet[$recId])) {
                $anomalies[] = [
                    'code' => 'PRESCRIPTION_ORPHAN_RECORD_REF',
                    'table' => 'prescriptions',
                    'source_id' => (string) ($pr['prescription_id'] ?? ''),
                    'detail' => "Skipped orphan prescription referencing deleted medical_records.record_id={$recId}.",
                ];
            }
        }

        // Check visit ledger / visit services / linked session items & tooth records
        $validVisitServices = [];
        foreach ($rawVisitServices as $vs) {
            $vid = (string) ($vs['visit_id'] ?? '');
            if (! isset($visitById[$vid])) {
                $anomalies[] = [
                    'code' => 'VISIT_SERVICE_ORPHAN_VISIT',
                    'table' => 'visit_services',
                    'source_id' => (string) ($vs['visit_service_id'] ?? ''),
                    'detail' => "Skipped visit_service referencing deleted visit_id={$vid}.",
                ];

                continue;
            }
            $validVisitServices[] = $vs;
        }

        foreach ($rawTreatmentCards as $tcRow) {
            $tcPid = (string) ($tcRow['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$tcPid])) {
                $anomalies[] = [
                    'code' => 'TREATMENT_CARD_ORPHAN_PATIENT',
                    'table' => 'treatment_cards',
                    'source_id' => (string) ($tcRow['id'] ?? ''),
                    'detail' => "Treatment card references non-existent/deleted patient ID {$tcPid}.",
                ];
            }
        }

        $tsValidCardUnlinkedSet = [];
        foreach ($rawTreatmentSessions as $tsRow) {
            $tsId = (string) ($tsRow['id'] ?? '');
            $cardId = (string) ($tsRow['card_id'] ?? '');
            $vid = (string) ($tsRow['visit_id'] ?? '');
            if ($vid !== '' && isset($visitById[$vid])) {
                continue;
            }
            if ($cardId !== '' && isset($tcMap[$cardId])) {
                $tsValidCardUnlinkedSet[$tsId] = true;
                $anomalies[] = [
                    'code' => 'TREATMENT_SESSION_UNLINKED_CARD_ONLY',
                    'table' => 'treatment_sessions',
                    'source_id' => $tsId,
                    'detail' => "Valid-card treatment session #{$tsId} has null visit_id; preserved as patient-level clinical ledger entries (visit_id=null).",
                ];
            } else {
                $anomalies[] = [
                    'code' => 'TREATMENT_SESSION_ORPHAN_CARD',
                    'table' => 'treatment_sessions',
                    'source_id' => $tsId,
                    'detail' => "Skipped treatment session #{$tsId} referencing orphan/deleted treatment_card id={$cardId}.",
                ];
            }
        }

        $validSessionItems = [];
        $candidateOdontogramRows = [];
        foreach ($rawTreatmentSessionItems as $tsi) {
            $sid = (string) ($tsi['session_id'] ?? '');
            $tsiId = (string) ($tsi['id'] ?? '');
            if (! isset($tsLinkedMap[$sid])) {
                $anomalies[] = [
                    'code' => 'TREATMENT_SESSION_ITEM_ORPHAN_EXCLUDED',
                    'table' => 'treatment_session_items',
                    'source_id' => $tsiId,
                    'detail' => "Skipped orphan treatment session item #{$tsiId} referencing orphan session_id={$sid}.",
                ];

                continue;
            }
            $session = $tsLinkedMap[$sid];
            $cardId = (string) ($session['card_id'] ?? '');
            $sessionPatientId = (string) ($tcMap[$cardId]['patient_id'] ?? ($visitById[(string) ($session['visit_id'] ?? '')]['patient_id'] ?? $session['patient_id'] ?? ''));
            if ($sessionPatientId === '' || ! isset($legacyPatientSet[$sessionPatientId])) {
                $anomalies[] = [
                    'code' => 'TREATMENT_SESSION_ITEM_ORPHAN_EXCLUDED',
                    'table' => 'treatment_session_items',
                    'source_id' => $tsiId,
                    'detail' => "Skipped treatment session item #{$tsiId} referencing missing patient ID '{$sessionPatientId}'.",
                ];

                continue;
            }
            $validSessionItems[] = ['item' => $tsi, 'session' => $session, 'patient_id' => $sessionPatientId];

            $toothRaw = trim((string) ($tsi['tooth_number'] ?? ''));
            if ($toothRaw !== '') {
                $toothResolution = $this->resolveToothToken($toothRaw);
                if ($toothResolution['status'] === 'fdi' || $toothResolution['status'] === 'converted_universal') {
                    $candidateOdontogramRows[] = [
                        'source_table' => 'treatment_session_items',
                        'source_id' => $tsiId,
                        'visit_id' => (string) ($session['visit_id'] ?? ''),
                        'patient_id' => $sessionPatientId,
                        'doctor_id' => (string) ($session['doctor_id'] ?? ''),
                        'tooth_number' => (int) $toothResolution['fdi_tooth'],
                        'converted_from' => $toothResolution['status'] === 'converted_universal' ? $toothRaw : null,
                        'procedure_name' => (string) ($tsi['procedure_name'] ?? 'Legacy Procedure'),
                        'recorded_at' => $session['session_date'] ?? ($tsi['created_at'] ?? null),
                    ];
                    if ($toothResolution['status'] === 'converted_universal') {
                        $anomalies[] = [
                            'code' => 'UNIVERSAL_TOOTH_CONVERTED',
                            'table' => 'treatment_session_items',
                            'source_id' => $tsiId,
                            'detail' => "Converted unambiguous Universal tooth '{$toothRaw}' -> FDI {$toothResolution['fdi_tooth']}; original representation preserved.",
                        ];
                    }
                } else {
                    $anomalies[] = [
                        'code' => 'NON_FDI_TOOTH_NUMBER',
                        'table' => 'treatment_session_items',
                        'source_id' => $tsiId,
                        'detail' => "Tooth token '{$toothRaw}' is uncertain/non-FDI (could be Palmer quadrant-relative or invalid); original preserved on clinical ledger without fabricating odontogram tooth.",
                    ];
                }
            }
        }

        foreach ($rawTreatmentFindings as $tfRow) {
            $tfId = (string) ($tfRow['id'] ?? '');
            $cardId = (string) ($tfRow['card_id'] ?? '');
            if ($cardId === '' || ! isset($tcMap[$cardId])) {
                $anomalies[] = [
                    'code' => 'TREATMENT_FINDING_ORPHAN_CARD',
                    'table' => 'treatment_findings',
                    'source_id' => $tfId,
                    'detail' => "Skipped treatment_finding #{$tfId} referencing deleted treatment_card id={$cardId}.",
                ];
            } else {
                $anomalies[] = [
                    'code' => 'TREATMENT_FINDING_REFERENCE_PRESERVED',
                    'table' => 'treatment_findings',
                    'source_id' => $tfId,
                    'detail' => "Classified treatment_finding #{$tfId} (card_id={$cardId}) in historical reference register.",
                ];
            }
        }

        $validPlanItems = [];
        foreach ($rawTreatmentPlanItems as $tpiRow) {
            $tpiId = (string) ($tpiRow['id'] ?? '');
            $pid = (string) ($tpiRow['patient_id'] ?? '');
            $status = strtolower(trim((string) ($tpiRow['status'] ?? '')));
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'TREATMENT_PLAN_ITEM_ORPHAN_PATIENT',
                    'table' => 'treatment_plan_items',
                    'source_id' => $tpiId,
                    'detail' => "Excluded orphan treatment_plan_item #{$tpiId} referencing deleted patient ID {$pid}.",
                ];
            } else {
                $validPlanItems[] = $tpiRow;
                if (in_array($status, ['completed', 'done'], true)) {
                    $anomalies[] = [
                        'code' => 'TREATMENT_PLAN_ITEM_COMPLETED_HISTORICAL',
                        'table' => 'treatment_plan_items',
                        'source_id' => $tpiId,
                        'detail' => "Imported completed treatment_plan_item #{$tpiId} into treatment_plan_items (historical plan record).",
                    ];
                } else {
                    $anomalies[] = [
                        'code' => 'TREATMENT_PLAN_ITEM_ACTIVE_SCHEDULED',
                        'table' => 'treatment_plan_items',
                        'source_id' => $tpiId,
                        'detail' => "Imported non-completed treatment_plan_item #{$tpiId} (status='{$status}') into treatment_plan_items without mixing into debt.",
                    ];
                }
            }

            if (isset($legacyPatientSet[$pid])) {
                $tpiTooth = trim((string) ($tpiRow['tooth_number'] ?? ''));
                if ($tpiTooth !== '') {
                    $tpiToothRes = $this->resolveToothToken($tpiTooth);
                    if ($tpiToothRes['status'] === 'converted_universal') {
                        $anomalies[] = [
                            'code' => 'TREATMENT_PLAN_ITEM_UNIVERSAL_TOOTH_CONVERTED',
                            'table' => 'treatment_plan_items',
                            'source_id' => $tpiId,
                            'detail' => "Treatment plan item #{$tpiId} unambiguous Universal tooth '{$tpiTooth}' resolves to FDI {$tpiToothRes['fdi_tooth']}.",
                        ];
                    } elseif ($tpiToothRes['status'] === 'uncertain') {
                        $anomalies[] = [
                            'code' => 'TREATMENT_PLAN_ITEM_NON_FDI_TOOTH',
                            'table' => 'treatment_plan_items',
                            'source_id' => $tpiId,
                            'detail' => "Treatment plan item #{$tpiId} tooth token '{$tpiTooth}' cannot be unambiguously mapped to FDI; original token preserved in plan audit.",
                        ];
                    }
                }
            }
        }

        foreach ($rawTreatmentHistory as $thRow) {
            $thId = (string) ($thRow['id'] ?? '');
            $cardId = (string) ($thRow['card_id'] ?? '');
            $anomalies[] = [
                'code' => ($cardId !== '' && isset($tcMap[$cardId]))
                    ? 'TREATMENT_HISTORY_VALID_CARD_ARCHIVE'
                    : 'TREATMENT_HISTORY_ORPHAN_CARD',
                'table' => 'treatment_history',
                'source_id' => $thId,
                'detail' => ($cardId !== '' && isset($tcMap[$cardId]))
                    ? "Classified valid-card treatment_history log #{$thId} as legacy audit archive."
                    : "Excluded orphan treatment_history log #{$thId} referencing missing card_id={$cardId}.",
            ];
        }

        foreach ($rawVisitLedger as $vtl) {
            $toothRaw = trim((string) ($vtl['tooth_number'] ?? ''));
            $vid = (string) ($vtl['visit_id'] ?? '');
            if ($toothRaw !== '' && isset($visitById[$vid])) {
                $toothResolution = $this->resolveToothToken($toothRaw);
                if ($toothResolution['status'] === 'fdi' || $toothResolution['status'] === 'converted_universal') {
                    $candidateOdontogramRows[] = [
                        'source_table' => 'visit_treatment_ledger',
                        'source_id' => (string) ($vtl['ledger_id'] ?? ''),
                        'visit_id' => $vid,
                        'doctor_id' => (string) ($vtl['doctor_id'] ?? ''),
                        'tooth_number' => (int) $toothResolution['fdi_tooth'],
                        'converted_from' => $toothResolution['status'] === 'converted_universal' ? $toothRaw : null,
                        'procedure_name' => (string) ($vtl['finding'] ?? 'Legacy Procedure'),
                        'recorded_at' => $vtl['ledger_date'] ?? ($vtl['created_at'] ?? null),
                    ];
                    if ($toothResolution['status'] === 'converted_universal') {
                        $anomalies[] = [
                            'code' => 'UNIVERSAL_TOOTH_CONVERTED',
                            'table' => 'visit_treatment_ledger',
                            'source_id' => (string) ($vtl['ledger_id'] ?? ''),
                            'detail' => "Converted unambiguous Universal tooth '{$toothRaw}' -> FDI {$toothResolution['fdi_tooth']}; original representation preserved.",
                        ];
                    }
                } else {
                    $anomalies[] = [
                        'code' => 'NON_FDI_TOOTH_NUMBER',
                        'table' => 'visit_treatment_ledger',
                        'source_id' => (string) ($vtl['ledger_id'] ?? ''),
                        'detail' => "Tooth token '{$toothRaw}' is uncertain/non-FDI; original preserved on clinical ledger without fabricating odontogram tooth.",
                    ];
                }
            }
        }

        // Verify attachments on disk & compute SHA-256
        $verifiedAttachments = [];
        $attachmentReport = [
            'source_total' => count($rawVisitAttachments),
            'verified_on_disk' => 0,
            'missing_on_disk' => 0,
            'orphan_visit' => 0,
            'size_mismatches' => 0,
            'copied' => 0,
            'sha256_verified' => [],
        ];

        foreach ($rawVisitAttachments as $att) {
            $attId = (string) ($att['attachment_id'] ?? '');
            $vid = (string) ($att['visit_id'] ?? '');
            if ($vid === '' || $vid === '0' || ! isset($visitById[$vid])) {
                $attachmentReport['orphan_visit']++;
                $anomalies[] = [
                    'code' => 'ATTACHMENT_ORPHAN_VISIT_ID',
                    'table' => 'visit_attachments',
                    'source_id' => $attId,
                    'detail' => "Skipped attachment #{$attId} referencing non-existent visit_id={$vid}.",
                ];

                continue;
            }

            $relPath = (string) ($att['file_path'] ?? '');
            $resolvedSrcPath = $this->resolveAttachmentSourcePath($attachmentsRoot, $relPath);
            if ($resolvedSrcPath === null || ! is_file($resolvedSrcPath) || ! is_readable($resolvedSrcPath)) {
                $attachmentReport['missing_on_disk']++;
                $anomalies[] = [
                    'code' => 'ATTACHMENT_FILE_MISSING_ON_DISK',
                    'table' => 'visit_attachments',
                    'source_id' => $attId,
                    'detail' => "Source file missing on disk for attachment #{$attId} (visit_id={$vid}, path={$relPath}).",
                ];

                continue;
            }

            $actualBytes = (int) filesize($resolvedSrcPath);
            $expectedBytes = isset($att['file_size']) ? (int) $att['file_size'] : null;
            if ($expectedBytes !== null && $expectedBytes > 0 && $actualBytes !== $expectedBytes) {
                $attachmentReport['size_mismatches']++;
                $anomalies[] = [
                    'code' => 'ATTACHMENT_BYTE_SIZE_MISMATCH',
                    'table' => 'visit_attachments',
                    'source_id' => $attId,
                    'detail' => "Expected {$expectedBytes} bytes on disk, observed {$actualBytes} bytes.",
                ];
            }

            $sha256 = hash_file('sha256', $resolvedSrcPath);
            if ($sha256 === false) {
                $conflicts[] = "Unable to compute SHA-256 for attachment #{$attId}.";

                continue;
            }

            $attachmentReport['verified_on_disk']++;
            $attachmentReport['sha256_verified'][] = [
                'attachment_id' => $attId,
                'visit_id' => $vid,
                'bytes' => $actualBytes,
                'sha256' => $sha256,
            ];

            $verifiedAttachments[] = [
                'row' => $att,
                'resolved_src_path' => $resolvedSrcPath,
                'actual_bytes' => $actualBytes,
                'sha256' => $sha256,
            ];
        }

        // Validate packages & historical balance variances
        $pkgPaymentCompletedSumByPkg = [];
        $validPackagePayments = [];
        foreach ($rawPackagePayments as $pp) {
            $ppId = (string) ($pp['id'] ?? '');
            $patientPkgId = (string) ($pp['patient_package_id'] ?? '');
            if (! isset($patientPkgMap[$patientPkgId])) {
                $anomalies[] = [
                    'code' => 'PACKAGE_PAYMENT_ORPHAN_ENROLLMENT',
                    'table' => 'package_payments',
                    'source_id' => $ppId,
                    'detail' => "Skipped package payment referencing missing patient_package_id={$patientPkgId}.",
                ];

                continue;
            }
            $recBy = (string) ($pp['recorded_by'] ?? '');
            if ($recBy === '' || ! isset($legacyWorkforceSet[$recBy])) {
                $anomalies[] = [
                    'code' => 'PACKAGE_PAYMENT_ORPHAN_RECORDER',
                    'table' => 'package_payments',
                    'source_id' => $ppId,
                    'detail' => "Substituted default actor for missing recorded_by={$recBy}.",
                ];
            }
            if (($pp['status'] ?? 'completed') === 'completed') {
                $pkgPaymentCompletedSumByPkg[$patientPkgId] = round(
                    ($pkgPaymentCompletedSumByPkg[$patientPkgId] ?? 0.0) + (float) ($pp['amount_paid'] ?? 0),
                    2
                );
            }
            $validPackagePayments[] = $pp;
        }

        $validPatientPackages = [];
        foreach ($rawPatientPackages as $ppkg) {
            $id = (string) ($ppkg['id'] ?? '');
            $pid = (string) ($ppkg['patient_id'] ?? '');
            $pkgId = (string) ($ppkg['package_id'] ?? '');
            if (! isset($legacyPatientSet[$pid]) || ! isset($pkgCatalogSet[$pkgId])) {
                $anomalies[] = [
                    'code' => 'PATIENT_PACKAGE_ORPHAN_REF',
                    'table' => 'patient_packages',
                    'source_id' => $id,
                    'detail' => "Skipped patient_package #{$id} with missing patient or package reference.",
                ];

                continue;
            }
            $contractAmt = round((float) ($ppkg['contract_amount'] ?? 0), 2);
            $remBalance = round((float) ($ppkg['remaining_balance'] ?? 0), 2);
            $impliedPaid = max(0.0, round($contractAmt - $remBalance, 2));
            $recordedCompletedSum = $pkgPaymentCompletedSumByPkg[$id] ?? 0.0;
            if (abs($impliedPaid - $recordedCompletedSum) >= 0.01) {
                $anomalies[] = [
                    'code' => 'PATIENT_PACKAGE_BALANCE_VARIANCE',
                    'table' => 'patient_packages',
                    'source_id' => $id,
                    'detail' => sprintf(
                        'Historical contract-remaining implied paid (%.2f) differs from sum of package_payments (%.2f); exact contract_amount and remaining_balance preserved.',
                        $impliedPaid,
                        $recordedCompletedSum
                    ),
                ];
            }
            $validPatientPackages[] = $ppkg;
        }

        // Validate invoices, items & payments financials
        $txPaidByInvoice = [];
        $validPaymentTransactions = [];
        foreach ($rawPaymentTransactions as $pt) {
            $invId = (string) ($pt['invoice_id'] ?? '');
            if (! isset($invoiceById[$invId])) {
                $anomalies[] = [
                    'code' => 'PAYMENT_TX_ORPHAN_INVOICE',
                    'table' => 'payment_transactions',
                    'source_id' => (string) ($pt['transaction_id'] ?? ''),
                    'detail' => "Skipped payment_transaction referencing missing invoice_id={$invId}.",
                ];

                continue;
            }
            if (strtolower((string) ($pt['action'] ?? 'payment')) === 'payment') {
                $txPaidByInvoice[$invId] = round(($txPaidByInvoice[$invId] ?? 0.0) + (float) ($pt['amount'] ?? 0), 2);
            }
            $validPaymentTransactions[] = $pt;
        }

        $validInvoiceItems = [];
        $itemSumByInvoice = [];
        foreach ($rawInvoiceItems as $ii) {
            $invId = (string) ($ii['invoice_id'] ?? '');
            if (! isset($invoiceById[$invId])) {
                $anomalies[] = [
                    'code' => 'INVOICE_ITEM_ORPHAN_INVOICE_ID',
                    'table' => 'invoice_items',
                    'source_id' => (string) ($ii['invoice_item_id'] ?? ''),
                    'detail' => "Skipped orphan invoice_item referencing missing invoice_id={$invId}.",
                ];

                continue;
            }
            $validInvoiceItems[] = $ii;
            $itemSumByInvoice[$invId] = round(($itemSumByInvoice[$invId] ?? 0.0) + (float) ($ii['line_total'] ?? 0), 2);
        }

        $validInvoices = [];
        $financials = [
            'source_total_fees' => 0.0,
            'migrated_total_fees' => 0.0,
            'source_total_paid' => 0.0,
            'migrated_total_paid' => 0.0,
            'source_total_balance' => 0.0,
            'migrated_total_balance' => 0.0,
            'source_payment_transactions_total' => 0.0,
            'migrated_payment_transactions_total' => 0.0,
            'source_package_contracts_total' => 0.0,
            'migrated_package_contracts_total' => 0.0,
            'source_package_remaining_total' => 0.0,
            'migrated_package_remaining_total' => 0.0,
            'source_package_payments_total' => 0.0,
            'migrated_package_payments_total' => 0.0,
        ];

        foreach ($rawInvoices as $inv) {
            $invId = (string) ($inv['invoice_id'] ?? '');
            $pid = (string) ($inv['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'INVOICE_ORPHAN_PATIENT',
                    'table' => 'invoices',
                    'source_id' => $invId,
                    'detail' => "Skipped invoice referencing missing patient ID {$pid}.",
                ];

                continue;
            }

            $totalAmt = round((float) ($inv['total'] ?? 0), 2);
            $txAmt = round($txPaidByInvoice[$invId] ?? 0.0, 2);
            $payStatus = strtolower((string) ($inv['payment_status'] ?? 'unpaid'));

            if ($txAmt > 0.0) {
                $derivedPaid = min($totalAmt, $txAmt);
                if ($txAmt > $totalAmt + 0.009) {
                    $anomalies[] = [
                        'code' => 'INVOICE_PAYMENT_EXCEEDS_TOTAL',
                        'table' => 'invoices',
                        'source_id' => $invId,
                        'detail' => sprintf('Payment transactions total (%.2f) exceeds invoice total (%.2f).', $txAmt, $totalAmt),
                    ];
                }
            } elseif ($payStatus === 'paid') {
                $derivedPaid = $totalAmt;
                $anomalies[] = [
                    'code' => 'INVOICE_PAID_WITHOUT_TX',
                    'table' => 'invoices',
                    'source_id' => $invId,
                    'detail' => sprintf('Legacy invoice marked paid (%.2f) with zero payment_transactions rows; preserved amount_paid=%.2f.', $totalAmt, $totalAmt),
                ];
            } else {
                $derivedPaid = 0.0;
                if ($payStatus === 'partial') {
                    $anomalies[] = [
                        'code' => 'INVOICE_PARTIAL_WITHOUT_TX',
                        'table' => 'invoices',
                        'source_id' => $invId,
                        'detail' => 'Legacy partial invoice has zero payment_transactions rows.',
                    ];
                }
            }

            $derivedBal = max(0.0, round($totalAmt - $derivedPaid, 2));
            if ($payStatus === 'partial' && $totalAmt > 0.0 && $txAmt >= $totalAmt - 0.009 && $derivedBal <= 0.009) {
                $anomalies[] = [
                    'code' => 'LEGACY_PARTIAL_STATUS_FULLY_PAID_TX',
                    'table' => 'invoices',
                    'source_id' => $invId,
                    'detail' => sprintf(
                        'Legacy invoice marked partial has payment_transactions total (%.2f) covering invoice total (%.2f); derived balance_due=0.00 while preserving legacy payment_status=partial pending accounting sign-off.',
                        $txAmt,
                        $totalAmt
                    ),
                ];
            }
            $itemsSum = round($itemSumByInvoice[$invId] ?? 0.0, 2);
            if ($itemsSum > 0.0 && abs($itemsSum - $totalAmt) >= 0.01) {
                $anomalies[] = [
                    'code' => 'INVOICE_ITEMS_TOTAL_MISMATCH',
                    'table' => 'invoices',
                    'source_id' => $invId,
                    'detail' => sprintf('Invoice total (%.2f) differs from sum of invoice_items.line_total (%.2f); exact invoice total preserved.', $totalAmt, $itemsSum),
                ];
            }

            $financials['source_total_fees'] = round($financials['source_total_fees'] + $totalAmt, 2);
            $financials['source_total_paid'] = round($financials['source_total_paid'] + $derivedPaid, 2);
            $financials['source_total_balance'] = round($financials['source_total_balance'] + $derivedBal, 2);

            $validInvoices[] = [
                'row' => $inv,
                'derived_paid' => $derivedPaid,
                'derived_balance' => $derivedBal,
            ];
        }

        foreach ($validPaymentTransactions as $pt) {
            if (strtolower((string) ($pt['action'] ?? 'payment')) === 'payment') {
                $financials['source_payment_transactions_total'] = round(
                    $financials['source_payment_transactions_total'] + (float) ($pt['amount'] ?? 0),
                    2
                );
            }
        }
        foreach ($validPatientPackages as $ppkg) {
            $financials['source_package_contracts_total'] = round(
                $financials['source_package_contracts_total'] + (float) ($ppkg['contract_amount'] ?? 0),
                2
            );
            $financials['source_package_remaining_total'] = round(
                $financials['source_package_remaining_total'] + (float) ($ppkg['remaining_balance'] ?? 0),
                2
            );
        }
        foreach ($validPackagePayments as $pp) {
            $financials['source_package_payments_total'] = round(
                $financials['source_package_payments_total'] + (float) ($pp['amount_paid'] ?? 0),
                2
            );
        }

        // Validate follow-ups from patient_availability_invitations
        $validFollowUps = [];
        foreach ($rawAvailabilityInvitations as $invRow) {
            $pid = (string) ($invRow['patient_id'] ?? '');
            if (! isset($legacyPatientSet[$pid])) {
                $anomalies[] = [
                    'code' => 'AVAILABILITY_INVITE_ORPHAN_PATIENT',
                    'table' => 'patient_availability_invitations',
                    'source_id' => (string) ($invRow['invitation_id'] ?? ''),
                    'detail' => "Skipped availability invitation referencing missing patient ID {$pid}.",
                ];

                continue;
            }
            $validFollowUps[] = $invRow;
        }

        // Non-standard phone preflight warnings (zero raw phone PII in detail!)
        foreach ($allLegacyUsers as $uRow) {
            $rawPhone = trim((string) ($uRow['phone'] ?? ''));
            if ($rawPhone === '' || $sanitize) {
                continue;
            }
            try {
                $this->cryptoService->encryptPhone($rawPhone);
            } catch (InvalidArgumentException) {
                $role = strtolower((string) ($uRow['role'] ?? 'patient'));
                $uid = (string) ($uRow['id'] ?? '');
                $anomalies[] = [
                    'code' => 'NON_STANDARD_PHONE_FORMAT',
                    'table' => $role === 'patient' ? 'users_patient' : 'users_workforce',
                    'source_id' => $uid,
                    'detail' => 'Non-E164 legacy phone format preserved via fallback AES-256-GCM envelope encryption.',
                ];
            }
        }

        // Partition legacy doctor schedules (settings + weekly day toggles), skipping non-doctor placeholders
        $workforceRoleByLegacyId = [];
        foreach ($legacyWorkforce as $uRow) {
            $uid = (string) ($uRow['id'] ?? '');
            if ($uid !== '') {
                $workforceRoleByLegacyId[$uid] = strtolower(trim((string) ($uRow['role'] ?? 'staff')));
            }
        }
        $weeklyScheduleByDocId = [];
        foreach ($rawDoctorWeeklySchedules as $wsRow) {
            $did = (string) ($wsRow['doctor_id'] ?? '');
            $day = strtolower(trim((string) ($wsRow['day_of_week'] ?? '')));
            if ($did !== '' && $day !== '') {
                $dayPrefix = substr($day, 0, 3);
                if (in_array($dayPrefix, ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], true)) {
                    $weeklyScheduleByDocId[$did][$dayPrefix] = ((int) ($wsRow['is_available'] ?? 0)) === 1;
                }
            }
        }
        $availabilityByDocId = [];
        foreach ($rawDoctorAvailability as $daRow) {
            $did = (string) ($daRow['doctor_id'] ?? '');
            if ($did !== '') {
                $availabilityByDocId[$did] = $daRow;
            }
        }
        $validDoctorSchedules = [];
        $allScheduleDocIds = array_unique(array_merge(array_keys($availabilityByDocId), array_keys($weeklyScheduleByDocId)));
        foreach ($allScheduleDocIds as $did) {
            if (($workforceRoleByLegacyId[$did] ?? null) !== 'doctor') {
                $anomalies[] = [
                    'code' => 'DOCTOR_SCHEDULE_NON_DOCTOR_SKIPPED',
                    'table' => 'doctor_availability_settings',
                    'source_id' => $did,
                    'detail' => "Skipped legacy schedule for non-doctor user_id={$did} (role=" . ($workforceRoleByLegacyId[$did] ?? 'unknown') . ').',
                ];

                continue;
            }
            $validDoctorSchedules[] = [
                'doctor_id' => $did,
                'settings' => $availabilityByDocId[$did] ?? null,
                'weekly' => $weeklyScheduleByDocId[$did] ?? [],
            ];
        }

        $validQueueCounters = [];
        foreach ($rawQueueTicketCounters as $qtcRow) {
            $qDate = $this->parseDate($qtcRow['queue_date'] ?? null);
            if ($qDate === null) {
                continue;
            }
            $validQueueCounters[] = $qtcRow;
        }

        $validUserPreferences = [];
        foreach ($rawUserPreferences as $upRow) {
            $uid = (string) ($upRow['user_id'] ?? '');
            if (isset($legacyWorkforceSet[$uid]) && ! empty($upRow['pref_key'])) {
                $validUserPreferences[] = $upRow;
            }
        }

        $validAuditLogs = [];
        foreach ($rawAuditLogs as $alRow) {
            if (! empty($alRow['log_id'])) {
                $validAuditLogs[] = $alRow;
            }
        }

        // Explicitly classify excluded transient/communication tables (never blindly migrate or re-queue)
        if (! empty($rawAppointmentTokens)) {
            $anomalies[] = [
                'code' => 'LEGACY_APPOINTMENT_TOKENS_EXCLUDED',
                'table' => 'appointment_tokens',
                'source_id' => null,
                'detail' => sprintf('Safely excluded %d hashed legacy appointment_tokens (expired/used/origin-bound; re-issue cleanly in DENTRA if needed).', count($rawAppointmentTokens)),
            ];
        }
        if (! empty($rawPushSubscriptions)) {
            $anomalies[] = [
                'code' => 'LEGACY_PUSH_SUBSCRIPTIONS_EXCLUDED',
                'table' => 'push_subscriptions',
                'source_id' => null,
                'detail' => sprintf('Safely excluded %d legacy WebPush endpoints bound to legacy origin & VAPID keypair.', count($rawPushSubscriptions)),
            ];
        }
        if (! empty($rawEmailJobs)) {
            $anomalies[] = [
                'code' => 'LEGACY_EMAIL_JOBS_EXCLUDED',
                'table' => 'email_jobs',
                'source_id' => null,
                'detail' => sprintf('Safely excluded %d historical legacy email_jobs rows to prevent duplicate outbound email triggers.', count($rawEmailJobs)),
            ];
        }
        if (! empty($rawAppointmentEmailDeliveries)) {
            $anomalies[] = [
                'code' => 'LEGACY_EMAIL_DELIVERIES_EXCLUDED',
                'table' => 'appointment_email_deliveries',
                'source_id' => null,
                'detail' => sprintf('Safely excluded %d historical appointment_email_deliveries telemetry rows (zero pending resend risk).', count($rawAppointmentEmailDeliveries)),
            ];
        }
        if (! empty($rawNotifications)) {
            $anomalies[] = [
                'code' => 'LEGACY_NOTIFICATIONS_OWNER_DECISION',
                'table' => 'notifications',
                'source_id' => null,
                'detail' => sprintf('Excluded %d plaintext legacy in-app notifications (requires owner decision; historical clinical data remains intact in visits/appointments).', count($rawNotifications)),
            ];
        }

        $counts = [
            'workforce_users' => ['source' => count($legacyWorkforce), 'migrated' => 0, 'updated_idempotent' => 0],
            'patients' => ['source' => count($legacyPatients), 'migrated' => 0, 'updated_idempotent' => 0],
            'doctor_assignments' => ['source' => count($validAssignments), 'migrated' => 0, 'updated_idempotent' => 0],
            'release_logs' => ['source' => count($validReleaseLogs), 'migrated' => 0, 'updated_idempotent' => 0],
            'appointments' => ['source' => count($validAppointments), 'migrated' => 0, 'updated_idempotent' => 0],
            'queue_tickets' => ['source' => count($validQueueTickets), 'migrated' => 0, 'updated_idempotent' => 0],
            'visits' => ['source' => count($validVisits) + count($standaloneMedicalRecords), 'migrated' => 0, 'updated_idempotent' => 0],
            'clinical_notes' => ['source' => count($validVisits) + count($standaloneMedicalRecords), 'migrated' => 0, 'updated_idempotent' => 0],
            'index_card_rows' => ['source' => count($rawVisitLedger) + count($validVisitServices) + count($validSessionItems), 'migrated' => 0, 'updated_idempotent' => 0],
            'ledger_edit_logs' => ['source' => count($rawLedgerEditLogs), 'migrated' => 0, 'updated_idempotent' => 0],
            'odontogram_records' => ['source' => count($candidateOdontogramRows), 'migrated' => 0, 'updated_idempotent' => 0],
            'treatment_plan_items' => ['source' => \Illuminate\Support\Facades\Schema::hasTable('treatment_plan_items') ? count($validPlanItems) : 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'attachments' => ['source' => count($verifiedAttachments), 'migrated' => 0, 'updated_idempotent' => 0],
            'clinic_packages' => ['source' => count($rawClinicPackages), 'migrated' => 0, 'updated_idempotent' => 0],
            'patient_packages' => ['source' => count($validPatientPackages), 'migrated' => 0, 'updated_idempotent' => 0],
            'package_payments' => ['source' => count($validPackagePayments), 'migrated' => 0, 'updated_idempotent' => 0],
            'invoices' => ['source' => count($validInvoices), 'migrated' => 0, 'updated_idempotent' => 0],
            'invoice_items' => ['source' => count($validInvoiceItems), 'migrated' => 0, 'updated_idempotent' => 0],
            'payments' => ['source' => count($validPaymentTransactions), 'migrated' => 0, 'updated_idempotent' => 0],
            'follow_ups' => ['source' => count($validFollowUps), 'migrated' => 0, 'updated_idempotent' => 0],
            'dentist_schedules' => ['source' => count($validDoctorSchedules), 'migrated' => 0, 'updated_idempotent' => 0],
            'queue_ticket_counters' => ['source' => count($validQueueCounters), 'migrated' => 0, 'updated_idempotent' => 0],
            'user_preferences' => ['source' => count($validUserPreferences), 'migrated' => 0, 'updated_idempotent' => 0],
            'audit_logs' => ['source' => count($validAuditLogs), 'migrated' => 0, 'updated_idempotent' => 0],
        ];

        $sourceChecksums = $this->computeSqlSourceChecksums(
            legacyWorkforce: $legacyWorkforce,
            legacyPatients: $legacyPatients,
            validAssignments: $validAssignments,
            validReleaseLogs: $validReleaseLogs,
            validAppointments: $validAppointments,
            validQueueTickets: $validQueueTickets,
            validVisits: $validVisits,
            medicalRecordsByVisitId: $medicalRecordsByVisitId,
            standaloneMedicalRecords: $standaloneMedicalRecords,
            rawVisitLedger: $rawVisitLedger,
            validVisitServices: $validVisitServices,
            validSessionItems: $validSessionItems,
            rawLedgerEditLogs: $rawLedgerEditLogs,
            candidateOdontogramRows: $candidateOdontogramRows,
            verifiedAttachments: $verifiedAttachments,
            rawClinicPackages: $rawClinicPackages,
            validPatientPackages: $validPatientPackages,
            validInvoices: $validInvoices,
            validInvoiceItems: $validInvoiceItems,
            validPaymentTransactions: $validPaymentTransactions,
            validPackagePayments: $validPackagePayments,
            validFollowUps: $validFollowUps,
            validDoctorSchedules: $validDoctorSchedules,
            validQueueCounters: $validQueueCounters,
            validUserPreferences: $validUserPreferences,
            validAuditLogs: $validAuditLogs,
            validPlanItems: \Illuminate\Support\Facades\Schema::hasTable('treatment_plan_items') ? $validPlanItems : []
        );

        $existingCrosswalks = $tenant
            ? LegacyIdCrosswalk::withoutGlobalScopes()
                ->where('tenant_id', $effectiveTenantId)
                ->where('source_system', self::SOURCE_SYSTEM)
                ->get()
            : collect();

        foreach ($existingCrosswalks as $cw) {
            $key = "{$cw->source_table}:{$cw->source_id}";
            if (! isset($sourceChecksums[$key])) {
                continue;
            }
            $expectedSpec = $sourceChecksums[$key];
            $checksumChanged = ! empty($cw->source_checksum)
                && ! hash_equals((string) $cw->source_checksum, $expectedSpec['checksum']);
            $targetTableChanged = $cw->v2_table !== $expectedSpec['v2_table'];

            if ($checksumChanged || $targetTableChanged) {
                $detail = sprintf(
                    'Changed-source conflict on %s#%s (prior batch=%s, stored_v2=%s/%s vs incoming=%s/%s); refusing silent overwrite.',
                    $cw->source_table,
                    $cw->source_id,
                    $cw->migration_batch,
                    $cw->v2_table,
                    substr((string) $cw->source_checksum, 0, 12),
                    $expectedSpec['v2_table'],
                    substr($expectedSpec['checksum'], 0, 12)
                );
                $conflicts[] = $detail;
                $anomalies[] = [
                    'code' => 'CROSSWALK_SOURCE_CHECKSUM_CONFLICT',
                    'table' => $cw->source_table,
                    'source_id' => $cw->source_id,
                    'detail' => $detail,
                ];
            }
        }

        $anomalySummary = $this->summarizeAnomalies($anomalies);

        if ($dryRun) {
            foreach ($counts as $k => $v) {
                $counts[$k]['migrated'] = $v['source'];
            }
            $financials['migrated_total_fees'] = $financials['source_total_fees'];
            $financials['migrated_total_paid'] = $financials['source_total_paid'];
            $financials['migrated_total_balance'] = $financials['source_total_balance'];
            $financials['migrated_payment_transactions_total'] = $financials['source_payment_transactions_total'];
            $financials['migrated_package_contracts_total'] = $financials['source_package_contracts_total'];
            $financials['migrated_package_remaining_total'] = $financials['source_package_remaining_total'];
            $financials['migrated_package_payments_total'] = $financials['source_package_payments_total'];

            return [
                'dry_run' => true,
                'sanitized' => $sanitize,
                'batch_id' => $resolvedBatchId,
                'source_path' => $parsed['source_path'],
                'source_file_sha256' => $parsed['source_file_sha256'],
                'source_file_bytes' => $parsed['source_file_bytes'],
                'schema_tables_count' => $parsed['schema_tables_count'],
                'tenant_id' => $effectiveTenantId,
                'branch_id' => $effectiveBranchId,
                'counts' => $counts,
                'financials' => $financials,
                'attachments_report' => $attachmentReport,
                'anomaly_summary' => $anomalySummary,
                'anomalies' => $anomalies,
                'crosswalk_count' => $existingCrosswalks->count(),
                'checksum_conflicts_detected' => $anomalySummary['CROSSWALK_SOURCE_CHECKSUM_CONFLICT'] ?? 0,
                'aborted_on_conflict' => ! empty($conflicts),
                'reconciled' => $this->isReconciled($conflicts, $financials),
                'conflicts' => $conflicts,
            ];
        }

        // Fail closed BEFORE mutating any live DB rows or attachment files if changed-source or duplicate conflicts exist
        if (! empty($conflicts)) {
            if ($tenant) {
                $this->auditService->logSecurityEvent(
                    actorType: 'user',
                    actorId: $effectiveDoctorId,
                    action: 'legacy.sql_migration.conflict_aborted',
                    tenantId: $effectiveTenantId,
                    resourceType: 'tenant',
                    resourceId: $effectiveTenantId,
                    context: [
                        'branch_id' => $effectiveBranchId,
                        'batch_id' => $resolvedBatchId,
                        'source_file_sha256' => $parsed['source_file_sha256'],
                        'conflicts_count' => count($conflicts),
                        'conflicts_preview' => array_slice($conflicts, 0, 10),
                    ]
                );
            }

            return [
                'dry_run' => false,
                'sanitized' => $sanitize,
                'batch_id' => $resolvedBatchId,
                'source_path' => $parsed['source_path'],
                'source_file_sha256' => $parsed['source_file_sha256'],
                'source_file_bytes' => $parsed['source_file_bytes'],
                'schema_tables_count' => $parsed['schema_tables_count'],
                'tenant_id' => $effectiveTenantId,
                'branch_id' => $effectiveBranchId,
                'counts' => $counts,
                'financials' => $financials,
                'attachments_report' => $attachmentReport,
                'anomaly_summary' => $anomalySummary,
                'anomalies' => $anomalies,
                'crosswalk_count' => $existingCrosswalks->count(),
                'checksum_conflicts_detected' => $anomalySummary['CROSSWALK_SOURCE_CHECKSUM_CONFLICT'] ?? 0,
                'aborted_on_conflict' => true,
                'reconciled' => false,
                'conflicts' => $conflicts,
            ];
        }

        // LIVE transactional SQL import
        $crosswalkCreatedCount = 0;
        $newlyWrittenStoragePaths = [];

        try {
            DB::transaction(function () use (
                $parsed,
                $tenant,
                $effectiveTenantId,
                $effectiveBranchId,
                $effectiveDoctorId,
                $resolvedBatchId,
                $sanitize,
                $backupManifest,
                $sourceChecksums,
                $legacyWorkforce,
                $legacyPatients,
                $validAssignments,
                $validReleaseLogs,
                $validAppointments,
                $validQueueTickets,
                $validVisits,
                $medicalRecordsByVisitId,
                $standaloneMedicalRecords,
                $rawVisitLedger,
                $rawLedgerEditLogs,
                $validVisitServices,
                $validSessionItems,
                $validPlanItems,
                $tpiById,
                $candidateOdontogramRows,
                $verifiedAttachments,
                $rawClinicPackages,
                $validPatientPackages,
                $validPackagePayments,
                $validInvoices,
                $validInvoiceItems,
                $validPaymentTransactions,
                $validFollowUps,
                $validDoctorSchedules,
                $validQueueCounters,
                $validUserPreferences,
                $validAuditLogs,
                $legacyPatientSet,
                &$counts,
                &$financials,
                &$attachmentReport,
                &$crosswalkCreatedCount,
                &$newlyWrittenStoragePaths
            ) {
            $wfMap = [];       // legacy user_id => V2 user_id
            $patientMap = [];  // legacy user_id => Patient model
            $apptMap = [];     // legacy appointment_id => V2 Appointment id
            $qtMap = [];       // legacy queue_id => V2 QueueTicket id
            $visitMap = [];    // legacy visit_id => V2 PatientVisit model
            $ledgerMap = [];   // legacy ledger_id => V2 VisitTreatmentLedger id
            $visitServiceLedgerIds = [];
            $pkgCatalogMap = []; // legacy clinic_packages.id => V2 ClinicPackage model
            $patientPkgMap = []; // legacy patient_packages.id => V2 PatientPackage model
            $invoiceMap = [];    // legacy invoices.invoice_id => V2 Invoice model
            $paymentTxMap = [];  // legacy payment_transactions.transaction_id => V2 PaymentTransaction model

            // 1. Migrate Workforce Users (admin, doctor, staff)
            foreach ($legacyWorkforce as $uRow) {
                $legacyId = (string) $uRow['id'];
                $role = strtolower(trim((string) ($uRow['role'] ?? 'staff')));
                $v2Role = in_array($role, ['admin', 'doctor', 'staff'], true) ? $role : 'staff';

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'users_workforce', $legacyId);
                $user = $existingXwalk ? User::withTrashed()->find($existingXwalk->v2_id) : null;
                $reusedExistingUser = false;
                $createdTenantMembership = false;
                $createdBranchMembership = false;
                $createdDentistProfile = false;

                $emailRaw = $sanitize
                    ? "legacy.{$v2Role}.{$legacyId}@dentra.local"
                    : (! empty($uRow['email']) ? strtolower(trim((string) $uRow['email'])) : "legacy.{$v2Role}.{$legacyId}@dentra.local");

                $phoneRaw = $sanitize
                    ? ('0917111' . str_pad(substr(preg_replace('/\D/', '', $legacyId) ?: '0', -4), 4, '0', STR_PAD_LEFT))
                    : trim((string) ($uRow['phone'] ?? ''));

                if (! $user) {
                    $matchedByEmail = User::withTrashed()->where('email_lookup_hmac', $this->envelopeCrypto->computeLookupHmac($emailRaw, 'EMAIL_LOOKUP_KEY_V1'))->first();
                    if ($matchedByEmail) {
                        $user = $matchedByEmail;
                        if ($user->trashed()) {
                            $user->restore();
                        }
                        $reusedExistingUser = true;
                        $counts['workforce_users']['updated_idempotent']++;
                    } else {
                        $names = $sanitize
                            ? [
                                'first_name' => 'Synthetic' . ucfirst($v2Role),
                                'middle_name' => null,
                                'last_name' => "Legacy{$legacyId}",
                                'suffix' => null,
                            ]
                            : $this->resolveSplitNames($uRow, 'Clinic', 'Member');
                        $phoneData = $this->encryptUserPhone($phoneRaw);

                        $user = new User([
                            'first_name' => $names['first_name'],
                            'middle_name' => $sanitize ? null : $names['middle_name'],
                            'last_name' => $names['last_name'],
                            'suffix' => $sanitize ? null : ($uRow['suffix'] ?? null),
                            'role' => $v2Role,
                            'status' => ((int) ($uRow['account_enabled'] ?? 1)) === 1 ? 'active' : 'inactive',
                        ]);
                        $user->setEmailAddress($emailRaw);
                        if ($phoneData['ciphertext'] !== null) {
                            $user->phone_ciphertext = $phoneData['ciphertext'];
                            $user->phone_lookup_hmac = $phoneData['hmac'];
                        }
                        if (! $sanitize && ! empty($uRow['password']) && ! empty(password_get_info((string) $uRow['password'])['algo'])) {
                            $user->setRawHashedPassword((string) $uRow['password']);
                        } else {
                            $user->password = Str::random(32);
                        }
                        $user->save();
                        $counts['workforce_users']['migrated']++;
                    }
                } else {
                    $counts['workforce_users']['updated_idempotent']++;
                    $reusedExistingUser = (bool) ($existingXwalk?->metadata['reused_existing'] ?? false);
                }

                $tm = TenantMembership::where('tenant_id', $effectiveTenantId)->where('user_id', $user->id)->first();
                if (! $tm) {
                    TenantMembership::create([
                        'tenant_id' => $effectiveTenantId,
                        'user_id' => $user->id,
                        'role' => $v2Role,
                        'status' => ((int) ($uRow['account_enabled'] ?? 1)) === 1 ? 'active' : 'inactive',
                        'joined_at' => $this->parseDateTime($uRow['created_at'] ?? null) ?? now(),
                    ]);
                    $createdTenantMembership = true;
                }

                $bmRole = $v2Role === 'admin' ? 'branch_admin' : $v2Role;
                $bm = BranchMembership::where('tenant_id', $effectiveTenantId)
                    ->where('branch_id', $effectiveBranchId)
                    ->where('user_id', $user->id)
                    ->first();
                if (! $bm) {
                    BranchMembership::create([
                        'tenant_id' => $effectiveTenantId,
                        'branch_id' => $effectiveBranchId,
                        'user_id' => $user->id,
                        'role' => $bmRole,
                        'status' => ((int) ($uRow['account_enabled'] ?? 1)) === 1 ? 'active' : 'inactive',
                    ]);
                    $createdBranchMembership = true;
                }

                if ($v2Role === 'doctor') {
                    $dp = DentistProfile::where('tenant_id', $effectiveTenantId)->where('user_id', $user->id)->first();
                    if (! $dp) {
                        $license = trim((string) ($uRow['license_number'] ?? ''));
                        $dp = DentistProfile::create([
                            'tenant_id' => $effectiveTenantId,
                            'user_id' => $user->id,
                            'license_number' => $license !== '' ? $license : ($sanitize ? "LIC-LEG-{$legacyId}" : null),
                            'specialization' => $uRow['specialization'] ?? 'General Dentistry',
                        ]);

                        $verifierMembership = TenantMembership::where('tenant_id', $effectiveTenantId)
                            ->where('status', 'active')
                            ->whereIn('role', ['org_owner', 'admin'])
                            ->where('user_id', '!=', $user->id)
                            ->first();
                        $verifier = $verifierMembership ? User::find($verifierMembership->user_id) : null;
                        if ($verifier && ! empty(trim((string) $dp->license_number))) {
                            try {
                                $dp->verify($verifier);
                            } catch (Throwable) {
                                // Retain unverified credential state when tenant lacks eligible non-self verifier
                            }
                        }

                        $createdDentistProfile = true;
                    }
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'users_workforce',
                    sourceId: $legacyId,
                    v2Table: 'users',
                    v2Id: (int) $user->id,
                    checksum: $sourceChecksums["users_workforce:{$legacyId}"]['checksum'] ?? hash('sha256', "wf:{$legacyId}:{$v2Role}"),
                    metadata: $existingXwalk?->metadata ?? [
                        'reused_existing' => $reusedExistingUser,
                        'created_tenant_membership' => $createdTenantMembership,
                        'created_branch_membership' => $createdBranchMembership,
                        'created_dentist_profile' => $createdDentistProfile,
                    ],
                    createdCounter: $crosswalkCreatedCount
                );

                $wfMap[$legacyId] = (int) $user->id;
            }

            // 2. Migrate Patients (with encrypted PII & optional --sanitize)
            $seenPatientEmailHmacs = [];
            foreach ($legacyPatients as $pRow) {
                $legacyId = (string) $pRow['id'];
                $chartNumber = 'LEG-' . str_pad($legacyId, 5, '0', STR_PAD_LEFT);

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'users_patient', $legacyId);
                $patient = $existingXwalk
                    ? Patient::withoutGlobalScopes()->withTrashed()->find($existingXwalk->v2_id)
                    : Patient::withoutGlobalScopes()->withTrashed()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('chart_number', $chartNumber)
                        ->first();

                $names = $sanitize
                    ? ['first_name' => "SyntheticPatient{$legacyId}", 'middle_name' => null, 'last_name' => "Legacy{$legacyId}", 'suffix' => null]
                    : $this->resolveSplitNames($pRow, 'Patient', "Record{$legacyId}");

                $emailRaw = $sanitize
                    ? "legacy.patient.{$legacyId}@dentra.local"
                    : (! empty($pRow['email']) ? strtolower(trim((string) $pRow['email'])) : null);

                $emailEnc = ['ciphertext' => null, 'hmac' => null];
                if ($emailRaw !== null) {
                    $candidateEnc = $this->cryptoService->encryptEmail($emailRaw);
                    $existingCollision = isset($seenPatientEmailHmacs[$candidateEnc['hmac']])
                        || Patient::withoutGlobalScopes()
                            ->where('tenant_id', $effectiveTenantId)
                            ->where('email_lookup_hmac', $candidateEnc['hmac'])
                            ->when($patient, fn ($q) => $q->where('id', '!=', $patient->id))
                            ->exists();

                    if ($existingCollision) {
                        $emailEnc = ['ciphertext' => $candidateEnc['ciphertext'], 'hmac' => null];
                    } else {
                        $emailEnc = $candidateEnc;
                        $seenPatientEmailHmacs[$candidateEnc['hmac']] = true;
                    }
                }

                $phoneRaw = $sanitize
                    ? ('0917222' . str_pad(substr(preg_replace('/\D/', '', $legacyId) ?: '0', -4), 4, '0', STR_PAD_LEFT))
                    : trim((string) ($pRow['phone'] ?? ''));

                $phoneEnc = $this->encryptPatientPhone($phoneRaw);
                $dob = $this->parseDate($pRow['birthday'] ?? null);
                $gender = $this->normalizeGender($pRow['gender'] ?? null);
                $address = $sanitize ? "Synthetic Address #{$legacyId}" : ($pRow['address'] ?? null);
                $intakeSource = ((int) ($pRow['is_walk_in'] ?? 0)) === 1 ? 'walk_in' : 'other';

                $payload = [
                    'first_name' => $names['first_name'],
                    'middle_name' => $names['middle_name'],
                    'last_name' => $names['last_name'],
                    'suffix' => $names['suffix'],
                    'email_ciphertext' => $emailEnc['ciphertext'],
                    'email_lookup_hmac' => $emailEnc['hmac'],
                    'phone_ciphertext' => $phoneEnc['ciphertext'],
                    'phone_lookup_hmac' => $phoneEnc['hmac'],
                    'address' => $address,
                    'dob' => $dob,
                    'gender' => $gender,
                    'intake_source' => $intakeSource,
                    'status' => 'active',
                ];

                if ($patient) {
                    if ($patient->trashed()) {
                        $patient->restore();
                    }
                    $patient->update($payload);
                    $counts['patients']['updated_idempotent']++;
                } else {
                    $patient = Patient::withoutGlobalScopes()->create(array_merge($payload, [
                        'tenant_id' => $effectiveTenantId,
                        'chart_number' => $chartNumber,
                    ]));
                    $counts['patients']['migrated']++;
                }

                PatientBranchAssignment::firstOrCreate(
                    [
                        'tenant_id' => $effectiveTenantId,
                        'patient_id' => $patient->id,
                        'branch_id' => $effectiveBranchId,
                    ],
                    [
                        'assignment_type' => 'primary',
                        'assigned_at' => $this->parseDateTime($pRow['created_at'] ?? null) ?? now(),
                    ]
                );

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'users_patient',
                    sourceId: $legacyId,
                    v2Table: 'patients',
                    v2Id: (int) $patient->id,
                    checksum: $sourceChecksums["users_patient:{$legacyId}"]['checksum'] ?? hash('sha256', "patient:{$legacyId}:{$chartNumber}"),
                    metadata: ['reused_existing' => false, 'chart_number' => $chartNumber],
                    createdCounter: $crosswalkCreatedCount
                );

                $patientMap[$legacyId] = $patient;
            }

            // 3. Migrate Doctor Assignments
            foreach ($validAssignments as $aRow) {
                $legacyId = (string) $aRow['assignment_id'];
                $patient = $patientMap[(string) $aRow['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $doctorId = $wfMap[(string) ($aRow['doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $assignedById = $wfMap[(string) ($aRow['assigned_by'] ?? '')] ?? $effectiveDoctorId;
                $closedById = ! empty($aRow['closed_by_user_id'])
                    ? ($wfMap[(string) $aRow['closed_by_user_id']] ?? null)
                    : null;

                $transferType = in_array($aRow['transfer_type'] ?? '', ['direct_assignment', 'direct_transfer', 'system', 'release'], true)
                    ? $aRow['transfer_type']
                    : 'direct_assignment';

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'patient_assignments', $legacyId);
                $existing = $existingXwalk ? PatientDoctorAssignment::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctorId,
                    'assigned_by_user_id' => $assignedById,
                    'transfer_type' => $transferType,
                    'transfer_reason' => $aRow['transfer_reason'] ?? null,
                    'is_active' => ((int) ($aRow['is_active'] ?? 0)) === 1,
                    'assigned_at' => $this->parseDateTime($aRow['assigned_at'] ?? null) ?? now(),
                    'closed_by_user_id' => $closedById,
                    'closed_at' => $this->parseDateTime($aRow['closed_at'] ?? null),
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['doctor_assignments']['updated_idempotent']++;
                } else {
                    $existing = PatientDoctorAssignment::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['doctor_assignments']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'patient_assignments',
                    sourceId: $legacyId,
                    v2Table: 'patient_doctor_assignments',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["patient_assignments:{$legacyId}"]['checksum'] ?? hash('sha256', "pa:{$legacyId}:{$patient->id}:{$doctorId}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 4. Migrate Release Logs
            foreach ($validReleaseLogs as $rRow) {
                $legacyId = (string) $rRow['release_id'];
                $patient = $patientMap[(string) $rRow['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $fromDoctorId = $wfMap[(string) ($rRow['from_doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $releasedById = $wfMap[(string) ($rRow['released_by'] ?? '')] ?? $effectiveDoctorId;

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'patient_release_logs', $legacyId);
                $existing = $existingXwalk ? PatientReleaseLog::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'from_doctor_id' => $fromDoctorId,
                    'released_by_user_id' => $releasedById,
                    'released_by_role' => $rRow['released_by_role'] ?? 'doctor',
                    'reason' => trim((string) ($rRow['reason'] ?? '')) !== '' ? (string) $rRow['reason'] : 'Migrated legacy release',
                    'released_at' => $this->parseDateTime($rRow['released_at'] ?? null) ?? now(),
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['release_logs']['updated_idempotent']++;
                } else {
                    $existing = PatientReleaseLog::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['release_logs']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'patient_release_logs',
                    sourceId: $legacyId,
                    v2Table: 'patient_release_logs',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["patient_release_logs:{$legacyId}"]['checksum'] ?? hash('sha256', "prl:{$legacyId}:{$patient->id}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 5. Migrate Appointments
            foreach ($validAppointments as $apptRow) {
                $legacyId = (string) $apptRow['appointment_id'];
                $patient = $patientMap[(string) $apptRow['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $dentistUserId = $wfMap[(string) ($apptRow['doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $startAt = $this->parseDateTime($apptRow['scheduled_start_at'] ?? null);
                $endAt = $this->parseDateTime($apptRow['scheduled_end_at'] ?? null);
                $apptDay = $this->parseDate($apptRow['appointment_day'] ?? null)
                    ?? ($this->parseDate($apptRow['appointment_date'] ?? null))
                    ?? ($startAt?->toDateString() ?? now()->toDateString());

                $rawSched = (string) ($apptRow['scheduling_type'] ?? 'fixed_one_hour');
                $schedulingType = match ($rawSched) {
                    'fixed_one_hour', 'open_time' => $rawSched,
                    default => $startAt !== null ? 'fixed_one_hour' : 'open_time',
                };

                $rawStatus = strtolower((string) ($apptRow['status'] ?? 'pending_confirmation'));
                $status = match ($rawStatus) {
                    'pending_confirmation', 'confirmed', 'checked_in', 'seated', 'completed', 'cancelled', 'no_show', 'needs_reschedule' => $rawStatus,
                    'transferred' => 'needs_reschedule',
                    default => 'pending_confirmation',
                };

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'appointments', $legacyId);
                $existing = $existingXwalk ? Appointment::withoutGlobalScopes()->withTrashed()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'dentist_user_id' => $dentistUserId,
                    'scheduling_type' => $schedulingType,
                    'purpose' => isset($apptRow['purpose']) ? Str::limit((string) $apptRow['purpose'], 255, '') : null,
                    'appointment_day' => $apptDay,
                    'scheduled_start_at' => $startAt,
                    'scheduled_end_at' => $endAt,
                    'status' => $status,
                    'notes' => $apptRow['notes'] ?? null,
                    'booked_by_user_id' => $dentistUserId,
                    'cancelled_at' => $this->parseDateTime($apptRow['cancelled_at'] ?? null),
                ];

                if ($existing) {
                    if ($existing->trashed()) {
                        $existing->restore();
                    }
                    $existing->update($attrs);
                    $counts['appointments']['updated_idempotent']++;
                } else {
                    $existing = Appointment::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['appointments']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'appointments',
                    sourceId: $legacyId,
                    v2Table: 'appointments',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["appointments:{$legacyId}"]['checksum'] ?? hash('sha256', "appt:{$legacyId}:{$apptDay}:{$status}"),
                    metadata: ['reused_existing' => false, 'legacy_scheduling_type' => $rawSched, 'legacy_status' => $rawStatus],
                    createdCounter: $crosswalkCreatedCount
                );

                $apptMap[$legacyId] = (int) $existing->id;
            }

            // 6. Migrate Queue Tickets (visit_id will be attached once patient_visits are migrated)
            foreach ($validQueueTickets as $qRow) {
                $legacyId = (string) $qRow['queue_id'];
                $patient = $patientMap[(string) $qRow['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $dentistId = ! empty($qRow['doctor_id']) ? ($wfMap[(string) $qRow['doctor_id']] ?? null) : null;
                $scheduledDentistId = ! empty($qRow['scheduled_doctor_id']) ? ($wfMap[(string) $qRow['scheduled_doctor_id']] ?? null) : null;
                $checkedInById = $wfMap[(string) ($qRow['checked_in_by_user_id'] ?? '')] ?? $effectiveDoctorId;
                $apptV2Id = ! empty($qRow['appointment_id']) ? ($apptMap[(string) $qRow['appointment_id']] ?? null) : null;

                $rawStatus = strtolower(trim((string) ($qRow['status'] ?? '')));
                $completedAt = $this->parseDateTime($qRow['completed_time'] ?? null);
                $status = match ($rawStatus) {
                    'pending', 'waiting', 'current', 'done', 'cancelled' => $rawStatus,
                    '' => $completedAt !== null ? 'done' : 'cancelled',
                    default => 'cancelled',
                };

                $rawQueueType = (string) ($qRow['queue_type'] ?? 'walk_in');
                $isWalkIn = ((int) ($qRow['is_walk_in'] ?? 0)) === 1;
                $queueType = match ($rawQueueType) {
                    'fixed_one_hour', 'open_time', 'walk_in' => $rawQueueType,
                    default => $isWalkIn ? 'walk_in' : (! empty($qRow['scheduled_start_at']) ? 'fixed_one_hour' : 'open_time'),
                };

                $queueDate = $this->parseDate($qRow['queue_date'] ?? null) ?? now()->toDateString();
                $queueCode = substr(trim((string) ($qRow['queue_code'] ?? "LEG-Q-{$legacyId}")), 0, 32);

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'queue_tickets', $legacyId);
                $existing = $existingXwalk
                    ? QueueTicket::withoutGlobalScopes()->withTrashed()->find($existingXwalk->v2_id)
                    : null;

                if (! $existing) {
                    $codeTaken = QueueTicket::withoutGlobalScopes()->withTrashed()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('branch_id', $effectiveBranchId)
                        ->where('queue_code', $queueCode)
                        ->exists();
                    if ($codeTaken) {
                        $queueCode = substr("LEG-{$legacyId}-{$queueCode}", 0, 32);
                    }
                }

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'dentist_user_id' => $dentistId,
                    'scheduled_dentist_user_id' => $scheduledDentistId,
                    'patient_id' => $patient->id,
                    'appointment_id' => $apptV2Id,
                    'queue_date' => $queueDate,
                    'queue_number' => (int) ($qRow['queue_number'] ?? 1),
                    'status' => $status,
                    'queue_type' => $queueType,
                    'scheduled_start_at' => $this->parseDateTime($qRow['scheduled_start_at'] ?? null),
                    'scheduled_end_at' => $this->parseDateTime($qRow['scheduled_end_at'] ?? null),
                    'is_walk_in' => $isWalkIn,
                    'checked_in_by_user_id' => $checkedInById,
                    'check_in_time' => $this->parseDateTime($qRow['check_in_time'] ?? null) ?? now(),
                    'started_at' => $this->parseDateTime($qRow['started_at'] ?? null),
                    'completed_time' => $completedAt,
                ];

                if ($existing) {
                    if ($existing->trashed()) {
                        $existing->restore();
                    }
                    $existing->update($attrs);
                    $counts['queue_tickets']['updated_idempotent']++;
                } else {
                    $existing = QueueTicket::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                        'queue_code' => $queueCode,
                    ]));
                    $counts['queue_tickets']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'queue_tickets',
                    sourceId: $legacyId,
                    v2Table: 'queue_tickets',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["queue_tickets:{$legacyId}"]['checksum'] ?? hash('sha256', "qt:{$legacyId}:{$queueCode}"),
                    metadata: ['reused_existing' => false, 'legacy_status' => $rawStatus],
                    createdCounter: $crosswalkCreatedCount
                );

                $qtMap[$legacyId] = (int) $existing->id;
            }

            // 7. Migrate Patient Visits & Clinical Notes (SOAP)
            foreach ($validVisits as $vRow) {
                $legacyId = (string) $vRow['visit_id'];
                $patient = $patientMap[(string) $vRow['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $doctorId = $wfMap[(string) ($vRow['doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $treatingDoctorId = ! empty($vRow['treating_doctor_id'])
                    ? ($wfMap[(string) $vRow['treating_doctor_id']] ?? $doctorId)
                    : $doctorId;
                $apptV2Id = ! empty($vRow['appointment_id']) ? ($apptMap[(string) $vRow['appointment_id']] ?? null) : null;
                $qtV2Id = ! empty($vRow['queue_id']) ? ($qtMap[(string) $vRow['queue_id']] ?? null) : null;

                $status = strtolower((string) ($vRow['status'] ?? 'completed')) === 'open' ? 'open' : 'completed';
                $startedAt = $this->parseDateTime($vRow['started_at'] ?? null)
                    ?? ($this->parseDateTime($vRow['visit_date_override'] ?? null))
                    ?? ($this->parseDateTime($vRow['created_at'] ?? null))
                    ?? now();
                $completedAt = $status === 'completed'
                    ? ($this->parseDateTime($vRow['completed_at'] ?? null) ?? $startedAt->copy()->addMinutes(30))
                    : null;

                $summaryTag = "[LEGACY-VISIT:{$legacyId}] " . trim((string) ($vRow['clinical_summary'] ?? 'Migrated Legacy Encounter'));

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'patient_visits', $legacyId);
                $visit = $existingXwalk
                    ? PatientVisit::withoutGlobalScopes()->withTrashed()->find($existingXwalk->v2_id)
                    : PatientVisit::withoutGlobalScopes()->withTrashed()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('patient_id', $patient->id)
                        ->where('clinical_summary', 'like', "[LEGACY-VISIT:{$legacyId}]%")
                        ->first();

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctorId,
                    'treating_doctor_id' => $treatingDoctorId,
                    'appointment_id' => $apptV2Id,
                    'queue_ticket_id' => $qtV2Id,
                    'visit_type' => 'consultation',
                    'status' => $status,
                    'chief_complaint' => $vRow['chief_complaint'] ?? null,
                    'clinical_summary' => $summaryTag,
                    'notes' => $vRow['additional_notes'] ?? ($vRow['doctor_notes'] ?? null),
                    'follow_up_notes' => $vRow['follow_up_recommendation'] ?? null,
                    'started_at' => $startedAt,
                    'completed_at' => $completedAt,
                ];

                if ($visit) {
                    if ($visit->trashed()) {
                        $visit->restore();
                    }
                    $visit->update($attrs);
                    $counts['visits']['updated_idempotent']++;
                } else {
                    $visit = PatientVisit::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['visits']['migrated']++;
                }

                if ($qtV2Id !== null) {
                    QueueTicket::withoutGlobalScopes()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('id', $qtV2Id)
                        ->update(['visit_id' => $visit->id]);
                }

                // Synthesize ClinicalNote from legacy patient_visits SOAP columns + linked medical_records
                $linkedMrs = $medicalRecordsByVisitId[$legacyId] ?? [];
                $mrDiagnosis = implode("\n", array_filter(array_map(fn ($m) => trim((string) ($m['diagnosis'] ?? '')), $linkedMrs)));
                $mrTreatment = implode("\n", array_filter(array_map(fn ($m) => trim((string) ($m['treatment'] ?? '')), $linkedMrs)));

                $existingNote = ClinicalNote::withoutGlobalScopes()->withTrashed()
                    ->where('tenant_id', $effectiveTenantId)
                    ->where('visit_id', $visit->id)
                    ->first();

                $noteAttrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'doctor_id' => $treatingDoctorId,
                    'subjective' => $vRow['chief_complaint'] ?? null,
                    'objective' => trim(implode("\n\n", array_filter([
                        $vRow['findings'] ?? null,
                        $vRow['progress_notes'] ?? null,
                    ]))) ?: null,
                    'assessment' => $mrDiagnosis !== '' ? $mrDiagnosis : ($vRow['clinical_summary'] ?? null),
                    'plan' => trim(implode("\n\n", array_filter([
                        $vRow['treatment_notes'] ?? null,
                        $mrTreatment !== '' ? $mrTreatment : null,
                        $vRow['follow_up_recommendation'] ?? null,
                    ]))) ?: null,
                    'is_locked' => $status === 'completed',
                    'locked_by' => $status === 'completed' ? $treatingDoctorId : null,
                    'locked_at' => $status === 'completed' ? ($completedAt ?? now()) : null,
                ];

                if ($existingNote) {
                    if ($existingNote->trashed()) {
                        $existingNote->restore();
                    }
                    $existingNote->update($noteAttrs);
                    $counts['clinical_notes']['updated_idempotent']++;
                } else {
                    $existingNote = ClinicalNote::withoutGlobalScopes()->create(array_merge($noteAttrs, [
                        'tenant_id' => $effectiveTenantId,
                        'visit_id' => $visit->id,
                    ]));
                    $counts['clinical_notes']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'patient_visits',
                    sourceId: $legacyId,
                    v2Table: 'patient_visits',
                    v2Id: (int) $visit->id,
                    checksum: $sourceChecksums["patient_visits:{$legacyId}"]['checksum'] ?? hash('sha256', "visit:{$legacyId}:{$status}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                foreach ($linkedMrs as $mr) {
                    $this->recordCrosswalk(
                        tenantId: $effectiveTenantId,
                        branchId: $effectiveBranchId,
                        batchId: $resolvedBatchId,
                        sourceTable: 'medical_records',
                        sourceId: (string) $mr['record_id'],
                        v2Table: 'clinical_notes',
                        v2Id: (int) $existingNote->id,
                        checksum: $sourceChecksums["medical_records:{$mr['record_id']}"]['checksum'] ?? hash('sha256', "mr_linked:{$mr['record_id']}:{$visit->id}"),
                        metadata: ['reused_existing' => false, 'merged_into_visit_id' => $visit->id],
                        createdCounter: $crosswalkCreatedCount
                    );
                }

                $visitMap[$legacyId] = $visit;
            }

            // 7b. Migrate Standalone Historical Medical Records (preserving older diagnosis/treatment notes!)
            foreach ($standaloneMedicalRecords as $mr) {
                $mrId = (string) $mr['record_id'];
                $patient = $patientMap[(string) $mr['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $doctorId = $wfMap[(string) ($mr['doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $apptV2Id = ! empty($mr['appointment_id']) ? ($apptMap[(string) $mr['appointment_id']] ?? null) : null;
                $visitDate = $this->parseDateTime($mr['visit_date'] ?? null) ?? ($this->parseDateTime($mr['record_date'] ?? null)) ?? now();

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'medical_records', $mrId);
                $visit = $existingXwalk ? PatientVisit::withoutGlobalScopes()->withTrashed()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctorId,
                    'treating_doctor_id' => $doctorId,
                    'appointment_id' => $apptV2Id,
                    'visit_type' => 'consultation',
                    'status' => 'completed',
                    'chief_complaint' => 'Historical Medical Record',
                    'clinical_summary' => "[LEGACY-MEDICAL-RECORD:{$mrId}] " . Str::limit((string) ($mr['diagnosis'] ?? 'Historical Diagnosis'), 200),
                    'notes' => $mr['treatment'] ?? null,
                    'started_at' => $visitDate,
                    'completed_at' => $visitDate,
                ];

                if ($visit) {
                    if ($visit->trashed()) {
                        $visit->restore();
                    }
                    $visit->update($attrs);
                    $counts['visits']['updated_idempotent']++;
                } else {
                    $visit = PatientVisit::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['visits']['migrated']++;
                }

                $existingNote = ClinicalNote::withoutGlobalScopes()->withTrashed()
                    ->where('tenant_id', $effectiveTenantId)
                    ->where('visit_id', $visit->id)
                    ->first();

                $noteAttrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctorId,
                    'subjective' => 'Historical Legacy Medical Record',
                    'objective' => null,
                    'assessment' => $mr['diagnosis'] ?? null,
                    'plan' => $mr['treatment'] ?? null,
                    'is_locked' => true,
                    'locked_by' => $doctorId,
                    'locked_at' => $visitDate,
                ];

                if ($existingNote) {
                    if ($existingNote->trashed()) {
                        $existingNote->restore();
                    }
                    $existingNote->update($noteAttrs);
                    $counts['clinical_notes']['updated_idempotent']++;
                } else {
                    ClinicalNote::withoutGlobalScopes()->create(array_merge($noteAttrs, [
                        'tenant_id' => $effectiveTenantId,
                        'visit_id' => $visit->id,
                    ]));
                    $counts['clinical_notes']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'medical_records',
                    sourceId: $mrId,
                    v2Table: 'patient_visits',
                    v2Id: (int) $visit->id,
                    checksum: $sourceChecksums["medical_records:{$mrId}"]['checksum'] ?? hash('sha256', "mr_standalone:{$mrId}:{$patient->id}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 8. Migrate Treatment Ledgers (`visit_treatment_ledger`, linked `visit_services`, linked `treatment_session_items`) + `ledger_edit_log`
            foreach ($rawVisitLedger as $lIdx => $lRow) {
                $legacyId = (string) ($lRow['ledger_id'] ?? $lIdx);
                $visit = $visitMap[(string) ($lRow['visit_id'] ?? '')] ?? null;
                $patient = $patientMap[(string) ($lRow['patient_id'] ?? '')] ?? null;
                if (! $visit || ! $patient) {
                    continue;
                }

                if (! empty($lRow['visit_service_id'])) {
                    $visitServiceLedgerIds[(string) $lRow['visit_service_id']] = true;
                }

                $doctorId = $wfMap[(string) ($lRow['doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $signedBy = ! empty($lRow['signed_by_user_id']) ? ($wfMap[(string) $lRow['signed_by_user_id']] ?? $doctorId) : $doctorId;

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'visit_treatment_ledger', $legacyId);
                $existing = $existingXwalk ? VisitTreatmentLedger::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctorId,
                    'visit_id' => $visit->id,
                    'ledger_date' => $this->parseDate($lRow['ledger_date'] ?? null) ?? $visit->started_at->toDateString(),
                    'tooth_number' => $lRow['tooth_number'] ?? null,
                    'finding' => $lRow['finding'] ?? null,
                    'fee' => round((float) ($lRow['fee'] ?? 0), 2),
                    'discount_amount' => round((float) ($lRow['discount_amount'] ?? 0), 2),
                    'paid_amount' => round((float) ($lRow['paid_amount'] ?? 0), 2),
                    'previous_balance' => 0.00,
                    'status' => $visit->status === 'completed' ? 'completed' : 'in_progress',
                    'tdy' => true,
                    'signed_by_user_id' => $signedBy,
                    'sort_order' => (int) ($lRow['sort_order'] ?? $lIdx),
                    'is_deleted' => ((int) ($lRow['is_deleted'] ?? 0)) === 1,
                    'deleted_at' => $this->parseDateTime($lRow['deleted_at'] ?? null),
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['index_card_rows']['updated_idempotent']++;
                } else {
                    $existing = VisitTreatmentLedger::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['index_card_rows']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'visit_treatment_ledger',
                    sourceId: $legacyId,
                    v2Table: 'visit_treatment_ledgers',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["visit_treatment_ledger:{$legacyId}"]['checksum'] ?? hash('sha256', "vtl:{$legacyId}:{$visit->id}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                $ledgerMap[$legacyId] = (int) $existing->id;
            }

            foreach ($validVisitServices as $vsIdx => $vsRow) {
                $legacyId = (string) $vsRow['visit_service_id'];
                if (isset($visitServiceLedgerIds[$legacyId])) {
                    continue;
                }
                $visit = $visitMap[(string) $vsRow['visit_id']] ?? null;
                if (! $visit) {
                    continue;
                }
                $doctorId = $wfMap[(string) ($vsRow['recorded_by_doctor_id'] ?? '')] ?? $effectiveDoctorId;

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'visit_services', $legacyId);
                $existing = $existingXwalk ? VisitTreatmentLedger::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $visit->patient_id,
                    'doctor_id' => $doctorId,
                    'visit_id' => $visit->id,
                    'ledger_date' => $this->parseDate($vsRow['recorded_at'] ?? null) ?? $visit->started_at->toDateString(),
                    'tooth_number' => null,
                    'finding' => (string) ($vsRow['service_name_snapshot'] ?? 'Legacy Visit Service'),
                    'remarks' => 'Migrated from Legacy visit_services',
                    'fee' => round((float) ($vsRow['line_total'] ?? $vsRow['unit_price_snapshot'] ?? 0), 2),
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'previous_balance' => 0.00,
                    'status' => $visit->status === 'completed' ? 'completed' : 'in_progress',
                    'tdy' => true,
                    'signed_by_user_id' => $doctorId,
                    'sort_order' => 100 + $vsIdx,
                    'is_deleted' => false,
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['index_card_rows']['updated_idempotent']++;
                } else {
                    $existing = VisitTreatmentLedger::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['index_card_rows']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'visit_services',
                    sourceId: $legacyId,
                    v2Table: 'visit_treatment_ledgers',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["visit_services:{$legacyId}"]['checksum'] ?? hash('sha256', "vs:{$legacyId}:{$visit->id}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            $ledgerByPlanItemId = [];
            foreach ($validSessionItems as $tsiIdx => $bundle) {
                $item = $bundle['item'];
                $session = $bundle['session'];
                $legacyId = (string) $item['id'];
                $legacyVisitId = (string) ($session['visit_id'] ?? '');
                $visit = $legacyVisitId !== '' ? ($visitMap[$legacyVisitId] ?? null) : null;
                $patient = $visit ? null : ($patientMap[(string) ($bundle['patient_id'] ?? '')] ?? null);
                $v2PatientId = $visit ? (int) $visit->patient_id : ($patient ? (int) $patient->id : 0);
                if ($v2PatientId <= 0) {
                    continue;
                }

                $doctorId = $wfMap[(string) ($session['doctor_id'] ?? '')] ?? $visit?->treating_doctor_id ?? $effectiveDoctorId;
                $stdFee = round((float) ($item['standard_fee'] ?? 0), 2);
                $actualFee = round((float) ($item['actual_charged_fee'] ?? $stdFee), 2);
                $grossFee = $stdFee > 0 ? $stdFee : $actualFee;
                $discountAmt = $stdFee > $actualFee ? max(0.0, round($stdFee - $actualFee, 2)) : 0.00;
                $netFee = max(0.0, round($grossFee - $discountAmt, 2));

                $planItemIdStr = (string) ($item['plan_item_id'] ?? '');
                $linkedPlan = $planItemIdStr !== '' ? ($tpiById[$planItemIdStr] ?? null) : null;
                $paidAmount = $linkedPlan ? min($netFee, max(0.0, round((float) ($linkedPlan['paid'] ?? 0), 2))) : 0.00;

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'treatment_session_items', $legacyId);
                $existing = $existingXwalk ? VisitTreatmentLedger::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $toothTokenRaw = ($item['tooth_number'] ?? '') !== '' ? trim((string) $item['tooth_number']) : null;
                $toothRes = $toothTokenRaw !== null ? $this->resolveToothToken($toothTokenRaw) : null;
                $originLabel = $visit
                    ? 'Migrated from Legacy treatment_sessions'
                    : 'Migrated from Legacy treatment_sessions (card-only session #'.($session['id'] ?? '').')';
                $remarks = ($toothRes && $toothRes['status'] === 'converted_universal')
                    ? "[Universal '{$toothTokenRaw}' -> FDI {$toothRes['fdi_tooth']}] {$originLabel}"
                    : $originLabel;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $v2PatientId,
                    'doctor_id' => $doctorId,
                    'visit_id' => $visit?->id,
                    'ledger_date' => $this->parseDate($session['session_date'] ?? null) ?? $visit?->started_at?->toDateString() ?? now()->toDateString(),
                    'tooth_number' => $toothTokenRaw,
                    'finding' => (string) ($item['procedure_name'] ?? 'Legacy Treatment Session Item'),
                    'remarks' => $remarks,
                    'fee' => $grossFee,
                    'discount_amount' => $discountAmt,
                    'paid_amount' => $paidAmount,
                    'previous_balance' => 0.00,
                    'status' => ($visit && $visit->status !== 'completed' && ($session['status'] ?? '') !== 'locked_completed') ? 'in_progress' : 'completed',
                    'tdy' => true,
                    'signed_by_user_id' => $doctorId,
                    'sort_order' => 200 + $tsiIdx,
                    'is_deleted' => false,
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['index_card_rows']['updated_idempotent']++;
                } else {
                    $existing = VisitTreatmentLedger::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['index_card_rows']['migrated']++;
                }

                if ($planItemIdStr !== '') {
                    $ledgerByPlanItemId[$planItemIdStr] = (int) $existing->id;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'treatment_session_items',
                    sourceId: $legacyId,
                    v2Table: 'visit_treatment_ledgers',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["treatment_session_items:{$legacyId}"]['checksum'] ?? hash('sha256', "tsi:{$legacyId}:{$v2PatientId}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 8b. Migrate Legacy Treatment Plan Items (distinguished strictly from executed index card procedures)
            if (\Illuminate\Support\Facades\Schema::hasTable('treatment_plan_items')) {
                foreach ($validPlanItems as $tpiRow) {
                    $legacyId = (string) ($tpiRow['id'] ?? '');
                    $patient = $patientMap[(string) ($tpiRow['patient_id'] ?? '')] ?? null;
                    if (! $patient || $legacyId === '') {
                        continue;
                    }

                    $rawStatus = strtolower(trim((string) ($tpiRow['status'] ?? '')));
                    $normalizedStatus = match ($rawStatus) {
                        'completed', 'done' => 'completed',
                        'scheduled' => 'scheduled',
                        'cancelled' => 'cancelled',
                        '' => 'archived',
                        default => 'pending',
                    };

                    $fee = round((float) ($tpiRow['standard_fee'] ?? $tpiRow['fee'] ?? 0), 2);
                    if ($fee <= 0 && (float) ($tpiRow['fee'] ?? 0) > 0) {
                        $fee = round((float) $tpiRow['fee'], 2);
                    }
                    $discPct = round((float) ($tpiRow['discount_percent'] ?? 0), 2);
                    $discAmt = round((float) ($tpiRow['discount'] ?? 0), 2);
                    if ($discAmt <= 0 && $discPct > 0 && $fee > 0) {
                        $discAmt = round($fee * ($discPct / 100), 2);
                    }
                    $netAmt = max(0.0, round($fee - min($fee, $discAmt), 2));
                    $paidAmt = max(0.0, round((float) ($tpiRow['paid'] ?? 0), 2));
                    $balAmt = max(0.0, round((float) ($tpiRow['balance'] ?? max(0.0, $netAmt - $paidAmt)), 2));

                    $rawTooth = trim((string) ($tpiRow['tooth_number'] ?? $tpiRow['tooth'] ?? ''));
                    $toothToken = $rawTooth !== '' ? $rawTooth : null;
                    $visitCompletedId = ! empty($tpiRow['visit_id_completed']) && isset($visitMap[(string) $tpiRow['visit_id_completed']])
                        ? (int) $visitMap[(string) $tpiRow['visit_id_completed']]->id
                        : null;
                    $linkedLedgerId = $ledgerByPlanItemId[$legacyId] ?? null;
                    $docId = ! empty($tpiRow['updated_by_user_id']) ? ($wfMap[(string) $tpiRow['updated_by_user_id']] ?? $effectiveDoctorId) : $effectiveDoctorId;

                    $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'treatment_plan_items', $legacyId);
                    $existing = $existingXwalk ? \App\Models\TreatmentPlanItem::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                    $attrs = [
                        'branch_id' => $effectiveBranchId,
                        'patient_id' => (int) $patient->id,
                        'doctor_id' => $docId,
                        'visit_id_completed' => $visitCompletedId,
                        'linked_ledger_id' => $linkedLedgerId,
                        'legacy_card_id' => ! empty($tpiRow['card_id']) ? (int) $tpiRow['card_id'] : null,
                        'legacy_plan_item_id' => (int) $legacyId,
                        'planned_date' => $this->parseDate($tpiRow['planned_date'] ?? null),
                        'completed_date' => $this->parseDate($tpiRow['completed_date'] ?? null),
                        'procedure_name' => Str::limit((string) ($tpiRow['procedure_name'] ?? $tpiRow['treatment'] ?? 'Planned Procedure'), 255, ''),
                        'finding' => ! empty($tpiRow['finding']) ? (string) $tpiRow['finding'] : null,
                        'tooth_number' => $toothToken,
                        'raw_tooth_token' => $toothToken,
                        'fee' => $fee,
                        'discount_percent' => $discPct,
                        'discount_amount' => min($fee, $discAmt),
                        'net_amount' => $netAmt,
                        'paid_amount' => $paidAmt,
                        'balance' => $balAmt,
                        'status' => $normalizedStatus,
                        'raw_legacy_status' => $tpiRow['status'] ?? null,
                        'is_selected_for_visit' => ((int) ($tpiRow['is_selected_for_visit'] ?? 0)) === 1,
                        'notes' => ! empty($tpiRow['notes']) ? (string) $tpiRow['notes'] : null,
                    ];

                    if ($existing) {
                        $existing->update($attrs);
                        $counts['treatment_plan_items']['updated_idempotent']++;
                    } else {
                        $existing = \App\Models\TreatmentPlanItem::withoutGlobalScopes()->create(array_merge($attrs, [
                            'tenant_id' => $effectiveTenantId,
                        ]));
                        $counts['treatment_plan_items']['migrated']++;
                    }

                    $this->recordCrosswalk(
                        tenantId: $effectiveTenantId,
                        branchId: $effectiveBranchId,
                        batchId: $resolvedBatchId,
                        sourceTable: 'treatment_plan_items',
                        sourceId: $legacyId,
                        v2Table: 'treatment_plan_items',
                        v2Id: (int) $existing->id,
                        checksum: $sourceChecksums["treatment_plan_items:{$legacyId}"]['checksum'] ?? hash('sha256', "tpi:{$legacyId}:{$patient->id}"),
                        metadata: ['reused_existing' => false],
                        createdCounter: $crosswalkCreatedCount
                    );
                }
            }

            foreach ($rawLedgerEditLogs as $eRow) {
                $legacyId = (string) $eRow['log_id'];
                $v2LedgerId = $ledgerMap[(string) ($eRow['ledger_id'] ?? '')] ?? null;
                $visit = $visitMap[(string) ($eRow['visit_id'] ?? '')] ?? null;
                if (! $visit || ! $v2LedgerId) {
                    continue;
                }
                $doctorId = $wfMap[(string) ($eRow['doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $editorId = $wfMap[(string) ($eRow['edited_by_user_id'] ?? '')] ?? $effectiveDoctorId;

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'ledger_edit_log', $legacyId);
                $existing = $existingXwalk ? LedgerEditLog::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'ledger_id' => $v2LedgerId,
                    'visit_id' => $visit->id,
                    'patient_id' => $visit->patient_id,
                    'doctor_id' => $doctorId,
                    'field_changed' => substr((string) ($eRow['field_changed'] ?? 'unknown'), 0, 100),
                    'old_value' => $eRow['old_value'] ?? null,
                    'new_value' => $eRow['new_value'] ?? null,
                    'edit_reason' => substr((string) ($eRow['edit_reason'] ?? 'Legacy Edit'), 0, 255),
                    'edited_by_user_id' => $editorId,
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['ledger_edit_logs']['updated_idempotent']++;
                } else {
                    $existing = LedgerEditLog::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['ledger_edit_logs']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'ledger_edit_log',
                    sourceId: $legacyId,
                    v2Table: 'ledger_edit_logs',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["ledger_edit_log:{$legacyId}"]['checksum'] ?? hash('sha256', "lel:{$legacyId}:{$v2LedgerId}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 9. Migrate Valid FDI Odontogram Tooth Records
            foreach ($candidateOdontogramRows as $oRow) {
                $vIdStr = (string) ($oRow['visit_id'] ?? '');
                $visit = $vIdStr !== '' ? ($visitMap[$vIdStr] ?? null) : null;
                $patient = $visit ? null : ($patientMap[(string) ($oRow['patient_id'] ?? '')] ?? null);
                $v2PatientId = $visit ? (int) $visit->patient_id : ($patient ? (int) $patient->id : 0);
                if ($v2PatientId <= 0) {
                    continue;
                }
                $toothNo = (int) $oRow['tooth_number'];
                $dentition = $toothNo >= 51 ? 'primary' : 'permanent';
                $recordedById = $wfMap[$oRow['doctor_id']] ?? $visit?->treating_doctor_id ?? $effectiveDoctorId;
                $xwalkSourceTable = $oRow['source_table'] . '_tooth';

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, $xwalkSourceTable, $oRow['source_id']);
                $existing = $existingXwalk ? PatientToothRecord::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $convertedFrom = $oRow['converted_from'] ?? null;
                $toothNote = $convertedFrom !== null
                    ? "Converted from Universal '{$convertedFrom}' -> FDI {$toothNo} | Migrated from Legacy {$oRow['source_table']}"
                    : 'Migrated from Legacy ' . $oRow['source_table'];

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $v2PatientId,
                    'visit_id' => $visit?->id,
                    'tooth_number' => $toothNo,
                    'dentition_type' => $dentition,
                    'surface' => 'whole',
                    'condition' => 'restored',
                    'treatment_status' => 'completed',
                    'procedure_name' => Str::limit($oRow['procedure_name'], 191, ''),
                    'notes' => $toothNote,
                    'recorded_by_user_id' => $recordedById,
                    'recorded_at' => $this->parseDateTime($oRow['recorded_at']) ?? $visit?->started_at ?? now(),
                    'is_active' => true,
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['odontogram_records']['updated_idempotent']++;
                } else {
                    $existing = PatientToothRecord::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['odontogram_records']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: $xwalkSourceTable,
                    sourceId: $oRow['source_id'],
                    v2Table: 'patient_tooth_records',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["{$xwalkSourceTable}:{$oRow['source_id']}"]['checksum'] ?? hash('sha256', "tooth:{$xwalkSourceTable}:{$oRow['source_id']}:{$toothNo}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 10. Copy & Verify Visit Attachments (SHA-256 + private storage)
            foreach ($verifiedAttachments as $attBundle) {
                $att = $attBundle['row'];
                $attId = (string) $att['attachment_id'];
                $visit = $visitMap[(string) $att['visit_id']] ?? null;
                if (! $visit) {
                    continue;
                }

                $uploadedById = $wfMap[(string) ($att['uploaded_by'] ?? '')] ?? $effectiveDoctorId;
                $attType = in_array($att['attachment_type'] ?? '', ['xray', 'before', 'after', 'clinical_photo', 'other'], true)
                    ? $att['attachment_type']
                    : 'other';

                $safeBase = $this->sanitizeAttachmentBasename((string) ($att['file_name'] ?? basename((string) $att['file_path'])));
                $v2StoragePath = sprintf('tenants/%d/encounters/%d/legacy_%s_%s', $effectiveTenantId, $visit->id, $attId, $safeBase);
                $mimeType = $this->inferMimeType($attBundle['resolved_src_path'], $safeBase);

                // OP-DEN-01: Read verified source bytes and route through quarantine + ClamAV/magic-byte scanner rather than blindly marking legacy files clean
                $srcBytes = @file_get_contents($attBundle['resolved_src_path']);
                if ($srcBytes === false) {
                    throw new RuntimeException("Unable to read verified source attachment #{$attId}");
                }

                $existedBeforeWrite = Storage::disk('local')->exists($v2StoragePath);
                $scan = app(ClinicalAttachmentScannerService::class)->quarantineValidateAndScanBytes(
                    bytes: $srcBytes,
                    originalFilename: $safeBase,
                    tenantId: $effectiveTenantId,
                    finalRelativePath: $v2StoragePath,
                    allowedExtensions: ['jpeg', 'jpg', 'png', 'webp', 'gif', 'pdf'],
                    fieldName: 'file',
                    actorId: $uploadedById,
                    patientId: (int) $visit->patient_id,
                    visitId: (int) $visit->id,
                    branchId: $effectiveBranchId,
                    enforceExtensionMatch: false,
                );

                if ($scan['status'] === VisitAttachment::SCAN_STATUS_INFECTED) {
                    throw new RuntimeException("Malware detected while scanning legacy attachment #{$attId}: ".($scan['scan_error_reason'] ?? 'INFECTED'));
                }

                $actualStoredPath = $scan['storage_path'];
                if (! $existedBeforeWrite && Storage::disk('local')->exists($actualStoredPath)) {
                    $newlyWrittenStoragePaths[] = $actualStoredPath;
                }

                $this->ensurePrivateStoragePermissions($actualStoredPath);

                $copiedPath = Storage::disk('local')->path($actualStoredPath);
                $destSha256 = is_file($copiedPath) ? hash_file('sha256', $copiedPath) : false;
                if ($destSha256 !== $attBundle['sha256']) {
                    throw new RuntimeException("Post-copy SHA-256 checksum verification failed for attachment #{$attId}.");
                }
                if ($scan['status'] === VisitAttachment::SCAN_STATUS_CLEAN) {
                    $attachmentReport['copied']++;
                }

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'visit_attachments', $attId);
                $existing = $existingXwalk ? VisitAttachment::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'visit_id' => $visit->id,
                    'patient_id' => $visit->patient_id,
                    'uploaded_by_user_id' => $uploadedById,
                    'attachment_type' => $attType,
                    'caption' => $att['caption'] ?? null,
                    'description' => $att['description'] ?? null,
                    'file_path' => $actualStoredPath,
                    'file_name' => $safeBase,
                    'file_size' => $attBundle['actual_bytes'],
                    'mime_type' => $scan['mime_type'] ?: $mimeType,
                    'sha256' => $scan['sha256'],
                    'scan_status' => $scan['status'],
                    'scanned_at' => $scan['scanned_at'],
                    'scan_engine' => $scan['scan_engine'],
                    'scan_error_reason' => $scan['scan_error_reason'],
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['attachments']['updated_idempotent']++;
                } else {
                    $existing = VisitAttachment::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['attachments']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'visit_attachments',
                    sourceId: $attId,
                    v2Table: 'visit_attachments',
                    v2Id: (int) $existing->id,
                    checksum: $attBundle['sha256'],
                    metadata: [
                        'reused_existing' => false,
                        'storage_path' => $v2StoragePath,
                        'bytes' => $attBundle['actual_bytes'],
                    ],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 11. Migrate Clinic Packages Catalog
            foreach ($rawClinicPackages as $pkgRow) {
                $legacyId = (string) $pkgRow['id'];
                $pkgName = trim((string) ($pkgRow['package_name'] ?? "Legacy Package {$legacyId}"));
                $paymentType = ($pkgRow['payment_type'] ?? 'Installment') === 'Full Payment' ? 'Full Payment' : 'Installment';
                $status = strtoupper((string) ($pkgRow['status'] ?? 'ACTIVE')) === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';
                $createdById = ! empty($pkgRow['created_by']) ? ($wfMap[(string) $pkgRow['created_by']] ?? null) : null;

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'clinic_packages', $legacyId);
                $reusedExisting = false;
                $pkg = $existingXwalk ? ClinicPackage::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                if (! $pkg) {
                    $byName = ClinicPackage::withoutGlobalScopes()
                        ->where('tenant_id', $effectiveTenantId)
                        ->whereRaw('LOWER(package_name) = ?', [strtolower($pkgName)])
                        ->first();
                    if ($byName) {
                        $pkg = $byName;
                        $reusedExisting = true;
                        $counts['clinic_packages']['updated_idempotent']++;
                    } else {
                        $pkg = ClinicPackage::withoutGlobalScopes()->create([
                            'tenant_id' => $effectiveTenantId,
                            'package_name' => $pkgName,
                            'payment_type' => $paymentType,
                            'discount_percent' => round((float) ($pkgRow['discount_percent'] ?? 0), 2),
                            'contract_amount' => round((float) ($pkgRow['contract_amount'] ?? 0), 2),
                            'status' => $status,
                            'created_by' => $createdById,
                        ]);
                        $counts['clinic_packages']['migrated']++;
                    }
                } else {
                    $reusedExisting = (bool) ($existingXwalk->metadata['reused_existing'] ?? false);
                    if (! $reusedExisting) {
                        $pkg->update([
                            'payment_type' => $paymentType,
                            'discount_percent' => round((float) ($pkgRow['discount_percent'] ?? 0), 2),
                            'contract_amount' => round((float) ($pkgRow['contract_amount'] ?? 0), 2),
                            'status' => $status,
                        ]);
                    }
                    $counts['clinic_packages']['updated_idempotent']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'clinic_packages',
                    sourceId: $legacyId,
                    v2Table: 'clinic_packages',
                    v2Id: (int) $pkg->id,
                    checksum: $sourceChecksums["clinic_packages:{$legacyId}"]['checksum'] ?? hash('sha256', "pkg:{$legacyId}:{$pkgName}"),
                    metadata: ['reused_existing' => $reusedExisting],
                    createdCounter: $crosswalkCreatedCount
                );

                $pkgCatalogMap[$legacyId] = $pkg;
            }

            // 12. Migrate Patient Packages (lossless contract_amount & remaining_balance)
            foreach ($validPatientPackages as $ppRow) {
                $legacyId = (string) $ppRow['id'];
                $patient = $patientMap[(string) $ppRow['patient_id']] ?? null;
                $pkgCatalog = $pkgCatalogMap[(string) $ppRow['package_id']] ?? null;
                if (! $patient || ! $pkgCatalog) {
                    continue;
                }

                $contractAmt = round((float) ($ppRow['contract_amount'] ?? 0), 2);
                $remBal = round((float) ($ppRow['remaining_balance'] ?? 0), 2);
                $amtPaid = max(0.0, round($contractAmt - $remBal, 2));
                $status = in_array(strtoupper((string) ($ppRow['status'] ?? 'ACTIVE')), ['ACTIVE', 'COMPLETED', 'CANCELLED'], true)
                    ? strtoupper((string) $ppRow['status'])
                    : 'ACTIVE';
                $enrolledAt = $this->parseDateTime($ppRow['enrolled_at'] ?? null) ?? now();

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'patient_packages', $legacyId);
                $existing = $existingXwalk ? PatientPackage::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'package_id' => $pkgCatalog->id,
                    'contract_amount' => $contractAmt,
                    'discount_percent' => 0.00,
                    'discount_amount' => 0.00,
                    'total_payable' => $contractAmt,
                    'amount_paid' => $amtPaid,
                    'remaining_balance' => $remBal,
                    'status' => $status,
                    'enrolled_by_user_id' => $pkgCatalog->created_by ?? $effectiveDoctorId,
                    'enrolled_at' => $enrolledAt,
                    'completed_at' => $status === 'COMPLETED' ? $enrolledAt : null,
                    'notes' => "Migrated from Legacy patient_packages #{$legacyId}",
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['patient_packages']['updated_idempotent']++;
                } else {
                    $existing = PatientPackage::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['patient_packages']['migrated']++;
                }

                $financials['migrated_package_contracts_total'] = round($financials['migrated_package_contracts_total'] + $contractAmt, 2);
                $financials['migrated_package_remaining_total'] = round($financials['migrated_package_remaining_total'] + $remBal, 2);

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'patient_packages',
                    sourceId: $legacyId,
                    v2Table: 'patient_packages',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["patient_packages:{$legacyId}"]['checksum'] ?? hash('sha256', "ppkg:{$legacyId}:{$contractAmt}:{$remBal}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                $patientPkgMap[$legacyId] = $existing;
            }

            // 13. Migrate Invoices
            foreach ($validInvoices as $invBundle) {
                $invRow = $invBundle['row'];
                $legacyId = (string) $invRow['invoice_id'];
                $patient = $patientMap[(string) $invRow['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $doctorId = $wfMap[(string) ($invRow['doctor_id'] ?? '')] ?? $effectiveDoctorId;
                $createdById = $wfMap[(string) ($invRow['created_by_user_id'] ?? '')] ?? $effectiveDoctorId;
                $visitV2Id = ! empty($invRow['visit_id']) && isset($visitMap[(string) $invRow['visit_id']])
                    ? $visitMap[(string) $invRow['visit_id']]->id
                    : null;
                $apptV2Id = ! empty($invRow['appointment_id']) ? ($apptMap[(string) $invRow['appointment_id']] ?? null) : null;
                $qtV2Id = ! empty($invRow['queue_id']) ? ($qtMap[(string) $invRow['queue_id']] ?? null) : null;

                $rawInvStatus = strtolower((string) ($invRow['invoice_status'] ?? 'ready'));
                $v2InvStatus = match ($rawInvStatus) {
                    'ready', 'finalized' => 'finalized',
                    'void' => 'void',
                    default => 'draft',
                };
                $rawPayStatus = strtolower(trim((string) ($invRow['payment_status'] ?? 'unpaid')));
                $subtotal = round((float) ($invRow['subtotal'] ?? $invRow['total'] ?? 0), 2);
                $totalAmount = round((float) ($invRow['total'] ?? 0), 2);
                $discountAmt = max(0.0, round($subtotal - $totalAmount, 2));
                $amountPaid = $invBundle['derived_paid'];
                $balanceDue = $invBundle['derived_balance'];
                $payStatus = Invoice::resolveCanonicalPaymentStatus(
                    $v2InvStatus,
                    $totalAmount,
                    $amountPaid,
                    in_array($rawPayStatus, ['unpaid', 'partial', 'paid'], true) ? $rawPayStatus : null
                );
                $invNumber = trim((string) ($invRow['invoice_number'] ?? ('INV-LEG-' . str_pad($legacyId, 5, '0', STR_PAD_LEFT))));

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'invoices', $legacyId);
                $existing = $existingXwalk
                    ? Invoice::withoutGlobalScopes()->find($existingXwalk->v2_id)
                    : null;

                if (! $existing) {
                    $invTaken = Invoice::withoutGlobalScopes()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('invoice_number', $invNumber)
                        ->exists();
                    if ($invTaken) {
                        $invNumber = substr("LEG-{$legacyId}-{$invNumber}", 0, 50);
                    }
                }

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'doctor_id' => $doctorId,
                    'visit_id' => $visitV2Id,
                    'appointment_id' => $apptV2Id,
                    'queue_ticket_id' => $qtV2Id,
                    'invoice_status' => $v2InvStatus,
                    'payment_status' => $payStatus,
                    'subtotal' => $subtotal,
                    'discount_amount' => $discountAmt,
                    'tax_amount' => 0.00,
                    'total_amount' => $totalAmount,
                    'amount_paid' => $amountPaid,
                    'balance_due' => $balanceDue,
                    'notes' => "Migrated Legacy Invoice #{$legacyId}",
                    'created_by_user_id' => $createdById,
                    'finalized_at' => $this->parseDateTime($invRow['finalized_at'] ?? null),
                    'voided_at' => $this->parseDateTime($invRow['voided_at'] ?? null),
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['invoices']['updated_idempotent']++;
                } else {
                    $existing = Invoice::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                        'invoice_number' => $invNumber,
                    ]));
                    $counts['invoices']['migrated']++;
                }

                $financials['migrated_total_fees'] = round($financials['migrated_total_fees'] + $totalAmount, 2);
                $financials['migrated_total_paid'] = round($financials['migrated_total_paid'] + $amountPaid, 2);
                $financials['migrated_total_balance'] = round($financials['migrated_total_balance'] + $balanceDue, 2);

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'invoices',
                    sourceId: $legacyId,
                    v2Table: 'invoices',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["invoices:{$legacyId}"]['checksum'] ?? hash('sha256', "inv:{$legacyId}:{$invNumber}:{$totalAmount}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                $invoiceMap[$legacyId] = $existing;
            }

            // 14. Migrate Valid Invoice Items
            foreach ($validInvoiceItems as $iiRow) {
                $legacyId = (string) $iiRow['invoice_item_id'];
                $invoice = $invoiceMap[(string) $iiRow['invoice_id']] ?? null;
                if (! $invoice) {
                    continue;
                }

                $sourceType = ($iiRow['source_type'] ?? 'service') === 'package' ? 'package' : 'service';
                $mappedSourceId = null;
                if ($sourceType === 'package' && ! empty($iiRow['source_id']) && isset($patientPkgMap[(string) $iiRow['source_id']])) {
                    $mappedSourceId = (int) $patientPkgMap[(string) $iiRow['source_id']]->id;
                } elseif (! empty($iiRow['visit_service_id']) && isset($ledgerMap[(string) $iiRow['visit_service_id']])) {
                    $mappedSourceId = (int) $ledgerMap[(string) $iiRow['visit_service_id']];
                } elseif (! empty($iiRow['source_id'])) {
                    $mappedSourceId = (int) $iiRow['source_id'];
                }

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'invoice_items', $legacyId);
                $existing = $existingXwalk ? InvoiceItem::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'invoice_id' => $invoice->id,
                    'source_type' => $sourceType,
                    'source_id' => $mappedSourceId,
                    'service_name_snapshot' => substr((string) ($iiRow['service_name_snapshot'] ?? 'Legacy Item'), 0, 255),
                    'tooth_number_snapshot' => null,
                    'unit_price_snapshot' => round((float) ($iiRow['unit_price_snapshot'] ?? 0), 2),
                    'quantity' => max(1, (int) ($iiRow['quantity'] ?? 1)),
                    'discount_amount' => 0.00,
                    'line_total' => round((float) ($iiRow['line_total'] ?? 0), 2),
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['invoice_items']['updated_idempotent']++;
                } else {
                    $existing = InvoiceItem::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['invoice_items']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'invoice_items',
                    sourceId: $legacyId,
                    v2Table: 'invoice_items',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["invoice_items:{$legacyId}"]['checksum'] ?? hash('sha256', "ii:{$legacyId}:{$invoice->id}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 15. Migrate Payment Transactions
            foreach ($validPaymentTransactions as $ptRow) {
                $legacyId = (string) $ptRow['transaction_id'];
                $invoice = $invoiceMap[(string) $ptRow['invoice_id']] ?? null;
                if (! $invoice) {
                    continue;
                }

                $recordedById = $wfMap[(string) ($ptRow['recorded_by_user_id'] ?? '')] ?? $effectiveDoctorId;
                $payNumber = 'PAY-LEG-' . str_pad($legacyId, 6, '0', STR_PAD_LEFT);
                $action = substr(strtolower((string) ($ptRow['action'] ?? 'payment')), 0, 30);
                $amount = round((float) ($ptRow['amount'] ?? 0), 2);

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'payment_transactions', $legacyId);
                $existing = $existingXwalk ? PaymentTransaction::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $rawPrevStatus = strtolower(trim((string) ($ptRow['previous_payment_status'] ?? '')));
                $rawNewStatus = strtolower(trim((string) ($ptRow['new_payment_status'] ?? '')));
                $prevStatus = in_array($rawPrevStatus, ['unpaid', 'partial', 'paid'], true) ? $rawPrevStatus : 'unpaid';
                $newStatus = in_array($rawNewStatus, ['unpaid', 'partial', 'paid'], true)
                    ? $rawNewStatus
                    : $invoice->payment_status;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'invoice_id' => $invoice->id,
                    'action' => $action,
                    'amount' => $amount,
                    'payment_method' => 'cash',
                    'reference_number' => "LEGACY-TX-{$legacyId}",
                    'previous_payment_status' => $prevStatus,
                    'new_payment_status' => $newStatus,
                    'recorded_by_user_id' => $recordedById,
                    'reason' => ! empty($ptRow['reason']) ? Str::limit((string) $ptRow['reason'], 255, '') : 'Migrated Legacy Payment',
                    'recorded_at' => $this->parseDateTime($ptRow['recorded_at'] ?? null) ?? now(),
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['payments']['updated_idempotent']++;
                } else {
                    $existing = PaymentTransaction::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                        'payment_number' => $payNumber,
                    ]));
                    $counts['payments']['migrated']++;
                }

                if ($action === 'payment') {
                    $financials['migrated_payment_transactions_total'] = round(
                        $financials['migrated_payment_transactions_total'] + $amount,
                        2
                    );
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'payment_transactions',
                    sourceId: $legacyId,
                    v2Table: 'payment_transactions',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["payment_transactions:{$legacyId}"]['checksum'] ?? hash('sha256', "pt:{$legacyId}:{$payNumber}:{$amount}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                $paymentTxMap[$legacyId] = $existing;
            }

            // 16. Migrate Package Payments
            foreach ($validPackagePayments as $ppRow) {
                $legacyId = (string) $ppRow['id'];
                $patientPkg = $patientPkgMap[(string) $ppRow['patient_package_id']] ?? null;
                if (! $patientPkg) {
                    continue;
                }

                $visitV2Id = ! empty($ppRow['visit_id']) && isset($visitMap[(string) $ppRow['visit_id']])
                    ? $visitMap[(string) $ppRow['visit_id']]->id
                    : null;
                $recordedById = $wfMap[(string) ($ppRow['recorded_by'] ?? '')] ?? $effectiveDoctorId;
                $amountPaid = round((float) ($ppRow['amount_paid'] ?? 0), 2);
                $status = ($ppRow['status'] ?? 'completed') === 'draft' ? 'draft' : 'completed';

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'package_payments', $legacyId);
                $existing = $existingXwalk ? PackagePayment::withoutGlobalScopes()->find($existingXwalk->v2_id) : null;

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_package_id' => $patientPkg->id,
                    'visit_id' => $visitV2Id,
                    'amount_paid' => $amountPaid,
                    'payment_date' => $this->parseDate($ppRow['payment_date'] ?? null) ?? now()->toDateString(),
                    'remarks' => Str::limit((string) ($ppRow['remarks'] ?? ''), 255, ''),
                    'previous_balance' => round((float) ($ppRow['previous_balance'] ?? 0), 2),
                    'new_balance' => round((float) ($ppRow['new_balance'] ?? 0), 2),
                    'payment_method' => 'cash',
                    'status' => $status,
                    'recorded_by_user_id' => $recordedById,
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['package_payments']['updated_idempotent']++;
                } else {
                    $existing = PackagePayment::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['package_payments']['migrated']++;
                }

                $financials['migrated_package_payments_total'] = round(
                    $financials['migrated_package_payments_total'] + $amountPaid,
                    2
                );

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'package_payments',
                    sourceId: $legacyId,
                    v2Table: 'package_payments',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["package_payments:{$legacyId}"]['checksum'] ?? hash('sha256', "pp:{$legacyId}:{$amountPaid}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 17. Migrate Follow-Ups from patient_availability_invitations
            foreach ($validFollowUps as $fRow) {
                $legacyId = (string) $fRow['invitation_id'];
                $patient = $patientMap[(string) $fRow['patient_id']] ?? null;
                if (! $patient) {
                    continue;
                }

                $responsibleId = ! empty($fRow['reviewed_by'])
                    ? ($wfMap[(string) $fRow['reviewed_by']] ?? $effectiveDoctorId)
                    : $effectiveDoctorId;
                $createdById = ! empty($fRow['invited_by'])
                    ? ($wfMap[(string) $fRow['invited_by']] ?? $effectiveDoctorId)
                    : $effectiveDoctorId;

                $v2Status = match (strtolower((string) ($fRow['status'] ?? 'pending'))) {
                    'reviewed' => ClinicalFollowUp::STATUS_CONTACTED,
                    'scheduled' => ClinicalFollowUp::STATUS_CONFIRMED,
                    'expired' => ClinicalFollowUp::STATUS_CANCELLED,
                    default => ClinicalFollowUp::STATUS_AWAITING_RESPONSE,
                };

                $linkedApptId = ! empty($fRow['scheduled_appt_id']) ? ($apptMap[(string) $fRow['scheduled_appt_id']] ?? null) : null;
                $idempotencyKey = "LEG-PAI-{$legacyId}";
                $dueDate = $this->parseDate($fRow['created_at'] ?? null) ?? now()->toDateString();

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'patient_availability_invitations', $legacyId);
                $existing = $existingXwalk
                    ? ClinicalFollowUp::withoutGlobalScopes()->find($existingXwalk->v2_id)
                    : ClinicalFollowUp::withoutGlobalScopes()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('idempotency_key', $idempotencyKey)
                        ->first();

                $attrs = [
                    'branch_id' => $effectiveBranchId,
                    'patient_id' => $patient->id,
                    'linked_appointment_id' => $linkedApptId,
                    'responsible_user_id' => $responsibleId,
                    'created_by_user_id' => $createdById,
                    'followup_type' => ClinicalFollowUp::TYPE_CONFIRMATION,
                    'recommended_due_date' => $dueDate,
                    'status' => $v2Status,
                    'notes' => $fRow['patient_notes'] ?? 'Migrated Legacy Availability Invitation',
                    'last_contacted_at' => $this->parseDateTime($fRow['reviewed_at'] ?? null),
                    'patient_response_at' => $this->parseDateTime($fRow['submitted_at'] ?? null),
                ];

                if ($existing) {
                    $existing->update($attrs);
                    $counts['follow_ups']['updated_idempotent']++;
                } else {
                    $existing = ClinicalFollowUp::withoutGlobalScopes()->create(array_merge($attrs, [
                        'tenant_id' => $effectiveTenantId,
                        'idempotency_key' => $idempotencyKey,
                    ]));
                    $counts['follow_ups']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'patient_availability_invitations',
                    sourceId: $legacyId,
                    v2Table: 'clinical_follow_ups',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["patient_availability_invitations:{$legacyId}"]['checksum'] ?? hash('sha256', "fup:{$legacyId}:{$v2Status}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 18. Migrate Doctor Availability Schedules (doctor_availability_settings + doctor_weekly_schedules)
            $dayCodes = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
            foreach ($validDoctorSchedules as $dsBundle) {
                $legacyDocId = (string) $dsBundle['doctor_id'];
                $v2DocId = $wfMap[$legacyDocId] ?? null;
                if (! $v2DocId) {
                    continue;
                }
                $settings = $dsBundle['settings'] ?? [];
                $weekly = $dsBundle['weekly'] ?? [];

                $schedAttrs = [
                    'lunch_start' => $settings['lunch_start'] ?? '12:00:00',
                    'lunch_end' => $settings['lunch_end'] ?? '13:00:00',
                    'slot_duration_minutes' => 60,
                    'appointment_buffer_minutes' => max(0, (int) ($settings['appointment_buffer_minutes'] ?? 0)),
                    'emergency_slots_enabled' => ((int) ($settings['emergency_slots_enabled'] ?? 0)) === 1,
                    'max_patients_per_day' => max(0, (int) ($settings['max_patients_per_day'] ?? 0)),
                ];
                foreach ($dayCodes as $dc) {
                    $hasSettingWorking = array_key_exists("{$dc}_working", $settings);
                    $working = $hasSettingWorking
                        ? (((int) $settings["{$dc}_working"]) === 1)
                        : ($weekly[$dc] ?? ($dc !== 'sun'));
                    $schedAttrs["{$dc}_working"] = $working;
                    $schedAttrs["{$dc}_start"] = $settings["{$dc}_start"] ?? ($dc === 'sun' ? null : '09:00:00');
                    $schedAttrs["{$dc}_end"] = $settings["{$dc}_end"] ?? ($dc === 'sun' ? null : '17:00:00');
                }

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'doctor_availability_settings', $legacyDocId);
                $existing = $existingXwalk
                    ? DentistSchedule::withoutGlobalScopes()->find($existingXwalk->v2_id)
                    : DentistSchedule::withoutGlobalScopes()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('dentist_user_id', $v2DocId)
                        ->where('branch_id', $effectiveBranchId)
                        ->first();

                if ($existing) {
                    $existing->update($schedAttrs);
                    $counts['dentist_schedules']['updated_idempotent']++;
                } else {
                    $existing = DentistSchedule::withoutGlobalScopes()->create(array_merge($schedAttrs, [
                        'tenant_id' => $effectiveTenantId,
                        'dentist_user_id' => $v2DocId,
                        'branch_id' => $effectiveBranchId,
                    ]));
                    $counts['dentist_schedules']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'doctor_availability_settings',
                    sourceId: $legacyDocId,
                    v2Table: 'dentist_schedules',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["doctor_availability_settings:{$legacyDocId}"]['checksum'] ?? null,
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 19. Migrate Queue Ticket Counters (monotonic per prefix/date)
            foreach ($validQueueCounters as $qtcRow) {
                $docId = (string) ($qtcRow['doctor_id'] ?? '');
                $qDate = (string) $this->parseDate($qtcRow['queue_date']);
                $sourceKey = "{$docId}:{$qDate}";
                $v2DocId = $wfMap[$docId] ?? null;
                $prefix = $v2DocId ? "DR{$v2DocId}" : 'WI';
                $targetLast = max(0, (int) ($qtcRow['last_number'] ?? 0));

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'queue_ticket_counters', $sourceKey);
                $existing = $existingXwalk
                    ? QueueTicketCounter::withoutGlobalScopes()->find($existingXwalk->v2_id)
                    : QueueTicketCounter::withoutGlobalScopes()
                        ->where('tenant_id', $effectiveTenantId)
                        ->where('branch_id', $effectiveBranchId)
                        ->where('prefix', $prefix)
                        ->where('counter_date', $qDate)
                        ->first();

                if ($existing) {
                    $existing->update(['last_number' => max((int) $existing->last_number, $targetLast)]);
                    $counts['queue_ticket_counters']['updated_idempotent']++;
                } else {
                    $existing = QueueTicketCounter::withoutGlobalScopes()->create([
                        'tenant_id' => $effectiveTenantId,
                        'branch_id' => $effectiveBranchId,
                        'prefix' => $prefix,
                        'counter_date' => $qDate,
                        'last_number' => $targetLast,
                    ]);
                    $counts['queue_ticket_counters']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'queue_ticket_counters',
                    sourceId: $sourceKey,
                    v2Table: 'queue_ticket_counters',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["queue_ticket_counters:{$sourceKey}"]['checksum'] ?? null,
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            // 20. Migrate Non-PHI User UI Preferences into tenant clinical_preferences
            if (! empty($validUserPreferences) && $tenant) {
                $prefsPayload = is_array($tenant->clinical_preferences) ? $tenant->clinical_preferences : [];
                $migratedUserPrefs = is_array($prefsPayload['migrated_user_preferences'] ?? null)
                    ? $prefsPayload['migrated_user_preferences']
                    : [];

                foreach ($validUserPreferences as $upRow) {
                    $legacyId = (string) ($upRow['id'] ?? ($upRow['user_id'] . ':' . $upRow['pref_key']));
                    $v2UserId = $wfMap[(string) $upRow['user_id']] ?? null;
                    if (! $v2UserId) {
                        continue;
                    }
                    $prefKey = substr((string) $upRow['pref_key'], 0, 50);
                    $decodedVal = json_decode((string) ($upRow['pref_value'] ?? ''), true);
                    $migratedUserPrefs[(string) $v2UserId][$prefKey] = json_last_error() === JSON_ERROR_NONE
                        ? $decodedVal
                        : (string) ($upRow['pref_value'] ?? '');

                    $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'user_preferences', $legacyId);
                    if ($existingXwalk) {
                        $counts['user_preferences']['updated_idempotent']++;
                    } else {
                        $counts['user_preferences']['migrated']++;
                    }

                    $this->recordCrosswalk(
                        tenantId: $effectiveTenantId,
                        branchId: $effectiveBranchId,
                        batchId: $resolvedBatchId,
                        sourceTable: 'user_preferences',
                        sourceId: $legacyId,
                        v2Table: 'tenants',
                        v2Id: (int) $effectiveTenantId,
                        checksum: $sourceChecksums["user_preferences:{$legacyId}"]['checksum'] ?? null,
                        metadata: [
                            'reused_existing' => true,
                            'v2_user_id' => (int) $v2UserId,
                            'pref_key' => $prefKey,
                        ],
                        createdCounter: $crosswalkCreatedCount
                    );
                }

                $prefsPayload['migrated_user_preferences'] = $migratedUserPrefs;
                $tenant->update(['clinical_preferences' => $prefsPayload]);
            }

            // 21. Migrate Legacy Audit Logs into security_audit_events (sanitized ID references)
            foreach ($validAuditLogs as $alRow) {
                $legacyId = (string) $alRow['log_id'];
                $v2ActorId = ! empty($alRow['users_id']) ? ($wfMap[(string) $alRow['users_id']] ?? null) : null;
                $actionText = substr((string) ($alRow['action'] ?? 'legacy_event'), 0, 255);
                $mappedPatientId = null;
                if (preg_match('/Patient\s+ID:\s*(\d+)/i', $actionText, $m) === 1 && isset($patientMap[$m[1]])) {
                    $mappedPatientId = (int) $patientMap[$m[1]]->id;
                }
                $occurredAt = $this->parseDateTime($alRow['timestamp'] ?? null) ?? now();

                $existingXwalk = $this->findCrosswalk($effectiveTenantId, 'audit_logs', $legacyId);
                $existing = $existingXwalk ? SecurityAuditEvent::find($existingXwalk->v2_id) : null;

                $auditAttrs = [
                    'branch_id' => $effectiveBranchId,
                    'actor_type' => $v2ActorId ? 'user' : 'system',
                    'actor_id' => $v2ActorId,
                    'action' => 'legacy.audit_log',
                    'resource_type' => $mappedPatientId ? 'patient' : 'legacy_audit_log',
                    'resource_id' => $mappedPatientId ? (string) $mappedPatientId : $legacyId,
                    'patient_id' => $mappedPatientId,
                    'context' => [
                        'legacy_log_id' => $legacyId,
                        'legacy_action' => $actionText,
                        'legacy_timestamp' => $occurredAt->toIso8601String(),
                    ],
                    'occurred_at' => $occurredAt,
                ];

                if ($existing) {
                    // security_audit_events rows are append-only; preserve existing audit row idempotently
                    $counts['audit_logs']['updated_idempotent']++;
                } else {
                    $existing = SecurityAuditEvent::create(array_merge($auditAttrs, [
                        'tenant_id' => $effectiveTenantId,
                    ]));
                    $counts['audit_logs']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: $effectiveTenantId,
                    branchId: $effectiveBranchId,
                    batchId: $resolvedBatchId,
                    sourceTable: 'audit_logs',
                    sourceId: $legacyId,
                    v2Table: 'security_audit_events',
                    v2Id: (int) $existing->id,
                    checksum: $sourceChecksums["audit_logs:{$legacyId}"]['checksum'] ?? null,
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $effectiveDoctorId,
                action: 'legacy.sql_migration.executed',
                tenantId: $effectiveTenantId,
                resourceType: 'tenant',
                resourceId: $effectiveTenantId,
                context: array_filter([
                    'branch_id' => $effectiveBranchId,
                    'batch_id' => $resolvedBatchId,
                    'source_file_sha256' => $parsed['source_file_sha256'],
                    'sanitized' => $sanitize,
                    'patients_migrated' => $counts['patients']['migrated'],
                    'attachments_copied' => $attachmentReport['copied'],
                    'migrated_total_fees' => $financials['migrated_total_fees'],
                    'migrated_total_paid' => $financials['migrated_total_paid'],
                    'crosswalks_recorded' => $crosswalkCreatedCount,
                    'backup_manifest_id' => $backupManifest['backup_id'] ?? null,
                    'backup_manifest_sha256' => $backupManifest['manifest_sha256'] ?? null,
                    'backup_db_dump_sha256' => $backupManifest['db_dump_sha256'] ?? null,
                    'isolated_restore_verified' => $backupManifest['isolated_restore_verified'] ?? null,
                ], static fn ($v): bool => $v !== null)
            );
            });
        } catch (Throwable $e) {
            foreach (array_unique($newlyWrittenStoragePaths) as $orphanPath) {
                try {
                    if (Storage::disk('local')->exists($orphanPath)) {
                        Storage::disk('local')->delete($orphanPath);
                    }
                } catch (Throwable) {
                    // Best-effort cleanup of unreferenced files on rolled-back transaction
                }
            }

            throw $e;
        }

        $totalCrosswalks = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $effectiveTenantId)
            ->count();

        return [
            'dry_run' => false,
            'sanitized' => $sanitize,
            'batch_id' => $resolvedBatchId,
            'source_path' => $parsed['source_path'],
            'source_file_sha256' => $parsed['source_file_sha256'],
            'source_file_bytes' => $parsed['source_file_bytes'],
            'schema_tables_count' => $parsed['schema_tables_count'],
            'tenant_id' => $effectiveTenantId,
            'branch_id' => $effectiveBranchId,
            'counts' => $counts,
            'financials' => $financials,
            'attachments_report' => $attachmentReport,
            'anomaly_summary' => $anomalySummary,
            'anomalies' => $anomalies,
            'crosswalk_count' => $totalCrosswalks,
            'checksum_conflicts_detected' => 0,
            'aborted_on_conflict' => false,
            'reconciled' => $this->isReconciled($conflicts, $financials),
            'conflicts' => $conflicts,
        ];
    }

    /**
     * Roll back a specific migration batch (or latest batch in tenant) deterministically via `legacy_id_crosswalks`.
     * Removes copied private attachment files and deletes only records created by that batch (never touches pre-existing rows).
     *
     * @return array<string, mixed>
     */
    public function rollbackBatch(int $tenantId, ?string $batchId = null, bool $dryRun = false): array
    {
        $tenant = Tenant::findOrFail($tenantId);

        $resolvedBatch = $batchId;
        if ($resolvedBatch === null || trim($resolvedBatch) === '') {
            $resolvedBatch = LegacyIdCrosswalk::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->orderByDesc('id')
                ->value('migration_batch');
        }

        if ($resolvedBatch === null || trim($resolvedBatch) === '') {
            return [
                'dry_run' => $dryRun,
                'tenant_id' => (int) $tenant->id,
                'batch_id' => null,
                'deleted_counts' => [],
                'files_deleted' => 0,
                'crosswalks_removed' => 0,
                'rolled_back' => false,
                'message' => 'No migration batch found for rollback.',
            ];
        }

        $crosswalks = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('migration_batch', $resolvedBatch)
            ->get();

        if ($crosswalks->isEmpty()) {
            return [
                'dry_run' => $dryRun,
                'tenant_id' => (int) $tenant->id,
                'batch_id' => $resolvedBatch,
                'deleted_counts' => [],
                'files_deleted' => 0,
                'crosswalks_removed' => 0,
                'rolled_back' => false,
                'message' => "Migration batch '{$resolvedBatch}' has no crosswalk entries in tenant #{$tenant->id}.",
            ];
        }

        $idsByTable = [];
        $reusedWorkforceMeta = [];
        $migratedUserPrefKeys = [];
        $attachmentStoragePaths = [];

        foreach ($crosswalks as $cw) {
            $meta = is_array($cw->metadata) ? $cw->metadata : [];
            $reused = (bool) ($meta['reused_existing'] ?? false);

            if ($cw->v2_table === 'visit_attachments' && ! empty($meta['storage_path'])) {
                $attachmentStoragePaths[] = (string) $meta['storage_path'];
            }

            if ($cw->source_table === 'user_preferences' && ! empty($meta['v2_user_id']) && ! empty($meta['pref_key'])) {
                $migratedUserPrefKeys[] = ['user_id' => (string) $meta['v2_user_id'], 'pref_key' => (string) $meta['pref_key']];
            }

            if ($cw->v2_table === 'users') {
                $reusedWorkforceMeta[(int) $cw->v2_id] = $meta;
            }

            if (! $reused) {
                $idsByTable[$cw->v2_table][] = (int) $cw->v2_id;
            }
        }

        $candidatePaths = array_values(array_unique(array_filter(
            $attachmentStoragePaths,
            static fn ($p): bool => is_string($p) && trim($p) !== ''
        )));
        $tenantPrefix = "tenants/{$tenant->id}/";

        foreach ($idsByTable as $tbl => $ids) {
            $idsByTable[$tbl] = array_values(array_unique($ids));
        }

        $summaryCounts = array_map(static fn (array $ids): int => count($ids), $idsByTable);
        if ($dryRun) {
            return [
                'dry_run' => true,
                'tenant_id' => (int) $tenant->id,
                'batch_id' => $resolvedBatch,
                'deleted_counts' => $summaryCounts,
                'files_deleted' => count($candidatePaths),
                'crosswalks_removed' => $crosswalks->count(),
                'rolled_back' => true,
            ];
        }

        $deletedCounts = [];
        $filesDeleted = 0;
        $failedFiles = [];
        $missingFiles = [];
        $skippedSharedFiles = [];
        $skippedUnsafeFiles = [];

        DB::transaction(function () use (
            $tenant,
            $resolvedBatch,
            $idsByTable,
            $reusedWorkforceMeta,
            $migratedUserPrefKeys,
            &$deletedCounts
        ) {
            $visitIds = $idsByTable['patient_visits'] ?? [];
            $qtIds = $idsByTable['queue_tickets'] ?? [];
            $invIds = $idsByTable['invoices'] ?? [];
            $patientIds = $idsByTable['patients'] ?? [];

            // Break circular FK links before row deletions
            if (! empty($qtIds)) {
                DB::table('queue_tickets')
                    ->where('tenant_id', $tenant->id)
                    ->whereIn('id', $qtIds)
                    ->update(['visit_id' => null, 'appointment_id' => null]);
            }
            if (! empty($visitIds)) {
                DB::table('patient_visits')
                    ->where('tenant_id', $tenant->id)
                    ->whereIn('id', $visitIds)
                    ->update(['queue_ticket_id' => null, 'appointment_id' => null, 'follow_up_appointment_id' => null]);
            }
            if (! empty($invIds)) {
                DB::table('invoices')
                    ->where('tenant_id', $tenant->id)
                    ->whereIn('id', $invIds)
                    ->update(['visit_id' => null, 'appointment_id' => null, 'queue_ticket_id' => null]);
            }

            // Delete mutable leaf -> parent tables in strict FK order; security_audit_events remain append-only
            $orderedTables = [
                'dentist_schedules',
                'queue_ticket_counters',
                'package_payments',
                'patient_packages',
                'clinic_packages',
                'payment_transactions',
                'invoice_items',
                'invoices',
                'clinical_follow_ups',
                'patient_tooth_records',
                'visit_attachments',
                'treatment_plan_items',
                'ledger_edit_logs',
                'visit_treatment_ledgers',
                'clinical_notes',
                'patient_visits',
                'queue_tickets',
                'appointments',
                'patient_release_logs',
                'patient_doctor_assignments',
            ];

            foreach ($orderedTables as $table) {
                $ids = $idsByTable[$table] ?? [];
                if (empty($ids)) {
                    continue;
                }

                if ($table === 'clinical_follow_ups') {
                    DB::table('clinical_followup_logs')
                        ->where('tenant_id', $tenant->id)
                        ->whereIn('clinical_follow_up_id', $ids)
                        ->delete();
                } elseif ($table === 'clinical_notes') {
                    DB::table('clinical_note_amendments')
                        ->where('tenant_id', $tenant->id)
                        ->whereIn('clinical_note_id', $ids)
                        ->delete();
                } elseif ($table === 'patient_visits') {
                    DB::table('clinical_note_amendments')
                        ->whereIn('clinical_note_id', function ($q) use ($tenant, $ids) {
                            $q->select('id')->from('clinical_notes')
                                ->where('tenant_id', $tenant->id)
                                ->whereIn('visit_id', $ids);
                        })->delete();
                    DB::table('clinical_notes')
                        ->where('tenant_id', $tenant->id)
                        ->whereIn('visit_id', $ids)
                        ->delete();
                } elseif ($table === 'queue_tickets') {
                    DB::table('queue_assignment_logs')
                        ->where('tenant_id', $tenant->id)
                        ->whereIn('queue_ticket_id', $ids)
                        ->delete();
                } elseif ($table === 'appointments') {
                    DB::table('appointment_status_histories')
                        ->where('tenant_id', $tenant->id)
                        ->whereIn('appointment_id', $ids)
                        ->delete();
                    DB::table('appointment_tokens')
                        ->where('tenant_id', $tenant->id)
                        ->whereIn('appointment_id', $ids)
                        ->delete();
                }

                $deletedCounts[$table] = DB::table($table)
                    ->where('tenant_id', $tenant->id)
                    ->whereIn('id', $ids)
                    ->delete();
            }

            if (! empty($patientIds)) {
                $deletedCounts['patient_branch_assignments'] = DB::table('patient_branch_assignments')
                    ->where('tenant_id', $tenant->id)
                    ->whereIn('patient_id', $patientIds)
                    ->delete();

                // Direct DB delete inside controlled rollback transaction (bypasses DataRetentionService soft check)
                $deletedCounts['patients'] = DB::table('patients')
                    ->where('tenant_id', $tenant->id)
                    ->whereIn('id', $patientIds)
                    ->delete();
            }

            // Roll back batch-created memberships & newly created workforce users only
            foreach ($reusedWorkforceMeta as $v2UserId => $meta) {
                if (! empty($meta['created_dentist_profile'])) {
                    DB::table('dentist_profiles')
                        ->where('tenant_id', $tenant->id)
                        ->where('user_id', $v2UserId)
                        ->delete();
                }
                if (! empty($meta['created_branch_membership'])) {
                    DB::table('branch_memberships')
                        ->where('tenant_id', $tenant->id)
                        ->where('user_id', $v2UserId)
                        ->delete();
                }
                if (! empty($meta['created_tenant_membership'])) {
                    DB::table('tenant_memberships')
                        ->where('tenant_id', $tenant->id)
                        ->where('user_id', $v2UserId)
                        ->delete();
                }
            }

            $userIds = $idsByTable['users'] ?? [];
            $usersDeleted = 0;
            foreach ($userIds as $uid) {
                $stillReferenced = DB::table('tenant_memberships')->where('user_id', $uid)->exists()
                    || DB::table('patients')->where('user_id', $uid)->exists()
                    || DB::table('appointments')->where('dentist_user_id', $uid)->exists()
                    || DB::table('patient_visits')->where('doctor_id', $uid)->orWhere('treating_doctor_id', $uid)->exists()
                    || DB::table('invoices')->where('created_by_user_id', $uid)->exists();
                if (! $stillReferenced) {
                    $usersDeleted += DB::table('users')->where('id', $uid)->delete();
                }
            }
            if ($usersDeleted > 0) {
                $deletedCounts['users'] = $usersDeleted;
            }

            if (! empty($migratedUserPrefKeys)) {
                $freshTenant = Tenant::withoutGlobalScopes()->find($tenant->id);
                if ($freshTenant && is_array($freshTenant->clinical_preferences) && isset($freshTenant->clinical_preferences['migrated_user_preferences'])) {
                    $prefsPayload = $freshTenant->clinical_preferences;
                    foreach ($migratedUserPrefKeys as $pair) {
                        unset($prefsPayload['migrated_user_preferences'][$pair['user_id']][$pair['pref_key']]);
                        if (empty($prefsPayload['migrated_user_preferences'][$pair['user_id']])) {
                            unset($prefsPayload['migrated_user_preferences'][$pair['user_id']]);
                        }
                    }
                    if (empty($prefsPayload['migrated_user_preferences'])) {
                        unset($prefsPayload['migrated_user_preferences']);
                    }
                    $freshTenant->update(['clinical_preferences' => $prefsPayload]);
                }
            }

            DB::table('legacy_id_crosswalks')
                ->where('tenant_id', $tenant->id)
                ->where('migration_batch', $resolvedBatch)
                ->delete();
        });

        // Post-commit private storage cleanup: NEVER unlink before DB commit succeeds or if any live DB row still references the path
        $stillReferencedPaths = ! empty($candidatePaths)
            ? DB::table('visit_attachments')->whereIn('file_path', $candidatePaths)->pluck('file_path')->all()
            : [];

        foreach ($candidatePaths as $relStoragePath) {
            $normalized = ltrim(str_replace('\\', '/', $relStoragePath), '/');
            if (str_contains($normalized, '..') || ! str_starts_with($normalized, $tenantPrefix)) {
                $skippedUnsafeFiles[] = $relStoragePath;

                continue;
            }
            if (in_array($relStoragePath, $stillReferencedPaths, true)) {
                $skippedSharedFiles[] = $relStoragePath;

                continue;
            }
            if (! Storage::disk('local')->exists($relStoragePath)) {
                $missingFiles[] = $relStoragePath;

                continue;
            }

            try {
                if (Storage::disk('local')->delete($relStoragePath)) {
                    $filesDeleted++;
                } else {
                    $failedFiles[] = $relStoragePath;
                }
            } catch (Throwable) {
                $failedFiles[] = $relStoragePath;
            }
        }

        $partialFailure = ! empty($failedFiles);

        $this->auditService->logSecurityEvent(
            actorType: 'system',
            actorId: null,
            action: 'legacy.migration.rolled_back',
            tenantId: (int) $tenant->id,
            resourceType: 'tenant',
            resourceId: (int) $tenant->id,
            context: [
                'batch_id' => $resolvedBatch,
                'deleted_counts' => $deletedCounts,
                'files_deleted' => $filesDeleted,
                'missing_files' => $missingFiles,
                'failed_files' => $failedFiles,
                'skipped_shared_files' => $skippedSharedFiles,
                'skipped_unsafe_files' => $skippedUnsafeFiles,
                'partial_failure' => $partialFailure,
            ]
        );

        if (app()->bound(CapabilityResolver::class)) {
            app(CapabilityResolver::class)->invalidateTenant((int) $tenant->id);
        }

        return [
            'dry_run' => false,
            'tenant_id' => (int) $tenant->id,
            'batch_id' => $resolvedBatch,
            'deleted_counts' => $deletedCounts,
            'files_deleted' => $filesDeleted,
            'missing_files' => $missingFiles,
            'failed_files' => $failedFiles,
            'skipped_shared_files' => $skippedSharedFiles,
            'skipped_unsafe_files' => $skippedUnsafeFiles,
            'db_rolled_back' => true,
            'partial_failure' => $partialFailure,
            'crosswalks_removed' => $crosswalks->count(),
            'rolled_back' => ! $partialFailure,
        ];
    }

    /**
     * Execute a deterministic, idempotent migration of canonical array payload records into a DENTRA V2 tenant/branch.
     * Retained for explicit `--use-sample-dataset` synthetic checks and Slice 6/baseline tests, while recording crosswalks.
     *
     * @param  array<string, mixed>  $legacyPayload
     * @return array<string, mixed>
     */
    public function migrateDataset(
        int $tenantId,
        int $branchId,
        int $defaultDoctorId,
        array $legacyPayload,
        bool $dryRun = true,
        bool $sanitize = false,
        ?string $batchId = null
    ): array {
        [$tenant, $branch, $doctor] = $this->bootstrapContext($tenantId, $branchId, $defaultDoctorId, $dryRun);
        $resolvedBatchId = $batchId ?: ('MIG-SAMPLE-' . now()->format('YmdHis'));

        $conflicts = [];
        $counts = [
            'patients' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'appointments' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'visits' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'index_card_rows' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'odontogram_records' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'follow_ups' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'invoices' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'payments' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
            'packages' => ['source' => 0, 'migrated' => 0, 'updated_idempotent' => 0],
        ];

        $financials = [
            'source_total_fees' => 0.0,
            'migrated_total_fees' => 0.0,
            'source_total_paid' => 0.0,
            'migrated_total_paid' => 0.0,
            'source_total_balance' => 0.0,
            'migrated_total_balance' => 0.0,
        ];

        $legacyPatients = $legacyPayload['patients'] ?? [];
        $legacyAppointments = $legacyPayload['appointments'] ?? [];
        $legacyVisits = $legacyPayload['visits'] ?? [];
        $legacyOdontogram = $legacyPayload['odontogram_records'] ?? [];
        $legacyFollowUps = $legacyPayload['follow_ups'] ?? [];
        $legacyPackages = $legacyPayload['packages'] ?? [];

        $counts['patients']['source'] = count($legacyPatients);
        $counts['appointments']['source'] = count($legacyAppointments);
        $counts['visits']['source'] = count($legacyVisits);
        $counts['odontogram_records']['source'] = count($legacyOdontogram);
        $counts['follow_ups']['source'] = count($legacyFollowUps);
        $counts['packages']['source'] = count($legacyPackages);

        foreach ($legacyVisits as $v) {
            $rows = $v['index_card_rows'] ?? [];
            $counts['index_card_rows']['source'] += count($rows);
            $counts['invoices']['source']++;
            foreach ($rows as $r) {
                $fee = round((float) ($r['fee'] ?? 0), 2);
                $disc = round((float) ($r['discount_amount'] ?? 0), 2);
                $paid = round((float) ($r['paid_amount'] ?? 0), 2);
                $net = max(0.0, round($fee - $disc, 2));
                $bal = max(0.0, round($net - $paid, 2));

                $financials['source_total_fees'] = round($financials['source_total_fees'] + $net, 2);
                $financials['source_total_paid'] = round($financials['source_total_paid'] + $paid, 2);
                $financials['source_total_balance'] = round($financials['source_total_balance'] + $bal, 2);
                if ($paid > 0) {
                    $counts['payments']['source']++;
                }
            }
        }

        $seenLegacyPatientIds = [];
        foreach ($legacyPatients as $idx => $p) {
            $legacyId = (string) ($p['legacy_id'] ?? '');
            if ($legacyId === '') {
                $conflicts[] = "Patient row #{$idx} is missing a deterministic legacy_id.";

                continue;
            }
            if (isset($seenLegacyPatientIds[$legacyId])) {
                $conflicts[] = "Duplicate legacy_id '{$legacyId}' detected in source patient payload.";
            }
            $seenLegacyPatientIds[$legacyId] = true;
        }

        if ($dryRun) {
            foreach ($counts as $k => $v) {
                $counts[$k]['migrated'] = $v['source'];
            }
            $financials['migrated_total_fees'] = $financials['source_total_fees'];
            $financials['migrated_total_paid'] = $financials['source_total_paid'];
            $financials['migrated_total_balance'] = $financials['source_total_balance'];

            return [
                'dry_run' => true,
                'sanitized' => $sanitize,
                'batch_id' => $resolvedBatchId,
                'tenant_id' => (int) ($tenant?->id ?? $tenantId),
                'branch_id' => (int) ($branch?->id ?? $branchId),
                'counts' => $counts,
                'financials' => $financials,
                'reconciled' => empty($conflicts)
                    && abs($financials['source_total_fees'] - $financials['migrated_total_fees']) < 0.01
                    && abs($financials['source_total_paid'] - $financials['migrated_total_paid']) < 0.01,
                'conflicts' => $conflicts,
            ];
        }

        $crosswalkCreatedCount = 0;

        DB::transaction(function () use (
            $tenant,
            $branch,
            $doctor,
            $resolvedBatchId,
            $legacyPatients,
            $legacyAppointments,
            $legacyVisits,
            $legacyOdontogram,
            $legacyFollowUps,
            $legacyPackages,
            $sanitize,
            &$counts,
            &$financials,
            &$crosswalkCreatedCount
        ) {
            $patientMap = [];

            foreach ($legacyPatients as $idx => $pData) {
                $legacyId = (string) ($pData['legacy_id'] ?? ($idx + 1));
                $chartNumber = $pData['chart_number'] ?? ('LEG-' . str_pad($legacyId, 5, '0', STR_PAD_LEFT));

                $firstName = $sanitize ? "SyntheticPatient{$legacyId}" : (string) ($pData['first_name'] ?? 'Patient');
                $lastName = $sanitize ? "Legacy{$legacyId}" : (string) ($pData['last_name'] ?? 'Record');
                $phoneRaw = $sanitize ? ('0917000' . str_pad($legacyId, 4, '0', STR_PAD_LEFT)) : (string) ($pData['phone'] ?? '09170000000');
                $emailRaw = $sanitize
                    ? "legacy.patient.{$legacyId}@dentra.local"
                    : (! empty($pData['email']) ? (string) $pData['email'] : null);

                $phoneEnc = $this->cryptoService->encryptPhone($phoneRaw);
                $emailEnc = $emailRaw ? $this->cryptoService->encryptEmail($emailRaw) : ['ciphertext' => null, 'hmac' => null];

                $existing = Patient::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('chart_number', $chartNumber)
                    ->first();

                if ($existing) {
                    $existing->update([
                        'first_name' => $firstName,
                        'last_name' => $lastName,
                        'dob' => $pData['dob'] ?? '1990-01-01',
                        'gender' => $pData['gender'] ?? 'other',
                        'phone_ciphertext' => $phoneEnc['ciphertext'],
                        'phone_lookup_hmac' => $phoneEnc['hmac'],
                        'email_ciphertext' => $emailEnc['ciphertext'],
                        'email_lookup_hmac' => $emailEnc['hmac'],
                        'status' => 'active',
                    ]);
                    $patient = $existing;
                    $counts['patients']['updated_idempotent']++;
                } else {
                    $patient = Patient::create([
                        'tenant_id' => $tenant->id,
                        'chart_number' => $chartNumber,
                        'first_name' => $firstName,
                        'last_name' => $lastName,
                        'dob' => $pData['dob'] ?? '1990-01-01',
                        'gender' => $pData['gender'] ?? 'other',
                        'phone_ciphertext' => $phoneEnc['ciphertext'],
                        'phone_lookup_hmac' => $phoneEnc['hmac'],
                        'email_ciphertext' => $emailEnc['ciphertext'],
                        'email_lookup_hmac' => $emailEnc['hmac'],
                        'status' => 'active',
                    ]);
                    $counts['patients']['migrated']++;
                }

                PatientBranchAssignment::firstOrCreate(
                    [
                        'tenant_id' => $tenant->id,
                        'patient_id' => $patient->id,
                        'branch_id' => $branch->id,
                    ],
                    [
                        'assignment_type' => 'primary',
                        'assigned_at' => now(),
                    ]
                );

                $this->recordCrosswalk(
                    tenantId: (int) $tenant->id,
                    branchId: (int) $branch->id,
                    batchId: $resolvedBatchId,
                    sourceTable: 'users_patient',
                    sourceId: $legacyId,
                    v2Table: 'patients',
                    v2Id: (int) $patient->id,
                    checksum: hash('sha256', "sample_patient:{$legacyId}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                $patientMap[$legacyId] = $patient;
            }

            foreach ($legacyAppointments as $aIdx => $aData) {
                $patient = $patientMap[(string) ($aData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }

                $apptDate = $aData['appointment_date'] ?? Carbon::today()->toDateString();
                $startTime = $aData['start_time'] ?? '09:00:00';
                $endTime = $aData['end_time'] ?? '09:30:00';
                $startAt = Carbon::parse("{$apptDate} {$startTime}");
                $endAt = Carbon::parse("{$apptDate} {$endTime}");

                $existingAppt = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('branch_id', $branch->id)
                    ->where('patient_id', $patient->id)
                    ->where('appointment_day', $apptDate)
                    ->where('scheduled_start_at', $startAt)
                    ->first();

                if ($existingAppt) {
                    $existingAppt->update([
                        'notes' => $aData['service_name'] ?? 'Legacy Consultation',
                        'status' => $aData['status'] ?? 'completed',
                    ]);
                    $counts['appointments']['updated_idempotent']++;
                } else {
                    $existingAppt = Appointment::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'dentist_user_id' => $doctor->id,
                        'scheduling_type' => 'fixed_one_hour',
                        'appointment_day' => $apptDate,
                        'scheduled_start_at' => $startAt,
                        'scheduled_end_at' => $endAt,
                        'status' => $aData['status'] ?? 'completed',
                        'notes' => $aData['service_name'] ?? 'Legacy Consultation',
                        'booked_by_user_id' => $doctor->id,
                    ]);
                    $counts['appointments']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: (int) $tenant->id,
                    branchId: (int) $branch->id,
                    batchId: $resolvedBatchId,
                    sourceTable: 'appointments',
                    sourceId: 'sample_' . ($aIdx + 1),
                    v2Table: 'appointments',
                    v2Id: (int) $existingAppt->id,
                    checksum: hash('sha256', "sample_appt:{$aIdx}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            foreach ($legacyVisits as $vIdx => $vData) {
                $patient = $patientMap[(string) ($vData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }

                $legacyVisitCode = (string) ($vData['legacy_visit_id'] ?? ($vIdx + 1));
                $summaryTag = "[LEGACY-VISIT:{$legacyVisitCode}] " . ($vData['clinical_summary'] ?? 'Migrated Legacy Encounter');

                $existingVisit = PatientVisit::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('patient_id', $patient->id)
                    ->where('clinical_summary', 'like', "[LEGACY-VISIT:{$legacyVisitCode}]%")
                    ->first();

                if ($existingVisit) {
                    $visit = $existingVisit;
                    $counts['visits']['updated_idempotent']++;
                } else {
                    $visit = PatientVisit::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'doctor_id' => $doctor->id,
                        'treating_doctor_id' => $doctor->id,
                        'visit_type' => 'consultation',
                        'status' => 'completed',
                        'chief_complaint' => $vData['chief_complaint'] ?? 'Legacy clinical chart migration',
                        'clinical_summary' => $summaryTag,
                        'started_at' => Carbon::parse($vData['visit_date'] ?? now())->setTime(10, 0),
                        'completed_at' => Carbon::parse($vData['visit_date'] ?? now())->setTime(10, 45),
                    ]);
                    $counts['visits']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: (int) $tenant->id,
                    branchId: (int) $branch->id,
                    batchId: $resolvedBatchId,
                    sourceTable: 'patient_visits',
                    sourceId: $legacyVisitCode,
                    v2Table: 'patient_visits',
                    v2Id: (int) $visit->id,
                    checksum: hash('sha256', "sample_visit:{$legacyVisitCode}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                ClinicalNote::updateOrCreate(
                    [
                        'tenant_id' => $tenant->id,
                        'visit_id' => $visit->id,
                    ],
                    [
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'doctor_id' => $doctor->id,
                        'subjective' => $vData['chief_complaint'] ?? 'Legacy clinical chart migration',
                        'objective' => $vData['clinical_findings'] ?? 'Imported from Legacy V1 Digital Index Card',
                        'assessment' => $vData['diagnosis'] ?? 'Documented in Legacy V1',
                        'plan' => $vData['treatment_performed'] ?? $summaryTag,
                        'is_locked' => true,
                        'locked_by' => $doctor->id,
                        'locked_at' => now(),
                    ]
                );

                $rows = $vData['index_card_rows'] ?? [];
                $visitSubtotal = 0.0;
                $visitDiscount = 0.0;
                $visitPaid = 0.0;

                foreach ($rows as $rIdx => $rData) {
                    $fee = round((float) ($rData['fee'] ?? 0), 2);
                    $disc = round((float) ($rData['discount_amount'] ?? 0), 2);
                    $paid = round((float) ($rData['paid_amount'] ?? 0), 2);
                    $net = max(0.0, round($fee - $disc, 2));
                    $bal = max(0.0, round($net - $paid, 2));

                    $visitSubtotal = round($visitSubtotal + $fee, 2);
                    $visitDiscount = round($visitDiscount + $disc, 2);
                    $visitPaid = round($visitPaid + $paid, 2);

                    $financials['migrated_total_fees'] = round($financials['migrated_total_fees'] + $net, 2);
                    $financials['migrated_total_paid'] = round($financials['migrated_total_paid'] + $paid, 2);
                    $financials['migrated_total_balance'] = round($financials['migrated_total_balance'] + $bal, 2);

                    $existingLedger = VisitTreatmentLedger::where('tenant_id', $tenant->id)
                        ->where('visit_id', $visit->id)
                        ->where('sort_order', $rIdx)
                        ->first();

                    if ($existingLedger) {
                        $existingLedger->update([
                            'ledger_date' => $rData['treatment_date'] ?? ($vData['visit_date'] ?? now()->toDateString()),
                            'tooth_number' => $rData['tooth_number'] ?? null,
                            'finding' => $rData['finding'] ?? 'Legacy Dental Procedure',
                            'remarks' => $rData['remarks'] ?? 'Migrated from Legacy V1 Index Card',
                            'status' => $rData['status'] ?? 'COMPLETED',
                            'fee' => $fee,
                            'discount_amount' => $disc,
                            'paid_amount' => $paid,
                            'previous_balance' => (float) ($rData['previous_balance'] ?? 0),
                        ]);
                        $counts['index_card_rows']['updated_idempotent']++;
                    } else {
                        $existingLedger = VisitTreatmentLedger::create([
                            'tenant_id' => $tenant->id,
                            'branch_id' => $branch->id,
                            'visit_id' => $visit->id,
                            'patient_id' => $patient->id,
                            'doctor_id' => $doctor->id,
                            'ledger_date' => $rData['treatment_date'] ?? ($vData['visit_date'] ?? now()->toDateString()),
                            'tooth_number' => $rData['tooth_number'] ?? null,
                            'finding' => $rData['finding'] ?? 'Legacy Dental Procedure',
                            'remarks' => $rData['remarks'] ?? 'Migrated from Legacy V1 Index Card',
                            'status' => $rData['status'] ?? 'COMPLETED',
                            'fee' => $fee,
                            'discount_amount' => $disc,
                            'paid_amount' => $paid,
                            'previous_balance' => (float) ($rData['previous_balance'] ?? 0),
                            'sort_order' => $rIdx,
                            'signed_by_user_id' => $doctor->id,
                            'is_deleted' => false,
                        ]);
                        $counts['index_card_rows']['migrated']++;
                    }

                    $this->recordCrosswalk(
                        tenantId: (int) $tenant->id,
                        branchId: (int) $branch->id,
                        batchId: $resolvedBatchId,
                        sourceTable: 'visit_treatment_ledger',
                        sourceId: "sample_{$legacyVisitCode}_{$rIdx}",
                        v2Table: 'visit_treatment_ledgers',
                        v2Id: (int) $existingLedger->id,
                        checksum: hash('sha256', "sample_vtl:{$legacyVisitCode}:{$rIdx}"),
                        metadata: ['reused_existing' => false],
                        createdCounter: $crosswalkCreatedCount
                    );
                }

                $invNumber = 'INV-LEG-' . str_pad($legacyVisitCode, 5, '0', STR_PAD_LEFT);
                $netTotal = max(0.0, round($visitSubtotal - $visitDiscount, 2));
                $balDue = max(0.0, round($netTotal - $visitPaid, 2));
                $payStatus = $balDue <= 0.0 ? 'paid' : ($visitPaid > 0 ? 'partial' : 'unpaid');

                $existingInv = Invoice::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('invoice_number', $invNumber)
                    ->first();

                if ($existingInv) {
                    $existingInv->update([
                        'subtotal' => $visitSubtotal,
                        'discount_amount' => $visitDiscount,
                        'total_amount' => $netTotal,
                        'amount_paid' => $visitPaid,
                        'balance_due' => $balDue,
                        'payment_status' => $payStatus,
                    ]);
                    $invoice = $existingInv;
                    $counts['invoices']['updated_idempotent']++;
                } else {
                    $invoice = Invoice::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'invoice_number' => $invNumber,
                        'patient_id' => $patient->id,
                        'doctor_id' => $doctor->id,
                        'visit_id' => $visit->id,
                        'invoice_status' => 'finalized',
                        'payment_status' => $payStatus,
                        'subtotal' => $visitSubtotal,
                        'discount_amount' => $visitDiscount,
                        'tax_amount' => 0.00,
                        'total_amount' => $netTotal,
                        'amount_paid' => $visitPaid,
                        'balance_due' => $balDue,
                        'notes' => $summaryTag,
                        'created_by_user_id' => $doctor->id,
                        'finalized_at' => now(),
                    ]);
                    $counts['invoices']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: (int) $tenant->id,
                    branchId: (int) $branch->id,
                    batchId: $resolvedBatchId,
                    sourceTable: 'invoices',
                    sourceId: $invNumber,
                    v2Table: 'invoices',
                    v2Id: (int) $invoice->id,
                    checksum: hash('sha256', "sample_inv:{$invNumber}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                InvoiceItem::where('invoice_id', $invoice->id)->delete();
                foreach ($rows as $rData) {
                    $f = round((float) ($rData['fee'] ?? 0), 2);
                    $d = round((float) ($rData['discount_amount'] ?? 0), 2);
                    InvoiceItem::create([
                        'tenant_id' => $tenant->id,
                        'invoice_id' => $invoice->id,
                        'source_type' => 'service',
                        'service_name_snapshot' => $rData['finding'] ?? 'Legacy Procedure',
                        'tooth_number_snapshot' => $rData['tooth_number'] ?? null,
                        'unit_price_snapshot' => $f,
                        'quantity' => 1,
                        'discount_amount' => $d,
                        'line_total' => max(0.0, round($f - $d, 2)),
                    ]);
                }

                if ($visitPaid > 0) {
                    $payNumber = 'PAY-LEG-' . str_pad($legacyVisitCode, 5, '0', STR_PAD_LEFT);
                    $existingPay = PaymentTransaction::where('tenant_id', $tenant->id)
                        ->where('payment_number', $payNumber)
                        ->first();

                    if ($existingPay) {
                        $existingPay->update([
                            'amount' => $visitPaid,
                            'new_payment_status' => $payStatus,
                        ]);
                        $counts['payments']['updated_idempotent']++;
                    } else {
                        $existingPay = PaymentTransaction::create([
                            'tenant_id' => $tenant->id,
                            'branch_id' => $branch->id,
                            'invoice_id' => $invoice->id,
                            'payment_number' => $payNumber,
                            'action' => 'payment',
                            'amount' => $visitPaid,
                            'payment_method' => 'cash',
                            'reference_number' => 'LEGACY-SETTLEMENT-' . $legacyVisitCode,
                            'previous_payment_status' => 'unpaid',
                            'new_payment_status' => $payStatus,
                            'recorded_by_user_id' => $doctor->id,
                            'reason' => 'Migrated Legacy V1 Payment',
                            'recorded_at' => now(),
                        ]);
                        $counts['payments']['migrated']++;
                    }

                    $this->recordCrosswalk(
                        tenantId: (int) $tenant->id,
                        branchId: (int) $branch->id,
                        batchId: $resolvedBatchId,
                        sourceTable: 'payment_transactions',
                        sourceId: $payNumber,
                        v2Table: 'payment_transactions',
                        v2Id: (int) $existingPay->id,
                        checksum: hash('sha256', "sample_pay:{$payNumber}"),
                        metadata: ['reused_existing' => false],
                        createdCounter: $crosswalkCreatedCount
                    );
                }
            }

            foreach ($legacyOdontogram as $oIdx => $oData) {
                $patient = $patientMap[(string) ($oData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }
                $toothNo = (int) ($oData['tooth_number'] ?? 11);
                $existingTooth = PatientToothRecord::where('tenant_id', $tenant->id)
                    ->where('patient_id', $patient->id)
                    ->where('tooth_number', $toothNo)
                    ->first();

                if ($existingTooth) {
                    $existingTooth->update([
                        'condition' => $oData['condition_code'] ?? 'restored',
                        'surface' => 'M,O',
                        'notes' => $oData['notes'] ?? 'Migrated from Legacy V1 Odontogram',
                    ]);
                    $counts['odontogram_records']['updated_idempotent']++;
                } else {
                    $existingTooth = PatientToothRecord::create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'tooth_number' => $toothNo,
                        'dentition_type' => ($toothNo >= 51) ? 'primary' : 'permanent',
                        'surface' => 'M,O',
                        'condition' => 'restored',
                        'treatment_status' => $oData['treatment_status'] ?? 'completed',
                        'notes' => $oData['notes'] ?? 'Migrated from Legacy V1 Odontogram',
                        'recorded_by_user_id' => $doctor->id,
                        'recorded_at' => now(),
                        'is_active' => true,
                    ]);
                    $counts['odontogram_records']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: (int) $tenant->id,
                    branchId: (int) $branch->id,
                    batchId: $resolvedBatchId,
                    sourceTable: 'odontogram_records',
                    sourceId: "sample_tooth_{$oIdx}",
                    v2Table: 'patient_tooth_records',
                    v2Id: (int) $existingTooth->id,
                    checksum: hash('sha256', "sample_tooth:{$toothNo}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            foreach ($legacyFollowUps as $fIdx => $fData) {
                $patient = $patientMap[(string) ($fData['legacy_patient_id'] ?? '')] ?? null;
                if (! $patient) {
                    continue;
                }

                $dueDate = $fData['due_date'] ?? Carbon::today()->addDays(7)->toDateString();
                $existingFu = ClinicalFollowUp::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->where('patient_id', $patient->id)
                    ->where('recommended_due_date', $dueDate)
                    ->first();

                if ($existingFu) {
                    $existingFu->update([
                        'notes' => $fData['recommended_action'] ?? 'Legacy Follow-Up Review',
                        'status' => $fData['status'] ?? 'scheduled',
                    ]);
                    $counts['follow_ups']['updated_idempotent']++;
                } else {
                    $existingFu = ClinicalFollowUp::withoutGlobalScopes()->create([
                        'tenant_id' => $tenant->id,
                        'branch_id' => $branch->id,
                        'patient_id' => $patient->id,
                        'responsible_user_id' => $doctor->id,
                        'created_by_user_id' => $doctor->id,
                        'followup_type' => $fData['followup_type'] ?? 'post_treatment',
                        'recommended_due_date' => $dueDate,
                        'notes' => $fData['recommended_action'] ?? 'Legacy Follow-Up Review',
                        'status' => $fData['status'] ?? 'scheduled',
                    ]);
                    $counts['follow_ups']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: (int) $tenant->id,
                    branchId: (int) $branch->id,
                    batchId: $resolvedBatchId,
                    sourceTable: 'follow_ups',
                    sourceId: "sample_fu_{$fIdx}",
                    v2Table: 'clinical_follow_ups',
                    v2Id: (int) $existingFu->id,
                    checksum: hash('sha256', "sample_fu:{$fIdx}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );
            }

            foreach ($legacyPackages as $pIdx => $pkgData) {
                $pkgName = (string) ($pkgData['name'] ?? 'Legacy Braces Package');
                $pkgPrice = round((float) ($pkgData['total_price'] ?? 45000), 2);

                $pkg = ClinicPackage::where('tenant_id', $tenant->id)
                    ->where('package_name', $pkgName)
                    ->first();

                if ($pkg) {
                    $counts['packages']['updated_idempotent']++;
                } else {
                    $pkg = ClinicPackage::create([
                        'tenant_id' => $tenant->id,
                        'package_name' => $pkgName,
                        'payment_type' => 'installment',
                        'discount_percent' => 0.00,
                        'contract_amount' => $pkgPrice,
                        'status' => 'ACTIVE',
                        'created_by' => $doctor->id,
                    ]);
                    $counts['packages']['migrated']++;
                }

                $this->recordCrosswalk(
                    tenantId: (int) $tenant->id,
                    branchId: (int) $branch->id,
                    batchId: $resolvedBatchId,
                    sourceTable: 'clinic_packages',
                    sourceId: "sample_pkg_{$pIdx}",
                    v2Table: 'clinic_packages',
                    v2Id: (int) $pkg->id,
                    checksum: hash('sha256', "sample_pkg:{$pkgName}"),
                    metadata: ['reused_existing' => false],
                    createdCounter: $crosswalkCreatedCount
                );

                if (! empty($pkgData['legacy_patient_id'])) {
                    $patient = $patientMap[(string) $pkgData['legacy_patient_id']] ?? null;
                    if ($patient) {
                        $paidAmt = round((float) ($pkgData['amount_paid'] ?? 0), 2);
                        $pp = PatientPackage::firstOrCreate(
                            [
                                'tenant_id' => $tenant->id,
                                'patient_id' => $patient->id,
                                'package_id' => $pkg->id,
                            ],
                            [
                                'branch_id' => $branch->id,
                                'contract_amount' => $pkgPrice,
                                'discount_percent' => 0.00,
                                'discount_amount' => 0.00,
                                'total_payable' => $pkgPrice,
                                'amount_paid' => $paidAmt,
                                'remaining_balance' => max(0.0, round($pkgPrice - $paidAmt, 2)),
                                'status' => 'ACTIVE',
                                'enrolled_by_user_id' => $doctor->id,
                                'enrolled_at' => now(),
                                'notes' => $pkgData['description'] ?? 'Migrated Legacy Treatment Package',
                            ]
                        );

                        $this->recordCrosswalk(
                            tenantId: (int) $tenant->id,
                            branchId: (int) $branch->id,
                            batchId: $resolvedBatchId,
                            sourceTable: 'patient_packages',
                            sourceId: "sample_ppkg_{$pIdx}",
                            v2Table: 'patient_packages',
                            v2Id: (int) $pp->id,
                            checksum: hash('sha256', "sample_ppkg:{$pIdx}"),
                            metadata: ['reused_existing' => false],
                            createdCounter: $crosswalkCreatedCount
                        );
                    }
                }
            }

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $doctor->id,
                action: 'legacy.migration.executed',
                tenantId: (int) $tenant->id,
                resourceType: 'tenant',
                resourceId: (int) $tenant->id,
                context: [
                    'branch_id' => (int) $branch->id,
                    'batch_id' => $resolvedBatchId,
                    'sanitized' => $sanitize,
                    'patients_migrated' => $counts['patients']['migrated'],
                    'patients_updated_idempotent' => $counts['patients']['updated_idempotent'],
                    'migrated_total_fees' => $financials['migrated_total_fees'],
                    'migrated_total_paid' => $financials['migrated_total_paid'],
                ]
            );
        });

        return [
            'dry_run' => false,
            'sanitized' => $sanitize,
            'batch_id' => $resolvedBatchId,
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'counts' => $counts,
            'financials' => $financials,
            'crosswalk_count' => LegacyIdCrosswalk::withoutGlobalScopes()->where('tenant_id', $tenant->id)->count(),
            'reconciled' => empty($conflicts)
                && abs($financials['source_total_fees'] - $financials['migrated_total_fees']) < 0.01
                && abs($financials['source_total_paid'] - $financials['migrated_total_paid']) < 0.01,
            'conflicts' => $conflicts,
        ];
    }

    /**
     * Explicit opt-in sample dataset retained ONLY for --use-sample-dataset and legacy unit specs.
     *
     * @return array<string, mixed>
     */
    public function sampleLegacyDataset(): array
    {
        return [
            'patients' => [
                [
                    'legacy_id' => '1001',
                    'first_name' => 'Ramon',
                    'last_name' => 'Magsaysay',
                    'dob' => '1985-08-31',
                    'gender' => 'male',
                    'phone' => '09178881001',
                    'email' => 'ramon.legacy1001@dentra.local',
                ],
                [
                    'legacy_id' => '1002',
                    'first_name' => 'Corazon',
                    'last_name' => 'Aquino',
                    'dob' => '1992-01-25',
                    'gender' => 'female',
                    'phone' => '09178881002',
                    'email' => null,
                ],
            ],
            'appointments' => [
                [
                    'legacy_patient_id' => '1001',
                    'appointment_date' => Carbon::today()->subDays(10)->toDateString(),
                    'start_time' => '09:00:00',
                    'end_time' => '09:30:00',
                    'service_name' => 'Root Canal Therapy & Composite Restoration',
                    'status' => 'completed',
                ],
                [
                    'legacy_patient_id' => '1002',
                    'appointment_date' => Carbon::today()->addDays(2)->toDateString(),
                    'start_time' => '14:00:00',
                    'end_time' => '14:30:00',
                    'service_name' => 'Orthodontic Package Adjustment',
                    'status' => 'pending_confirmation',
                ],
            ],
            'visits' => [
                [
                    'legacy_visit_id' => '5001',
                    'legacy_patient_id' => '1001',
                    'visit_date' => Carbon::today()->subDays(10)->toDateString(),
                    'chief_complaint' => 'Sensitivity on upper right molar #16',
                    'clinical_findings' => 'Deep occlusal-mesial caries on #16',
                    'diagnosis' => 'Reversible Pulpitis #16',
                    'treatment_performed' => 'Composite restoration #16 (M, O) + Oral Prophylaxis',
                    'clinical_summary' => 'Completed composite restoration #16 and prophylaxis',
                    'index_card_rows' => [
                        [
                            'treatment_date' => Carbon::today()->subDays(10)->toDateString(),
                            'tooth_number' => '16',
                            'finding' => 'Light-Cure Composite Restoration (2 Surfaces: M, O)',
                            'remarks' => 'Shade A2, rubber dam isolation',
                            'status' => 'COMPLETED',
                            'fee' => 2500.00,
                            'discount_amount' => 200.00,
                            'paid_amount' => 1500.00,
                            'previous_balance' => 0.00,
                        ],
                        [
                            'treatment_date' => Carbon::today()->subDays(10)->toDateString(),
                            'tooth_number' => 'All',
                            'finding' => 'Oral Prophylaxis (Scaling & Polishing)',
                            'remarks' => 'Moderate supragingival calculus',
                            'status' => 'COMPLETED',
                            'fee' => 1500.00,
                            'discount_amount' => 0.00,
                            'paid_amount' => 1500.00,
                            'previous_balance' => 800.00,
                        ],
                    ],
                ],
            ],
            'odontogram_records' => [
                [
                    'legacy_patient_id' => '1001',
                    'tooth_number' => '16',
                    'condition_code' => 'restoration_composite',
                    'treatment_status' => 'completed',
                    'surfaces' => ['M' => 'restoration_composite', 'O' => 'restoration_composite'],
                    'notes' => '2-surface composite restoration',
                ],
            ],
            'follow_ups' => [
                [
                    'legacy_patient_id' => '1001',
                    'followup_type' => 'post_treatment',
                    'priority' => 'high',
                    'due_date' => Carbon::today()->toDateString(),
                    'recommended_action' => 'Post-restoration sensitivity check & remaining balance settlement (₱800.00)',
                    'status' => 'scheduled',
                ],
            ],
            'packages' => [
                [
                    'name' => 'Full Ceramic Orthodontic Braces Package',
                    'description' => '24-month orthodontic alignment package with monthly adjustments',
                    'total_price' => 55000.00,
                    'sessions_count' => 24,
                    'legacy_patient_id' => '1002',
                    'amount_paid' => 15000.00,
                    'sessions_used' => 3,
                ],
            ],
        ];
    }

    /**
     * @return array{0: ?Tenant, 1: ?Branch, 2: ?User}
     */
    private function bootstrapContext(int $tenantId, int $branchId, int $defaultDoctorId, bool $dryRun): array
    {
        $tenant = $dryRun ? Tenant::find($tenantId) : Tenant::findOrFail($tenantId);
        $branch = $dryRun
            ? Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('id', $branchId)->first()
            : Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->where('id', $branchId)->firstOrFail();
        $doctor = $dryRun ? User::find($defaultDoctorId) : User::findOrFail($defaultDoctorId);

        if (TenantContext::current() === null) {
            TenantContext::set(new TenantContext(
                tenantId: (int) ($tenant?->id ?? $tenantId),
                tenantSlug: (string) ($tenant?->slug ?? 'dry-run-tenant'),
                tenantName: (string) ($tenant?->name ?? 'Dry-Run Clinic'),
                status: (string) ($tenant?->status ?? 'active'),
                userId: (int) ($doctor?->id ?? $defaultDoctorId),
                role: 'doctor',
            ));
        }

        if (BranchContext::current() === null) {
            BranchContext::set(new BranchContext(
                branchId: (int) ($branch?->id ?? $branchId),
                tenantId: (int) ($tenant?->id ?? $tenantId),
                branchName: (string) ($branch?->name ?? 'Main Branch'),
                status: (string) ($branch?->status ?? 'active'),
                userId: (int) ($doctor?->id ?? $defaultDoctorId),
                role: 'doctor',
            ));
        }

        return [$tenant, $branch, $doctor];
    }

    private function findCrosswalk(int $tenantId, string $sourceTable, string $sourceId): ?LegacyIdCrosswalk
    {
        return LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('source_system', self::SOURCE_SYSTEM)
            ->where('source_table', $sourceTable)
            ->where('source_id', $sourceId)
            ->first();
    }

    /**
     * Precompute deterministic canonical source-dump checksums + expected target V2 table for preflight
     * conflict detection and live crosswalk writes (independent of --sanitize or V2 auto-increment IDs).
     *
     * @return array<string, array{checksum: string, v2_table: string}>
     */
    private function computeSqlSourceChecksums(
        array $legacyWorkforce,
        array $legacyPatients,
        array $validAssignments,
        array $validReleaseLogs,
        array $validAppointments,
        array $validQueueTickets,
        array $validVisits,
        array $medicalRecordsByVisitId,
        array $standaloneMedicalRecords,
        array $rawVisitLedger,
        array $validVisitServices,
        array $validSessionItems,
        array $rawLedgerEditLogs,
        array $candidateOdontogramRows,
        array $verifiedAttachments,
        array $rawClinicPackages,
        array $validPatientPackages,
        array $validInvoices,
        array $validInvoiceItems,
        array $validPaymentTransactions,
        array $validPackagePayments,
        array $validFollowUps,
        array $validDoctorSchedules = [],
        array $validQueueCounters = [],
        array $validUserPreferences = [],
        array $validAuditLogs = [],
        array $validPlanItems = []
    ): array {
        $map = [];
        $hashSpec = static fn (array $payload): string => hash('sha256', (string) json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

        foreach ($legacyWorkforce as $u) {
            $id = (string) ($u['id'] ?? '');
            $role = strtolower(trim((string) ($u['role'] ?? 'staff')));
            $v2Role = in_array($role, ['admin', 'doctor', 'staff'], true) ? $role : 'staff';
            $map["users_workforce:{$id}"] = [
                'v2_table' => 'users',
                'checksum' => $hashSpec([
                    't' => 'wf',
                    'id' => $id,
                    'role' => $v2Role,
                    'email' => strtolower(trim((string) ($u['email'] ?? ''))),
                    'full_name' => (string) ($u['full_name'] ?? ''),
                    'first_name' => (string) ($u['first_name'] ?? ''),
                    'last_name' => (string) ($u['last_name'] ?? ''),
                    'enabled' => (int) ($u['account_enabled'] ?? 1),
                    'license' => (string) ($u['license_number'] ?? ''),
                ]),
            ];
        }

        foreach ($legacyPatients as $p) {
            $id = (string) ($p['id'] ?? '');
            $map["users_patient:{$id}"] = [
                'v2_table' => 'patients',
                'checksum' => $hashSpec([
                    't' => 'pat',
                    'id' => $id,
                    'full_name' => (string) ($p['full_name'] ?? ''),
                    'first_name' => (string) ($p['first_name'] ?? ''),
                    'middle_name' => (string) ($p['middle_name'] ?? ''),
                    'last_name' => (string) ($p['last_name'] ?? ''),
                    'suffix' => (string) ($p['suffix'] ?? ''),
                    'email' => strtolower(trim((string) ($p['email'] ?? ''))),
                    'phone' => trim((string) ($p['phone'] ?? '')),
                    'birthday' => (string) ($p['birthday'] ?? ''),
                    'gender' => (string) ($p['gender'] ?? ''),
                    'address' => (string) ($p['address'] ?? ''),
                    'is_walk_in' => (int) ($p['is_walk_in'] ?? 0),
                ]),
            ];
        }

        foreach ($validAssignments as $a) {
            $id = (string) ($a['assignment_id'] ?? '');
            $map["patient_assignments:{$id}"] = [
                'v2_table' => 'patient_doctor_assignments',
                'checksum' => $hashSpec([
                    't' => 'pa',
                    'id' => $id,
                    'patient_id' => (string) ($a['patient_id'] ?? ''),
                    'doctor_id' => (string) ($a['doctor_id'] ?? ''),
                    'is_active' => (int) ($a['is_active'] ?? 0),
                    'transfer_type' => (string) ($a['transfer_type'] ?? ''),
                    'assigned_at' => (string) ($a['assigned_at'] ?? ''),
                ]),
            ];
        }

        foreach ($validReleaseLogs as $r) {
            $id = (string) ($r['release_id'] ?? '');
            $map["patient_release_logs:{$id}"] = [
                'v2_table' => 'patient_release_logs',
                'checksum' => $hashSpec([
                    't' => 'prl',
                    'id' => $id,
                    'patient_id' => (string) ($r['patient_id'] ?? ''),
                    'from_doctor_id' => (string) ($r['from_doctor_id'] ?? ''),
                    'released_at' => (string) ($r['released_at'] ?? ''),
                    'reason' => (string) ($r['reason'] ?? ''),
                ]),
            ];
        }

        foreach ($validAppointments as $appt) {
            $id = (string) ($appt['appointment_id'] ?? '');
            $map["appointments:{$id}"] = [
                'v2_table' => 'appointments',
                'checksum' => $hashSpec([
                    't' => 'appt',
                    'id' => $id,
                    'patient_id' => (string) ($appt['patient_id'] ?? ''),
                    'doctor_id' => (string) ($appt['doctor_id'] ?? ''),
                    'appointment_date' => (string) ($appt['appointment_date'] ?? ''),
                    'scheduling_type' => (string) ($appt['scheduling_type'] ?? ''),
                    'status' => strtolower((string) ($appt['status'] ?? '')),
                    'purpose' => (string) ($appt['purpose'] ?? ''),
                ]),
            ];
        }

        foreach ($validQueueTickets as $qt) {
            $id = (string) ($qt['queue_id'] ?? '');
            $map["queue_tickets:{$id}"] = [
                'v2_table' => 'queue_tickets',
                'checksum' => $hashSpec([
                    't' => 'qt',
                    'id' => $id,
                    'patient_id' => (string) ($qt['patient_id'] ?? ''),
                    'doctor_id' => (string) ($qt['doctor_id'] ?? ''),
                    'queue_date' => (string) ($qt['queue_date'] ?? ''),
                    'queue_code' => (string) ($qt['queue_code'] ?? ''),
                    'status' => strtolower(trim((string) ($qt['status'] ?? ''))),
                    'queue_type' => (string) ($qt['queue_type'] ?? ''),
                ]),
            ];
        }

        foreach ($validVisits as $v) {
            $id = (string) ($v['visit_id'] ?? '');
            $map["patient_visits:{$id}"] = [
                'v2_table' => 'patient_visits',
                'checksum' => $hashSpec([
                    't' => 'visit',
                    'id' => $id,
                    'patient_id' => (string) ($v['patient_id'] ?? ''),
                    'doctor_id' => (string) ($v['doctor_id'] ?? ''),
                    'status' => strtolower((string) ($v['status'] ?? 'completed')),
                    'chief_complaint' => (string) ($v['chief_complaint'] ?? ''),
                    'findings' => (string) ($v['findings'] ?? ''),
                    'treatment_notes' => (string) ($v['treatment_notes'] ?? ''),
                    'clinical_summary' => (string) ($v['clinical_summary'] ?? ''),
                ]),
            ];
        }

        foreach ($medicalRecordsByVisitId as $visitId => $mrs) {
            foreach ($mrs as $mr) {
                $id = (string) ($mr['record_id'] ?? '');
                $map["medical_records:{$id}"] = [
                    'v2_table' => 'clinical_notes',
                    'checksum' => $hashSpec([
                        't' => 'mr',
                        'mode' => 'linked',
                        'id' => $id,
                        'visit_id' => (string) $visitId,
                        'patient_id' => (string) ($mr['patient_id'] ?? ''),
                        'diagnosis' => (string) ($mr['diagnosis'] ?? ''),
                        'treatment' => (string) ($mr['treatment'] ?? ''),
                    ]),
                ];
            }
        }

        foreach ($standaloneMedicalRecords as $mr) {
            $id = (string) ($mr['record_id'] ?? '');
            $map["medical_records:{$id}"] = [
                'v2_table' => 'patient_visits',
                'checksum' => $hashSpec([
                    't' => 'mr',
                    'mode' => 'standalone',
                    'id' => $id,
                    'patient_id' => (string) ($mr['patient_id'] ?? ''),
                    'diagnosis' => (string) ($mr['diagnosis'] ?? ''),
                    'treatment' => (string) ($mr['treatment'] ?? ''),
                    'visit_date' => (string) ($mr['visit_date'] ?? ''),
                ]),
            ];
        }

        foreach ($rawVisitLedger as $lIdx => $l) {
            $id = (string) ($l['ledger_id'] ?? $lIdx);
            $map["visit_treatment_ledger:{$id}"] = [
                'v2_table' => 'visit_treatment_ledgers',
                'checksum' => $hashSpec([
                    't' => 'vtl',
                    'id' => $id,
                    'visit_id' => (string) ($l['visit_id'] ?? ''),
                    'tooth_number' => (string) ($l['tooth_number'] ?? ''),
                    'finding' => (string) ($l['finding'] ?? ''),
                    'fee' => round((float) ($l['fee'] ?? 0), 2),
                    'discount_amount' => round((float) ($l['discount_amount'] ?? 0), 2),
                    'paid_amount' => round((float) ($l['paid_amount'] ?? 0), 2),
                ]),
            ];
        }

        foreach ($validVisitServices as $vs) {
            $id = (string) ($vs['visit_service_id'] ?? '');
            $map["visit_services:{$id}"] = [
                'v2_table' => 'visit_treatment_ledgers',
                'checksum' => $hashSpec([
                    't' => 'vs',
                    'id' => $id,
                    'visit_id' => (string) ($vs['visit_id'] ?? ''),
                    'service_name' => (string) ($vs['service_name_snapshot'] ?? ''),
                    'line_total' => round((float) ($vs['line_total'] ?? $vs['unit_price_snapshot'] ?? 0), 2),
                ]),
            ];
        }

        foreach ($validSessionItems as $bundle) {
            $item = $bundle['item'];
            $session = $bundle['session'];
            $id = (string) ($item['id'] ?? '');
            $map["treatment_session_items:{$id}"] = [
                'v2_table' => 'visit_treatment_ledgers',
                'checksum' => $hashSpec([
                    't' => 'tsi',
                    'id' => $id,
                    'visit_id' => (string) ($session['visit_id'] ?? ''),
                    'tooth_number' => (string) ($item['tooth_number'] ?? ''),
                    'procedure_name' => (string) ($item['procedure_name'] ?? ''),
                    'standard_fee' => round((float) ($item['standard_fee'] ?? 0), 2),
                    'actual_charged_fee' => round((float) ($item['actual_charged_fee'] ?? 0), 2),
                ]),
            ];
        }

        foreach ($rawLedgerEditLogs as $e) {
            $id = (string) ($e['log_id'] ?? '');
            $map["ledger_edit_log:{$id}"] = [
                'v2_table' => 'ledger_edit_logs',
                'checksum' => $hashSpec([
                    't' => 'lel',
                    'id' => $id,
                    'ledger_id' => (string) ($e['ledger_id'] ?? ''),
                    'field_changed' => (string) ($e['field_changed'] ?? ''),
                    'old_value' => (string) ($e['old_value'] ?? ''),
                    'new_value' => (string) ($e['new_value'] ?? ''),
                ]),
            ];
        }

        foreach ($validPlanItems as $tpi) {
            $id = (string) ($tpi['id'] ?? '');
            if ($id === '') {
                continue;
            }
            $map["treatment_plan_items:{$id}"] = [
                'v2_table' => 'treatment_plan_items',
                'checksum' => $hashSpec([
                    't' => 'tpi',
                    'id' => $id,
                    'patient_id' => (string) ($tpi['patient_id'] ?? ''),
                    'procedure_name' => (string) ($tpi['procedure_name'] ?? $tpi['treatment'] ?? ''),
                    'status' => strtolower(trim((string) ($tpi['status'] ?? ''))),
                    'standard_fee' => round((float) ($tpi['standard_fee'] ?? $tpi['fee'] ?? 0), 2),
                    'paid' => round((float) ($tpi['paid'] ?? 0), 2),
                ]),
            ];
        }

        foreach ($candidateOdontogramRows as $oRow) {
            $srcTable = $oRow['source_table'] . '_tooth';
            $id = (string) $oRow['source_id'];
            $map["{$srcTable}:{$id}"] = [
                'v2_table' => 'patient_tooth_records',
                'checksum' => $hashSpec([
                    't' => 'tooth',
                    'src' => $srcTable,
                    'id' => $id,
                    'visit_id' => (string) $oRow['visit_id'],
                    'tooth' => (int) $oRow['tooth_number'],
                    'procedure' => (string) $oRow['procedure_name'],
                ]),
            ];
        }

        foreach ($verifiedAttachments as $attBundle) {
            $att = $attBundle['row'];
            $id = (string) ($att['attachment_id'] ?? '');
            $map["visit_attachments:{$id}"] = [
                'v2_table' => 'visit_attachments',
                'checksum' => (string) $attBundle['sha256'],
            ];
        }

        foreach ($rawClinicPackages as $pkg) {
            $id = (string) ($pkg['id'] ?? '');
            $map["clinic_packages:{$id}"] = [
                'v2_table' => 'clinic_packages',
                'checksum' => $hashSpec([
                    't' => 'pkg',
                    'id' => $id,
                    'name' => trim((string) ($pkg['package_name'] ?? '')),
                    'payment_type' => (string) ($pkg['payment_type'] ?? 'Installment'),
                    'discount_percent' => round((float) ($pkg['discount_percent'] ?? 0), 2),
                    'contract_amount' => round((float) ($pkg['contract_amount'] ?? 0), 2),
                    'status' => strtoupper((string) ($pkg['status'] ?? 'ACTIVE')),
                ]),
            ];
        }

        foreach ($validPatientPackages as $ppkg) {
            $id = (string) ($ppkg['id'] ?? '');
            $map["patient_packages:{$id}"] = [
                'v2_table' => 'patient_packages',
                'checksum' => $hashSpec([
                    't' => 'ppkg',
                    'id' => $id,
                    'patient_id' => (string) ($ppkg['patient_id'] ?? ''),
                    'package_id' => (string) ($ppkg['package_id'] ?? ''),
                    'contract_amount' => round((float) ($ppkg['contract_amount'] ?? 0), 2),
                    'remaining_balance' => round((float) ($ppkg['remaining_balance'] ?? 0), 2),
                    'status' => strtoupper((string) ($ppkg['status'] ?? 'ACTIVE')),
                ]),
            ];
        }

        foreach ($validInvoices as $invBundle) {
            $inv = $invBundle['row'];
            $id = (string) ($inv['invoice_id'] ?? '');
            $map["invoices:{$id}"] = [
                'v2_table' => 'invoices',
                'checksum' => $hashSpec([
                    't' => 'inv',
                    'id' => $id,
                    'invoice_number' => trim((string) ($inv['invoice_number'] ?? '')),
                    'patient_id' => (string) ($inv['patient_id'] ?? ''),
                    'invoice_status' => strtolower((string) ($inv['invoice_status'] ?? 'ready')),
                    'payment_status' => strtolower((string) ($inv['payment_status'] ?? 'unpaid')),
                    'subtotal' => round((float) ($inv['subtotal'] ?? $inv['total'] ?? 0), 2),
                    'total' => round((float) ($inv['total'] ?? 0), 2),
                ]),
            ];
        }

        foreach ($validInvoiceItems as $ii) {
            $id = (string) ($ii['invoice_item_id'] ?? '');
            $map["invoice_items:{$id}"] = [
                'v2_table' => 'invoice_items',
                'checksum' => $hashSpec([
                    't' => 'ii',
                    'id' => $id,
                    'invoice_id' => (string) ($ii['invoice_id'] ?? ''),
                    'service_name' => (string) ($ii['service_name_snapshot'] ?? ''),
                    'quantity' => max(1, (int) ($ii['quantity'] ?? 1)),
                    'line_total' => round((float) ($ii['line_total'] ?? 0), 2),
                ]),
            ];
        }

        foreach ($validPaymentTransactions as $pt) {
            $id = (string) ($pt['transaction_id'] ?? '');
            $map["payment_transactions:{$id}"] = [
                'v2_table' => 'payment_transactions',
                'checksum' => $hashSpec([
                    't' => 'pt',
                    'id' => $id,
                    'invoice_id' => (string) ($pt['invoice_id'] ?? ''),
                    'action' => strtolower((string) ($pt['action'] ?? 'payment')),
                    'amount' => round((float) ($pt['amount'] ?? 0), 2),
                    'new_payment_status' => (string) ($pt['new_payment_status'] ?? ''),
                ]),
            ];
        }

        foreach ($validPackagePayments as $pp) {
            $id = (string) ($pp['id'] ?? '');
            $map["package_payments:{$id}"] = [
                'v2_table' => 'package_payments',
                'checksum' => $hashSpec([
                    't' => 'pp',
                    'id' => $id,
                    'patient_package_id' => (string) ($pp['patient_package_id'] ?? ''),
                    'amount_paid' => round((float) ($pp['amount_paid'] ?? 0), 2),
                    'status' => (string) ($pp['status'] ?? 'completed'),
                ]),
            ];
        }

        foreach ($validFollowUps as $f) {
            $id = (string) ($f['invitation_id'] ?? '');
            $map["patient_availability_invitations:{$id}"] = [
                'v2_table' => 'clinical_follow_ups',
                'checksum' => $hashSpec([
                    't' => 'fup',
                    'id' => $id,
                    'patient_id' => (string) ($f['patient_id'] ?? ''),
                    'status' => strtolower((string) ($f['status'] ?? 'pending')),
                    'patient_notes' => (string) ($f['patient_notes'] ?? ''),
                ]),
            ];
        }

        foreach ($validDoctorSchedules as $ds) {
            $id = (string) $ds['doctor_id'];
            $map["doctor_availability_settings:{$id}"] = [
                'v2_table' => 'dentist_schedules',
                'checksum' => $hashSpec([
                    't' => 'sched',
                    'id' => $id,
                    'settings' => $ds['settings'],
                    'weekly' => $ds['weekly'],
                ]),
            ];
        }

        foreach ($validQueueCounters as $qtc) {
            $docId = (string) ($qtc['doctor_id'] ?? '');
            $qDate = (string) $this->parseDate($qtc['queue_date'] ?? null);
            $id = "{$docId}:{$qDate}";
            $map["queue_ticket_counters:{$id}"] = [
                'v2_table' => 'queue_ticket_counters',
                'checksum' => $hashSpec([
                    't' => 'qtc',
                    'id' => $id,
                    'last_number' => (int) ($qtc['last_number'] ?? 0),
                ]),
            ];
        }

        foreach ($validUserPreferences as $up) {
            $id = (string) ($up['id'] ?? ($up['user_id'] . ':' . $up['pref_key']));
            $map["user_preferences:{$id}"] = [
                'v2_table' => 'tenants',
                'checksum' => $hashSpec([
                    't' => 'upref',
                    'id' => $id,
                    'user_id' => (string) ($up['user_id'] ?? ''),
                    'pref_key' => (string) ($up['pref_key'] ?? ''),
                    'pref_value' => (string) ($up['pref_value'] ?? ''),
                ]),
            ];
        }

        foreach ($validAuditLogs as $al) {
            $id = (string) ($al['log_id'] ?? '');
            $map["audit_logs:{$id}"] = [
                'v2_table' => 'security_audit_events',
                'checksum' => $hashSpec([
                    't' => 'audit',
                    'id' => $id,
                    'users_id' => (string) ($al['users_id'] ?? ''),
                    'action' => (string) ($al['action'] ?? ''),
                    'timestamp' => (string) ($al['timestamp'] ?? ''),
                ]),
            ];
        }

        return $map;
    }

    /**
     * @param  array<string, mixed>|null  $metadata
     */
    private function recordCrosswalk(
        int $tenantId,
        int $branchId,
        string $batchId,
        string $sourceTable,
        string $sourceId,
        string $v2Table,
        int $v2Id,
        ?string $checksum,
        ?array $metadata,
        int &$createdCounter
    ): LegacyIdCrosswalk {
        $existing = $this->findCrosswalk($tenantId, $sourceTable, $sourceId);
        if ($existing) {
            $checksumMismatch = ! empty($existing->source_checksum)
                && $checksum !== null
                && ! hash_equals((string) $existing->source_checksum, $checksum);
            $tableMismatch = $existing->v2_table !== $v2Table;
            if ($checksumMismatch || $tableMismatch) {
                throw new RuntimeException(sprintf(
                    'CROSSWALK_SOURCE_CONFLICT: %s#%s changed since batch %s (stored=%s/%s vs incoming=%s/%s).',
                    $sourceTable,
                    $sourceId,
                    $existing->migration_batch,
                    $existing->v2_table,
                    substr((string) $existing->source_checksum, 0, 12),
                    $v2Table,
                    substr((string) $checksum, 0, 12)
                ));
            }

            $existing->update([
                'v2_table' => $v2Table,
                'v2_id' => $v2Id,
                'source_checksum' => $checksum,
                'metadata' => array_merge($existing->metadata ?? [], $metadata ?? []),
            ]);

            return $existing;
        }

        $createdCounter++;

        return LegacyIdCrosswalk::withoutGlobalScopes()->create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'migration_batch' => $batchId,
            'source_system' => self::SOURCE_SYSTEM,
            'source_table' => $sourceTable,
            'source_id' => $sourceId,
            'v2_table' => $v2Table,
            'v2_id' => $v2Id,
            'source_checksum' => $checksum,
            'metadata' => $metadata,
            'migrated_at' => now(),
        ]);
    }

    private function isValidFdiTooth(string $rawTooth): bool
    {
        if (! ctype_digit($rawTooth)) {
            return false;
        }

        return in_array((int) $rawTooth, self::VALID_FDI_TEETH, true);
    }

    /**
     * Resolve a legacy tooth token into FDI where unambiguous, or mark uncertain so clinical meaning is never altered.
     *
     * @return array{status: string, fdi_tooth: ?int, original: string}
     */
    public function resolveToothToken(string $rawTooth): array
    {
        $trimmed = trim($rawTooth);
        if ($trimmed === '') {
            return ['status' => 'uncertain', 'fdi_tooth' => null, 'original' => $rawTooth];
        }

        if ($this->isValidFdiTooth($trimmed)) {
            return ['status' => 'fdi', 'fdi_tooth' => (int) $trimmed, 'original' => $rawTooth];
        }

        // Unambiguous Universal permanent numbers (cannot collide with valid FDI or single-digit Palmer 1-8)
        if (ctype_digit($trimmed)) {
            $num = (int) $trimmed;
            if (in_array($num, [9, 10, 19, 20, 29, 30], true) && isset(self::UNIVERSAL_PERMANENT_TO_FDI[$num])) {
                return ['status' => 'converted_universal', 'fdi_tooth' => self::UNIVERSAL_PERMANENT_TO_FDI[$num], 'original' => $rawTooth];
            }

            return ['status' => 'uncertain', 'fdi_tooth' => null, 'original' => $rawTooth];
        }

        // Explicit prefixed Universal permanent token (e.g. U2, #U3, UNIV 19, UNIVERSAL-30)
        if (preg_match('/^(?:#?\s*u(?:niv(?:ersal)?)?[\s#-:]*)(\d{1,2})$/i', $trimmed, $m) === 1) {
            $num = (int) $m[1];
            if (isset(self::UNIVERSAL_PERMANENT_TO_FDI[$num])) {
                return ['status' => 'converted_universal', 'fdi_tooth' => self::UNIVERSAL_PERMANENT_TO_FDI[$num], 'original' => $rawTooth];
            }
        }

        // Unambiguous Universal primary deciduous letters (A-T)
        $upper = strtoupper($trimmed);
        if (strlen($upper) === 1 && isset(self::UNIVERSAL_PRIMARY_TO_FDI[$upper])) {
            return ['status' => 'converted_universal', 'fdi_tooth' => self::UNIVERSAL_PRIMARY_TO_FDI[$upper], 'original' => $rawTooth];
        }

        return ['status' => 'uncertain', 'fdi_tooth' => null, 'original' => $rawTooth];
    }

    /**
     * Enforce restrictive but web-worker-readable private storage permissions (0750 dirs / 0640 files, never world-readable).
     */
    private function ensurePrivateStoragePermissions(string $relPath): void
    {
        $disk = Storage::disk('local');
        $root = rtrim($disk->path(''), '/\\');
        $fullPath = $disk->path($relPath);

        $ownerUid = is_dir($root) ? @fileowner($root) : false;
        $ownerGid = is_dir($root) ? @filegroup($root) : false;
        if (($ownerUid === false || $ownerUid === 0) && function_exists('posix_getpwnam')) {
            $www = @posix_getpwnam('www-data');
            if (is_array($www)) {
                $ownerUid = $www['uid'];
                $ownerGid = $www['gid'];
            }
        }

        $canChown = function_exists('posix_geteuid') && posix_geteuid() === 0 && is_int($ownerUid) && is_int($ownerGid);

        $dirRel = trim(dirname(str_replace('\\', '/', $relPath)), './');
        if ($dirRel !== '') {
            $acc = $root;
            foreach (explode('/', $dirRel) as $segment) {
                if ($segment === '') {
                    continue;
                }
                $acc .= '/' . $segment;
                if (is_dir($acc)) {
                    @chmod($acc, 0750);
                    if ($canChown) {
                        @chown($acc, $ownerUid);
                        @chgrp($acc, $ownerGid);
                    }
                }
            }
        }

        if (is_file($fullPath)) {
            @chmod($fullPath, 0640);
            if ($canChown) {
                @chown($fullPath, $ownerUid);
                @chgrp($fullPath, $ownerGid);
            }
        }

        if (! is_readable($fullPath)) {
            throw new RuntimeException("POST_COPY_PERMISSION_ERROR: Attachment file is not readable at '{$relPath}'.");
        }
    }

    private function resolveAttachmentSourcePath(?string $attachmentsRoot, string $legacyRelPath): ?string
    {
        if ($attachmentsRoot === null || trim($attachmentsRoot) === '' || trim($legacyRelPath) === '') {
            return null;
        }

        // Prevent directory traversal attacks from untrusted dump paths
        $normalizedRel = str_replace('\\', '/', trim($legacyRelPath));
        $normalizedRel = ltrim($normalizedRel, '/');
        if (str_contains($normalizedRel, '..')) {
            return null;
        }

        $root = rtrim($attachmentsRoot, '/\\');
        $candidates = [
            $root . '/' . $normalizedRel,
        ];

        // If $attachmentsRoot points directly to .../private or .../visit_attachments, strip known prefixes cleanly
        if (str_starts_with($normalizedRel, 'private/')) {
            $withoutPrivate = substr($normalizedRel, strlen('private/'));
            $candidates[] = $root . '/' . $withoutPrivate;
            if (str_starts_with($withoutPrivate, 'visit_attachments/')) {
                $candidates[] = $root . '/' . substr($withoutPrivate, strlen('visit_attachments/'));
            }
        } elseif (str_starts_with($normalizedRel, 'visit_attachments/')) {
            $candidates[] = $root . '/' . substr($normalizedRel, strlen('visit_attachments/'));
        }

        foreach ($candidates as $candidate) {
            if (is_file($candidate) && is_readable($candidate)) {
                return $candidate;
            }
        }

        return null;
    }

    private function sanitizeAttachmentBasename(string $filename): string
    {
        $base = basename(str_replace('\\', '/', trim($filename)));
        $safe = preg_replace('/[^A-Za-z0-9._-]/', '_', $base) ?: 'legacy_attachment.bin';

        return substr($safe, 0, 180);
    }

    private function inferMimeType(string $path, string $filename): string
    {
        $ext = strtolower(pathinfo($filename, PATHINFO_EXTENSION));

        return match ($ext) {
            'jpg', 'jpeg' => 'image/jpeg',
            'png' => 'image/png',
            'webp' => 'image/webp',
            'gif' => 'image/gif',
            'pdf' => 'application/pdf',
            default => function_exists('mime_content_type') ? ((string) (mime_content_type($path) ?: 'application/octet-stream')) : 'application/octet-stream',
        };
    }

    /**
     * @param  array<string, mixed>  $row
     * @return array{first_name: string, middle_name: ?string, last_name: string, suffix: ?string}
     */
    private function resolveSplitNames(array $row, string $fallbackFirst, string $fallbackLast): array
    {
        $first = trim((string) ($row['first_name'] ?? ''));
        $middle = trim((string) ($row['middle_name'] ?? ''));
        $last = trim((string) ($row['last_name'] ?? ''));
        $suffix = trim((string) ($row['suffix'] ?? ''));

        if ($first === '' || $last === '') {
            $full = trim((string) ($row['full_name'] ?? ''));
            if ($full !== '') {
                $parts = preg_split('/\s+/', $full) ?: [];
                if ($first === '' && count($parts) >= 1) {
                    $first = $parts[0];
                }
                if ($last === '' && count($parts) >= 2) {
                    $last = (string) end($parts);
                }
            }
        }

        return [
            'first_name' => Str::limit($first !== '' ? $first : $fallbackFirst, 100, ''),
            'middle_name' => $middle !== '' ? Str::limit($middle, 100, '') : null,
            'last_name' => Str::limit($last !== '' ? $last : $fallbackLast, 100, ''),
            'suffix' => $suffix !== '' ? Str::limit($suffix, 30, '') : null,
        ];
    }

    /**
     * @return array{ciphertext: ?string, hmac: ?string}
     */
    private function encryptPatientPhone(string $rawPhone): array
    {
        $trimmed = trim($rawPhone);
        if ($trimmed === '') {
            return ['ciphertext' => null, 'hmac' => null];
        }

        try {
            $enc = $this->cryptoService->encryptPhone($trimmed);

            return ['ciphertext' => $enc['ciphertext'], 'hmac' => $enc['hmac']];
        } catch (InvalidArgumentException) {
            return [
                'ciphertext' => $this->envelopeCrypto->encryptEnvelope($trimmed, 'PATIENT_PHONE_ENC_KEY_V1'),
                'hmac' => $this->envelopeCrypto->computeLookupHmac($trimmed, 'PATIENT_PHONE_LOOKUP_KEY_V1'),
            ];
        }
    }

    /**
     * @return array{ciphertext: ?string, hmac: ?string}
     */
    private function encryptUserPhone(string $rawPhone): array
    {
        $trimmed = trim($rawPhone);
        if ($trimmed === '') {
            return ['ciphertext' => null, 'hmac' => null];
        }

        return [
            'ciphertext' => $this->envelopeCrypto->encryptEnvelope($trimmed, 'PHONE_ENC_KEY_V1'),
            'hmac' => $this->envelopeCrypto->computeLookupHmac($trimmed, 'PHONE_LOOKUP_KEY_V1'),
        ];
    }

    public function parseDate(mixed $raw): ?string
    {
        if ($raw === null) {
            return null;
        }
        $str = trim((string) $raw);
        if ($str === '' || str_starts_with($str, '0000-00-00')) {
            return null;
        }
        try {
            return Carbon::parse($str)->toDateString();
        } catch (Throwable) {
            return null;
        }
    }

    public function parseDateTime(mixed $raw): ?Carbon
    {
        if ($raw === null) {
            return null;
        }
        $str = trim((string) $raw);
        if ($str === '' || str_starts_with($str, '0000-00-00')) {
            return null;
        }
        try {
            return Carbon::parse($str);
        } catch (Throwable) {
            return null;
        }
    }

    private function normalizeGender(mixed $raw): ?string
    {
        if ($raw === null) {
            return null;
        }
        $g = strtolower(trim((string) $raw));

        return match ($g) {
            'male', 'm' => 'male',
            'female', 'f' => 'female',
            'other' => 'other',
            'prefer_not_to_say' => 'prefer_not_to_say',
            default => null,
        };
    }

    /**
     * @param  array<int, array<string, mixed>>  $anomalies
     * @return array<string, int>
     */
    private function summarizeAnomalies(array $anomalies): array
    {
        $summary = [];
        foreach ($anomalies as $a) {
            $code = (string) ($a['code'] ?? 'UNKNOWN');
            $summary[$code] = ($summary[$code] ?? 0) + 1;
        }
        ksort($summary);

        return $summary;
    }

    /**
     * @param  array<int, string>  $conflicts
     * @param  array<string, float>  $financials
     */
    private function isReconciled(array $conflicts, array $financials): bool
    {
        return empty($conflicts)
            && abs($financials['source_total_fees'] - $financials['migrated_total_fees']) < 0.01
            && abs($financials['source_total_paid'] - $financials['migrated_total_paid']) < 0.01
            && abs($financials['source_total_balance'] - $financials['migrated_total_balance']) < 0.01
            && abs($financials['source_payment_transactions_total'] - $financials['migrated_payment_transactions_total']) < 0.01
            && abs($financials['source_package_contracts_total'] - $financials['migrated_package_contracts_total']) < 0.01
            && abs($financials['source_package_remaining_total'] - $financials['migrated_package_remaining_total']) < 0.01
            && abs($financials['source_package_payments_total'] - $financials['migrated_package_payments_total']) < 0.01;
    }
}
