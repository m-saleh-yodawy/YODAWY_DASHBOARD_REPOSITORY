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
        const safeMethods = new Set(['search', 'search_read', 'read', 'web_read', 'web_search_read', 'web_read_group', 'read_group', 'fields_get', 'name_search', 'name_get', 'default_get', 'check_access_rights', 'check_access_rule', 'has_group', 'get_views', 'get_view', 'load_views', 'load_menus', 'fields_view_get', 'context_get', 'get_bindings', 'get_action', 'get_empty_list_help', 'get_formview_id', 'get_view_id', 'get_metadata', 'get_external_id', 'get_base_url', 'get_param', 'get_values', 'get_installed_modules', 'get_module_info', 'get_company', 'get_companies', 'get_user_companies', 'get_model_access', 'get_access_action', 'get_selection', 'get_field_selection', 'get_property_definition', 'get_property_definitions', 'get_export_formats', 'get_import_templates', 'search_count', 'search_panel_select_range', 'search_panel_select_multi_range', 'message_fetch', 'message_format', 'message_partner_info', 'get_activity_data', 'get_activity_summary']);
        const safeModelMethods = new Map([['helpdesk.team', new Set(['retrieve_dashboard'])]]);
        const safeButtonMethods = new Map([['helpdesk.team', new Set(['action_view_ticket'])]]);
        const externalHosts = new Set(['portal.yodawy.com', 'chronicapi.yodawy.com', 'aws.yodawy.com']);
        const blockReason = (url, method, body) => {
            let target;
            try { target = new URL(url, PAGE.location.href); } catch { return ''; }
            const verb = String(method || 'GET').toUpperCase();
            if (['GET', 'HEAD', 'OPTIONS'].includes(verb)) return '';
            if (externalHosts.has(target.hostname)) return 'DEV_EXTERNAL_MUTATION_BLOCKED';
            if (target.origin !== PAGE.location.origin) return '';
            if (/\/web\/dataset\/call_button(?:\/|$)/.test(target.pathname)) {
                let payload = body;
                if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { payload = null; } }
                const pathParts = target.pathname.split('/');
                const model = String(payload?.params?.model || pathParts[pathParts.indexOf('call_button') + 1] || 'unknown');
                const actionMethod = String(payload?.params?.method || payload?.method || pathParts[pathParts.indexOf('call_button') + 2] || 'unknown').toLowerCase();
                if (!safeButtonMethods.get(model)?.has(actionMethod)) return 'DEV_ODOO_ACTION_BLOCKED:' + model + '.' + actionMethod;
            }
            if (/\/web\/binary\/(?:upload_attachment|saveas_ajax)(?:\/|$)/.test(target.pathname)) return 'DEV_ODOO_UPLOAD_BLOCKED';
            if (/\/web\/dataset\/call_kw(?:\/|$)/.test(target.pathname)) {
                let payload = body;
                if (typeof payload === 'string') { try { payload = JSON.parse(payload); } catch { payload = null; } }
                const routeMethod = target.pathname.match(/\/call_kw\/[^/]+\/([^/]+)$/)?.[1] || '';
                const rpcMethod = String(payload?.params?.method || routeMethod).toLowerCase();
                const pathParts = target.pathname.split('/');
                const callKwIndex = pathParts.indexOf('call_kw');
                const model = String(payload?.params?.model || (callKwIndex >= 0 ? pathParts[callKwIndex + 1] : '') || 'unknown');
                if (!safeMethods.has(rpcMethod) && !safeModelMethods.get(model)?.has(rpcMethod)) return 'DEV_ODOO_MUTATION_BLOCKED:' + model + '.' + (rpcMethod || 'unknown');
            }
            return '';
        };
        const blockedBody = (reason, id = null) => JSON.stringify({
            jsonrpc: '2.0',
            id,
            error: {
                code: 200,
                message: 'Odoo Server Error',
                data: {
                    name: 'odoo.exceptions.UserError',
                    message: 'Development safety mode blocked a live Odoo or Portal mutation.',
                    arguments: [reason],
                    debug: reason
                }
            }
        });
        const blockedExternalBody = reason => JSON.stringify({ error: { code: 403, message: reason, data: { message: 'Development safety mode blocked a live Odoo or Portal mutation.' } } });
        const parsePayload = body => {
            if (typeof body !== 'string') return body;
            try { return JSON.parse(body); } catch { return null; }
        };
        const isOdooRpc = target => target.origin === PAGE.location.origin && /\/web\/dataset\/call_(?:kw|button)(?:\/|$)/.test(target.pathname);
        const originalFetch = PAGE.fetch.bind(PAGE);
        PAGE.fetch = async (input, init = {}) => {
            const url = typeof input === 'string' ? input : input?.url || String(input);
            const target = new URL(url, PAGE.location.href);
            const method = init.method || input?.method || 'GET';
            let body = init.body;
            if (body === undefined && typeof input?.clone === 'function') {
                try { body = await input.clone().text(); } catch {}
            }
            const reason = blockReason(url, method, body);
            if (reason) {
                const localOdooRequest = target.origin === PAGE.location.origin;
                const responseBody = isOdooRpc(target) ? blockedBody(reason, parsePayload(body)?.id) : blockedExternalBody(reason);
                return new PAGE.Response(responseBody, { status: localOdooRequest ? 200 : 403, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
            }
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
                const target = new URL(request.url, PAGE.location.href);
                const payload = parsePayload(body);
                const localOdooRequest = target.origin === PAGE.location.origin;
                const responseText = isOdooRpc(target) ? blockedBody(reason, payload?.id) : blockedExternalBody(reason);
                let responseValue = responseText;
                if (this.responseType === 'json') {
                    try { responseValue = JSON.parse(responseText); } catch { responseValue = null; }
                }
                const setValue = (key, value) => { try { Object.defineProperty(this, key, { configurable: true, get: () => value }); } catch {} };
                const setMethod = (key, method) => { try { Object.defineProperty(this, key, { configurable: true, writable: true, value: method }); } catch {} };
                setValue('readyState', 4);
                setValue('status', localOdooRequest ? 200 : 403);
                setValue('statusText', localOdooRequest ? 'OK' : 'Forbidden');
                setValue('responseText', responseText);
                setValue('response', responseValue);
                setValue('responseURL', new URL(request.url, PAGE.location.href).href);
                setMethod('getResponseHeader', name => {
                    const key = String(name || '').toLowerCase();
                    if (key === 'content-type') return 'application/json; charset=utf-8';
                    if (key === 'cache-control') return 'no-store';
                    return null;
                });
                setMethod('getAllResponseHeaders', () => 'content-type: application/json; charset=utf-8\r\ncache-control: no-store\r\n');
                PAGE.queueMicrotask(() => {
                    try { this.dispatchEvent(new PAGE.Event('readystatechange')); } catch {}
                    try { this.dispatchEvent(new PAGE.Event('load')); } catch {}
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
    const ASSET_VERSION = '20261211-dev-helpdesk-open-ticket-action-v7';

    const DEV_WORKER_ORIGIN = new URL(API).origin;
    const DEV_WORKER_PATH_ALLOWED = target => target.origin === DEV_WORKER_ORIGIN && (target.pathname.startsWith('/api/') || target.pathname.startsWith('/runtime/') || target.pathname === '/system-messages.json');
    const DEV_WORKER_REQUEST_HEADERS = new Set(['accept', 'authorization', 'content-type']);
    const DEV_WORKER_BODY_LIMIT = 1048576;
    const DEV_WORKER_RESPONSE_LIMIT = 4194304;
    const DEV_PROVIDER_SESSION_VALID = value => /^[a-z0-9-]{8,60}$/i.test(String(value || ''));
    const delay = ms => new Promise(resolve => PAGE.setTimeout(resolve, ms));
    const randomId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);

    const normalizeRequestHeaders = source => {
        const result = {};
        if (source instanceof PAGE.Headers) {
            source.forEach((value, key) => {
                if (DEV_WORKER_REQUEST_HEADERS.has(key.toLowerCase())) result[key] = value;
            });
        } else if (Array.isArray(source)) {
            for (const [key, value] of source) {
                if (DEV_WORKER_REQUEST_HEADERS.has(String(key).toLowerCase())) result[key] = String(value);
            }
        } else if (source && typeof source === 'object') {
            for (const [key, value] of Object.entries(source)) {
                if (DEV_WORKER_REQUEST_HEADERS.has(key.toLowerCase())) result[key] = String(value);
            }
        }
        return result;
    };

    const getProviderSessionId = () => {
        let value = '';
        try { value = new URLSearchParams(PAGE.location.search).get('yd_session') || ''; } catch {}
        if (!DEV_PROVIDER_SESSION_VALID(value)) {
            try { value = PAGE.sessionStorage.getItem('yd_provider_approval_session_v3') || ''; } catch {}
        } else {
            try { PAGE.sessionStorage.setItem('yd_provider_approval_session_v3', value); } catch {}
        }
        return DEV_PROVIDER_SESSION_VALID(value) ? value : '';
    };

    const installProviderSessionPropagation = () => {
        const sessionId = getProviderSessionId();
        if (!sessionId) return false;
        const decorate = element => {
            if (!element || element.nodeType !== 1) return;
            const attribute = element.matches('a[href],area[href]') ? 'href' : element.matches('form') ? 'action' : element.matches('button[formaction],input[formaction]') ? 'formaction' : '';
            if (!attribute) return;
            const value = element.getAttribute(attribute) || (attribute === 'action' ? PAGE.location.href : '');
            if (!value || /^\s*(?:#|javascript:|mailto:|tel:)/i.test(value)) return;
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

    if (ENVIRONMENT === 'DEVELOPMENT' && PAGE.location.hostname.toLowerCase() === 'nicedeer.net') installProviderSessionPropagation();

    const workerFetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input?.url || String(input);
        const target = new URL(url, API);
        if (!DEV_WORKER_PATH_ALLOWED(target)) throw new Error('WORKER_NETWORK_ORIGIN_BLOCKED');
        if (ENVIRONMENT !== 'DEVELOPMENT') return PAGE.fetch(input, init);
        if (typeof GM_xmlhttpRequest !== 'function') {
            if (PAGE.location.hostname.toLowerCase() === 'nicedeer.net') throw new Error('DEV_GM_NETWORK_UNAVAILABLE: refresh the Yodawy Development Loader and allow its Worker connection.');
            return PAGE.fetch(input, init);
        }
        const method = String(init.method || input?.method || 'GET').toUpperCase();
        const body = init.body;
        if (typeof body === 'string' && body.length > DEV_WORKER_BODY_LIMIT) throw new Error('DEV_WORKER_REQUEST_TOO_LARGE');
        const requestHeaders = normalizeRequestHeaders(init.headers);
        const raw = await new Promise((resolve, reject) => {
            try {
                GM_xmlhttpRequest({
                    method,
                    url: target.href,
                    headers: requestHeaders,
                    data: body,
                    responseType: 'arraybuffer',
                    anonymous: true,
                    nocache: true,
                    timeout: 30000,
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
        const responseBody = raw.response ?? raw.responseText ?? '';
        if (Number(responseBody?.byteLength || 0) > DEV_WORKER_RESPONSE_LIMIT) throw new Error('DEV_GM_RESPONSE_TOO_LARGE: ' + target.pathname);
        const headers = new PAGE.Headers();
        for (const line of String(raw.responseHeaders || '').split(/\r?\n/)) {
            const index = line.indexOf(':');
            if (index <= 0) continue;
            const name = line.slice(0, index).trim();
            if (!name || /^(?:set-cookie|set-cookie2|content-length|content-encoding|transfer-encoding|connection)$/i.test(name)) continue;
            try { headers.append(name, line.slice(index + 1).trim()); } catch {}
        }
        const response = [204, 205, 304].includes(status) ? null : responseBody;
        return new PAGE.Response(response, { status, statusText: raw.statusText || '', headers });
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
    const authTabId = randomId();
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
                await delay(150);
                continue;
            }
            await STORE.set(AUTH_REFRESH_LOCK_KEY, { owner: authTabId, expiresAt: Date.now() + AUTH_REFRESH_LOCK_TTL });
            await delay(300);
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
        const themeResponse = await workerFetch(runtime + 'material-theme.css?v=' + ASSET_VERSION, { cache: 'no-store', credentials: 'omit' });
        if (!themeResponse.ok) throw new Error('MATERIAL_THEME_UNAVAILABLE: HTTP ' + themeResponse.status);
        const themeStyle = PAGE.document.getElementById('yd-material-theme-style') || PAGE.document.createElement('style');
        themeStyle.id = 'yd-material-theme-style';
        themeStyle.textContent = await themeResponse.text();
        if (!themeStyle.isConnected) (PAGE.document.head || PAGE.document.documentElement).append(themeStyle);
        if (!themeStyle.sheet) throw new Error('MATERIAL_THEME_STYLESHEET_NOT_APPLIED');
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
        (PAGE.document.head || PAGE.document.documentElement).append(themeStyle);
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