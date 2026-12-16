<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointment_reschedule_requests', function (Blueprint $table) {
            if (! Schema::hasColumn('appointment_reschedule_requests', 'requested_start_at')) {
                $table->dateTime('requested_start_at')->nullable()->after('requested_day');
            }
            if (! Schema::hasColumn('appointment_reschedule_requests', 'requested_end_at')) {
                $table->dateTime('requested_end_at')->nullable()->after('requested_start_at');
            }
            if (! Schema::hasColumn('appointment_reschedule_requests', 'time_changed')) {
                $table->boolean('time_changed')->default(false)->after('requested_end_at');
            }
        });
    }

    public function down(): void
    {
        Schema::table('appointment_reschedule_requests', function (Blueprint $table) {
            $cols = array_filter([
                Schema::hasColumn('appointment_reschedule_requests', 'requested_start_at') ? 'requested_start_at' : null,
                Schema::hasColumn('appointment_reschedule_requests', 'requested_end_at') ? 'requested_end_at' : null,
                Schema::hasColumn('appointment_reschedule_requests', 'time_changed') ? 'time_changed' : null,
            ]);
            if ($cols !== []) {
                $table->dropColumn($cols);
            }
        });
    }
};
