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
    const ASSET_VERSION = '20261203-nicedeer-opener-relay-v1';
    const DEV_WORKER_ORIGIN = new URL(API).origin;
    const DEV_MINISCREENS_ORIGIN = 'https://mini-screens.yodawy.com';
    const DEV_NICEDEER_ORIGIN = 'https://nicedeer.net';
    const DEV_WORKER_RELAY_REQUEST = 'YD_DEV_WORKER_RELAY_REQUEST';
    const DEV_WORKER_RELAY_RESPONSE = 'YD_DEV_WORKER_RELAY_RESPONSE';
    const DEV_WORKER_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
    const DEV_WORKER_PATH_ALLOWED = target => target.origin === DEV_WORKER_ORIGIN && (target.pathname.startsWith('/api/') || target.pathname.startsWith('/runtime/') || target.pathname === '/system-messages.json');
    const DEV_WORKER_RELAY_HEADERS = new Set(['accept', 'authorization', 'content-type']);
    const relayClients = new WeakSet();
    let relaySequence = 0;
    const relayPending = new Map();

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

    if (ENVIRONMENT === 'DEVELOPMENT' && PAGE.location.hostname.toLowerCase() === 'mini-screens.yodawy.com' && PAGE.location.pathname.startsWith('/approval-task-view/')) {
        Object.defineProperty(PAGE, 'YODAWY_DEV_WORKER_RELAY_REGISTER', {
            configurable: true,
            value: childWindow => {
                if (!childWindow || childWindow === PAGE || typeof childWindow.postMessage !== 'function') throw new Error('DEV_WORKER_RELAY_INVALID_WINDOW');
                relayClients.add(childWindow);
                return true;
            }
        });
        if (!PAGE.__YD_DEV_WORKER_RELAY_LISTENER__) {
            PAGE.__YD_DEV_WORKER_RELAY_LISTENER__ = true;
            PAGE.addEventListener('message', async event => {
                if (event.origin !== DEV_NICEDEER_ORIGIN || !relayClients.has(event.source)) return;
                const message = event.data;
                if (!message || message.type !== DEV_WORKER_RELAY_REQUEST || typeof message.id !== 'string' || message.id.length > 100) return;
                const reply = payload => {
                    try {
                        const transfer = payload.body instanceof ArrayBuffer && payload.body.byteLength ? [payload.body] : [];
                        event.source.postMessage({ type: DEV_WORKER_RELAY_RESPONSE, id: message.id, ...payload }, event.origin, transfer);
                    } catch {}
                };
                try {
                    const target = new URL(String(message.url || ''), API);
                    const method = String(message.method || 'GET').toUpperCase();
                    if (!DEV_WORKER_PATH_ALLOWED(target) || !DEV_WORKER_METHODS.has(method)) throw new Error('DEV_WORKER_RELAY_REQUEST_BLOCKED');
                    const headers = normalizeRelayHeaders(message.headers);
                    const body = message.body == null ? undefined : String(message.body);
                    if (body && body.length > 1048576) throw new Error('DEV_WORKER_RELAY_BODY_TOO_LARGE');
                    const response = await PAGE.fetch(target.href, { method, headers, body, cache: 'no-store', credentials: 'omit' });
                    const responseBody = await response.arrayBuffer();
                    const responseHeaders = [...response.headers.entries()].filter(([name]) => !/^(?:set-cookie|set-cookie2|content-length|content-encoding|transfer-encoding|connection)$/i.test(name));
                    reply({ status: response.status, statusText: response.statusText, headers: responseHeaders, body: responseBody });
                } catch (error) {
                    reply({ error: String(error?.message || error || 'DEV_WORKER_RELAY_FAILED') });
                }
            });
        }
    }

    const requestViaMiniScreens = (target, init = {}) => new Promise((resolve, reject) => {
        const opener = PAGE.opener;
        if (!opener || opener.closed) return reject(new Error('DEV_WORKER_RELAY_UNAVAILABLE: Open NiceDeer from its Mini Screens approval task.'));
        const id = 'yd-relay-' + Date.now().toString(36) + '-' + (++relaySequence).toString(36);
        const timer = PAGE.setTimeout(() => {
            relayPending.delete(id);
            reject(new Error('DEV_WORKER_RELAY_TIMEOUT: ' + target.pathname));
        }, 25000);
        relayPending.set(id, { resolve, reject, timer });
        try {
            opener.postMessage({
                type: DEV_WORKER_RELAY_REQUEST,
                id,
                url: target.href,
                method: String(init.method || 'GET').toUpperCase(),
                headers: normalizeRelayHeaders(init.headers),
                body: init.body == null ? null : String(init.body)
            }, DEV_MINISCREENS_ORIGIN);
        } catch (error) {
            PAGE.clearTimeout(timer);
            relayPending.delete(id);
            reject(error);
        }
    });

    if (ENVIRONMENT === 'DEVELOPMENT' && PAGE.location.hostname.toLowerCase() === 'nicedeer.net' && !PAGE.__YD_DEV_WORKER_RELAY_RESPONSE__) {
        PAGE.__YD_DEV_WORKER_RELAY_RESPONSE__ = true;
        PAGE.addEventListener('message', event => {
            if (event.origin !== DEV_MINISCREENS_ORIGIN || event.source !== PAGE.opener || event.data?.type !== DEV_WORKER_RELAY_RESPONSE) return;
            const pending = relayPending.get(event.data.id);
            if (!pending) return;
            relayPending.delete(event.data.id);
            PAGE.clearTimeout(pending.timer);
            if (event.data.error) {
                pending.reject(new Error(event.data.error));
                return;
            }
            try {
                const status = Number(event.data.status);
                if (!status) throw new Error('DEV_WORKER_RELAY_EMPTY_RESPONSE');
                const headers = new PAGE.Headers(event.data.headers || []);
                const body = [204, 205, 304].includes(status) ? null : event.data.body instanceof ArrayBuffer ? event.data.body : new ArrayBuffer(0);
                pending.resolve(new PAGE.Response(body, { status, statusText: event.data.statusText || '', headers }));
            } catch (error) {
                pending.reject(error);
            }
        });
    }

    const workerFetch = async (input, init = {}) => {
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
    const save = async token => token ? STORE.set('yd-cloud-refresh-v1', token) : STORE.remove('yd-cloud-refresh-v1');
    const apply = async data => {
        accessToken = data.accessToken;
        user = Object.freeze(data.user);
        await save(data.refreshToken);
    };
    let refreshTask = null;
    const refresh = async () => {
        if (refreshTask) return refreshTask;
        refreshTask = (async () => {
            const token = await STORE.get('yd-cloud-refresh-v1');
            if (!token) return false;
            try {
                await apply(await request('/api/auth/refresh', { method: 'POST', body: { refreshToken: token } }));
                return true;
            } catch (error) {
                await save('');
                if (error.status === 401) return false;
                throw error;
            }
        })();
        try { return await refreshTask; }
        finally { refreshTask = null; }
    };
    const authorizedRequest = async (path, options = {}) => {
        try {
            return await request(path, { ...options, token: accessToken });
        } catch (error) {
            if (error.status !== 401 || !await refresh()) throw error;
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