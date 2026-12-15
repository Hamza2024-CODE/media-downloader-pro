<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DownloadHistory extends Model
{
    protected $table = 'download_history';

    protected $fillable = [
        'user_id',
        'download_job_id',
        'provider',
        'media_type',
        'target_format',
        'status',
        'file_size_bytes',
    ];
}
