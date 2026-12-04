<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('patient_packages')) {
            return;
        }

        Schema::table('patient_packages', function (Blueprint $table) {
            if (! Schema::hasColumn('patient_packages', 'cancelled_at')) {
                $table->timestamp('cancelled_at')->nullable()->after('completed_at');
            }
            if (! Schema::hasColumn('patient_packages', 'cancelled_by_user_id')) {
                $table->foreignId('cancelled_by_user_id')->nullable()->after('cancelled_at')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('patient_packages', 'cancellation_reason')) {
                $table->string('cancellation_reason', 500)->nullable()->after('cancelled_by_user_id');
            }
            if (! Schema::hasColumn('patient_packages', 'voided_at')) {
                $table->timestamp('voided_at')->nullable()->after('cancellation_reason');
            }
            if (! Schema::hasColumn('patient_packages', 'voided_by_user_id')) {
                $table->foreignId('voided_by_user_id')->nullable()->after('voided_at')->constrained('users')->nullOnDelete();
            }
            if (! Schema::hasColumn('patient_packages', 'void_reason')) {
                $table->string('void_reason', 500)->nullable()->after('voided_by_user_id');
            }
        });
    }

    public function down(): void
    {
        if (! Schema::hasTable('patient_packages')) {
            return;
        }

        Schema::table('patient_packages', function (Blueprint $table) {
            foreach (['voided_by_user_id', 'cancelled_by_user_id'] as $fkCol) {
                if (Schema::hasColumn('patient_packages', $fkCol)) {
                    $table->dropConstrainedForeignId($fkCol);
                }
            }
            foreach (['void_reason', 'voided_at', 'cancellation_reason', 'cancelled_at'] as $col) {
                if (Schema::hasColumn('patient_packages', $col)) {
                    $table->dropColumn($col);
                }
            }
        });
    }
};
