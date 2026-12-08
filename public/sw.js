/* DENTRA Web Push Service Worker (Task 4.8) */

var FORBIDDEN_PHI_PATTERN = /\b(patient|diagnosis|caries|extraction|root\s*canal|prescription|medical\s*history|treatment|procedure|dr\.)\b/i;

function sanitizeInternalAppUrl(rawUrl) {
    if (typeof rawUrl !== 'string') {
        return '/app/notifications';
    }
    var trimmed = rawUrl.trim();
    if (!trimmed.startsWith('/app/') || trimmed.startsWith('//') || trimmed.indexOf('\\') !== -1) {
        return '/app/notifications';
    }
    return trimmed;
}

function sanitizeSafeIconUrl(rawUrl, fallbackPath) {
    if (typeof rawUrl !== 'string') {
        return fallbackPath;
    }
    var trimmed = rawUrl.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.indexOf('\\') !== -1) {
        return fallbackPath;
    }
    return trimmed;
}

function isSafePushCopy(value, maxLength) {
    if (typeof value !== 'string') {
        return false;
    }
    var trimmed = value.trim();
    if (!trimmed || trimmed.length > maxLength) {
        return false;
    }
    if (/[<>]/.test(trimmed) || /\S+@\S+\.\S+/.test(trimmed) || /\d{7,}/.test(trimmed)) {
        return false;
    }
    if (FORBIDDEN_PHI_PATTERN.test(trimmed)) {
        return false;
    }
    return true;
}

function resolveCategoryFallback(category) {
    switch (category) {
        case 'appointments':
            return { title: 'Appointment Update', body: 'You have a new appointment update in your clinic.' };
        case 'availability':
            return { title: 'Availability Update', body: 'You have a new availability update in your clinic.' };
        case 'followups':
            return { title: 'Follow-Up Reminder', body: 'You have a follow-up update in your clinic.' };
        case 'billing':
            return { title: 'Billing Update', body: 'You have a new billing update in your clinic.' };
        case 'tasks':
            return { title: 'Team Task Update', body: 'You have a new action item update in your clinic.' };
        case 'deliveries':
            return { title: 'Message Delivery Alert', body: 'A message delivery requires review in your clinic.' };
        case 'security':
            return { title: 'Security Alert', body: 'A security alert requires review in your clinic.' };
        default:
            return { title: 'Clinic Notification', body: 'You have a new notification in your clinic.' };
    }
}

self.addEventListener('install', function (event) {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function (event) {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
    var payload = {};

    if (event.data) {
        try {
            var parsed = event.data.json();
            if (parsed && typeof parsed === 'object') {
                payload = parsed;
            }
        } catch (err) {
            payload = {};
        }
    }

    var notificationId = typeof payload.notification_id === 'number' && Number.isFinite(payload.notification_id)
        ? payload.notification_id
        : null;
    var tenantId = typeof payload.tenant_id === 'number' && Number.isFinite(payload.tenant_id)
        ? payload.tenant_id
        : null;
    var rawCategory = typeof payload.category === 'string'
        ? payload.category.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '')
        : 'general';
    var category = rawCategory || 'general';
    var priority = typeof payload.priority === 'string' ? payload.priority.trim().toLowerCase() : 'normal';
    var fallback = resolveCategoryFallback(category);

    var targetUrl = sanitizeInternalAppUrl(
        payload.click_url || (notificationId ? '/app/notifications?open=' + notificationId : '/app/notifications')
    );

    // Zero-PHI defense-in-depth: accept privacy-safe server copy and reject clinical/patient strings.
    var title = isSafePushCopy(payload.title, 90) ? payload.title.trim() : fallback.title;
    var body = isSafePushCopy(payload.body, 200) ? payload.body.trim() : fallback.body;
    var icon = sanitizeSafeIconUrl(payload.icon, '/images/pwa/icon-192.png');
    var badge = sanitizeSafeIconUrl(payload.badge, '/images/pwa/favicon-48x48.png');

    var tag = notificationId
        ? 'dentra-notification-' + notificationId
        : 'dentra-t' + (tenantId !== null ? tenantId : '0') + '-' + category;

    var vibratePattern = priority === 'urgent' ? [220, 100, 220, 100, 220] : [180, 80, 180];

    var notifyClientsPromise = self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (windowClients) {
        for (var i = 0; i < windowClients.length; i++) {
            var client = windowClients[i];
            try {
                var clientUrl = new URL(client.url);
                if (clientUrl.origin === self.location.origin && typeof client.postMessage === 'function') {
                    client.postMessage({
                        type: 'dentra:push-received',
                        tenant_id: tenantId,
                        notification_id: notificationId,
                        category: category,
                        priority: priority,
                        title: title,
                        body: body,
                        url: targetUrl,
                    });
                }
            } catch (err) {
                // Ignore client notification failures
            }
        }
    });

    event.waitUntil(
        Promise.all([
            self.registration.showNotification(title, {
                body: body,
                icon: icon,
                badge: badge,
                tag: tag,
                renotify: true,
                silent: false,
                vibrate: vibratePattern,
                data: {
                    url: targetUrl,
                    notification_id: notificationId,
                    tenant_id: tenantId,
                },
            }),
            notifyClientsPromise,
        ])
    );
});

self.addEventListener('notificationclick', function (event) {
    event.notification.close();

    var notificationData = event.notification && event.notification.data ? event.notification.data : {};
    var targetPath = sanitizeInternalAppUrl(notificationData.url);
    var targetFullUrl = new URL(targetPath, self.location.origin).href;

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (windowClients) {
            for (var i = 0; i < windowClients.length; i++) {
                var client = windowClients[i];
                try {
                    var clientUrl = new URL(client.url);
                    if (clientUrl.origin === self.location.origin && 'focus' in client) {
                        if (clientUrl.pathname.startsWith('/app/') && typeof client.postMessage === 'function') {
                            client.postMessage({
                                type: 'dentra:push-navigate',
                                url: targetPath,
                                notification_id: notificationData.notification_id || null,
                            });
                            return client.focus();
                        }
                        if (typeof client.navigate === 'function') {
                            return client.navigate(targetFullUrl).then(function (navigated) {
                                return navigated ? navigated.focus() : undefined;
                            });
                        }
                    }
                } catch (err) {
                    // Continue scanning remaining clients
                }
            }

            if (self.clients.openWindow) {
                return self.clients.openWindow(targetFullUrl);
            }
            return undefined;
        })
    );
});

self.addEventListener('notificationclose', function () {
    // Graceful dismissal handler
});
