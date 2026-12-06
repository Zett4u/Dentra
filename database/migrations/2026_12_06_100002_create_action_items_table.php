<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('action_items')) {
            Schema::create('action_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained('branches')->cascadeOnDelete();
            $table->string('queue_key', 60);
            $table->string('item_type', 80);
            $table->string('resource_type', 60);
            $table->unsignedBigInteger('resource_id');
            $table->unsignedBigInteger('patient_id')->nullable();
            $table->string('required_capability', 80);
            $table->string('priority', 20)->default('normal');
            $table->string('status', 24)->default('open');
            $table->string('ownership_mode', 20)->default('hybrid');
            $table->foreignId('assigned_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('claimed_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->unsignedBigInteger('created_by_user_id')->nullable();
            $table->string('title', 180);
            $table->string('summary', 500)->nullable();
            $table->string('active_dedup_key', 64)->nullable();
            $table->dateTime('due_at')->nullable();
            $table->dateTime('escalated_at')->nullable();
            $table->dateTime('completed_at')->nullable();
            $table->unsignedBigInteger('completed_by_user_id')->nullable();
            $table->dateTime('cancelled_at')->nullable();
            $table->json('metadata')->nullable();
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();

            $table->index(['tenant_id', 'branch_id', 'status', 'queue_key', 'due_at', 'id'], 'idx_ai_team_queue');
            $table->index(['tenant_id', 'branch_id', 'assigned_user_id', 'status'], 'idx_ai_assignee');
            $table->index(['tenant_id', 'branch_id', 'claimed_by_user_id', 'status'], 'idx_ai_claimer');
            $table->index(['tenant_id', 'resource_type', 'resource_id', 'status'], 'idx_ai_resource');
            $table->index(['tenant_id', 'patient_id', 'status'], 'idx_ai_patient');
                $table->unique(['tenant_id', 'active_dedup_key'], 'uq_ai_active_dedup');
            });
        }

        if (Schema::hasTable('notifications') && Schema::hasColumn('notifications', 'action_item_id')) {
            try {
                Schema::table('notifications', function (Blueprint $table) {
                    $table->foreign('action_item_id', 'fk_notif_action_item')
                        ->references('id')
                        ->on('action_items')
                        ->nullOnDelete();
                });
            } catch (\Throwable) {
                // Foreign key already exists on partial retry.
            }
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('notifications')) {
            try {
                Schema::table('notifications', function (Blueprint $table) {
                    $table->dropForeign('fk_notif_action_item');
                });
            } catch (\Throwable) {
            }
        }

        Schema::dropIfExists('action_items');
    }
};
