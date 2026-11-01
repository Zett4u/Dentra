<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * S1-08: Atomic counter for thread-safe queue ticket numbering.
     * Prevents duplicate queue codes under concurrent reception requests.
     */
    public function up(): void
    {
        Schema::create('queue_ticket_counters', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->foreignId('branch_id')->constrained('branches')->onDelete('restrict');
            $table->string('prefix', 16);
            $table->date('counter_date');
            $table->unsignedInteger('last_number')->default(0);
            $table->timestamps();

            $table->unique(['tenant_id', 'branch_id', 'prefix', 'counter_date'], 'uq_queue_counter_scope');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('queue_ticket_counters');
    }
};
