<?php

namespace App\Domains\Clinical\Support;

use App\Models\LedgerEditLog;
use App\Models\User;

final class LedgerEditLogPresenter
{
    /**
     * Format a LedgerEditLog model into the canonical Contract 2.1 payload shape.
     *
     * @return array{
     *     id: int,
     *     visit_id: ?int,
     *     ledger_id: ?int,
     *     occurred_at: string,
     *     action: string,
     *     field_changed: string,
     *     change_summary: string,
     *     edit_reason: ?string,
     *     recorded_by: string
     * }
     */
    public static function format(LedgerEditLog $log, bool $canReadClinical = true): array
    {
        $fieldChanged = (string) ($log->field_changed ?: 'updated');
        $action = match ($fieldChanged) {
            'procedure_added' => 'PROCEDURE ADDED',
            'procedure_updated', 'ledger_rows_upsert' => 'PROCEDURE UPDATED',
            'procedure_deleted' => 'PROCEDURE REMOVED',
            'paid_amount' => 'PAYMENT RECORDED',
            'rows_replaced' => 'ROWS REPLACED',
            default => strtoupper(str_replace('_', ' ', $fieldChanged)),
        };

        $isFinancialField = in_array($fieldChanged, ['paid_amount', 'fee', 'discount_amount'], true);
        $redactClinical = ! $canReadClinical && ! $isFinancialField;

        $decodedNew = $redactClinical ? null : json_decode((string) $log->new_value, true);
        $decodedOld = $redactClinical ? null : json_decode((string) $log->old_value, true);

        if ($fieldChanged === 'paid_amount') {
            $oldFormatted = number_format((float) $log->old_value, 2);
            $newFormatted = number_format((float) $log->new_value, 2);
            $summary = "Payment updated from ₱{$oldFormatted} to ₱{$newFormatted}";
            if ($log->edit_reason) {
                $summary .= " ({$log->edit_reason})";
            }
        } elseif ($redactClinical) {
            $summary = ucfirst(str_replace('_', ' ', $fieldChanged)).' (Clinical details restricted)';
        } elseif ($fieldChanged === 'procedure_deleted' && is_array($decodedOld) && isset($decodedOld['finding'])) {
            $finding = (string) $decodedOld['finding'];
            $tooth = ! empty($decodedOld['tooth_number']) ? " (Tooth {$decodedOld['tooth_number']})" : '';
            $fee = number_format((float) ($decodedOld['fee'] ?? 0), 2);
            $summary = "Removed '{$finding}'{$tooth}: Fee ₱{$fee}";
            if ($log->edit_reason) {
                $summary .= " ({$log->edit_reason})";
            }
        } elseif (is_array($decodedNew) && isset($decodedNew['finding'])) {
            $finding = (string) $decodedNew['finding'];
            $tooth = ! empty($decodedNew['tooth_number']) ? " (Tooth {$decodedNew['tooth_number']})" : '';
            $fee = number_format((float) ($decodedNew['fee'] ?? 0), 2);
            $paid = number_format((float) ($decodedNew['paid_amount'] ?? 0), 2);
            $verb = $fieldChanged === 'procedure_added' ? 'Added' : 'Updated';
            $summary = "{$verb} '{$finding}'{$tooth}: Fee ₱{$fee}, Paid ₱{$paid}";
            if ($log->edit_reason) {
                $summary .= " ({$log->edit_reason})";
            }
        } elseif ($fieldChanged === 'rows_replaced' && is_array($decodedNew)) {
            $summary = 'Updated '.count($decodedNew).' treatment ledger row(s)';
            if ($log->edit_reason) {
                $summary .= " ({$log->edit_reason})";
            }
        } else {
            $summary = ucfirst(str_replace('_', ' ', $fieldChanged)).($log->edit_reason ? " — {$log->edit_reason}" : '');
        }

        $editor = $log->editor;
        $recordedBy = $editor
            ? ($editor->role === 'doctor' ? User::formatDoctorName($editor) : $editor->name)
            : 'Clinician';

        return [
            'id' => (int) $log->id,
            'visit_id' => $log->visit_id ? (int) $log->visit_id : null,
            'ledger_id' => $log->ledger_id ? (int) $log->ledger_id : null,
            'occurred_at' => \App\Support\ClinicTimezone::formatInstant($log->created_at, 'Y-m-d H:i') ?? '',
            'action' => $action,
            'field_changed' => $fieldChanged,
            'change_summary' => $summary,
            'edit_reason' => $redactClinical ? ($log->edit_reason ? '[REDACTED_CLINICAL_PHI]' : null) : $log->edit_reason,
            'recorded_by' => $recordedBy,
        ];
    }
}
