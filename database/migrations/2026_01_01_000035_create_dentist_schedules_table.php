<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::create('dentist_schedules', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('dentist_user_id')->constrained('users')->onDelete('cascade');
            $table->foreignId('branch_id')->nullable()->constrained('branches')->onDelete('cascade');

            // Working days & hours (default 09:00:00 to 17:00:00 Mon-Sat, Sunday off)
            $table->boolean('mon_working')->default(true);
            $table->time('mon_start')->default('09:00:00');
            $table->time('mon_end')->default('17:00:00');

            $table->boolean('tue_working')->default(true);
            $table->time('tue_start')->default('09:00:00');
            $table->time('tue_end')->default('17:00:00');

            $table->boolean('wed_working')->default(true);
            $table->time('wed_start')->default('09:00:00');
            $table->time('wed_end')->default('17:00:00');

            $table->boolean('thu_working')->default(true);
            $table->time('thu_start')->default('09:00:00');
            $table->time('thu_end')->default('17:00:00');

            $table->boolean('fri_working')->default(true);
            $table->time('fri_start')->default('09:00:00');
            $table->time('fri_end')->default('17:00:00');

            $table->boolean('sat_working')->default(true);
            $table->time('sat_start')->default('09:00:00');
            $table->time('sat_end')->default('17:00:00');

            $table->boolean('sun_working')->default(false);
            $table->time('sun_start')->nullable();
            $table->time('sun_end')->nullable();

            // Lunch break (default 12:00:00 to 13:00:00)
            $table->time('lunch_start')->default('12:00:00');
            $table->time('lunch_end')->default('13:00:00');

            $table->unsignedInteger('slot_duration_minutes')->default(60);
            $table->unsignedInteger('appointment_buffer_minutes')->default(0);
            $table->boolean('emergency_slots_enabled')->default(false);
            $table->unsignedInteger('max_patients_per_day')->default(0);

            $table->timestamps();

            $table->index(['tenant_id', 'dentist_user_id'], 'idx_dentist_schedule_user');
            $table->index(['tenant_id', 'branch_id'], 'idx_dentist_schedule_branch');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('dentist_schedules');
    }
};
