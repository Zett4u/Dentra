<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08: Audit log for alternate dentist accommodation and queue ticket reassignment.
     */
    public function up(): void
    {
        Schema::create('queue_assignment_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');
            $table->foreignId('queue_ticket_id')->constrained('queue_tickets')->onDelete('cascade');
            $table->foreignId('original_dentist_user_id')->nullable()->constrained('users')->onDelete('set null');
            $table->foreignId('new_dentist_user_id')->nullable()->constrained('users')->onDelete('set null');
            $table->foreignId('assigned_by_user_id')->constrained('users')->onDelete('restrict');
            $table->text('reason')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['tenant_id', 'queue_ticket_id'], 'idx_queue_assignment_ticket');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('queue_assignment_logs');
    }
};
