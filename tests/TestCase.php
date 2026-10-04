<?php

namespace Tests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();

        parent::tearDown();
    }
}
