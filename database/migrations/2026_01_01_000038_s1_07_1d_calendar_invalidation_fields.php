<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * S1-07.1D: Add old-date and new-date invalidation fields and dentist scope
 * to calendar_change_events for fine-grained client-side invalidation.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('calendar_change_events', function (Blueprint $table) {
            $table->date('previous_date')->nullable()->after('appointment_revision');
            $table->date('change_date')->nullable()->after('previous_date');
            $table->unsignedBigInteger('dentist_user_id')->nullable()->after('change_date');

            $table->index(['tenant_id', 'branch_id', 'change_date'], 'idx_cce_change_date');
            $table->index(['tenant_id', 'branch_id', 'previous_date'], 'idx_cce_prev_date');
        });
    }

    public function down(): void
    {
        Schema::table('calendar_change_events', function (Blueprint $table) {
            $table->dropIndex('idx_cce_change_date');
            $table->dropIndex('idx_cce_prev_date');
            $table->dropColumn(['previous_date', 'change_date', 'dentist_user_id']);
        });
    }
};
