<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('workforce_invitations')) {
            Schema::create('workforce_invitations', function (Blueprint $table) {
                $table->id();
                $table->uuid('uuid')->unique();
                $table->foreignId('tenant_id')->constrained('tenants')->onDelete('cascade');
                $table->foreignId('invited_by_user_id')->constrained('users')->onDelete('cascade');
                $table->text('email_ciphertext');
                $table->string('email_lookup_hmac', 64)->index();
                $table->string('email_masked', 120);
                $table->string('first_name', 100)->nullable();
                $table->string('last_name', 100)->nullable();
                $table->enum('role', ['admin', 'branch_admin', 'doctor', 'staff'])->default('staff');
                $table->string('staff_category', 60)->nullable();
                $table->json('branch_ids')->nullable();
                $table->unsignedBigInteger('primary_branch_id')->nullable();
                $table->json('capability_overrides')->nullable();
                $table->string('license_number', 100)->nullable();
                $table->string('specialization', 150)->nullable();
                $table->string('token_hash', 64)->unique();
                $table->string('central_invitation_uuid', 64)->nullable();
                $table->enum('status', ['pending', 'accepted', 'expired', 'revoked'])->default('pending');
                $table->timestamp('expires_at');
                $table->timestamp('accepted_at')->nullable();
                $table->foreignId('accepted_by_user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('revoked_at')->nullable();
                $table->foreignId('revoked_by_user_id')->nullable()->constrained('users')->nullOnDelete();
                $table->string('revocation_reason', 255)->nullable();
                $table->unsignedInteger('resend_count')->default(0);
                $table->timestamp('last_sent_at')->nullable();
                $table->timestamps();

                $table->index(['tenant_id', 'status'], 'idx_wf_invites_tenant_status');
                $table->index(['tenant_id', 'email_lookup_hmac'], 'idx_wf_invites_tenant_email');
            });
        }

        Schema::table('tenant_memberships', function (Blueprint $table) {
            if (! Schema::hasColumn('tenant_memberships', 'staff_category')) {
                $table->string('staff_category', 60)->nullable()->after('role');
            }
            if (! Schema::hasColumn('tenant_memberships', 'workforce_code')) {
                $table->string('workforce_code', 40)->nullable()->after('staff_category');
            }
            if (! Schema::hasColumn('tenant_memberships', 'primary_branch_id')) {
                $table->unsignedBigInteger('primary_branch_id')->nullable()->after('workforce_code');
            }
            if (! Schema::hasColumn('tenant_memberships', 'capability_overrides')) {
                $table->json('capability_overrides')->nullable()->after('primary_branch_id');
            }
            if (! Schema::hasColumn('tenant_memberships', 'suspension_reason')) {
                $table->string('suspension_reason', 255)->nullable()->after('status');
            }
            if (! Schema::hasColumn('tenant_memberships', 'revoked_at')) {
                $table->timestamp('revoked_at')->nullable()->after('joined_at');
            }
            if (! Schema::hasColumn('tenant_memberships', 'revoked_by_user_id')) {
                $table->unsignedBigInteger('revoked_by_user_id')->nullable()->after('revoked_at');
            }
        });

        Schema::table('dentist_profiles', function (Blueprint $table) {
            if (! Schema::hasColumn('dentist_profiles', 'primary_branch_id')) {
                $table->unsignedBigInteger('primary_branch_id')->nullable()->after('specialization');
            }
            if (! Schema::hasColumn('dentist_profiles', 'chair_assignment')) {
                $table->string('chair_assignment', 80)->nullable()->after('primary_branch_id');
            }
            if (! Schema::hasColumn('dentist_profiles', 'can_collect_payments')) {
                $table->boolean('can_collect_payments')->default(true)->after('can_supervise');
            }
            if (! Schema::hasColumn('dentist_profiles', 'leave_dates')) {
                $table->json('leave_dates')->nullable()->after('can_collect_payments');
            }
        });

        Schema::table('branches', function (Blueprint $table) {
            if (! Schema::hasColumn('branches', 'operating_hours')) {
                $table->json('operating_hours')->nullable()->after('phone');
            }
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workforce_invitations');

        Schema::table('tenant_memberships', function (Blueprint $table) {
            $cols = array_filter(
                ['staff_category', 'workforce_code', 'primary_branch_id', 'capability_overrides', 'suspension_reason', 'revoked_at', 'revoked_by_user_id'],
                fn ($c) => Schema::hasColumn('tenant_memberships', $c)
            );
            if (! empty($cols)) {
                $table->dropColumn($cols);
            }
        });

        Schema::table('dentist_profiles', function (Blueprint $table) {
            $cols = array_filter(
                ['primary_branch_id', 'chair_assignment', 'can_collect_payments', 'leave_dates'],
                fn ($c) => Schema::hasColumn('dentist_profiles', $c)
            );
            if (! empty($cols)) {
                $table->dropColumn($cols);
            }
        });

        Schema::table('branches', function (Blueprint $table) {
            if (Schema::hasColumn('branches', 'operating_hours')) {
                $table->dropColumn('operating_hours');
            }
        });
    }
};
