<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::getDriverName();
        if (in_array($driver, ['mysql', 'mariadb'], true)) {
            DB::statement(
                "ALTER TABLE patient_availability_invitations MODIFY COLUMN status ENUM('pending', 'submitted', 'reviewed', 'declined', 'superseded', 'expired', 'cancelled') NOT NULL DEFAULT 'pending'"
            );
        }

        Schema::table('patient_availability_invitations', function (Blueprint $table) {
            $table->foreignId('parent_invitation_id')
                ->nullable()
                ->after('invited_by_user_id')
                ->constrained('patient_availability_invitations')
                ->nullOnDelete();
            $table->unsignedInteger('version')
                ->default(1)
                ->after('parent_invitation_id');
            $table->foreignId('appointment_id')
                ->nullable()
                ->after('reviewed_at')
                ->constrained('appointments')
                ->nullOnDelete();
            $table->string('decision_status', 40)
                ->nullable()
                ->after('appointment_id');
            $table->string('decision_reason', 500)
                ->nullable()
                ->after('decision_status');
            $table->foreignId('decision_by_user_id')
                ->nullable()
                ->after('decision_reason')
                ->constrained('users')
                ->nullOnDelete();
            $table->timestamp('decided_at')
                ->nullable()
                ->after('decision_by_user_id');

            $table->index(['tenant_id', 'patient_id', 'version'], 'idx_pai_tenant_patient_version');
            $table->index(['appointment_id'], 'idx_pai_appointment_id');
        });
    }

    public function down(): void
    {
        Schema::table('patient_availability_invitations', function (Blueprint $table) {
            $table->dropIndex('idx_pai_tenant_patient_version');
            $table->dropIndex('idx_pai_appointment_id');
            $table->dropConstrainedForeignId('decision_by_user_id');
            $table->dropConstrainedForeignId('appointment_id');
            $table->dropConstrainedForeignId('parent_invitation_id');
            $table->dropColumn([
                'version',
                'decision_status',
                'decision_reason',
                'decided_at',
            ]);
        });

        $driver = DB::getDriverName();
        if (in_array($driver, ['mysql', 'mariadb'], true)) {
            DB::statement(
                "ALTER TABLE patient_availability_invitations MODIFY COLUMN status ENUM('pending', 'submitted', 'reviewed', 'expired', 'cancelled') NOT NULL DEFAULT 'pending'"
            );
        }
    }
};
