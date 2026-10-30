# S1-07.1C Operations, Monitoring & Observability

## 1. Production Health Probes
A dedicated, lightweight status probe is exposed for observability agents and load balancers:
- **Endpoint**: `GET /app/calendar/stream/status`
- **Output**:
```json
{
  "status": "healthy",
  "driver": "database_and_redis",
  "tenant_id": 1,
  "branch_id": 1,
  "channel": "dentra:calendar:events:1:1",
  "redis_connected": true,
  "database_connected": true,
  "recent_events_count_24h": 42,
  "max_event_id": 1085
}
```

## 2. Retention & Pruning Lifecycle
To prevent unbounded table growth in `calendar_change_events` and `appointment_idempotency_keys`:
- **Artisan Command**: `php artisan calendar:prune-changes --days=7`
- **Scheduled Frequency**: Daily at 02:00 UTC via Laravel Task Scheduler (`routes/console.php`):
```php
Schedule::command('calendar:prune-changes --days=7')->dailyAt('02:00');
```
- **Pruning Behavior**:
  - Deletes `calendar_change_events` records older than 7 days.
  - Deletes expired `appointment_idempotency_keys` records.
  - Emits summary metric logs with counts of purged records.

## 3. Reverse Proxy & CDN Configuration (Cloudflare / Nginx)
When deploying through Nginx or Dokploy/VPS:
```nginx
location /app/calendar/stream {
    proxy_pass http://dentra_backend;
    proxy_http_version 1.1;
    proxy_set_header Connection '';
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 60s;
    chunked_transfer_encoding on;
}
```
*Note*: Cloudflare proxy preserves SSE streams as long as `Content-Type: text/event-stream` and periodic heartbeats are emitted.

