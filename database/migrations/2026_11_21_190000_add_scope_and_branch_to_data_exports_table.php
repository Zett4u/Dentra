<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('data_exports', function (Blueprint $table) {
            if (! Schema::hasColumn('data_exports', 'scope')) {
                $table->string('scope', 32)->default('business')->after('status');
            }
            if (! Schema::hasColumn('data_exports', 'branch_id')) {
                $table->foreignId('branch_id')->nullable()->after('scope')->constrained('branches')->nullOnDelete();
            }
            if (! Schema::hasColumn('data_exports', 'manifest')) {
                $table->json('manifest')->nullable()->after('file_size_bytes');
            }
        });
    }

    public function down(): void
    {
        Schema::table('data_exports', function (Blueprint $table) {
            if (Schema::hasColumn('data_exports', 'branch_id')) {
                $table->dropConstrainedForeignId('branch_id');
            }
            if (Schema::hasColumn('data_exports', 'scope')) {
                $table->dropColumn('scope');
            }
            if (Schema::hasColumn('data_exports', 'manifest')) {
                $table->dropColumn('manifest');
            }
        });
    }
};
