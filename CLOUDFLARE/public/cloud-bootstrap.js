return (async function (PAGE, STORE) {
    'use strict';
    PAGE.__YD_CLOUD_BOOTSTRAP_STATUS__ = { state: 'STARTING', timestamp: Date.now() };
    try { PAGE.YODAWY_INPUT_TYPOGRAPHY?.destroy?.(); } catch {}
    const pollListeners = new Map();
    const STORE_INDEX_KEY = 'yd_shared_store_keys_v1';
    let listenerSequence = 0;
    let indexQueue = Promise.resolve();
    const serializeValue = value => {
        try { return JSON.stringify(value); } catch { return String(value); }
    };
    const readStoreIndex = async () => {
        const keys = await STORE.get(STORE_INDEX_KEY, []);
        return Array.isArray(keys) ? [...new Set(keys.filter(key => typeof key === 'string' && key && key !== STORE_INDEX_KEY))] : [];
    };
    const trackStoreKey = (key, add) => {
        if (typeof key !== 'string' || !key || key === STORE_INDEX_KEY) return Promise.resolve();
        const operation = indexQueue.then(async () => {
            const keys = await readStoreIndex();
            const exists = keys.includes(key);
            const next = add ? exists ? keys : [...keys, key] : exists ? keys.filter(item => item !== key) : keys;
            if (next.length !== keys.length) await STORE.set(STORE_INDEX_KEY, next);
        });
        indexQueue = operation.catch(() => {});
        return operation;
    };
    const sharedStore = Object.freeze({
        get: async (key, fallback = null) => await STORE.get(key, fallback),
        set: async (key, value) => {
            const result = await STORE.set(key, value);
            await trackStoreKey(key, true);
            return result;
        },
        remove: async key => {
            const result = await STORE.remove(key);
            await trackStoreKey(key, false);
            return result;
        },
        list: async () => {
            if (typeof STORE.list === 'function') return await STORE.list();
            await indexQueue;
            return await readStoreIndex();
        },
        listen: (key, callback) => {
            if (typeof STORE.listen === 'function' && typeof STORE.unlisten === 'function') {
                return STORE.listen(key, callback);
            }
            const listenerId = 'YD_SHARED_POLL_' + (++listenerSequence);
            let active = true;
            let busy = false;
            let initialized = false;
            let previousState;
            let previousValue;
            const poll = async () => {
                if (!active || busy) return;
                busy = true;
                try {
                    const value = await STORE.get(key, null);
                    const state = serializeValue(value);
                    if (!initialized) {
                        initialized = true;
                        previousState = state;
                        previousValue = value;
                    } else if (state !== previousState) {
                        const oldValue = previousValue;
                        previousState = state;
                        previousValue = value;
                        try { callback(key, oldValue, value, true); } catch {}
                    }
                } catch {
                } finally {
                    busy = false;
                }
            };
            const timer = PAGE.setInterval(() => { void poll(); }, 500);
            void poll();
            pollListeners.set(listenerId, () => {
                active = false;
                PAGE.clearInterval(timer);
                pollListeners.delete(listenerId);
            });
            return listenerId;
        },
        unlisten: listenerId => {
            const stop = pollListeners.get(listenerId);
            if (stop) {
                stop();
                return true;
            }
            return typeof STORE.unlisten === 'function' ? STORE.unlisten(listenerId) : false;
        }
    });
    Object.defineProperty(PAGE, 'YODAWY_SHARED_STORE', { value: sharedStore, configurable: true });
const API = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev';
    const ENVIRONMENT = new URL(API).hostname.startsWith('yodawy-dashboard-dev.') ? 'DEVELOPMENT' : 'PRODUCTION';
    const installDevelopmentMutationGuard = () => {
        if (PAGE.__YD_DEV_MUTATION_GUARD__) return;
        const safeMethods = new Set(['search', 'search_read', 'read', 'web_read', 'web_search_read', 'web_read_group', 'read_group', 'fields_get', 'name_search', 'default_get', 'check_access_rights', 'check_access_rule', 'has_group', 'get_views', 'get_view', 'load_views', 'search_count', 'search_panel_select_range', 'search_panel_select_multi_range', 'message_fetch', 'get_activity_data']);
        const externalHosts = new Set(['portal.yodawy.com', 'chronicapi.yodawy.com', 'aws.yodawy.com']);
        const blockReason = (url, method, body) => {
            let target;
            try { target = new URL(url, PAGE.location.href); } catch { return ''; }
            const verb = String(method || 'GET').toUpperCase();
            if (['GET', 'HEAD', 'OPTIONS'].includes(verb)) return '';
            if (externalHosts.has(target.hostname)) return 'DEV_EXTERNAL_MUTATION_BLOCKED';
            if (target.origin !== PAGE.location.origin) return '';
            if (/\/web\/dataset\/call_button(?:\/|$)/.test(target.pathname)) return 'DEV_ODOO_ACTION_BLOCKED';
            if (/\/web\/binary\/(?:upload_attachment|saveas_ajax)(?:\/|$)/.test(target.pathname)) return 'DEV_ODOO_UPLOAD_BLOCKED';
            if (/\/web\/dataset\/call_kw(?:\/|$)/.test(target.pathname)) {
                let payload = body;
                if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { payload = null; } }
                const routeMethod = target.pathname.match(/\/call_kw\/[^/]+\/([^/]+)$/)?.[1] || '';
                const rpcMethod = String(payload?.params?.method || routeMethod).toLowerCase();
                if (!safeMethods.has(rpcMethod)) return 'DEV_ODOO_MUTATION_BLOCKED';
            }
            return '';
        };
        const blockedBody = reason => JSON.stringify({ error: { code: 403, message: reason, data: { message: 'Development safety mode blocked a live Odoo or Portal mutation.' } } });
        const originalFetch = PAGE.fetch.bind(PAGE);
        PAGE.fetch = async (input, init = {}) => {
            const url = typeof input === 'string' ? input : input?.url || String(input);
            const method = init.method || input?.method || 'GET';
            let body = init.body;
            if (body === undefined && typeof input?.clone === 'function') {
                try { body = await input.clone().text(); } catch {}
            }
            const reason = blockReason(url, method, body);
            if (reason) return new PAGE.Response(blockedBody(reason), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
            return originalFetch(input, init);
        };
        const xhr = PAGE.XMLHttpRequest?.prototype;
        if (!xhr || typeof xhr.open !== 'function' || typeof xhr.send !== 'function') throw new Error('DEV_MUTATION_GUARD_XHR_UNAVAILABLE');
        if (!xhr.__ydDevGuardInstalled) {
            const originalOpen = xhr.open;
            const originalSend = xhr.send;
            xhr.open = function (method, url) {
                this.__ydDevRequest = { method, url };
                return originalOpen.apply(this, arguments);
            };
            xhr.send = function (body) {
                const request = this.__ydDevRequest;
                const reason = request ? blockReason(request.url, request.method, body) : '';
                if (!reason) return originalSend.apply(this, arguments);
                const responseText = blockedBody(reason);
                const setValue = (key, value) => { try { Object.defineProperty(this, key, { configurable: true, get: () => value }); } catch {} };
                setValue('readyState', 4);
                setValue('status', 403);
                setValue('statusText', 'Forbidden');
                setValue('responseText', responseText);
                setValue('response', responseText);
                PAGE.queueMicrotask(() => {
                    try { this.dispatchEvent(new PAGE.Event('readystatechange')); } catch {}
                    try { this.dispatchEvent(new PAGE.Event('error')); } catch {}
                    try { this.dispatchEvent(new PAGE.Event('loadend')); } catch {}
                });
                return undefined;
            };
            Object.defineProperty(xhr, '__ydDevGuardInstalled', { value: true });
        }
        const isolateStorage = (name, prefix) => {
            const storage = PAGE[name];
            if (!storage) throw new Error('DEV_STORAGE_UNAVAILABLE_' + name);
            const keys = () => {
                const result = [];
                for (let index = 0; index < storage.length; index++) {
                    const key = storage.key(index);
                    if (key?.startsWith(prefix)) result.push(key.slice(prefix.length));
                }
                return result;
            };
            const proxy = new Proxy(storage, {
                get(target, property) {
                    if (property === 'length') return keys().length;
                    if (property === 'key') return index => keys()[Number(index)] ?? null;
                    if (property === 'getItem') return key => target.getItem(prefix + String(key));
                    if (property === 'setItem') return (key, value) => target.setItem(prefix + String(key), String(value));
                    if (property === 'removeItem') return key => target.removeItem(prefix + String(key));
                    if (property === 'clear') return () => keys().forEach(key => target.removeItem(prefix + key));
                    const value = Reflect.get(target, property, target);
                    return typeof value === 'function' ? value.bind(target) : value;
                },
                set(target, property, value) {
                    if (typeof property === 'string') { target.setItem(prefix + property, String(value)); return true; }
                    return Reflect.set(target, property, value, target);
                },
                deleteProperty(target, property) {
                    if (typeof property === 'string') { target.removeItem(prefix + property); return true; }
                    return Reflect.deleteProperty(target, property);
                }
            });
            Object.defineProperty(PAGE, name, { configurable: true, value: proxy });
        };
        isolateStorage('localStorage', '__YD_DEV__:local:');
        isolateStorage('sessionStorage', '__YD_DEV__:session:');
        PAGE.__YD_DEV_MUTATION_GUARD__ = true;
    };
    if (ENVIRONMENT === 'DEVELOPMENT') installDevelopmentMutationGuard();
    const runtime = API + '/runtime/';
    const ASSET_VERSION = '20261203-nicedeer-storage-relay-auth-lock-v2';
    const DEV_WORKER_ORIGIN = new URL(API).origin;
    const DEV_WORKER_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
    const DEV_WORKER_PATH_ALLOWED = target => target.origin === DEV_WORKER_ORIGIN && (target.pathname.startsWith('/api/') || target.pathname.startsWith('/runtime/') || target.pathname === '/system-messages.json');
    const DEV_WORKER_RELAY_HEADERS = new Set(['accept', 'authorization', 'content-type']);
    const DEV_WORKER_RELAY_SESSION_PREFIX = 'yd_dev_worker_relay_session_v1:';
    const DEV_WORKER_RELAY_SESSIONS_PREFIX = 'yd_dev_worker_relay_sessions_v1:';
    const DEV_WORKER_RELAY_REQUEST_PREFIX = 'yd_dev_worker_relay_request_v1:';
    const DEV_WORKER_RELAY_DATA_PREFIX = 'yd_dev_worker_relay_data_v1:';
    const DEV_WORKER_RELAY_RESPONSE_PREFIX = 'yd_dev_worker_relay_response_v1:';
    const DEV_WORKER_RELAY_ACK_PREFIX = 'yd_dev_worker_relay_ack_v1:';
    const DEV_WORKER_RELAY_TTL = 15 * 60 * 1000;
    const DEV_WORKER_RELAY_BODY_LIMIT = 1048576;
    const DEV_WORKER_RELAY_RESPONSE_LIMIT = 4194304;
    const DEV_WORKER_RELAY_SESSION_VALID = value => /^[a-z0-9-]{8,60}$/i.test(String(value || ''));
    const DEV_WORKER_RELAY_REQUEST_VALID = value => /^[a-z0-9-]{8,100}$/i.test(String(value || ''));
    const relayDelay = ms => new Promise(resolve => PAGE.setTimeout(resolve, ms));
    const relayRandomId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
    let relayQueueWrite = Promise.resolve();

    const normalizeRelayHeaders = source => {
        const result = {};
        if (source instanceof PAGE.Headers) {
            source.forEach((value, key) => {
                if (DEV_WORKER_RELAY_HEADERS.has(key.toLowerCase())) result[key] = value;
            });
        } else if (Array.isArray(source)) {
            for (const [key, value] of source) {
                if (DEV_WORKER_RELAY_HEADERS.has(String(key).toLowerCase())) result[key] = String(value);
            }
        } else if (source && typeof source === 'object') {
            for (const [key, value] of Object.entries(source)) {
                if (DEV_WORKER_RELAY_HEADERS.has(key.toLowerCase())) result[key] = String(value);
            }
        }
        return result;
    };

    const encodeRelayBody = buffer => {
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
        return PAGE.btoa(binary);
    };

    const decodeRelayBody = value => {
        const binary = PAGE.atob(String(value || ''));
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
        return bytes.buffer;
    };

    const getWorkerRelaySessionId = () => {
        let value = '';
        try { value = new URLSearchParams(PAGE.location.search).get('yd_session') || ''; } catch {}
        if (!DEV_WORKER_RELAY_SESSION_VALID(value)) {
            try { value = PAGE.sessionStorage.getItem('yd_provider_approval_session_v3') || ''; } catch {}
        } else {
            try { PAGE.sessionStorage.setItem('yd_provider_approval_session_v3', value); } catch {}
        }
        return DEV_WORKER_RELAY_SESSION_VALID(value) ? value : '';
    };

    const installProviderRelayLinkPropagation = () => {
        const sessionId = getWorkerRelaySessionId();
        if (!sessionId) return false;
        const decorate = element => {
            if (!element || element.nodeType !== 1) return;
            const attribute = element.matches('a[href],area[href]') ? 'href' : element.matches('form') ? 'action' : element.matches('button[formaction],input[formaction]') ? 'formaction' : '';
            if (!attribute) return;
            const value = element.getAttribute(attribute) || (attribute === 'action' ? PAGE.location.href : '');
            if (!value || /^\\s*(?:#|javascript:|mailto:|tel:)/i.test(value)) return;
            try {
                const target = new PAGE.URL(value, PAGE.location.href);
                if (target.origin !== PAGE.location.origin) return;
                target.searchParams.set('yd_session', sessionId);
                element.setAttribute(attribute, target.href);
            } catch {}
        };
        const decorateTree = root => {
            decorate(root);
            root.querySelectorAll?.('a[href],area[href],form,button[formaction],input[formaction]').forEach(decorate);
        };
        const decorateEvent = event => {
            const target = event.target?.nodeType === 1 ? event.target : event.target?.parentElement;
            decorate(target?.closest?.('a[href],area[href],button[formaction],input[formaction]'));
            if (event.type === 'submit') {
                decorate(event.target);
                decorate(event.submitter);
            }
        };
        decorateTree(PAGE.document);
        PAGE.document.addEventListener('click', decorateEvent, true);
        PAGE.document.addEventListener('auxclick', decorateEvent, true);
        PAGE.document.addEventListener('submit', decorateEvent, true);
        const observer = new PAGE.MutationObserver(records => {
            for (const record of records) for (const node of record.addedNodes) decorateTree(node);
        });
        observer.observe(PAGE.document.documentElement, { childList: true, subtree: true });
        return true;
    };

    if (ENVIRONMENT === 'DEVELOPMENT' && PAGE.location.hostname.toLowerCase() === 'nicedeer.net') installProviderRelayLinkPropagation();

    if (ENVIRONMENT === 'DEVELOPMENT' && PAGE.location.hostname.toLowerCase() === 'mini-screens.yodawy.com' && PAGE.location.pathname.startsWith('/approval-task-view/')) {
        let parentId = '';
        try { parentId = PAGE.sessionStorage.getItem('yd_dev_worker_relay_parent_v1') || ''; } catch {}
        if (!DEV_WORKER_RELAY_SESSION_VALID(parentId)) {
            parentId = relayRandomId();
            try { PAGE.sessionStorage.setItem('yd_dev_worker_relay_parent_v1', parentId); } catch {}
        }
        const sessionsKey = DEV_WORKER_RELAY_SESSIONS_PREFIX + parentId;
        const relayWatchers = new Map();
        const relayBusy = new Set();
        const cleanupRelaySession = async sessionId => {
            const watcher = relayWatchers.get(sessionId);
            if (watcher) {
                sharedStore.unlisten(watcher.listenerId);
                PAGE.clearTimeout(watcher.expiryTimer);
                relayWatchers.delete(sessionId);
            }
            const queueKey = DEV_WORKER_RELAY_REQUEST_PREFIX + sessionId;
            const queue = await sharedStore.get(queueKey, []);
            for (const requestId of Array.isArray(queue) ? queue : []) {
                await sharedStore.remove(DEV_WORKER_RELAY_DATA_PREFIX + sessionId + ':' + requestId);
                await sharedStore.remove(DEV_WORKER_RELAY_RESPONSE_PREFIX + sessionId + ':' + requestId);
                await sharedStore.remove(DEV_WORKER_RELAY_ACK_PREFIX + sessionId + ':' + requestId);
            }
            await sharedStore.remove(DEV_WORKER_RELAY_SESSION_PREFIX + sessionId);
            await sharedStore.remove(queueKey);
        };
        const processRelaySession = async sessionId => {
            if (relayBusy.has(sessionId)) return;
            relayBusy.add(sessionId);
            try {
                const session = await sharedStore.get(DEV_WORKER_RELAY_SESSION_PREFIX + sessionId, null);
                if (!session || session.parentId !== parentId) return;
                if (Number(session.expiresAt) <= Date.now()) {
                    void cleanupRelaySession(sessionId);
                    return;
                }
                const queue = await sharedStore.get(DEV_WORKER_RELAY_REQUEST_PREFIX + sessionId, []);
                for (const requestId of Array.isArray(queue) ? queue.slice(-50) : []) {
                    if (!DEV_WORKER_RELAY_REQUEST_VALID(requestId)) continue;
                    const dataKey = DEV_WORKER_RELAY_DATA_PREFIX + sessionId + ':' + requestId;
                    const responseKey = DEV_WORKER_RELAY_RESPONSE_PREFIX + sessionId + ':' + requestId;
                    const ackKey = DEV_WORKER_RELAY_ACK_PREFIX + sessionId + ':' + requestId;
                    const [ack, existingResponse, payload] = await Promise.all([
                        sharedStore.get(ackKey, null),
                        sharedStore.get(responseKey, null),
                        sharedStore.get(dataKey, null)
                    ]);
                    if (ack || existingResponse || !payload || payload.id !== requestId) continue;
                    const reply = async value => {
                        if (await sharedStore.get(ackKey, null)) return;
                        await sharedStore.set(responseKey, { id: requestId, ...value, createdAt: Date.now() });
                    };
                    try {
                        const target = new URL(String(payload.url || ''), API);
                        const method = String(payload.method || 'GET').toUpperCase();
                        if (!DEV_WORKER_PATH_ALLOWED(target) || !DEV_WORKER_METHODS.has(method)) throw new Error('DEV_WORKER_RELAY_REQUEST_BLOCKED');
                        const headers = normalizeRelayHeaders(payload.headers);
                        const body = payload.body == null ? undefined : String(payload.body);
                        if (body && body.length > DEV_WORKER_RELAY_BODY_LIMIT) throw new Error('DEV_WORKER_RELAY_BODY_TOO_LARGE');
                        if (Date.now() - Number(payload.createdAt || 0) > 30000) throw new Error('DEV_WORKER_RELAY_REQUEST_EXPIRED');
                        const response = await PAGE.fetch(target.href, { method, headers, body, mode: 'cors', cache: 'no-store', credentials: 'omit' });
                        const responseBody = await response.arrayBuffer();
                        if (responseBody.byteLength > DEV_WORKER_RELAY_RESPONSE_LIMIT) throw new Error('DEV_WORKER_RELAY_RESPONSE_TOO_LARGE');
                        const responseHeaders = [...response.headers.entries()].filter(([name]) => !/^(?:set-cookie|set-cookie2|content-length|content-encoding|transfer-encoding|connection)$/i.test(name));
                        await reply({ status: response.status, statusText: response.statusText, headers: responseHeaders, body: encodeRelayBody(responseBody) });
                    } catch (error) {
                        await reply({ error: String(error?.message || error || 'DEV_WORKER_RELAY_FAILED') });
                    }
                }
            } catch {
            } finally {
                relayBusy.delete(sessionId);
            }
        };
        const startRelayWatcher = async sessionId => {
            if (!DEV_WORKER_RELAY_SESSION_VALID(sessionId) || relayWatchers.has(sessionId)) return false;
            const session = await sharedStore.get(DEV_WORKER_RELAY_SESSION_PREFIX + sessionId, null);
            if (!session || session.parentId !== parentId || Number(session.expiresAt) <= Date.now()) return false;
            const queueKey = DEV_WORKER_RELAY_REQUEST_PREFIX + sessionId;
            const listenerId = sharedStore.listen(queueKey, () => { void processRelaySession(sessionId); });
            const expiryTimer = PAGE.setTimeout(() => { void cleanupRelaySession(sessionId); }, Math.max(0, Number(session.expiresAt) - Date.now()));
            relayWatchers.set(sessionId, { listenerId, expiryTimer });
            await processRelaySession(sessionId);
            return true;
        };
        Object.defineProperty(PAGE, 'YODAWY_DEV_WORKER_RELAY_REGISTER', {
            configurable: true,
            value: async sessionId => {
                const id = String(sessionId || '').trim();
                if (!DEV_WORKER_RELAY_SESSION_VALID(id)) throw new Error('DEV_WORKER_RELAY_INVALID_SESSION');
                const createdAt = Date.now();
                await sharedStore.set(DEV_WORKER_RELAY_SESSION_PREFIX + id, { parentId, createdAt, expiresAt: createdAt + DEV_WORKER_RELAY_TTL });
                const existing = await sharedStore.get(sessionsKey, []);
                const sessions = Array.isArray(existing) ? existing.filter(item => DEV_WORKER_RELAY_SESSION_VALID(item) && item !== id) : [];
                sessions.push(id);
                await sharedStore.set(sessionsKey, sessions.slice(-50));
                if (!await startRelayWatcher(id)) throw new Error('DEV_WORKER_RELAY_REGISTRATION_FAILED');
                return true;
            }
        });
        void (async () => {
            const existing = await sharedStore.get(sessionsKey, []);
            const sessions = [];
            for (const sessionId of Array.isArray(existing) ? existing : []) {
                if (!DEV_WORKER_RELAY_SESSION_VALID(sessionId)) continue;
                const session = await sharedStore.get(DEV_WORKER_RELAY_SESSION_PREFIX + sessionId, null);
                if (session?.parentId === parentId && Number(session.expiresAt) > Date.now() && await startRelayWatcher(sessionId)) sessions.push(sessionId);
                else await cleanupRelaySession(sessionId);
            }
            await sharedStore.set(sessionsKey, sessions);
        })().catch(() => {});
    }

    const requestViaMiniScreens = async (target, init = {}) => {
        const sessionId = getWorkerRelaySessionId();
        if (!sessionId) throw new Error('DEV_WORKER_RELAY_UNAVAILABLE: Open NiceDeer from its Mini Screens approval task.');
        const session = await sharedStore.get(DEV_WORKER_RELAY_SESSION_PREFIX + sessionId, null);
        if (!session || Number(session.expiresAt) <= Date.now()) throw new Error('DEV_WORKER_RELAY_UNAVAILABLE: Open NiceDeer from its Mini Screens approval task.');
        const requestId = relayRandomId();
        const queueKey = DEV_WORKER_RELAY_REQUEST_PREFIX + sessionId;
        const dataKey = DEV_WORKER_RELAY_DATA_PREFIX + sessionId + ':' + requestId;
        const responseKey = DEV_WORKER_RELAY_RESPONSE_PREFIX + sessionId + ':' + requestId;
        const ackKey = DEV_WORKER_RELAY_ACK_PREFIX + sessionId + ':' + requestId;
        const method = String(init.method || 'GET').toUpperCase();
        const body = init.body == null ? null : String(init.body);
        if (body && body.length > DEV_WORKER_RELAY_BODY_LIMIT) throw new Error('DEV_WORKER_RELAY_BODY_TOO_LARGE');
        await sharedStore.set(dataKey, { id: requestId, url: target.href, method, headers: normalizeRelayHeaders(init.headers), body, createdAt: Date.now() });
        const append = relayQueueWrite.then(async () => {
            const queue = await sharedStore.get(queueKey, []);
            const values = Array.isArray(queue) ? queue.filter(DEV_WORKER_RELAY_REQUEST_VALID) : [];
            await sharedStore.set(queueKey, [...new Set([...values.slice(-49), requestId])]);
        });
        relayQueueWrite = append.catch(() => {});
        await append;
        const deadline = Date.now() + 25000;
        while (Date.now() < deadline) {
            const result = await sharedStore.get(responseKey, null);
            if (result?.id === requestId) {
                await sharedStore.set(ackKey, { id: requestId, completedAt: Date.now() });
                await sharedStore.remove(dataKey);
                await sharedStore.remove(responseKey);
                if (result.error) throw new Error(result.error);
                const status = Number(result.status);
                if (!status) throw new Error('DEV_WORKER_RELAY_EMPTY_RESPONSE');
                const headers = new PAGE.Headers(result.headers || []);
                const responseBody = decodeRelayBody(result.body || '');
                const response = [204, 205, 304].includes(status) ? null : responseBody;
                return new PAGE.Response(response, { status, statusText: result.statusText || '', headers });
            }
            await relayDelay(120);
        }
        await sharedStore.set(ackKey, { id: requestId, completedAt: Date.now(), timeout: true });
        await sharedStore.remove(dataKey);
        throw new Error('DEV_WORKER_RELAY_TIMEOUT: ' + target.pathname);
    };    const workerFetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input?.url || String(input);
        const target = new URL(url, API);
        if (!DEV_WORKER_PATH_ALLOWED(target)) throw new Error('WORKER_NETWORK_ORIGIN_BLOCKED');
        if (ENVIRONMENT !== 'DEVELOPMENT') return PAGE.fetch(input, init);
        if (PAGE.location.hostname.toLowerCase() === 'nicedeer.net') return requestViaMiniScreens(target, init);
        if (typeof GM_xmlhttpRequest !== 'function') return PAGE.fetch(input, init);
        const requestHeaders = normalizeRelayHeaders(init.headers);
        const raw = await new Promise((resolve, reject) => {
            try {
                GM_xmlhttpRequest({
                    method: String(init.method || input?.method || 'GET').toUpperCase(),
                    url: target.href,
                    headers: requestHeaders,
                    data: init.body,
                    responseType: 'arraybuffer',
                    anonymous: true,
                    nocache: true,
                    timeout: 20000,
                    onload: resolve,
                    onerror: () => reject(new Error('DEV_GM_NETWORK_ERROR: ' + target.pathname)),
                    ontimeout: () => reject(new Error('DEV_GM_NETWORK_TIMEOUT: ' + target.pathname)),
                    onabort: () => reject(new Error('DEV_GM_NETWORK_ABORTED: ' + target.pathname))
                });
            } catch (error) {
                reject(error);
            }
        });
        const status = Number(raw.status);
        if (!status) throw new Error('DEV_GM_NETWORK_EMPTY_RESPONSE: ' + target.pathname);
        const headers = new PAGE.Headers();
        for (const line of String(raw.responseHeaders || '').split(/\r?\n/)) {
            const index = line.indexOf(':');
            if (index <= 0) continue;
            const name = line.slice(0, index).trim();
            if (!name || /^(?:set-cookie|set-cookie2|content-length|content-encoding|transfer-encoding|connection)$/i.test(name)) continue;
            try { headers.append(name, line.slice(index + 1).trim()); } catch {}
        }
        const body = [204, 205, 304].includes(status) ? null : raw.response ?? raw.responseText ?? '';
        return new PAGE.Response(body, { status, statusText: raw.statusText || '', headers });
    };
    const installToolBoxSizing = () => {
        const id = 'yd-tools-box-sizing';
        if (PAGE.document.getElementById(id)) return;
        const scope = ':where([id^="yd"],[id^="tm"],[id^="ms-"],[id^="noitems"],[id^="ordered"],[class*="yd-"],[class*="yds-"],[class*="tm-"],[class*="ms-"],[class*="noitems-"],[class*="ordered-"])';
        const style = PAGE.document.createElement('style');
        style.id = id;
        style.textContent = scope + ',' + scope + ' *,' + scope + '::before,' + scope + '::after,' + scope + ' *::before,' + scope + ' *::after{box-sizing:border-box!important}';
        (PAGE.document.head || PAGE.document.documentElement).appendChild(style);
    };
    installToolBoxSizing();
    const messages = await workerFetch(API + '/system-messages.json', { cache: 'no-store' }).then(response => response.ok ? response.json() : { messages: {} }).then(data => data.messages || {}).catch(() => ({}));
    const showError = failure => {
        if (PAGE.document.getElementById('yd-cloud-error')) return;
        const detail = String(failure?.message || failure || '').trim();
        const code = String(failure?.code || (messages[detail] ? detail : 'UNKNOWN_ERROR')).trim();
        const item = messages[code] || messages.UNKNOWN_ERROR || { title: 'SYSTEM ERROR', message: 'AN UNEXPECTED ERROR OCCURRED.' };
        const root = PAGE.document.createElement('div');
        root.id = 'yd-cloud-error';
        root.setAttribute('data-yd-screenshot-exclude', 'true');
        root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#17131acc;font:14px Arial,sans-serif';
        const card = PAGE.document.createElement('section');
        card.style.cssText = 'width:min(420px,calc(100% - 32px));padding:26px;border-radius:14px;background:#fff;color:#302833;border-top:5px solid #875A7B;box-shadow:0 18px 60px #0005';
        const title = PAGE.document.createElement('h3');
        title.textContent = item.title || 'SYSTEM ERROR';
        const message = PAGE.document.createElement('p');
        message.style.whiteSpace = 'pre-wrap';
        message.textContent = (item.message || 'AN UNEXPECTED ERROR OCCURRED.') + (detail && detail !== code && detail !== item.message ? '\n\nDETAIL: ' + detail : '') + '\nERROR CODE: ' + code;
        const button = PAGE.document.createElement('button');
        button.textContent = 'CLOSE';
        button.style.cssText = 'padding:10px 22px;border:0;border-radius:7px;background:#875A7B;color:#fff;cursor:pointer';
        button.onclick = () => root.remove();
        card.append(title, message, button);
        root.append(card);
        PAGE.document.body.append(root);
    };
    const request = async (path, options = {}) => {
        let response;
        try {
            response = await workerFetch(API + path, {
                method: options.method || 'GET',
                headers: { 'content-type': 'application/json', ...(options.token ? { authorization: 'Bearer ' + options.token } : {}) },
                body: options.body === undefined ? undefined : JSON.stringify(options.body),
                cache: 'no-store',
                credentials: 'omit'
            });
        } catch (cause) {
            const error = new Error('NETWORK_REQUEST_FAILED: ' + path + ' (' + String(cause?.message || cause || 'Network request failed') + ')');
            error.code = 'NETWORK_ERROR';
            error.status = 0;
            throw error;
        }
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            const error = new Error(data.error || 'REQUEST_FAILED');
            error.code = data.error || 'REQUEST_FAILED';
            error.status = response.status;
            error.data = data;
            throw error;
        }
        return data;
    };
    const loadStyle = async path => {
        const id = 'yd-fa-icons-style';
        const href = runtime + path + '?v=' + ASSET_VERSION;
        try {
            const existing = PAGE.document.getElementById(id);
            if (existing?.dataset.workerHref === href && existing.sheet) return true;
            const response = await workerFetch(href, { cache: 'no-store', credentials: 'omit' });
            if (!response.ok) return false;
            const style = existing?.tagName === 'STYLE' ? existing : PAGE.document.createElement('style');
            style.id = id;
            style.dataset.workerHref = href;
            style.textContent = (await response.text()).replace(/@font-face\{[^}]*\}/g, '');
            if (!style.isConnected) (PAGE.document.head || PAGE.document.documentElement).append(style);
            return Boolean(style.sheet);
        } catch {
            return false;
        }
    };
    const loadScript = async path => {
        const response = await workerFetch(runtime + path + '?v=' + ASSET_VERSION, { cache: 'no-store', credentials: 'omit' });
        if (!response.ok) throw new Error('RUNTIME_ASSET_FAILED: ' + path + ' (HTTP ' + response.status + ')');
        const script = PAGE.document.createElement('script');
        script.textContent = await response.text();
        try {
            (PAGE.document.head || PAGE.document.documentElement).append(script);
        } finally {
            script.remove();
        }
        return true;
    };
    let accessToken = '';
    let user = null;
    let context = null;
    const AUTH_REFRESH_KEY = 'yd-cloud-refresh-v1';
    const AUTH_SESSION_KEY = 'yd-cloud-session-v1';
    const AUTH_REFRESH_LOCK_KEY = 'yd-cloud-refresh-lock-v1';
    const AUTH_ACCESS_SKEW = 15000;
    const AUTH_REFRESH_LOCK_TTL = 30000;
    const AUTH_REFRESH_LOCK_TIMEOUT = 45000;
    const authTabId = relayRandomId();
    const save = async token => {
        if (token) await STORE.set(AUTH_REFRESH_KEY, token);
        else {
            await STORE.remove(AUTH_REFRESH_KEY);
            await STORE.remove(AUTH_SESSION_KEY);
        }
    };
    const apply = async data => {
        if (!data?.accessToken || !data?.refreshToken || !data?.user?.id) throw new Error('Invalid cloud authentication response');
        accessToken = String(data.accessToken);
        user = Object.freeze({ ...data.user });
        const expiresIn = Math.max(60, Number(data.expiresIn) || 900);
        await save(data.refreshToken);
        await STORE.set(AUTH_SESSION_KEY, {
            accessToken,
            refreshToken: data.refreshToken,
            user: { ...user },
            expiresAt: Date.now() + expiresIn * 1000 - AUTH_ACCESS_SKEW
        });
    };
    const adoptSharedSession = async differentOnly => {
        const state = await STORE.get(AUTH_SESSION_KEY, null);
        const refreshToken = String(await STORE.get(AUTH_REFRESH_KEY) || '');
        if (!state?.accessToken || !state?.user?.id || !state.refreshToken || state.refreshToken !== refreshToken || Number(state.expiresAt) <= Date.now() + AUTH_ACCESS_SKEW) return false;
        if (differentOnly && state.accessToken === accessToken) return false;
        accessToken = String(state.accessToken);
        user = Object.freeze({ ...state.user });
        return true;
    };
    const acquireRefreshLock = async () => {
        const deadline = Date.now() + AUTH_REFRESH_LOCK_TIMEOUT;
        while (Date.now() < deadline) {
            const active = await STORE.get(AUTH_REFRESH_LOCK_KEY, null);
            if (active && Number(active.expiresAt) > Date.now()) {
                await relayDelay(150);
                continue;
            }
            await STORE.set(AUTH_REFRESH_LOCK_KEY, { owner: authTabId, expiresAt: Date.now() + AUTH_REFRESH_LOCK_TTL });
            await relayDelay(300);
            const confirmed = await STORE.get(AUTH_REFRESH_LOCK_KEY, null);
            if (confirmed?.owner === authTabId) return authTabId;
        }
        throw new Error('AUTH_REFRESH_LOCK_TIMEOUT');
    };
    const releaseRefreshLock = async owner => {
        try {
            const active = await STORE.get(AUTH_REFRESH_LOCK_KEY, null);
            if (active?.owner === owner) await STORE.remove(AUTH_REFRESH_LOCK_KEY);
        } catch {}
    };
    let refreshTask = null;
    const refresh = async (force = false) => {
        if (refreshTask) return refreshTask;
        refreshTask = (async () => {
            if (await adoptSharedSession(force)) return true;
            const owner = await acquireRefreshLock();
            try {
                if (await adoptSharedSession(force)) return true;
                const token = String(await STORE.get(AUTH_REFRESH_KEY) || '');
                if (!token) return false;
                try {
                    await apply(await request('/api/auth/refresh', { method: 'POST', body: { refreshToken: token } }));
                    return true;
                } catch (error) {
                    if (error.status !== 401) throw error;
                    const latest = String(await STORE.get(AUTH_REFRESH_KEY) || '');
                    if (latest && latest !== token) {
                        if (await adoptSharedSession(true)) return true;
                        try {
                            await apply(await request('/api/auth/refresh', { method: 'POST', body: { refreshToken: latest } }));
                            return true;
                        } catch (retryError) {
                            if (retryError.status !== 401) throw retryError;
                            if (await adoptSharedSession(true)) return true;
                            if (String(await STORE.get(AUTH_REFRESH_KEY) || '') === latest) await save('');
                            return false;
                        }
                    }
                    if (latest === token) await save('');
                    return false;
                }
            } finally {
                await releaseRefreshLock(owner);
            }
        })();
        try { return await refreshTask; }
        finally { refreshTask = null; }
    };
    const authorizedRequest = async (path, options = {}) => {
        try {
            return await request(path, { ...options, token: accessToken });
        } catch (error) {
            if (error.status !== 401 || !await refresh(true)) throw error;
            return request(path, { ...options, token: accessToken });
        }
    };
    const mountLogin = () => new Promise(resolve => {
        const root = PAGE.document.createElement('div');
        root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#17131acc;font:14px Arial,sans-serif';
        const form = PAGE.document.createElement('form');
        form.style.cssText = 'width:min(380px,calc(100% - 32px));padding:28px;border-radius:16px;background:#fff;color:#302833;display:grid;gap:14px;box-shadow:0 18px 60px #0005';
        const heading = PAGE.document.createElement('h2');
        heading.textContent = 'YODAWY Dashboard';
        const username = PAGE.document.createElement('input');
        username.placeholder = 'User ID';
        username.autocomplete = 'username';
        username.required = true;
        const password = PAGE.document.createElement('input');
        password.placeholder = 'Password';
        password.type = 'password';
        password.autocomplete = 'current-password';
        password.required = true;
        const button = PAGE.document.createElement('button');
        button.textContent = 'SIGN IN';
        button.style.cssText = 'padding:12px;border:0;border-radius:7px;background:#875A7B;color:#fff;font-weight:700;cursor:pointer';
        const error = PAGE.document.createElement('p');
        error.style.cssText = 'margin:0;color:#a22;min-height:18px';
        form.append(heading, username, password, button, error);
        root.append(form);
        PAGE.document.body.append(root);
        form.onsubmit = async event => {
            event.preventDefault();
            button.disabled = true;
            error.textContent = '';
            try {
                await apply(await request('/api/auth/login', { method: 'POST', body: { username: username.value, password: password.value } }));
                password.value = '';
                root.remove();
                resolve(true);
            } catch (failure) {
                error.textContent = (messages[failure.code] || messages.UNKNOWN_ERROR || {}).message || 'LOGIN FAILED';
            } finally {
                button.disabled = false;
            }
        };
    });
    try {
        if (!await refresh()) await mountLogin();
        const data = await request('/api/dashboard/bootstrap', { token: accessToken });
        context = Object.freeze({
            user,
            data,
            assetVersion: ASSET_VERSION,
            request: authorizedRequest,
            fetch: workerFetch,
            logout: async () => {
                try { await request('/api/auth/logout', { method: 'POST', token: accessToken }); }
                finally { accessToken = ''; user = null; await save(''); PAGE.location.reload(); }
            },
            changePassword: async (currentPassword, newPassword) => {
                const result = await request('/api/auth/change-password', { method: 'POST', token: accessToken, body: { currentPassword, newPassword } });
                accessToken = '';
                user = null;
                await save('');
                return result;
            }
        });
        Object.defineProperty(PAGE, 'YODAWY_CLOUD_CONTEXT', { value: context, configurable: true });
        if (!await loadStyle('fa-icons.css')) {
            const error = new Error('FONT_AWESOME_STYLESHEET_UNAVAILABLE: ' + runtime + 'fa-icons.css');
            error.code = 'FONT_AWESOME_STYLESHEET_UNAVAILABLE';
            throw error;
        }
        const fontAssets = [
            { path: 'webfonts/6.7.2/fa-solid-900.woff2', family: 'YD Font Awesome 6 Free', weight: '900' },
            { path: 'webfonts/6.7.2/fa-regular-400.woff2', family: 'YD Font Awesome 6 Free', weight: '400' },
            { path: 'webfonts/6.7.2/fa-brands-400.woff2', family: 'YD Font Awesome 6 Brands', weight: '400' }
        ];
        await Promise.all(fontAssets.map(async asset => {
            try {
                const response = await workerFetch(runtime + asset.path + '?v=' + ASSET_VERSION, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
                if (!response.ok) throw new Error('HTTP ' + response.status);
                const data = await response.arrayBuffer();
                const signature = new Uint8Array(data).slice(0, 4).reduce((value, byte) => value + byte.toString(16).padStart(2, '0'), '');
                if (signature !== '774f4632') throw new Error('INVALID_WOFF2_SIGNATURE');
                const face = new PAGE.FontFace(asset.family, data, { weight: asset.weight, style: 'normal' });
                const loadedFace = await face.load();
                if (loadedFace.status !== 'loaded') throw new Error('FONT_FACE_NOT_LOADED');
                PAGE.document.fonts.add(loadedFace);
                await PAGE.document.fonts.load(asset.weight + ' 16px "' + asset.family + '"');
                if (!PAGE.document.fonts.check(asset.weight + ' 16px "' + asset.family + '"')) throw new Error('FONT_FACE_NOT_REGISTERED');
            } catch (cause) {
                const error = new Error('FONT_ASSET_LOAD_FAILED: ' + runtime + asset.path + ' (' + String(cause?.message || cause) + ')');
                error.code = 'FONT_ASSET_LOAD_FAILED';
                throw error;
            }
        }));
        const assets = [
            'cloud-api-engine.js',
            'core-auth-engine.js',
            'core-permissions-engine.js',
            'core-visibility-engine.js',
            'core-module-loader.js',
            'tool-icons-engine.js',
            'core-tools-manager.js',
            'core-settings-engine.js',
            'core-announcements-engine.js',
            'dashboard-ui.js'
        ];
        for (const asset of assets) await loadScript(asset);
        const dashboardUI = PAGE.YODAWY_DASHBOARD_UI || PAGE.document.defaultView?.YODAWY_DASHBOARD_UI;
        if (!dashboardUI || typeof dashboardUI.init !== 'function') {
            const error = new Error('Dashboard UI runtime did not register an init function. Asset version: ' + ASSET_VERSION);
            error.code = 'DASHBOARD_UI_NOT_REGISTERED';
            throw error;
        }
        const YODAWY = {
            api: PAGE.YODAWY_API_ENGINE,
            auth: PAGE.YODAWY_AUTH_ENGINE,
            permissions: PAGE.YODAWY_PERMISSIONS_ENGINE,
            visibility: PAGE.YODAWY_VISIBILITY_ENGINE,
            settings: PAGE.YODAWY_SETTINGS_ENGINE,
            cloudAuth: { changePassword: context.changePassword, logout: context.logout },
            tools: PAGE.YODAWY_TOOLS_MANAGER,
            announcements: PAGE.YODAWY_ANNOUNCEMENTS_ENGINE,
            ui: dashboardUI,
            user,
            userId: user.id,
            userRole: user.role,
            get users() { return Array.isArray(data.users) ? data.users : []; },
            get userSettings() { return data.userSettings || {}; },
            authenticated: false
        };
        Object.defineProperty(PAGE, 'YODAWY', { value: YODAWY, configurable: true });
        YODAWY.auth.initialize({ authenticated: true, user, role: user.role, permissions: [] });
        YODAWY.settings.configure();
        await Promise.all([
            YODAWY.settings.load(),
            YODAWY.permissions.load(),
            YODAWY.visibility.load(),
            YODAWY.tools.loadManifest(),
            YODAWY.announcements.load()
        ]);
        const roleAsset = user.role === 'SUPER_ADMIN' ? 'super-admin-engine.js' : user.role === 'ADMIN' ? 'admin-engine.js' : 'user-engine.js';
        await loadScript(roleAsset);
        const engine = user.role === 'SUPER_ADMIN' ? PAGE.YODAWY_SUPER_ADMIN_ENGINE : user.role === 'ADMIN' ? PAGE.YODAWY_ADMIN_ENGINE : PAGE.YODAWY_USER_ENGINE;
        if (!engine || typeof YODAWY.init !== 'function') throw new Error('ROLE_ENGINE_UNAVAILABLE');
        await YODAWY.init();
        await YODAWY.tools.sync();
        await loadScript('live-update-engine.js');
        await PAGE.YODAWY_LIVE_UPDATE_ENGINE?.start?.();
        const toolSyncFailures = YODAWY.tools.getSyncFailures?.() || [];
        if (toolSyncFailures.length) PAGE.dispatchEvent(new PAGE.CustomEvent('yodawy-tools-sync-error', { detail: { failures: toolSyncFailures } }));
        PAGE.__YD_CLOUD_BOOTSTRAP_STATUS__ = { state: 'READY', timestamp: Date.now() };
        PAGE.dispatchEvent(new PAGE.CustomEvent('yodawy-cloud-ready', { detail: { user, data } }));
    } catch (error) {
        PAGE.__YD_CLOUD_BOOTSTRAP_STATUS__ = { state: 'FAILED', timestamp: Date.now(), message: String(error?.message || error || 'Unknown bootstrap error') };
        showError(error);
        throw error;
    }
})(PAGE, STORE).catch(error => {
    const message = String(error?.message || error || 'Unknown bootstrap error');
    try {
        PAGE.__YD_CLOUD_BOOTSTRAP_STATUS__ = { state: 'FAILED', timestamp: Date.now(), message };
        const display = () => {
            const document = PAGE.document;
            const host = document.body || document.documentElement;
            if (!host) return;
            if (document.getElementById('yd-cloud-bootstrap-failure')) return;
            if (document.getElementById('yd-cloud-error')) return;
            const node = document.createElement('div');
            node.id = 'yd-cloud-bootstrap-failure';
            node.setAttribute('data-yd-screenshot-exclude', 'true');
            node.style.cssText = 'position:fixed;z-index:2147483647;top:14px;right:14px;max-width:min(520px,calc(100% - 28px));padding:12px 15px;border-left:4px solid #dc4343;border-radius:9px;background:#20242c;color:#fff;font:12px/1.5 Arial,sans-serif;box-shadow:0 5px 20px #0004;white-space:pre-wrap';
            node.textContent = 'YODAWY DASHBOARD FAILED TO START\n' + message;
            host.appendChild(node);
        };
        if (PAGE.document.body || PAGE.document.documentElement) display();
        else PAGE.document.addEventListener('DOMContentLoaded', display, { once: true });
    } catch {}
    throw error;
});