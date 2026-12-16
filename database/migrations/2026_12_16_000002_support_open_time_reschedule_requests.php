<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointment_reschedule_requests', function (Blueprint $table) {
            if (! Schema::hasColumn('appointment_reschedule_requests', 'scheduling_type')) {
                $table->string('scheduling_type', 24)->default('fixed_one_hour')->after('patient_id');
            }

            $table->dateTime('original_start_at')->nullable()->change();
            $table->dateTime('original_end_at')->nullable()->change();
            $table->unsignedSmallInteger('original_duration_minutes')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('appointment_reschedule_requests', function (Blueprint $table) {
            if (Schema::hasColumn('appointment_reschedule_requests', 'scheduling_type')) {
                $table->dropColumn('scheduling_type');
            }

            $table->dateTime('original_start_at')->nullable(false)->change();
            $table->dateTime('original_end_at')->nullable(false)->change();
            $table->unsignedSmallInteger('original_duration_minutes')->nullable(false)->change();
        });
    }
};
