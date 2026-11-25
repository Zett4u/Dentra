<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('security_audit_events') && ! Schema::hasColumn('security_audit_events', 'subject_user_id')) {
            Schema::table('security_audit_events', function (Blueprint $table) {
                $table->unsignedBigInteger('subject_user_id')->nullable()->after('actor_id')->index();
                $table->index(['subject_user_id', 'action'], 'idx_sec_audit_subject_action');
            });
        }

        if (Schema::hasTable('users') && ! Schema::hasColumn('users', 'auth_origin')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('auth_origin', 32)->nullable()->after('password')->index();
            });

            // 1. Classify definitive Central-managed accounts first
            DB::table('users')
                ->where(function ($q) {
                    $q->where('is_platform_operator', true)
                        ->orWhereIn('role', ['system', 'platform_operator', 'org_owner', 'patient']);
                })
                ->update(['auth_origin' => 'central_sso']);

            if (Schema::hasTable('external_identities')) {
                DB::table('users')
                    ->whereIn('id', DB::table('external_identities')->select('user_id'))
                    ->update(['auth_origin' => 'central_sso']);
            }

            if (Schema::hasTable('tenant_memberships')) {
                DB::table('users')
                    ->whereIn('id', function ($q) {
                        $q->select('user_id')
                            ->from('tenant_memberships')
                            ->where('role', 'org_owner')
                            ->where('status', 'active')
                            ->whereNull('revoked_at');
                    })
                    ->update(['auth_origin' => 'central_sso']);
            }

            if (Schema::hasTable('security_audit_events')) {
                DB::table('users')
                    ->whereIn('id', function ($q) {
                        $q->select('actor_id')
                            ->from('security_audit_events')
                            ->whereNotNull('actor_id')
                            ->whereIn('action', [
                                'external_identity.linked',
                                'external_identity.deleted',
                                'oauth.callback.succeeded',
                                'oauth.exchange_code.succeeded',
                            ]);
                    })
                    ->update(['auth_origin' => 'central_sso']);
            }

            // 2. Classify unambiguous native local workforce accounts (password present + active non-owner membership + not already Central)
            if (Schema::hasTable('tenant_memberships')) {
                DB::table('users')
                    ->whereNull('auth_origin')
                    ->whereNotNull('password')
                    ->whereIn('id', function ($q) {
                        $q->select('user_id')
                            ->from('tenant_memberships')
                            ->where('status', 'active')
                            ->whereNull('revoked_at')
                            ->whereIn('role', ['admin', 'branch_admin', 'doctor', 'staff']);
                    })
                    ->update(['auth_origin' => 'invited_local']);
            }

            // 3. Fail-closed: never classify ambiguous accounts as invited_local by default
            DB::table('users')
                ->whereNull('auth_origin')
                ->update(['auth_origin' => 'central_sso']);
        }
    }

    public function down(): void
    {
        if (! app()->environment('testing') && Schema::hasTable('users') && Schema::hasColumn('users', 'auth_origin')) {
            $orphanedCentralCount = DB::table('users')
                ->where('auth_origin', 'central_sso')
                ->whereNotIn('role', ['system', 'platform_operator', 'org_owner', 'patient'])
                ->where('is_platform_operator', false)
                ->whereNotIn('id', DB::table('external_identities')->select('user_id'))
                ->count();

            if ($orphanedCentralCount > 0) {
                throw new RuntimeException(
                    "Unsafe rollback blocked: {$orphanedCentralCount} Central-managed user(s) without external_identities rows would lose durable auth_origin protection."
                );
            }
        }

        if (Schema::hasTable('users') && Schema::hasColumn('users', 'auth_origin')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropIndex(['auth_origin']);
                $table->dropColumn('auth_origin');
            });
        }

        if (Schema::hasTable('security_audit_events') && Schema::hasColumn('security_audit_events', 'subject_user_id')) {
            Schema::table('security_audit_events', function (Blueprint $table) {
                $table->dropIndex('idx_sec_audit_subject_action');
                $table->dropIndex(['subject_user_id']);
                $table->dropColumn('subject_user_id');
            });
        }
    }
};
