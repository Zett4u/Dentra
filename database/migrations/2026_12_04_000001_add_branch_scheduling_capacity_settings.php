<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('branches', function (Blueprint $table) {
            if (! Schema::hasColumn('branches', 'max_appointments_per_hour')) {
                $table->unsignedSmallInteger('max_appointments_per_hour')->default(3)->after('operating_hours');
            }
            if (! Schema::hasColumn('branches', 'default_appointment_duration_minutes')) {
                $table->unsignedSmallInteger('default_appointment_duration_minutes')->default(60)->after('max_appointments_per_hour');
            }
            if (! Schema::hasColumn('branches', 'booking_interval_minutes')) {
                $table->unsignedSmallInteger('booking_interval_minutes')->default(60)->after('default_appointment_duration_minutes');
            }
            if (! Schema::hasColumn('branches', 'min_advance_booking_minutes')) {
                $table->unsignedInteger('min_advance_booking_minutes')->default(0)->after('booking_interval_minutes');
            }
            if (! Schema::hasColumn('branches', 'max_booking_horizon_days')) {
                $table->unsignedSmallInteger('max_booking_horizon_days')->default(365)->after('min_advance_booking_minutes');
            }
            if (! Schema::hasColumn('branches', 'blocked_dates')) {
                $table->json('blocked_dates')->nullable()->after('max_booking_horizon_days');
            }
        });

        Schema::table('appointments', function (Blueprint $table) {
            if (! Schema::hasColumn('appointments', 'duration_minutes')) {
                $table->unsignedSmallInteger('duration_minutes')->nullable()->after('scheduled_end_at');
            }
            $table->index(['tenant_id', 'branch_id', 'scheduled_start_at', 'scheduled_end_at'], 'idx_appt_branch_range');
        });
    }

    public function down(): void
    {
        Schema::table('appointments', function (Blueprint $table) {
            $table->dropIndex('idx_appt_branch_range');
            if (Schema::hasColumn('appointments', 'duration_minutes')) {
                $table->dropColumn('duration_minutes');
            }
        });

        Schema::table('branches', function (Blueprint $table) {
            $cols = array_values(array_filter([
                'max_appointments_per_hour',
                'default_appointment_duration_minutes',
                'booking_interval_minutes',
                'min_advance_booking_minutes',
                'max_booking_horizon_days',
                'blocked_dates',
            ], fn (string $c): bool => Schema::hasColumn('branches', $c)));

            if ($cols !== []) {
                $table->dropColumn($cols);
            }
        });
    }
};
