/* DENTRA Web Push Service Worker (Task 4.8) */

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

self.addEventListener('install', function (event) {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', function (event) {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
    var defaultTitle = 'New Clinic Update';
    var defaultBody = 'You have a new update in Xoftware Clinic.';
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

    var targetUrl = sanitizeInternalAppUrl(
        payload.click_url || (notificationId ? '/app/notifications?open=' + notificationId : '/app/notifications')
    );

    // Strictly prevent any unintended clinical text; always keep generic wording.
    var title = typeof payload.title === 'string' && payload.title.trim() === 'New Clinic Update'
        ? payload.title.trim()
        : defaultTitle;
    var body = typeof payload.body === 'string' && payload.body.trim() === 'You have a new update in Xoftware Clinic.'
        ? payload.body.trim()
        : defaultBody;

    var tag = notificationId
        ? 'dentra-notification-' + notificationId
        : 'dentra-notification-' + (typeof payload.category === 'string' ? payload.category.replace(/[^a-z0-9_-]/gi, '') : 'general');

    event.waitUntil(
        self.registration.showNotification(title, {
            body: body,
            tag: tag,
            renotify: false,
            data: {
                url: targetUrl,
                notification_id: notificationId,
            },
        })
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
