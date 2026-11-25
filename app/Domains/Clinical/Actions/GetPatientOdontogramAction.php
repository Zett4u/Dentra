<?php

namespace App\Domains\Clinical\Actions;

use App\Models\PatientToothRecord;
use App\Models\VisitTreatmentLedger;

class GetPatientOdontogramAction
{
    /**
     * Standard FDI 32-Tooth Permanent (Adult) Dentition
     */
    public const TEETH_UPPER_RIGHT = [18, 17, 16, 15, 14, 13, 12, 11];

    public const TEETH_UPPER_LEFT = [21, 22, 23, 24, 25, 26, 27, 28];

    public const TEETH_LOWER_RIGHT = [48, 47, 46, 45, 44, 43, 42, 41];

    public const TEETH_LOWER_LEFT = [31, 32, 33, 34, 35, 36, 37, 38];

    /**
     * Standard FDI 20-Tooth Primary / Deciduous (Pediatric) Dentition
     */
    public const PRIMARY_UPPER_RIGHT = [55, 54, 53, 52, 51];

    public const PRIMARY_UPPER_LEFT = [61, 62, 63, 64, 65];

    public const PRIMARY_LOWER_RIGHT = [85, 84, 83, 82, 81];

    public const PRIMARY_LOWER_LEFT = [71, 72, 73, 74, 75];

    /**
     * Legacy V1 keyword matching rules for inferring tooth status from clinical ledger rows.
     */
    protected array $legacyKeywordRules = [
        'missing' => ['extract', 'cabut', 'removal', 'removed', 'abot', 'bunot'],
        'restored' => ['fill', 'puno', 'resto', 'composite', 'amalgam', 'sealant', 'pasta'],
        'crown' => ['crown', 'cap', 'veneer', 'jacket'],
        'rct' => ['root canal', 'rct', 'pulp', 'endo'],
        'implant' => ['implant'],
        'extraction_indicated' => ['indicated for extraction', 'for ext', 'non-restorable'],
        'caries' => ['caries', 'decay', 'cavity', 'carious'],
    ];

