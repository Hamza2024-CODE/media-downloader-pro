<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('playlists', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('title');
            $table->string('provider', 50);
            $table->text('source_url');
            $table->unsignedInteger('total_items')->default(0);
            $table->unsignedInteger('completed_items')->default(0);
            $table->unsignedInteger('failed_items')->default(0);
            $table->string('status', 30)->default('queued')->index();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::create('download_jobs', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('playlist_id')->nullable()->constrained('playlists')->nullOnDelete();
            $table->text('source_url');
            $table->string('provider', 50)->index();
            $table->string('media_type', 20);
            $table->string('target_format', 20);
            $table->string('quality_label', 60)->nullable();
            $table->string('format_id', 80)->nullable();
            $table->unsignedSmallInteger('audio_bitrate_kbps')->nullable();
            $table->string('title')->nullable();
            $table->text('thumbnail_url')->nullable();
            $table->string('status', 30)->default('queued')->index();
            $table->decimal('progress', 5, 2)->default(0.00);
            $table->unsignedBigInteger('downloaded_bytes')->default(0);
            $table->unsignedBigInteger('total_bytes')->nullable();
            $table->decimal('speed_bps', 14, 2)->default(0.00);
            $table->unsignedInteger('eta_seconds')->nullable();
            $table->string('stage_message')->nullable();
            $table->text('error_message')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['user_id', 'status']);
            $table->index(['user_id', 'created_at']);
        });

        Schema::create('playlist_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('playlist_id')->constrained('playlists')->cascadeOnDelete();
            $table->foreignId('download_job_id')->nullable()->constrained('download_jobs')->nullOnDelete();
            $table->unsignedInteger('position')->default(1);
            $table->string('external_id', 120)->nullable();
            $table->string('title');
            $table->text('source_url');
            $table->unsignedInteger('duration_seconds')->nullable();
            $table->string('status', 30)->default('queued')->index();
            $table->timestamps();
        });

        Schema::create('media_metadata', function (Blueprint $table) {
            $table->id();
            $table->foreignId('download_job_id')->unique()->constrained('download_jobs')->cascadeOnDelete();
            $table->string('title');
            $table->string('author')->nullable();
            $table->text('thumbnail_url')->nullable();
            $table->unsignedInteger('duration_seconds')->nullable();
            $table->text('description')->nullable();
            $table->json('raw_metadata')->nullable();
            $table->timestamps();
        });

        Schema::create('media_formats', function (Blueprint $table) {
            $table->id();
            $table->foreignId('media_metadata_id')->constrained('media_metadata')->cascadeOnDelete();
            $table->string('format_id', 80);
            $table->string('kind', 20);
            $table->string('container', 20);
            $table->string('quality_label', 60);
            $table->string('resolution', 40)->nullable();
            $table->unsignedBigInteger('filesize_bytes')->nullable();
            $table->timestamps();
        });

        Schema::create('download_files', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('download_job_id')->constrained('download_jobs')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('title');
            $table->string('display_filename');
            $table->string('stored_filename');
            $table->string('thumbnail_filename')->nullable();
            $table->string('media_type', 20)->index();
            $table->string('container', 20);
            $table->string('mime_type', 100);
            $table->unsignedBigInteger('file_size_bytes');
            $table->unsignedInteger('duration_seconds')->nullable();
            $table->string('provider', 50)->index();
            $table->string('author')->nullable();
            $table->string('quality_label', 60)->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['user_id', 'created_at']);
        });

        Schema::create('download_history', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignId('download_job_id')->nullable()->constrained('download_jobs')->nullOnDelete();
            $table->string('provider', 50);
            $table->string('media_type', 20);
            $table->string('target_format', 20);
            $table->string('status', 30);
            $table->unsignedBigInteger('file_size_bytes')->default(0);
            $table->timestamps();
        });

        Schema::create('audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('actor_email')->nullable();
            $table->string('action', 100)->index();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->index('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('download_history');
        Schema::dropIfExists('download_files');
        Schema::dropIfExists('media_formats');
        Schema::dropIfExists('media_metadata');
        Schema::dropIfExists('playlist_items');
        Schema::dropIfExists('download_jobs');
        Schema::dropIfExists('playlists');
    }
};
