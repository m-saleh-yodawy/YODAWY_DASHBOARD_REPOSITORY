'use strict';

// Bridge between the Odoo page (the Screenshot tool) and the extension background.
// The page sees only a marker attribute and the replies to its own requests.

(() => {
    const ORIGIN = 'https://odoo.yodawy.com';
    if (location.origin !== ORIGIN || window.top !== window) return;

    const VERSION = chrome.runtime.getManifest().version;
    const mark = () => document.documentElement?.setAttribute('data-yd-screenshot-helper', VERSION);
    mark();
    if (!document.documentElement) document.addEventListener('DOMContentLoaded', mark, { once: true });

    window.addEventListener('message', event => {
        if (event.source !== window || event.origin !== ORIGIN) return;
        const data = event.data;
        if (!data || data.type !== 'yd-screenshot-helper:capture' || typeof data.id !== 'string') return;

        const reply = payload => window.postMessage({ type: 'yd-screenshot-helper:result', id: data.id, ...payload }, ORIGIN);
        try {
            chrome.runtime.sendMessage({ type: 'yd-screenshot-capture' }, response => {
                if (chrome.runtime.lastError) {
                    reply({ ok: false, error: 'SCREENSHOT_HELPER_UNAVAILABLE' });
                    return;
                }
                reply(response && typeof response === 'object' ? response : { ok: false, error: 'SCREENSHOT_HELPER_FAILED' });
            });
        } catch {
            // The extension was updated or removed while the page stayed open.
            reply({ ok: false, error: 'SCREENSHOT_HELPER_UNAVAILABLE' });
        }
    });
})();
