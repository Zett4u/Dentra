<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     * S1-10.1 FDI 32-Tooth Interactive Odontogram (Manual pp. 68–79)
     */
    public function up(): void
    {
        Schema::create('patient_tooth_records', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
            $table->foreignId('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignId('visit_id')->nullable()->constrained('patient_visits')->nullOnDelete();
            $table->unsignedTinyInteger('tooth_number'); // FDI 11-48
            $table->string('surface', 20)->default('whole'); // 'whole' or combination e.g. 'M', 'O', 'D', 'B', 'L', 'MOD'
            $table->string('condition', 30); // sound, caries, restored, missing, crown, rct, extraction_indicated, implant
            $table->string('severity', 20)->nullable(); // superficial, moderate, deep
            $table->text('notes')->nullable();
            $table->foreignId('recorded_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->timestamp('recorded_at')->useCurrent();
            $table->boolean('is_active')->default(true);
            $table->timestamps();

            $table->index(['tenant_id', 'patient_id', 'tooth_number']);
            $table->index(['tenant_id', 'visit_id']);
            $table->index(['tenant_id', 'patient_id', 'is_active']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('patient_tooth_records');
    }
};

