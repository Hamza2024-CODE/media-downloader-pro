<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class DownloadJob extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'uuid',
        'user_id',
        'playlist_id',
        'source_url',
        'provider',
        'media_type',
        'target_format',
        'quality_label',
        'format_id',
        'audio_bitrate_kbps',
        'subtitle_lang',
        'subtitle_format',
        'embed_subtitles',
        'burn_subtitles',
        'video_resolution',
        'compression_crf',
        'trim_start',
        'trim_end',
        'title',
        'thumbnail_url',
        'status',
        'progress',
        'downloaded_bytes',
        'total_bytes',
        'speed_bps',
        'eta_seconds',
        'stage_message',
        'error_message',
        'started_at',
        'completed_at',
        'scheduled_at',
    ];

    protected function casts(): array
    {
        return [
            'progress' => 'float',
            'speed_bps' => 'float',
            'embed_subtitles' => 'boolean',
            'burn_subtitles' => 'boolean',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
            'scheduled_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function playlist(): BelongsTo
    {
        return $this->belongsTo(Playlist::class);
    }

    public function file(): HasOne
    {
        return $this->hasOne(DownloadFile::class);
    }

    public function metadata(): HasOne
    {
        return $this->hasOne(MediaMetadata::class);
    }
}
