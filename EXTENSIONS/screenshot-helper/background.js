'use strict';

// Captures the visible part of the Odoo tab that asked for it, and nothing else.
// Requests are accepted only from this extension's content script running in the top frame
// of an https://odoo.yodawy.com page that is the active tab of its window.

const ALLOWED_ORIGIN = 'https://odoo.yodawy.com';
const MIN_INTERVAL_MS = 600; // Chrome allows about two captures per second
let lastCapture = 0;

const isAllowedSender = sender => {
    if (!sender || sender.id !== chrome.runtime.id) return false;
    if (!sender.tab || sender.frameId !== 0) return false;
    try {
        return new URL(sender.url || sender.tab.url || '').origin === ALLOWED_ORIGIN;
    } catch {
        return false;
    }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'yd-screenshot-capture') return false;
    if (!isAllowedSender(sender)) {
        sendResponse({ ok: false, error: 'SCREENSHOT_HELPER_FORBIDDEN' });
        return false;
    }
    if (!sender.tab.active) {
        sendResponse({ ok: false, error: 'SCREENSHOT_HELPER_TAB_NOT_ACTIVE' });
        return false;
    }

    const wait = Math.max(0, lastCapture + MIN_INTERVAL_MS - Date.now());
    setTimeout(() => {
        lastCapture = Date.now();
        chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' })
            .then(dataUrl => sendResponse({ ok: true, dataUrl }))
            .catch(error => sendResponse({ ok: false, error: String(error?.message || 'SCREENSHOT_HELPER_FAILED') }));
    }, wait);
    return true; // respond asynchronously
});
