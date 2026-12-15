<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserSetting extends Model
{
    protected $fillable = [
        'user_id',
        'language',
        'theme',
        'default_video_format',
        'default_audio_format',
        'default_audio_bitrate',
        'wifi_only_downloads',
        'vault_pin_hash',
    ];

    protected $hidden = [
        'vault_pin_hash',
    ];

    protected $appends = [
        'has_vault_pin',
    ];

    protected function casts(): array
    {
        return [
            'wifi_only_downloads' => 'boolean',
        ];
    }

    public function getHasVaultPinAttribute(): bool
    {
        return ! empty($this->vault_pin_hash);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
