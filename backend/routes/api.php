<?php

use App\Http\Controllers\Api\V1\AdminController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\DownloadController;
use App\Http\Controllers\Api\V1\LibraryController;
use App\Http\Controllers\Api\V1\MediaController;
use App\Http\Controllers\Api\V1\PlaylistController;
use App\Http\Controllers\Api\V1\PresetController;
use App\Http\Controllers\Api\V1\SystemController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function (): void {
    // Public auth & health endpoints
    Route::post('/auth/guest', [AuthController::class, 'guest'])->middleware('throttle:30,1');
    Route::post('/auth/register', [AuthController::class, 'register'])->middleware('throttle:15,1');
    Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:20,1');
    Route::get('/system/health', [SystemController::class, 'health']);

    // Signed temporary streaming route (signature verified by controller)
    Route::get('/library/{id}/download', [LibraryController::class, 'download'])
        ->name('api.v1.library.download');
    Route::get('/library/{id}/thumbnail', [LibraryController::class, 'thumbnail']);
    Route::get('/playlists/{id}/zip', [PlaylistController::class, 'downloadZip'])
        ->name('api.v1.playlists.zip');

    // Internal Media Engine callbacks
    Route::middleware('internal.token')->prefix('internal')->group(function (): void {
        Route::post('/jobs/{id}/progress', [DownloadController::class, 'internalProgress']);
    });

    // Authenticated user endpoints
    Route::middleware(['auth:sanctum', 'throttle:api'])->group(function (): void {
        Route::get('/auth/me', [AuthController::class, 'me']);
        Route::put('/auth/profile', [AuthController::class, 'updateProfile']);
        Route::put('/auth/password', [AuthController::class, 'updatePassword']);
        Route::post('/auth/logout', [AuthController::class, 'logout']);

        Route::get('/media/providers', [MediaController::class, 'providers']);
        Route::post('/media/analyze', [MediaController::class, 'analyze']);
        Route::get('/media/check-duplicate', [DownloadController::class, 'checkDuplicate']);

        Route::get('/downloads', [DownloadController::class, 'index']);
        Route::get('/downloads/stream-token', [DownloadController::class, 'streamToken']);
        Route::post('/downloads', [DownloadController::class, 'store']);
        Route::get('/downloads/{id}', [DownloadController::class, 'show']);
        Route::post('/downloads/{id}/pause', [DownloadController::class, 'pause']);
        Route::post('/downloads/{id}/resume', [DownloadController::class, 'resume']);
        Route::post('/downloads/{id}/retry', [DownloadController::class, 'retry']);
        Route::post('/downloads/{id}/cancel', [DownloadController::class, 'cancel']);

        Route::get('/library', [LibraryController::class, 'index']);
        Route::post('/library/{id}/signed-url', [LibraryController::class, 'signedUrl']);
        Route::get('/library/{id}/metadata', [LibraryController::class, 'metadata']);
        Route::get('/library/{id}/subtitle', [LibraryController::class, 'subtitle']);
        Route::post('/library/{id}/convert', [LibraryController::class, 'convert']);
        Route::put('/library/{id}/tags', [LibraryController::class, 'updateTags']);
        Route::post('/library/{id}/lock', [LibraryController::class, 'toggleLock']);
        Route::delete('/library/{id}', [LibraryController::class, 'destroy']);

        Route::get('/playlists', [PlaylistController::class, 'index']);
        Route::post('/playlists/batch', [PlaylistController::class, 'batch']);
        Route::post('/playlists/{id}/retry-failed', [PlaylistController::class, 'retryFailed']);
        Route::post('/playlists/{id}/zip-url', [PlaylistController::class, 'zipUrl']);

        Route::get('/presets', [PresetController::class, 'index']);
        Route::post('/presets', [PresetController::class, 'store']);
        Route::delete('/presets/{id}', [PresetController::class, 'destroy']);

        Route::get('/dashboard/statistics', [DashboardController::class, 'statistics']);
        Route::get('/history', [DashboardController::class, 'history']);
        Route::put('/settings', [DashboardController::class, 'updateSettings']);
        Route::post('/vault/pin', [DashboardController::class, 'setVaultPin']);
        Route::post('/vault/verify', [DashboardController::class, 'verifyVaultPin']);
        Route::delete('/vault/pin', [DashboardController::class, 'clearVaultPin']);

        // Admin RBAC endpoints
        Route::middleware('role:admin')->prefix('admin')->group(function (): void {
            Route::get('/overview', [AdminController::class, 'overview']);
            Route::put('/providers/{id}', [AdminController::class, 'updateProvider']);
            Route::put('/settings', [AdminController::class, 'updateSettings']);
            Route::put('/users/{id}/role', [AdminController::class, 'updateUserRole']);
            Route::put('/users/{id}/toggle-active', [AdminController::class, 'toggleUserActive']);
            Route::put('/roles/{id}/permissions', [AdminController::class, 'updateRolePermissions']);
            Route::post('/storage/cleanup', [AdminController::class, 'cleanupStorage']);
            Route::post('/failed-jobs/{id}/retry', [AdminController::class, 'retryFailedJob']);
            Route::delete('/failed-jobs', [AdminController::class, 'clearFailedJobs']);
        });
    });
});
