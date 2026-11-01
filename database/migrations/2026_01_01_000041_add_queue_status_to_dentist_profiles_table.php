<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08: Add queue_status to dentist_profiles table to support
     * Legacy V1 Doctor Command Center availability states.
     */
    public function up(): void
    {
        Schema::table('dentist_profiles', function (Blueprint $table) {
            $table->enum('queue_status', [
                'available',
                'idle',
                'break_time',
                'rest_day',
            ])->default('available')->after('status');

            $table->index(['tenant_id', 'queue_status'], 'idx_dentist_queue_status');
        });
    }

    public function down(): void
    {
        Schema::table('dentist_profiles', function (Blueprint $table) {
            $table->dropIndex('idx_dentist_queue_status');
            $table->dropColumn('queue_status');
        });
    }
};
