<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class DownloadFile extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'uuid',
        'download_job_id',
        'user_id',
        'title',
        'display_filename',
        'stored_filename',
        'thumbnail_filename',
        'subtitle_filename',
        'subtitle_lang',
        'media_type',
        'container',
        'mime_type',
        'file_size_bytes',
        'duration_seconds',
        'provider',
        'author',
        'album',
        'quality_label',
        'category',
        'scan_status',
        'is_locked',
        'url_hash',
    ];

    protected function casts(): array
    {
        return [
            'is_locked' => 'boolean',
        ];
    }

    protected $appends = ['has_thumbnail', 'has_subtitle'];

    protected $hidden = ['stored_filename', 'thumbnail_filename', 'subtitle_filename'];

    public function getHasThumbnailAttribute(): bool
    {
        return ! empty($this->thumbnail_filename);
    }

    public function getHasSubtitleAttribute(): bool
    {
        return ! empty($this->subtitle_filename);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function downloadJob(): BelongsTo
    {
        return $this->belongsTo(DownloadJob::class);
    }
}
