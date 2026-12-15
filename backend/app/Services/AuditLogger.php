<?php

namespace App\Services;

use App\Models\AuditLog;
use Illuminate\Http\Request;

class AuditLogger
{
    public static function log(
        string $action,
        ?int $userId = null,
        ?string $actorEmail = null,
        ?Request $request = null,
        array $metadata = [],
    ): void {
        AuditLog::query()->create([
            'user_id' => $userId,
            'actor_email' => $actorEmail,
            'action' => $action,
            'ip_address' => $request?->ip(),
            'user_agent' => $request?->userAgent(),
            'metadata' => $metadata,
        ]);
    }
}
