window.__dentraDeferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    window.__dentraDeferredInstallPrompt = event;
});
window.addEventListener('appinstalled', function () {
    window.__dentraDeferredInstallPrompt = null;
});
