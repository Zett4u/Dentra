<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08: Add queue_ticket_id to transactional outbox calendar_change_events
     * for real-time queue synchronization without extra streaming channels.
     */
    public function up(): void
    {
        Schema::table('calendar_change_events', function (Blueprint $table) {
            $table->unsignedBigInteger('queue_ticket_id')->nullable()->after('dentist_user_id');
            $table->index(['tenant_id', 'branch_id', 'queue_ticket_id'], 'idx_cce_queue_ticket');
        });
    }

    public function down(): void
    {
        Schema::table('calendar_change_events', function (Blueprint $table) {
            $table->dropIndex('idx_cce_queue_ticket');
            $table->dropColumn('queue_ticket_id');
        });
    }
};
