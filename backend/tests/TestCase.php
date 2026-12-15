<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use RuntimeException;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        if (config('database.default') !== 'sqlite') {
            throw new RuntimeException(
                'Safety guard: Tests must run against sqlite (:memory:), never against live MySQL. '
                .'Run with DB_CONNECTION=sqlite DB_DATABASE=:memory:.'
            );
        }
    }
}
