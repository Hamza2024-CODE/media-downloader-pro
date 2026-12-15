<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MediaFormat extends Model
{
    protected $fillable = [
        'media_metadata_id',
        'format_id',
        'kind',
        'container',
        'quality_label',
        'resolution',
        'filesize_bytes',
    ];

    public function metadata(): BelongsTo
    {
        return $this->belongsTo(MediaMetadata::class, 'media_metadata_id');
    }
}
