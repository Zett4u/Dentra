<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            if (! Schema::hasColumn('tenants', 'operations_mode')) {
                $table->enum('operations_mode', ['solo_practice', 'team_based', 'custom'])
                    ->default('team_based')
                    ->after('default_clinical_chart');
            }
        });

        Schema::table('branches', function (Blueprint $table) {
            if (! Schema::hasColumn('branches', 'operations_mode')) {
                $table->enum('operations_mode', ['inherited', 'solo_practice', 'team_based', 'custom'])
                    ->default('inherited')
                    ->after('status');
            }
        });

        Schema::table('tenant_memberships', function (Blueprint $table) {
            if (! Schema::hasColumn('tenant_memberships', 'operational_preset')) {
                $table->string('operational_preset', 40)
                    ->nullable()
                    ->after('staff_category');
            }
        });

        Schema::table('branch_memberships', function (Blueprint $table) {
            if (! Schema::hasColumn('branch_memberships', 'operational_preset')) {
                $table->string('operational_preset', 40)
                    ->nullable()
                    ->after('role');
            }
            if (! Schema::hasColumn('branch_memberships', 'capability_overrides')) {
                $table->json('capability_overrides')
                    ->nullable()
                    ->after('operational_preset');
            }
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            if (Schema::hasColumn('tenants', 'operations_mode')) {
                $table->dropColumn('operations_mode');
            }
        });

        Schema::table('branches', function (Blueprint $table) {
            if (Schema::hasColumn('branches', 'operations_mode')) {
                $table->dropColumn('operations_mode');
            }
        });

        Schema::table('tenant_memberships', function (Blueprint $table) {
            if (Schema::hasColumn('tenant_memberships', 'operational_preset')) {
                $table->dropColumn('operational_preset');
            }
        });

        Schema::table('branch_memberships', function (Blueprint $table) {
            if (Schema::hasColumn('branch_memberships', 'capability_overrides')) {
                $table->dropColumn('capability_overrides');
            }
            if (Schema::hasColumn('branch_memberships', 'operational_preset')) {
                $table->dropColumn('operational_preset');
            }
        });
    }
};

