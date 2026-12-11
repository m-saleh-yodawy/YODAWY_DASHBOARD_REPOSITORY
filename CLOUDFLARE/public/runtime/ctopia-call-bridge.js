(function (PAGE, STORE) {
    'use strict';
    const HOST = '192.168.192.232';
    const PATH = '/QCC/QCC.php';
    const REQUEST_KEY = 'yd_ctopia_call_request_v1';
    const ACK_KEY = 'yd_ctopia_call_ack_v1';
    const READY_KEY = 'yd_ctopia_call_ready_v1';
    if (PAGE.location.hostname !== HOST || PAGE.location.pathname.toLowerCase() !== PATH.toLowerCase() || PAGE.__YD_CTOPIA_CALL_BRIDGE__) return;
    if (!STORE || typeof STORE.get !== 'function' || typeof STORE.set !== 'function' || typeof STORE.listen !== 'function') throw new Error('CTOPIA shared storage is unavailable.');
    const state = { destroyed: false, busy: false, lastRequestId: '', listener: null, heartbeat: 0 };
    PAGE.__YD_CTOPIA_CALL_BRIDGE__ = state;
    const normalizePhone = value => {
        let number = String(value || '').trim().replace(/[^\d+]/g, '');
        if (number.startsWith('+20')) number = '0' + number.slice(3);
        else if (number.startsWith('0020')) number = '0' + number.slice(4);
        else if (number.startsWith('20') && number.length === 12) number = '0' + number.slice(2);
        const digits = number.replace(/\D/g, '');
        return digits.length >= 7 && digits.length <= 15 ? digits : '';
    };
    const writeAck = async (requestId, status, message, details = {}) => {
        await STORE.set(ACK_KEY, { requestId, status, message, ...details, updatedAt: Date.now() });
    };
    const heartbeat = async () => {
        if (state.destroyed) return;
        await STORE.set(READY_KEY, { online: true, host: HOST, page: PATH, expiresAt: Date.now() + 15000, updatedAt: Date.now() });
    };
    const submitCall = async request => {
        const requestId = String(request?.requestId || '');
        if (!requestId || requestId === state.lastRequestId) return;
        state.lastRequestId = requestId;
        if (state.busy) {
            await writeAck(requestId, 'error', 'Another call request is already being processed.');
            return;
        }
        if (Number(request.expiresAt || 0) <= Date.now()) {
            await writeAck(requestId, 'error', 'Call request expired. Please try again.');
            return;
        }
        const phone = normalizePhone(request.phone);
        if (!phone) {
            await writeAck(requestId, 'error', 'Invalid phone number.');
            return;
        }
        state.busy = true;
        try {
            const input = PAGE.document.getElementById('Dial_Number');
            const dial = PAGE.Dial_Number_From_QCC;
            const jquery = PAGE.jQuery || PAGE.$;
            if (!input || typeof dial !== 'function' || !jquery || typeof jquery.get !== 'function') throw new Error('The native dial control is unavailable on the CTOPIA QCC page.');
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
                dial.call(PAGE);
            } finally {
                jquery.get = originalGet;
            }
            if (!xhr || typeof xhr.done !== 'function' || typeof xhr.fail !== 'function') throw new Error('Could not capture the CTD.php response from CTOPIA.');
            const result = await new Promise((resolve, reject) => {
                const timer = PAGE.setTimeout(() => reject(new Error('CTOPIA response timed out.')), 15000);
                xhr.done((data, textStatus, response) => {
                    PAGE.clearTimeout(timer);
                    const status = Number(response?.status || xhr.status || 0);
                    if (status >= 200 && status < 300) resolve({ status, response: String(data || '').slice(0, 500) });
                    else reject(new Error('CTOPIA returned HTTP ' + status + '.'));
                });
                xhr.fail((response, textStatus, error) => {
                    PAGE.clearTimeout(timer);
                    reject(new Error(error || textStatus || 'CTOPIA call request failed.'));
                });
            });
            await writeAck(requestId, 'sent', 'Call request submitted to CTOPIA.', { phone, httpStatus: result.status });
        } catch (error) {
            await writeAck(requestId, 'error', error?.message || 'Could not submit the call request.');
        } finally {
            state.busy = false;
        }
    };
    state.listener = STORE.listen(REQUEST_KEY, (key, oldValue, request) => {
        if (request && request.requestId && request.requestId !== oldValue?.requestId) void submitCall(request);
    });
    void heartbeat();
    state.heartbeat = PAGE.setInterval(() => { void heartbeat().catch(() => {}); }, 5000);
    PAGE.addEventListener('pagehide', () => {
        state.destroyed = true;
        if (state.listener) STORE.unlisten?.(state.listener);
        PAGE.clearInterval(state.heartbeat);
        void STORE.remove(READY_KEY);
    }, { once: true });
})(PAGE, STORE);