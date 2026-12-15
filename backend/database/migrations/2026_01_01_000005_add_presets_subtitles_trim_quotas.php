<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('roles', function (Blueprint $table) {
            $table->unsignedBigInteger('storage_quota_mb')->default(5120)->after('description');
            $table->unsignedInteger('max_speed_kbps')->default(0)->after('storage_quota_mb');
        });

        Schema::table('download_jobs', function (Blueprint $table) {
            $table->string('subtitle_lang', 20)->nullable()->after('audio_bitrate_kbps');
            $table->string('subtitle_format', 10)->nullable()->after('subtitle_lang');
            $table->boolean('embed_subtitles')->default(false)->after('subtitle_format');
            $table->string('trim_start', 20)->nullable()->after('embed_subtitles');
            $table->string('trim_end', 20)->nullable()->after('trim_start');
            $table->timestamp('scheduled_at')->nullable()->after('completed_at');
        });

        Schema::table('download_files', function (Blueprint $table) {
            $table->string('subtitle_filename')->nullable()->after('thumbnail_filename');
            $table->string('subtitle_lang', 20)->nullable()->after('subtitle_filename');
            $table->string('scan_status', 40)->default('clean')->after('quality_label');
        });

        Schema::create('user_presets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 80);
            $table->string('media_type', 20);
            $table->string('target_format', 20);
            $table->string('quality_label', 60)->nullable();
            $table->unsignedSmallInteger('audio_bitrate_kbps')->nullable();
            $table->string('subtitle_lang', 20)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('user_presets');

        Schema::table('download_files', function (Blueprint $table) {
            $table->dropColumn(['subtitle_filename', 'subtitle_lang', 'scan_status']);
        });

        Schema::table('download_jobs', function (Blueprint $table) {
            $table->dropColumn([
                'subtitle_lang',
                'subtitle_format',
                'embed_subtitles',
                'trim_start',
                'trim_end',
                'scheduled_at',
            ]);
        });

        Schema::table('roles', function (Blueprint $table) {
            $table->dropColumn(['storage_quota_mb', 'max_speed_kbps']);
        });
    }
};
