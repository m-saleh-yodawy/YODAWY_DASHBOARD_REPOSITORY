(function (PAGE, DEVICE) {
    'use strict';
    const API = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev';
    const HOST = '192.168.192.232';
    const PATHS = ['/QCC/QCC.php', '/QCC/WebRTCPhone'];
    const currentPath = PAGE.location.pathname.toLowerCase().replace(/\/index\.php$/, '').replace(/\/+$/, '');
    if (PAGE.location.hostname !== HOST || !PATHS.some(path => currentPath === path.toLowerCase()) || PAGE.__YD_CTOPIA_CALL_BRIDGE__) return;
    if (!DEVICE || typeof DEVICE.deviceId !== 'string' || !/^[A-F0-9]{24}$/i.test(DEVICE.deviceId.replace(/^CT-/, '')) || !/^[a-f0-9]{64}$/i.test(String(DEVICE.deviceToken || ''))) throw new Error('Invalid CTOPIA development device credentials.');
    if (Object.prototype.hasOwnProperty.call(DEVICE, 'pairingCode')) {
        delete DEVICE.pairingCode;
        try { PAGE.localStorage.setItem('__YD_DEV_CTOPIA_DEVICE_V1__', JSON.stringify(DEVICE)); } catch {}
    }
    const state = { stopped: false, busy: false, extension: '', timer: 0, lastMessage: '', expectedAgentCall: null, expectedCallTimer: 0, phonePage: null, activeItem: null };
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
    const wait = ms => new Promise(resolve => PAGE.setTimeout(resolve, ms));
    const terminateSession = async session => {
        if (!session || String(session.state || '').toLowerCase() === 'terminated') return;
        if (String(session.state || '').toLowerCase() === 'established' && typeof session.bye === 'function') {
            await session.bye();
            return;
        }
        if (typeof session.cancel === 'function') {
            await session.cancel();
            return;
        }
        if (typeof session.reject === 'function') {
            await session.reject();
            return;
        }
        if (typeof session.bye === 'function') await session.bye();
    };
    const terminateExpectedCall = async expected => {
        const session = expected?.session;
        if (!session || String(session.state || '').toLowerCase() === 'terminated') return;
        if (String(session.state || '').toLowerCase() === 'established' && expected.phonePage && expected.line && typeof expected.phonePage.endSession === 'function') {
            if (expected.endRequested) return;
            expected.endRequested = true;
            try {
                expected.phonePage.endSession(expected.line.LineNumber);
            } catch (error) {
                expected.endRequested = false;
                throw error;
            }
            return;
        }
        await terminateSession(session);
    };
    const EXTENSION_PATTERN = /^[0-9]{2,8}$/;
    const readGlobal = (win, name) => {
        try {
            const value = win.eval('typeof ' + name + ' === "undefined" ? "" : String(' + name + ')');
            return String(value || '').trim();
        } catch { return ''; }
    };
    // The QCC page renders the signed-in agent's extension in several places
    // (hidden CRM field, Personal_Extension, user button title, WebRTC SIP username).
    const detectExtension = () => {
        const doc = PAGE.document;
        const candidates = [
            doc.getElementById('mySideCRMnav_Extension')?.value,
            readGlobal(PAGE, 'Personal_Extension'),
            (String(doc.getElementById('User_Pic_Button')?.getAttribute('title') || '').match(/User Options\s+([0-9]{2,8})\b/) || [])[1],
            readGlobal(PAGE, 'SipUsername'),
            readGlobal(PAGE, 'profileUserID')
        ];
        try {
            const phoneWindow = doc.getElementById('Phone_Frame')?.contentWindow;
            if (phoneWindow && phoneWindow.location.origin === PAGE.location.origin) candidates.push(readGlobal(phoneWindow, 'SipUsername'), readGlobal(phoneWindow, 'profileUserID'));
        } catch {}
        for (const candidate of candidates) {
            const value = String(candidate || '').trim();
            if (EXTENSION_PATTERN.test(value)) return value;
        }
        return '';
    };
    const readCallControl = async item => request('/api/ctopia/bridge/calls/' + encodeURIComponent(item.requestId));
    const cancellationState = control => control?.result?.callState === 'CANCELLED' || control?.status === 'ERROR' && control?.result?.callState === 'CANCELLED';
    const getNativePhoneLines = phonePage => {
        const lines = phonePage.eval('Lines');
        if (!Array.isArray(lines)) throw new Error('The native QCC phone line collection is unavailable.');
        return lines;
    };
    const getNativePhonePage = async () => {
        const deadline = Date.now() + 8000;
        while (Date.now() <= deadline) {
            const pending = [PAGE.document.getElementById('Phone_Frame')?.contentWindow, PAGE];
            const visited = new Set();
            while (pending.length) {
                const phonePage = pending.shift();
                if (!phonePage || visited.has(phonePage)) continue;
                visited.add(phonePage);
                try {
                    if (phonePage.location.origin === PAGE.location.origin && typeof phonePage.DialByLine === 'function' && typeof phonePage.countSessions === 'function' && phonePage.eval('Array.isArray(Lines)') === true) return phonePage;
                    for (let index = 0; index < phonePage.frames.length; index++) pending.push(phonePage.frames[index]);
                } catch {}
            }
            await wait(250);
        }
        return null;
    };
    const armNativeCall = async phone => {
        const phonePage = await getNativePhonePage();
        if (!phonePage) throw new Error('The native QCC WebRTC phone iframe is unavailable. Open the QCC phone panel and wait for SIP registration.');
        const sipStatus = phonePage.document.getElementById('regStatus')?.textContent.trim() || '';
        if (!/registered/i.test(sipStatus)) throw new Error('CTOPIA SIP account is not registered. Wait until the native QCC phone shows Registered.');
        if (phonePage.countSessions() > 0) throw new Error('CTOPIA phone is busy. End the current call before starting another one.');
        const expected = { phone, expiresAt: Date.now() + 180000, phonePage, line: null, session: null, startedAt: Date.now(), customerAnswered: false, connectedAt: 0, connectedAcknowledged: false, ended: false, endedAt: 0, cancelled: false, endRequested: false, answerEvent: '', sipCallId: '' };
        state.phonePage = phonePage;
        state.expectedAgentCall = expected;
        PAGE.clearTimeout(state.expectedCallTimer);
        state.expectedCallTimer = PAGE.setTimeout(() => {
            if (state.expectedAgentCall === expected) state.expectedAgentCall = null;
        }, 180000);
        return expected;
    };
    const waitForControlState = async (item, expected) => {
        const control = await readCallControl(item);
        if (cancellationState(control)) {
            expected.cancelled = true;
            await terminateExpectedCall(expected).catch(() => {});
            throw new Error('CTOPIA_CALL_CANCELLED');
        }
        if (control.status === 'EXPIRED') throw new Error('CTOPIA call request expired before the customer answered.');
        if (control.status === 'ERROR') throw new Error(control.result?.message || 'CTOPIA call request failed.');
        if (control.status === 'SENT' && control.result?.callState === 'ENDING') {
            await terminateExpectedCall(expected).catch(() => {});
            return 'ENDING';
        }
        return control;
    };
    const waitForCustomerAnswer = async (item, expected) => {
        const deadline = Date.now() + 180000;
        let lastCheck = 0;
        while (Date.now() < deadline) {
            if (expected.customerAnswered) return expected.connectedAt;
            if (expected.ended || String(expected.session?.state || '').toLowerCase() === 'terminated') throw new Error('The call ended before the customer answered.');
            if (Date.now() - lastCheck >= 350) {
                await waitForControlState(item, expected);
                lastCheck = Date.now();
            }
            await wait(100);
        }
        await terminateExpectedCall(expected).catch(() => {});
        throw new Error('The customer did not answer within three minutes.');
    };
    const waitForCallEnd = async (item, expected) => {
        while (!state.stopped) {
            if (expected.cancelled) return 'CANCELLED';
            if (expected.ended || String(expected.session?.state || '').toLowerCase() === 'terminated') return 'ENDED';
            let control;
            try {
                control = await readCallControl(item);
            } catch {
                await wait(350);
                continue;
            }
            if (cancellationState(control)) {
                expected.cancelled = true;
                await terminateExpectedCall(expected).catch(() => {});
            } else if (control.status === 'SENT' && control.result?.callState === 'ENDING') {
                await terminateExpectedCall(expected).catch(() => {});
            }
            await wait(150);
        }
    };
    const dial = async (phone, item) => {
        const expected = await armNativeCall(phone);
        try {
            const phonePage = expected.phonePage;
            const existingLines = new Set(getNativePhoneLines(phonePage).map(line => String(line.LineNumber)));
            phonePage.DialByLine('audio', undefined, phone);
            const line = [...getNativePhoneLines(phonePage)].reverse().find(candidate =>
                !existingLines.has(String(candidate.LineNumber)) &&
                candidate.SipSession &&
                normalizePhone(candidate.SipSession.data?.dst || candidate.DisplayNumber) === phone
            );
            if (!line?.SipSession) throw new Error('The native QCC dialer did not create an outbound SIP session.');
            expected.line = line;
            expected.session = line.SipSession;
            expected.sipCallId = String(line.SipSession.request?.callId || line.SipSession.request?.message?.callId || '');
            const stateChange = line.SipSession.stateChange;
            if (typeof stateChange?.addListener !== 'function') throw new Error('The native QCC SIP session does not expose call-state events.');
            stateChange.addListener(nextState => {
                if (expected.session !== line.SipSession) return;
                const currentState = String(nextState).toLowerCase();
                if (currentState === 'established') {
                    if (!expected.customerAnswered) {
                        expected.customerAnswered = true;
                        expected.connectedAt = Date.now();
                        expected.answerEvent = 'sip-established';
                    }
                }
                if (currentState === 'terminated') {
                    expected.ended = true;
                    expected.endedAt = Date.now();
                }
            });
            const currentState = String(line.SipSession.state || '').toLowerCase();
            if (currentState === 'established') {
                expected.customerAnswered = true;
                expected.connectedAt = Date.now();
                expected.answerEvent = 'sip-established';
            } else if (currentState === 'terminated') {
                expected.ended = true;
                expected.endedAt = Date.now();
            }
            return { httpStatus: 0, response: 'Native QCC SIP.js INVITE started.', autoAnswered: false, expected };
        } catch (error) {
            if (state.expectedAgentCall === expected) state.expectedAgentCall = null;
            PAGE.clearTimeout(state.expectedCallTimer);
            throw error;
        }
    };
    const acknowledge = async (item, status, message, details = {}) => {
        const diagnostics = details.diagnostics || null;
        await request('/api/ctopia/bridge/ack', { method: 'POST', body: { requestId: item.requestId, status, message, phone: item.phone, httpStatus: details.httpStatus || 0, autoAnswered: details.autoAnswered === true, customerAnswered: details.customerAnswered === true, connectedAt: details.connectedAt || 0, endedAt: details.endedAt || 0, ...(diagnostics ? { diagnostics } : {}) } });
    };
    const process = async item => {
        if (state.busy) return;
        state.busy = true;
        state.activeItem = item;
        const phone = normalizePhone(item.phone);
        let expected = null;
        let dialResult = null;
        let connectedAt = 0;
        try {
            if (!phone) throw new Error('Invalid phone number.');
            const initialControl = await readCallControl(item);
            if (cancellationState(initialControl) || initialControl.status === 'EXPIRED' || initialControl.status === 'ERROR') throw new Error('CTOPIA_CALL_CANCELLED');
            show('CTOPIA is calling ' + phone + ' · Waiting for customer answer...', 'info');
            dialResult = await dial(phone, item);
            expected = dialResult.expected;
            connectedAt = await waitForCustomerAnswer(item, expected);
            await acknowledge(item, 'CONNECTED', 'Customer answered.', { ...dialResult, autoAnswered: false, customerAnswered: true, connectedAt, diagnostics: { answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt } });
            expected.connectedAcknowledged = true;
            show('CTOPIA · Customer connected · ' + phone, 'success');
            const endState = await waitForCallEnd(item, expected);
            if (endState === 'CANCELLED') {
                show('CTOPIA · Call ended by user · ' + phone, 'info');
                return;
            }
            await acknowledge(item, 'ENDED', 'Call ended.', { autoAnswered: false, customerAnswered: true, connectedAt, endedAt: expected.endedAt || Date.now(), diagnostics: { answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt } });
            show('CTOPIA · Call ended · ' + phone, 'success');
        } catch (error) {
            const message = String(error?.message || error || 'CTOPIA call failed.');
            if (message === 'CTOPIA_CALL_CANCELLED') show('CTOPIA · Call cancelled', 'info');
            else if (expected?.customerAnswered) {
                if (state.expectedAgentCall === expected && !expected.connectedAcknowledged) {
                    try {
                        await acknowledge(item, 'CONNECTED', 'Customer answered.', { autoAnswered: false, customerAnswered: true, connectedAt, diagnostics: { answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt } });
                        expected.connectedAcknowledged = true;
                    } catch {}
                }
                if (!expected.ended && String(expected.session?.state || '').toLowerCase() !== 'terminated') {
                    show('CTOPIA · Customer connected · Monitoring the active call...', 'success');
                    const endState = await waitForCallEnd(item, expected);
                    if (endState === 'CANCELLED') {
                        show('CTOPIA · Call ended by user · ' + phone, 'info');
                        return;
                    }
                }
                try {
                    await acknowledge(item, 'ENDED', 'Call ended.', { autoAnswered: false, customerAnswered: true, connectedAt, endedAt: expected.endedAt || Date.now(), diagnostics: { answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt } });
                    show('CTOPIA · Call ended · ' + phone, 'success');
                } catch {
                    show('CTOPIA · Call ended · Status synchronization failed', 'error');
                }
            } else {
                try { await acknowledge(item, 'ERROR', message, { phone: item.phone, httpStatus: dialResult?.httpStatus || 0, autoAnswered: false, diagnostics: expected ? { answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt, callEndedAt: expected.endedAt } : null }); } catch {}
                show('CTOPIA CALL FAILED · ' + message, 'error');
            }
        } finally {
            const activeExpected = expected || state.expectedAgentCall;
            if (activeExpected?.cancelled && activeExpected.session) await terminateSession(activeExpected.session).catch(() => {});
            if (state.expectedAgentCall === activeExpected) state.expectedAgentCall = null;
            PAGE.clearTimeout(state.expectedCallTimer);
            state.activeItem = null;
            state.busy = false;
        }
    };
    const poll = async () => {
        if (state.stopped) return;
        try {
            const extension = detectExtension();
            state.extension = extension;
            if (!extension) {
                show('CTOPIA · QCC extension not detected · Sign in to QCC with your extension', 'error');
                return;
            }
            const result = await request('/api/ctopia/bridge/next?extension=' + encodeURIComponent(extension));
            if (!result.paired) show('YODAWY DEVELOPMENT · CTOPIA ready · Extension ' + extension + ' · Waiting for automatic Odoo connection', 'info');
            else {
                if (result.request) await process(result.request);
                else show('YODAWY DEVELOPMENT · CTOPIA connected · Extension ' + extension + ' · Waiting for calls', 'success');
            }
        } catch (error) {
            const message = String(error?.message || error || 'CTOPIA connection failed.');
            if (/INVALID_OR_EXPIRED|NOT_PAIRED/.test(message)) show('CTOPIA DEVICE EXPIRED · Run the QCC bookmarklet again.', 'error');
            else if (/EXTENSION_NOT_DETECTED/.test(message)) show('CTOPIA · QCC extension not detected · Sign in to QCC with your extension', 'error');
            else show('CTOPIA CONNECTION ERROR · ' + message, 'error');
        } finally {
            if (!state.stopped) state.timer = PAGE.setTimeout(poll, state.busy ? 350 : state.extension ? 900 : 3000);
        }
    };

    PAGE.addEventListener('pagehide', () => {
        state.stopped = true;
        PAGE.clearTimeout(state.timer);
        PAGE.clearTimeout(state.expectedCallTimer);
        if (state.expectedAgentCall?.session) void terminateExpectedCall(state.expectedAgentCall).catch(() => {});
        state.expectedAgentCall = null;
        banner.remove();
    }, { once: true });
    show('YODAWY DEVELOPMENT · Connecting CTOPIA QCC · Automatic pairing enabled...', 'info');
    void poll();
})(window, window.__YD_CTOPIA_DEVICE__);
