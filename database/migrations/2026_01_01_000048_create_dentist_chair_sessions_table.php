<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08.2: Transactional persistent dental chair state model replacing Legacy V1 JSON filesystem storage.
     * Prevents race conditions and conflicting chair claims across workers.
     */
    public function up(): void
    {
        Schema::create('dentist_chair_sessions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');
            $table->foreignId('dentist_user_id')->constrained('users')->onDelete('restrict');

            $table->unsignedTinyInteger('chair_number')->default(1);

            $table->enum('status', [
                'available',
                'occupied',
            ])->default('available');

            $table->foreignId('queue_ticket_id')->nullable()->constrained('queue_tickets')->onDelete('set null');
            $table->foreignId('patient_id')->nullable()->constrained('patients')->onDelete('set null');
            $table->foreignId('visit_id')->nullable()->constrained('patient_visits')->onDelete('set null');

            $table->dateTime('occupied_at')->nullable();
            $table->dateTime('released_at')->nullable();

            $table->timestamps();

            $table->unique(
                ['tenant_id', 'branch_id', 'dentist_user_id', 'chair_number'],
                'uq_dentist_chair_scope'
            );
            $table->index(['tenant_id', 'branch_id', 'status'], 'idx_chair_scope_status');
            $table->index(['tenant_id', 'queue_ticket_id'], 'idx_chair_ticket');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('dentist_chair_sessions');
    }
};

