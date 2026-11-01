<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08: Audit log for doctor availability status transitions
     * matching Legacy V1 doctor_status_logs table.
     */
    public function up(): void
    {
        Schema::create('dentist_status_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->nullable()->constrained('branches')->onDelete('set null');
            $table->foreignId('dentist_user_id')->constrained('users')->onDelete('cascade');
            $table->string('old_status', 32);
            $table->string('new_status', 32);
            $table->foreignId('changed_by_user_id')->constrained('users')->onDelete('cascade');
            $table->text('notes')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['tenant_id', 'dentist_user_id', 'created_at'], 'idx_dentist_status_logs_lookup');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('dentist_status_logs');
    }
};
