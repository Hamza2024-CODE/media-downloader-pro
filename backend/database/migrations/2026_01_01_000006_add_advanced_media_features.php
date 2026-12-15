<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('user_settings', function (Blueprint $table) {
            $table->boolean('wifi_only_downloads')->default(false)->after('default_audio_bitrate');
            $table->string('vault_pin_hash', 64)->nullable()->after('wifi_only_downloads');
        });

        Schema::table('download_jobs', function (Blueprint $table) {
            $table->boolean('burn_subtitles')->default(false)->after('embed_subtitles');
            $table->unsignedSmallInteger('video_resolution')->nullable()->after('burn_subtitles');
            $table->unsignedTinyInteger('compression_crf')->nullable()->after('video_resolution');
        });

        Schema::table('download_files', function (Blueprint $table) {
            $table->string('category', 60)->nullable()->index()->after('quality_label');
            $table->string('album')->nullable()->after('author');
            $table->boolean('is_locked')->default(false)->index()->after('scan_status');
            $table->string('url_hash', 64)->nullable()->index()->after('is_locked');
        });
    }

    public function down(): void
    {
        Schema::table('download_files', function (Blueprint $table) {
            $table->dropColumn(['category', 'album', 'is_locked', 'url_hash']);
        });

        Schema::table('download_jobs', function (Blueprint $table) {
            $table->dropColumn(['burn_subtitles', 'video_resolution', 'compression_crf']);
        });

        Schema::table('user_settings', function (Blueprint $table) {
            $table->dropColumn(['wifi_only_downloads', 'vault_pin_hash']);
        });
    }
};
