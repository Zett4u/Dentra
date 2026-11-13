<?php

declare(strict_types=1);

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
        Schema::create('platform_incidents', function (Blueprint $table) {
            $table->id();
            $table->string('incident_number', 32)->unique();
            $table->string('title', 255);
            $table->string('category', 64)->default('infrastructure');
            $table->string('severity', 16)->default('p2'); // p0, p1, p2, p3
            $table->string('status', 32)->default('investigating'); // investigating, identified, monitoring, resolved
            $table->foreignId('assigned_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('created_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->text('description');
            $table->text('impact_summary')->nullable();
            $table->text('root_cause')->nullable();
            $table->text('mitigation_notes')->nullable();
            $table->timestamp('started_at')->useCurrent();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();

            $table->index(['status', 'severity']);
        });

        Schema::create('platform_incident_updates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('incident_id')->constrained('platform_incidents')->cascadeOnDelete();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('status', 32);
            $table->text('message');
            $table->timestamps();

            $table->index(['incident_id', 'created_at']);
        });

        Schema::create('platform_support_tickets', function (Blueprint $table) {
            $table->id();
            $table->string('ticket_number', 32)->unique();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('created_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('assigned_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('subject', 255);
            $table->string('category', 64)->default('technical'); // technical, billing, account, integration, clinical_ops
            $table->string('priority', 16)->default('normal'); // low, normal, high, urgent
            $table->string('status', 32)->default('open'); // open, in_progress, waiting_client, resolved, closed
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'status']);
            $table->index(['status', 'priority']);
        });

        Schema::create('platform_support_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('ticket_id')->constrained('platform_support_tickets')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->text('message');
            $table->boolean('is_internal_note')->default(false);
            $table->json('attachments')->nullable();
            $table->timestamps();

            $table->index(['ticket_id', 'created_at']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('platform_support_messages');
        Schema::dropIfExists('platform_support_tickets');
        Schema::dropIfExists('platform_incident_updates');
        Schema::dropIfExists('platform_incidents');
    }
};

