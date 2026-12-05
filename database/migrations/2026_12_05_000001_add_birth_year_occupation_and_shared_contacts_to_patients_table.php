<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Support family-shared patient email/phone, birth-year-only intake, and exact free-text occupation.
     * Existing historical `dob` values remain untouched.
     */
    public function up(): void
    {
        Schema::table('patients', function (Blueprint $table) {
            if (! Schema::hasColumn('patients', 'birth_year')) {
                $table->unsignedSmallInteger('birth_year')->nullable()->after('dob');
            }

            if (! Schema::hasColumn('patients', 'occupation')) {
                $table->string('occupation', 150)->nullable()->after('gender');
            }
        });

        Schema::table('patients', function (Blueprint $table) {
            $indexes = collect(Schema::getIndexes('patients'))->pluck('name')->all();

            // Keep non-unique lookup index before dropping the tenant-unique email constraint
            if (! in_array('idx_patients_tenant_email_hmac', $indexes, true)) {
                $table->index(['tenant_id', 'email_lookup_hmac'], 'idx_patients_tenant_email_hmac');
            }

            if (in_array('uq_patients_tenant_email_hmac', $indexes, true)) {
                $table->dropUnique('uq_patients_tenant_email_hmac');
            }

            if (! in_array('idx_patients_tenant_birth_year', $indexes, true)) {
                $table->index(['tenant_id', 'birth_year'], 'idx_patients_tenant_birth_year');
            }
        });
    }

    /**
     * Reverse added columns/index; uq_patients_tenant_email_hmac is not re-added automatically
     * because shared family emails may already exist in `patients`.
     */
    public function down(): void
    {
        Schema::table('patients', function (Blueprint $table) {
            $indexes = collect(Schema::getIndexes('patients'))->pluck('name')->all();
            if (in_array('idx_patients_tenant_birth_year', $indexes, true)) {
                $table->dropIndex('idx_patients_tenant_birth_year');
            }

            if (Schema::hasColumn('patients', 'occupation')) {
                $table->dropColumn('occupation');
            }

            if (Schema::hasColumn('patients', 'birth_year')) {
                $table->dropColumn('birth_year');
            }
        });
    }
};
