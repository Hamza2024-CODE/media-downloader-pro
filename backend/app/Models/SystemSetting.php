<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SystemSetting extends Model
{
    protected $fillable = ['key', 'value', 'type', 'description'];

    public static function getValue(string $key, mixed $default = null): mixed
    {
        $record = static::query()->where('key', $key)->first();
        if (! $record) {
            return $default;
        }
        return match ($record->type) {
            'int', 'integer' => (int) $record->value,
            'bool', 'boolean' => filter_var($record->value, FILTER_VALIDATE_BOOLEAN),
            'json' => json_decode((string) $record->value, true),
            default => $record->value,
        };
    }

    public static function setValue(string $key, mixed $value, string $type = 'string'): void
    {
        static::query()->updateOrCreate(
            ['key' => $key],
            [
                'value' => is_array($value) ? json_encode($value) : (string) $value,
                'type' => $type,
            ]
        );
    }
}
