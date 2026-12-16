// @name         Qtopia Call
// @version      1
// @author       Mohamed Saleh
// @description  Call Odoo customer phone numbers through the agent's own Qtopia tab (matched by extension).
// @match        https://odoo.yodawy.com/web*
// @grant        none

(function (PAGE) {
    'use strict';
    const TOOL_ID = 'TOOL-025';
    const registry = PAGE.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID]) return;
    const API = PAGE.YODAWY_CLOUD_CONTEXT?.request;
    if (typeof API !== 'function') throw new Error('Qtopia Call requires the authenticated YODAWY Development Dashboard bookmarklet.');
    const DEVICE_KEY = 'yd-dev:ctopia-paired-device-v1';
    // Google Material Symbols (Outlined, Apache 2.0).
    const CALL_ICON = '<svg viewBox="0 -960 960 960" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false"><path d="M798-120q-125 0-247-54.5T329-329Q229-429 174.5-551T120-798q0-18 12-30t30-12h162q14 0 25 9.5t13 22.5l26 140q2 16-1 27t-11 19l-97 98q20 37 47.5 71.5T387-386q31 31 65 57.5t72 48.5l94-94q9-9 23.5-13.5T670-390l138 28q14 4 23 14.5t9 23.5v162q0 18-12 30t-30 12ZM241-600l66-66-17-94h-89q5 41 14 81t26 79Zm358 358q39 17 79.5 27t81.5 13v-88l-94-19-67 67ZM241-600Zm358 358Z"/></svg>';
    const END_ICON = '<svg viewBox="0 -960 960 960" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false"><path d="m136-304-92-90q-12-12-12-28t12-28q88-95 203-142.5T480-640q118 0 232.5 47.5T916-450q12 12 12 28t-12 28l-92 90q-11 11-25.5 12t-26.5-8l-116-88q-8-6-12-14t-4-18v-114q-38-12-78-19t-82-7q-42 0-82 7t-78 19v114q0 10-4 18t-12 14l-116 88q-12 9-26.5 8T136-304Zm104-198q-29 15-56 34.5T128-424l40 40 72-56v-62Zm480 2v60l72 56 40-38q-29-26-56-45t-56-33Zm-480-2Zm480 2Z"/></svg>';
    const REFRESH_ICON = '<svg viewBox="0 -960 960 960" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z"/></svg>';
    const LONG_POLL_SECONDS = 8;
    const RECHECK_MS = 10000;
    const state = { observer: null, destroyed: false, busy: false, scheduled: false, buttons: new Map(), rows: new Map(), toast: null, toastTimer: 0, link: 'unknown', linkError: '', extension: '', checking: false, lastCheck: 0, connectAttempts: 0, activeCall: null, tooltip: null, tipTarget: null, chooser: null, greenUntil: 0, greenTimer: 0 };
    const style = PAGE.document.createElement('style');
    style.id = 'yd-ctopia-call-style';
    style.textContent = `
[data-yd-ctopia-row]{display:flex!important;flex-wrap:nowrap!important;align-items:center!important;box-sizing:border-box!important;max-width:100%!important;min-width:0!important;margin:0!important}
[data-yd-ctopia-row] > :first-child{display:inline-block!important;flex:0 0 auto!important;width:auto!important;margin:0!important;white-space:nowrap!important}
[data-yd-ctopia-row][data-yd-ctopia-kind=single] > :first-child,[data-yd-ctopia-row][data-yd-ctopia-kind=single] > :first-child *{flex:0 0 auto!important;width:auto!important;min-width:auto!important;max-width:none!important;white-space:nowrap!important;overflow-wrap:normal!important;word-break:normal!important}
[data-yd-ctopia-row][data-yd-ctopia-kind=text]{align-items:flex-start!important}
[data-yd-ctopia-row][data-yd-ctopia-kind=text] > :first-child{flex:0 1 auto!important;min-width:0!important;max-width:100%!important;white-space:normal!important;overflow-wrap:anywhere!important;word-break:break-word!important;unicode-bidi:plaintext!important}
[data-yd-ctopia-row][data-yd-ctopia-kind=text] > [data-yd-ctopia-controls]{min-height:20px!important}
[data-yd-ctopia-controls]{display:inline-flex!important;align-items:center!important;flex:0 0 auto!important;flex-wrap:nowrap!important;gap:8px!important;margin:0!important;margin-inline-start:20px!important;vertical-align:middle!important;white-space:nowrap!important}
[data-yd-ctopia-controls][hidden]{display:none!important}
@media (max-width:575.98px){[data-yd-ctopia-row]{flex-wrap:wrap!important;row-gap:4px!important}[data-yd-ctopia-controls]{flex-wrap:wrap!important}}html[data-yd-screenshotshot-clean="true"] [data-yd-ctopia-row]{display:contents!important}html[data-yd-screenshotshot-clean="true"] [data-yd-ctopia-controls]{display:none!important}
[data-yd-ctopia-call],[data-yd-ctopia-cancel]{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:34px!important;height:24px!important;min-width:34px!important;min-height:24px!important;max-width:34px!important;max-height:24px!important;margin:0!important;padding:0!important;border:0!important;border-radius:6px!important;cursor:pointer!important;line-height:1!important;vertical-align:middle!important;flex:0 0 34px!important;transition:opacity .15s ease,filter .15s ease!important}
[data-yd-ctopia-call]{background:#198754!important;color:#fff!important}
[data-yd-ctopia-cancel]{background:#dc3545!important;color:#fff!important}
[data-yd-ctopia-call] svg,[data-yd-ctopia-cancel] svg{display:block!important;width:18px!important;height:18px!important;flex:0 0 18px!important}
[data-yd-ctopia-call]:hover{background:#146c43!important}
[data-yd-ctopia-cancel]:hover{background:#b02a37!important}
[data-yd-ctopia-call]:disabled,[data-yd-ctopia-cancel]:disabled{opacity:.45!important;filter:grayscale(.35)!important;cursor:not-allowed!important}
[data-yd-ctopia-call][data-calling=true]{animation:yd-ctopia-ringing 2.2s ease-in-out infinite!important}
@keyframes yd-ctopia-ringing{0%,100%{box-shadow:0 0 0 0 rgba(25,135,84,.38)}50%{box-shadow:0 0 0 5px rgba(25,135,84,0)}}
[data-yd-ctopia-call]:focus-visible,[data-yd-ctopia-cancel]:focus-visible,[data-yd-ctopia-refresh]:focus-visible,[data-yd-ctopia-status]:focus-visible{outline:2px solid #875A7B!important;outline-offset:2px!important}
[data-yd-ctopia-timer]{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:flex-start!important;width:76px!important;min-width:76px!important;max-width:76px!important;height:24px!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;color:#000!important;font:600 11px/1 Consolas,monospace!important;font-variant-numeric:tabular-nums!important;letter-spacing:0!important;white-space:nowrap!important;flex:0 0 76px!important}
[data-yd-ctopia-status]{box-sizing:border-box!important;display:inline-block!important;flex:0 0 10px!important;width:10px!important;height:10px!important;min-width:10px!important;margin:0 3px!important;padding:0!important;border:0!important;border-radius:50%!important;background:#adb5bd!important;box-shadow:0 0 0 3px rgba(173,181,189,.25)!important;cursor:help!important;vertical-align:middle!important}
[data-yd-ctopia-status][data-state=connected]{background:#198754!important;box-shadow:0 0 0 3px rgba(25,135,84,.22)!important}
[data-yd-ctopia-status][data-state=disconnected]{background:#dc3545!important;box-shadow:0 0 0 3px rgba(220,53,69,.22)!important}
[data-yd-ctopia-status][data-state=checking]{background:#f0ad4e!important;animation:yd-ctopia-checking 1s ease-in-out infinite!important}
@keyframes yd-ctopia-checking{0%,100%{box-shadow:0 0 0 0 rgba(240,173,78,.55)}50%{box-shadow:0 0 0 4px rgba(240,173,78,0)}}
[data-yd-ctopia-refresh]{box-sizing:border-box!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:28px!important;min-width:28px!important;height:24px!important;margin:0!important;padding:0!important;border:0!important;border-radius:6px!important;background:#017E84!important;color:#fff!important;cursor:pointer!important;flex:0 0 28px!important}
[data-yd-ctopia-refresh]:hover{background:#01666b!important}
[data-yd-ctopia-refresh] svg{display:block!important;width:16px!important;height:16px!important}
[data-yd-ctopia-refresh]:disabled{opacity:.55!important;cursor:wait!important}
[data-yd-ctopia-refresh]:disabled svg{animation:yd-ctopia-spin .9s linear infinite!important}
@keyframes yd-ctopia-spin{to{transform:rotate(360deg)}}
[data-yd-ctopia-controls] [hidden]{display:none!important}
#yd-ctopia-call-toast{position:fixed;z-index:2147483647;top:14px;right:16px;max-width:min(420px,calc(100vw - 32px));padding:10px 14px;border-radius:8px;background:#343a40;color:#fff;font:13px/1.5 Arial,sans-serif;box-shadow:0 4px 18px #0003}
#yd-ctopia-call-toast[data-type=error]{background:#842029}
#yd-ctopia-call-toast[data-type=success]{background:#276749}
#yd-qtopia-tooltip{position:fixed;z-index:2147483647;max-width:280px;padding:6px 9px;border-radius:6px;background:#212529;color:#fff;font:12px/1.45 Arial,sans-serif;box-shadow:0 4px 14px #0003;pointer-events:none;white-space:normal;opacity:0;transition:opacity .12s ease}
#yd-qtopia-tooltip[data-visible=true]{opacity:1}
#yd-qtopia-chooser{position:fixed;inset:0;z-index:2147483646;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:rgba(33,37,41,.45)}
#yd-qtopia-chooser [data-yd-chooser-box]{box-sizing:border-box;width:min(360px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:16px;border-radius:8px;background:#fff;color:#212529;font:13px/1.5 Arial,sans-serif;box-shadow:0 8px 28px #0004}
#yd-qtopia-chooser [data-yd-chooser-title]{margin:0 0 12px;font-size:15px;font-weight:700}
#yd-qtopia-chooser [data-yd-chooser-list]{display:flex;flex-direction:column;gap:8px}
#yd-qtopia-chooser button{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-height:36px;margin:0;padding:8px 12px;border:1px solid #ced4da;border-radius:6px;background:#fff;color:#212529;font:600 14px/1.2 Consolas,monospace;font-variant-numeric:tabular-nums;text-align:start;cursor:pointer;direction:ltr}
#yd-qtopia-chooser button[data-yd-ctopia-choice]::before{content:"";flex:0 0 8px;height:8px;border-radius:50%;background:#198754}
#yd-qtopia-chooser button:hover{border-color:#017E84;background:#f2f9f9}
#yd-qtopia-chooser button:focus-visible{outline:2px solid #875A7B;outline-offset:2px}
#yd-qtopia-chooser button[data-yd-chooser-cancel]{justify-content:center;margin-top:12px;border-color:transparent;background:#f1f3f5;font:600 13px/1.2 Arial,sans-serif;direction:inherit}
@media (prefers-reduced-motion: reduce){[data-yd-ctopia-status][data-state=checking],[data-yd-ctopia-call][data-calling=true],[data-yd-ctopia-refresh]:disabled svg{animation:none!important}}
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
    const asciiDigits = value => String(value || '').replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0));
    // Egyptian numbers: mobile 01[0125] + 8 digits (11 digits); landline Cairo/Giza 02 + 8 digits and other
    // governorates 0XX + 7 digits (10 digits), Alexandria 03 + 7 digits (9 digits). +20 / 0020 / 20 become 0.
    const EG_NUMBERS = [/^01[0125]\d{8}/, /^02\d{8}/, /^03\d{7}/, /^0(?:1[35]|[4-9]\d)\d{7}/];
    const matchNumber = digits => {
        for (const pattern of EG_NUMBERS) {
            const found = digits.match(pattern);
            if (found) return found[0];
        }
        return '';
    };
    // Phone may hold a note with zero, one or several numbers. Digit groups split only by spaces, dashes,
    // dots, slashes or brackets are read together, so "0100 101 0100" is one number and
    // "02xxxxxxxx-01xxxxxxxxx" or "02xxxxxxxx/01xxxxxxxxx" are two.
    const extractPhones = value => {
        const found = [];
        for (const stretch of asciiDigits(value).match(/\+?\d+(?:[\s\-./()]{1,3}\+?\d+)*/g) || []) {
            const runs = stretch.match(/\d+/g);
            const digits = runs.join('');
            const bounds = [];
            let offset = 0;
            for (const run of runs) bounds.push(offset += run.length);
            let at = 0;
            while (at < digits.length) {
                let number = '';
                let end = at;
                for (const prefix of ['0020', '20', '']) {
                    if (!digits.startsWith(prefix, at)) continue;
                    const rest = digits.slice(at + prefix.length);
                    if (prefix && rest.startsWith('0')) continue;
                    number = matchNumber(prefix ? '0' + rest : rest);
                    if (number) {
                        end = at + prefix.length + number.length - (prefix ? 1 : 0);
                        break;
                    }
                }
                // A number ends where its digit group ends, or where the next number starts with 0.
                if (number && (bounds.includes(end) || digits[end] === '0')) {
                    if (!found.includes(number)) found.push(number);
                    at = end;
                } else {
                    at = bounds.find(bound => bound > at) ?? digits.length;
                }
            }
        }
        return found;
    };
    // Mobile and Mobile 2 hold one number each; Phone is free text and may hold several numbers or none.
    const phonesFor = node => {
        if (!(node instanceof PAGE.Element) || node.classList.contains('o_invisible_modifier')) return [];
        let raw = node.textContent;
        if (node.matches('a[href^="tel:"]')) {
            raw = node.getAttribute('href').slice(4);
            try { raw = decodeURIComponent(raw); } catch {}
        }
        const phones = extractPhones(raw);
        if (node.matches('span[name="ticket_phone"]')) return phones;
        const single = phones[0] || normalizePhone(raw);
        return single ? [single] : [];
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
    // One shared tooltip, fixed to the viewport so Odoo's scroll and overflow containers never clip it.
    const hideTip = () => {
        state.tipTarget = null;
        if (state.tooltip) state.tooltip.dataset.visible = 'false';
    };
    const placeTip = target => {
        const text = target?.getAttribute('data-yd-tip') || '';
        if (!text || !target.isConnected) return hideTip();
        if (!state.tooltip?.isConnected) {
            state.tooltip = PAGE.document.createElement('div');
            state.tooltip.id = 'yd-qtopia-tooltip';
            state.tooltip.setAttribute('role', 'tooltip');
            state.tooltip.setAttribute('data-yd-screenshot-exclude', 'true');
            PAGE.document.body?.append(state.tooltip);
        }
        const tip = state.tooltip;
        state.tipTarget = target;
        tip.textContent = text;
        tip.style.left = '0px';
        tip.style.top = '0px';
        const box = target.getBoundingClientRect();
        const size = tip.getBoundingClientRect();
        const left = Math.min(Math.max(8, box.left + box.width / 2 - size.width / 2), PAGE.innerWidth - size.width - 8);
        const above = box.top - size.height - 8;
        tip.style.left = Math.round(left) + 'px';
        tip.style.top = Math.round(above >= 8 ? above : box.bottom + 8) + 'px';
        tip.dataset.visible = 'true';
    };
    const setTip = (element, text) => {
        element.setAttribute('data-yd-tip', text);
        element.setAttribute('aria-label', text);
        element.removeAttribute('title');
        if (state.tipTarget === element) placeTip(element);
    };
    const attachTip = element => {
        element.addEventListener('pointerenter', () => placeTip(element));
        element.addEventListener('pointerleave', hideTip);
        element.addEventListener('focus', () => placeTip(element));
        element.addEventListener('blur', hideTip);
    };
    const closeChooser = () => {
        state.chooser?.close?.('');
        state.chooser = null;
    };
    // Phone holds several numbers: ask which one to call. Resolves '' when the agent closes the dialog.
    const chooseNumber = (phones, returnFocus) => new Promise(resolve => {
        closeChooser();
        const overlay = PAGE.document.createElement('div');
        overlay.id = 'yd-qtopia-chooser';
        overlay.setAttribute('data-yd-screenshot-exclude', 'true');
        const box = PAGE.document.createElement('div');
        box.setAttribute('data-yd-chooser-box', '');
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-labelledby', 'yd-qtopia-chooser-title');
        const title = PAGE.document.createElement('p');
        title.id = 'yd-qtopia-chooser-title';
        title.setAttribute('data-yd-chooser-title', '');
        title.textContent = 'Which number do you want to call?';
        const list = PAGE.document.createElement('div');
        list.setAttribute('data-yd-chooser-list', '');
        const onKey = event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            finish('');
        };
        let done = false;
        const finish = value => {
            if (done) return;
            done = true;
            PAGE.document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            if (state.chooser?.overlay === overlay) state.chooser = null;
            if (returnFocus?.isConnected) returnFocus.focus();
            resolve(value);
        };
        for (const phone of phones) {
            const option = PAGE.document.createElement('button');
            option.type = 'button';
            option.setAttribute('data-yd-ctopia-choice', phone);
            option.textContent = phone;
            option.addEventListener('click', event => {
                event.preventDefault();
                finish(phone);
            });
            list.append(option);
        }
        const cancel = PAGE.document.createElement('button');
        cancel.type = 'button';
        cancel.setAttribute('data-yd-chooser-cancel', '');
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', event => {
            event.preventDefault();
            finish('');
        });
        overlay.addEventListener('click', event => {
            if (event.target === overlay) finish('');
        });
        box.append(title, list, cancel);
        overlay.append(box);
        PAGE.document.addEventListener('keydown', onKey, true);
        PAGE.document.body?.append(overlay);
        state.chooser = { overlay, close: finish };
        list.querySelector('button')?.focus();
    });
    const connectHelp = () => 'Qtopia is not connected. Open Qtopia, sign in with ' + (state.extension ? 'extension ' + state.extension : 'your extension') + ', run its bookmarklet, then press reconnect.';
    // The Worker pairs this account only with a Qtopia tab signed in with the account's own extension.
    const pairDevice = async () => {
        let result;
        try {
            result = await API('/api/ctopia/device/auto-pair', { method: 'POST', body: {} });
        } catch (error) {
            state.linkError = String(error?.data?.message || '');
            if (error?.data?.extension) state.extension = String(error.data.extension);
            throw error;
        }
        if (result?.extension) state.extension = String(result.extension);
        if (result?.success !== true || !result.deviceId) {
            state.linkError = String(result?.message || '');
            const error = new Error(result?.error || 'CTOPIA_NO_ACTIVE_DEVICE');
            error.code = result?.error || 'CTOPIA_NO_ACTIVE_DEVICE';
            error.data = result || {};
            throw error;
        }
        state.linkError = '';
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
    // Status dot on every call row: green connected, red disconnected, amber connecting. Disconnected hides
    // the call button and shows the reconnect button instead.
    const renderRows = () => {
        if (state.destroyed) return;
        const mode = state.link;
        const down = mode === 'disconnected' || mode === 'checking';
        const tips = {
            checking: 'Connecting to Qtopia...',
            connected: 'Qtopia connected' + (state.extension ? ' · Extension ' + state.extension : ''),
            disconnected: state.linkError || connectHelp()
        };
        // The link status and reconnect button belong to the page, not to a number: show them once, on the
        // first callable number of the form.
        const lead = [...state.rows.entries()]
            .filter(([node, refs]) => node.isConnected && !refs.controls.hidden)
            .sort(([a], [b]) => (a.compareDocumentPosition(b) & 4) ? -1 : 1)[0]?.[1];
        for (const refs of state.rows.values()) {
            const busy = Boolean(state.activeCall && state.activeCall.cancelButton === refs.cancelButton);
            const isLead = refs === lead;
            // Red stays until the link is back; green shows for 3 seconds after connecting, then hides.
            const showStatus = mode === 'connected' ? Date.now() < state.greenUntil : Boolean(tips[mode]);
            refs.status.hidden = !isLead || !showStatus;
            refs.status.dataset.state = mode;
            setTip(refs.status, tips[mode] || 'Qtopia');
            refs.refresh.hidden = !isLead || (mode !== 'disconnected' && !(mode === 'checking' && state.checking));
            refs.refresh.disabled = state.checking;
            setTip(refs.refresh, state.checking ? 'Connecting to Qtopia...' : 'Reconnect to Qtopia');
            refs.callButton.hidden = down && !busy;
            refs.cancelButton.hidden = down && !busy;
        }
    };
    const setLink = status => {
        if (status === 'connected' && state.link !== 'connected') {
            state.greenUntil = Date.now() + 3000;
            PAGE.clearTimeout(state.greenTimer);
            state.greenTimer = PAGE.setTimeout(renderRows, 3050);
        }
        state.link = status;
        renderRows();
    };
    // silent: keep the current dot while checking (used when the agent comes back to the Odoo tab).
    const checkLink = async ({ silent = false, toast = false } = {}) => {
        if (state.checking || state.destroyed) return;
        state.checking = true;
        state.lastCheck = Date.now();
        if (!silent) setLink('checking');
        try {
            await pairDevice();
            setLink('connected');
        } catch {
            setLink('disconnected');
            if (toast) showToast(state.linkError || connectHelp(), 'error');
        } finally {
            state.checking = false;
            renderRows();
        }
    };
    const refreshLink = () => checkLink({ toast: true });
    // One attempt on load; after that the link is checked only when the agent returns to this tab or
    // presses reconnect. There is no background retry loop.
    const autoConnect = async () => {
        if (state.destroyed || state.connectAttempts >= 1) return;
        state.connectAttempts++;
        await checkLink();
    };
    const onReturn = () => {
        if (state.destroyed || state.busy || PAGE.document.visibilityState !== 'visible' || Date.now() - state.lastCheck < RECHECK_MS) return;
        void checkLink({ silent: true });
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
                setTip(active.cancelButton, active.connectedAt ? 'End the active call' : 'Cancel outgoing call');
            }
            if (!state.destroyed) showToast(error?.data?.message || 'Could not cancel the Qtopia call. Try again.', 'error');
        }
    };
    const startTicker = active => {
        if (active.ticker) return;
        const tick = () => { if (active.timer.isConnected) active.timer.textContent = formatDuration(active.connectedAt); };
        tick();
        active.ticker = PAGE.setInterval(tick, 1000);
    };
    // Long polling: the Worker answers when the call state changes (or after LONG_POLL_SECONDS), so a
    // call costs a handful of requests instead of two per second. Only ringing has a time limit; an
    // answered call may last as long as it needs.
    const waitForCallState = async active => {
        const ringDeadline = Date.now() + 190000;
        let since = '';
        let failures = 0;
        while (!state.destroyed && state.activeCall === active) {
            if (!active.connectedAt && Date.now() > ringDeadline) throw new Error('Qtopia did not start the call in time. Try again.');
            if (active.cancelled && !active.cancelSent && active.requestId) await cancelRequest(active);
            if (active.cancelled && !active.requestId) return 'CANCELLED';
            let result;
            try {
                result = await API('/api/ctopia/requests/' + encodeURIComponent(active.requestId) + (since ? '?wait=' + LONG_POLL_SECONDS + '&since=' + encodeURIComponent(since) : ''));
                failures = 0;
            } catch (error) {
                if (error?.status === 404 || ++failures >= 6) throw error;
                await wait(Math.min(5000, 500 * 2 ** failures));
                continue;
            }
            since = String(result.key || '');
            const phase = String(result.result?.callState || '');
            if (result.status === 'ERROR' && phase === 'CANCELLED') {
                active.cancelled = true;
                return 'CANCELLED';
            }
            if (result.status === 'ERROR') throw new Error(result.result?.message || 'The Qtopia call failed.');
            if (result.status === 'EXPIRED') throw new Error(result.result?.message || 'The Qtopia call request expired.');
            if (result.status === 'SENT' && phase === 'CONNECTED') {
                if (!active.connectedAt) active.connectedAt = Number(result.result?.connectedAt || Date.now());
                active.timer.hidden = false;
                active.timer.textContent = formatDuration(active.connectedAt);
                startTicker(active);
                active.button.dataset.calling = 'false';
                setTip(active.button, 'Call connected');
                active.button.disabled = true;
                active.cancelButton.disabled = false;
                setTip(active.cancelButton, 'End the active call');
            } else if (result.status === 'SENT' && phase === 'ENDING') {
                setTip(active.cancelButton, 'Ending call...');
                active.cancelButton.disabled = true;
            } else if (result.status === 'SENT' && phase === 'ENDED') {
                return 'ENDED';
            }
            if (!since) await wait(800);
        }
        if (state.destroyed) return 'STOPPED';
        if (active.cancelled) return 'CANCELLED';
        return 'STOPPED';
    };
    const call = async (controls, phone) => {
        if (state.busy || state.destroyed) return;
        const { callButton, cancelButton, timer } = controls;
        if (!phone) {
            showToast('Invalid phone number.', 'error');
            return;
        }
        const active = { phone, requestId: '', button: callButton, cancelButton, timer, connectedAt: 0, cancelled: false, cancelSent: false, ended: false, ticker: 0 };
        state.activeCall = active;
        state.busy = true;
        callButton.disabled = true;
        callButton.dataset.calling = 'true';
        setTip(callButton, 'Calling or ringing...');
        cancelButton.disabled = false;
        setTip(cancelButton, 'Cancel outgoing call');
        timer.hidden = true;
        timer.textContent = '';
        renderRows();
        try {
            let deviceId = await getDeviceId();
            if (active.cancelled) {
                showToast('Call cancelled: ' + phone, 'info');
                return;
            }
            let created;
            try {
                created = await sendRequest(deviceId, phone);
            } catch (error) {
                if (error?.code !== 'CTOPIA_DEVICE_NOT_PAIRED' && error?.code !== 'CTOPIA_DEVICE_OFFLINE') throw error;
                // The stored link is stale (Qtopia was reloaded): pair again once and retry.
                PAGE.localStorage.removeItem(DEVICE_KEY);
                try {
                    deviceId = await pairDevice();
                } catch {
                    setLink('disconnected');
                    throw new Error(state.linkError || connectHelp());
                }
                setLink('connected');
                if (active.cancelled) return;
                created = await sendRequest(deviceId, phone);
            }
            if (state.link !== 'connected') setLink('connected');
            active.requestId = created.requestId;
            if (active.cancelled) await cancelRequest(active);
            const result = await waitForCallState(active);
            if (result === 'ENDED') showToast('Call ended: ' + phone, 'success');
            else if (result === 'CANCELLED') showToast(active.connectedAt ? 'Call ended: ' + phone : 'Call cancelled: ' + phone, 'info');
        } catch (error) {
            if (!state.destroyed) showToast(error?.data?.message || error?.message || 'Could not send the call to Qtopia.', 'error');
        } finally {
            active.ended = true;
            PAGE.clearInterval(active.ticker);
            if (state.activeCall === active) state.activeCall = null;
            state.busy = false;
            callButton.dataset.calling = 'false';
            callButton.disabled = false;
            setTip(callButton, 'Call via Qtopia');
            cancelButton.disabled = true;
            setTip(cancelButton, 'End call');
            timer.hidden = true;
            timer.textContent = '';
            renderRows();
        }
    };
    // A field that holds only numbers stays on one line; text with letters (a note in Phone) may wrap.
    const isNumberText = text => {
        const value = String(text || '').replace(/\s+/g, ' ').trim();
        return value.length > 0 && value.length <= 40 && !/\p{L}/u.test(value);
    };
    const rowKind = node => node.matches('span[name="ticket_phone"]') && !isNumberText(node.textContent) ? 'text' : 'single';
    const bind = node => {
        // Skip nodes already wrapped, and tel: links inside a phone field that is wrapped itself.
        if (!(node instanceof PAGE.Element) || !node.isConnected || node.closest('.modal,.o_dialog,[data-yd-ctopia-row]')) return;
        if (!phonesFor(node).length) return;
        const row = PAGE.document.createElement('span');
        row.setAttribute('data-yd-ctopia-row', '');
        // Numbers stay on one line; a Phone note with words wraps and its controls stay on its first line.
        row.setAttribute('data-yd-ctopia-kind', rowKind(node));
        const controls = PAGE.document.createElement('span');
        controls.setAttribute('data-yd-ctopia-controls', '');
        controls.setAttribute('data-yd-screenshot-exclude', 'true');
        const status = PAGE.document.createElement('span');
        status.setAttribute('data-yd-ctopia-status', '');
        status.setAttribute('role', 'img');
        status.tabIndex = 0;
        status.hidden = true;
        const refresh = PAGE.document.createElement('button');
        refresh.type = 'button';
        refresh.innerHTML = REFRESH_ICON;
        refresh.setAttribute('data-yd-ctopia-refresh', '');
        refresh.hidden = true;
        const callButton = PAGE.document.createElement('button');
        callButton.type = 'button';
        callButton.innerHTML = CALL_ICON;
        callButton.setAttribute('data-yd-ctopia-call', '');
        const cancelButton = PAGE.document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.innerHTML = END_ICON;
        cancelButton.setAttribute('data-yd-ctopia-cancel', '');
        cancelButton.disabled = true;
        const timer = PAGE.document.createElement('span');
        timer.setAttribute('data-yd-ctopia-timer', '');
        timer.setAttribute('aria-live', 'off');
        timer.hidden = true;
        setTip(refresh, 'Reconnect to Qtopia');
        setTip(callButton, 'Call via Qtopia');
        setTip(cancelButton, 'End call');
        for (const element of [status, refresh, callButton, cancelButton]) attachTip(element);
        controls.append(refresh, callButton, cancelButton, timer, status);
        const parent = node.parentNode;
        parent.insertBefore(row, node);
        row.append(node, controls);
        callButton.addEventListener('click', async event => {
            event.preventDefault();
            event.stopPropagation();
            hideTip();
            if (state.busy || state.destroyed) return;
            const phones = phonesFor(node);
            if (!phones.length) return showToast('No phone number found in this field.', 'error');
            const phone = phones.length > 1 ? await chooseNumber(phones, callButton) : phones[0];
            if (phone) void call({ container: controls, callButton, cancelButton, timer }, phone);
        });
        cancelButton.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            const active = state.activeCall;
            if (!active || active.cancelButton !== cancelButton || active.cancelled) return;
            cancelButton.disabled = true;
            setTip(cancelButton, active.connectedAt ? 'Ending call...' : 'Cancelling call...');
            void cancelRequest(active);
        });
        refresh.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            void refreshLink();
        });
        state.buttons.set(node, row);
        state.rows.set(node, { row, controls, status, refresh, callButton, cancelButton });
        renderRows();
    };
    const scan = () => {
        if (state.destroyed) return;
        for (const node of PAGE.document.querySelectorAll('span[name="mobile"],span[name="ticket_mobile2"],span[name="ticket_phone"],a[href^="tel:"]')) bind(node);
        let changed = false;
        for (const [node, row] of state.buttons) {
            if (!node.isConnected || !row.isConnected) {
                if (state.tipTarget && row.contains(state.tipTarget)) hideTip();
                row.remove();
                state.buttons.delete(node);
                state.rows.delete(node);
                changed = true;
                continue;
            }
            // Odoo may change the field text in place: no number left means no call buttons.
            const refs = state.rows.get(node);
            const kind = rowKind(node);
            if (row.getAttribute('data-yd-ctopia-kind') !== kind) row.setAttribute('data-yd-ctopia-kind', kind);
            const inCall = Boolean(state.activeCall && state.activeCall.cancelButton === refs?.cancelButton);
            const hidden = !inCall && !phonesFor(node).length;
            if (refs && refs.controls.hidden !== hidden) {
                refs.controls.hidden = hidden;
                changed = true;
            }
        }
        if (changed) renderRows();
    };
    // Odoo mutates the DOM constantly: scan at most once per frame.
    const schedule = () => {
        if (state.scheduled || state.destroyed) return;
        state.scheduled = true;
        PAGE.requestAnimationFrame(() => {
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
            PAGE.clearTimeout(state.greenTimer);
            PAGE.removeEventListener('focus', onReturn);
            PAGE.document.removeEventListener('visibilitychange', onReturn);
            PAGE.removeEventListener('scroll', hideTip, true);
            state.rows.clear();
            if (state.activeCall && !state.activeCall.ended) {
                PAGE.clearInterval(state.activeCall.ticker);
                void cancelRequest(state.activeCall);
            }
            for (const [node, row] of state.buttons) {
                row.parentNode?.insertBefore(node, row);
                row.remove();
            }
            state.buttons.clear();
            closeChooser();
            state.toast?.remove();
            state.tooltip?.remove();
            style.remove();
            if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
            return true;
        }
    };
    PAGE.addEventListener('focus', onReturn);
    PAGE.document.addEventListener('visibilitychange', onReturn);
    PAGE.addEventListener('scroll', hideTip, true);
    registry[TOOL_ID] = instance;
    scan();
    void autoConnect();
    state.observer = new PAGE.MutationObserver(schedule);
    state.observer.observe(PAGE.document.documentElement, { childList: true, subtree: true, characterData: true });
})(window);
