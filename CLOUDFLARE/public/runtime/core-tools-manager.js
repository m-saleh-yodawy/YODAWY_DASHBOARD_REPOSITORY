(function (global) {
    'use strict';

    if (global.YODAWY_TOOLS_MANAGER) return;

    const CONFIG = Object.freeze({
        MANIFEST_PATH: 'TOOLS_CACHE/tools-manifest.json',
        REGISTRY_NAME: 'YODAWY_TOOL_INSTANCES'
    });

    const page = document.defaultView || global;
    const loadedTools = new Map();
    const pendingTools = new Map();

    let manifest = [];
    let unavailableTools = [];
    let initialized = false;
    let syncing = false;
    let routeSyncPending = false;
    let routeSyncScheduled = false;

    const QUOTATION_STATION_TOOL_IDS = new Set([
        'TOOL-011',
        'TOOL-004',
        'TOOL-018',
        'TOOL-020',
        'TOOL-008',
        'TOOL-001'
    ]);

    // Tools that work on the Quotation Station ticket list itself (not on one
    // ticket): they load on that station's routes in any view, and nowhere else.
    const QUOTATION_STATION_LIST_TOOL_IDS = new Set([
        'TOOL-012'
    ]);

    const getOdooHashParams = () => new URLSearchParams(String(page.location?.hash || '').replace(/^#/, ''));

    const isOdooHome = () => {
        if (page.location?.hostname?.toLowerCase() !== 'odoo.yodawy.com') return false;
        const params = getOdooHashParams();
        return params.has('home') || (!params.has('action') && !params.has('model') && !params.has('view_type'));
    };

    const getTicketTeamId = () => {
        const params = getOdooHashParams();
        const ticketId = Number(params.get('id') || 0);
        const renderedIds = [...page.document.querySelectorAll('.o_form_view[data-res-id],.o_form_renderer[data-res-id],[data-oe-model="helpdesk.ticket"][data-oe-id]')]
            .filter(node => !node.closest('.modal,.o_dialog'))
            .map(node => Number(node.getAttribute('data-res-id') || node.getAttribute('data-oe-id') || 0))
            .filter(Number.isSafeInteger);
        if (ticketId && renderedIds.length && !renderedIds.includes(ticketId)) return 0;
        const nodes = [...page.document.querySelectorAll('[name="team_id"]')].filter(node => !node.closest('.modal,.o_dialog'));
        for (const node of nodes) {
            const values = [
                node.getAttribute('raw-value'),
                node.getAttribute('data-id'),
                node.getAttribute('data-value'),
                node.querySelector('[raw-value]')?.getAttribute('raw-value'),
                node.querySelector('[data-id]')?.getAttribute('data-id')
            ];
            for (const value of values) {
                const text = String(value || '').trim();
                const numeric = text.match(/^\s*\[?\s*(\d+)(?=\s*[,;\]])/) || text.match(/^\s*(\d+)\s*$/);
                if (numeric) return Number(numeric[1]);
                if (text.toLowerCase() === 'quotation station') return 69;
            }
            const label = String(node.querySelector('.o_field_many2one_selection')?.textContent || node.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
            if (label === 'quotation station') return 69;
            const match = label.match(/^(\d+)\s*-/);
            if (match) return Number(match[1]);
        }
        return 0;
    };

    const isQuotationStation = () => {
        if (page.location?.hostname?.toLowerCase() !== 'odoo.yodawy.com') return false;
        const params = getOdooHashParams();
        if (params.get('model') !== 'helpdesk.ticket' || params.get('view_type') !== 'form') return false;
        const quotationStationRoute = params.get('active_id') === '69' &&
            params.get('action') === '548' &&
            params.get('menu_id') === '366';
        if (quotationStationRoute) return true;
        const contactTicketsRoute = /^\d+$/.test(params.get('active_id') || '') &&
            params.get('action') === '542' &&
            params.get('menu_id') === '320';
        return contactTicketsRoute && getTicketTeamId() === 69;
    };

    const isQuotationStationRoute = () => {
        if (page.location?.hostname?.toLowerCase() !== 'odoo.yodawy.com') return false;
        const params = getOdooHashParams();
        return params.get('model') === 'helpdesk.ticket' &&
            params.get('action') === '548' &&
            params.get('active_id') === '69' &&
            params.get('menu_id') === '366';
    };

    let quotationTicketObserver = null;

    const watchQuotationTicketRoute = () => {
        quotationTicketObserver?.disconnect();
        quotationTicketObserver = null;
        const params = getOdooHashParams();
        const contactTicketsRoute = page.location?.hostname?.toLowerCase() === 'odoo.yodawy.com' &&
            params.get('action') === '542' &&
            params.get('menu_id') === '320' &&
            params.get('model') === 'helpdesk.ticket' &&
            params.get('view_type') === 'form' &&
            /^\d+$/.test(params.get('active_id') || '');
        if (!contactTicketsRoute) return;
        const check = () => {
            const teamId = getTicketTeamId();
            if (!teamId) return false;
            quotationTicketObserver?.disconnect();
            quotationTicketObserver = null;
            scheduleRouteSync();
            return true;
        };
        if (check()) return;
        quotationTicketObserver = new MutationObserver(check);
        quotationTicketObserver.observe(page.document.body || page.document.documentElement, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['raw-value', 'data-id', 'data-value', 'data-oe-id', 'data-res-id']
        });
    };

    const syncHomeToolVisibility = () => {
        const styleId = 'yd-odoo-home-tools-hidden';
        const existing = document.getElementById(styleId);
        if (page.location?.hostname?.toLowerCase() !== 'odoo.yodawy.com' || !isOdooHome()) {
            existing?.remove();
            return;
        }
        if (existing) return;
        const style = document.createElement('style');
        style.id = styleId;
        style.textContent = '#ms-stock-hzb-systray-item,#ordered-systray-item,#noitems-systray-item{display:none!important}';
        (document.head || document.documentElement).appendChild(style);
    };

    const scheduleRouteSync = () => {
        syncHomeToolVisibility();
        if (!initialized) return;
        if (syncing) {
            routeSyncPending = true;
            return;
        }
        if (routeSyncScheduled) return;
        routeSyncScheduled = true;
        Promise.resolve().then(() => {
            routeSyncScheduled = false;
            if (!initialized) return;
            if (syncing) {
                routeSyncPending = true;
                return;
            }
            sync().catch(() => {});
        });
    };

    const handleRouteChange = () => {
        syncHomeToolVisibility();
        watchQuotationTicketRoute();
        scheduleRouteSync();
    };

    page.addEventListener('hashchange', handleRouteChange);
    syncHomeToolVisibility();
    watchQuotationTicketRoute();

    const createError = message => {
        const error = new Error(message);
        error.code = 'TOOLS_MANAGER_ERROR';
        return error;
    };

    const getDependencies = () => {
        const API = global.YODAWY_API_ENGINE;
        const AUTH = global.YODAWY_AUTH_ENGINE;
        const LOADER = global.YODAWY_MODULE_LOADER;
        const PERMISSIONS = global.YODAWY_PERMISSIONS_ENGINE;
        const SETTINGS = global.YODAWY_SETTINGS_ENGINE;
        const VISIBILITY = global.YODAWY_VISIBILITY_ENGINE;

        if (!API || !AUTH || !LOADER || !PERMISSIONS || !SETTINGS || !VISIBILITY) {
            throw createError('Required engines are unavailable');
        }

        return { API, AUTH, LOADER, PERMISSIONS, SETTINGS, VISIBILITY };
    };

    const normalizePath = path => {
        if (typeof path !== 'string' || !path.trim()) {
            throw createError('Invalid tool path');
        }

        let normalized = path.trim().replace(/\\/g, '/').replace(/^\/+/, '');

        if (normalized.startsWith('TOOLS_CACHE/')) {
            normalized = normalized;
        } else if (normalized.startsWith('TOOLS/')) {
            normalized = `TOOLS_CACHE/${normalized}`;
        } else {
            normalized = `TOOLS_CACHE/TOOLS/${normalized.split('/').pop()}`;
        }

        const parts = normalized.split('/');

        if (
            parts.some(part => !part || part === '.' || part === '..') ||
            !/\.js$/i.test(normalized) ||
            /\.min\.js$/i.test(normalized)
        ) {
            throw createError('Invalid or unsupported tool path');
        }

        return normalized;
    };

    const normalizeHash = hash => {
        const value = String(hash || '').trim().toLowerCase().replace(/^sha256-/, '');

        if (!/^[a-f0-9]{64}$/.test(value)) {
            throw createError('Tool manifest contains an invalid SHA-256 hash');
        }

        return value;
    };

    const validateManifest = data => {
        if (!data || !Array.isArray(data.tools)) {
            throw createError('Invalid tools manifest structure');
        }

        const ids = new Set();
        const paths = new Set();

        return data.tools.map(tool => {
            if (!tool || typeof tool !== 'object') {
                throw createError('Invalid tool manifest entry');
            }

            const id = String(tool.id || '').trim();
            const name = String(tool.name || '').trim();
            const path = normalizePath(tool.path || tool.file);
            const icon = typeof tool.icon === 'string' ? tool.icon.trim() : '';
            const category = String(tool.category || 'OTHER TOOLS').trim().toUpperCase();
            const sha256 = normalizeHash(tool.sha256);
            const matches = Array.isArray(tool.matches)
                ? [...new Set(tool.matches.map(value => String(value || '').trim()).filter(Boolean))]
                : [];

            const issues = [];
            if (!id) issues.push('missing ID');
            if (!name) issues.push('missing name');
            if (!matches.length) issues.push('missing match patterns');
            if (ids.has(id)) issues.push('duplicate ID');
            if (paths.has(path)) issues.push('duplicate path');
            if (issues.length) throw createError('Invalid tool manifest entry ' + (id || name || path || 'unknown') + ': ' + issues.join(', '));

            ids.add(id);
            paths.add(path);

            return Object.freeze({
                ...tool,
                id,
                name,
                path,
                icon,
                category,
                sha256,
                matches: Object.freeze(matches)
            });
        });
    };

    const loadManifest = async () => {
        const { API } = getDependencies();
        const data = await API.get('/api/dashboard/tools/manifest');
        if (data?.success !== true || !Array.isArray(data.tools)) throw createError(data?.error || 'Live tools manifest is unavailable');
        manifest = validateManifest(data);
        unavailableTools = Array.isArray(data.unavailable)
            ? data.unavailable.filter(item => item && typeof item.id === 'string' && item.id.trim()).map(item => ({ ...item, id: item.id.trim() }))
            : [];
        initialized = true;
        return getManifest();
    };

    const ensureInitialized = () => {
        if (!initialized) {
            throw createError('Tools manager has not been initialized');
        }
    };

    const getTool = toolId => {
        ensureInitialized();

        const tool = manifest.find(item => item.id === toolId);

        if (!tool) {
            throw createError(`Tool not found: ${toolId}`);
        }

        return tool;
    };

    const getRegistry = () => {
        const registry = page[CONFIG.REGISTRY_NAME];

        return registry && typeof registry === 'object'
            ? registry
            : null;
    };

    const matchesPage = tool => {
        const href = String(page.location?.href || '').toLowerCase();
        if (!href || !Array.isArray(tool.matches)) return false;
        return tool.matches.some(pattern => {
            const value = String(pattern || '').trim().toLowerCase();
            if (!value) return false;
            const parts = value.split('*');
            let position = 0;
            for (let index = 0; index < parts.length; index++) {
                const part = parts[index];
                const found = href.indexOf(part, position);
                if (found < 0 || (!index && found !== 0)) return false;
                position = found + part.length;
            }
            return value.endsWith('*') || position === href.length;
        });
    };
    const canLoad = (tool, dependencies) => {
        if (isOdooHome() || !matchesPage(tool)) return false;
        if (QUOTATION_STATION_TOOL_IDS.has(tool.id) && !isQuotationStation()) return false;
        if (QUOTATION_STATION_LIST_TOOL_IDS.has(tool.id) && !isQuotationStationRoute()) return false;
        const { AUTH, PERMISSIONS, SETTINGS, VISIBILITY } = dependencies;
        const userId = AUTH.getUserId();

        if (tool.enabled === false) return false;
        if (!AUTH.isAuthenticated() || !userId) return false;
        if (!SETTINGS.isLoaded() || !VISIBILITY.isLoaded()) return false;
        if (!PERMISSIONS.isLoaded()) return false;

        const permitted = AUTH.getRole() === 'SUPER_ADMIN'
            ? true
            : PERMISSIONS.canUse(userId, tool.id);

        return (
            permitted &&
            SETTINGS.isEnabled(tool.id) &&
            VISIBILITY.isVisible(tool.id, tool) === true
        );
    };

    const recordLifecycle = async (API, action, tool) => {
        if (typeof API?.recordActivity !== 'function') return false;
        const opened = action === 'TOOL_STARTED';
        try {
            const result = await API.recordActivity({
                action,
                toolId: tool.id,
                toolName: tool.name,
                summary: (opened ? 'Opened ' : 'Closed ') + tool.name
            });
            return result?.success === true;
        } catch {
            return false;
        }
    };

    const LIFECYCLE_STATES = Object.freeze({
        UNINITIALIZED: 'UNINITIALIZED',
        INITIALIZING: 'INITIALIZING',
        ACTIVE: 'ACTIVE',
        PAUSING: 'PAUSING',
        PAUSED: 'PAUSED',
        RESUMING: 'RESUMING',
        REFRESHING: 'REFRESHING',
        DESTROYING: 'DESTROYING',
        DESTROYED: 'DESTROYED',
        ERROR: 'ERROR'
    });

    const VALID_TRANSITIONS = Object.freeze({
        UNINITIALIZED: new Set(['INITIALIZING', 'ACTIVE', 'DESTROYING', 'DESTROYED', 'ERROR']),
        INITIALIZING: new Set(['ACTIVE', 'DESTROYING', 'DESTROYED', 'ERROR']),
        ACTIVE: new Set(['PAUSING', 'REFRESHING', 'DESTROYING', 'ERROR']),
        PAUSING: new Set(['PAUSED', 'ACTIVE', 'DESTROYING', 'ERROR']),
        PAUSED: new Set(['RESUMING', 'DESTROYING', 'ERROR']),
        RESUMING: new Set(['ACTIVE', 'PAUSED', 'DESTROYING', 'ERROR']),
        REFRESHING: new Set(['ACTIVE', 'DESTROYING', 'ERROR']),
        DESTROYING: new Set(['ACTIVE', 'PAUSED', 'DESTROYED', 'ERROR']),
        DESTROYED: new Set(['INITIALIZING', 'ACTIVE']),
        ERROR: new Set(['INITIALIZING', 'DESTROYING', 'DESTROYED', 'ACTIVE'])
    });

    const lifecycleRecords = new Map();
    const lifecycleLocks = new Map();
    const pendingStops = new Set();
    let pendingStopTimer = null;

    const withTimeout = (promise, ms = 10000, label = 'LIFECYCLE_TIMEOUT') => {
        let timer = null;
        return Promise.race([
            Promise.resolve(promise),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(createError(label)), ms);
            })
        ]).finally(() => {
            if (timer) clearTimeout(timer);
        });
    };

    const withToolLock = async (toolId, task) => {
        const previous = lifecycleLocks.get(toolId) || Promise.resolve();
        let release;
        const next = new Promise(resolve => { release = resolve; });
        const chained = previous.catch(() => {}).then(() => next);
        lifecycleLocks.set(toolId, chained);
        await previous.catch(() => {});
        try {
            return await task();
        } finally {
            release();
            if (lifecycleLocks.get(toolId) === chained) lifecycleLocks.delete(toolId);
        }
    };

    const getLifecycleRecord = toolId => {
        const id = String(toolId || '').trim();
        if (!id) return null;
        let rec = lifecycleRecords.get(id);
        if (!rec) {
            rec = {
                id,
                state: LIFECYCLE_STATES.UNINITIALIZED,
                lastError: null,
                updatedAt: Date.now()
            };
            lifecycleRecords.set(id, rec);
        }
        return rec;
    };

    const transitionState = (toolId, nextState, error = null) => {
        const rec = getLifecycleRecord(toolId);
        if (!rec) return null;
        const allowed = VALID_TRANSITIONS[rec.state];
        if (rec.state !== nextState && allowed && !allowed.has(nextState)) {
            throw createError(`Invalid lifecycle transition for ${toolId}: ${rec.state} -> ${nextState}`);
        }
        rec.state = nextState;
        rec.lastError = error ? String(error?.message || error) : null;
        rec.updatedAt = Date.now();
        return rec.state;
    };

    const getToolInstance = toolId => {
        const registry = getRegistry();
        return registry?.[toolId] || null;
    };

    const destroyTool = async toolId => withToolLock(toolId, async () => {
        const rec = getLifecycleRecord(toolId);
        const registered = getToolInstance(toolId);
        const loaded = loadedTools.get(toolId);
        if (rec.state === LIFECYCLE_STATES.DESTROYED && !registered && !loaded) return true;
        if (!registered && !loaded) {
            if (rec.state !== LIFECYCLE_STATES.DESTROYED) transitionState(toolId, LIFECYCLE_STATES.DESTROYED);
            return true;
        }
        const previousState = rec.state;
        transitionState(toolId, LIFECYCLE_STATES.DESTROYING);
        try {
            const { API, LOADER } = getDependencies();
            if (typeof registered?.destroy === 'function') {
                const stopped = await withTimeout(registered.destroy(), 15000, `Destroy timeout for ${toolId}`);
                if (stopped === false) {
                    transitionState(toolId, previousState === LIFECYCLE_STATES.PAUSED ? LIFECYCLE_STATES.PAUSED : LIFECYCLE_STATES.ACTIVE);
                    return false;
                }
            }
            const registry = getRegistry();
            if (registry && registry[toolId] === registered) delete registry[toolId];
            if (loaded?.path) {
                try { LOADER.clear(loaded.path, { destroy: true }); } catch {}
                loadedTools.delete(toolId);
                await recordLifecycle(API, 'TOOL_STOPPED', loaded);
            }
            transitionState(toolId, LIFECYCLE_STATES.DESTROYED);
            return true;
        } catch (error) {
            transitionState(toolId, LIFECYCLE_STATES.ERROR, error);
            throw error;
        }
    });

    const pauseTool = async toolId => withToolLock(toolId, async () => {
        const rec = getLifecycleRecord(toolId);
        const registered = getToolInstance(toolId);
        if (!registered) return { paused: false, skipped: true, reason: 'NOT_LOADED' };
        if (rec.state === LIFECYCLE_STATES.PAUSED) return { paused: true, alreadyPaused: true };
        if (rec.state === LIFECYCLE_STATES.DESTROYED) return { paused: false, skipped: true, reason: 'DESTROYED' };
        const pauseFn = typeof registered.pause === 'function'
            ? registered.pause.bind(registered)
            : typeof registered.suspend === 'function'
                ? registered.suspend.bind(registered)
                : null;
        if (!pauseFn || registered.supportsPause === false) {
            return { paused: false, skipped: true, reason: 'PAUSE_NOT_SUPPORTED' };
        }
        if (rec.state === LIFECYCLE_STATES.UNINITIALIZED) rec.state = LIFECYCLE_STATES.ACTIVE;
        transitionState(toolId, LIFECYCLE_STATES.PAUSING);
        try {
            const ok = await withTimeout(pauseFn(), 8000, `Pause timeout for ${toolId}`);
            if (ok === false) {
                transitionState(toolId, LIFECYCLE_STATES.ACTIVE);
                return { paused: false, busy: true };
            }
            transitionState(toolId, LIFECYCLE_STATES.PAUSED);
            return { paused: true };
        } catch (error) {
            transitionState(toolId, LIFECYCLE_STATES.ERROR, error);
            throw error;
        }
    });

    const resumeTool = async toolId => withToolLock(toolId, async () => {
        const rec = getLifecycleRecord(toolId);
        const registered = getToolInstance(toolId);
        if (!registered || rec.state === LIFECYCLE_STATES.DESTROYED) return false;
        if (rec.state !== LIFECYCLE_STATES.PAUSED) return true;
        if (typeof registered.resume !== 'function') {
            transitionState(toolId, LIFECYCLE_STATES.ACTIVE);
            return true;
        }
        transitionState(toolId, LIFECYCLE_STATES.RESUMING);
        try {
            const ok = await withTimeout(registered.resume(), 8000, `Resume timeout for ${toolId}`);
            if (ok === false) {
                transitionState(toolId, LIFECYCLE_STATES.PAUSED);
                return false;
            }
            transitionState(toolId, LIFECYCLE_STATES.ACTIVE);
            return true;
        } catch (error) {
            transitionState(toolId, LIFECYCLE_STATES.ERROR, error);
            throw error;
        }
    });

    const refreshTool = async toolId => withToolLock(toolId, async () => {
        const rec = getLifecycleRecord(toolId);
        const registered = getToolInstance(toolId);
        if (!registered || rec.state === LIFECYCLE_STATES.DESTROYED) return false;
        if (registered.refreshRequiresRebuild === true) {
            return null; // Caller delegates to rebuildTool outside lock
        }
        if (typeof registered.refresh !== 'function') return true;
        if (rec.state === LIFECYCLE_STATES.UNINITIALIZED) rec.state = LIFECYCLE_STATES.ACTIVE;
        if (rec.state !== LIFECYCLE_STATES.ACTIVE) return false;
        transitionState(toolId, LIFECYCLE_STATES.REFRESHING);
        try {
            const ok = await withTimeout(registered.refresh(), 8000, `Refresh timeout for ${toolId}`);
            transitionState(toolId, LIFECYCLE_STATES.ACTIVE);
            return ok !== false;
        } catch (error) {
            transitionState(toolId, LIFECYCLE_STATES.ERROR, error);
            throw error;
        }
    });

    const rebuildTool = async toolId => {
        const tool = getTool(toolId);
        if (!await destroyTool(toolId)) return false;
        return start(tool);
    };

    const schedulePendingStops = () => {
        if (pendingStopTimer || !pendingStops.size) return;
        pendingStopTimer = setTimeout(async () => {
            pendingStopTimer = null;
            for (const toolId of [...pendingStops]) {
                try {
                    if (await destroyTool(toolId)) pendingStops.delete(toolId);
                } catch {}
            }
            schedulePendingStops();
        }, 250);
    };

    const stop = async toolId => {
        const instance = loadedTools.get(toolId);
        if (!instance && !getToolInstance(toolId)) return false;
        const registered = getToolInstance(toolId);
        if (typeof registered?.destroy !== 'function') {
            if (instance) instance.destroyable = false;
            return false;
        }
        try {
            if (await destroyTool(toolId)) {
                pendingStops.delete(toolId);
                return true;
            }
            const paused = await pauseTool(toolId);
            if (!paused.paused && !paused.alreadyPaused && !paused.busy && paused.reason !== 'PAUSE_NOT_SUPPORTED') return false;
            pendingStops.add(toolId);
            schedulePendingStops();
            return true;
        } catch (error) {
            throw createError(`Failed to stop tool ${toolId}: ${error.message}`);
        }
    };

    const start = async tool => {
        const dependencies = getDependencies();
        if (!canLoad(tool, dependencies)) {
            return loadedTools.has(tool.id) ? stop(tool.id) : false;
        }
        const existing = loadedTools.get(tool.id);
        if (existing && existing.path === tool.path && existing.sha256 === tool.sha256) {
            pendingStops.delete(tool.id);
            const rec = getLifecycleRecord(tool.id);
            if (rec?.state === LIFECYCLE_STATES.PAUSED) return resumeTool(tool.id);
            if (rec && rec.state === LIFECYCLE_STATES.UNINITIALIZED) rec.state = LIFECYCLE_STATES.ACTIVE;
            return true;
        }
        if (existing && !await stop(tool.id)) throw createError('Tool ' + tool.id + ' cannot be safely replaced because it has no destroy method');

        if (pendingTools.has(tool.id)) {
            return pendingTools.get(tool.id);
        }

        const task = (async () => {
            const dependencies = getDependencies();

            if (!canLoad(tool, dependencies)) return false;

            transitionState(tool.id, LIFECYCLE_STATES.INITIALIZING);

            try {
                const result = await dependencies.LOADER.load(tool.path, {
                    toolId: tool.id,
                    sha256: tool.sha256
                });

                if (!result.registered || !result.destroyable) {
                    const registry = getRegistry();
                    const registered = registry?.[tool.id];
                    try { await registered?.destroy?.(); } catch {}
                    if (registry?.[tool.id] === registered) delete registry[tool.id];
                    dependencies.LOADER.clear(tool.path, { destroy: true });
                    throw createError('Tool ' + tool.id + ' must register an instance with destroy().');
                }

                loadedTools.set(tool.id, {
                    id: tool.id,
                    name: tool.name,
                    path: tool.path,
                    sha256: tool.sha256,
                    loadedAt: result.loadedAt,
                    registered: result.registered,
                    destroyable: result.destroyable
                });
                transitionState(tool.id, LIFECYCLE_STATES.ACTIVE);
                await recordLifecycle(dependencies.API, 'TOOL_STARTED', tool);

                return true;
            } catch (error) {
                transitionState(tool.id, LIFECYCLE_STATES.ERROR, error);
                throw error;
            }
        })();

        pendingTools.set(tool.id, task);

        try {
            return await task;
        } finally {
            pendingTools.delete(tool.id);
        }
    };

    const syncTool = async toolId => {
        const tool = getTool(toolId);
        const dependencies = getDependencies();

        if (canLoad(tool, dependencies)) {
            return start(tool);
        }

        return stop(toolId);
    };

    let syncFailures = [];

    const sync = async () => {
        ensureInitialized();

        if (syncing) {
            throw createError('Tools synchronization is already running');
        }

        syncing = true;
        syncFailures = [];

        try {
            const dependencies = getDependencies();
            const activeIds = new Set([...manifest.map(tool => tool.id), ...unavailableTools.map(tool => tool.id)]);
            for (const id of [...loadedTools.keys()]) {
                if (!activeIds.has(id)) {
                    try {
                        if (!await stop(id)) throw createError('Tool ' + id + ' cannot be safely removed');
                    } catch (error) {
                        syncFailures.push({ id, name: id, message: error?.message || 'Tool removal failed' });
                    }
                }
            }

            for (const tool of manifest) {
                try {
                    if (canLoad(tool, dependencies)) await start(tool);
                    else await stop(tool.id);
                } catch (error) {
                    syncFailures.push({ id: tool.id, name: tool.name, message: error?.message || 'Tool synchronization failed' });
                }
            }

            return getLoadedTools();
        } finally {
            syncing = false;
            if (routeSyncPending) {
                routeSyncPending = false;
                scheduleRouteSync();
            }
        }
    };

    const stopAll = async () => {
        const ids = [...loadedTools.keys()];
        const results = await Promise.allSettled(ids.map(stop));
        return results.every(result => result.status === 'fulfilled' && result.value === true);
    };

    const rebuildAll = async () => {
        const ids = [...loadedTools.keys()];
        const results = await Promise.allSettled(ids.map(rebuildTool));
        return results.every(result => result.status === 'fulfilled' && result.value === true);
    };

    const getManifest = () => {
        ensureInitialized();
        return manifest.map(tool => ({ ...tool }));
    };

    const getLoadedTools = () =>
        [...loadedTools.values()].map(tool => ({ ...tool }));

    const isLoaded = toolId =>
        loadedTools.has(toolId);

    const getStatus = toolId => {
        const tool = getTool(toolId);
        const loaded = loadedTools.get(toolId);

        return Object.freeze({
            id: tool.id,
            name: tool.name,
            loaded: Boolean(loaded),
            registered: loaded?.registered || false,
            destroyable: loaded?.destroyable || false,
            path: tool.path
        });
    };

    const EXCLUDE_ATTR = 'data-yd-screenshotshot-exclude';
    const LEGACY_EXCLUDE_ATTR = 'data-yd-screenshot-exclude';
    const EXCLUDE_CLASS = 'yd-screenshotshot-exclude';
    const DEFAULT_EXCLUDED_SELECTORS = [
        '#yd-dashboard-menu-item',
        '#yd-launcher',
        '#yd-dashboard-root',
        '.yd-select-portal-menu',
        '#yodawy-dev-mode-banner',
        '#yd-cloud-error',
        '#yd-screenshot-systray-item',
        '#yd-screenshot-toast',
        '#yd-screenshot-overlay',
        '#yd-tools-systray-item',
        '#yd-tools-menu-item',
        '#noitems-panel',
        '#noitems-systray-item',
        '#ordered-panel',
        '#ordered-systray-item',
        '#ms-stock-hzb-checker',
        '#ms-stock-hzb-systray-item',
        '#ydDirectSplitButton',
        '#ydDirectSplitDialog',
        '#tm-confirmation-buttons',
        '#tm-alt-call-popup',
        '.yodawy-copy-success',
        '.yd-open-erx-backdrop',
        '.yd-com-toast',
        '.tm-confirm-toast',
        '.yds-panel',
        '.yd-create-om-wide',
        '.yd-mc-layer',
        '[data-yd-ctopia-controls]',
        '[data-yd-log-note-tool]',
        '.ms-alt-qty-warning',
        '.yd-mc-copy-btn',
        '[data-yd-screenshot-exclude="true"]'
    ];
    const registeredExclusions = new Set();
    let captureSequence = 0;
    let activeCapturePromise = null;
    let libraryPromise = null;
    const HTML2CANVAS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';

    const registerExcludedElement = (target, meta = {}) => {
        if (!target) return () => {};
        const entry = { target, meta };
        registeredExclusions.add(entry);
        if (target instanceof Element) {
            target.setAttribute(EXCLUDE_ATTR, 'true');
            target.setAttribute(LEGACY_EXCLUDE_ATTR, 'true');
        }
        return () => {
            registeredExclusions.delete(entry);
        };
    };

    const resolveExcludedElements = () => {
        const nodes = new Set();
        const addNode = node => {
            if (node instanceof Element && node.isConnected) nodes.add(node);
        };
        document.querySelectorAll(`[${EXCLUDE_ATTR}="true"], [${LEGACY_EXCLUDE_ATTR}="true"], .${EXCLUDE_CLASS}, .yd-screenshot-exclude`).forEach(addNode);
        for (const selector of DEFAULT_EXCLUDED_SELECTORS) {
            try {
                document.querySelectorAll(selector).forEach(addNode);
            } catch {}
        }
        for (const entry of registeredExclusions) {
            try {
                const resolved = typeof entry.target === 'function' ? entry.target() : entry.target;
                if (!resolved) continue;
                if (typeof resolved === 'string') {
                    document.querySelectorAll(resolved).forEach(addNode);
                } else if (Array.isArray(resolved) || resolved instanceof NodeList) {
                    for (const el of resolved) addNode(el);
                } else {
                    addNode(resolved);
                }
            } catch {}
        }
        return [...nodes];
    };

    const isScreenshotExcludedElement = element => {
        if (!(element instanceof Element)) return false;
        if (element.getAttribute(EXCLUDE_ATTR) === 'true' || element.getAttribute(LEGACY_EXCLUDE_ATTR) === 'true' || element.classList?.contains(EXCLUDE_CLASS) || element.classList?.contains('yd-screenshot-exclude')) return true;
        const combined = `[${EXCLUDE_ATTR}="true"], [${LEGACY_EXCLUDE_ATTR}="true"], .${EXCLUDE_CLASS}, .yd-screenshot-exclude, ${DEFAULT_EXCLUDED_SELECTORS.join(',')}`;
        try {
            if (element.matches?.(combined) || element.closest?.(combined)) return true;
        } catch {}
        for (const entry of registeredExclusions) {
            try {
                const resolved = typeof entry.target === 'function' ? entry.target() : entry.target;
                if (!resolved) continue;
                if (typeof resolved === 'string') {
                    if (element.matches?.(resolved) || element.closest?.(resolved)) return true;
                } else if (resolved instanceof Element) {
                    if (element === resolved || resolved.contains(element)) return true;
                }
            } catch {}
        }
        return false;
    };

    // Speed-up for html2canvas: it parses the style and text of every element, even content
    // scrolled out of view (old chatter messages, long lists). Mark the topmost subtrees that
    // cannot reach the viewport; the clone hides them with visibility:hidden, which keeps the
    // layout identical, and html2canvas then skips them entirely. The image is unchanged.
    const SKIP_ATTR = 'data-yd-screenshot-skip';
    const SKIP_MARGIN = 64;
    const markOffscreenSubtrees = () => {
        const marked = [];
        const body = document.body;
        if (!body) return marked;
        const vw = window.innerWidth || document.documentElement.clientWidth || 0;
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        const viewport = { l: -SKIP_MARGIN, t: -SKIP_MARGIN, r: vw + SKIP_MARGIN, b: vh + SKIP_MARGIN };
        const intersects = (r, c) => r.right >= c.l && r.left <= c.r && r.bottom >= c.t && r.top <= c.b;
        // Returns true when nothing of the element or its descendants can show in the viewport.
        const walk = (el, clip) => {
            const cs = getComputedStyle(el);
            if (cs.display === 'none') return true;
            const own = cs.position === 'fixed' || cs.position === 'absolute' ? viewport : clip;
            const rect = el.getBoundingClientRect();
            let box = rect;
            const clips = cs.overflowX !== 'visible' || cs.overflowY !== 'visible';
            if (!clips) {
                const dx = Math.max(0, el.scrollWidth - el.clientWidth);
                const dy = Math.max(0, el.scrollHeight - el.clientHeight);
                if (dx || dy) box = { left: rect.left - dx, top: rect.top - dy, right: rect.right + dx, bottom: rect.bottom + dy };
            }
            const outside = !intersects(box, own);
            // SVG and media render as one image: never look inside them.
            if (el instanceof SVGElement || /^(IFRAME|VIDEO|CANVAS|IMG|TEXTAREA|SELECT)$/.test(el.tagName)) return outside;
            const childClip = clips
                ? { l: Math.max(own.l, rect.left - SKIP_MARGIN), t: Math.max(own.t, rect.top - SKIP_MARGIN), r: Math.min(own.r, rect.right + SKIP_MARGIN), b: Math.min(own.b, rect.bottom + SKIP_MARGIN) }
                : own;
            const hiddenChildren = [];
            let allHidden = true;
            for (const child of el.children) {
                if (walk(child, childClip)) hiddenChildren.push(child);
                else allHidden = false;
            }
            if (outside && allHidden) return true;
            marked.push(...hiddenChildren);
            return false;
        };
        try {
            walk(body, viewport);
            for (const el of marked) el.setAttribute(SKIP_ATTR, '');
        } catch {
            for (const el of marked) el.removeAttribute(SKIP_ATTR);
            marked.length = 0;
        }
        return marked;
    };
    const hideMarkedInClone = clonedDocument => {
        const style = clonedDocument.createElement('style');
        style.textContent = '[' + SKIP_ATTR + ']{visibility:hidden!important}';
        (clonedDocument.head || clonedDocument.documentElement).appendChild(style);
    };

    const waitCaptureFrames = () => new Promise(resolve => {
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => requestAnimationFrame(resolve));
        } else {
            setTimeout(resolve, 32);
        }
    });

    const ensureHtml2Canvas = async () => {
        if (typeof page.html2canvas === 'function') return page.html2canvas;
        if (typeof window.html2canvas === 'function') return window.html2canvas;
        if (!libraryPromise) {
            libraryPromise = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                let timer = setTimeout(() => {
                    script.remove();
                    reject(createError('SCREENSHOT_LIBRARY_TIMEOUT'));
                }, 15000);
                script.src = HTML2CANVAS_URL;
                script.async = true;
                script.crossOrigin = 'anonymous';
                script.onload = () => {
                    clearTimeout(timer);
                    timer = null;
                    const lib = page.html2canvas || window.html2canvas;
                    if (typeof lib === 'function') resolve(lib);
                    else reject(createError('SCREENSHOT_LIBRARY_UNAVAILABLE'));
                };
                script.onerror = () => {
                    if (timer) clearTimeout(timer);
                    script.remove();
                    reject(createError('SCREENSHOT_LIBRARY_LOAD_FAILED'));
                };
                (document.head || document.documentElement).appendChild(script);
            }).catch(error => {
                libraryPromise = null;
                throw error;
            });
        }
        return libraryPromise;
    };

    const captureCleanScreenshot = async (options = {}) => {
        if (activeCapturePromise) {
            if (!options.queue) throw createError('SCREENSHOT_CAPTURE_IN_PROGRESS');
            await activeCapturePromise.catch(() => {});
        }

        const runCaptureTask = async () => {
            const captureId = ++captureSequence;
            const hideToken = 'yd-hidden-' + captureId;
            const requesterToolId = String(options.requesterToolId || '').trim();
            const MARKER = 'data-yd-screenshot-fixed-marker';
            const root = document.documentElement;
            const body = document.body;

            const hiddenSnapshots = [];
            const pausedTools = [];
            const destroyedTools = [];
            const fixedSnapshots = [];
            const restoreErrors = [];
            let captureError = null;
            let blob = null;
            let offscreenMarked = [];

            // grabFrame: a native tab-capture frame grabber from the requester. When present the
            // page is captured as real pixels and html2canvas is not loaded at all.
            const grabFrame = typeof options.grabFrame === 'function' ? options.grabFrame : null;
            const html2canvasLib = grabFrame
                ? null
                : typeof options.renderer === 'function'
                    ? options.renderer
                    : await ensureHtml2Canvas();

            try {
                if (options.destroyTools === true) {
                    const activeToolIds = [...loadedTools.keys()].filter(id => id !== requesterToolId);
                    for (const id of activeToolIds) {
                        const wasPaused = getLifecycleRecord(id)?.state === LIFECYCLE_STATES.PAUSED;
                        const destroyed = await destroyTool(id);
                        if (!destroyed) throw createError('TOOL_BUSY: ' + id);
                        destroyedTools.push({ id, wasPaused });
                    }
                } else {
                    const registry = getRegistry() || {};
                    const entries = Object.entries(registry).filter(([id, inst]) =>
                        inst && typeof inst === 'object' && id !== requesterToolId && inst.screenshotBehavior === 'pause-required'
                    );

                    for (const [id] of entries) {
                        const rec = getLifecycleRecord(id);
                        if (rec && rec.state === LIFECYCLE_STATES.PAUSED) continue;
                        const res = await pauseTool(id);
                        if (res.busy) throw createError('TOOL_BUSY: ' + id);
                        if (res.paused) pausedTools.push(id);
                    }
                }

                // 2. Activate global screenshot clean mode and hide all YODAWY UI elements
                root.setAttribute('data-yd-screenshotshot-clean', 'true');
                const excluded = resolveExcludedElements();
                for (const element of excluded) {
                    hiddenSnapshots.push({
                        element,
                        prevAttr: element.getAttribute('data-yd-screenshotshot-hidden'),
                        prevDisplay: element.style.getPropertyValue('display'),
                        prevDisplayPriority: element.style.getPropertyPriority('display'),
                        prevVisibility: element.style.getPropertyValue('visibility'),
                        prevVisibilityPriority: element.style.getPropertyPriority('visibility')
                    });
                    element.setAttribute('data-yd-screenshotshot-hidden', hideToken);
                    element.style.setProperty('display', 'none', 'important');
                    element.style.setProperty('visibility', 'hidden', 'important');
                }

                // First animation frame after hiding: frames captured after it show the clean page.
                let cleanSince;
                if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { cleanSince = performance.now(); });
                try { await document.fonts?.ready; } catch {}
                await waitCaptureFrames();

                // 3. Measure full document dimensions & snapshot fixed/sticky nodes
                // Viewport-only dimensions: capture strictly the visible webpage viewport inside the active Browser Tab
                const viewportWidth = Math.max(1, Math.round(window.visualViewport?.width || window.innerWidth || root.clientWidth || 0));
                const viewportHeight = Math.max(1, Math.round(window.visualViewport?.height || window.innerHeight || root.clientHeight || 0));
                const scrollX = Math.round(window.scrollX ?? window.pageXOffset ?? root.scrollLeft ?? 0);
                const scrollY = Math.round(window.scrollY ?? window.pageYOffset ?? root.scrollTop ?? 0);

                const scale = Number.isFinite(options.scale)
                    ? options.scale
                    : (window.devicePixelRatio || 1);

                if (grabFrame) {
                    blob = await grabFrame({ cleanSince });
                    if (!blob || !blob.size) throw createError('SCREENSHOT_EMPTY');
                } else {
                offscreenMarked = markOffscreenSubtrees();
                const rawCanvas = await html2canvasLib(root, {
                    backgroundColor: '#fff',
                    scale,
                    useCORS: true,
                    allowTaint: false,
                    logging: false,
                    imageTimeout: 0,
                    x: scrollX,
                    y: scrollY,
                    width: viewportWidth,
                    height: viewportHeight,
                    windowWidth: window.innerWidth || viewportWidth,
                    windowHeight: window.innerHeight || viewportHeight,
                    scrollX: 0,
                    scrollY: 0,
                    onclone: clonedDocument => {
                        hideMarkedInClone(clonedDocument);
                        // Keep fixed elements in place relative to the cloned document viewport
                        clonedDocument.querySelectorAll('[' + MARKER + ']').forEach(element => {
                            const marker = element.getAttribute(MARKER);
                            const item = fixedSnapshots.find(entry => entry.marker === marker);
                            if (!item) return;
                            element.style.setProperty('position', 'absolute', 'important');
                            element.style.setProperty('left', item.left + 'px', 'important');
                            element.style.setProperty('top', item.top + 'px', 'important');
                            element.style.setProperty('right', 'auto', 'important');
                            element.style.setProperty('bottom', 'auto', 'important');
                            element.style.setProperty('transform', 'none', 'important');
                        });
                    },
                    ignoreElements: element => isScreenshotExcludedElement(element)
                });

                // Guarantee exact viewport pixel dimensions:
                // If html2canvas rendered a larger canvas (e.g. document full height), slice strictly the visible viewport area
                const targetPixelWidth = Math.max(1, Math.round(viewportWidth * scale));
                const targetPixelHeight = Math.max(1, Math.round(viewportHeight * scale));

                let finalCanvas = rawCanvas;
                if (rawCanvas && (rawCanvas.width !== targetPixelWidth || rawCanvas.height !== targetPixelHeight)) {
                    const normalizedCanvas = document.createElement('canvas');
                    normalizedCanvas.width = targetPixelWidth;
                    normalizedCanvas.height = targetPixelHeight;
                    const ctx = normalizedCanvas.getContext('2d');
                    if (ctx) {
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                        // Draw strictly the visible viewport rectangle.
                        // Only apply scroll offset if rawCanvas is larger than targetPixelWidth/Height (i.e. full-document canvas).
                        const sourceX = rawCanvas.width > targetPixelWidth
                            ? Math.min(Math.max(0, Math.round(scrollX * scale)), rawCanvas.width - targetPixelWidth)
                            : 0;
                        const sourceY = rawCanvas.height > targetPixelHeight
                            ? Math.min(Math.max(0, Math.round(scrollY * scale)), rawCanvas.height - targetPixelHeight)
                            : 0;
                        const sourceWidth = Math.min(rawCanvas.width - sourceX, targetPixelWidth);
                        const sourceHeight = Math.min(rawCanvas.height - sourceY, targetPixelHeight);
                        ctx.drawImage(
                            rawCanvas,
                            sourceX,
                            sourceY,
                            sourceWidth,
                            sourceHeight,
                            0,
                            0,
                            sourceWidth,
                            sourceHeight
                        );
                        finalCanvas = normalizedCanvas;
                    }
                }

                blob = await new Promise((resolve, reject) => {
                    try {
                        finalCanvas.toBlob(
                            result => result && result.size > 0 ? resolve(result) : reject(createError('SCREENSHOT_IMAGE_CREATION_FAILED')),
                            'image/png',
                            options.quality
                        );
                    } catch (err) {
                        reject(err);
                    }
                });
                }
            } catch (error) {
                captureError = error;
            } finally {
                offscreenMarked.forEach(element => element.removeAttribute(SKIP_ATTR));
                fixedSnapshots.forEach(({ element, previous }) => {
                    if (previous === null) element.removeAttribute(MARKER);
                    else element.setAttribute(MARKER, previous);
                });

                for (const snap of hiddenSnapshots.reverse()) {
                    const el = snap.element;
                    if (el.getAttribute('data-yd-screenshotshot-hidden') === hideToken) {
                        if (snap.prevAttr === null) el.removeAttribute('data-yd-screenshotshot-hidden');
                        else el.setAttribute('data-yd-screenshotshot-hidden', snap.prevAttr);

                        if (el.style.getPropertyValue('display') === 'none') {
                            if (snap.prevDisplay) el.style.setProperty('display', snap.prevDisplay, snap.prevDisplayPriority);
                            else el.style.removeProperty('display');
                        }
                        if (el.style.getPropertyValue('visibility') === 'hidden') {
                            if (snap.prevVisibility) el.style.setProperty('visibility', snap.prevVisibility, snap.prevVisibilityPriority);
                            else el.style.removeProperty('visibility');
                        }
                    }
                }

                root.removeAttribute('data-yd-screenshotshot-clean');

                for (const item of destroyedTools) {
                    try {
                        const rebuilt = await rebuildTool(item.id);
                        if (rebuilt === false) {
                            restoreErrors.push(item.id);
                            continue;
                        }
                        if (item.wasPaused) {
                            const paused = await pauseTool(item.id);
                            if (!paused.paused) restoreErrors.push(item.id);
                        }
                    } catch {
                        restoreErrors.push(item.id);
                    }
                }

                for (const id of pausedTools.reverse()) {
                    try {
                        const resumed = await resumeTool(id);
                        if (resumed === false) restoreErrors.push(id);
                    } catch {
                        restoreErrors.push(id);
                    }
                }
                await waitCaptureFrames();
            }

            if (restoreErrors.length) throw createError('RESTORE_FAILED: ' + restoreErrors.join(', '));
            if (captureError) throw captureError;
            if (!blob) throw createError('SCREENSHOT_EMPTY');
            return blob;
        };

        const task = runCaptureTask();
        activeCapturePromise = task;
        try {
            return await task;
        } finally {
            if (activeCapturePromise === task) activeCapturePromise = null;
        }
    };

    // Unified Systray Burger Menu implementation
    // Groups ORDERED (1st), NO ITEMS (2nd), SCREENSHOT (3rd), and CREATE OM (4th) into a single dropdown
    const registeredLaunchers = new Map();
    const MENU_ENTRIES = Object.freeze([
        Object.freeze({ toolId: 'TOOL-012', action: 'ordered', label: 'ORDERED BY WH', badgeId: 'yd-badge-ordered' }),
        Object.freeze({ toolId: 'TOOL-008', action: 'noitems', label: 'NO ITEM NEED TO CHECK', badgeId: 'yd-badge-noitems' }),
        Object.freeze({ toolId: 'TOOL-019', action: 'screenshot', label: 'SCREENSHOT' }),
        Object.freeze({ toolId: 'TOOL-020', action: 'create-om', label: 'CREATE OM' })
    ]);
    let updateSystrayBadgesFn = () => {};

    const ensureIconFontLoaded = () => {
        try {
            if (typeof document === 'undefined' || !document.fonts?.check) return;
            if (document.fonts.check('400 16px "YD Material Symbols"')) return;
            const styleEl = document.getElementById('yd-fa-icons-style');
            const fontBase = styleEl?.dataset?.workerHref || styleEl?.href;
            if (!fontBase) return;
            const fontUrl = new URL('./webfonts/material-symbols/yd-material-symbols.woff2?v=2', fontBase).toString();
            const fetchAsset = page.YODAWY_CLOUD_CONTEXT?.fetch || page.fetch?.bind(page);
            if (typeof page.FontFace !== 'function' || typeof fetchAsset !== 'function') return;
            fetchAsset(fontUrl, { mode: 'cors', credentials: 'omit' })
                .then(res => res.ok ? res.arrayBuffer() : null)
                .then(buf => {
                    if (!buf) return null;
                    const face = new page.FontFace('YD Material Symbols', buf, { weight: '400', style: 'normal' });
                    return face.load();
                })
                .then(loaded => {
                    if (loaded && loaded.status === 'loaded') {
                        document.fonts.add(loaded);
                        return document.fonts.load('400 16px "YD Material Symbols"');
                    }
                    return null;
                })
                .catch(() => {});
        } catch {}
    };

    const initSystrayBurgerMenu = () => {
        const MENU_ITEM_ID = 'yd-tools-systray-item';
        const BUTTON_ID = 'yd-tools-systray-button';
        const DROPDOWN_ID = 'yd-tools-systray-dropdown';
        const STYLE_ID = 'yd-tools-systray-style';

        ensureIconFontLoaded();

        const ensureStyles = () => {
            if (document.getElementById(STYLE_ID)) return;
            const style = document.createElement('style');
            style.id = STYLE_ID;
            style.textContent = `
                :root {
                    --yd-dropdown-surface: #fff;
                    --yd-dropdown-text: #18181b;
                    --yd-dropdown-muted: #71717a;
                    --yd-dropdown-border: #d9d9de;
                    --yd-dropdown-radius: 8px;
                    --yd-dropdown-shadow: 0 0 16px 2px rgba(0, 0, 0, .12), 0 0 0 1px rgba(135, 90, 123, .08);
                    --yd-dropdown-hover: #e9dfea;
                    --yd-dropdown-hover-text: #68465f;
                    --yd-dropdown-selected: #f8f5f7;
                    --yd-dropdown-selected-text: #714b67;
                    --yd-dropdown-icon-bg: #f4eff2;
                    --yd-dropdown-icon: #875a7b;
                    --yd-dropdown-font: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif;
                    --yd-dropdown-item-radius: 6px;
                }

                /* Hide legacy standalone buttons if ever present */
                ul.o_menu_systray > li#ordered-systray-item,
                ul.o_menu_systray > li#noitems-systray-item,
                ul.o_menu_systray > li#yd-screenshot-systray-item,
                #ordered-systray-item,
                #noitems-systray-item,
                #yd-screenshot-systray-item {
                    display: none !important;
                }

                #${MENU_ITEM_ID} {
                    position: relative !important;
                    position: relative !important;
                    display: block !important;
                    float: left !important;
                    width: auto !important;
                    min-width: 0 !important;
                    height: 46px !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    flex: 0 0 auto !important;
                }

                #${BUTTON_ID} {
                    position: relative !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    width: auto !important;
                    min-width: 34px !important;
                    height: 46px !important;
                    padding: 0 10px !important;
                    margin: 0 !important;
                    border: 0 !important;
                    border-radius: 0 !important;
                    box-sizing: border-box !important;
                    line-height: 46px !important;
                    background: transparent !important;
                    color: rgba(255, 255, 255, 0.9) !important;
                    cursor: pointer !important;
                    transition: background 0.15s, color 0.15s !important;
                }

                #${BUTTON_ID}:hover,
                #${MENU_ITEM_ID}.open #${BUTTON_ID} {
                    background: rgba(255, 255, 255, 0.12) !important;
                    color: #fff !important;
                }

                #${BUTTON_ID}:focus,
                #${BUTTON_ID}:focus-visible,
                #${BUTTON_ID}:active,
                #${DROPDOWN_ID} .yd-tools-dropdown-item:focus,
                #${DROPDOWN_ID} .yd-tools-dropdown-item:focus-visible,
                #${DROPDOWN_ID} .yd-tools-dropdown-item:active {
                    outline: none !important;
                    border: 0 !important;
                    border-color: transparent !important;
                    box-shadow: none !important;
                    -webkit-tap-highlight-color: transparent !important;
                }

                #${BUTTON_ID}:focus,
                #${BUTTON_ID}:focus-visible,
                #${BUTTON_ID}:active {
                    background: rgba(255, 255, 255, 0.12) !important;
                    color: #fff !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item:focus,
                #${DROPDOWN_ID} .yd-tools-dropdown-item:focus-visible,
                #${DROPDOWN_ID} .yd-tools-dropdown-item:active {
                    background: var(--yd-dropdown-hover) !important;
                    color: var(--yd-dropdown-hover-text) !important;
                }

                #${BUTTON_ID} i.yd-fa-icon {
                    display: inline-block !important;
                    font-family: "YD Material Symbols" !important;
                    font-weight: 400 !important;
                    font-style: normal !important;
                    font-variant: normal !important;
                    font-size: 18px !important;
                    line-height: 1 !important;
                    width: 18px !important;
                    height: 18px !important;
                    text-align: center !important;
                    color: inherit !important;
                    visibility: visible !important;
                    opacity: 1 !important;
                }

                #${DROPDOWN_ID} {
                    display: none;
                    position: absolute !important;
                    top: 100% !important;
                    right: 0 !important;
                    min-width: 260px !important;
                    max-width: min(340px, calc(100vw - 24px)) !important;
                    max-height: min(320px, calc(100vh - 24px)) !important;
                    margin: 4px 0 0 !important;
                    padding: 10px !important;
                    overflow-x: hidden !important;
                    overflow-y: auto !important;
                    border-radius: var(--yd-dropdown-radius) !important;
                    background: var(--yd-dropdown-surface) !important;
                    border: 1px solid var(--yd-dropdown-border) !important;
                    color: var(--yd-dropdown-text) !important;
                    box-shadow: var(--yd-dropdown-shadow) !important;
                    font-family: var(--yd-dropdown-font) !important;
                    transform-origin: top right !important;
                    animation: yd-tools-dropdown-enter .2s cubic-bezier(.16, 1, .3, 1) both !important;
                    z-index: 2147483645 !important;
                    user-select: none !important;
                }

                #${MENU_ITEM_ID}.open #${DROPDOWN_ID} {
                    display: block !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item {
                    display: flex !important;
                    align-items: center !important;
                    gap: 8px !important;
                    width: 100% !important;
                    min-height: 31px !important;
                    box-sizing: border-box !important;
                    padding: 8px 10px !important;
                    border: 0 !important;
                    border-radius: var(--yd-dropdown-item-radius) !important;
                    background: transparent !important;
                    color: var(--yd-dropdown-text) !important;
                    font: 500 12.5px/1.35 var(--yd-dropdown-font) !important;
                    text-align: left !important;
                    cursor: pointer !important;
                    transition: background-color .12s, color .12s !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item:hover {
                    background: var(--yd-dropdown-hover) !important;
                    color: var(--yd-dropdown-hover-text) !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item .yd-tools-menu-icon {
                    display: inline-grid !important;
                    place-items: center !important;
                    width: 20px !important;
                    min-width: 20px !important;
                    height: 20px !important;
                    border-radius: 8px !important;
                    background: var(--yd-dropdown-icon-bg) !important;
                    color: var(--yd-dropdown-icon) !important;
                    flex: 0 0 20px !important;
                    visibility: visible !important;
                    opacity: 1 !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item .yd-tools-menu-icon svg {
                    display: block !important;
                    width: 14px !important;
                    height: 14px !important;
                    stroke: currentColor !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item .yd-tools-menu-icon > i.fa-solid {
                    display: inline-block !important;
                    width: 18px !important;
                    height: 18px !important;
                    font-family: "YD Material Symbols" !important;
                    font-weight: 400 !important;
                    font-size: 18px !important;
                    font-style: normal !important;
                    line-height: 1 !important;
                }

                @keyframes yd-tools-dropdown-enter {
                    from { opacity: 0; transform: translateY(-8px) scale(.98); }
                    to { opacity: 1; transform: translateY(0) scale(1); }
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item span.yd-tools-item-name {
                    flex: 1 1 auto !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item span.yd-tools-item-badge {
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    min-width: 18px !important;
                    height: 18px !important;
                    padding: 0 6px !important;
                    border-radius: 8px !important;
                    background: #875a7b !important;
                    color: #fff !important;
                    font-size: 12px !important;
                    font-weight: 700 !important;
                }

                #${DROPDOWN_ID} .yd-tools-dropdown-item span.yd-tools-item-badge:empty,
                #${DROPDOWN_ID} .yd-tools-dropdown-item span.yd-tools-item-badge[data-count="0"] {
                    display: none !important;
                }
            `;
            (document.head || document.documentElement).appendChild(style);
        };

        const renderMenuItems = () => {
            const dropdown = document.getElementById(DROPDOWN_ID);
            if (!dropdown) return [];

            const entries = MENU_ENTRIES.filter(entry => {
                const launcher = registeredLaunchers.get(entry.toolId);
                return typeof launcher?.launch === 'function';
            });
            const signature = entries.map(entry =>
                entry.toolId + ':' + page.YODAWY_TOOL_ICONS.getIconClassById(entry.toolId)
            ).join('|');

            if (dropdown.dataset.itemsSignature !== signature) {
                const fragment = document.createDocumentFragment();
                for (const entry of entries) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'yd-tools-dropdown-item';
                    button.dataset.action = entry.action;
                    button.dataset.toolId = entry.toolId;
                    button.setAttribute('role', 'menuitem');
                    button.setAttribute('aria-label', entry.label);

                    const icon = document.createElement('span');
                    icon.className = 'yd-tools-menu-icon';
                    icon.innerHTML = page.YODAWY_TOOL_ICONS.renderIconById(entry.toolId, 14);
                    button.appendChild(icon);

                    const name = document.createElement('span');
                    name.className = 'yd-tools-item-name';
                    name.textContent = entry.label;
                    button.appendChild(name);

                    if (entry.badgeId) {
                        const badge = document.createElement('span');
                        badge.className = 'yd-tools-item-badge';
                        badge.id = entry.badgeId;
                        badge.dataset.count = '0';
                        button.appendChild(badge);
                    }

                    fragment.appendChild(button);
                }
                dropdown.replaceChildren(fragment);
                dropdown.dataset.itemsSignature = signature;
            }

            const menuItem = document.getElementById(MENU_ITEM_ID);
            const menuButton = document.getElementById(BUTTON_ID);
            if (menuItem) {
                menuItem.style.setProperty('display', entries.length ? 'flex' : 'none', 'important');
                if (!entries.length) {
                    menuItem.classList.remove('open');
                    menuButton?.setAttribute('aria-expanded', 'false');
                }
            }
            return entries;
        };

        const buildMenuElement = () => {
            let item = document.getElementById(MENU_ITEM_ID);
            if (!item) {
                item = document.createElement('li');
                item.id = MENU_ITEM_ID;
                item.setAttribute('data-yd-screenshotshot-exclude', 'true');
                item.className = 'yd-screenshotshot-exclude';
                item.setAttribute('role', 'menuitem');
                item.innerHTML = `
                    <button id="${BUTTON_ID}" type="button" title="Tools Menu" aria-label="Tools Menu" aria-expanded="false" aria-haspopup="true">
                        <i class="yd-fa-icon fa-solid fa-bars"></i>
                    </button>
                    <div id="${DROPDOWN_ID}" role="menu" data-yd-screenshotshot-exclude="true" class="yd-screenshotshot-exclude"></div>
                `;

                // Handle toggle
                const btn = item.querySelector('#' + BUTTON_ID);
                btn.addEventListener('click', e => {
                    e.preventDefault();
                    e.stopPropagation();
                    const open = item.classList.toggle('open');
                    btn.setAttribute('aria-expanded', String(open));
                    updateBadges();
                });

                // Close on outer click
                document.addEventListener('click', e => {
                    if (!item.contains(e.target)) {
                        item.classList.remove('open');
                        btn.setAttribute('aria-expanded', 'false');
                    }
                });

                // Action dispatcher
                item.addEventListener('click', e => {
                    const actionBtn = e.target.closest('.yd-tools-dropdown-item');
                    if (!actionBtn) return;
                    e.preventDefault();
                    e.stopPropagation();
                    item.classList.remove('open');
                    btn.setAttribute('aria-expanded', 'false');

                    const toolId = String(actionBtn.dataset.toolId || '');
                    const registered = registeredLaunchers.get(toolId);
                    const tool = manifest.find(item => item.id === toolId);
                    try {
                        if (!tool || !registered || typeof registered.launch !== 'function' || !canLoad(tool, getDependencies())) {
                            updateBadges();
                            if (tool) syncTool(toolId).catch(() => {});
                            return;
                        }
                        const result = registered.launch();
                        if (result && typeof result.then === 'function') result.catch(() => {});
                    } catch {
                        updateBadges();
                    }
                });
            }
            return item;
        };

        const updateBadges = () => {
            renderMenuItems();
            const orderedRegistered = registeredLaunchers.get('TOOL-012');
            const orderedCountRaw = typeof orderedRegistered?.getCount === 'function'
                ? orderedRegistered.getCount()
                : document.getElementById('ordered-counter')?.innerText?.trim();
            const badgeOrdered = document.getElementById('yd-badge-ordered');
            if (badgeOrdered) {
                const count = String(orderedCountRaw ?? '0').trim() || '0';
                badgeOrdered.innerText = count === '0' ? '' : count;
                badgeOrdered.setAttribute('data-count', count);
            }

            const noitemsRegistered = registeredLaunchers.get('TOOL-008');
            const noitemsCountRaw = typeof noitemsRegistered?.getCount === 'function'
                ? noitemsRegistered.getCount()
                : document.getElementById('noitems-counter')?.innerText?.trim();
            const badgeNoitems = document.getElementById('yd-badge-noitems');
            if (badgeNoitems) {
                const count = String(noitemsCountRaw ?? '0').trim() || '0';
                badgeNoitems.innerText = count === '0' ? '' : count;
                badgeNoitems.setAttribute('data-count', count);
            }
        };

        updateSystrayBadgesFn = updateBadges;

        const placeMenu = () => {
            if (!document.body) return false;
            ensureStyles();
            const nav = document.querySelector('ul.o_menu_systray[role="menu"], ul.o_menu_systray');
            if (!nav) return false;

            const item = buildMenuElement();
            // Place right next to stock checker or at the beginning of custom tools
            const stockItem = document.getElementById('ms-stock-hzb-systray-item');
            if (stockItem && stockItem.parentElement === nav) {
                if (stockItem.nextElementSibling !== item) {
                    nav.insertBefore(item, stockItem.nextSibling);
                }
            } else if (nav.firstElementChild !== item) {
                nav.insertBefore(item, nav.firstElementChild);
            }
            updateBadges();
            return true;
        };

        ensureStyles();
        placeMenu();

        // Observe navbar changes to keep menu firmly placed and badges updated
        const observer = new MutationObserver(() => {
            placeMenu();
        });
        observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
    };

    const systrayMenuApi = Object.freeze({
        isActive: true,
        register: (toolId, config = {}) => {
            if (!toolId || typeof config !== 'object') return () => {};
            registeredLaunchers.set(toolId, config);
            updateSystrayBadgesFn();
            return () => {
                if (registeredLaunchers.get(toolId) === config) {
                    registeredLaunchers.delete(toolId);
                    updateSystrayBadgesFn();
                }
            };
        },
        unregister: toolId => {
            registeredLaunchers.delete(toolId);
            updateSystrayBadgesFn();
        },
        updateBadges: () => updateSystrayBadgesFn()
    });

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initSystrayBurgerMenu, { once: true });
        } else {
            initSystrayBurgerMenu();
        }
    }

    const lifecycleApi = Object.freeze({
        STATES: LIFECYCLE_STATES,
        getState: toolId => getLifecycleRecord(toolId)?.state || LIFECYCLE_STATES.UNINITIALIZED,
        getAllStates: () => {
            const out = {};
            for (const [id, rec] of lifecycleRecords) out[id] = { ...rec };
            return out;
        },
        destroy: destroyTool,
        destroyAll: stopAll,
        rebuild: rebuildTool,
        rebuildAll,
        pause: pauseTool,
        resume: resumeTool,
        refresh: async toolId => {
            const res = await refreshTool(toolId);
            if (res === null) return rebuildTool(toolId);
            return res;
        }
    });

    const screenshotCoordinatorApi = Object.freeze({
        EXCLUDE_ATTR,
        EXCLUDE_CLASS,
        registerElement: registerExcludedElement,
        getExcludedElements: resolveExcludedElements,
        isExcluded: isScreenshotExcludedElement,
        isCapturing: () => Boolean(activeCapturePromise),
        capture: captureCleanScreenshot
    });

    global.YODAWY_TOOL_LIFECYCLE = lifecycleApi;
    global.YODAWY_SCREENSHOT_COORDINATOR = screenshotCoordinatorApi;

    global.YODAWY_TOOLS_MANAGER = Object.freeze({
        version: 4,
        lifecycle: lifecycleApi,
        screenshot: screenshotCoordinatorApi,
        systrayMenu: systrayMenuApi,
        loadManifest,
        sync,
        syncTool,
        start: async toolId => start(getTool(toolId)),
        stop,
        stopAll,
        destroyAll: stopAll,
        rebuildAll,
        getManifest,
        getLoadedTools,
        getSyncFailures: () => syncFailures.map(item => ({ ...item })),
        getUnavailableTools: () => unavailableTools.map(item => ({ ...item })),
        getStatus,
        isLoaded,
        isInitialized: () => initialized
    });

})(window);
