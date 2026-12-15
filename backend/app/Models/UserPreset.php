<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserPreset extends Model
{
    protected $fillable = [
        'user_id',
        'name',
        'media_type',
        'target_format',
        'quality_label',
        'audio_bitrate_kbps',
        'subtitle_lang',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
