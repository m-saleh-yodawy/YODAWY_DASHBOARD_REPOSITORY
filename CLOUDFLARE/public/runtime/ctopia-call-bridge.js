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
    const state = { stopped: false, busy: false, timer: 0, lastMessage: '', expectedAgentCall: null, expectedCallTimer: 0, phonePage: null, activeItem: null, amiRestore: null };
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
    const parseAMIEvent = raw => {
        const event = Object.create(null);
        const assign = (key, value) => {
            const name = String(key || '').trim().replace(/^[{"]+|[}",]+$/g, '').replace(/^'+|'+$/g, '').toLowerCase();
            if (!name) return;
            let normalized = value;
            if (typeof normalized === 'string') {
                normalized = normalized.trim().replace(/,\s*$/, '');
                if (normalized.startsWith('"') && normalized.endsWith('"')) {
                    try { normalized = JSON.parse(normalized); } catch { normalized = normalized.slice(1, -1); }
                }
            }
            if (normalized !== null && normalized !== undefined && typeof normalized !== 'object') event[name] = String(normalized).trim();
        };
        const visit = value => {
            if (value === null || value === undefined) return;
            if (Array.isArray(value)) {
                value.forEach(visit);
                return;
            }
            if (value instanceof Map) {
                for (const [key, item] of value.entries()) {
                    if (item && typeof item === 'object') visit(item);
                    else assign(key, item);
                }
                return;
            }
            if (typeof value === 'object') {
                for (const key of Object.getOwnPropertyNames(value)) {
                    let item;
                    try { item = value[key]; } catch { continue; }
                    if (item && typeof item === 'object') visit(item);
                    else if (typeof item === 'string' && /[\r\n]/.test(item) && /:\s*/.test(item)) visit(item);
                    else assign(key, item);
                }
                return;
            }
            const text = String(value || '').trim();
            if (!text) return;
            try {
                const parsed = JSON.parse(text);
                if (parsed && typeof parsed === 'object') {
                    visit(parsed);
                    return;
                }
                if (typeof parsed === 'string' && parsed !== text) {
                    visit(parsed);
                    return;
                }
            } catch {}
            const pairPattern = /(?:^|[,{;])\s*["']?([A-Za-z][A-Za-z0-9_-]*)["']?\s*:\s*(?:"((?:\\.|[^"\\])*)"|([^,\r\n}\]]*))/g;
            for (const match of text.matchAll(pairPattern)) {
                let item = match[2] !== undefined ? match[2] : String(match[3] || '').trim().replace(/,$/, '');
                if (match[2] !== undefined) {
                    try { item = JSON.parse('"' + match[2] + '"'); } catch {}
                }
                assign(match[1], item);
            }
            if (/[\r\n]/.test(text)) {
                for (const line of text.split(/\r\n|\n|\r|\\r\\n|\\n/)) {
                    const index = line.indexOf(':');
                    if (index > 0) assign(line.slice(0, index), line.slice(index + 1));
                }
            } else if (!pairPattern.test(text)) {
                const index = text.indexOf(':');
                if (index > 0) assign(text.slice(0, index), text.slice(index + 1));
            }
        };
        visit(raw);
        if (!event.event) event.event = event.eventname || event.eventtype || event.type || event.name || '';
        return event;
    };
    const channelExtension = value => {
        const match = String(value || '').replace(/\\/g, '').match(/(?:SIP|PJSIP)\/([^/-]+)/i);
        return match ? match[1] : '';
    };
    const handleAMIEvent = raw => {
        const expected = state.expectedAgentCall;
        if (!expected || expected.cancelled) return;
        const event = parseAMIEvent(raw);
        const type = String(event.event || '').toLowerCase();
        const subEvent = String(event.subevent || '').toLowerCase();
        const context = [event.context, event.destcontext].join(' ');
        const extensions = [channelExtension(event.channel), channelExtension(event.destchannel), channelExtension(event.destination)].filter(Boolean);
        const agentMatch = Boolean(expected.agentExtension && extensions.includes(expected.agentExtension));
        const outboundContext = /macro-dialout-trunk|macro-dial-one|from-trunk/i.test(context);
        const rememberIds = () => {
            for (const id of [event.linkedid, event.destlinkedid].filter(Boolean)) expected.callLinkedIds.add(String(id));
            for (const id of [event.uniqueid, event.destuniqueid].filter(Boolean)) expected.callUniqueIds.add(String(id));
        };
        const phoneMatched = [event.destexten, event.connectedlinenum, event.destconnectedlinenum, event.exten, event.dialstring, event.destination, event.destchannel, event.dialednumber]
            .filter(Boolean)
            .flatMap(value => {
                const matches = String(value).match(/\+?\d[\d\s()./-]*\d/g);
                return (matches?.length ? matches : [value]).map(normalizePhone);
            })
            .includes(expected.phone);
        const linkedMatch = [event.linkedid, event.destlinkedid].filter(Boolean).some(id => expected.callLinkedIds.has(String(id)));
        const uniqueMatch = [event.uniqueid, event.destuniqueid].filter(Boolean).some(id => expected.callUniqueIds.has(String(id)));
        const customerUniqueMatch = [event.uniqueid, event.destuniqueid].filter(Boolean).some(id => expected.customerUniqueIds.has(String(id)));
        const payloadType = raw === null ? 'null' : Array.isArray(raw) ? 'array' : typeof raw;
        let payloadKeys = [];
        try {
            payloadKeys = raw && typeof raw === 'object' ? (raw instanceof Map ? [...raw.keys()] : Object.getOwnPropertyNames(raw)).slice(0, 16).map(key => String(key).slice(0, 40)) : [];
        } catch {}
        const eventFields = Object.keys(event).slice(0, 24);
        const eventKey = type + (subEvent ? ':' + subEvent : '');
        expected.amiEventCount++;
        expected.amiEventTypes[eventKey] = (expected.amiEventTypes[eventKey] || 0) + 1;
        expected.lastAMIEvent = {
            type,
            subEvent,
            payloadType,
            payloadKeys,
            eventFields,
            dialStatus: String(event.dialstatus || '').toUpperCase(),
            channelStateDesc: String(event.channelstatedesc || ''),
            context: String(event.context || '').slice(0, 80),
            destContext: String(event.destcontext || '').slice(0, 80),
            phoneMatched,
            agentMatch,
            outboundContext,
            linkedMatch,
            uniqueMatch,
            customerUniqueMatch
        };
        if (type === 'newstate' && String(event.channelstatedesc || '').toLowerCase() === 'up') {
            expected.newstateUpCount++;
            expected.lastNewstateUp = {
                phoneMatched,
                agentMatch,
                outboundContext,
                linkedMatch,
                uniqueMatch,
                customerUniqueMatch,
                context: String(event.context || '').slice(0, 80),
                destContext: String(event.destcontext || '').slice(0, 80)
            };
        }
        const isDialBegin = type === 'dialbegin' || type === 'dial' && subEvent === 'begin';
        const isDialEnd = type === 'dialend' || type === 'dial' && subEvent === 'end';
        if (type === 'hangup') {
            if (linkedMatch || uniqueMatch || expected.customerAnswered && agentMatch) {
                expected.ended = true;
                expected.hangupAt = Date.now();
                expected.hangupCause = String(event.cause || '');
                void terminateSession(expected.session).catch(() => {});
            }
            return;
        }
        if (expected.ended || expected.customerAnswered) return;
        if (isDialBegin) {
            if (outboundContext && phoneMatched) {
                rememberIds();
                if (event.destuniqueid) expected.customerUniqueIds.add(String(event.destuniqueid));
            }
            return;
        }
        if (!isDialEnd) return;
        const status = String(event.dialstatus || '').toUpperCase();
        if (status) expected.lastDialStatus = status;
        const customerLegMatch = outboundContext && !agentMatch && customerUniqueMatch;
        expected.lastAMIEvent.customerLegMatch = customerLegMatch;
        if (status !== 'ANSWER' || !customerLegMatch) return;
        rememberIds();
        expected.customerAnswered = true;
        expected.connectedAt = Date.now();
        expected.linkedId = String(event.linkedid || event.destlinkedid || '');
        expected.uniqueId = String(event.uniqueid || event.destuniqueid || '');
        expected.answerEvent = type === 'dial' ? 'dial:end' : 'dialend';
        expected.answerEventDetails = {
            context: String(event.context || '').slice(0, 80),
            destContext: String(event.destcontext || '').slice(0, 80),
            phoneMatched,
            outboundContext,
            agentMatch,
            customerUniqueMatch,
            dialStatus: status
        };
    };
    const installAMIEventHook = () => {
        const descriptor = Object.getOwnPropertyDescriptor(PAGE, 'Full_Event');
        if (descriptor?.configurable === false) return false;
        let lastEvent = PAGE.Full_Event ?? '';
        Object.defineProperty(PAGE, 'Full_Event', {
            configurable: true,
            enumerable: descriptor?.enumerable ?? true,
            get: () => lastEvent,
            set: value => {
                lastEvent = value;
                handleAMIEvent(value);
            }
        });
        state.amiRestore = () => {
            if (descriptor) Object.defineProperty(PAGE, 'Full_Event', descriptor);
            else delete PAGE.Full_Event;
        };
        return true;
    };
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
    const readCallControl = async item => request('/api/ctopia/bridge/calls/' + encodeURIComponent(item.requestId));
    const cancellationState = control => control?.result?.callState === 'CANCELLED' || control?.status === 'ERROR' && control?.result?.callState === 'CANCELLED';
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
        if (typeof originalReceiveCall !== 'function' || typeof originalAnswerAudioCall !== 'function' || typeof phonePage.Answer_Type_JS !== 'string' || typeof phonePage.countSessions !== 'function') return false;
        if (originalReceiveCall.__YD_CTOPIA_AUTOANSWER_HOOK__ && originalAnswerAudioCall.__YD_CTOPIA_AUTOANSWER_HOOK__) {
            state.phonePage = phonePage;
            return true;
        }
        const receiveCall = function (session) {
            const expected = state.expectedAgentCall;
            if (expected?.cancelled) {
                expected.session = session;
                void terminateSession(session).catch(() => {});
                return;
            }
            let callerId = String(session?.remoteIdentity?.uri?.user || '');
            const assertedIdentity = session?.incomingInviteRequest?.message?.headers?.["P-Asserted-Identity"]?.[0]?.raw || '';
            const assertedMatch = String(assertedIdentity).match(/<sip:([^@>]+)@([^;>]+)>/i);
            const sipDomain = String(session?.remoteIdentity?.uri?.host || '').toLowerCase();
            if (assertedMatch && assertedMatch[2].toLowerCase() === sipDomain) callerId = assertedMatch[1];
            const caller = normalizePhone(callerId);
            if (!expected || expected.matched || Date.now() > expected.expiresAt || caller !== expected.phone) return originalReceiveCall.apply(this, arguments);
            expected.matched = true;
            expected.session = session;
            expected.agentExtension = String(session?.incomingInviteRequest?.message?.to?.uri?.user || session?.request?.to?.uri?.user || '').trim();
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
                        if (expected.session !== session) return;
                        const currentState = String(nextState).toLowerCase();
                        if (currentState === 'established') expected.established = true;
                        if (currentState === 'terminated') {
                            expected.ended = true;
                            expected.endedAt = Date.now();
                        }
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
    const getNativePhonePage = () => {
        const frame = PAGE.document.getElementById('Phone_Frame');
        let phonePage;
        try {
            phonePage = frame?.contentWindow;
            if (!phonePage || phonePage.location.origin !== PAGE.location.origin) return null;
        } catch {
            return null;
        }
        if (typeof phonePage.DialByLine !== 'function' || typeof phonePage.countSessions !== 'function' || !Array.isArray(phonePage.Lines)) return null;
        return phonePage;
    };
    const armNativeCall = phone => {
        const phonePage = getNativePhonePage();
        if (!phonePage) throw new Error('The native QCC WebRTC phone is unavailable. Keep the QCC phone iframe open and signed in.');
        const sipStatus = phonePage.document.getElementById('regStatus')?.textContent.trim() || '';
        if (!/registered/i.test(sipStatus)) throw new Error('CTOPIA SIP account is not registered. Wait until the native QCC phone shows Registered.');
        if (phonePage.countSessions() > 0) throw new Error('CTOPIA phone is busy. End the current call before starting another one.');
        const expected = { phone, expiresAt: Date.now() + 180000, phonePage, line: null, session: null, startedAt: Date.now(), customerAnswered: false, connectedAt: 0, ended: false, endedAt: 0, cancelled: false, answerEvent: '', sipCallId: '' };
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
            await terminateSession(expected.session).catch(() => {});
            throw new Error('CTOPIA_CALL_CANCELLED');
        }
        if (control.status === 'EXPIRED') throw new Error('CTOPIA call request expired before the customer answered.');
        if (control.status === 'ERROR') throw new Error(control.result?.message || 'CTOPIA call request failed.');
        if (control.status === 'SENT' && control.result?.callState === 'ENDING') {
            await terminateSession(expected.session).catch(() => {});
            return 'ENDING';
        }
        return control;
    };
    const waitForDialResponse = async (xhr, item, expected) => {
        let settled = false;
        let outcome;
        xhr.done((data, textStatus, response) => {
            settled = true;
            const status = Number(response?.status || xhr.status || 0);
            outcome = status >= 200 && status < 300
                ? { httpStatus: status, response: String(data || '').slice(0, 300) }
                : { error: new Error('CTOPIA returned HTTP ' + status + '.') };
        });
        xhr.fail((response, textStatus, error) => {
            settled = true;
            outcome = { error: new Error(error || textStatus || 'CTOPIA dial request failed.') };
        });
        const deadline = Date.now() + 60000;
        while (!settled && Date.now() < deadline) {
            await waitForControlState(item, expected);
            await new Promise(resolve => PAGE.setTimeout(resolve, 300));
        }
        if (!settled) {
            xhr.abort();
            throw new Error('CTOPIA dial request timed out after 60 seconds.');
        }
        if (outcome?.error) throw outcome.error;
        return outcome;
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
        await terminateSession(expected.session).catch(() => {});
        throw new Error('The customer did not answer within three minutes.');
    };
    const waitForCallEnd = async (item, expected) => {
        while (!state.stopped) {
            if (expected.cancelled) return 'CANCELLED';
            if (expected.ended || String(expected.session?.state || '').toLowerCase() === 'terminated') return 'ENDED';
            const control = await readCallControl(item);
            if (cancellationState(control)) {
                expected.cancelled = true;
                await terminateSession(expected.session).catch(() => {});
            } else if (control.status === 'SENT' && control.result?.callState === 'ENDING') {
                await terminateSession(expected.session).catch(() => {});
            }
            await wait(150);
        }
    };
    const dial = async (phone, item) => {
        const expected = armNativeCall(phone);
        try {
            const phonePage = expected.phonePage;
            const existingLines = new Set(phonePage.Lines.map(line => String(line.LineNumber)));
            phonePage.DialByLine('audio', undefined, phone);
            const line = [...phonePage.Lines].reverse().find(candidate =>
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
    const getAMIDiagnostics = expected => expected ? { eventCount: expected.amiEventCount || 0, eventTypes: Object.entries(expected.amiEventTypes || {}).slice(0, 16).map(([name, count]) => ({ name, count })), lastDialStatus: expected.lastDialStatus || '', answerEvent: expected.answerEvent || '', answerEventDetails: expected.answerEventDetails || null, newstateUpCount: expected.newstateUpCount || 0, lastNewstateUp: expected.lastNewstateUp || null, lastEvent: expected.lastAMIEvent || null } : null;
    const acknowledge = async (item, status, message, details = {}) => {
        const diagnostics = details.diagnostics || getAMIDiagnostics(details.expected);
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
            else {
                if (expected?.customerAnswered) {
                    await terminateSession(expected.session).catch(() => {});
                    try { await acknowledge(item, 'ENDED', 'Call ended after a call-control error.', { autoAnswered: false, customerAnswered: true, connectedAt, endedAt: expected.endedAt || Date.now(), diagnostics: { answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt } }); } catch {}
                } else {
                    try { await acknowledge(item, 'ERROR', message, { phone: item.phone, httpStatus: dialResult?.httpStatus || 0, autoAnswered: false, diagnostics: expected ? { answerEvent: expected.answerEvent, sipCallId: expected.sipCallId, callStartedAt: expected.startedAt, callEndedAt: expected.endedAt } : null }); } catch {}
                }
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
        if (state.expectedAgentCall?.session) void terminateSession(state.expectedAgentCall.session).catch(() => {});
        state.expectedAgentCall = null;
        state.amiRestore?.();
        banner.remove();
    }, { once: true });
    show('YODAWY DEVELOPMENT · Connecting CTOPIA QCC · Automatic pairing enabled...', 'info');
    void poll();
})(window, window.__YD_CTOPIA_DEVICE__);
