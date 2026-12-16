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
    const CALL_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.7 2.8a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.35 1.84.58 2.8.7A2 2 0 0 1 22 16.92z" fill="currentColor"/></svg>';
    const END_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.7 2.8a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.35 1.84.58 2.8.7A2 2 0 0 1 22 16.92z" fill="currentColor"/></svg>';
    const state = { observer: null, destroyed: false, busy: false, scheduled: false, connectTimer: 0, connectAttempts: 0, buttons: new Map(), rows: new Map(), toast: null, toastTimer: 0, link: 'unknown', linkTimer: 0, linkError: '', extension: '', checking: false };
    const style = PAGE.document.createElement('style');
    style.id = 'yd-ctopia-call-style';
    style.textContent = `
[data-yd-ctopia-row]{display:inline-flex!important;align-items:center!important;gap:20px!important;width:max-content!important;max-width:none!important;flex-wrap:nowrap!important;margin:0!important;white-space:nowrap!important;vertical-align:middle!important}
[data-yd-ctopia-row] > :first-child{display:inline-block!important;white-space:nowrap!important;width:max-content!important;min-width:max-content!important;max-width:none!important;flex:0 0 auto!important;overflow:visible!important}
[data-yd-ctopia-controls]{display:inline-flex!important;align-items:center!important;gap:8px!important;margin:0!important;vertical-align:middle!important;white-space:nowrap!important}html[data-yd-screenshotshot-clean="true"] [data-yd-ctopia-row]{display:contents!important}html[data-yd-screenshotshot-clean="true"] [data-yd-ctopia-controls]{display:none!important}
[data-yd-ctopia-call],[data-yd-ctopia-cancel]{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:34px!important;height:24px!important;min-width:34px!important;min-height:24px!important;max-width:34px!important;max-height:24px!important;margin:0!important;padding:0!important;border:0!important;border-radius:6px!important;cursor:pointer!important;line-height:1!important;vertical-align:middle!important;flex:0 0 34px!important;transition:opacity .15s ease,filter .15s ease!important}
[data-yd-ctopia-call]{background:#198754!important;color:#fff!important}
[data-yd-ctopia-cancel]{background:#dc3545!important;color:#fff!important}
[data-yd-ctopia-call] svg,[data-yd-ctopia-cancel] svg{display:block!important;width:18px!important;height:18px!important;flex:0 0 18px!important}
[data-yd-ctopia-cancel] svg{transform:rotate(135deg)!important}
[data-yd-ctopia-call]:hover{background:#146c43!important}
[data-yd-ctopia-cancel]:hover{background:#b02a37!important}
[data-yd-ctopia-call]:disabled,[data-yd-ctopia-cancel]:disabled{opacity:.45!important;filter:grayscale(.35)!important;cursor:not-allowed!important}
[data-yd-ctopia-call][data-calling=true]{animation:yd-ctopia-ringing 2.2s ease-in-out infinite!important}
@keyframes yd-ctopia-ringing{0%,100%{box-shadow:0 0 0 0 rgba(25,135,84,.38)}50%{box-shadow:0 0 0 5px rgba(25,135,84,0)}}
[data-yd-ctopia-call]:focus-visible,[data-yd-ctopia-cancel]:focus-visible{outline:2px solid #875A7B!important;outline-offset:2px!important}
[data-yd-ctopia-timer]{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:flex-start!important;width:76px!important;min-width:76px!important;max-width:76px!important;height:24px!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;color:#000!important;font:600 11px/1 Consolas,monospace!important;font-variant-numeric:tabular-nums!important;letter-spacing:0!important;white-space:nowrap!important;flex:0 0 76px!important}
[data-yd-ctopia-status]{display:inline-flex!important;align-items:center!important;flex:0 0 auto!important;height:24px!important;margin:0!important;padding:0 8px!important;border-radius:999px!important;font:600 11px/1 Arial,sans-serif!important;white-space:nowrap!important}
[data-yd-ctopia-status][data-state=disconnected]{background:#f8d7da!important;color:#842029!important}
[data-yd-ctopia-status][data-state=connected]{background:#d1e7dd!important;color:#0f5132!important}
[data-yd-ctopia-status][data-state=checking]{background:#e9ecef!important;color:#495057!important}
[data-yd-ctopia-refresh]{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;height:24px!important;margin:0!important;padding:0 10px!important;border:0!important;border-radius:6px!important;background:#875A7B!important;color:#fff!important;font:600 11px/1 Arial,sans-serif!important;white-space:nowrap!important;cursor:pointer!important}
[data-yd-ctopia-refresh]:disabled{opacity:.5!important;cursor:wait!important}
[data-yd-ctopia-controls][data-compact] [data-yd-ctopia-status]{width:12px!important;min-width:12px!important;height:12px!important;padding:0!important;border-radius:50%!important;font-size:0!important;background:#dc3545!important}
[data-yd-ctopia-controls][data-compact] [data-yd-ctopia-status][data-state=connected]{background:#198754!important}
[data-yd-ctopia-controls][data-compact] [data-yd-ctopia-status][data-state=checking]{background:#6c757d!important}
[data-yd-ctopia-controls][data-compact] [data-yd-ctopia-refresh]{width:28px!important;min-width:28px!important;padding:0!important;justify-content:center!important;font-size:0!important}
[data-yd-ctopia-controls][data-compact] [data-yd-ctopia-refresh]::before{content:'\\21bb';font-size:15px;line-height:1}
[data-yd-ctopia-controls] [hidden]{display:none!important}
#yd-ctopia-call-toast{position:fixed;z-index:2147483647;top:14px;right:16px;max-width:min(420px,calc(100vw - 32px));padding:10px 14px;border-radius:8px;background:#343a40;color:#fff;font:13px/1.5 Arial,sans-serif;box-shadow:0 4px 18px #0003}
#yd-ctopia-call-toast[data-type=error]{background:#842029}
#yd-ctopia-call-toast[data-type=success]{background:#276749}
`;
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
        let result;
        try {
            result = await API('/api/ctopia/device/auto-pair', { method: 'POST', body: {} });
        } catch (error) {
            // The server pairs only with a QCC tab signed in with this account's registered extension.
            state.linkError = String(error?.data?.message || '');
            if (error?.data?.extension) state.extension = String(error.data.extension);
            throw error;
        }
        state.linkError = '';
        state.extension = String(result.extension || '');
        PAGE.localStorage.setItem(DEVICE_KEY, result.deviceId);
        return result.deviceId;
    };
    const getDeviceId = async () => {
        const current = String(PAGE.localStorage.getItem(DEVICE_KEY) || '');
        return current || pairDevice().catch(error => {
            setLink('disconnected');
            throw error;
        });
    };
    // Link status shown on every call row: 'checking' | 'connected' (5 s) | 'disconnected' | 'idle' | 'unknown'.
    // Disconnected hides the call button and shows a Refresh button instead.
    const renderRows = () => {
        if (state.destroyed) return;
        const mode = state.link;
        const down = mode === 'disconnected' || mode === 'checking';
        const label = { checking: 'Connecting...', connected: 'Connected', disconnected: 'Disconnected' };
        for (const refs of state.rows.values()) {
            const busy = Boolean(state.activeCall && state.activeCall.cancelButton === refs.cancelButton);
            refs.status.hidden = !label[mode];
            refs.status.dataset.state = mode;
            refs.status.textContent = label[mode] || '';
            refs.status.title = mode === 'disconnected' && state.linkError ? state.linkError : (label[mode] || '') + (state.extension && label[mode] ? ' · Extension ' + state.extension : '');
            refs.refresh.hidden = mode !== 'disconnected';
            refs.refresh.disabled = state.checking;
            refs.callButton.hidden = down && !busy;
            refs.cancelButton.hidden = down && !busy;
        }
        PAGE.requestAnimationFrame(fitRows);
    };
    // The row is max-content wide; when it would cross the form sheet edge (the page then scrolls
    // sideways) the status becomes a dot and Refresh an icon.
    const fitRows = () => {
        if (state.destroyed) return;
        for (const refs of state.rows.values()) {
            refs.controls.removeAttribute('data-compact');
            const box = refs.row.closest('.o_form_sheet') || PAGE.document.documentElement;
            const limit = box.getBoundingClientRect().right - 12;
            const right = refs.row.getBoundingClientRect().right;
            if (right > limit && right > 0) refs.controls.setAttribute('data-compact', '');
        }
    };
    const setLink = status => {
        PAGE.clearTimeout(state.linkTimer);
        state.link = status;
        if (status === 'connected') {
            state.linkTimer = PAGE.setTimeout(() => {
                state.link = 'idle';
                renderRows();
            }, 5000);
        }
        renderRows();
    };
    const refreshLink = async () => {
        if (state.checking || state.destroyed) return;
        state.checking = true;
        setLink('checking');
        try {
            await pairDevice();
            setLink('connected');
        } catch {
            setLink('disconnected');
            showToast(state.linkError || 'CTOPIA QCC is still not connected. Activate the QCC bookmarklet, then press Refresh.', 'error');
        } finally {
            state.checking = false;
            renderRows();
        }
    };
    // One attempt on load. When no QCC tab is open the server answers 404 and we stop: the Refresh
    // button (or a call) pairs on demand, so there is no retry loop on every Odoo page.
    const autoConnect = async () => {
        if (state.destroyed || state.connectAttempts >= 1) return;
        state.connectAttempts++;
        setLink('checking');
        try {
            await pairDevice();
            setLink('connected');
        } catch {
            setLink('disconnected');
        }
    };
    const sendRequest = async (deviceId, phone) => API('/api/ctopia/requests', { method: 'POST', body: { deviceId, phone } });
    const formatDuration = start => {
        const total = Math.max(0, Math.floor((Date.now() - start) / 1000));
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const seconds = total % 60;
        return hours ? [hours, minutes, seconds].map((value, index) => index ? String(value).padStart(2, '0') : String(value)).join(':') : String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
    };
    const cancelRequest = async active => {
        if (!active || active.cancelSent || active.ended) return;
        active.cancelled = true;
        if (!active.requestId) return;
        active.cancelSent = true;
        try {
            await API('/api/ctopia/requests/' + encodeURIComponent(active.requestId) + '/cancel', { method: 'POST', body: {} });
        } catch (error) {
            active.cancelSent = false;
            if (active.cancelButton?.isConnected) {
                active.cancelButton.disabled = false;
                active.cancelButton.title = active.connectedAt ? 'End active call' : 'Cancel outgoing call';
            }
            if (!state.destroyed) showToast(error?.message || 'Could not cancel the CTOPIA call.', 'error');
        }
    };
    const waitForCallState = async active => {
        const deadline = Date.now() + 190000;
        while (!state.destroyed && state.activeCall === active && Date.now() < deadline) {
            if (active.cancelled && !active.cancelSent && active.requestId) await cancelRequest(active);
            if (active.requestId) {
                const result = await API('/api/ctopia/requests/' + encodeURIComponent(active.requestId));
                const phase = String(result.result?.callState || '');
                if (result.status === 'ERROR' && phase === 'CANCELLED') {
                    active.cancelled = true;
                    return 'CANCELLED';
                }
                if (result.status === 'ERROR') throw new Error(result.result?.message || 'CTOPIA call failed.');
                if (result.status === 'EXPIRED') throw new Error(result.result?.message || 'CTOPIA call request expired.');
                if (result.status === 'SENT' && phase === 'CONNECTED') {
                    if (!active.connectedAt) active.connectedAt = Number(result.result?.connectedAt || Date.now());
                    active.timer.hidden = false;
                    active.timer.textContent = formatDuration(active.connectedAt);
                    active.button.dataset.calling = 'false';
                    active.button.title = 'Call connected';
                    active.button.disabled = true;
                    active.cancelButton.disabled = false;
                    active.cancelButton.title = 'End the active call';
                } else if (result.status === 'SENT' && phase === 'ENDING') {
                    active.cancelButton.title = 'Ending call...';
                    active.cancelButton.disabled = true;
                } else if (result.status === 'SENT' && phase === 'ENDED') {
                    return 'ENDED';
                }
            }
            if (active.cancelled && !active.requestId) return 'CANCELLED';
            await wait(active.connectedAt ? 500 : 650);
        }
        if (state.destroyed) return 'STOPPED';
        if (active.cancelled) return 'CANCELLED';
        throw new Error('CTOPIA did not complete the call within the allowed time.');
    };
    const call = async (node, controls) => {
        if (state.busy || state.destroyed) return;
        const { callButton, cancelButton, timer } = controls;
        const phone = normalizePhone(node?.matches('a[href^="tel:"]') ? node.getAttribute('href')?.slice(4) : node?.textContent);
        if (!phone) {
            showToast('Invalid phone number.', 'error');
            return;
        }
        const active = { phone, requestId: '', button: callButton, cancelButton, timer, connectedAt: 0, cancelled: false, cancelSent: false, ended: false };
        state.activeCall = active;
        state.busy = true;
        callButton.disabled = true;
        callButton.dataset.calling = 'true';
        callButton.title = 'Calling or ringing...';
        cancelButton.disabled = false;
        cancelButton.title = 'Cancel outgoing call';
        timer.hidden = true;
        timer.textContent = '';
        try {
            const deviceId = await getDeviceId();
            if (active.cancelled) {
                showToast('Call cancelled: ' + phone, 'info');
                return;
            }
            let created;
            try {
                created = await sendRequest(deviceId, phone);
            } catch (error) {
                if (error?.code === 'CTOPIA_DEVICE_NOT_PAIRED' || error?.code === 'CTOPIA_DEVICE_OFFLINE') {
                    PAGE.localStorage.removeItem(DEVICE_KEY);
                    setLink('disconnected');
                    throw new Error('CTOPIA QCC is offline or no longer paired. Activate the QCC bookmarklet again, then press CALL to pair the device.');
                }
                throw error;
            }
            active.requestId = created.requestId;
            if (active.cancelled) await cancelRequest(active);
            const result = await waitForCallState(active);
            if (result === 'ENDED') showToast('Call ended: ' + phone, 'success');
            else if (result === 'CANCELLED') showToast(active.connectedAt ? 'Call ended: ' + phone : 'Call cancelled: ' + phone, 'info');
        } catch (error) {
            if (!state.destroyed) showToast(error?.data?.message || error?.message || 'Could not send the call request to CTOPIA.', 'error');
        } finally {
            active.ended = true;
            if (state.activeCall === active) state.activeCall = null;
            state.busy = false;
            callButton.dataset.calling = 'false';
            callButton.disabled = false;
            callButton.title = 'Call via CTOPIA QCC';
            cancelButton.disabled = true;
            cancelButton.title = 'End call';
            timer.hidden = true;
            timer.textContent = '';
            if (!state.destroyed && callButton.isConnected) {
                callButton.disabled = false;
                callButton.title = 'Call via CTOPIA QCC';
            }
        }
    };
    const bind = node => {
        if (!(node instanceof PAGE.Element) || !node.isConnected || node.closest('.modal,.o_dialog') || node.parentElement?.hasAttribute('data-yd-ctopia-row')) return;
        const value = node.matches('a[href^="tel:"]') ? node.getAttribute('href')?.slice(4) : node.textContent;
        if (!normalizePhone(value)) return;
        const row = PAGE.document.createElement('span');
        row.setAttribute('data-yd-ctopia-row', '');
        const controls = PAGE.document.createElement('span');
        controls.setAttribute('data-yd-ctopia-controls', '');
        controls.setAttribute('data-yd-screenshot-exclude', 'true');
        const status = PAGE.document.createElement('span');
        status.setAttribute('data-yd-ctopia-status', '');
        status.setAttribute('aria-live', 'polite');
        status.hidden = true;
        const refresh = PAGE.document.createElement('button');
        refresh.type = 'button';
        refresh.textContent = 'Refresh';
        refresh.title = 'Check the CTOPIA QCC connection';
        refresh.setAttribute('aria-label', 'Refresh CTOPIA connection');
        refresh.setAttribute('data-yd-ctopia-refresh', '');
        refresh.hidden = true;
        const callButton = PAGE.document.createElement('button');
        callButton.type = 'button';
        callButton.innerHTML = CALL_ICON;
        callButton.title = 'Call via CTOPIA QCC';
        callButton.setAttribute('aria-label', 'Call via CTOPIA QCC');
        callButton.setAttribute('data-yd-ctopia-call', '');
        const cancelButton = PAGE.document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.innerHTML = END_ICON;
        cancelButton.title = 'Cancel outgoing call';
        cancelButton.setAttribute('aria-label', 'Cancel outgoing call');
        cancelButton.setAttribute('data-yd-ctopia-cancel', '');
        cancelButton.disabled = true;
        const timer = PAGE.document.createElement('span');
        timer.setAttribute('data-yd-ctopia-timer', '');
        timer.setAttribute('aria-live', 'off');
        timer.hidden = true;
        controls.append(refresh, callButton, cancelButton, timer, status);
        const parent = node.parentNode;
        parent.insertBefore(row, node);
        row.append(node, controls);
        callButton.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            void call(node, { container: controls, callButton, cancelButton, timer });
        });
        cancelButton.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            const active = state.activeCall;
            if (!active || active.cancelButton !== cancelButton || active.cancelled) return;
            cancelButton.disabled = true;
            cancelButton.title = active.connectedAt ? 'Ending call...' : 'Cancelling call...';
            void cancelRequest(active);
        });
        refresh.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            void refreshLink();
        });
        state.buttons.set(node, row);
        state.rows.set(node, { row, controls, status, refresh, callButton, cancelButton });
        PAGE.setTimeout(fitRows, 600);
        renderRows();
    };
    const scan = () => {
        if (state.destroyed) return;
        for (const node of PAGE.document.querySelectorAll('span[name="mobile"],span[name="ticket_mobile2"],span[name="ticket_phone"],a[href^="tel:"]')) bind(node);
        for (const [node, row] of state.buttons) {
            if (!node.isConnected || !row.isConnected) {
                row.remove();
                state.buttons.delete(node);
                state.rows.delete(node);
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
        screenshotBehavior: 'hide-only',
        supportsPause: false,
        destroy: async () => {
            if (state.destroyed) return true;
            state.destroyed = true;
            state.observer?.disconnect();
            PAGE.clearTimeout(state.toastTimer);
            PAGE.clearTimeout(state.connectTimer);
            PAGE.clearTimeout(state.linkTimer);
            PAGE.removeEventListener('resize', state.onResize);
            state.rows.clear();
            if (state.activeCall && !state.activeCall.ended) void cancelRequest(state.activeCall);
            for (const [node, row] of state.buttons) {
                row.parentNode?.insertBefore(node, row);
                row.remove();
            }
            state.buttons.clear();
            state.toast?.remove();
            style.remove();
            if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
            return true;
        }
    };
    state.onResize = () => PAGE.requestAnimationFrame(fitRows);
    PAGE.addEventListener('resize', state.onResize);
    registry[TOOL_ID] = instance;
    scan();
    void autoConnect();
    state.observer = new PAGE.MutationObserver(schedule);
    state.observer.observe(PAGE.document.documentElement, { childList: true, subtree: true, characterData: true });
})(window);
