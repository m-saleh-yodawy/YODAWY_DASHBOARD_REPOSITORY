(async function (PAGE, STORE) {
    'use strict';
    if (PAGE.__YD_BOOKMARK_BOOTSTRAP__) return;
    PAGE.__YD_BOOKMARK_BOOTSTRAP__ = true;
try { PAGE.YODAWY_INPUT_TYPOGRAPHY?.destroy?.(); } catch {}
const API = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev';
    const runtime = API + '/runtime/';
    const ASSET_VERSION = '20261212-role-engine-fix-v1';
    const messages = await PAGE.fetch(API + '/system-messages.json', { cache: 'no-store' }).then(response => response.ok ? response.json() : { messages: {} }).then(data => data.messages || {}).catch(() => ({}));
    const showError = failure => {
        if (PAGE.document.getElementById('yd-cloud-error')) return;
        const detail = String(failure?.message || failure || '').trim();
        const code = String(failure?.code || (messages[detail] ? detail : 'UNKNOWN_ERROR')).trim();
        const item = messages[code] || messages.UNKNOWN_ERROR || { title: 'SYSTEM ERROR', message: 'AN UNEXPECTED ERROR OCCURRED.' };
        const root = PAGE.document.createElement('div');
        root.id = 'yd-cloud-error';
        root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:16px;background:rgba(33,37,41,.56);font:13px/1.5 "Nunito Sans",Roboto,"Segoe UI",Arial,sans-serif';
        const card = PAGE.document.createElement('section');
        card.setAttribute('role', 'alertdialog');
        card.style.cssText = 'width:min(440px,100%);box-sizing:border-box;padding:24px;border-radius:16px;background:#fff;color:#212529;border-top:4px solid #b42318;box-shadow:0 12px 40px rgba(33,37,41,.22)';
        const title = PAGE.document.createElement('h3');
        title.textContent = item.title || 'SYSTEM ERROR';
        const message = PAGE.document.createElement('p');
        message.style.whiteSpace = 'pre-wrap';
        message.textContent = (item.message || 'AN UNEXPECTED ERROR OCCURRED.') + (detail && detail !== code && detail !== item.message ? '\n\nDETAIL: ' + detail : '') + '\nERROR CODE: ' + code;
        const button = PAGE.document.createElement('button');
        button.textContent = 'CLOSE';
        button.style.cssText = 'height:36px;padding:0 16px;border:1px solid #8c959f;border-radius:8px;background:#fff;color:#017e84;font:inherit;font-weight:700;cursor:pointer';
        button.onclick = () => root.remove();
        card.append(title, message, button);
        root.append(card);
        PAGE.document.body.append(root);
    };
    const request = async (path, options = {}) => {
        let response;
        try {
            response = await PAGE.fetch(API + path, {
                method: options.method || 'GET',
                headers: { 'content-type': 'application/json', ...(options.token ? { authorization: 'Bearer ' + options.token } : {}) },
                body: options.body === undefined ? undefined : JSON.stringify(options.body),
                // No cache: 'no-store': it disables the browser's CORS preflight cache (an extra OPTIONS per call); API responses already send Cache-Control: no-store.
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
    const loadStyle = path => new Promise(resolve => {
        const id = 'yd-fa-icons-style';
        const href = runtime + path + '?v=' + ASSET_VERSION;
        const existing = PAGE.document.getElementById(id);
        if (existing?.href === href && existing.sheet) return resolve(true);
        const link = existing || PAGE.document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.crossOrigin = 'anonymous';
        link.href = href;
        link.onload = () => resolve(true);
        link.onerror = () => resolve(false);
        if (!existing) (PAGE.document.head || PAGE.document.documentElement).append(link);
    });
    const loadScript = async path => {
        const response = await PAGE.fetch(runtime + path + '?v=' + ASSET_VERSION, { cache: 'no-store', credentials: 'omit' });
        if (!response.ok) {
            const error = new Error('RUNTIME_ASSET_UNAVAILABLE: ' + path + ' (HTTP ' + response.status + ')');
            error.code = 'RUNTIME_ASSET_UNAVAILABLE';
            throw error;
        }
        const contentType = String(response.headers.get('content-type') || '').toLowerCase();
        const source = await response.text();
        if (!/(?:java|ecma)script/i.test(contentType) || !source.trim() || /^\s*(?:<!doctype\s+html|<html\b)/i.test(source)) {
            const error = new Error('RUNTIME_ASSET_INVALID: ' + path + ' (Content-Type: ' + (contentType || 'missing') + ')');
            error.code = 'RUNTIME_ASSET_INVALID';
            throw error;
        }
        const script = PAGE.document.createElement('script');
        script.textContent = source;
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
        root.id = 'yd-cloud-login';
        root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:16px;background:rgba(33,37,41,.56);font:13px/1.5 "Nunito Sans",Roboto,"Segoe UI",Arial,sans-serif;color:#212529';
        const style = PAGE.document.createElement('style');
        style.textContent = '#yd-cloud-login form{width:min(400px,100%);box-sizing:border-box;padding:32px;border-radius:16px;background:#fff;display:grid;gap:16px;box-shadow:0 12px 40px rgba(33,37,41,.22);border-top:4px solid #875A7B}' +
            '#yd-cloud-login h2{margin:0;font-size:20px;font-weight:700;line-height:1.3;color:#212529}' +
            '#yd-cloud-login .yd-login-sub{margin:-12px 0 0;font-size:13px;color:#5c636a}' +
            '#yd-cloud-login label{display:grid;gap:4px;font-size:12px;font-weight:600;color:#495057}' +
            '#yd-cloud-login input{box-sizing:border-box;width:100%;height:40px;padding:0 12px;border:1px solid #8c959f;border-radius:8px;background:#fff;color:#212529;font:inherit;font-size:14px;outline:none;transition:border-color .15s,box-shadow .15s}' +
            '#yd-cloud-login input:hover{border-color:#495057}' +
            '#yd-cloud-login input:focus{border-color:#017e84;box-shadow:0 0 0 3px rgba(1,126,132,.32)}' +
            '#yd-cloud-login input::placeholder{color:#5c636a;opacity:1}' +
            '#yd-cloud-login button{height:40px;margin-top:4px;border:0;border-radius:8px;background:#017e84;color:#fff;font:inherit;font-size:14px;font-weight:700;letter-spacing:.02em;cursor:pointer;transition:background-color .15s,box-shadow .15s}' +
            '#yd-cloud-login button:hover:not(:disabled){background:#01666b;box-shadow:0 1px 3px rgba(33,37,41,.2)}' +
            '#yd-cloud-login button:active:not(:disabled){background:#015a5e}' +
            '#yd-cloud-login button:focus-visible{outline:2px solid #017e84;outline-offset:2px}' +
            '#yd-cloud-login button:disabled{opacity:.6;cursor:progress}' +
            '#yd-cloud-login .yd-login-error{margin:0;min-height:20px;font-size:13px;color:#b42318}' +
            '#yd-cloud-login .yd-login-error:not(:empty){padding:8px 12px;border-radius:8px;background:#fdecea}';
        const form = PAGE.document.createElement('form');
        form.setAttribute('aria-labelledby', 'yd-cloud-login-title');
        const heading = PAGE.document.createElement('h2');
        heading.id = 'yd-cloud-login-title';
        heading.textContent = 'YODAWY Dashboard';
        const subtitle = PAGE.document.createElement('p');
        subtitle.className = 'yd-login-sub';
        subtitle.textContent = 'Sign in to your workspace';
        const username = PAGE.document.createElement('input');
        username.placeholder = 'User ID';
        username.autocomplete = 'username';
        username.required = true;
        username.spellcheck = false;
        const password = PAGE.document.createElement('input');
        password.placeholder = 'Password';
        password.type = 'password';
        password.autocomplete = 'current-password';
        password.required = true;
        const field = (text, input) => {
            const label = PAGE.document.createElement('label');
            label.append(text, input);
            return label;
        };
        const button = PAGE.document.createElement('button');
        button.type = 'submit';
        button.textContent = 'SIGN IN';
        const error = PAGE.document.createElement('p');
        error.className = 'yd-login-error';
        error.setAttribute('role', 'alert');
        form.append(heading, subtitle, field('User ID', username), field('Password', password), button, error);
        root.append(style, form);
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
        // Same shared theme as the Tampermonkey bootstrap, so both launchers look identical.
        const themeResponse = await PAGE.fetch(runtime + 'material-theme.css?v=' + ASSET_VERSION, { mode: 'cors', cache: 'no-store', credentials: 'omit' });
        if (!themeResponse.ok) {
            const error = new Error('MATERIAL_THEME_UNAVAILABLE: HTTP ' + themeResponse.status);
            error.code = 'MATERIAL_THEME_UNAVAILABLE';
            throw error;
        }
        const themeStyle = PAGE.document.getElementById('yd-material-theme-style') || PAGE.document.createElement('style');
        themeStyle.id = 'yd-material-theme-style';
        themeStyle.textContent = await themeResponse.text();
        if (!themeStyle.isConnected) (PAGE.document.head || PAGE.document.documentElement).append(themeStyle);
        if (!themeStyle.sheet) {
            const error = new Error('MATERIAL_THEME_STYLESHEET_NOT_APPLIED');
            error.code = 'MATERIAL_THEME_STYLESHEET_NOT_APPLIED';
            throw error;
        }
        const fontAssets = [
            { path: 'webfonts/6.7.2/fa-solid-900.woff2', family: 'YD Font Awesome 6 Free', weight: '900' },
            { path: 'webfonts/6.7.2/fa-regular-400.woff2', family: 'YD Font Awesome 6 Free', weight: '400' },
            { path: 'webfonts/6.7.2/fa-brands-400.woff2', family: 'YD Font Awesome 6 Brands', weight: '400' }
        ];
        await Promise.all(fontAssets.map(async asset => {
            try {
                const response = await PAGE.fetch(runtime + asset.path + '?v=' + ASSET_VERSION, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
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
        const roleEngineKey = user.role === 'SUPER_ADMIN' ? 'YODAWY_SUPER_ADMIN_ENGINE' : user.role === 'ADMIN' ? 'YODAWY_ADMIN_ENGINE' : 'YODAWY_USER_ENGINE';
        await loadScript(roleAsset);
        const engine = PAGE[roleEngineKey];
        if (!engine || typeof engine.initialize !== 'function') {
            const failure = new Error('The role engine asset did not register: ' + roleAsset + ' (' + user.role + ')');
            failure.code = 'ROLE_ENGINE_NOT_REGISTERED';
            throw failure;
        }
        if (typeof YODAWY.init !== 'function') {
            const failure = new Error('The role engine did not expose YODAWY.init(): ' + roleAsset);
            failure.code = 'ROLE_ENGINE_INIT_MISSING';
            throw failure;
        }
        const roleInitialized = await YODAWY.init();
        if (roleInitialized !== true) {
            const failure = new Error('The role engine returned an invalid initialization result: ' + roleAsset);
            failure.code = 'ROLE_ENGINE_INIT_FAILED';
            throw failure;
        }
        await YODAWY.tools.sync();
        await loadScript('live-update-engine.js');
        await PAGE.YODAWY_LIVE_UPDATE_ENGINE?.start?.();
        const toolSyncFailures = YODAWY.tools.getSyncFailures?.() || [];
        if (toolSyncFailures.length) PAGE.dispatchEvent(new PAGE.CustomEvent('yodawy-tools-sync-error', { detail: { failures: toolSyncFailures } }));
        PAGE.dispatchEvent(new PAGE.CustomEvent('yodawy-cloud-ready', { detail: { user, data } }));
    } catch (error) {
        PAGE.__YD_BOOKMARK_BOOTSTRAP__ = false;
        showError(error);
    }

})(window, {
    get: async key => {
        const value = localStorage.getItem(key);
        if (value === null) return '';
        try { return JSON.parse(value); } catch { return value; }
    },
    set: async (key, value) => localStorage.setItem(key, JSON.stringify(value)),
    remove: async key => localStorage.removeItem(key)
});
