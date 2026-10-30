<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * S1-07.1C: additive schema for optimistic concurrency, the SSE change outbox,
 * and bounded reschedule idempotency. No existing column is altered or dropped.
 */
return new class extends Migration
{
    public function up(): void
    {
        // Integer row-version used as a reliable optimistic-concurrency precondition.
        Schema::table('appointments', function (Blueprint $table) {
            $table->unsignedInteger('revision')->default(1)->after('status');
        });

        // Transactional outbox. Rows are written inside the same DB transaction as the
        // appointment mutation, so they become visible to the SSE reader only after COMMIT
        // and vanish on ROLLBACK. Payload is deliberately PHI-free (ids + change type only).
        Schema::create('calendar_change_events', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->unsignedBigInteger('branch_id');
            $table->string('change_type', 48);
            $table->unsignedBigInteger('appointment_id')->nullable();
            $table->unsignedInteger('appointment_revision')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['tenant_id', 'branch_id', 'id'], 'idx_cce_scope_cursor');
            $table->index('created_at', 'idx_cce_created_at');
        });

        // Bounded idempotency ledger for reschedule retries (pruned with the outbox).
        Schema::create('appointment_idempotency_keys', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->unsignedBigInteger('user_id');
            $table->string('idempotency_key', 64);
            $table->unsignedBigInteger('appointment_id');
            $table->char('request_hash', 64);
            $table->timestamp('created_at')->useCurrent();

            $table->unique(['tenant_id', 'user_id', 'idempotency_key'], 'uq_appt_idem_key');
            $table->index('created_at', 'idx_appt_idem_created');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('appointment_idempotency_keys');
        Schema::dropIfExists('calendar_change_events');
        Schema::table('appointments', function (Blueprint $table) {
            $table->dropColumn('revision');
        });
    }
};

