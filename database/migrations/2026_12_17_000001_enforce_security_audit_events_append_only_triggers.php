<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        if (! in_array(DB::getDriverName(), ['mysql', 'mariadb'], true)) {
            return;
        }

        DB::unprepared('DROP TRIGGER IF EXISTS trg_security_audit_events_no_update');
        DB::unprepared('DROP TRIGGER IF EXISTS trg_security_audit_events_no_delete');

        DB::unprepared(<<<'SQL'
CREATE TRIGGER trg_security_audit_events_no_update
BEFORE UPDATE ON security_audit_events
FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'AUDIT_IMMUTABLE: security_audit_events rows are append-only and cannot be updated';
END
SQL);

        DB::unprepared(<<<'SQL'
CREATE TRIGGER trg_security_audit_events_no_delete
BEFORE DELETE ON security_audit_events
FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'AUDIT_IMMUTABLE: security_audit_events rows are append-only and cannot be deleted';
END
SQL);
    }

    public function down(): void
    {
        if (! in_array(DB::getDriverName(), ['mysql', 'mariadb'], true)) {
            return;
        }

        DB::unprepared('DROP TRIGGER IF EXISTS trg_security_audit_events_no_update');
        DB::unprepared('DROP TRIGGER IF EXISTS trg_security_audit_events_no_delete');
    }
};
