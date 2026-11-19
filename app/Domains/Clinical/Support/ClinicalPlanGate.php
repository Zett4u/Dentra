<?php

namespace App\Domains\Clinical\Support;

use App\Domains\Subscription\Contracts\EffectiveAccess;
use Illuminate\Http\Exceptions\HttpResponseException;

final class ClinicalPlanGate
{
    /**
     * Enforce Pro EMR plan entitlement (blocks clinic-starter / missing emr feature on both reads and writes)
     * and optionally enforce operational write mode (blocks read-only expired/suspended subscriptions).
     */
    public static function assertAllowed(EffectiveAccess $access, bool $requireWrite = false): void
    {
        if (strtolower($access->getPlanCode()) === 'clinic-starter' || ! $access->hasFeature('emr')) {
            self::deny(
                'PLAN_UPGRADE_REQUIRED: Clinical workspace and EMR operations require a Pro subscription.',
                'PLAN_UPGRADE_REQUIRED'
            );
        }

        if ($requireWrite && $access->isReadOnly()) {
            self::deny(
                'READ_ONLY_MODE: Clinical record modifications are disabled while the subscription is in read-only mode.',
                'READ_ONLY_MODE'
            );
        }
    }

    private static function deny(string $message, string $errorCode): never
    {
        $req = app()->bound('request') ? request() : null;

        if ($req !== null && ($req->expectsJson() || $req->wantsJson())) {
            throw new HttpResponseException(response()->json([
                'success' => false,
                'error' => $errorCode,
                'message' => $message,
            ], 403));
        }

        abort(403, $message);
    }
}
