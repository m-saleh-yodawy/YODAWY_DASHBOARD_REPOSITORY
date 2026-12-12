// @name         CTOPIA Call
// @version      1
// @author       Mohamed Saleh
// @description  Send Odoo customer phone numbers to the active CTOPIA QCC session through the Development Worker.
// @match        https://odoo.yodawy.com/web*
// @grant        none

(function (PAGE) {
    'use strict';
    const TOOL_ID = 'TOOL-025';
    const registry = PAGE.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID]) return;
    const API = PAGE.YODAWY_CLOUD_CONTEXT?.request;
    if (typeof API !== 'function') throw new Error('CTOPIA Call requires the authenticated YODAWY Development Dashboard bookmarklet.');
    const DEVICE_KEY = 'yd-dev:ctopia-paired-device-v1';
    const state = { observer: null, destroyed: false, busy: false, scheduled: false, connectTimer: 0, connectAttempts: 0, buttons: new Map(), toast: null, toastTimer: 0 };
    const style = PAGE.document.createElement('style');
    style.id = 'yd-ctopia-call-style';
    style.textContent = '[data-yd-ctopia-call]{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-height:24px!important;margin-inline-start:7px!important;padding:2px 9px!important;border:0!important;border-radius:4px!important;background:#875A7B!important;color:#fff!important;font:600 12px/1.3 Arial,sans-serif!important;cursor:pointer!important;vertical-align:middle!important;white-space:nowrap!important}[data-yd-ctopia-call]:hover{background:#68465f!important}[data-yd-ctopia-call]:disabled{opacity:.55!important;cursor:wait!important}#yd-ctopia-call-toast{position:fixed;z-index:2147483647;top:14px;right:16px;max-width:min(420px,calc(100vw - 32px));padding:10px 14px;border-radius:8px;background:#343a40;color:#fff;font:13px/1.5 Arial,sans-serif;box-shadow:0 4px 18px #0003}#yd-ctopia-call-toast[data-type=error]{background:#842029}#yd-ctopia-call-toast[data-type=success]{background:#276749}';
    (PAGE.document.head || PAGE.document.documentElement).append(style);
    const normalizePhone = value => {
        let number = String(value || '').trim().replace(/[^\d+]/g, '');
        if (number.startsWith('+20')) number = '0' + number.slice(3);
        else if (number.startsWith('0020')) number = '0' + number.slice(4);
        else if (number.startsWith('20') && number.length === 12) number = '0' + number.slice(2);
        const digits = number.replace(/\D/g, '');
        return digits.length >= 7 && digits.length <= 15 ? digits : '';
    };
    const showToast = (message, type = 'info') => {
        if (state.destroyed) return;
        if (!state.toast?.isConnected) {
            state.toast = PAGE.document.createElement('div');
            state.toast.id = 'yd-ctopia-call-toast';
            PAGE.document.body?.append(state.toast);
        }
        state.toast.textContent = message;
        state.toast.dataset.type = type;
        PAGE.clearTimeout(state.toastTimer);
        state.toastTimer = PAGE.setTimeout(() => state.toast?.remove(), 6000);
    };
    const wait = ms => new Promise(resolve => PAGE.setTimeout(resolve, ms));
    const pairDevice = async () => {
        const result = await API('/api/ctopia/device/auto-pair', { method: 'POST', body: {} });
        PAGE.localStorage.setItem(DEVICE_KEY, result.deviceId);
        return result.deviceId;
    };
    const getDeviceId = async () => {
        const current = String(PAGE.localStorage.getItem(DEVICE_KEY) || '');
        return current || pairDevice();
    };
    const autoConnect = async () => {
        if (state.destroyed || state.connectAttempts >= 20) return;
        state.connectAttempts++;
        try {
            await pairDevice();
        } catch {
            state.connectTimer = PAGE.setTimeout(autoConnect, 3000);
        }
    };
    const sendRequest = async (deviceId, phone) => API('/api/ctopia/requests', { method: 'POST', body: { deviceId, phone } });
    const waitForResult = async requestId => {
        const deadline = Date.now() + 95000;
        while (Date.now() < deadline && !state.destroyed) {
            const result = await API('/api/ctopia/requests/' + encodeURIComponent(requestId));
            if (result.status === 'SENT') {
                if (result.result?.autoAnswered !== true) throw new Error('CTOPIA sent the request without confirming automatic SIP answer.');
                return result;
            }
            if (result.status === 'ERROR') throw new Error(result.result?.message || 'CTOPIA rejected the call request.');
            if (result.status === 'EXPIRED') throw new Error('CTOPIA call request expired. Try again.');
            await wait(1000);
        }
        throw new Error('CTOPIA did not confirm the call request. Check the QCC tab and try again.');
    };
    const call = async (node, button) => {
        if (state.busy || state.destroyed) return;
        const phone = normalizePhone(node?.matches('a[href^="tel:"]') ? node.getAttribute('href')?.slice(4) : node?.textContent);
        if (!phone) {
            showToast('Invalid phone number.', 'error');
            return;
        }
        state.busy = true;
        button.disabled = true;
        button.textContent = '...';
        try {
            const deviceId = await getDeviceId();
            let created;
            try {
                created = await sendRequest(deviceId, phone);
            } catch (error) {
                if (error?.code === 'CTOPIA_DEVICE_NOT_PAIRED' || error?.code === 'CTOPIA_DEVICE_OFFLINE') {
                    PAGE.localStorage.removeItem(DEVICE_KEY);
                    throw new Error('CTOPIA QCC is offline or no longer paired. Activate the QCC bookmarklet again, then press CALL to pair the device.');
                }
                throw error;
            }
            const result = await waitForResult(created.requestId);
            showToast('CTOPIA automatically answered the agent call: ' + phone, 'success');
        } catch (error) {
            showToast(error?.message || 'Could not send the call request to CTOPIA.', 'error');
        } finally {
            state.busy = false;
            if (!state.destroyed && button.isConnected) {
                button.disabled = false;
                button.textContent = 'CALL';
            }
        }
    };
    const bind = node => {
        if (!(node instanceof PAGE.Element) || !node.isConnected || node.closest('.modal,.o_dialog')) return;
        const value = node.matches('a[href^="tel:"]') ? node.getAttribute('href')?.slice(4) : node.textContent;
        if (!normalizePhone(value) || node.parentElement?.querySelector(':scope > [data-yd-ctopia-call]')) return;
        const button = PAGE.document.createElement('button');
        button.type = 'button';
        button.textContent = 'CALL';
        button.title = 'Call via CTOPIA QCC';
        button.setAttribute('data-yd-ctopia-call', '');
        button.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            void call(node, button);
        });
        node.insertAdjacentElement('afterend', button);
        state.buttons.set(node, button);
    };
    const scan = () => {
        if (state.destroyed) return;
        for (const node of PAGE.document.querySelectorAll('span[name="mobile"],span[name="ticket_mobile2"],span[name="ticket_phone"],a[href^="tel:"]')) bind(node);
        for (const [node, button] of state.buttons) {
            if (!node.isConnected || !button.isConnected) {
                button.remove();
                state.buttons.delete(node);
            }
        }
    };
    const schedule = () => {
        if (state.scheduled || state.destroyed) return;
        state.scheduled = true;
        Promise.resolve().then(() => {
            state.scheduled = false;
            scan();
        });
    };
    const instance = {
        supportsPause: false,
        destroy: async () => {
            if (state.destroyed) return true;
            state.destroyed = true;
            state.observer?.disconnect();
            PAGE.clearTimeout(state.toastTimer);
            PAGE.clearTimeout(state.connectTimer);
            for (const button of state.buttons.values()) button.remove();
            state.buttons.clear();
            state.toast?.remove();
            style.remove();
            if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
            return true;
        }
    };
    registry[TOOL_ID] = instance;
    scan();
    void autoConnect();
    state.observer = new PAGE.MutationObserver(schedule);
    state.observer.observe(PAGE.document.documentElement, { childList: true, subtree: true, characterData: true });
})(window);
