<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('custom_roles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
            $table->string('name', 80);
            $table->string('slug', 90);
            $table->string('description', 500)->nullable();
            $table->json('permissions');
            $table->enum('status', ['active', 'archived'])->default('active');
            $table->foreignId('created_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('archived_at')->nullable();
            $table->foreignId('archived_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['tenant_id', 'slug'], 'uq_custom_roles_tenant_slug');
            $table->index(['tenant_id', 'status'], 'idx_custom_roles_tenant_status');
        });

        Schema::table('tenant_memberships', function (Blueprint $table) {
            if (! Schema::hasColumn('tenant_memberships', 'custom_role_id')) {
                $table->foreignId('custom_role_id')
                    ->nullable()
                    ->after('operational_preset')
                    ->constrained('custom_roles')
                    ->nullOnDelete();
            }
        });

        Schema::table('workforce_invitations', function (Blueprint $table) {
            if (! Schema::hasColumn('workforce_invitations', 'custom_role_id')) {
                $table->foreignId('custom_role_id')
                    ->nullable()
                    ->after('staff_category')
                    ->constrained('custom_roles')
                    ->nullOnDelete();
            }
        });
    }

    public function down(): void
    {
        Schema::table('workforce_invitations', function (Blueprint $table) {
            if (Schema::hasColumn('workforce_invitations', 'custom_role_id')) {
                $table->dropConstrainedForeignId('custom_role_id');
            }
        });

        Schema::table('tenant_memberships', function (Blueprint $table) {
            if (Schema::hasColumn('tenant_memberships', 'custom_role_id')) {
                $table->dropConstrainedForeignId('custom_role_id');
            }
        });

        Schema::dropIfExists('custom_roles');
    }
};
