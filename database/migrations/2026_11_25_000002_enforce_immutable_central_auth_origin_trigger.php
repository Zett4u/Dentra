<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public const TRIGGER_NAME = 'trg_users_immutable_central_auth_origin';

    /**
     * Enforce database-level immutability for users.auth_origin = 'central_sso' on MySQL.
     * Non-MySQL drivers (e.g. SQLite) skip trigger creation and rely on Eloquent hooks only.
     */
    public function up(): void
    {
        if (DB::getDriverName() !== 'mysql') {
            return;
        }

        if (! Schema::hasTable('users') || ! Schema::hasColumn('users', 'auth_origin')) {
            return;
        }

        $trigger = self::TRIGGER_NAME;
        DB::unprepared("DROP TRIGGER IF EXISTS `{$trigger}`");

        DB::unprepared(<<<SQL
CREATE TRIGGER `{$trigger}`
BEFORE UPDATE ON `users`
FOR EACH ROW
BEGIN
    IF OLD.auth_origin = 'central_sso' AND (NEW.auth_origin IS NULL OR NEW.auth_origin <> 'central_sso') THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'CENTRAL_IDENTITY_ORIGIN_IMMUTABLE: users.auth_origin cannot be downgraded from central_sso';
    END IF;
END
SQL);
    }

    /**
     * Remove only the trigger introduced by this migration.
     */
    public function down(): void
    {
        if (DB::getDriverName() !== 'mysql') {
            return;
        }

        $trigger = self::TRIGGER_NAME;
        DB::unprepared("DROP TRIGGER IF EXISTS `{$trigger}`");
    }
};
