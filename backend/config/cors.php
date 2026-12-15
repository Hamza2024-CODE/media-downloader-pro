<?php

return [
    'paths' => ['api/*', 'sanctum/csrf-cookie'],
    'allowed_methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    'allowed_origins' => [
        env('FRONTEND_URL', 'http://localhost:8088'),
        'http://localhost:5173',
        'http://localhost',
        'https://localhost',
        'capacitor://localhost',
    ],
    'allowed_origins_patterns' => ['#^http://192\.168\.\d+\.\d+(:\d+)?$#', '#^http://10\.\d+\.\d+\.\d+(:\d+)?$#'],
    'allowed_headers' => ['*'],
    'exposed_headers' => ['Content-Disposition'],
    'max_age' => 0,
    'supports_credentials' => true,
];
