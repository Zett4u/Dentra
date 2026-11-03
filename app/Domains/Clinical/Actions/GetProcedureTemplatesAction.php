<?php

namespace App\Domains\Clinical\Actions;

use App\Models\ProcedureTemplate;
use Illuminate\Support\Collection;

class GetProcedureTemplatesAction
{
    /**
     * Retrieve procedure templates matching keyword/prefix for autocomplete or catalog picker.
     * Legacy Parity: Returns global clinic templates (doctor_id IS NULL) + doctor's personal templates.
     * Multi-Tenant Invariant: Strictly scoped to tenant_id.
     *
     * @param int $tenantId
     * @param int|null $doctorId
     * @param string|null $query
     * @param int|null $branchId
     * @return array
     */
    public function execute(int $tenantId, ?int $doctorId = null, ?string $query = null, ?int $branchId = null): array
    {
        $q = ProcedureTemplate::where('tenant_id', $tenantId)
            ->where('is_active', true)
            ->where(function ($sub) use ($doctorId) {
                $sub->whereNull('doctor_id');
                if ($doctorId) {
                    $sub->orWhere('doctor_id', $doctorId);
                }
            });

        if ($branchId) {
            $q->where(function ($sub) use ($branchId) {
                $sub->whereNull('branch_id')->orWhere('branch_id', $branchId);
            });
        }

        if ($query !== null && trim($query) !== '') {
            $clean = ltrim(trim($query), ':');
            if ($clean !== '') {
                $q->where(function ($sub) use ($clean) {
                    $sub->where('trigger_keyword', 'like', "{$clean}%")
                        ->orWhere('finding_text', 'like', "%{$clean}%");
                });
            }
        }

        if ($doctorId) {
            $q->orderByRaw('CASE WHEN doctor_id = ? THEN 0 ELSE 1 END ASC', [$doctorId]);
        }
        $q->orderBy('sort_order', 'asc')->orderBy('trigger_keyword', 'asc');

        /** @var Collection<int, ProcedureTemplate> $templates */
        $templates = $q->limit(25)->get();

        return $templates->map(function (ProcedureTemplate $tpl) use ($doctorId) {
            return [
                'id' => (int) $tpl->id,
                'keyword' => $tpl->trigger_keyword,
                'finding_text' => $tpl->finding_text,
                'default_fee' => $tpl->default_fee !== null ? (float) $tpl->default_fee : null,
                'clinical_summary' => $tpl->clinical_summary,
                'tooth_number_hint' => $tpl->tooth_number_hint,
                'is_personal' => $doctorId && $tpl->doctor_id === $doctorId,
            ];
        })->values()->all();
    }
}

