<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('legacy_id_crosswalks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->string('migration_batch', 64);
            $table->string('source_system', 40)->default('legacy_v1');
            $table->string('source_table', 64);
            $table->string('source_id', 100);
            $table->string('v2_table', 64);
            $table->unsignedBigInteger('v2_id');
            $table->string('source_checksum', 64)->nullable();
            $table->json('metadata')->nullable();
            $table->timestamp('migrated_at')->useCurrent();
            $table->timestamps();

            $table->unique(['tenant_id', 'source_system', 'source_table', 'source_id'], 'uq_crosswalk_tenant_source');
            $table->index(['tenant_id', 'migration_batch'], 'idx_crosswalk_tenant_batch');
            $table->index(['tenant_id', 'v2_table', 'v2_id'], 'idx_crosswalk_tenant_v2');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('legacy_id_crosswalks');
    }
};

