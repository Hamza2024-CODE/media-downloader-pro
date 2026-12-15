<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('user_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('language', 5)->default('en');
            $table->string('theme', 10)->default('dark');
            $table->string('default_video_format', 10)->default('mp4');
            $table->string('default_audio_format', 10)->default('mp3');
            $table->unsignedSmallInteger('default_audio_bitrate')->default(192);
            $table->timestamps();
        });

        Schema::create('system_settings', function (Blueprint $table) {
            $table->id();
            $table->string('key', 100)->unique();
            $table->text('value')->nullable();
            $table->string('type', 20)->default('string');
            $table->string('description')->nullable();
            $table->timestamps();
        });

        Schema::create('provider_configs', function (Blueprint $table) {
            $table->id();
            $table->string('name', 50)->unique();
            $table->string('display_name', 100);
            $table->boolean('is_enabled')->default(true);
            $table->boolean('supports_video')->default(true);
            $table->boolean('supports_audio')->default(true);
            $table->boolean('supports_playlists')->default(false);
            $table->boolean('supports_pause_resume')->default(false);
            $table->unsignedInteger('max_file_size_mb')->default(2048);
            $table->json('allowed_domains')->nullable();
            $table->json('extra_policy')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('provider_configs');
        Schema::dropIfExists('system_settings');
        Schema::dropIfExists('user_settings');
    }
};
