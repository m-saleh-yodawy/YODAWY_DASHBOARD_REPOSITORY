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
    // Long polling: the Worker holds each request until something changes (a call, pairing, a call-state
    // change) or LONG_POLL_SECONDS pass. Idle tabs make one request every few seconds, and the loop does not
    // depend on timers, which Chrome slows down in background tabs.
    const LONG_POLL_SECONDS = 8;
    const COLLAPSED_KEY = 'yd-dev:qtopia-bridge-banner-collapsed';
    const state = { stopped: false, busy: false, extension: '', lastMessage: '', expectedAgentCall: null, expectedCallTimer: 0, phonePage: null, activeItem: null, pollController: null };
    PAGE.__YD_CTOPIA_CALL_BRIDGE__ = state;
    const request = async (path, options = {}) => {
        // Do not set the no-store cache mode here: it turns off Chrome's CORS preflight cache and doubles every request.
        // The Worker already answers with Cache-Control: no-store.
        const response = await PAGE.fetch(API + path, {
            method: options.method || 'GET',
            headers: { authorization: 'Bearer ' + DEVICE.deviceToken, ...(options.body === undefined ? {} : { 'content-type': 'application/json' }) },
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            credentials: 'omit',
            signal: options.signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(data.error || 'CTOPIA_BRIDGE_HTTP_' + response.status);
            error.status = response.status;
            error.data = data;
            throw error;
        }
        return data;
    };
    const banner = PAGE.document.createElement('div');
    banner.id = 'yd-ctopia-dev-bridge-status';
    banner.setAttribute('data-yd-screenshot-exclude', 'true');
    banner.setAttribute('role', 'status');
    banner.tabIndex = 0;
    const bannerStyle = 'position:fixed;z-index:2147483647;top:10px;right:12px;box-shadow:0 4px 16px #0004;cursor:pointer;user-select:none;';
    const applyBannerLayout = () => {
        const collapsed = banner.dataset.collapsed === 'true';
        banner.style.cssText = bannerStyle + (collapsed
            ? 'width:14px;height:14px;padding:0;border:2px solid #fff;border-radius:50%;font-size:0;background:' + banner.dataset.color + ';'
            : 'max-width:min(520px,calc(100% - 24px));padding:7px 12px;border-left:4px solid ' + banner.dataset.color + ';border-radius:8px;background:#20242c;color:#fff;font:12px/1.5 Arial,sans-serif;');
    };
    try { banner.dataset.collapsed = PAGE.localStorage.getItem(COLLAPSED_KEY) === 'true' ? 'true' : 'false'; } catch { banner.dataset.collapsed = 'false'; }
    banner.dataset.color = '#f59e0b';
    const toggleBanner = () => {
        banner.dataset.collapsed = banner.dataset.collapsed === 'true' ? 'false' : 'true';
        try { PAGE.localStorage.setItem(COLLAPSED_KEY, banner.dataset.collapsed); } catch {}
        applyBannerLayout();
    };
    banner.addEventListener('click', toggleBanner);
    banner.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleBanner(); } });
    (PAGE.document.body || PAGE.document.documentElement).append(banner);
    const show = (message, mode = 'info') => {
        if (state.lastMessage === message + mode) return;
        state.lastMessage = message + mode;
        banner.textContent = message;
        banner.title = message + ' (click to ' + (banner.dataset.collapsed === 'true' ? 'expand' : 'minimize') + ')';
        banner.setAttribute('aria-label', message);
        banner.dataset.color = mode === 'error' ? '#dc4343' : mode === 'success' ? '#2f9e69' : '#f59e0b';
        applyBannerLayout();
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
    // since = the last call-state key seen; the Worker then waits until that state changes.
    const readCallControl = async (item, since = '', signal) => request('/api/ctopia/bridge/calls/' + encodeURIComponent(item.requestId) + (since ? '?wait=' + LONG_POLL_SECONDS + '&since=' + encodeURIComponent(since) : ''), { signal });
    const createSignal = () => {
        let resolve;
        const promise = new Promise(done => { resolve = done; });
        return { promise, resolve };
    };
    // Wakes anything waiting on the native SIP session (answered, terminated) without polling.
    const notifyChange = expected => {
        const signal = expected.changed;
        expected.changed = createSignal();
        signal.resolve();
    };
    const isEnded = expected => expected.ended || String(expected.session?.state || '').toLowerCase() === 'terminated';
    // Resolves with the next Worker call state, or null as soon as the native SIP session changes first.
    const nextControl = async (item, expected, since) => {
        const controller = new AbortController();
        const pending = readCallControl(item, since, controller.signal);
        pending.catch(() => {});
        try {
            return await Promise.race([pending, expected.changed.promise.then(() => null)]);
        } finally {
            controller.abort();
        }
    };
    const pause = (expected, ms) => Promise.race([wait(ms), expected.changed.promise]);
    const cancellationState = control => control?.result?.callState === 'CANCELLED' || control?.status === 'ERROR' && control?.result?.callState === 'CANCELLED';
    const getNativePhoneLines = phonePage => {
        const lines = phonePage.eval('Lines');
        if (!Array.isArray(lines)) throw new Error('The Qtopia phone lines are unavailable. Reload Qtopia and try again.');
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
        if (!phonePage) throw new Error('The Qtopia phone is unavailable. Open the Qtopia phone panel and wait until it shows Registered.');
        const sipStatus = phonePage.document.getElementById('regStatus')?.textContent.trim() || '';
        if (!/registered/i.test(sipStatus)) throw new Error('The Qtopia phone is not registered yet. Wait until it shows Registered, then call again.');
        if (phonePage.countSessions() > 0) throw new Error('The Qtopia phone is busy. End the current call before starting another one.');
        const expected = { phone, expiresAt: Date.now() + 180000, phonePage, line: null, session: null, startedAt: Date.now(), customerAnswered: false, connectedAt: 0, connectedAcknowledged: false, ended: false, endedAt: 0, cancelled: false, endRequested: false, answerEvent: '', sipCallId: '', changed: createSignal() };
        state.phonePage = phonePage;
        state.expectedAgentCall = expected;
        PAGE.clearTimeout(state.expectedCallTimer);
        state.expectedCallTimer = PAGE.setTimeout(() => {
            if (state.expectedAgentCall === expected) state.expectedAgentCall = null;
        }, 180000);
        return expected;
    };
    const waitForCustomerAnswer = async (item, expected) => {
        const deadline = expected.startedAt + 180000;
        let since = '';
        let failures = 0;
        while (!state.stopped) {
            if (expected.customerAnswered) return expected.connectedAt;
            if (isEnded(expected)) throw new Error('The call ended before the customer answered.');
            if (Date.now() >= deadline) {
                await terminateExpectedCall(expected).catch(() => {});
                throw new Error('The customer did not answer within three minutes.');
            }
            let control;
            try {
                control = await nextControl(item, expected, since);
                failures = 0;
            } catch {
                // A short network problem must not leave an untracked call ringing: retry, then hang up.
                if (++failures >= 5) {
                    await terminateExpectedCall(expected).catch(() => {});
                    throw new Error('Lost the connection to the Yodawy server while ringing. The call was cancelled.');
                }
                await pause(expected, 1000);
                continue;
            }
            if (!control) continue;
            since = control.key || '';
            if (cancellationState(control)) {
                expected.cancelled = true;
                await terminateExpectedCall(expected).catch(() => {});
                throw new Error('CTOPIA_CALL_CANCELLED');
            }
            if (control.status === 'EXPIRED' || control.status === 'ERROR') {
                await terminateExpectedCall(expected).catch(() => {});
                throw new Error(control.status === 'EXPIRED' ? 'The call request expired before the customer answered.' : control.result?.message || 'The Qtopia call request failed.');
            }
        }
        await terminateExpectedCall(expected).catch(() => {});
        throw new Error('CTOPIA_CALL_CANCELLED');
    };
    const waitForCallEnd = async (item, expected) => {
        let since = '';
        while (!state.stopped) {
            if (expected.cancelled) return 'CANCELLED';
            if (isEnded(expected)) return 'ENDED';
            let control;
            try {
                control = await nextControl(item, expected, since);
            } catch {
                await pause(expected, 1000);
                continue;
            }
            if (!control) continue;
            since = control.key || '';
            if (cancellationState(control)) {
                expected.cancelled = true;
                await terminateExpectedCall(expected).catch(() => {});
            } else if (control.status === 'SENT' && control.result?.callState === 'ENDING') {
                await terminateExpectedCall(expected).catch(() => {});
            }
        }
        return 'STOPPED';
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
            if (!line?.SipSession) throw new Error('The Qtopia phone did not start the call. Check the phone panel and try again.');
            expected.line = line;
            expected.session = line.SipSession;
            expected.sipCallId = String(line.SipSession.request?.callId || line.SipSession.request?.message?.callId || '');
            const stateChange = line.SipSession.stateChange;
            if (typeof stateChange?.addListener !== 'function') throw new Error('The Qtopia phone does not report call states. Reload Qtopia and try again.');
            stateChange.addListener(nextState => {
                if (expected.session !== line.SipSession) return;
                const currentState = String(nextState).toLowerCase();
                if (currentState === 'established') {
                    if (!expected.customerAnswered) {
                        expected.customerAnswered = true;
                        expected.connectedAt = Date.now();
                        expected.answerEvent = 'sip-established';
                        PAGE.clearTimeout(state.expectedCallTimer);
                    }
                }
                if (currentState === 'terminated') {
                    expected.ended = true;
                    expected.endedAt = Date.now();
                }
                notifyChange(expected);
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
        // Retry network and server errors; a 4xx answer is a real state conflict and is not retried.
        for (let attempt = 1; ; attempt++) {
            try {
                return await sendAck(item, status, message, details, diagnostics);
            } catch (error) {
                if ((error.status && error.status < 500) || attempt >= 3) throw error;
                await wait(400 * attempt);
            }
        }
    };
    const sendAck = async (item, status, message, details, diagnostics) => {
        return request('/api/ctopia/bridge/ack', { method: 'POST', body: { requestId: item.requestId, status, message, phone: item.phone, httpStatus: details.httpStatus || 0, autoAnswered: details.autoAnswered === true, customerAnswered: details.customerAnswered === true, connectedAt: details.connectedAt || 0, endedAt: details.endedAt || 0, ...(diagnostics ? { diagnostics } : {}) } });
    };
    const process = async item => {
        if (state.busy) return;
        state.busy = true;
        state.activeItem = item;
        const phone = normalizePhone(item.phone);
        let expected = null;
        let dialResult = null;
        let connectedAt = 0;
        const callDiagnostics = () => ({ answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt });
        try {
            if (!phone) throw new Error('Invalid phone number.');
            const initialControl = await readCallControl(item);
            if (cancellationState(initialControl) || initialControl.status === 'EXPIRED' || initialControl.status === 'ERROR') throw new Error('CTOPIA_CALL_CANCELLED');
            show('Qtopia · Calling ' + phone + ' · Waiting for the customer to answer...', 'info');
            dialResult = await dial(phone, item);
            expected = dialResult.expected;
            connectedAt = await waitForCustomerAnswer(item, expected);
            show('Qtopia · Customer connected · ' + phone, 'success');
            await acknowledge(item, 'CONNECTED', 'Customer answered.', { ...dialResult, autoAnswered: false, customerAnswered: true, connectedAt, diagnostics: callDiagnostics() });
            expected.connectedAcknowledged = true;
            const endState = await waitForCallEnd(item, expected);
            if (endState === 'CANCELLED') {
                show('Qtopia · Call ended from Odoo · ' + phone, 'info');
                return;
            }
            await acknowledge(item, 'ENDED', 'Call ended.', { autoAnswered: false, customerAnswered: true, connectedAt, endedAt: expected.endedAt || Date.now(), diagnostics: callDiagnostics() });
            show('Qtopia · Call ended · ' + phone, 'success');
        } catch (error) {
            const message = String(error?.data?.message || error?.message || error || 'Qtopia call failed.');
            if (message === 'CTOPIA_CALL_CANCELLED') show('Qtopia · Call cancelled', 'info');
            else if (expected?.customerAnswered) {
                // Never hang up an answered call because a status update failed: keep tracking it.
                if (!expected.connectedAcknowledged) {
                    try {
                        await acknowledge(item, 'CONNECTED', 'Customer answered.', { autoAnswered: false, customerAnswered: true, connectedAt: connectedAt || expected.connectedAt, diagnostics: callDiagnostics() });
                        expected.connectedAcknowledged = true;
                    } catch {}
                }
                if (!isEnded(expected)) {
                    show('Qtopia · Customer connected · ' + phone, 'success');
                    const endState = await waitForCallEnd(item, expected);
                    if (endState === 'CANCELLED') {
                        show('Qtopia · Call ended from Odoo · ' + phone, 'info');
                        return;
                    }
                }
                try {
                    await acknowledge(item, 'ENDED', 'Call ended.', { autoAnswered: false, customerAnswered: true, connectedAt: connectedAt || expected.connectedAt, endedAt: expected.endedAt || Date.now(), diagnostics: callDiagnostics() });
                    show('Qtopia · Call ended · ' + phone, 'success');
                } catch {
                    show('Qtopia · Call ended · Odoo could not be updated', 'error');
                }
            } else {
                // The call is reported as failed, so it must not keep ringing in Qtopia.
                if (expected && !isEnded(expected)) await terminateExpectedCall(expected).catch(() => {});
                try { await acknowledge(item, 'ERROR', message, { phone: item.phone, httpStatus: dialResult?.httpStatus || 0, autoAnswered: false, diagnostics: expected ? { ...callDiagnostics(), callEndedAt: expected.endedAt } : null }); } catch {}
                show('Qtopia · Call failed · ' + message, 'error');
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
    const NOT_DETECTED = 'Qtopia · Your extension was not detected · Sign in to Qtopia with your extension';
    const run = async () => {
        let failures = 0;
        let first = true;
        while (!state.stopped) {
            const extension = detectExtension();
            state.extension = extension;
            if (!extension) {
                show(NOT_DETECTED, 'error');
                await wait(3000);
                continue;
            }
            const startedAt = Date.now();
            state.pollController = new AbortController();
            try {
                // The first request answers at once so the banner shows the real state immediately.
                const waitSeconds = first ? 0 : LONG_POLL_SECONDS;
                first = false;
                const result = await request('/api/ctopia/bridge/next?extension=' + encodeURIComponent(extension) + '&wait=' + waitSeconds, { signal: state.pollController.signal });
                failures = 0;
                if (result.request) {
                    await process(result.request);
                    continue;
                }
                if (!result.paired) show('Qtopia · Extension ' + extension + ' · Waiting for Odoo to connect', 'info');
                else show('Qtopia · Extension ' + extension + ' · Connected to Odoo · Ready for calls', 'success');
                // Never spin if the Worker answers at once (for example an older Worker version).
                if (waitSeconds && Date.now() - startedAt < 500) await wait(1000);
            } catch (error) {
                if (state.stopped) break;
                const code = String(error?.message || '');
                if (/INVALID_OR_EXPIRED|NOT_PAIRED/.test(code)) {
                    show('Qtopia · This tab is no longer linked · Reload Qtopia and run the bookmarklet again', 'error');
                    state.stopped = true;
                    break;
                }
                if (/EXTENSION_NOT_DETECTED/.test(code)) show(NOT_DETECTED, 'error');
                else show('Qtopia · Connection problem · Retrying...', 'error');
                failures++;
                await wait(Math.min(15000, 1000 * 2 ** Math.min(failures, 4)));
            }
        }
    };

    PAGE.addEventListener('pagehide', () => {
        state.stopped = true;
        state.pollController?.abort();
        PAGE.clearTimeout(state.expectedCallTimer);
        if (state.expectedAgentCall?.session) void terminateExpectedCall(state.expectedAgentCall).catch(() => {});
        state.expectedAgentCall = null;
        banner.remove();
    }, { once: true });
    show('Qtopia · Connecting...', 'info');
    void run();
})(window, window.__YD_CTOPIA_DEVICE__);
