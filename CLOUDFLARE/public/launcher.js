(function (PAGE) {
    'use strict';
    const API = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev';
    const host = PAGE.location.hostname.toLowerCase();
    const path = PAGE.location.pathname || '/';
    const supportedHosts = ['odoo.yodawy.com', 'portal.yodawy.com', '192.168.192.232'];
    if (!supportedHosts.includes(host) || PAGE.__YD_CLOUD_LAUNCHER__) return;
    PAGE.__YD_CLOUD_LAUNCHER__ = true;
    const release = () => { PAGE.__YD_CLOUD_LAUNCHER__ = false; };
    const matchesPath = rules => Array.isArray(rules) && rules.some(rule => {
        const value = String(rule || '');
        if (value === '/*') return true;
        if (!value.endsWith('*')) return path === value;
        const prefix = value.slice(0, -1);
        return path.startsWith(prefix) || prefix.endsWith('/') && path === prefix.slice(0, -1);
    });
    const showError = message => {
        let node = PAGE.document.getElementById('yd-launcher-error');
        if (!node) {
            node = PAGE.document.createElement('div');
            node.id = 'yd-launcher-error';
            node.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;padding:14px 18px;border-radius:8px;background:#68465f;color:#fff;font:600 13px Arial,sans-serif;box-shadow:0 4px 18px #0003;max-width:min(420px,calc(100vw - 40px))';
            (PAGE.document.body || PAGE.document.documentElement).append(node);
        }
        node.textContent = message;
        PAGE.setTimeout(() => node.remove(), 7000);
    };
    const inject = (src, onload) => new Promise((resolve, reject) => {
        const script = PAGE.document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = () => {
            script.remove();
            try { onload?.(); resolve(true); } catch (error) { reject(error); }
        };
        script.onerror = () => {
            script.remove();
            reject(new Error('RUNTIME_ASSET_FAILED'));
        };
        (PAGE.document.head || PAGE.document.documentElement).append(script);
    });
    const run = async () => {
        try {
            const response = await PAGE.fetch(API + '/site-access.json', { cache: 'no-store', credentials: 'omit' });
            if (!response.ok) throw new Error('SITE_ACCESS_UNAVAILABLE');
            const config = await response.json();
            const site = (config.sites || []).find(item => String(item.host || '').toLowerCase() === host);
            if (config.enabled !== true || site?.enabled !== true || !Array.isArray(site.protocols) || !site.protocols.includes(PAGE.location.protocol) || !matchesPath(site.paths)) return;
            if (host === '192.168.192.232') {
                if (PAGE.__YD_CTOPIA_CALL_BRIDGE__) return;
                const paired = await PAGE.fetch(API + '/api/ctopia/device', {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: '{}',
                    cache: 'no-store',
                    credentials: 'omit'
                });
                const device = await paired.json().catch(() => ({}));
                if (!paired.ok || !/^CT-[A-F0-9]{24}$/.test(String(device.deviceId || '')) || !/^[a-f0-9]{64}$/i.test(String(device.deviceToken || ''))) throw new Error(device.error || 'CTOPIA_DEVICE_PAIRING_FAILED');
                Object.defineProperty(PAGE, '__YD_CTOPIA_DEVICE__', { value: { deviceId: device.deviceId, deviceToken: device.deviceToken }, configurable: true });
                await inject(API + '/runtime/ctopia-call-bridge.js', () => {
                    if (!PAGE.__YD_CTOPIA_CALL_BRIDGE__) throw new Error('CTOPIA_BRIDGE_NOT_STARTED');
                });
                return;
            }
            await inject(API + '/bookmark-bootstrap.js');
        } catch (error) {
            showError(host === '192.168.192.232' ? 'CTOPIA could not connect. Reload the QCC page and try again.' : 'YODAWY TOOLS COULD NOT START. PLEASE TRY AGAIN.');
        } finally {
            release();
        }
    };
    void run();
})(window);
