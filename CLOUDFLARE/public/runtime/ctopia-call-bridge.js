(function (PAGE, DEVICE) {
    'use strict';
    const API = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev';
    const HOST = '192.168.192.232';
    const PATH = '/QCC/QCC.php';
    if (PAGE.location.hostname !== HOST || PAGE.location.pathname.toLowerCase() !== PATH.toLowerCase() || PAGE.__YD_CTOPIA_CALL_BRIDGE__) return;
    if (!DEVICE || typeof DEVICE.deviceId !== 'string' || !/^[A-F0-9]{24}$/i.test(DEVICE.deviceId.replace(/^CT-/, '')) || !/^[a-f0-9]{64}$/i.test(String(DEVICE.deviceToken || ''))) throw new Error('Invalid CTOPIA development device credentials.');
    const state = { stopped: false, busy: false, timer: 0, lastMessage: '' };
    PAGE.__YD_CTOPIA_CALL_BRIDGE__ = state;
    const request = async (path, options = {}) => {
        const response = await PAGE.fetch(API + path, {
            method: options.method || 'GET',
            headers: { authorization: 'Bearer ' + DEVICE.deviceToken, ...(options.body === undefined ? {} : { 'content-type': 'application/json' }) },
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            cache: 'no-store',
            credentials: 'omit'
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'CTOPIA_BRIDGE_HTTP_' + response.status);
        return data;
    };
    const banner = PAGE.document.createElement('div');
    banner.id = 'yd-ctopia-dev-bridge-status';
    banner.setAttribute('data-yd-screenshot-exclude', 'true');
    banner.style.cssText = 'position:fixed;z-index:2147483647;top:10px;right:12px;max-width:min(560px,calc(100% - 24px));padding:9px 13px;border-left:4px solid #f59e0b;border-radius:8px;background:#20242c;color:#fff;font:12px/1.5 Arial,sans-serif;box-shadow:0 4px 16px #0004';
    (PAGE.document.body || PAGE.document.documentElement).append(banner);
    const show = (message, mode = 'info') => {
        state.lastMessage = message;
        banner.textContent = message;
        banner.style.borderLeftColor = mode === 'error' ? '#dc4343' : mode === 'success' ? '#2f9e69' : '#f59e0b';
    };
    const normalizePhone = value => {
        let number = String(value || '').trim().replace(/[^\d+]/g, '');
        if (number.startsWith('+20')) number = '0' + number.slice(3);
        else if (number.startsWith('0020')) number = '0' + number.slice(4);
        else if (number.startsWith('20') && number.length === 12) number = '0' + number.slice(2);
        const digits = number.replace(/\D/g, '');
        return digits.length >= 7 && digits.length <= 15 ? digits : '';
    };
    const dial = async phone => {
        const input = PAGE.document.getElementById('Dial_Number');
        const dialFunction = PAGE.Dial_Number_From_QCC;
        const jquery = PAGE.jQuery || PAGE.$;
        if (!input || typeof dialFunction !== 'function' || !jquery || typeof jquery.get !== 'function') throw new Error('The native CTOPIA dial control is unavailable. Keep the QCC page open and signed in.');
        let xhr = null;
        const originalGet = jquery.get;
        jquery.get = function (url) {
            const result = originalGet.apply(this, arguments);
            try {
                const target = new PAGE.URL(String(url), PAGE.location.href);
                if (target.origin === PAGE.location.origin && target.pathname.toLowerCase().endsWith('/ctd.php')) xhr = result;
            } catch {}
            return result;
        };
        try {
            input.value = phone;
            input.dispatchEvent(new PAGE.Event('input', { bubbles: true }));
            input.dispatchEvent(new PAGE.Event('change', { bubbles: true }));
            dialFunction.call(PAGE);
        } finally {
            jquery.get = originalGet;
        }
        if (!xhr || typeof xhr.done !== 'function' || typeof xhr.fail !== 'function') throw new Error('Could not capture CTOPIA CTD.php response.');
        return await new Promise((resolve, reject) => {
            const timer = PAGE.setTimeout(() => reject(new Error('CTOPIA dial request timed out.')), 15000);
            xhr.done((data, textStatus, response) => {
                PAGE.clearTimeout(timer);
                const status = Number(response?.status || xhr.status || 0);
                if (status >= 200 && status < 300) resolve({ httpStatus: status, response: String(data || '').slice(0, 300) });
                else reject(new Error('CTOPIA returned HTTP ' + status + '.'));
            });
            xhr.fail((response, textStatus, error) => {
                PAGE.clearTimeout(timer);
                reject(new Error(error || textStatus || 'CTOPIA dial request failed.'));
            });
        });
    };
    const acknowledge = async (item, status, message, details = {}) => {
        await request('/api/ctopia/bridge/ack', { method: 'POST', body: { requestId: item.requestId, status, message, phone: item.phone, httpStatus: details.httpStatus || 0 } });
    };
    const process = async item => {
        if (state.busy) return;
        state.busy = true;
        const phone = normalizePhone(item.phone);
        try {
            if (!phone) throw new Error('Invalid phone number.');
            show('CTOPIA is sending ' + phone + '...', 'info');
            const result = await dial(phone);
            await acknowledge(item, 'SENT', 'CTOPIA accepted the dial request.', result);
            show('YODAWY DEVELOPMENT · CTOPIA connected · ' + phone, 'success');
        } catch (error) {
            const message = String(error?.message || error || 'CTOPIA call failed.');
            try { await acknowledge(item, 'ERROR', message); } catch {}
            show('CTOPIA CALL FAILED · ' + message, 'error');
        } finally {
            state.busy = false;
        }
    };
    const poll = async () => {
        if (state.stopped) return;
        try {
            const result = await request('/api/ctopia/bridge/next');
            if (!result.paired) show('YODAWY DEVELOPMENT · Pair this QCC session from Odoo using code ' + String(DEVICE.pairingCode || 'shown when activated'), 'info');
            else {
                if (DEVICE.pairingCode) {
                    DEVICE.pairingCode = '';
                    try { PAGE.localStorage.setItem('__YD_DEV_CTOPIA_DEVICE_V1__', JSON.stringify(DEVICE)); } catch {}
                }
                if (result.request) await process(result.request);
            }
            else if (state.lastMessage.startsWith('CTOPIA CALL FAILED')) show('YODAWY DEVELOPMENT · CTOPIA connected · Waiting for calls', 'success');
            else show('YODAWY DEVELOPMENT · CTOPIA connected · Waiting for calls', 'success');
        } catch (error) {
            const message = String(error?.message || error || 'CTOPIA connection failed.');
            if (/INVALID_OR_EXPIRED|NOT_PAIRED/.test(message)) show('CTOPIA DEVICE EXPIRED · Run the QCC bookmarklet again.', 'error');
            else show('CTOPIA CONNECTION ERROR · ' + message, 'error');
        } finally {
            if (!state.stopped) state.timer = PAGE.setTimeout(poll, state.busy ? 350 : 900);
        }
    };
    PAGE.addEventListener('pagehide', () => {
        state.stopped = true;
        PAGE.clearTimeout(state.timer);
        banner.remove();
    }, { once: true });
    show(DEVICE.pairingCode ? 'YODAWY DEVELOPMENT · Pairing code: ' + DEVICE.pairingCode + ' · Enter this code in the Odoo CALL button.' : 'YODAWY DEVELOPMENT · Connecting CTOPIA QCC...', 'info');
    void poll();
})(window, window.__YD_CTOPIA_DEVICE__);
