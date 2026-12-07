import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { URL } from 'node:url';

const PORT = Number.parseInt(process.env.SSE_PORT || '8080', 10);
const AUTH_BASE_URL = (process.env.SSE_AUTH_URL || 'http://web:8081').replace(/\/$/, '');
const REDIS_HOST = process.env.REDIS_HOST || 'redis';
const REDIS_PORT = Number.parseInt(process.env.REDIS_PORT || '6379', 10);
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || '';
const MAX_LIFETIME_SECONDS = Number.parseInt(process.env.SSE_GATEWAY_MAX_LIFETIME || '300', 10);
const RUNTIME_MAX_PER_USER = Number.parseInt(process.env.SSE_RUNTIME_MAX_PER_USER || '12', 10);
const CALENDAR_MAX_PER_USER = Number.parseInt(process.env.SSE_CALENDAR_MAX_PER_USER || '8', 10);

function resolveGatewaySecret() {
    if (process.env.SSE_GATEWAY_SECRET) {
        return process.env.SSE_GATEWAY_SECRET;
    }
    const appKey = process.env.APP_KEY || '';
    if (!appKey) {
        return '';
    }
    return crypto.createHmac('sha256', appKey).update('dentra-sse-gateway').digest('hex');
}

const GATEWAY_SECRET = resolveGatewaySecret();

/** @type {Map<string, Set<ClientConn>>} */
const channelClients = new Map();
/** @type {Map<number, Set<ClientConn>>} */
const userStreamCounts = {
    runtime: new Map(),
    calendar: new Map(),
};

/**
 * @typedef {{
 *   id: string,
 *   type: 'runtime' | 'calendar',
 *   channel: string,
 *   tenantId: number,
 *   branchId: number | null,
 *   userId: number,
 *   isOrgAdmin: boolean,
 *   activeBranchId: number | null,
 *   authorizedBranchIds: number[],
 *   cursor: number,
 *   res: http.ServerResponse,
 *   heartbeatTimer: NodeJS.Timeout,
 *   lifetimeTimer: NodeJS.Timeout,
 *   lastActiveMs: number,
 *   closed: boolean
 * }} ClientConn
 */

function trackChannel(map, key, client, add) {
    if (add) {
        let set = map.get(key);
        if (!set) {
            set = new Set();
            map.set(key, set);
        }
        set.add(client);
    } else {
        const set = map.get(key);
        if (set) {
            set.delete(client);
            if (set.size === 0) {
                map.delete(key);
            }
        }
    }
}

function closeClient(client) {
    if (client.closed) return;
    client.closed = true;
    clearInterval(client.heartbeatTimer);
    clearTimeout(client.lifetimeTimer);
    trackChannel(channelClients, client.channel, client, false);
    trackChannel(userStreamCounts[client.type], client.userId, client, false);
    if (!client.res.writableEnded) {
        try {
            client.res.end();
        } catch {
            // Ignore closed socket
        }
    }
}

function writeSseFrame(res, { id, event, data }) {
    if (res.writableEnded || res.destroyed) return false;
    let frame = '';
    if (id !== undefined && id !== null) {
        frame += `id: ${id}\n`;
    }
    if (event) {
        frame += `event: ${event}\n`;
    }
    const serialized = typeof data === 'string' ? data : JSON.stringify(data);
    frame += `data: ${serialized}\n\n`;
    try {
        res.write(frame);
        return true;
    } catch {
        return false;
    }
}

function normalizeRedisChannel(rawChannel) {
    const idx = rawChannel.indexOf('dentra:');
    return idx >= 0 ? rawChannel.slice(idx) : rawChannel;
}

