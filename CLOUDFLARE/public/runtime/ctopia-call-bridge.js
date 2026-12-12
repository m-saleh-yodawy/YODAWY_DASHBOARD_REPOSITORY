(function (PAGE, DEVICE) {
    'use strict';
    const API = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev';
    const HOST = '192.168.192.232';
    const PATH = '/QCC/QCC.php';
    if (PAGE.location.hostname !== HOST || PAGE.location.pathname.toLowerCase() !== PATH.toLowerCase() || PAGE.__YD_CTOPIA_CALL_BRIDGE__) return;
    if (!DEVICE || typeof DEVICE.deviceId !== 'string' || !/^[A-F0-9]{24}$/i.test(DEVICE.deviceId.replace(/^CT-/, '')) || !/^[a-f0-9]{64}$/i.test(String(DEVICE.deviceToken || ''))) throw new Error('Invalid CTOPIA development device credentials.');
    if (Object.prototype.hasOwnProperty.call(DEVICE, 'pairingCode')) {
        delete DEVICE.pairingCode;
        try { PAGE.localStorage.setItem('__YD_DEV_CTOPIA_DEVICE_V1__', JSON.stringify(DEVICE)); } catch {}
    }
    const state = { stopped: false, busy: false, timer: 0, lastMessage: '', expectedAgentCall: null, expectedCallTimer: 0, phonePage: null };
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
    const installAutoAnswerHook = () => {
        const frame = PAGE.document.getElementById('Phone_Frame');
        let phonePage;
        try {
            phonePage = frame?.contentWindow;
            if (!phonePage || phonePage.location.origin !== PAGE.location.origin) return false;
        } catch {
            return false;
        }
        const originalReceiveCall = phonePage.ReceiveCall;
        const originalAnswerAudioCall = phonePage.AnswerAudioCall;
        if (typeof originalReceiveCall !== 'function' || typeof originalAnswerAudioCall !== 'function' || typeof phonePage.Answer_Type_JS !== 'string' || typeof phonePage.countSessions !== 'function' || typeof phonePage.eval !== 'function') return false;
        if (originalReceiveCall.__YD_CTOPIA_AUTOANSWER_HOOK__ && originalAnswerAudioCall.__YD_CTOPIA_AUTOANSWER_HOOK__) {
            state.phonePage = phonePage;
            return true;
        }
        const receiveCall = function (session) {
            const expected = state.expectedAgentCall;
            let callerId = String(session?.remoteIdentity?.uri?.user || '');
            const assertedIdentity = session?.incomingInviteRequest?.message?.headers?.["P-Asserted-Identity"]?.[0]?.raw || '';
            const assertedMatch = String(assertedIdentity).match(/<sip:([^@>]+)@([^;>]+)>/i);
            const sipDomain = String(session?.remoteIdentity?.uri?.host || '').toLowerCase();
            if (assertedMatch && assertedMatch[2].toLowerCase() === sipDomain) callerId = assertedMatch[1];
            const caller = normalizePhone(callerId);
            if (!expected || expected.matched || Date.now() > expected.expiresAt || caller !== expected.phone) return originalReceiveCall.apply(this, arguments);
            expected.matched = true;
            expected.session = session;
            const previousAnswerType = phonePage.Answer_Type_JS;
            const NativeAudio = phonePage.Audio;
            const NativeNotification = phonePage.Notification;
            const pageDocument = PAGE.document;
            const nativeGetElementById = pageDocument.getElementById;
            const ownGetElementById = Object.getOwnPropertyDescriptor(pageDocument, 'getElementById');
            phonePage.Answer_Type_JS = 'Auto_Answer';
            try {
                phonePage.Audio = function () {
                    const audio = new NativeAudio(...arguments);
                    audio.muted = true;
                    audio.volume = 0;
                    return audio;
                };
                phonePage.Notification = { permission: 'denied' };
                Object.defineProperty(pageDocument, 'getElementById', {
                    configurable: true,
                    writable: true,
                    value: function (id) {
                        if (id === 'Personal_Login_Duration') return { innerHTML: 'OUTBOUND' };
                        if (id === 'Personal_Pause_Duration') return { innerHTML: '' };
                        return nativeGetElementById.call(this, id);
                    }
                });
                const result = originalReceiveCall.apply(this, arguments);
                const stateChange = session?.stateChange;
                if (typeof stateChange?.addListener === 'function') {
                    stateChange.addListener(nextState => {
                        if (expected.session === session && String(nextState).toLowerCase() === 'established') expected.established = true;
                    });
                }
                if (String(session?.state || '').toLowerCase() === 'established') expected.established = true;
                return result;
            } finally {
                if (ownGetElementById) Object.defineProperty(pageDocument, 'getElementById', ownGetElementById);
                else delete pageDocument.getElementById;
                phonePage.Answer_Type_JS = previousAnswerType;
                phonePage.Audio = NativeAudio;
                phonePage.Notification = NativeNotification;
            }
        };
        Object.defineProperty(receiveCall, '__YD_CTOPIA_AUTOANSWER_HOOK__', { value: true });
        const answerAudioCall = function (lineNumber) {
            const expected = state.expectedAgentCall;
            if (expected?.matched && String(expected.session?.data?.line) === String(lineNumber)) expected.answerTriggered = true;
            return originalAnswerAudioCall.apply(this, arguments);
        };
        Object.defineProperty(answerAudioCall, '__YD_CTOPIA_AUTOANSWER_HOOK__', { value: true });
        phonePage.ReceiveCall = receiveCall;
        phonePage.AnswerAudioCall = answerAudioCall;
        state.phonePage = phonePage;
        return true;
    };
    const armAutoAnswer = phone => {
        if (!installAutoAnswerHook()) throw new Error('CTOPIA phone is not initialized. Complete the initial QCC username/password login and wait for SIP registration.');
        let sipState;
        try {
            sipState = state.phonePage.eval('({ connected: !!userAgent && !!userAgent.transport && userAgent.transport.isConnected(), registered: !!userAgent && userAgent.isRegistered(), sessions: countSessions() })');
        } catch {
            throw new Error('CTOPIA SIP status cannot be read from the phone frame. Refresh QCC and wait for SIP registration.');
        }
        if (!sipState?.connected) throw new Error('CTOPIA WebSocket is not connected. Complete the initial QCC username/password login and wait for Connected to Web Socket.');
        if (!sipState?.registered) throw new Error('CTOPIA SIP account is not registered. Complete the initial QCC username/password login and wait for Registered.');
        if (Number(sipState.sessions) > 0) throw new Error('CTOPIA phone is busy. End the current call before starting another one.');
        const expected = { phone, expiresAt: Date.now() + 12000, matched: false, session: null, answerTriggered: false, established: false };
        state.expectedAgentCall = expected;
        PAGE.clearTimeout(state.expectedCallTimer);
        state.expectedCallTimer = PAGE.setTimeout(() => {
            if (state.expectedAgentCall === expected) state.expectedAgentCall = null;
        }, 12000);
        return expected;
    };
    const waitForAutoAnswer = async expected => {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline) {
            const established = expected.established || expected.session?.state === state.phonePage?.SIP?.SessionState?.Established || String(expected.session?.state || '').toLowerCase() === 'established';
            if (expected.matched && expected.answerTriggered && established) return true;
            await new Promise(resolve => PAGE.setTimeout(resolve, 100));
        }
        if (!expected.matched) throw new Error('CTOPIA accepted the request, but the matching SIP call did not reach the QCC phone.');
        if (!expected.answerTriggered) throw new Error('QCC received the matching SIP call, but its automatic answer conditions were not met.');
        throw new Error('QCC automatic answer did not establish the SIP session. Check the microphone and phone state.');
    };
    const dial = async phone => {
        const input = PAGE.document.getElementById('Dial_Number');
        const dialFunction = PAGE.Dial_Number_From_QCC;
        const jquery = PAGE.jQuery || PAGE.$;
        if (!input || typeof dialFunction !== 'function' || !jquery || typeof jquery.get !== 'function') throw new Error('The native CTOPIA dial control is unavailable. Keep the QCC page open and signed in.');
        const expected = armAutoAnswer(phone);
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
        } catch (error) {
            if (state.expectedAgentCall === expected) state.expectedAgentCall = null;
            PAGE.clearTimeout(state.expectedCallTimer);
            throw error;
        } finally {
            jquery.get = originalGet;
        }
        if (!xhr || typeof xhr.done !== 'function' || typeof xhr.fail !== 'function') throw new Error('Could not capture CTOPIA CTD.php response.');
        try {
            const result = await new Promise((resolve, reject) => {
                const timer = PAGE.setTimeout(() => reject(new Error('CTOPIA dial request timed out after 60 seconds.')), 60000);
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
            await waitForAutoAnswer(expected);
            return { ...result, autoAnswered: true };
        } finally {
            if (state.expectedAgentCall === expected) state.expectedAgentCall = null;
            PAGE.clearTimeout(state.expectedCallTimer);
        }
    };
    const acknowledge = async (item, status, message, details = {}) => {
        await request('/api/ctopia/bridge/ack', { method: 'POST', body: { requestId: item.requestId, status, message, phone: item.phone, httpStatus: details.httpStatus || 0, autoAnswered: details.autoAnswered === true } });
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
            if (!result.paired) show('YODAWY DEVELOPMENT · CTOPIA ready · Waiting for automatic Odoo connection', 'info');
            else {
                if (result.request) await process(result.request);
                else show('YODAWY DEVELOPMENT · CTOPIA connected · Waiting for calls', 'success');
            }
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
        PAGE.clearTimeout(state.expectedCallTimer);
        state.expectedAgentCall = null;
        banner.remove();
    }, { once: true });
    show('YODAWY DEVELOPMENT · Connecting CTOPIA QCC · Automatic pairing enabled...', 'info');
    void poll();
})(window, window.__YD_CTOPIA_DEVICE__);
