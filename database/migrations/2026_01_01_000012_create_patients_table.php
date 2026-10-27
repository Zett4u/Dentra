<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * Gate 2: Section 3.1 patients table.
     */
    public function up(): void
    {
        Schema::create('patients', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->unsignedBigInteger('user_id')->nullable();
            $table->string('chart_number', 50);
            $table->string('first_name', 100);
            $table->string('middle_name', 100)->nullable();
            $table->string('last_name', 100);
            $table->string('suffix', 30)->nullable();
            $table->text('email_ciphertext')->nullable()->comment('AES-256-GCM envelope JSON');
            $table->string('email_lookup_hmac', 64)->nullable()->comment('HMAC-SHA256; canonical: lowercase+trim');
            $table->text('phone_ciphertext')->nullable()->comment('AES-256-GCM envelope JSON');
            $table->string('phone_lookup_hmac', 64)->nullable()->comment('HMAC-SHA256; canonical: E.164');
            $table->text('address')->nullable();
            $table->date('dob')->nullable();
            $table->enum('gender', ['male', 'female', 'other', 'prefer_not_to_say'])->nullable();
            $table->string('emergency_contact_name', 200)->nullable();
            $table->text('emergency_contact_phone_ciphertext')->nullable()->comment('AES-256-GCM envelope JSON');
            $table->enum('intake_source', ['walk_in', 'referral', 'online_booking', 'repeat', 'other'])->nullable();
            $table->enum('status', ['active', 'inactive', 'deceased', 'archived'])->default('active');
            $table->dateTime('created_at');
            $table->dateTime('updated_at');
            $table->dateTime('deleted_at')->nullable();

            // Uniqueness invariants
            $table->unique(['tenant_id', 'chart_number'], 'uq_patients_tenant_chart');
            $table->unique(['tenant_id', 'user_id'], 'uq_patients_tenant_user');
            $table->unique(['tenant_id', 'email_lookup_hmac'], 'uq_patients_tenant_email_hmac');

            // Foreign keys
            $table->foreign('tenant_id', 'fk_patients_tenant')
                ->references('id')
                ->on('tenants')
                ->onDelete('restrict')
                ->onUpdate('restrict');

            $table->foreign('user_id', 'fk_patients_user')
                ->references('id')
                ->on('users')
                ->onDelete('set null')
                ->onUpdate('restrict');

            // Search indexes (tenant_id always leftmost)
            $table->index(['tenant_id', 'status'], 'idx_patients_tenant_status');
            $table->index(['tenant_id', 'email_lookup_hmac'], 'idx_patients_tenant_email_hmac');
            $table->index(['tenant_id', 'phone_lookup_hmac'], 'idx_patients_tenant_phone_hmac');
            $table->index(['tenant_id', 'last_name', 'first_name'], 'idx_patients_tenant_name');
            $table->index(['tenant_id', 'dob'], 'idx_patients_tenant_dob');
            $table->index('deleted_at', 'idx_patients_deleted_at');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('patients');
    }
};