    /**
     * Compile complete 52-tooth (32 permanent + 20 primary/deciduous) odontogram state for a patient.
     */
    public function execute(int $patientId, int $tenantId): array
    {
        $permanentTeethNumbers = array_merge(
            self::TEETH_UPPER_RIGHT,
            self::TEETH_UPPER_LEFT,
            self::TEETH_LOWER_RIGHT,
            self::TEETH_LOWER_LEFT
        );

        $primaryTeethNumbers = array_merge(
            self::PRIMARY_UPPER_RIGHT,
            self::PRIMARY_UPPER_LEFT,
            self::PRIMARY_LOWER_RIGHT,
            self::PRIMARY_LOWER_LEFT
        );

        $allTeethNumbers = array_merge($permanentTeethNumbers, $primaryTeethNumbers);

        $teeth = [];
        foreach ($allTeethNumbers as $num) {
            $quadrant = (int) substr((string) $num, 0, 1);
            $dentitionType = $quadrant >= 5 ? 'primary' : 'permanent';
            $teeth[(string) $num] = [
                'tooth_number' => $num,
                'dentition_type' => $dentitionType,
                'quadrant' => $quadrant,
                'arch' => in_array($quadrant, [1, 2, 5, 6], true) ? 'upper' : 'lower',
                'status' => 'sound',
                'treatment_status' => 'existing', // existing, proposed, in_progress, completed
                'surfaces' => [],
                'surface_conditions' => [
                    'M' => 'sound',
                    'O' => 'sound',
                    'D' => 'sound',
                    'B' => 'sound',
                    'L' => 'sound',
                ],
                'findings' => [],
                'last_date' => null,
                'history' => [],
            ];
        }

        // 1. Ingest treatment ledger rows for historical findings & bi-directional sync (Legacy V1 + V2 parity)
        $ledgers = VisitTreatmentLedger::where('patient_id', $patientId)
            ->where('tenant_id', $tenantId)
            ->where('is_deleted', false)
            ->orderBy('ledger_date', 'asc')
            ->get();

        foreach ($ledgers as $row) {
            if (empty($row->tooth_number)) {
                continue;
            }

            $tokens = preg_split('/[\s,]+/', trim((string) $row->tooth_number));
            foreach ($tokens as $token) {
                $toothKey = preg_replace('/[^0-9]/', '', trim($token));
                if (! $toothKey || ! isset($teeth[$toothKey])) {
                    continue;
                }

                if (! empty($row->finding)) {
                    $teeth[$toothKey]['findings'][] = $row->finding;
                }

                $formattedDate = $row->ledger_date ? $row->ledger_date->format('Y-m-d') : null;
                if ($formattedDate && (! $teeth[$toothKey]['last_date'] || $formattedDate > $teeth[$toothKey]['last_date'])) {
                    $teeth[$toothKey]['last_date'] = $formattedDate;
                }

                // Treatment status mapping from explicit ledger entries
                $rowStatus = strtolower((string) ($row->status ?? 'in_progress'));
                $teeth[$toothKey]['treatment_status'] = match ($rowStatus) {
                    'planned', 'proposed' => 'proposed',
                    'completed', 'locked' => 'completed',
                    default => 'in_progress',
                };

                // Legacy V1 keyword inference (fallback when no explicit PatientToothRecord exists)
                $findingLower = strtolower($row->finding ?? '');
                foreach ($this->legacyKeywordRules as $status => $keywords) {
                    foreach ($keywords as $kw) {
                        if (str_contains($findingLower, $kw)) {
                            $teeth[$toothKey]['status'] = $status;
                            break 2;
                        }
                    }
                }
            }
        }

        // 2. Load explicit patient tooth condition records
        $records = PatientToothRecord::where('patient_id', $patientId)
            ->where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->with(['recordedBy', 'visit'])
            ->orderBy('recorded_at', 'asc')
            ->get();

        foreach ($records as $rec) {
            $toothKey = (string) $rec->tooth_number;
            if (! isset($teeth[$toothKey])) {
                continue;
            }

            // Explicit record supersedes inferred status
            $teeth[$toothKey]['status'] = $rec->condition;
            if (! empty($rec->treatment_status)) {
                $teeth[$toothKey]['treatment_status'] = $rec->treatment_status;
            }

            if ($rec->surface && $rec->surface !== 'whole') {
                $surfaceList = array_filter(explode(',', $rec->surface));
                foreach ($surfaceList as $s) {
                    $sTrimmed = match (strtoupper(trim($s))) {
                        'MESIAL' => 'M',
                        'DISTAL' => 'D',
                        'OCCLUSAL', 'INCISAL', 'I' => 'O',
                        'BUCCAL', 'FACIAL', 'F' => 'B',
                        'LINGUAL', 'PALATAL', 'P' => 'L',
                        default => strtoupper(trim($s)),
                    };
                    if (! in_array($sTrimmed, $teeth[$toothKey]['surfaces'], true)) {
                        $teeth[$toothKey]['surfaces'][] = $sTrimmed;
                    }
                    if (isset($teeth[$toothKey]['surface_conditions'][$sTrimmed])) {
                        $teeth[$toothKey]['surface_conditions'][$sTrimmed] = $rec->condition;
                    }
                }
            } elseif ($rec->condition === 'sound') {
                $teeth[$toothKey]['surfaces'] = [];
                $teeth[$toothKey]['surface_conditions'] = [
                    'M' => 'sound',
                    'O' => 'sound',
                    'D' => 'sound',
                    'B' => 'sound',
                    'L' => 'sound',
                ];
            } else {
                foreach (['M', 'O', 'D', 'B', 'L'] as $surfKey) {
                    $teeth[$toothKey]['surface_conditions'][$surfKey] = $rec->condition;
                }
            }

            $recDate = $rec->recorded_at ? $rec->recorded_at->format('Y-m-d') : null;
            if ($recDate && (! $teeth[$toothKey]['last_date'] || $recDate > $teeth[$toothKey]['last_date'])) {
                $teeth[$toothKey]['last_date'] = $recDate;
            }

            if ($rec->notes && ! in_array($rec->notes, $teeth[$toothKey]['findings'], true)) {
                $teeth[$toothKey]['findings'][] = $rec->notes;
            }

            $teeth[$toothKey]['history'][] = [
                'id' => $rec->id,
                'condition' => $rec->condition,
                'treatment_status' => $rec->treatment_status ?? 'existing',
                'procedure_name' => $rec->procedure_name,
                'surface' => $rec->surface,
                'severity' => $rec->severity,
                'notes' => $rec->notes,
                'recorded_by' => $rec->recordedBy ? $rec->recordedBy->name : 'Staff/Doctor',
                'recorded_at' => $rec->recorded_at?->toIso8601String(),
                'visit_id' => $rec->visit_id,
            ];
        }

        // Deduplicate findings
        foreach ($teeth as $k => $t) {
            $teeth[$k]['findings'] = array_values(array_unique($t['findings']));
        }

        return [
            'teeth' => $teeth,
            'recent_records' => $records->take(20)->values(),
            'quadrants' => [
                'upper_right' => self::TEETH_UPPER_RIGHT,
                'upper_left' => self::TEETH_UPPER_LEFT,
                'lower_right' => self::TEETH_LOWER_RIGHT,
                'lower_left' => self::TEETH_LOWER_LEFT,
                'primary_upper_right' => self::PRIMARY_UPPER_RIGHT,
                'primary_upper_left' => self::PRIMARY_UPPER_LEFT,
                'primary_lower_right' => self::PRIMARY_LOWER_RIGHT,
                'primary_lower_left' => self::PRIMARY_LOWER_LEFT,
            ],
        ];
    }
}
