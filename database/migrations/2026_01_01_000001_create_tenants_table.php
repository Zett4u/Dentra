<?php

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
        Schema::create('tenants', function (Blueprint $table) {
            $table->id();
            $table->string('name', 255);
            $table->string('slug', 100)->unique();
            $table->enum('status', ['active', 'suspended', 'archived', 'closed'])->default('active');
            $table->string('custom_domain', 255)->nullable()->unique();
            $table->string('timezone', 100)->default('Asia/Manila');
            $table->char('currency', 3)->default('PHP');
            $table->string('xoftware_org_id', 255)->nullable()->index();
            $table->timestamps();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('tenants');
    }
};
