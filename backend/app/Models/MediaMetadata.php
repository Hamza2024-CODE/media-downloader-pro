<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class MediaMetadata extends Model
{
    protected $table = 'media_metadata';

    protected $fillable = [
        'download_job_id',
        'title',
        'author',
        'thumbnail_url',
        'duration_seconds',
        'description',
        'raw_metadata',
    ];

    protected function casts(): array
    {
        return [
            'raw_metadata' => 'array',
        ];
    }

    public function downloadJob(): BelongsTo
    {
        return $this->belongsTo(DownloadJob::class);
    }

    public function formats(): HasMany
    {
        return $this->hasMany(MediaFormat::class);
    }
}
