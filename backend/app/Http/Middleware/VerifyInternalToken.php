<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class VerifyInternalToken
{
    public function handle(Request $request, Closure $next): Response
    {
        $provided = (string) $request->header('X-Internal-Token', '');
        $expected = (string) config('services.media_engine.token', '');

        if ($expected === '' || ! hash_equals($expected, $provided)) {
            return response()->json(['message' => 'Unauthorized internal callback.'], 401);
        }

        return $next($request);
    }
}