function dispatchPubSubMessage(rawChannel, rawPayload) {
    const channel = normalizeRedisChannel(rawChannel);
    let parsed;
    try {
        parsed = JSON.parse(rawPayload);
    } catch {
        return;
    }

    if (channel.startsWith('dentra:sse:revoke')) {
        const targetType = parsed?.type;
        const targetId = Number(parsed?.id || 0);
        const scopedTenantId = parsed?.tenant_id ? Number(parsed.tenant_id) : null;
        const scopedBranchId = parsed?.branch_id ? Number(parsed.branch_id) : null;
        if (!targetId) return;
        for (const clients of channelClients.values()) {
            for (const client of clients) {
                const tenantMatch = scopedTenantId === null || client.tenantId === scopedTenantId;
                const branchMatch = scopedBranchId === null || client.activeBranchId === scopedBranchId;
                const match =
                    (targetType === 'user' && client.userId === targetId && tenantMatch && branchMatch) ||
                    (targetType === 'tenant' && client.tenantId === targetId);
                if (match) {
                    writeSseFrame(client.res, {
                        event: client.type === 'calendar' ? 'calendar.unauthorized' : 'auth_revoked',
                        data: { reason: parsed?.reason || 'authorization_changed' },
                    });
                    closeClient(client);
                }
            }
        }
        return;
    }

    const subscribers = channelClients.get(channel);
    if (!subscribers || subscribers.size === 0) return;

    for (const client of Array.from(subscribers)) {
        if (client.closed) continue;

        if (client.type === 'calendar') {
            const eventId = Number(parsed?.id || 0);
            if (eventId > 0 && eventId <= client.cursor) continue;
            if (eventId > client.cursor) client.cursor = eventId;

            const ok = writeSseFrame(client.res, {
                id: eventId || parsed?.data?.event_id,
                event: parsed?.event || 'calendar.changed',
                data: parsed?.data || parsed,
            });
            if (ok) {
                client.lastActiveMs = Date.now();
            } else {
                closeClient(client);
            }
        } else if (client.type === 'runtime') {
            const eventId = Number(parsed?.id || 0);
            if (eventId > 0 && eventId <= client.cursor) continue;

            // Mirror SseReconciliationService visibility rules: active branch isolates branch-scoped events even for org admins
            if (parsed?.user_id && Number(parsed.user_id) !== client.userId) continue;
            if (parsed?.branch_id) {
                const evBranchId = Number(parsed.branch_id);
                if (client.activeBranchId !== null) {
                    if (evBranchId !== client.activeBranchId) {
                        continue;
                    }
                } else if (!client.isOrgAdmin && !client.authorizedBranchIds.includes(evBranchId)) {
                    continue;
                }
            }
            if (eventId > client.cursor) client.cursor = eventId;

            const ok = writeSseFrame(client.res, {
                id: eventId || undefined,
                event: parsed?.event_type || 'message',
                data: parsed?.payload || {},
            });
            if (ok) {
                client.lastActiveMs = Date.now();
            } else {
                closeClient(client);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Zero-dependency Redis RESP2 Pub/Sub listener
// ---------------------------------------------------------------------------
function encodeRespCommand(args) {
    let out = `*${args.length}\r\n`;
    for (const arg of args) {
        const buf = Buffer.from(String(arg), 'utf8');
        out += `$${buf.length}\r\n${buf.toString('utf8')}\r\n`;
    }
    return out;
}

function createRespParser(onValue) {
    let buffer = Buffer.alloc(0);

    function tryParseAt(offset) {
        if (offset >= buffer.length) return null;
        const prefix = String.fromCharCode(buffer[offset]);
        const lineEnd = buffer.indexOf('\r\n', offset);
        if (lineEnd === -1) return null;

        if (prefix === '+' || prefix === '-' || prefix === ':') {
            const raw = buffer.slice(offset + 1, lineEnd).toString('utf8');
            return { value: prefix === ':' ? Number(raw) : raw, nextOffset: lineEnd + 2 };
        }

        if (prefix === '$') {
            const len = Number.parseInt(buffer.slice(offset + 1, lineEnd).toString('utf8'), 10);
            if (len === -1) return { value: null, nextOffset: lineEnd + 2 };
            const bodyStart = lineEnd + 2;
            const bodyEnd = bodyStart + len;
            if (buffer.length < bodyEnd + 2) return null;
            return {
                value: buffer.slice(bodyStart, bodyEnd).toString('utf8'),
                nextOffset: bodyEnd + 2,
            };
        }

        if (prefix === '*') {
            const count = Number.parseInt(buffer.slice(offset + 1, lineEnd).toString('utf8'), 10);
            if (count <= 0) return { value: [], nextOffset: lineEnd + 2 };
            const items = [];
            let cur = lineEnd + 2;
            for (let i = 0; i < count; i++) {
                const elem = tryParseAt(cur);
                if (!elem) return null;
                items.push(elem.value);
                cur = elem.nextOffset;
            }
            return { value: items, nextOffset: cur };
        }

        return { value: null, nextOffset: lineEnd + 2 };
    }

    return (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        while (buffer.length > 0) {
            const parsed = tryParseAt(0);
            if (!parsed) break;
            buffer = buffer.slice(parsed.nextOffset);
            onValue(parsed.value);
        }
    };
}

let redisConnected = false;
let redisReconnectMs = 500;
let activeRedisSocket = null;
let draining = false;

function connectRedisSubscriber() {
    if (draining) return;
    const socket = net.createConnection({ host: REDIS_HOST, port: REDIS_PORT });
    activeRedisSocket = socket;
    socket.setKeepAlive(true, 15000);

    const feed = createRespParser((msg) => {
        if (Array.isArray(msg) && msg[0] === 'pmessage' && msg.length >= 4) {
            dispatchPubSubMessage(String(msg[2] || ''), String(msg[3] || ''));
        }
    });

    socket.on('connect', () => {
        redisConnected = true;
        redisReconnectMs = 500;
        if (REDIS_PASSWORD) {
            socket.write(encodeRespCommand(['AUTH', REDIS_PASSWORD]));
        }
        socket.write(encodeRespCommand(['PSUBSCRIBE', '*dentra:*']));
    });

    socket.on('data', feed);

    const scheduleReconnect = () => {
        redisConnected = false;
        if (draining) return;
        const delay = redisReconnectMs;
        redisReconnectMs = Math.min(redisReconnectMs * 2, 10000);
        setTimeout(connectRedisSubscriber, delay);
    };

    socket.on('error', (err) => {
        console.error('[dentra-sse] Redis subscriber error:', err.message);
    });
    socket.on('close', scheduleReconnect);
}

connectRedisSubscriber();

// ---------------------------------------------------------------------------
// Internal Laravel auth subrequest (~15ms, non-blocking)
// ---------------------------------------------------------------------------
function authorizeStream(streamType, req, parsedUrl) {
    return new Promise((resolve) => {
        const targetPath =
            streamType === 'calendar'
                ? `/internal/sse/authorize/calendar${parsedUrl.search}`
                : `/internal/sse/authorize/runtime${parsedUrl.search}`;

        const targetUrl = new URL(targetPath, AUTH_BASE_URL);
        const headers = {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-Sse-Gateway-Secret': GATEWAY_SECRET,
        };

        for (const key of [
            'host',
            'cookie',
            'authorization',
            'last-event-id',
            'x-forwarded-proto',
            'x-forwarded-host',
            'x-forwarded-port',
            'x-forwarded-for',
            'user-agent',
        ]) {
            if (req.headers[key] !== undefined) {
                headers[key] = req.headers[key];
            }
        }

        const subReq = http.request(
            targetUrl,
            {
                method: 'GET',
                headers,
                timeout: 8000,
            },
            (subRes) => {
                const chunks = [];
                subRes.on('data', (c) => chunks.push(c));
                subRes.on('end', () => {
                    const body = Buffer.concat(chunks).toString('utf8');
                    resolve({
                        status: subRes.statusCode || 502,
                        contentType: subRes.headers['content-type'] || 'application/json',
                        body,
                    });
                });
            }
        );

        subReq.on('timeout', () => {
            subReq.destroy();
            resolve({
                status: 504,
                contentType: 'application/json',
                body: JSON.stringify({ error: 'AUTH_TIMEOUT', message: 'Upstream authorization timed out.' }),
            });
        });

        subReq.on('error', (err) => {
            resolve({
                status: 502,
                contentType: 'application/json',
                body: JSON.stringify({ error: 'AUTH_UNREACHABLE', message: err.message }),
            });
        });

        subReq.end();
    });
}

// ---------------------------------------------------------------------------
// HTTP SSE Gateway Server
// ---------------------------------------------------------------------------
const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = parsedUrl.pathname;

    if (pathname === '/healthz') {
        const healthy = redisConnected && !draining;
        res.writeHead(healthy ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: healthy, redis: redisConnected, draining }));
        return;
    }

    if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }));
        return;
    }

    let streamType = null;
    if (pathname === '/api/v1/sse') {
        streamType = 'runtime';
        // Security Gate 2: Reject credentials in URL query string immediately
        if (parsedUrl.searchParams.has('token') || parsedUrl.searchParams.has('bearer')) {
            res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' });
            res.end(
                JSON.stringify({
                    message: 'Credentials in URL parameters are strictly prohibited. Use secure session cookies or standard Authorization header.',
                })
            );
            return;
        }
    } else if (pathname === '/app/calendar/stream' || pathname === '/calendar/stream') {
        streamType = 'calendar';
    } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'NOT_FOUND' }));
        return;
    }

    const authResult = await authorizeStream(streamType, req, parsedUrl);
    if (authResult.status !== 200) {
        res.writeHead(authResult.status, {
            'Content-Type': authResult.contentType,
            'Cache-Control': 'no-store, private',
        });
        res.end(authResult.body);
        return;
    }

    let authData;
    try {
        authData = JSON.parse(authResult.body);
    } catch {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'INVALID_AUTH_PAYLOAD' }));
        return;
    }

    if (!authData?.authorized) {
        res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store, private' });
        res.end(JSON.stringify({ error: 'UNAUTHORIZED' }));
        return;
    }

    const userId = Number(authData.user_id || 0);
    const tenantId = Number(authData.tenant_id || 0);
    const branchId = authData.branch_id !== null && authData.branch_id !== undefined ? Number(authData.branch_id) : null;
    const perUserCap = streamType === 'calendar' ? CALENDAR_MAX_PER_USER : RUNTIME_MAX_PER_USER;

    // Protect per-user stream budget cleanly in memory without touching Redis keys on every tick
    const existingSet = userStreamCounts[streamType].get(userId);
    if (existingSet && existingSet.size >= perUserCap) {
        // Evict the oldest idle stream (e.g. half-open tab after mobile network switch)
        const oldest = existingSet.values().next().value;
        if (oldest) closeClient(oldest);
    }

    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, private, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
    });

    if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
    }

    let cursor = Number(authData.cursor ?? authData.last_event_id ?? 0);

    if (streamType === 'calendar') {
        res.write(`retry: ${Number(authData.retry_ms || 1500)}\n\n`);
        if (authData.resync) {
            writeSseFrame(res, { id: cursor, event: 'calendar.resync_required', data: { reason: authData.resync } });
        }
        writeSseFrame(res, {
            id: cursor,
            event: 'calendar.ready',
            data: { cursor, resync: Boolean(authData.resync) },
        });
        for (const ev of authData.initial_events || []) {
            const evId = Number(ev.event_id || 0);
            if (evId > cursor) cursor = evId;
            writeSseFrame(res, { id: evId || undefined, event: 'calendar.changed', data: ev });
        }
    } else {
        res.write(`retry: ${Number(authData.retry_ms || 3000)}\n`);
        res.write(': connected\n\n');
        if (authData.reconciliation_required) {
            writeSseFrame(res, {
                event: 'reconciliation_required',
                data: authData.reconciliation_required,
            });
        } else {
            for (const ev of authData.initial_events || []) {
                const evId = Number(ev.id || 0);
                if (evId > cursor) cursor = evId;
                writeSseFrame(res, {
                    id: evId || undefined,
                    event: ev.event_type || 'message',
                    data: ev.payload || {},
                });
            }
        }
        res.write(': heartbeat\n\n');
    }

    const channel =
        streamType === 'calendar'
            ? `dentra:calendar:tenant:${tenantId}:branch:${branchId}`
            : `dentra:sse:tenant:${tenantId}`;

    const heartbeatSec = Math.max(5, Number(authData.heartbeat_seconds || 15));
    const client = {
        id: `${streamType}:${userId}:${Date.now()}:${Math.random().toString(16).slice(2, 8)}`,
        type: streamType,
        channel,
        tenantId,
        branchId,
        userId,
        isOrgAdmin: Boolean(authData.is_org_admin),
        activeBranchId: authData.active_branch_id !== null && authData.active_branch_id !== undefined ? Number(authData.active_branch_id) : null,
        authorizedBranchIds: Array.isArray(authData.authorized_branch_ids)
            ? authData.authorized_branch_ids.map(Number)
            : [],
        cursor,
        res,
        lastActiveMs: Date.now(),
        closed: false,
        heartbeatTimer: null,
        lifetimeTimer: null,
    };

    client.heartbeatTimer = setInterval(() => {
        if (client.closed) return;
        if (Date.now() - client.lastActiveMs >= heartbeatSec * 1000) {
            try {
                res.write(': heartbeat\n\n');
                client.lastActiveMs = Date.now();
            } catch {
                closeClient(client);
            }
        }
    }, Math.min(heartbeatSec * 1000, 15000));

    client.lifetimeTimer = setTimeout(() => {
        if (client.closed) return;
        if (client.type === 'calendar') {
            writeSseFrame(res, {
                id: client.cursor,
                event: 'calendar.rotate',
                data: { reason: 'lifetime' },
            });
        } else {
            try {
                res.write(`: cycle_reconnect cursor: ${client.cursor}\n\n`);
            } catch {
                // ignore
            }
        }
        closeClient(client);
    }, MAX_LIFETIME_SECONDS * 1000);

    trackChannel(channelClients, channel, client, true);
    trackChannel(userStreamCounts[streamType], userId, client, true);

    req.on('close', () => closeClient(client));
    res.on('close', () => closeClient(client));
    res.on('error', () => closeClient(client));
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(PORT, '0.0.0.0', () => {
    console.log(`[dentra-sse] Async SSE Gateway listening on :${PORT}`);
});

function gracefulShutdown(signal) {
    if (draining) return;
    draining = true;
    console.log(`[dentra-sse] Received ${signal}; draining SSE clients cleanly...`);

    for (const subscribers of channelClients.values()) {
        for (const client of Array.from(subscribers)) {
            if (client.type === 'calendar') {
                writeSseFrame(client.res, {
                    id: client.cursor,
                    event: 'calendar.rotate',
                    data: { reason: 'shutdown' },
                });
            } else {
                try {
                    client.res.write(`: cycle_reconnect cursor: ${client.cursor}\n\n`);
                } catch {
                    // ignore closed socket
                }
            }
            closeClient(client);
        }
    }

    const forceTimer = setTimeout(() => process.exit(0), 5000);
    forceTimer.unref();

    server.close(() => {
        try {
            activeRedisSocket?.destroy();
        } catch {
            // ignore
        }
        process.exit(0);
    });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
