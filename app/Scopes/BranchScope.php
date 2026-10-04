<?php

namespace App\Scopes;

use App\Context\BranchContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Scope;

class BranchScope implements Scope
{
    /**
     * Apply the branch scope to a given Eloquent query builder.
     */
    public function apply(Builder $builder, Model $model): void
    {
        $branchContext = BranchContext::current();

        if ($branchContext === null) {
            return;
        }

        if ($branchContext->isOrgAdminBypass()) {
            return;
        }

        $builder->where($model->getTable().'.branch_id', $branchContext->getBranchId());
    }
}
