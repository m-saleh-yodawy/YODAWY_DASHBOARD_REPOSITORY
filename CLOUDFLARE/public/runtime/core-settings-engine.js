(function (global) {
    'use strict';

    if (global.YODAWY_SETTINGS_ENGINE) return;

    let settings = null;
    let loaded = false;
    let saving = false;
    let userId = '';
    let mutationQueue = Promise.resolve();

    const createError = message => {
        const error = new Error(message);
        error.code = 'SETTINGS_ENGINE_ERROR';
        return error;
    };

    const enqueueMutation = operation => {
        const task = mutationQueue.then(operation, operation);
        mutationQueue = task.then(() => undefined, () => undefined);
        return task;
    };

    const getDependencies = () => {
        const API = global.YODAWY_API_ENGINE;
        const AUTH = global.YODAWY_AUTH_ENGINE;
        if (!API || !AUTH) throw createError('Required engines are unavailable');
        return { API, AUTH };
    };

    const configure = () => {
        const { AUTH } = getDependencies();
        const currentUserId = String(AUTH.getUserId() || '').trim();
        if (!currentUserId) throw createError('Authenticated user is unavailable');
        if (userId !== currentUserId) {
            userId = currentUserId;
            settings = null;
            loaded = false;
        }
        return true;
    };

    const validateSettings = value => {
        if (!value || typeof value !== 'object' || Array.isArray(value) || !value.tools || typeof value.tools !== 'object' || Array.isArray(value.tools)) {
            throw createError('Invalid personal settings structure');
        }
        if (value.userId && String(value.userId) !== userId) throw createError('Settings belong to another user');
        const tools = {};
        for (const [toolId, state] of Object.entries(value.tools)) {
            if (!toolId.trim() || !['ENABLED', 'DISABLED'].includes(state)) throw createError('Invalid tool setting: ' + toolId);
            tools[toolId] = state;
        }
        const preferences = value.preferences && typeof value.preferences === 'object' && !Array.isArray(value.preferences)
            ? { ...value.preferences }
            : {};
        return { ...value, userId, tools, preferences, startPage: ['overview', 'tools'].includes(String(value.startPage || '').toLowerCase()) ? String(value.startPage).toLowerCase() : 'tools' };
    };

    const load = () => enqueueMutation(async () => {
        const { API } = getDependencies();
        configure();
        const data = JSON.parse(await API.getFileContent('DASHBOARD/dashboard-settings.json'));
        settings = validateSettings(data || { userId, tools: {}, startPage: 'tools' });
        loaded = true;
        return getSettings();
    });

    const ensureLoaded = () => {
        configure();
        if (!loaded || !settings) throw createError('Personal settings have not been loaded');
    };

    const getSettings = () => {
        ensureLoaded();
        return JSON.parse(JSON.stringify(settings));
    };

    const resolveUserToolState = (allUserSettings, targetUserId, toolId) => {
        if (typeof targetUserId !== 'string' || !targetUserId.trim() || typeof toolId !== 'string' || !toolId.trim()) {
            throw createError('Invalid user or tool ID');
        }
        const users = allUserSettings && typeof allUserSettings === 'object' && !Array.isArray(allUserSettings) ? allUserSettings : {};
        const normalizedId = targetUserId.trim().toUpperCase();
        const key = Object.keys(users).find(id => String(id).trim().toUpperCase() === normalizedId);
        const state = key ? users[key]?.[toolId] : undefined;
        if (state === 'ENABLED' || state === 'DISABLED') return state;
        return ['TOOL-019', 'TOOL-025'].includes(toolId) ? 'ENABLED' : 'DISABLED';
    };

    const getToolState = toolId => {
        if (typeof toolId !== 'string' || !toolId.trim()) throw createError('Invalid tool ID');
        ensureLoaded();
        return resolveUserToolState({ [userId]: settings.tools }, userId, toolId);
    };

    const isEnabled = toolId => getToolState(toolId) === 'ENABLED';

    const hasOwn = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
    const sameProperty = (left, right, key) =>
        hasOwn(left, key) === hasOwn(right, key) &&
        (!hasOwn(left, key) || JSON.stringify(left[key]) === JSON.stringify(right[key]));

    const mergeChangedMap = (current, base, requested) => {
        const result = { ...(current || {}) };
        for (const key of new Set([...Object.keys(base || {}), ...Object.keys(requested || {})])) {
            if (sameProperty(base, requested, key)) continue;
            if (hasOwn(requested, key)) result[key] = requested[key];
            else delete result[key];
        }
        return result;
    };

    const mergeSettings = (current, base, requested) => {
        const result = { ...current };
        const reserved = new Set(['userId', 'tools', 'startPage', 'preferences']);
        for (const key of new Set([...Object.keys(base), ...Object.keys(requested)])) {
            if (reserved.has(key) || sameProperty(base, requested, key)) continue;
            if (hasOwn(requested, key)) result[key] = requested[key];
            else delete result[key];
        }
        result.tools = mergeChangedMap(current.tools, base.tools, requested.tools);
        result.preferences = mergeChangedMap(current.preferences, base.preferences, requested.preferences);
        if (base.startPage !== requested.startPage) result.startPage = requested.startPage;
        return result;
    };

    const persistSettings = async value => {
        const { API } = getDependencies();
        ensureLoaded();
        const updated = validateSettings(value);
        saving = true;
        try {
            const response = await API.put('/api/dashboard/settings', { settings: updated });
            const result = response?.data || response;
            if (result?.success !== true || !result.settings) throw createError(result?.error || 'Settings update was not confirmed');
            settings = validateSettings(result.settings);
            return getSettings();
        } finally {
            saving = false;
        }
    };

    const save = value => {
        ensureLoaded();
        const base = getSettings();
        const requested = validateSettings(value);
        return enqueueMutation(async () => persistSettings(mergeSettings(getSettings(), base, requested)));
    };

    const setToolState = (toolId, state) => {
        if (typeof toolId !== 'string' || !toolId.trim() || !['ENABLED', 'DISABLED'].includes(state)) {
            throw createError('Invalid tool setting');
        }
        return enqueueMutation(async () => {
            ensureLoaded();
            const { AUTH } = getDependencies();
            const permissions = global.YODAWY_PERMISSIONS_ENGINE;
            if (!permissions?.isLoaded()) throw createError('Permissions have not been loaded');
            if (!permissions.canUse(AUTH.getUserId(), toolId)) throw createError('Tool permission is not granted');
            const updated = getSettings();
            updated.tools[toolId] = state;
            await persistSettings(updated);
            return getToolState(toolId);
        });
    };

    global.YODAWY_SETTINGS_ENGINE = Object.freeze({
        version: 3,
        configure,
        load,
        save,
        getSettings,
        getToolState,
        resolveUserToolState,
        getAllToolStates: () => { ensureLoaded(); return { ...settings.tools }; },
        isEnabled,
        setToolState,
        enableTool: toolId => setToolState(toolId, 'ENABLED'),
        disableTool: toolId => setToolState(toolId, 'DISABLED'),
        isLoaded: () => loaded && userId === String(global.YODAWY_AUTH_ENGINE?.getUserId() || ''),
        isSaving: () => saving
    });
})(window);
