<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Add verified reply_to_email to tenants and branches for dynamic transactional routing.
     */
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            if (! Schema::hasColumn('tenants', 'reply_to_email')) {
                $table->string('reply_to_email', 150)->nullable()->after('currency');
            }
        });

        Schema::table('branches', function (Blueprint $table) {
            if (! Schema::hasColumn('branches', 'reply_to_email')) {
                $table->string('reply_to_email', 150)->nullable()->after('phone');
            }
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('branches', function (Blueprint $table) {
            if (Schema::hasColumn('branches', 'reply_to_email')) {
                $table->dropColumn('reply_to_email');
            }
        });

        Schema::table('tenants', function (Blueprint $table) {
            if (Schema::hasColumn('tenants', 'reply_to_email')) {
                $table->dropColumn('reply_to_email');
            }
        });
    }
};

