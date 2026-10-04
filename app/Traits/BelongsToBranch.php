<?php

namespace App\Traits;

use App\Context\BranchContext;
use App\Models\Branch;
use App\Scopes\BranchScope;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use RuntimeException;

trait BelongsToBranch
{
    public static function bootBelongsToBranch(): void
    {
        static::addGlobalScope(new BranchScope);

        static::creating(function ($model) {
            $branchContext = BranchContext::current();

            if ($branchContext === null) {
                return;
            }

            if (empty($model->branch_id)) {
                $model->branch_id = $branchContext->getBranchId();
            } elseif (! $branchContext->isOrgAdminBypass() && (int) $model->branch_id !== (int) $branchContext->getBranchId()) {
                throw new RuntimeException(
                    "Cross-branch assignment detected: cannot assign branch_id {$model->branch_id} when active branch context is {$branchContext->getBranchId()}."
                );
            }
        });
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }
}
