<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ProviderConfig extends Model
{
    protected $fillable = [
        'name',
        'display_name',
        'is_enabled',
        'supports_video',
        'supports_audio',
        'supports_playlists',
        'supports_pause_resume',
        'max_file_size_mb',
        'allowed_domains',
        'extra_policy',
    ];

    protected function casts(): array
    {
        return [
            'is_enabled' => 'boolean',
            'supports_video' => 'boolean',
            'supports_audio' => 'boolean',
            'supports_playlists' => 'boolean',
            'supports_pause_resume' => 'boolean',
            'allowed_domains' => 'array',
            'extra_policy' => 'array',
        ];
    }
}
