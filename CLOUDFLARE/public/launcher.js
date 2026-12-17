(function () {
    'use strict';
    const QCC_HOST = '192.168.192.232';
    const host = location.hostname.toLowerCase();
    if (!['odoo.yodawy.com', 'portal.yodawy.com', QCC_HOST].includes(host)) return;
    const currentScriptUrl = document.currentScript?.src;
    if (!currentScriptUrl) return;
    let workerOrigin;
    try {
        const source = new URL(currentScriptUrl, location.href);
        if (!source.hostname.startsWith('yodawy-dashboard') || !source.hostname.endsWith('.workers.dev')) return;
        workerOrigin = source.origin;
    } catch {
        return;
    }
    const showMessage = message => {
        let node = document.getElementById('yd-launcher-error');
        if (!node) {
            node = document.createElement('div');
            node.id = 'yd-launcher-error';
            node.setAttribute('role', 'alert');
            node.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;padding:14px 18px;border-radius:8px;background:#68465f;color:#fff;font:600 13px Arial,sans-serif;box-shadow:0 4px 18px #0003;max-width:min(420px,calc(100vw - 40px))';
            (document.body || document.documentElement).append(node);
        }
        node.textContent = message;
        setTimeout(() => node.remove(), 7000);
    };
    const inject = src => new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = () => { script.remove(); resolve(); };
        script.onerror = () => { script.remove(); reject(new Error('RUNTIME_ASSET_FAILED')); };
        (document.head || document.documentElement).append(script);
    });

    // Qtopia (QCC) page: register this tab as a calling device, then start the call bridge.
    // The bridge only talks to the Worker's /api/ctopia/* routes.
    if (host === QCC_HOST) {
        const page = location.pathname.toLowerCase().replace(/\/index\.php$/, '').replace(/\/+$/, '');
        if (!['/qcc/qcc.php', '/qcc/webrtcphone'].includes(page)) {
            showMessage('Open the Qtopia page, then click the bookmark again.');
            return;
        }
        if (window.__YD_CTOPIA_CALL_BRIDGE__ || window.__YD_CTOPIA_LAUNCHER__) return;
        window.__YD_CTOPIA_LAUNCHER__ = true;
        (async () => {
            try {
                const response = await fetch(workerOrigin + '/api/ctopia/device', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: '{}',
                    cache: 'no-store',
                    credentials: 'omit'
                });
                const device = await response.json().catch(() => ({}));
                if (!response.ok || !/^CT-[A-F0-9]{24}$/.test(String(device.deviceId || '')) || !/^[a-f0-9]{64}$/i.test(String(device.deviceToken || ''))) throw new Error(device.error || 'CTOPIA_DEVICE_FAILED');
                Object.defineProperty(window, '__YD_CTOPIA_DEVICE__', { value: { deviceId: device.deviceId, deviceToken: device.deviceToken }, configurable: true });
                await inject(workerOrigin + '/runtime/ctopia-call-bridge.js?v=20261217-qcc-launcher-v1');
                if (!window.__YD_CTOPIA_CALL_BRIDGE__) throw new Error('CTOPIA_BRIDGE_NOT_STARTED');
            } catch {
                showMessage('Qtopia could not connect. Reload the Qtopia page and click the bookmark again.');
            } finally {
                window.__YD_CTOPIA_LAUNCHER__ = false;
            }
        })();
        return;
    }

    if (window.__YD_CLOUD_LAUNCHER__) return;
    window.__YD_CLOUD_LAUNCHER__ = true;
    inject(workerOrigin + '/bookmark-bootstrap.js?v=20261211-odoo-material-v36')
        .then(() => { window.__YD_CLOUD_LAUNCHER__ = false; })
        .catch(() => {
            window.__YD_CLOUD_LAUNCHER__ = false;
            showMessage('YODAWY TOOLS COULD NOT START. PLEASE TRY AGAIN.');
        });
})();
