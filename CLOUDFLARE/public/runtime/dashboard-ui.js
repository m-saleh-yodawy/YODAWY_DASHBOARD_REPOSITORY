(() => {
    'use strict';

    const page = document.defaultView || window;
    if (typeof window.YODAWY_DASHBOARD_UI?.init === 'function' || typeof page.YODAWY_DASHBOARD_UI?.init === 'function') return;

    const CONFIG = Object.freeze({
        ID: 'yd-dashboard-root',
        STYLE_ID: 'yd-dashboard-styles',
        BRAND: '#875A7B',
        DARK: '#68465f',
        LIGHT: '#f8f5f7',
        REFRESH_INTERVAL: 30000
    });

    const addWindowEventListener = (type, listener, options) => {
        const method = page?.EventTarget?.prototype?.addEventListener;
        if (typeof method !== 'function') throw new Error('Native window event handling is unavailable.');
        method.call(page, type, listener, options);
    };

    const removeWindowEventListener = (type, listener, options) => {
        const method = page?.EventTarget?.prototype?.removeEventListener;
        if (typeof method !== 'function') throw new Error('Native window event handling is unavailable.');
        method.call(page, type, listener, options);
    };

    const ANNOUNCEMENT_CYCLES = Object.freeze([
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ]);

    let context = null;
    let rootElement = null;
    let launcherItem = null;
    let miniScreensLauncherItem = null;
    let launcherObserver = null;
    let launcherObserverTarget = null;
    let portalAccounts = null;
    let portalAccountsLoading = false;
    let insurancePasswords = null;
    let insurancePasswordsLoading = false;
    let insurancePasswordsRequest = null;
    let insurancePasswordsError = '';
    const insurancePasswordDrafts = new Map();
    const revealedInsuranceProviders = new Set();
    const expandedPasswordProviders = new Set();
    let portalManagementAccounts = null;
    let portalManagementAccountsLoading = false;
    let portalManagementAccountsError = '';
    let portalManagementRequestToken = 0;
    let selectedPortalUserId = '';
    let activePage = 'tools';
    let refreshTimer = null;
    let notice = null;
    let isOpen = false;
    let profileOpen = false;
    const expandedUsers = new Set();
    const expandedTools = new Set();
    // Ordered By Warehouse (TOOL-012) stage presets. The tool's Start window only applies them; they are
    // edited here and kept in the user's settings as preferences orderedByWh.preset1-3, each a JSON
    // string {"name": "...", "stages": [ids]}. Same stages, ids and order as PICKABLE_STAGES in
    // TOOLS/ordered-by-warehouse.js.
    const ORDERED_PRESET_COUNT = 3;
    const ORDERED_PRESET_KEY_PREFIX = 'orderedByWh.preset';
    const ORDERED_PRESET_NAME_MAX = 24;
    const ORDERED_PRESET_STAGES = Object.freeze([
        [457, 'New'],
        [549, 'On Hold'],
        [458, 'Ordered By WH'],
        [465, 'Parking Optional'],
        [681, 'Edit Failures'],
        [462, '1st Attempt'],
        [463, '2nd Attempt'],
        [464, '3rd Attempt'],
        [467, "Can't reach Customer"],
        [678, 'Searching for Items in Pharmacy'],
        [679, 'Pending Pharmacy Reply'],
        [469, 'Drugs available at Pharmacy'],
        [680, 'Drugs NOT Available at Pharmacy'],
        [539, 'Splitting'],
        [509, 'Pending AM Action'],
        [685, 'Confirmed Alternatives']
    ]);
    const ORDERED_PRESET_STAGE_IDS = new Set(ORDERED_PRESET_STAGES.map(([id]) => id));
    let orderedPresetDraft = null;
    let orderedPresetTab = 0;
    let orderedPresetSaving = false;
    let orderedPresetStatus = '';
    let visibilityDraft = null;
    let openVisibilityToolId = null;
    let visibilityMode = 'USERS';
    const visibilityExpandedUsers = new Set();
    const visibilityExpandedTools = new Set();
    const optimisticVisibility = new Map();
    const pendingVisibilitySubmissions = new Set();
    const backgroundTransactions = new Set();
    const localTransactions = new Map();
    const pendingAnnouncements = new Map();
    const pendingLocalTools = new Map();
    const pendingPermissionBulk = new Set();
    const trackedTransactions = new Set();
    let selectedLogUserId = '';
    let userLogEntries = [];
    let userLogsLoading = false;
    let userLogsError = '';
    let userLogsTotal = 0;
    let userLogsPage = 1;
    let userLogsRequestId = 0;
    let siteAccessSites = null;
    let siteAccessEnabled = true;
    let siteAccessLoading = false;
    let siteAccessLoaded = false;
    let siteAccessSaving = false;
    let siteAccessError = '';
    const USER_LOGS_PAGE_SIZE = 50;
    let dropdownMenuClickHandler = null;
    let dropdownMenuInputHandler = null;
    let dropdownOutsideClickHandler = null;
    let dropdownKeydownHandler = null;
    let dropdownScrollHandler = null;
    let dropdownResizeHandler = null;

    const globalExclusionRegister = element => {
        try {
            if (element instanceof Element) element.setAttribute('data-yd-screenshot-exclude', 'true');
            page.YODAWY_SCREENSHOT_COORDINATOR?.registerElement?.(element, { toolId: 'DASHBOARD_UI' });
        } catch {}
    };

    const mountModalOverlay = overlay => {
        const root = document.getElementById(CONFIG.ID);
        if (!root || !document.body) throw new Error('Dashboard modal host is unavailable.');
        const styles = page.getComputedStyle(root);
        for (let index = 0; index < styles.length; index++) {
            const property = styles[index];
            if (property.startsWith('--')) overlay.style.setProperty(property, styles.getPropertyValue(property));
        }
        overlay.querySelectorAll('i[class*="fa-"]').forEach(icon => icon.classList.add('yd-fa-icon'));
        overlay.addEventListener('click', event => {
            const trigger = event.target.closest?.('[data-action="toggle-dropdown"]');
            if (!trigger) return;
            const dropdown = trigger.closest('.yd-dropdown');
            if (!dropdown) return;
            event.preventDefault();
            event.stopPropagation();
            if (dropdown.dataset.open === 'true') {
                closeDropdownMenu(dropdown);
                return;
            }
            closeDropdowns(dropdown);
            dropdown.dataset.open = 'true';
            dropdown.classList.add('open');
            trigger.setAttribute('aria-expanded', 'true');
            openDropdownMenu(dropdown);
        }, true);
        overlay.setAttribute('data-yd-screenshot-exclude', 'true');
        globalExclusionRegister(overlay);
        document.body.appendChild(overlay);
    };

    // Fields are outlined on a white fill, like Odoo's inputs, on every surface (material-theme.css,
    // surface contract 3). The stylesheet owns the colour, so clear any inline fill left behind.
    const syncInputSurfaceBackgrounds = scope => {
        const selector = 'input:not([type="hidden"]), textarea, select, .yd-allowed-users-search';
        const controls = [...(scope?.querySelectorAll?.(selector) || [])];
        if (scope?.matches?.(selector)) controls.unshift(scope);
        controls.forEach(control => control.style.removeProperty('background-color'));
    };

    const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);

    const formatDate = value => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
    };

    const formatAnnouncementDate = value => {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return { date: '—', time: '—' };
        return {
            date: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date),
            time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date)
        };
    };

    const getAnnouncementCycle = post => {
        const selected = String(post?.cycle || '').trim().toLowerCase();
        const match = ANNOUNCEMENT_CYCLES.find(cycle => cycle.toLowerCase() === selected);
        if (match) return match;
        const date = new Date(post?.createdAt || Date.now());
        const month = Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-US', { month: 'long' }).format(date);
        return ANNOUNCEMENT_CYCLES.find(cycle => cycle.toLowerCase() === month.toLowerCase()) || ANNOUNCEMENT_CYCLES[0];
    };

    const initials = value => String(value || 'Y').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();

    const formatName = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase().replace(/(^|[\s'’-])\p{L}/gu, char => char.toLocaleUpperCase());

    const formatRole = value => String(value || 'USER').trim().toUpperCase().replace(/SUPER_ADMIN/g, 'SUPER ADMIN').replace(/_/g, ' ');
    const getRoleTone = value => {
        const role = String(value || 'USER').trim().toUpperCase().replace(/[\s-]+/g, '_');
        return role === 'SUPER_ADMIN' ? 'super-admin' : role === 'ADMIN' ? 'admin' : 'user';
    };
    const renderRolePill = value => '<span class="yd-pill yd-role-pill yd-role-' + getRoleTone(value) + '">' + escapeHTML(formatRole(value)) + '</span>';
    const renderRoleLabel = value => '<span class="yd-role-label yd-role-' + getRoleTone(value) + '">' + escapeHTML(formatRole(value)) + '</span>';

    const getRoleEngine = (runtimeContext = context) => {
        if (!runtimeContext) return null;
        return runtimeContext.userRole === 'SUPER_ADMIN'
            ? runtimeContext.superAdminEngine || runtimeContext.superAdmin || null
            : runtimeContext.userRole === 'ADMIN'
                ? runtimeContext.adminEngine || runtimeContext.admin || null
                : runtimeContext.userEngine || null;
    };

    const isCurrentUI = () => Boolean(context && rootElement?.isConnected && document.getElementById(CONFIG.ID) === rootElement);

    const apiRequest = async (path, options = {}) => {
        const request = context?.api?.request;
        if (typeof request !== 'function') throw new Error('Cloudflare API is unavailable.');
        const response = await request(path, options);
        return response?.data ?? response;
    };

    const getMiniScreensUserButton = () => {
        const candidates = [...document.querySelectorAll('button')].filter(button => {
            if (button.id === 'yd-miniscreens-dashboard-launcher' || button.closest('#yd-dashboard-root')) return false;
            const rect = button.getBoundingClientRect();
            const label = String(button.innerText || button.textContent || '').trim();
            return rect.width > 0 && rect.height > 0 && rect.top >= -20 && rect.top < 140 &&
                rect.right > page.innerWidth - 320 && label.length > 1 && label.length <= 100 && !/^dashboard$/i.test(label);
        });
        return candidates.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)[0] || null;
    };

    const mountMiniScreensLauncher = () => {
        const userButton = page.location?.hostname?.toLowerCase() === 'mini-screens.yodawy.com' ? getMiniScreensUserButton() : null;
        if (!miniScreensLauncherItem) {
            const button = document.createElement('button');
            button.id = 'yd-miniscreens-dashboard-launcher';
            button.type = 'button';
            button.textContent = 'Dashboard';
            button.title = 'Open Yodawy Dashboard';
            button.setAttribute('aria-label', 'Open Yodawy Dashboard');
            button.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                if (!context) return;
                isOpen = !isOpen;
                profileOpen = false;
                render();
            });
            globalExclusionRegister(button);
            miniScreensLauncherItem = button;
        }
        if (!userButton?.parentElement) {
            miniScreensLauncherItem.style.cssText = 'position:fixed;top:8px;right:12px;z-index:2147483000;display:inline-flex;align-items:center;justify-content:center;appearance:none;border:1px solid #875a7b;border-radius:7px;background:#875a7b;color:#fff;font-family:inherit;font-size:12px;font-weight:700;line-height:1.2;padding:7px 12px;margin:0;white-space:nowrap;cursor:pointer;box-shadow:0 2px 8px #0002';
            if (miniScreensLauncherItem.parentElement !== document.body) document.body.appendChild(miniScreensLauncherItem);
            return true;
        }
        miniScreensLauncherItem.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;appearance:none;border:0;border-radius:6px;background:transparent;color:#2875a8;font-family:inherit;font-size:12px;font-weight:600;line-height:1.2;padding:6px 10px;margin:0 8px 0 0;white-space:nowrap;cursor:pointer;vertical-align:middle';
        if (miniScreensLauncherItem.parentElement !== userButton.parentElement || miniScreensLauncherItem.nextElementSibling !== userButton) {
            userButton.parentElement.insertBefore(miniScreensLauncherItem, userButton);
        }
        return true;
    };

    const mountLauncher = () => {
        const host = page.location?.hostname?.toLowerCase();
        if (['mini-screens.yodawy.com', 'nicedeer.net', 'pulse-egp.nextcarehealth.com'].includes(host)) return mountMiniScreensLauncher();
        if (host !== 'odoo.yodawy.com') {
            launcherItem?.remove();
            launcherItem = null;
            miniScreensLauncherItem?.remove();
            miniScreensLauncherItem = null;
            return false;
        }
        const menu = document.querySelector('.o_main_navbar ul.o_menu_sections[role="menu"]');
        if (!menu) return false;
        if (!launcherItem) {
            const item = document.createElement('li');
            item.id = 'yd-dashboard-menu-item';
            item.className = 'nav-item';
            item.style.marginInline = '20px';
            const link = document.createElement('a');
            link.id = 'yd-launcher';
            link.href = '#';
            link.className = 'o_menu_entry_lvl_1 nav-link';
            link.style.cssText = 'height:46px;padding:0 10px;color:white;line-height:46px';
            link.setAttribute('role', 'menuitem');
            link.setAttribute('aria-label', 'DASHBOARD');
            link.title = 'DASHBOARD';
            const label = document.createElement('span');
            label.textContent = 'DASHBOARD';
            link.append(label);
            link.addEventListener('click', event => {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (!context) return;
                isOpen = !isOpen;
                profileOpen = false;
                render();
            }, true);
            item.append(link);
            globalExclusionRegister(item);
            launcherItem = item;
        }
        const items = [...menu.children].filter(item => item !== launcherItem);
        const target = items[Math.min(2, items.length)] || null;
        if (launcherItem.parentElement !== menu || launcherItem.nextElementSibling !== target) {
            menu.insertBefore(launcherItem, target);
        }
        return true;
    };

    const watchLauncher = () => {
        const host = page.location?.hostname?.toLowerCase();
        if (host === 'mini-screens.yodawy.com') {
            const target = document.body || document.documentElement;
            if (!target) return false;
            if (launcherObserverTarget !== target) {
                launcherObserver?.disconnect();
                launcherObserver = new MutationObserver(() => mountLauncher());
                launcherObserver.observe(target, { childList: true, subtree: true });
                launcherObserverTarget = target;
            }
            return mountLauncher();
        }
        if (host !== 'odoo.yodawy.com') {
            launcherObserver?.disconnect();
            launcherObserver = null;
            launcherObserverTarget = null;
            launcherItem?.remove();
            launcherItem = null;
            miniScreensLauncherItem?.remove();
            miniScreensLauncherItem = null;
            return false;
        }
        const navbar = document.querySelector('.o_main_navbar');
        if (!navbar) return false;
        if (launcherObserverTarget !== navbar) {
            launcherObserver?.disconnect();
            launcherObserver = new MutationObserver(() => mountLauncher());
            launcherObserver.observe(navbar, { childList: true, subtree: true });
            launcherObserverTarget = navbar;
        }
        return mountLauncher();
    };
    const ROLE_ACCESS = Object.freeze({
        USER: Object.freeze({
            pages: Object.freeze(['tools', 'overview', 'announcements', 'accounts', 'passwords', 'account']),
            actions: Object.freeze(['refresh-connection', 'save-settings', 'toggle-my-tool', 'change-password', 'refresh-insurance-passwords', 'toggle-insurance-password', 'save-insurance-password', 'use-shared-insurance-password']),
            canManageAnnouncements: false,
            canManageUsers: false,
            canEditUsers: false,
            canDeleteUsers: false,
            canManageUserPermissions: false,
            canManageSharedTools: false,
            canManageVisibility: false,
            canViewLogs: false
        }),
        ADMIN: Object.freeze({
            pages: Object.freeze(['tools', 'overview', 'announcements', 'users', 'permissions', 'accounts', 'passwords', 'account']),
            actions: Object.freeze(['refresh-connection', 'save-settings', 'toggle-my-tool', 'change-password', 'refresh-insurance-passwords', 'toggle-insurance-password', 'save-insurance-password', 'use-shared-insurance-password', 'add-user', 'edit-user', 'delete-user', 'toggle-permission', 'add-announcement', 'edit-announcement', 'delete-announcement']),
            canManageAnnouncements: true,
            canManageUsers: true,
            canEditUsers: true,
            canDeleteUsers: true,
            canManageUserPermissions: true,
            canManageSharedTools: false,
            canManageVisibility: false,
            canViewLogs: false
        }),
        SUPER_ADMIN: Object.freeze({
            pages: Object.freeze(['tools', 'overview', 'announcements', 'users', 'permissions', 'visibility', 'logs', 'sites', 'accounts', 'passwords', 'account']),
            actions: Object.freeze(['refresh-connection', 'save-settings', 'toggle-my-tool', 'change-password', 'refresh-insurance-passwords', 'toggle-insurance-password', 'save-insurance-password', 'use-shared-insurance-password', 'apply-all-insurance-passwords', 'add-user', 'edit-user', 'delete-user', 'view-user-password', 'toggle-permission', 'toggle-visibility-bulk', 'toggle-visibility', 'save-allowed-users', 'add-announcement', 'edit-announcement', 'delete-announcement', 'add-site', 'remove-site', 'save-site-access', 'reload-site-access']),
            canManageAnnouncements: true,
            canManageUsers: true,
            canEditUsers: true,
            canDeleteUsers: true,
            canManageUserPermissions: false,
            canManageSharedTools: true,
            canManageVisibility: true,
            canViewLogs: true,
            canManageSites: true
        })
    });

    const getRoleAccess = () => ROLE_ACCESS[context?.userRole] || ROLE_ACCESS.USER;

    const getUsers = () => {
        try { return getRoleEngine()?.getUsers?.() || (context?.user ? [context.user] : []); }
        catch { return [context.user]; }
    };

    const getPortalManagementUsers = () => {
        const users = [...getUsers()];
        if (context?.user && !users.some(user => String(user.id || '').trim().toUpperCase() === String(context.user.id || '').trim().toUpperCase())) users.unshift(context.user);
        return users.filter(user => {
            const id = String(user?.id || '').trim().toUpperCase();
            const status = String(user?.status || 'Active').trim().toLowerCase();
            return /^Q-[0-9]{3,}$/.test(id) && status === 'active';
        });
    };

    const getVisibilityUsers = () => getUsers().filter(user => String(user.role || 'USER').trim().toUpperCase() !== 'SUPER_ADMIN');

    const matchesCurrentPage = tool => {
        const href = String(page.location?.href || '').toLowerCase();
        if (!href || !Array.isArray(tool?.matches)) return false;
        return tool.matches.some(pattern => {
            const value = String(pattern || '').trim().toLowerCase();
            if (!value) return false;
            const parts = value.split('*');
            let position = 0;
            for (let index = 0; index < parts.length; index++) {
                const found = href.indexOf(parts[index], position);
                if (found < 0 || (!index && found !== 0)) return false;
                position = found + parts[index].length;
            }
            return value.endsWith('*') || position === href.length;
        });
    };

    const getTools = () => {
        try {
            const tools = context.tools?.getManifest?.() || [];
            const platformTools = tools.filter(matchesCurrentPage);
            const visible = context.userRole === 'ADMIN'
                ? context.visibility?.getVisibleTools?.(platformTools) || []
                : platformTools;
            return [...visible].sort((a, b) => String(a.id || '').localeCompare(String(b.id || ''), undefined, { numeric: true, sensitivity: 'base' }));
        } catch { return []; }
    };

    const renderToolIcon = tool => page.YODAWY_TOOL_ICONS?.renderMarkupById?.(tool?.id) || '';

    const getPendingStorageKey = () => 'yd-dashboard-pending-v1:' + String(context?.userId || context?.user?.id || context?.user?.userId || 'UNKNOWN').trim().toUpperCase();
    const getPendingAnnouncementsStorageKey = () => 'yd-dashboard-pending-announcements-v1:' + String(context?.userId || context?.user?.id || context?.user?.userId || 'UNKNOWN').trim().toUpperCase();

    const persistPendingAnnouncements = () => {
        try {
            localStorage.setItem(getPendingAnnouncementsStorageKey(), JSON.stringify([...pendingAnnouncements.values()]));
        } catch {}
    };

    const restorePendingAnnouncements = () => {
        try {
            const records = JSON.parse(localStorage.getItem(getPendingAnnouncementsStorageKey()) || '[]');
            pendingAnnouncements.clear();
            if (Array.isArray(records)) records.forEach(record => {
                if (record?.requestId && record?.id) pendingAnnouncements.set(record.requestId, record);
            });
        } catch {
            pendingAnnouncements.clear();
        }
    };

    const persistPendingTransactions = () => {
        try {
            localStorage.setItem(getPendingStorageKey(), JSON.stringify([...localTransactions.values()]));
        } catch {}
    };

    const isPendingTransaction = transaction => !['COMPLETED', 'FAILED', 'REJECTED', 'CANCELLED'].includes(String(transaction?.status || '').toUpperCase());

    const restorePendingTransactions = () => {
        try {
            const records = JSON.parse(localStorage.getItem(getPendingStorageKey()) || '[]');
            localTransactions.clear();
            if (Array.isArray(records)) records.forEach(record => {
                if (record?.requestId && isPendingTransaction(record)) localTransactions.set(record.requestId, record);
            });
        } catch {
            localTransactions.clear();
        }
    };

    const getTransactions = () => {
        let records = [];
        try { records = getRoleEngine()?.getTransactionHistory?.() || []; }
        catch {}
        const merged = new Map(records.map(record => [record.requestId || record.transactionId, record]));
        for (const [id, record] of localTransactions) merged.set(id, { ...record, ...merged.get(id) });
        return [...merged.values()].filter(Boolean).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    };

    const getPendingTransactions = () => getTransactions().filter(isPendingTransaction);

    const getPendingPermission = (userId, toolId) => getPendingTransactions().find(item =>
        ['MODIFY_TOOL_PERMISSION', 'UPDATE_TOOL_PERMISSION', 'GRANT_TOOL_PERMISSION', 'REVOKE_TOOL_PERMISSION'].includes(String(item.action || '').toUpperCase()) &&
        String(item.targetId || item.targetUserId || '').trim().toUpperCase() === String(userId || '').trim().toUpperCase() &&
        (item.targetToolIds || [item.targetToolId]).map(value => String(value || '').trim()).includes(String(toolId || '').trim())
    ) || null;

    const getPendingVisibility = (toolId, userId = '') => {
        const tool = String(toolId || '').trim();
        const user = String(userId || '').trim().toUpperCase();
        const transaction = getPendingTransactions().find(item => {
            if (String(item.action || '').toUpperCase() !== 'UPDATE_VISIBILITY') return false;
            if (!(item.targetToolIds || []).map(value => String(value || '').trim()).includes(tool)) return false;
            const target = String(item.targetId || item.targetUserId || '').trim().toUpperCase();
            return target ? Boolean(user) && target === user : !user;
        });
        const key = user ? tool + ':' + user : tool + ':*';
        return transaction || (pendingVisibilitySubmissions.has(key) ? { action: 'SUBMITTING' } : null);
    };

    const getPendingUser = user => {
        const id = String(user?.id || '').trim().toUpperCase();
        const name = String(user?.name || '').trim().toLocaleLowerCase();
        return getPendingTransactions().find(item => {
            const action = String(item.action || '').toUpperCase();
            if (!['ADD_USER', 'UPDATE_USER', 'EDIT_USER', 'DELETE_USER'].includes(action)) return false;
            if (id && String(item.targetId || '').trim().toUpperCase() === id) return true;
            return action === 'ADD_USER' && name && String(item.targetName || '').trim().toLocaleLowerCase() === name;
        }) || null;
    };

    const formatAction = value => ({
        UPDATE_VISIBILITY: 'UPDATE VISIBILITY',
        MODIFY_TOOL_PERMISSION: 'MODIFY TOOL PERMISSION',
        ADD_USER: 'ADD USER',
        UPDATE_USER: 'UPDATE USER',
        DELETE_USER: 'DELETE USER',
        SYNC_USERS: 'SYNC USERS',
        UPDATE_DASHBOARD_SETTINGS: 'UPDATE DASHBOARD SETTINGS'
    }[String(value || '').trim().toUpperCase()] || String(value || 'ACTIVITY').trim().replace(/_/g, ' ').toUpperCase());

    const getActorName = transaction => {
        const actorId = String(transaction?.actorId || '').trim().toUpperCase();
        const actor = getUsers().find(user => String(user?.id || '').trim().toUpperCase() === actorId);
        return transaction?.actorName || transaction?.actor?.name || actor?.name || actorId || 'Unknown';
    };

    const renderPendingBadge = () => '<span class="yd-pending-badge" role="status" aria-label="Loading"><span class="yd-control-spinner"></span></span>';
    const renderFailedBadge = (label = 'FAILED') => '<span class="yd-pending-badge yd-pending-failed"><i class="yd-fa-icon fa-solid fa-circle-exclamation"></i><span>' + escapeHTML(label) + '</span></span>';
    const setButtonLoading = (button, label = 'Loading') => {
        if (!button) return;
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        button.classList.add('yd-button-loading');
    };
    const setControlLoading = control => {
        if (!control) return;
        control.disabled = true;
        control.setAttribute('aria-busy', 'true');
        const chevron = control.querySelector('.ui-select-chevron');
        if (chevron) {
            const spinner = document.createElement('span');
            spinner.className = 'yd-control-spinner';
            spinner.setAttribute('aria-hidden', 'true');
            chevron.replaceWith(spinner);
        }
    };

    const renderDropdown = (name, value, options, attributes = {}, disabled = false) => {
        const multiple = attributes['data-multiple'] === 'true';
        const values = multiple ? (Array.isArray(value) ? value : value == null ? [] : [value]).map(String) : [String(value ?? '')];
        const selected = options.filter(option => values.includes(String(option.value)));
        const selectedOption = selected[0] || options[0] || { value: '', label: '' };
        const placeholder = String(attributes['data-placeholder'] || 'Select...');
        const groupLabel = String(attributes['data-label'] || '');
        const extraClass = attributes.class ? ' ' + String(attributes.class).trim() : '';
        const extraMenuClass = attributes['data-menu-class'] ? ' ' + String(attributes['data-menu-class']).trim() : '';
        const label = selected.length ? selected.map(option => option.label).join(', ') : placeholder;
        const storedValue = multiple ? JSON.stringify(selected.map(option => String(option.value))) : String(selectedOption.value);
        const omittedKeys = new Set(['id', 'class', 'data-menu-class', 'data-multiple', 'data-placeholder', 'data-label']);
        const attrs = Object.entries(attributes).filter(([key]) => !omittedKeys.has(key)).map(([key, item]) => ' ' + key + '="' + escapeHTML(item) + '"').join('');
        const nameAttr = name ? ' name="' + escapeHTML(name) + '"' : '';
        const idAttr = attributes.id ? ' id="' + escapeHTML(attributes.id) + '"' : '';
        const header = groupLabel ? '<div class="ui-select-label">' + escapeHTML(groupLabel) + '</div>' : '';
        const items = options.map(option => {
            const optionSelected = values.includes(String(option.value));
            return '<button type="button" class="ui-select-option ui-select-item yd-dropdown-item' + (optionSelected ? ' selected' : '') + '" role="option" aria-selected="' + String(optionSelected) + '" data-selected="' + String(optionSelected) + '" data-action="select-dropdown" data-value="' + escapeHTML(option.value) + '"><span>' + escapeHTML(option.label) + '</span></button>';
        }).join('');
        return '<div class="ui-select yd-dropdown yd-select-dropdown' + extraClass + (disabled ? ' disabled' : '') + '" data-dropdown data-multiple="' + String(multiple) + '" data-open="false" data-placeholder="' + escapeHTML(placeholder) + '" data-value="' + escapeHTML(storedValue) + '"' + attrs + '>' +
            '<input type="hidden"' + nameAttr + idAttr + ' value="' + escapeHTML(multiple ? storedValue : selectedOption.value) + '">' +
            '<button type="button" class="ui-select-trigger yd-dropdown-trigger" data-action="toggle-dropdown" aria-haspopup="listbox" aria-expanded="false"' + (disabled ? ' disabled' : '') + '><span class="ui-select-value yd-dropdown-value"' + (selected.length ? ' data-placeholder="false"' : ' data-placeholder="true"') + '>' + escapeHTML(label) + '</span><i class="ui-select-chevron yd-fa-icon fa-solid fa-chevron-down"></i></button>' +
            '<div class="ui-select-menu ui-select-content yd-dropdown-menu' + extraMenuClass + '" role="listbox" aria-multiselectable="' + String(multiple) + '" hidden><div class="ui-select-group">' + header + items + '</div></div></div>';
    };

    const showNotice = () => {};

    const trackBackground = task => {
        backgroundTransactions.add(task);
        task.finally(() => backgroundTransactions.delete(task)).catch(() => {});
        return task;
    };

    const ensureExternalStylesheet = (id, href, fallbackHref) => {
        let link = document.getElementById(id);
        if (!link) {
            link = document.createElement('link');
            link.id = id;
            link.rel = 'stylesheet';
            document.head.appendChild(link);
        }
        if (fallbackHref && link.dataset.fallbackBound !== 'true') {
            link.dataset.fallbackBound = 'true';
            link.addEventListener('error', () => {
                if (link.dataset.fallbackUsed === 'true') return;
                link.dataset.fallbackUsed = 'true';
                link.href = fallbackHref;
            });
        }
        if (!link.sheet) link.href = href;
    };

    const injectStyles = () => {
        document.getElementById('yd-nunito-font')?.remove();
        document.getElementById('yd-poppins-font')?.remove();
        ensureExternalStylesheet('yd-roboto-font', 'https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;600;700;800&display=swap');
        ensureExternalStylesheet('yd-nunito-sans-font', 'https://fonts.googleapis.com/css2?family=Nunito+Sans:opsz,wght@6..12,300..900&display=swap');
        ensureExternalStylesheet('yd-cairo-font', 'https://fonts.googleapis.com/css2?family=Cairo:wght@300..900&display=swap');
        const style = document.getElementById(CONFIG.STYLE_ID) || document.createElement('style');
        style.id = CONFIG.STYLE_ID;
        style.textContent = String.raw`
#yd-dashboard-root {
    --brand: #875a7b;
    --brand-dark: #68465f;
    --brand-soft: #f4eff2;
    --brand-ring: rgba(135, 90, 123, 0.28);
    --ink: #18181b;
    --text: #514a56;
    --muted: #71717a;
    --subtle: #9b949f;
    --border: #d9d9de;
    --border-soft: #d9d9de;
    --canvas: #f7f6f8;
    --success: #247a53;
    --success-bg: #eef8f2;
    --success-border: #d7eadf;
    --info: #35678f;
    --info-bg: #edf4fa;
    --info-border: #d9e7f2;
    --warning: #926b22;
    --warning-bg: #fbf6e9;
    --warning-border: #efe2bd;
    --danger: #dc2626;
    --danger-bg: #fee2e2;
    --danger-border: #f0d7d9;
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
    color: var(--ink);
    font: 400 12px/1.45 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif;
    font-synthesis: none;
    text-rendering: optimizeLegibility;
}
#yd-dashboard-root, #yd-dashboard-root *, #yd-dashboard-root *::before, #yd-dashboard-root *::after,
body > .yd-modal-backdrop, body > .yd-modal-backdrop *, body > .yd-modal-backdrop *::before, body > .yd-modal-backdrop *::after,
body > .ui-select-menu.yd-select-portal-menu, body > .ui-select-menu.yd-select-portal-menu *, body > .ui-select-menu.yd-select-portal-menu *::before, body > .ui-select-menu.yd-select-portal-menu *::after {
    box-sizing: border-box !important;
}
#yd-dashboard-root *:not(.yd-fa-icon), #yd-dashboard-root *:not(.yd-fa-icon)::before, #yd-dashboard-root *:not(.yd-fa-icon)::after {
    font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important;
}

#yd-dashboard-root :lang(ar):not(.fa-solid):not(.fas):not(.fa-regular):not(.far):not(.fa-brands):not(.fab),
#yd-dashboard-root [dir="rtl"]:not(.fa-solid):not(.fas):not(.fa-regular):not(.far):not(.fa-brands):not(.fab),
#yd-dashboard-root [dir="rtl"] :not(.fa-solid):not(.fas):not(.fa-regular):not(.far):not(.fa-brands):not(.fab),
body > .ui-select-menu.yd-select-portal-menu :lang(ar):not(.fa-solid):not(.fas):not(.fa-regular):not(.far):not(.fa-brands):not(.fab),
body > .ui-select-menu.yd-select-portal-menu [dir="rtl"]:not(.fa-solid):not(.fas):not(.fa-regular):not(.far):not(.fa-brands):not(.fab) {
    font-family: 'Cairo', sans-serif !important;
}
#yd-dashboard-root strong, #yd-dashboard-root b { font-weight: 600 !important; }
#yd-dashboard-root button, #yd-dashboard-root input, #yd-dashboard-root select, #yd-dashboard-root textarea { font: inherit; }
#yd-dashboard-root button:disabled { opacity: .48; cursor: not-allowed; box-shadow: none; }

#yd-dashboard-root #yd-overlay {
    position: fixed;
    inset: 0;
    z-index: 2147483001;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: #17131c85;
    backdrop-filter: blur(4px);
}
#yd-dashboard-root #yd-overlay.open { display: flex; }

#yd-dashboard-root #yd-modal {
    position: relative;
    display: flex;
    flex-direction: column;
    width: min(1360px, 100%);
    height: min(860px, calc(100vh - 48px));
    max-height: calc(100vh - 48px);
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--canvas);
    color: var(--ink);
    box-shadow: 0 28px 80px #17131c40;
}

#yd-dashboard-root #yd-header {
    position: relative;
    z-index: 50;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    flex: 0 0 60px;
    min-height: 60px;
    padding: 0 20px;
    background: #fff;
    border-bottom: 1px solid #d9d2df;
}
#yd-dashboard-root .yd-brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
#yd-dashboard-root .yd-brand-logo {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    flex: 0 0 32px;
    border-radius: 8px;
    background: var(--brand);
    color: #fff;
    font-size: 15px;
    font-weight: 800 !important;
}
#yd-dashboard-root .yd-brand-title {
    overflow: hidden;
    color: var(--ink);
    font-size: 13px;
    font-weight: 600 !important;
    letter-spacing: .035em;
    text-overflow: ellipsis;
    white-space: nowrap;
}
#yd-dashboard-root .yd-header-actions { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }


#yd-dashboard-root .yd-profile-wrap { position: relative; display: inline-flex; align-items: center; }
#yd-dashboard-root .yd-gb-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    padding: 1px;
    border: 0;
    border-radius: 50%;
    background: var(--brand);
    cursor: pointer;
}
#yd-dashboard-root #yd-profile-trigger:focus,
#yd-dashboard-root #yd-profile-trigger:focus-visible,
#yd-dashboard-root #yd-profile-trigger:active {
    border: 0 !important;
    outline: none !important;
    box-shadow: none !important;
    -webkit-tap-highlight-color: transparent;
}
#yd-dashboard-root .yd-gb-avatar {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    border: 1px solid #fff;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
    font-size: 12px;
    font-weight: 700 !important;
}

#yd-dashboard-root .yd-profile-menu {
    position: absolute;
    top: calc(100% + 12px);
    right: 0;
    z-index: 2147483005;
    width: 304px;
    padding: 12px;
    border: 1px solid var(--yd-dropdown-border);
    border-radius: var(--yd-dropdown-radius);
    background: var(--yd-dropdown-surface);
    color: var(--yd-dropdown-text);
    box-shadow: var(--yd-dropdown-shadow);
    animation: yd-select-dropdown-drop .2s cubic-bezier(.16, 1, .3, 1) both;
}
#yd-dashboard-root .yd-profile-menu[hidden] { display: none !important; }
#yd-dashboard-root .yd-gb-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin: 0 0 8px;
    padding: 12px 12px 12px;
    border: 0;
    border-bottom: 0 !important;
    border-radius: 8px;
    background: #f1f3f5;
    text-align: center;
}
#yd-dashboard-root .yd-gb-ring-lg {
    background: #875A7B !important;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 54px;
    height: 54px;
    margin-bottom: 8px;
    padding: 2px;
    border-radius: 50%;
    background: var(--brand);
}
#yd-dashboard-root .yd-gb-avatar-lg {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    border: 1px solid #fff;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
    font-size: 18px;
    font-weight: 700 !important;
}
#yd-dashboard-root .yd-gb-name { color: var(--ink); font-size: 14px; font-weight: 700 !important; line-height: 1.4; }
#yd-dashboard-root .yd-gb-meta { margin-top: 4px; color: var(--muted); font-size: 12px; line-height: 1.4; }
#yd-dashboard-root .yd-gb-pills { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
#yd-dashboard-root .yd-dropdown-action {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 38px;
    margin-top: 0;
    padding: 8px 8px;
    border: 0;
    border-radius: var(--yd-dropdown-item-radius);
    background: transparent;
    color: var(--yd-dropdown-text);
    font-size: 12px;
    cursor: pointer;
    text-align: left;
    transition: background-color .18s ease, color .18s ease, transform .18s ease;
}
#yd-dashboard-root .yd-dropdown-action:hover,
#yd-dashboard-root .yd-profile-menu .yd-dropdown-action:focus-visible {
    background: var(--yd-dropdown-hover) !important;
    color: var(--yd-dropdown-hover-text) !important;
    outline: none !important;
}
#yd-dashboard-root .yd-profile-menu .yd-refresh-action,
#yd-dashboard-root .yd-profile-menu .yd-refresh-action:hover,
#yd-dashboard-root .yd-profile-menu .yd-refresh-action:focus-visible {
    background: #f1f3f5 !important;
}
#yd-dashboard-root .yd-profile-menu .yd-logout-action { margin-top: 8px; background: #fff1f1 !important; color: #b42318 !important; }
#yd-dashboard-root .yd-profile-menu .yd-logout-action:hover,
#yd-dashboard-root .yd-profile-menu .yd-logout-action:focus-visible { background: #fee2e2 !important; color: #b42318 !important; }
#yd-dashboard-root .yd-profile-menu .yd-logout-action .yd-action-icon,
#yd-dashboard-root .yd-profile-menu .yd-logout-action:hover .yd-action-icon,
#yd-dashboard-root .yd-profile-menu .yd-logout-action:focus-visible .yd-action-icon { border-color: #fecaca; background: #fff; color: #b42318; }
#yd-dashboard-root .yd-profile-menu .yd-dropdown-action:hover .yd-action-icon,
#yd-dashboard-root .yd-profile-menu .yd-dropdown-action:focus-visible .yd-action-icon {
    border-color: #875a7b;
    background: #875a7b;
    color: #fff;
}
#yd-dashboard-root .yd-action-icon { transition: background-color .18s ease, border-color .18s ease, color .18s ease, transform .18s ease; }
#yd-dashboard-root .yd-dropdown-action:hover .yd-action-icon { transform: translateX(2px); }
#yd-dashboard-root .yd-action-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 25px;
    height: 25px;
    flex: 0 0 25px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #f5eff6;
    color: var(--brand);
    font-size: 12px;
}
#yd-dashboard-root .yd-close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #fff;
    color: var(--muted);
    cursor: pointer;
    font-size: 15px;
    line-height: 1;
    transition: all .15s;
}
#yd-dashboard-root .yd-close-btn:hover { border-color: var(--danger-border); background: var(--danger-bg); color: var(--danger); }
#yd-dashboard-root .yd-close-btn .yd-inline-icon { display: block; width: 15px; height: 15px; font-size: 15px; line-height: 15px; }

#yd-dashboard-root #yd-profile-trigger,
#yd-dashboard-root #yd-profile-trigger .yd-gb-avatar {
    border-radius: 50% !important;
}
#yd-dashboard-root #yd-profile-trigger {
    background: #875A7B !important;
    box-sizing: border-box !important;
    width: 40px !important;
    min-width: 40px !important;
    height: 40px !important;
    padding: 2px !important;
    overflow: hidden !important;
    border: 0 !important;
    border-radius: 50% !important;
    box-shadow: none !important;
}
#yd-dashboard-root #yd-profile-trigger .yd-gb-avatar {
    width: 100% !important;
    height: 100% !important;
    border: 1px solid #fff !important;
}
#yd-dashboard-root .yd-close-btn {
    display: inline-flex !important;
    align-items: center !important;
    justify-content: center !important;
    width: 26px !important;
    min-width: 26px !important;
    height: 26px !important;
    padding: 0 !important;
    border: 1px solid #e5d9e3 !important;
    border-radius: 50% !important;
    background: #f1f3f5 !important;
    color: #875a7b !important;
    cursor: pointer !important;
    font-size: 12px !important;
    line-height: 1 !important;
    box-shadow: none !important;
    transition: background-color .15s ease, color .15s ease, border-color .15s ease !important;
}
#yd-dashboard-root .yd-close-btn:hover,
#yd-dashboard-root .yd-close-btn:focus-visible {
    border-color: #875a7b !important;
    background: #875a7b !important;
    color: #fff !important;
}
#yd-dashboard-root #yd-body { display: flex; flex: 1; min-height: 0; }
#yd-dashboard-root #yd-sidebar {
    display: flex;
    flex: 0 0 224px;
    flex-direction: column;
    gap: 4px;
    width: 224px;
    overflow: auto;
    padding: 16px 12px;
    border-right: 1px solid var(--border);
    background: #fff;
}
#yd-dashboard-root .yd-nav-label {
    padding: 8px 12px 12px;
    color: var(--subtle);
    font-size: 12px;
    font-weight: 700 !important;
    letter-spacing: .11em;
    text-transform: uppercase;
}
#yd-dashboard-root .yd-nav {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--text);
    cursor: pointer;
    text-align: left;
    font-size: 12px;
    font-weight: 500 !important;
    transition: all .14s;
}
#yd-dashboard-root .yd-nav {
    outline: none !important;
    box-shadow: none !important;
    -webkit-tap-highlight-color: transparent;
}
#yd-dashboard-root .yd-nav:hover,
#yd-dashboard-root .yd-nav:focus,
#yd-dashboard-root .yd-nav:focus-visible {
    outline: none !important;
    box-shadow: none !important;
}
#yd-dashboard-root .yd-nav:not(.active):hover,
#yd-dashboard-root .yd-nav:not(.active):focus-visible {
    border-color: var(--border);
    background: #e9dfea;
    color: #68465f;
}
#yd-dashboard-root .yd-nav.active {
    border-color: #875a7b;
    background: #875a7b;
    color: #fff;
    font-weight: 600 !important;
}

#yd-dashboard-root .yd-nav-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 25px;
    height: 25px;
    flex: 0 0 25px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #f7f2f7;
    color: var(--brand);
    font-size: 12px;
    transition: background-color .18s ease, border-color .18s ease, color .18s ease, transform .18s ease;
}
#yd-dashboard-root .yd-nav.active .yd-nav-icon { border-color: #fff; background: #fff; color: #875a7b; }
#yd-dashboard-root .yd-sidebar-bottom {
    margin-top: auto;
    padding: 16px 12px 4px;
    border-top: 1px solid var(--border-soft);
    color: var(--subtle);
    font-size: 12px;
    line-height: 1.75;
}

#yd-dashboard-root #yd-main {
    flex: 1;
    min-width: 0;
    overflow: auto;
    padding: 24px 28px;
    background: #f1f3f5;
    scrollbar-color: #d7cfd9 transparent;
    scrollbar-width: thin;
}
#yd-dashboard-root .yd-network-page {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 100%;
    min-height: 100%;
}
#yd-dashboard-root .yd-logs-page { justify-content: flex-start; gap: 16px; }
#yd-dashboard-root .yd-logs-toolbar { display: grid; grid-template-columns: minmax(250px, 1fr) auto; align-items: end; gap: 12px; }
#yd-dashboard-root .yd-logs-select { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
#yd-dashboard-root .yd-logs-select label, #yd-dashboard-root .yd-log-profile small { color: var(--muted); font-size: 12px; font-weight: 800; letter-spacing: .5px; }
#yd-dashboard-root .yd-logs-select .yd-input { width: 100%; min-width: 0; min-height: 36px; }
#yd-dashboard-root .yd-log-profile { display: flex; align-items: center; justify-content: space-between; gap: 20px; }
#yd-dashboard-root .yd-log-profile > div { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
#yd-dashboard-root .yd-log-profile strong { color: var(--ink); font-size: 12px; }
#yd-dashboard-root .yd-log-profile span { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
#yd-dashboard-root .yd-log-timeline { display: flex; flex-direction: column; gap: 0; padding: 8px 16px; }
#yd-dashboard-root .yd-log-entry { display: grid; grid-template-columns: 32px minmax(0, 1fr); align-items: start; gap: 12px; padding: 12px 2px; border-bottom: 1px solid var(--line); }
#yd-dashboard-root .yd-log-entry:last-child { border-bottom: 0; }
#yd-dashboard-root .yd-log-marker { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: #f2edf3; color: #68465f; }
#yd-dashboard-root .yd-log-marker.login, #yd-dashboard-root .yd-log-marker.created { background: #edf7f0; color: #277547; }
#yd-dashboard-root .yd-log-marker.logout, #yd-dashboard-root .yd-log-marker.tool-close { background: #fff1f0; color: #b42318; }
#yd-dashboard-root .yd-log-marker.tool-open { background: #edf4fc; color: #245e9b; }
#yd-dashboard-root .yd-log-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
#yd-dashboard-root .yd-log-copy-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
#yd-dashboard-root .yd-log-copy-head strong { color: var(--ink); font-size: 12px; font-weight: 800; }
#yd-dashboard-root .yd-log-copy-head time { color: var(--muted); font-size: 12px; white-space: nowrap; }
#yd-dashboard-root .yd-log-copy small { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
@media (max-width: 700px) {
    #yd-dashboard-root .yd-log-profile { align-items: flex-start; flex-direction: column; }
    #yd-dashboard-root .yd-logs-toolbar { grid-template-columns: minmax(0, 1fr); }
    #yd-dashboard-root .yd-log-copy-head { flex-direction: column; gap: 3px; }
}
#yd-dashboard-root .yd-network-page > .yd-welcome {
    flex: 0 0 auto;
}
#yd-dashboard-root .yd-network-page .yd-network-table {
    flex: 0 0 auto;
    margin-bottom: 0;
}
#yd-dashboard-root .yd-network-page .yd-network-pagination {
    flex: 0 0 auto;
    margin-top: auto;
}
#yd-dashboard-root .yd-welcome {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin: 0 0 16px;
}
#yd-dashboard-root .yd-welcome h1 {
    margin: 0;
    color: var(--ink);
    font-size: 19px;
    font-weight: 600 !important;
    letter-spacing: -.02em;
    line-height: 1.25;
}
#yd-dashboard-root .yd-welcome p { margin: 4px 0 0; color: var(--muted); font-size: 12px; line-height: 1.5; }

body > .yd-modal-backdrop .yd-primary, body > .yd-modal-backdrop .yd-secondary, body > .yd-modal-backdrop .yd-danger, #yd-dashboard-root .yd-primary, #yd-dashboard-root .yd-secondary, #yd-dashboard-root .yd-danger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 32px;
    padding: 0 12px;
    border-radius: 8px;
    cursor: pointer;
    font-size: 12px;
    font-weight: 500 !important;
    white-space: nowrap;
    transition: all .15s;
}
body > .yd-modal-backdrop .yd-primary, #yd-dashboard-root .yd-primary {
    border: 1px solid var(--brand);
    background: var(--brand);
    color: #fff;
    box-shadow: 0 2px 5px #875a7b1a;
}
body > .yd-modal-backdrop .yd-primary:hover, #yd-dashboard-root .yd-primary:hover {
    border-color: var(--brand-dark);
    background: var(--brand-dark);
    box-shadow: 0 3px 8px #68465f24;
}
body > .yd-modal-backdrop .yd-secondary, #yd-dashboard-root .yd-secondary { border: 1px solid var(--border); background: #fff; color: var(--brand-dark); }
body > .yd-modal-backdrop .yd-secondary:hover, #yd-dashboard-root .yd-secondary:hover { border-color: #d8c7d7; background: var(--brand-soft); }
body > .yd-modal-backdrop .yd-danger, #yd-dashboard-root .yd-danger { border: 1px solid var(--danger-border); background: var(--danger-bg); color: var(--danger); }
body > .yd-modal-backdrop .yd-danger:hover, #yd-dashboard-root .yd-danger:hover { border-color: #e7bec2; background: #f9e7e8; }

#yd-dashboard-root .yd-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
#yd-dashboard-root .yd-card {
    min-width: 0;
    margin-bottom: 12px;
    padding: 16px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 2px 5px #29242e08;
}
#yd-dashboard-root .yd-kpi-card {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    min-height: 72px;
    padding: 12px 12px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 2px 8px #29242e07;
}
#yd-dashboard-root .yd-kpi-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    flex: 0 0 36px;
    border: 1px solid var(--brand);
    border-radius: 8px;
    background: var(--brand);
    color: #fff;
    font-size: 14px;
}
#yd-dashboard-root .yd-kpi-icon.blue { border-color: var(--info); background: var(--info); color: #fff; }
#yd-dashboard-root .yd-kpi-icon.green { border-color: var(--success); background: var(--success); color: #fff; }
#yd-dashboard-root .yd-kpi-icon.purple { border-color: var(--brand); background: var(--brand); color: #fff; }
#yd-dashboard-root .yd-kpi-icon.amber { border-color: var(--warning); background: var(--warning); color: #fff; }
#yd-dashboard-root .yd-info-grid .yd-title-icon {
    border-color: var(--brand);
    background: var(--brand);
    color: #fff;
}
#yd-dashboard-root .yd-kpi-info { display: flex; flex-direction: column; justify-content: center; min-width: 0; }
#yd-dashboard-root .yd-kpi-label { overflow: hidden; color: var(--muted); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
#yd-dashboard-root .yd-kpi-value { margin-top: 3px; color: var(--ink); font-size: 18px; font-weight: 700 !important; letter-spacing: -.025em; line-height: 1.25; }

#yd-dashboard-root .yd-info-grid, #yd-dashboard-root .yd-panel-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
#yd-dashboard-root .yd-card-title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border-soft);
    color: var(--ink);
    font-size: 12px;
    font-weight: 700 !important;
}
#yd-dashboard-root .yd-title-icon {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #f7f1f7;
    color: var(--brand);
    font-size: 12px;
}
#yd-dashboard-root .yd-clean-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 36px;
    border-bottom: 1px solid #f4f0f5;
    font-size: 12px;
}
#yd-dashboard-root .yd-clean-row:last-child { border-bottom: 0; }
#yd-dashboard-root .yd-clean-label { color: var(--muted); }
#yd-dashboard-root .yd-clean-val { color: var(--ink); font-weight: 600 !important; text-align: right; }

#yd-dashboard-root .yd-info-row {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 8px 0;
    border-bottom: 1px solid var(--border-soft);
    font-size: 12px;
}
#yd-dashboard-root .yd-info-row:last-child { border: 0; }
#yd-dashboard-root .yd-info-row span { color: var(--muted); }
#yd-dashboard-root .yd-info-row strong { max-width: 65%; overflow-wrap: anywhere; color: var(--ink); text-align: right; }

#yd-dashboard-root .yd-table-wrap, #yd-dashboard-root .yd-table-card {
    overflow: auto;
    margin-bottom: 12px;
    border: 0;
    border-radius: 0;
    background: #fff;
    box-shadow: none;
}
#yd-dashboard-root .yd-table-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 45px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
    background: #fff;
    flex-wrap: wrap;
}
#yd-dashboard-root .yd-table-card-title { display: flex; align-items: center; gap: 8px; color: var(--ink); font-size: 12px; font-weight: 700 !important; }
#yd-dashboard-root .yd-table-responsive { width: 100%; overflow-x: auto; }
#yd-dashboard-root table { width: 100%; border-collapse: separate; border-spacing: 0; text-align: left; font-size: 12px; }
#yd-dashboard-root thead th {
    height: 38px;
    padding: 0 12px;
    border-bottom: 1px solid #d8c9dc;
    background: #e9dfea;
    color: #68465f;
    font-size: 12px;
    font-weight: 700 !important;
    letter-spacing: .025em;
    text-align: left;
    white-space: nowrap;
}
#yd-dashboard-root tbody td, #yd-dashboard-root tbody th {
    height: 41px;
    padding: 8px 12px;
    border-top: 1px solid #e9e3eb;
    background: #fff;
    color: var(--text);
    font-size: 12px;
    vertical-align: middle;
    white-space: nowrap;
}
#yd-dashboard-root tbody tr:first-child td, #yd-dashboard-root tbody tr:first-child th { border-top: 0; }
#yd-dashboard-root tbody tr:nth-child(even) td, #yd-dashboard-root tbody tr:nth-child(even) th { background: #fff; }
#yd-dashboard-root tbody tr:hover td, #yd-dashboard-root tbody tr:hover th { background: #faf8fb; }

#yd-dashboard-root .yd-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 21px;
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--brand-soft);
    color: var(--brand-dark);
    font-size: 12px;
    font-weight: 500 !important;
    line-height: 1.2;
    white-space: nowrap;
}
#yd-dashboard-root .yd-pill.green { border-color: var(--success-border); background: var(--success-bg); color: var(--success); }
#yd-dashboard-root .yd-pill.red { border-color: var(--danger-border); background: var(--danger-bg); color: var(--danger); }
#yd-dashboard-root .yd-pill.blue { border-color: var(--info-border); background: var(--info-bg); color: var(--info); }
#yd-dashboard-root .yd-pill.yellow { border-color: var(--warning-border); background: var(--warning-bg); color: var(--warning); }

#yd-dashboard-root .yd-id-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 21px;
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #f7f2f6;
    color: var(--brand-dark);
    font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important;
    font-size: 12px;
    font-weight: 600 !important;
}

#yd-dashboard-root .yd-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin: 0 0 12px; }
#yd-dashboard-root .yd-search, #yd-dashboard-root .yd-field input, #yd-dashboard-root .yd-input {
    width: min(340px, 100%);
    min-width: 0;
    height: 36px;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    outline: none;
    background: #fff;
    color: var(--ink);
    font-size: 12px;
    transition: border-color .15s, box-shadow .15s;
}
#yd-dashboard-root .yd-search { flex: 0 1 340px; max-width: 100%; }
#yd-dashboard-root .yd-search::placeholder, #yd-dashboard-root input::placeholder { color: #5c636a; }
#yd-dashboard-root .yd-search:focus, #yd-dashboard-root input:focus {
    outline: none !important;
    box-shadow: none !important;
}
#yd-dashboard-root .yd-empty { padding: 32px 20px !important; color: var(--muted) !important; font-size: 12px !important; text-align: center; }

#yd-dashboard-root .yd-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 8px; }
#yd-dashboard-root .yd-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
#yd-dashboard-root .yd-field label { color: var(--text); font-size: 12px; font-weight: 600 !important; }
#yd-dashboard-root .yd-field input { width: 100%; }

body > .yd-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 2147483005;
    display: grid;
    place-items: center;
    padding: 24px;
    background: #17131c88;
    backdrop-filter: blur(3px);
    animation: yd-backdrop-enter .16s ease-out both;
}
body > .yd-modal-backdrop .yd-modal {
    width: min(560px, 100%);
    padding: 24px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 24px 70px #17131c38;
    animation: yd-modal-enter .18s cubic-bezier(.2, .8, .2, 1) both;
}
body > .yd-modal-backdrop .yd-modal h3 { margin: 0 0 16px; color: var(--ink); font-size: 16px; font-weight: 700 !important; letter-spacing: -.02em; }

body > .yd-modal-backdrop #yd-user-form {
    display: flex;
    flex-direction: column;
    gap: 0;
    width: min(440px, 100%);
}
body > .yd-modal-backdrop #yd-user-form .yd-form-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    margin-top: 8px;
}
body > .yd-modal-backdrop #yd-user-form .yd-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    width: 100%;
}
body > .yd-modal-backdrop #yd-user-form .yd-field label {
    display: block;
    margin: 0;
    color: var(--text);
    font-size: 12px;
    font-weight: 600 !important;
    line-height: 1.4;
}
body > .yd-modal-backdrop #yd-user-form .yd-field input {
    display: block;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    height: 36px;
    min-height: 36px;
    margin: 0;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    outline: none;
    background: #fff;
    color: var(--ink);
    font: 400 12px/1.4 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif;
    transition: border-color .15s, box-shadow .15s;
}
body > .yd-modal-backdrop #yd-user-form .yd-field input::placeholder {
    color: #5c636a;
    opacity: 1;
}
body > .yd-modal-backdrop #yd-user-form .yd-field input:focus {
    border-color: var(--brand);
    outline: none;
    box-shadow: 0 0 0 2px var(--brand-ring);
}
body > .yd-modal-backdrop #yd-user-form .yd-dropdown {
    width: 100%;
}
@media (max-width: 520px) {
    body > .yd-modal-backdrop #yd-user-form { padding: 20px; }
}

body > .yd-modal-backdrop .yd-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; padding-top: 12px; border-top: 1px solid var(--border-soft); }
body > .yd-modal-backdrop .yd-user-password-modal {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: min(460px, calc(100vw - 32px));
    padding: 24px;
}
body > .yd-modal-backdrop .yd-user-password-modal h3 {
    margin: 0;
    padding: 0 0 12px;
    border-bottom: 1px solid var(--border-soft);
    color: var(--ink);
    font-size: 16px;
    font-weight: 700 !important;
}
body > .yd-modal-backdrop .yd-user-password-modal .yd-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
}
body > .yd-modal-backdrop .yd-user-password-modal .yd-field label {
    color: var(--text);
    font-size: 12px;
    font-weight: 600 !important;
}
body > .yd-modal-backdrop .yd-user-password-identity {
    display: grid;
    grid-template-columns: minmax(76px, 1fr) minmax(0, 3fr);
    gap: 8px;
    width: 100%;
    direction: ltr;
}
body > .yd-modal-backdrop .yd-user-password-identity input {
    display: block;
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    outline: none;
    background: #f8f5f7;
    color: var(--ink);
    font: 600 12px/1.4 'Nunito Sans', 'Cairo', system-ui, sans-serif;
    text-align: left;
    direction: ltr;
}
body > .yd-modal-backdrop .yd-user-password-id {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}
body > .yd-modal-backdrop .yd-user-password-id input {
    font-weight: 500;
}
body > .yd-modal-backdrop .yd-user-password-id span {
    overflow: hidden;
    color: var(--muted);
    font-size: 12px;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
}
@media (max-width: 520px) {
    body > .yd-modal-backdrop .yd-user-password-identity {
        grid-template-columns: minmax(76px, 1fr) minmax(0, 3fr);
    }
}
body > .yd-modal-backdrop .yd-user-password-value {
    display: flex;
    align-items: center;
    gap: 8px;
}
body > .yd-modal-backdrop .yd-user-password-value input {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    outline: none;
    background: #fff;
    color: var(--ink);
    font: 400 12px/1.4 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif;
}
body > .yd-modal-backdrop .yd-user-password-copy { display: inline-flex !important; flex: 0 0 36px; align-items: center; justify-content: center; width: 36px; height: 36px; padding: 0 !important; }
body > .yd-modal-backdrop .yd-user-password-copy .yd-fa-icon { display: inline-block !important; visibility: visible !important; opacity: 1 !important; font-size: 17px !important; }
body > .yd-modal-backdrop .yd-user-password-copy.is-copied { color: var(--success); }
body > .yd-modal-backdrop .yd-user-password-modal input { background: #f1f3f5 !important; }
body > .yd-modal-backdrop .yd-user-password-value input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 2px var(--brand-ring);
}
body > .yd-modal-backdrop .yd-modal-note {
    margin: 0 0 12px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
}
#yd-dashboard-root .yd-ctopia-extension-cell { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
#yd-dashboard-root .yd-ctopia-extension-cell .yd-id-badge[data-empty="true"] { color: var(--muted); font-style: italic; }
body > .yd-modal-backdrop .yd-user-password-message {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.6;
}
@media (max-width: 520px) {
    body > .yd-modal-backdrop .yd-user-password-modal { padding: 20px; }
    body > .yd-modal-backdrop .yd-user-password-value { align-items: stretch; }
}
body > .yd-modal-backdrop .yd-confirm-modal { width: min(430px, 100%); padding: 24px; }
body > .yd-modal-backdrop .yd-confirm-modal p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.7; }
body > .yd-modal-backdrop .yd-announcement-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: min(620px, calc(100vw - 32px));
    max-height: min(760px, calc(100vh - 32px));
    overflow: visible;
    padding: 24px;
    border: 1px solid #d9d9de;
    border-radius: 8px;
    background: #fff;
    color: #18181b;
    box-shadow: 0 12px 32px #0002;
}
body > .yd-modal-backdrop .yd-announcement-form h3 {
    margin: 0;
    padding: 0 0 16px;
    border-bottom: 1px solid #e5e5e5;
    color: #18181b;
    font-size: 17px;
    font-weight: 700 !important;
}
body > .yd-modal-backdrop .yd-announcement-form .yd-field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
}
body > .yd-modal-backdrop .yd-announcement-form .yd-field label {
    color: #4b5563;
    font-size: 12px;
    font-weight: 700 !important;
}
body > .yd-modal-backdrop .yd-announcement-form textarea {
    display: block;
    width: 100%;
    min-height: 180px;
    padding: 12px 12px;
    border: 1px solid #d1d5db;
    border-radius: 4px;
    background: #fff !important;
    color: #18181b;
    font: 400 13px/1.6 'Nunito Sans', 'Cairo', system-ui, sans-serif;
    resize: vertical;
}
body > .yd-modal-backdrop .yd-announcement-form textarea:focus {
    border-color: #875a7b;
    outline: 0;
    box-shadow: 0 0 0 2px #875a7b20;
}
body > .yd-modal-backdrop .yd-announcement-form .yd-modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin: 4px 0 0;
    padding: 16px 0 0;
    border-top: 1px solid #e5e5e5;
}
body > .yd-modal-backdrop .yd-announcement-form .yd-primary,
body > .yd-modal-backdrop .yd-announcement-form .yd-secondary {
    min-width: 92px;
    min-height: 36px;
    padding: 0 16px;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 700 !important;
}
body > .yd-modal-backdrop .yd-announcement-form .yd-secondary { border: 1px solid #d1d5db; background: #fff; color: #374151; }
body > .yd-modal-backdrop .yd-announcement-form .yd-primary { border: 1px solid #875a7b; background: #875a7b; color: #fff; }
body > .yd-modal-backdrop .yd-announcement-form .yd-primary:hover { border-color: #68465f; background: #68465f; }
body > .yd-modal-backdrop .yd-message-icon {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    margin: 0 0 12px;
    border: 1px solid var(--danger-border);
    border-radius: 12px;
    background: var(--danger-bg);
    color: var(--danger);
    font-size: 19px;
}
body > .yd-modal-backdrop .yd-message-icon.success, #yd-dashboard-root .yd-message-icon.success { border-color: var(--success-border); background: var(--success-bg); color: var(--success); }

#yd-dashboard-root .yd-switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    width: 38px;
    height: 22px;
    padding: 3px;
    border: 0;
    border-radius: 999px;
    background: #aaaaaa;
    cursor: pointer;
    vertical-align: middle;
    transition: background-color .24s ease, box-shadow .2s ease, opacity .2s ease;
}
#yd-dashboard-root .yd-switch.on { background: #2b865c; }
#yd-dashboard-root .yd-switch.yd-switch-forced.on { background: #c33d4b !important; }
#yd-dashboard-root .yd-switch-knob {
    display: block;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px #0002;
    transition: transform .18s cubic-bezier(.2, .8, .2, 1), box-shadow .16s ease;
}
#yd-dashboard-root .yd-switch.on .yd-switch-knob { transform: translateX(16px); }
#yd-dashboard-root .yd-switch:disabled { opacity: .5; cursor: not-allowed; }

#yd-dashboard-root .yd-icon-btn {
    display: inline-grid;
    place-items: center;
    flex: 0 0 30px;
    width: 30px;
    min-width: 30px;
    height: 30px;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #fff;
    color: var(--brand);
    line-height: 1;
    cursor: pointer;
    transition: background-color .18s ease, border-color .18s ease, color .18s ease, transform .18s ease, box-shadow .18s ease;
}
#yd-dashboard-root .yd-icon-btn > .yd-fa-icon { font-size: 15px !important; }

#yd-dashboard-root .yd-icon-btn:hover { border-color: #d8c7d7; background: var(--brand-soft); color: var(--brand-dark); }
#yd-dashboard-root .yd-icon-btn.danger { border-color: var(--danger-border); background: #fff; color: var(--danger); }
#yd-dashboard-root .yd-icon-btn.danger:hover { border-color: #e7bec2; background: var(--danger-bg); color: #a83742; }
#yd-dashboard-root .yd-user-actions { display: flex; align-items: center; gap: 8px; }
#yd-dashboard-root .yd-repository-name {
    display: inline-block;
    max-width: 260px;
    overflow: hidden;
    color: var(--muted);
    font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important;
    font-size: 12px;
    text-overflow: ellipsis;
    vertical-align: middle;
}

#yd-dashboard-root .yd-tool-category-section + .yd-tool-category-section { margin-top: 16px; }
#yd-dashboard-root .yd-tool-category-title { margin: 0 0 8px; color: var(--muted); font-size: 12px; font-weight: 900; letter-spacing: .7px; text-transform: uppercase; }
#yd-dashboard-root .yd-tool-accordion-list {
    padding-bottom: 12px;
}

#yd-dashboard-root .yd-accordion-list,
#yd-dashboard-root .yd-tool-accordion-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    overflow: visible;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
}
#yd-dashboard-root .yd-accordion-list .yd-accordion-item,
#yd-dashboard-root .yd-tool-accordion-list .yd-tool-accordion-item {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 2px 5px #29242e08;
}
#yd-dashboard-root .yd-accordion-item + .yd-accordion-item > summary,
#yd-dashboard-root .yd-tool-accordion-item + .yd-tool-accordion-item > summary {
    border-top: 0;
}
#yd-dashboard-root .yd-accordion-item > summary, #yd-dashboard-root .yd-tool-accordion-item > summary {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 44px;
    padding: 8px 12px;
    background: #ebe3ed !important;
    color: var(--ink);
    cursor: pointer;
    list-style: none;
    transition: background-color .18s ease, color .18s ease, border-color .18s ease;
}
#yd-dashboard-root .yd-accordion-list .yd-accordion-item > summary,
#yd-dashboard-root .yd-accordion-list .yd-accordion-item > summary:hover,
#yd-dashboard-root .yd-accordion-list .yd-accordion-item[open] > summary {
    background: #fff !important;
}
#yd-dashboard-root .yd-accordion-item > summary,
#yd-dashboard-root .yd-tool-accordion-item > summary { padding-right: 40px; }
#yd-dashboard-root .yd-accordion-item > summary::-webkit-details-marker,
#yd-dashboard-root .yd-tool-accordion-item > summary::-webkit-details-marker { display: none; }
#yd-dashboard-root .yd-accordion-item > summary:hover { background: #ebe3ed !important; }
#yd-dashboard-root .yd-accordion-item[open] > summary { background: #ebe3ed !important; }
#yd-dashboard-root .yd-tool-accordion-item > summary,
#yd-dashboard-root .yd-tool-accordion-item > summary:hover,
#yd-dashboard-root .yd-tool-accordion-item[open] > summary { background: #fff !important; }
#yd-dashboard-root .yd-accordion-item > summary::after,
#yd-dashboard-root .yd-tool-accordion-item > summary::after {
    position: absolute;
    right: 16px;
    width: 7px;
    height: 7px;
    border-right: 2px solid var(--muted);
    border-bottom: 2px solid var(--muted);
    content: '';
    transform: rotate(45deg);
    transition: transform .18s ease, border-color .18s ease;
}
#yd-dashboard-root .yd-accordion-item[open] > summary::after,
#yd-dashboard-root .yd-tool-accordion-item[open] > summary::after { transform: rotate(225deg); }
#yd-dashboard-root .yd-accordion-item > summary:hover::after,
#yd-dashboard-root .yd-tool-accordion-item > summary:hover::after { border-color: var(--brand); }
#yd-dashboard-root .yd-accordion-user { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
#yd-dashboard-root .yd-accordion-user > strong { color: var(--ink); font-size: 12px; }
#yd-dashboard-root .yd-accordion-user > small, #yd-dashboard-root .yd-accordion-summary-meta { display: flex; align-items: center; gap: 8px; }
#yd-dashboard-root .yd-accordion-body, #yd-dashboard-root .yd-tool-accordion-body {
    margin: 12px;
    padding: 12px;
    border: 0;
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 1px 3px #29242e08;
}
#yd-dashboard-root details.yd-accordion-item,
#yd-dashboard-root details.yd-tool-accordion-item,
#yd-dashboard-root details.yd-visibility-accordion-item {
    interpolate-size: allow-keywords;
}
@supports selector(details::details-content) {
    #yd-dashboard-root details.yd-accordion-item::details-content,
    #yd-dashboard-root details.yd-tool-accordion-item::details-content,
    #yd-dashboard-root details.yd-visibility-accordion-item::details-content {
        display: block;
        block-size: 0;
        min-block-size: 0;
        overflow: hidden;
        transition: block-size .32s cubic-bezier(.2, .8, .2, 1), content-visibility .32s allow-discrete;
    }
    #yd-dashboard-root details.yd-accordion-item[open]::details-content,
    #yd-dashboard-root details.yd-tool-accordion-item[open]::details-content,
    #yd-dashboard-root details.yd-visibility-accordion-item[open]::details-content {
        block-size: auto;
    }
}
#yd-dashboard-root .yd-visibility-modes {
    position: relative;
    display: flex;
    align-items: center;
    gap: 3px;
    width: 100%;
    max-width: 100%;
    box-sizing: border-box;
    margin: 0 0 16px;
    padding: 4px;
    overflow: hidden;
    border: 1px solid #e5dce6;
    border-radius: 12px;
    background: #f4eff4;
    box-shadow: inset 0 1px 2px rgba(41, 36, 46, .04);
}
#yd-dashboard-root .yd-visibility-modes::before {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 5px;
    width: calc(50% - 6.5px);
    border-radius: 8px;
    background: var(--brand);
    box-shadow: 0 2px 5px rgba(104, 70, 95, .2);
    content: '';
    pointer-events: none;
    transform: translateX(0);
    transition: transform .28s cubic-bezier(.2, .8, .2, 1);
}
#yd-dashboard-root .yd-visibility-modes[data-active-mode="TOOLS"]::before {
    transform: translateX(calc(100% + 3px));
}
#yd-dashboard-root .yd-visibility-mode-card {
    position: relative;
    z-index: 1;
    display: inline-flex;
    flex: 1 1 50%;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 50%;
    min-width: 0;
    min-height: 36px;
    padding: 8px 16px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent !important;
    color: #756b77;
    cursor: pointer;
    transition: color .24s ease, border-color .24s ease;
}
#yd-dashboard-root .yd-visibility-mode-card:hover:not(.active) { color: #68465f; }
#yd-dashboard-root .yd-visibility-mode-card.active {
    border-color: transparent;
    background: transparent !important;
    color: #fff;
}
#yd-dashboard-root .yd-visibility-mode-card:focus,
#yd-dashboard-root .yd-visibility-mode-card:focus-visible,
#yd-dashboard-root .yd-visibility-mode-card:active {
    border-color: transparent !important;
    outline: none !important;
    box-shadow: none !important;
    background: transparent !important;
    -webkit-tap-highlight-color: transparent;
}
#yd-dashboard-root .yd-visibility-mode-icon {
    display: inline-grid;
    place-items: center;
    color: inherit;
    font-size: 13px;
}
#yd-dashboard-root .yd-visibility-mode-copy {
    display: inline-flex;
    align-items: center;
    min-width: 0;
}
#yd-dashboard-root .yd-visibility-mode-copy strong {
    color: inherit;
    font-size: 12px;
    font-weight: 800 !important;
    letter-spacing: .045em;
}
#yd-dashboard-root .yd-visibility-mode-check { display: none; }
#yd-dashboard-root .yd-visibility-mode-card:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
}
#yd-dashboard-root .yd-visibility-bulk {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex: 0 0 auto;
    white-space: nowrap;
}
#yd-dashboard-root .yd-visibility-bulk-label {
    color: var(--muted);
    font-size: 12px;
    font-weight: 800 !important;
    letter-spacing: .035em;
}
#yd-dashboard-root .yd-visibility-bulk-switch { flex: 0 0 38px; }
#yd-dashboard-root .yd-visibility-accordion-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
#yd-dashboard-root .yd-visibility-accordion-item {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 2px 5px #29242e08;
}
#yd-dashboard-root .yd-visibility-accordion-item > summary {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 58px;
    padding: 8px 44px 8px 12px;
    background: #fff;
    color: var(--ink);
    cursor: pointer;
    list-style: none;
    transition: background-color .18s ease;
}
#yd-dashboard-root .yd-visibility-accordion-item > summary::-webkit-details-marker { display: none; }
#yd-dashboard-root .yd-visibility-accordion-item > summary:hover,
#yd-dashboard-root .yd-visibility-accordion-item[open] > summary { background: #f8f5f7; }
#yd-dashboard-root .yd-visibility-accordion-item > summary::after {
    position: absolute;
    right: 17px;
    width: 7px;
    height: 7px;
    border-right: 2px solid var(--muted);
    border-bottom: 2px solid var(--muted);
    content: '';
    transform: rotate(45deg);
    transition: transform .18s ease, border-color .18s ease;
}
#yd-dashboard-root .yd-visibility-accordion-item[open] > summary::after {
    border-color: var(--brand);
    transform: rotate(225deg);
}
#yd-dashboard-root .yd-visibility-accordion-item > summary:hover::after { border-color: var(--brand); }
#yd-dashboard-root .yd-visibility-accordion-heading {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
}
#yd-dashboard-root .yd-visibility-accordion-heading strong {
    overflow: hidden;
    color: var(--ink);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}
#yd-dashboard-root .yd-visibility-accordion-heading small {
    color: var(--muted);
    font-size: 12px;
}
#yd-dashboard-root .yd-visibility-accordion-meta {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex: 0 0 auto;
}
#yd-dashboard-root .yd-visibility-rows {
    margin: 0 12px 12px;
    padding: 4px 12px;
    border: 1px solid var(--border-soft);
    border-radius: 8px;
    background: #fff;
}
#yd-dashboard-root .yd-visibility-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 51px;
    margin: 4px 0;
    padding: 8px 12px;
    border: 0;
    border-radius: 8px;
    background: #f1f3f5;
}
#yd-dashboard-root .yd-visibility-row:last-child { border-bottom: 0; }
#yd-dashboard-root .yd-visibility-row-main {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}
#yd-dashboard-root .yd-visibility-row-main strong {
    overflow: hidden;
    color: var(--ink);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
}
#yd-dashboard-root .yd-visibility-row-main small {
    color: var(--muted);
    font-size: 12px;
}
#yd-dashboard-root .yd-visibility-row-control {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    flex: 0 0 auto;
}
#yd-dashboard-root .yd-visibility-switch.is-loading { cursor: wait; }
#yd-dashboard-root .yd-visibility-switch:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 3px;
}
#yd-dashboard-root .yd-accordion-item > summary::after,
#yd-dashboard-root .yd-tool-accordion-item > summary::after,
#yd-dashboard-root .yd-visibility-accordion-item > summary::after {
    transition: transform .32s cubic-bezier(.22, .8, .2, 1), border-color .32s ease;
}
@media (max-width: 620px) {
    #yd-dashboard-root .yd-visibility-modes { display: flex; width: 100%; }
    #yd-dashboard-root .yd-visibility-mode-card { flex: 1; min-width: 0; min-height: 36px; padding: 8px 12px; }
    #yd-dashboard-root .yd-visibility-row { align-items: flex-start; }
    #yd-dashboard-root .yd-visibility-row-control { padding-top: 4px; }
    #yd-dashboard-root .yd-visibility-accordion-meta { flex-wrap: wrap; }
}

#yd-dashboard-root .yd-permission-search-wrap {
    display: flex;
    justify-content: flex-start;
    width: 100%;
    margin: 0 0 12px;
}
#yd-dashboard-root .yd-permission-search {
    box-sizing: border-box;
    width: 50%;
    min-width: 220px;
    max-width: 100%;
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #f8f5f7;
    color: #18181b;
    font-size: 12px;
    transition: border-color .15s, background-color .15s, box-shadow .15s;
}
#yd-dashboard-root .yd-permission-search::placeholder { color: #8b838d; }
#yd-dashboard-root .yd-permission-search:focus {
    border-color: var(--brand);
    outline: none !important;
    box-shadow: 0 0 0 2px rgba(135, 90, 123, .12);
}
#yd-dashboard-root .yd-permission-search-empty {
    margin: 8px 0;
    color: var(--muted);
    font-size: 12px;
    text-align: center;
}
#yd-dashboard-root .yd-permission-row[hidden] { display: none !important; }
#yd-dashboard-root .yd-permission-search-wrap + .yd-permission-search-empty[hidden] { display: none !important; }
#yd-dashboard-root .yd-users-table { overflow: visible; }
#yd-dashboard-root .yd-users-table thead th {
    position: sticky;
    top: 0;
    z-index: 7;
    background: #875a7b !important;
    color: #fff !important;
}
#yd-dashboard-root .yd-permission-columns {
    position: sticky;
    top: 0;
    z-index: 8;
    display: grid;
    grid-template-columns: minmax(180px, 1fr) repeat(3, minmax(92px, .34fr));
    align-items: center;
    gap: 12px;
    margin: 0 0 12px;
    padding: 8px;
    border: 1px solid #68465f;
    border-radius: 12px;
    background: #875a7b;
    box-shadow: 0 3px 8px rgba(30, 20, 35, .12);
}
#yd-dashboard-root .yd-permission-columns > span {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 0;
    min-height: 38px;
    color: #fff;
    font-size: 12px;
    font-weight: 800 !important;
    text-align: center;
    white-space: nowrap;
}
#yd-dashboard-root .yd-permission-controls { display: contents; }
#yd-dashboard-root .yd-permission-columns .yd-permission-bulk { width: 38px; height: 21px; }
#yd-dashboard-root .yd-permission-row {
    display: grid;
    grid-template-columns: minmax(180px, 1fr) repeat(3, minmax(92px, .34fr));
    align-items: center;
    gap: 12px;
    margin: 0 0 12px;
    padding: 8px 8px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #f1f3f5;
}
#yd-dashboard-root .yd-permission-row:last-child { margin-bottom: 0; }
#yd-dashboard-root .yd-permission-row.is-pending { border-color: #ead7a9; background: #fffcf5; }
#yd-dashboard-root .yd-permission-tool { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
#yd-dashboard-root .yd-permission-tool strong { display: flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; color: var(--ink); font-size: 12px; }
#yd-dashboard-root .yd-visibility-row-main strong { display: flex; align-items: center; gap: 8px; min-width: 0; }
#yd-dashboard-root .yd-permission-tool strong > span:last-child, #yd-dashboard-root .yd-visibility-row-main strong > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#yd-dashboard-root .yd-permission-tool > span { color: var(--muted); font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important; font-size: 12px; }
#yd-dashboard-root .yd-permission-control { display: flex; align-items: center; justify-content: center; min-width: 0; min-height: 28px; }
#yd-dashboard-root .yd-permission-status-dot { display: inline-block; width: 5px; height: 5px; flex: 0 0 5px; border-radius: 50%; background: #d04452; box-shadow: 0 0 0 2px #d044521a; }
#yd-dashboard-root .yd-permission-status-dot.on { background: #24945f; box-shadow: 0 0 0 2px #24945f1a; }

#yd-dashboard-root .yd-tool-accordion-main { display: flex; align-items: center; gap: 12px; min-width: 0; }
#yd-dashboard-root .yd-accordion-index {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex: 0 0 28px;
    border: 1px solid var(--brand);
    border-radius: 8px;
    background: var(--brand);
    color: #fff;
    font-size: 12px;
    font-weight: 700 !important;
}
#yd-dashboard-root .yd-tool-accordion-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
#yd-dashboard-root .yd-tool-accordion-copy strong { display: inline-flex; align-items: center; gap: 8px; overflow: hidden; color: var(--ink); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
#yd-dashboard-root .yd-tool-inline-icon { display: grid !important; place-items: center !important; width: 22px !important; height: 22px !important; flex: 0 0 22px !important; border: 1px solid #eadfe8 !important; border-radius: 8px !important; background: #f4eff2 !important; color: #875a7b !important; overflow: visible !important; }
#yd-dashboard-root .yd-tool-inline-icon svg { display: block !important; width: 15px !important; height: 15px !important; max-width: none !important; max-height: none !important; stroke: currentColor !important; }
#yd-dashboard-root .yd-tool-inline-icon > i.fa-solid { display: inline-block !important; width: 15px !important; height: 15px !important; font-family: "YD Material Symbols" !important; font-weight: 400 !important; font-size: 15px !important; font-style: normal !important; line-height: 1 !important; }
#yd-dashboard-root .yd-tool-inline-icon > i.fa-solid.fa-cubes::before { content: "inventory_2"; }
#yd-dashboard-root .yd-tool-inline-icon > i.fa-solid.fa-cart-shopping::before { content: "shopping_cart"; }
#yd-dashboard-root .yd-tool-accordion-copy small { color: var(--muted); font-size: 12px; }
#yd-dashboard-root .yd-tool-accordion-actions { display: flex; align-items: center; gap: 12px; flex: 0 0 auto; }
#yd-dashboard-root .yd-tool-settings-placeholder {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 34px;
    padding: 8px 8px;
    border: 1px dashed var(--border);
    border-radius: 8px;
    background: #fff;
}
#yd-dashboard-root .yd-settings-placeholder-icon {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #f7f2f7;
    color: var(--brand);
    font-size: 12px;
}
#yd-dashboard-root .yd-tool-settings-placeholder > span:last-child { display: flex; flex-direction: column; gap: 1px; }
#yd-dashboard-root .yd-tool-settings-placeholder strong { color: var(--text); font-size: 12px; }
#yd-dashboard-root .yd-tool-settings-placeholder small { color: var(--muted); font-size: 12px; }
#yd-dashboard-root .yd-ordered-presets { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
#yd-dashboard-root .yd-ordered-presets-head { display: flex; flex-direction: column; gap: 4px; }
#yd-dashboard-root .yd-ordered-presets-head strong { color: var(--text); font-size: 14px; font-weight: 600; }
#yd-dashboard-root .yd-ordered-presets-head small { color: var(--muted); font-size: 12px; }
#yd-dashboard-root .yd-ordered-preset-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
#yd-dashboard-root .yd-ordered-preset-tab { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 0; height: 40px; margin: 0; padding: 0 16px; border: 1px solid var(--brand); border-radius: 20px; background: #fff; color: var(--brand-dark); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; box-shadow: none; }
#yd-dashboard-root .yd-ordered-preset-tab span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#yd-dashboard-root .yd-ordered-preset-tab small { flex: 0 0 auto; min-width: 20px; padding: 0 4px; border-radius: 8px; background: #eee7ed; color: var(--brand-dark); font-size: 12px; font-weight: 600; line-height: 20px; text-align: center; }
#yd-dashboard-root .yd-ordered-preset-tab:hover { background: #f8f5f7; }
#yd-dashboard-root .yd-ordered-preset-tab.is-selected { border-color: var(--brand); background: var(--brand); color: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .18); }
#yd-dashboard-root .yd-ordered-preset-tab.is-selected small { background: rgba(255, 255, 255, .2); color: #fff; }
#yd-dashboard-root .yd-ordered-preset-tab:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
#yd-dashboard-root .yd-ordered-preset-panel { display: flex; flex-direction: column; gap: 12px; padding: 12px; border: 1px solid var(--border); border-radius: 12px; background: #fff; }
#yd-dashboard-root .yd-ordered-preset-panel .yd-field { max-width: 320px; }
#yd-dashboard-root .yd-ordered-preset-stages { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 4px 16px; min-width: 0; margin: 0; padding: 0; border: 0; }
#yd-dashboard-root .yd-ordered-preset-stages legend { margin: 0 0 4px; padding: 0; color: var(--text); font-size: 12px; font-weight: 600; }
#yd-dashboard-root .yd-ordered-preset-stage { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 32px; color: var(--text); font-size: 13px; cursor: pointer; }
#yd-dashboard-root .yd-ordered-preset-stage span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#yd-dashboard-root .yd-ordered-preset-stage input { flex: 0 0 16px; width: 16px; height: 16px; margin: 0; accent-color: var(--brand); cursor: pointer; }
#yd-dashboard-root .yd-ordered-preset-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
#yd-dashboard-root .yd-ordered-preset-actions .yd-field-hint { flex: 1 1 auto; color: var(--muted); font-size: 12px; }
#yd-dashboard-root .yd-ordered-preset-actions .yd-field-hint.is-saved { color: #1e6b3a; font-weight: 600; }
/* The dashboard layer forces control radius and small-text colour with !important; presets keep the pill shape. */
html body #yd-dashboard-root .yd-ordered-preset-tab { border-radius: 20px !important; }
html body #yd-dashboard-root .yd-ordered-preset-tab small { border-radius: 8px !important; background: #eee7ed !important; color: var(--brand-dark) !important; font-size: 12px !important; }
html body #yd-dashboard-root .yd-ordered-preset-tab.is-selected small { background: rgba(255, 255, 255, .2) !important; color: #fff !important; }
html body #yd-dashboard-root .yd-ordered-preset-actions .yd-field-hint.is-saved { color: #1e6b3a !important; }
@media (max-width: 600px) {
    #yd-dashboard-root .yd-ordered-preset-tab { padding: 0 8px; }
    #yd-dashboard-root .yd-ordered-preset-tab small { display: none; }
}
#yd-dashboard-root .yd-tool-summary { display: flex; align-items: center; gap: 8px; margin-top: 8px; color: var(--muted); font-size: 12px; }
#yd-dashboard-root .yd-tool-summary span { padding: 3px 8px; border: 1px solid var(--border); border-radius: 999px; background: #fff; }

#yd-dashboard-root .yd-pending-badge {
    display: inline-grid;
    place-items: center;
    width: 18px;
    height: 18px;
    flex: 0 0 18px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--brand);
}
#yd-dashboard-root .yd-pending-badge.yd-pending-failed {
    border-color: #f0d7d9;
    background: #fff1f2;
    color: #b42332;
}
#yd-dashboard-root .yd-inline-loading {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
}
#yd-dashboard-root .yd-control-spinner {
    display: inline-block;
    width: 13px;
    height: 13px;
    flex: 0 0 13px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: yd-control-spin .7s linear infinite;
}
#yd-dashboard-root button[aria-busy="true"]:disabled,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-trigger[aria-busy="true"]:disabled {
    opacity: .9;
    cursor: wait;
}
#yd-dashboard-root button.yd-button-loading { position: relative; }
#yd-dashboard-root button.yd-button-loading > * { visibility: hidden !important; }
#yd-dashboard-root button.yd-button-loading::after {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    width: 13px;
    height: 13px;
    margin: -8px 0 0 -8px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: yd-control-spin .7s linear infinite;
}
#yd-dashboard-root .yd-switch.is-loading .yd-switch-knob {
    opacity: 0;
}
#yd-dashboard-root .yd-switch.is-loading::after {
    content: "";
    position: absolute;
    top: 5px;
    left: 13px;
    width: 12px;
    height: 12px;
    border: 2px solid #fff;
    border-right-color: transparent;
    border-radius: 50%;
    animation: yd-control-spin .7s linear infinite;
}
@keyframes yd-control-spin {
    to { transform: rotate(360deg); }
}
#yd-dashboard-root .yd-pending-row, #yd-dashboard-root .yd-pending-row td { background: #fffcf5 !important; }

#yd-dashboard-root .yd-network-table td { white-space: normal; }
#yd-dashboard-root .yd-network-activity { display: flex; flex-direction: column; gap: 2px; min-width: 180px; }
#yd-dashboard-root .yd-network-activity strong { color: var(--ink); font-size: 12px; }
#yd-dashboard-root .yd-network-activity small { color: var(--muted); font-size: 12px; }
#yd-dashboard-root .yd-network-pagination {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin: 12px 2px 2px;
}
#yd-dashboard-root .yd-pagination { display: flex; justify-content: center; width: 100%; margin: 0 auto; }
#yd-dashboard-root .yd-pagination-content { display: flex; align-items: center; gap: 2px; margin: 0; padding: 0; list-style: none; }
#yd-dashboard-root .yd-pagination-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 32px;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 1px solid #e6dbe3;
    border-radius: 8px;
    background: var(--brand-soft);
    color: var(--brand-dark);
    font-size: 12px;
    font-weight: 600 !important;
    text-decoration: none;
    cursor: pointer;
    transition: all .12s;
}
#yd-dashboard-root .yd-pagination-link:not(.active):hover:not(.disabled),
#yd-dashboard-root .yd-pagination-link:not(.active):focus-visible:not(.disabled) {
    border-color: var(--border);
    background: #e9dfea;
    color: #68465f;
}
#yd-dashboard-root .yd-pagination-link.active { border-color: var(--brand) !important; background: var(--brand) !important; color: #fff !important; font-weight: 700 !important; }
#yd-dashboard-root .yd-pagination-link.disabled { opacity: .38; pointer-events: none; cursor: not-allowed; }

:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select {
    position: relative;
    display: inline-flex;
    width: 100%;
    min-width: 0;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger {
    appearance: none !important;
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 8px !important;
    width: 100% !important;
    height: 34px !important;
    min-height: 34px !important;
    max-height: 34px !important;
    margin: 0 !important;
    padding: 0 12px !important;
    border: 1px solid var(--brand) !important;
    border-radius: 8px !important;
    background: var(--brand) !important;
    color: #fff !important;
    font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important;
    font-size: 12px !important;
    font-weight: 600 !important;
    line-height: 1 !important;
    letter-spacing: normal !important;
    text-align: left !important;
    text-transform: none !important;
    white-space: nowrap !important;
    outline: none !important;
    box-shadow: none !important;
    user-select: none !important;
    cursor: pointer !important;
    transition: border-color .15s ease, background-color .15s ease, box-shadow .15s ease, color .15s ease, transform .15s ease !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger:hover:not(:disabled),
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger:hover:not(:disabled),
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select[data-open="true"] > .ui-select-trigger {
    border-color: var(--brand-dark) !important;
    background: var(--brand-dark) !important;
    color: #fff !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger:focus-visible,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger:focus-visible {
    border-color: var(--brand-dark) !important;
    background: var(--brand-dark) !important;
    color: #fff !important;
    outline: none !important;
    box-shadow: 0 0 0 3px var(--brand-ring) !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger:disabled,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger:disabled {
    opacity: .5 !important;
    cursor: not-allowed !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger > .ui-select-value,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger > .yd-dropdown-value,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger > .ui-select-value[data-placeholder="true"] {
    display: block !important;
    flex: 1 1 auto !important;
    min-width: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
    background: transparent !important;
    color: #fff !important;
    font-family: inherit !important;
    font-size: 12px !important;
    font-weight: 600 !important;
    line-height: 1.2 !important;
    text-align: left !important;
    text-overflow: ellipsis !important;
    white-space: nowrap !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger > .ui-select-chevron,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger > .ui-select-chevron {
    display: block !important;
    width: 14px !important;
    height: 14px !important;
    min-width: 14px !important;
    min-height: 14px !important;
    flex: 0 0 14px !important;
    margin: 0 0 0 8px !important;
    padding: 0 !important;
    color: #fff !important;
    stroke: currentColor !important;
    opacity: 1 !important;
    visibility: visible !important;
    pointer-events: none !important;
    transform: rotate(0deg);
    transition: transform .15s ease !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select[data-open="true"] > .ui-select-trigger > .ui-select-chevron,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select[data-open="true"] > .yd-dropdown-trigger > .ui-select-chevron { transform: rotate(180deg) !important; }

:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-menu,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 2147483647;
    display: none;
    width: 100%;
    min-width: max(100%, 144px);
    max-width: min(360px, calc(100vw - 24px));
    max-height: min(320px, calc(100vh - 24px));
    overflow-x: hidden;
    overflow-y: auto;
    padding: 0;
    border: 1px solid var(--yd-dropdown-border);
    border-radius: var(--yd-dropdown-radius);
    background: var(--yd-dropdown-surface);
    color: var(--yd-dropdown-text);
    box-shadow: var(--yd-dropdown-shadow);
    box-sizing: border-box;
    font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important;
    transform-origin: top center;
    box-sizing: border-box !important;
    animation: yd-select-dropdown-drop .2s cubic-bezier(.16, 1, .3, 1) both;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select[data-open="true"] .ui-select-menu,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] {
    display: block;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-menu[data-open-direction="up"],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"][data-open-direction="up"] {
    transform-origin: bottom center;
    animation-name: yd-select-dropdown-rise;
}

:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-menu[hidden],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"][hidden] {
    display: none !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-group,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-group {
    display: block;
    width: 100%;
    min-width: 0;
    padding: 12px;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-label,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-label {
    padding: 4px 8px;
    color: #71717a;
    font-size: 12px;
    font-weight: 600 !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-item {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    min-height: 31px;
    padding: 8px 32px 8px 12px;
    border: 0;
    border-radius: var(--yd-dropdown-item-radius);
    background: transparent;
    color: var(--yd-dropdown-text);
    font-size: 12.5px;
    font-weight: 500 !important;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    user-select: none;
    box-sizing: border-box;
    transition: background-color .12s, color .12s;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item:hover,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item:focus-visible,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-option:hover,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-option:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-item:hover,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-item:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-option:hover,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-option:focus-visible {
    background-color: var(--yd-dropdown-hover) !important;
    color: var(--yd-dropdown-hover-text) !important;
    outline: none !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item[data-selected="true"],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-item[data-selected="true"] {
    background: var(--yd-dropdown-selected);
    color: var(--yd-dropdown-selected-text);
    font-weight: 700 !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item[data-selected="true"]::after,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-item[data-selected="true"]::after {
    content: "";
    position: absolute;
    right: 10px;
    top: calc(50% - 5px);
    width: 4px;
    height: 8px;
    border: solid #714b67;
    border-width: 0 2px 2px 0;
    transform: rotate(45deg);
}

:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-menu,
#yd-dashboard-root .yd-profile-menu,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] {
    border: 1px solid var(--border) !important;
    border-radius: 8px !important;
    background: #fff !important;
    color: var(--ink) !important;
    box-shadow: 0 0 16px 2px rgba(0, 0, 0, .12), 0 0 0 1px rgba(135, 90, 123, .08) !important;
    font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important;
    animation: yd-select-dropdown-drop .2s cubic-bezier(.16, 1, .3, 1) both;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-menu[data-open-direction="up"],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"][data-open-direction="up"] {
    animation-name: yd-select-dropdown-rise !important;
}
#yd-dashboard-root .yd-allowed-users-dropdown { display: flex; width: 100%; min-width: 0; }
#yd-dashboard-root .yd-allowed-users-search,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search {
    box-sizing: border-box;
    display: block;
    position: static;
    top: auto;
    z-index: auto;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    height: 30px;
    margin: 0 0 8px;
    align-self: stretch;
    flex: 0 0 100%;
    background-color: #f1f3f5 !important;
    box-shadow: none;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #f8f5f7;
    color: #18181b;
    font-family: 'Nunito Sans', 'Cairo', system-ui, -apple-system, sans-serif !important;
    font-size: 12px;
}
#yd-dashboard-root .yd-allowed-users-search::placeholder,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search::placeholder { color: #8b838d; }
#yd-dashboard-root .yd-allowed-users-search:focus,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search:focus {
    border-color: var(--brand);
    outline: none !important;
    box-shadow: 0 0 0 2px rgba(135, 90, 123, .12);
}
#yd-dashboard-root .yd-allowed-users-option[hidden],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-option[hidden],
#yd-dashboard-root .yd-dropdown-separator[hidden],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-dropdown-separator[hidden] { display: none !important; }
#yd-dashboard-root .yd-allowed-users-search-empty,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search-empty {
    padding: 8px 4px;
    color: #71717a;
    font-size: 12px;
    text-align: center;
}
#yd-dashboard-root .yd-allowed-users-search-empty[hidden],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search-empty[hidden] { display: none !important; }
#yd-dashboard-root .yd-allowed-users-option > span:first-child,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-option > span:first-child {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}
#yd-dashboard-root .yd-allowed-users-option > span:first-child > i,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-option > span:first-child > i {
    width: 14px;
    color: #875a7b;
}
#yd-dashboard-root .yd-allowed-user-copy,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-user-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
}
#yd-dashboard-root .yd-allowed-user-copy small,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-user-copy small {
    color: #71717a;
    font-size: 12px;
}
#yd-dashboard-root .yd-dropdown-separator,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-dropdown-separator {
    height: 1px;
    margin: 4px 2px;
    background: #e9e4eb;
}
#yd-dashboard-root .yd-allowed-users-footer,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-footer {
    display: flex;
    position: static;
    bottom: auto;
    z-index: auto;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 8px;
    padding: 8px 0 0;
    border-top: 1px solid #eee9ef;
    background: #fff;
    box-shadow: none;
}
#yd-dashboard-root .yd-allowed-users-menu,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"].yd-allowed-users-menu {
    overflow: hidden !important;
}
#yd-dashboard-root .yd-allowed-users-list,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-list {
    display: block;
    max-height: min(220px, calc(100vh - 170px));
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-color: #bdaabd #f4eff4;
    scrollbar-width: thin;
}
#yd-dashboard-root .yd-allowed-users-footer button,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-footer button {
    min-height: 28px;
    padding: 0 12px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600 !important;
    cursor: pointer;
}
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-primary {
    border: 1px solid #875a7b;
    background: #875a7b;
    color: #fff;
}
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-secondary {
    border: 1px solid var(--border);
    background: #fff;
    color: #68465f;
}

#yd-dashboard-root .yd-announcement-list {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    width: 55%;
    margin: 0 auto;
}
#yd-dashboard-root article.yd-announcement-card {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 836px;
    min-width: 0;
    margin: 0;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: 12px;
    background: #ffffff !important;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
}
#yd-dashboard-root article.yd-announcement-card.yd-announcement-pending {
    opacity: .62;
    filter: saturate(.72);
    pointer-events: none;
    cursor: wait;
    user-select: none;
}
#yd-dashboard-root article.yd-announcement-card.yd-announcement-pending .yd-announcement-footer {
    visibility: hidden;
}
#yd-dashboard-root .yd-announcement-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
    background: transparent;
}
#yd-dashboard-root .yd-announcement-author-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}
#yd-dashboard-root .yd-announcement-avatar {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    flex: 0 0 26px;
    border-radius: 50%;
    background: var(--brand);
    color: #fff;
    font-size: 12px;
    font-weight: 700 !important;
}
#yd-dashboard-root .yd-announcement-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    min-width: 0;
}
#yd-dashboard-root .yd-announcement-author {
    color: #18181b;
    font-size: 12px;
    font-weight: 700 !important;
}
#yd-dashboard-root .yd-announcement-by {
    color: var(--brand);
    font-weight: 700 !important;
}
#yd-dashboard-root .yd-announcement-date {
    display: flex;
    align-items: center;
    gap: 3px;
    color: #71717a;
    font-size: 12px;
    white-space: nowrap;
}
#yd-dashboard-root .yd-announcement-date .yd-fa-icon { font-size: 12px; flex: 0 0 auto; }
#yd-dashboard-root .yd-announcement-cycle-wrap {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex: 0 0 auto;
}
#yd-dashboard-root .yd-announcement-cycle-box {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 100px;
    min-height: 26px;
    padding: 4px 8px;
    border: 1px solid var(--brand);
    border-radius: 8px;
    background: var(--brand);
    color: #fff;
    font-size: 12px;
    font-weight: 600 !important;
    text-align: center;
    white-space: nowrap;
}
#yd-dashboard-root .yd-announcement-body {
    margin: 0;
    padding: 16px;
    background: transparent;
    color: #18181b;
    font-size: 15px;
    font-weight: 600 !important;
    line-height: 2;
    text-align: right;
    direction: rtl;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}
#yd-dashboard-root .yd-announcement-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 16px 12px;
    border-top: 1px solid var(--border);
    background: transparent;
}
#yd-dashboard-root .yd-announcement-actions { display: flex; align-items: center; gap: 8px; }
#yd-dashboard-root .yd-announcement-footer .yd-icon-btn { width: 30px; height: 30px; }
#yd-dashboard-root .yd-announcement-list[data-role="user"] .yd-announcement-footer { display: none !important; }

#yd-dashboard-root .yd-announcement-form { width: min(620px, 100%); padding: 24px; }
#yd-dashboard-root .yd-announcement-form textarea {
    display: block;
    width: 100%;
    min-height: 180px;
    padding: 12px 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #fff;
    color: var(--ink);
    font-size: 12px;
    resize: vertical;
}
#yd-dashboard-root .yd-announcement-form textarea:focus {
    outline: none !important;
    box-shadow: none !important;
}
#yd-dashboard-root .yd-announcement-form .yd-field { margin-top: 12px; }

@keyframes yd-dropdown-enter {
    from { opacity: 0; transform: translateY(-4px); }
    to { opacity: 1; transform: translateY(0); }
}
@keyframes yd-select-dropdown-drop {
    from { opacity: 0; transform: translateY(-11px) scaleY(.94); }
    72% { opacity: 1; transform: translateY(1px) scaleY(1.005); }
    to { opacity: 1; transform: translateY(0) scaleY(1); }
}
@keyframes yd-select-dropdown-rise {
    from { opacity: 0; transform: translateY(11px) scaleY(.94); }
    72% { opacity: 1; transform: translateY(-1px) scaleY(1.005); }
    to { opacity: 1; transform: translateY(0) scaleY(1); }
}
@keyframes yd-backdrop-enter { from { opacity: 0; } to { opacity: 1; } }
@keyframes yd-modal-enter {
    from { opacity: 0; transform: translateY(7px) scale(.985); }
    to { opacity: 1; transform: translateY(0) scale(1); }
}

@media (max-width: 1120px) {
    #yd-dashboard-root .yd-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    #yd-dashboard-root .yd-announcement-list { width: 82.5%; }
}
@media (max-width: 850px) {
    #yd-dashboard-root .yd-panel-grid, #yd-dashboard-root .yd-info-grid { grid-template-columns: 1fr; }
    #yd-dashboard-root #yd-sidebar { width: 190px; flex-basis: 190px; }
    #yd-dashboard-root .yd-announcement-list { width: 100%; }
}
@media (max-width: 760px) {
    #yd-dashboard-root .yd-permission-search { width: 100%; min-width: 0; }
    #yd-dashboard-root .yd-permission-row, #yd-dashboard-root .yd-permission-columns { grid-template-columns: minmax(110px, 1fr) repeat(3, minmax(54px, .4fr)); gap: 4px; }
    #yd-dashboard-root .yd-permission-columns > span { font-size: 12px; }
    #yd-dashboard-root .yd-permission-columns .yd-permission-bulk { width: 32px; height: 18px; }
    #yd-dashboard-root .yd-permission-controls { justify-content: initial; }
    #yd-dashboard-root .yd-network-pagination { align-items: flex-start; flex-direction: column; }
}
@media (max-width: 620px) {
    #yd-dashboard-root #yd-overlay { padding: 0; }
    #yd-dashboard-root #yd-modal { width: 100%; height: 100%; max-height: none; border: 0; border-radius: 0; }
    #yd-dashboard-root #yd-sidebar { width: 60px; flex-basis: 60px; padding: 12px 8px; }
    #yd-dashboard-root .yd-nav { justify-content: center; padding: 0 8px; font-size: 0; }
    #yd-dashboard-root .yd-nav span:not(.yd-nav-icon), #yd-dashboard-root .yd-nav-label, #yd-dashboard-root .yd-sidebar-bottom { display: none; }
    #yd-dashboard-root .yd-form-grid { grid-template-columns: 1fr; }
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-option:hover,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-option:focus-visible,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item:hover,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-option:hover,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-option:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-item:hover,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-item:focus-visible {
    background-color: #e9dfea !important;
    color: #68465f !important;
    outline: none !important;
}
#yd-dashboard-root input:focus,
#yd-dashboard-root input:focus-visible,
#yd-dashboard-root textarea:focus,
#yd-dashboard-root textarea:focus-visible,
#yd-dashboard-root select:focus,
#yd-dashboard-root select:focus-visible,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-trigger:focus,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-trigger:focus-visible {
    outline: none !important;
    box-shadow: none !important;
}

#yd-dashboard-root input:not([type="hidden"]),
#yd-dashboard-root textarea,
#yd-dashboard-root select,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search {
    border: 1px solid var(--border) !important;
    border-radius: 8px !important;
    background: #fff !important;
    color: #18181b !important;
    font: inherit !important;
    box-shadow: none !important;
    outline: none !important;
    transition: border-color .16s ease, background-color .16s ease, box-shadow .16s ease !important;
    accent-color: #875a7b;
}
#yd-dashboard-root input:not([type="hidden"]),
#yd-dashboard-root select,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search {
    min-height: 36px;
    padding: 0 12px !important;
}
#yd-dashboard-root textarea {
    padding: 12px 12px !important;
}
#yd-dashboard-root input:not([type="hidden"]):hover:not(:disabled),
#yd-dashboard-root textarea:hover:not(:disabled),
#yd-dashboard-root select:hover:not(:disabled),
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search:hover {
    border-color: #b28aa8 !important;
    background-color: #fcf9fc !important;
}
#yd-dashboard-root input:not([type="hidden"]):focus,
#yd-dashboard-root input:not([type="hidden"]):focus-visible,
#yd-dashboard-root textarea:focus,
#yd-dashboard-root textarea:focus-visible,
#yd-dashboard-root select:focus,
#yd-dashboard-root select:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search:focus {
    border-color: #875a7b !important;
    background-color: #fff !important;
    box-shadow: 0 0 0 3px rgba(135, 90, 123, .16) !important;
    outline: none !important;
}
#yd-dashboard-root input:not([type="hidden"])::placeholder,
#yd-dashboard-root textarea::placeholder,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search::placeholder {
    color: #96909a !important;
    opacity: 1;
}
#yd-dashboard-root input:not([type="hidden"]):disabled,
#yd-dashboard-root textarea:disabled,
#yd-dashboard-root select:disabled,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search:disabled {
    background: #f3f1f4 !important;
    color: #96909a !important;
    cursor: not-allowed;
}
#yd-dashboard-root .yd-permission-search-wrap { justify-content: flex-start; }
#yd-dashboard-root .yd-allowed-users-option[data-selected="true"]::after,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-option[data-selected="true"]::after {
    content: none !important;
    display: none !important;
}

#yd-dashboard-root table {
    background: #f1f3f5;
    border-collapse: separate;
    border-spacing: 0 10px;
}
#yd-dashboard-root thead th {
    border: 0;
    background: var(--brand) !important;
    color: #fff !important;
}
#yd-dashboard-root thead th:first-child {
    border-top-left-radius: 12px;
    border-bottom-left-radius: 12px;
}
#yd-dashboard-root thead th:last-child {
    border-top-right-radius: 12px;
    border-bottom-right-radius: 12px;
}
#yd-dashboard-root tbody td,
#yd-dashboard-root tbody th {
    border: 0;
    background: #fff !important;
}
#yd-dashboard-root tbody tr:nth-child(even) td,
#yd-dashboard-root tbody tr:nth-child(even) th {
    background: #fff !important;
}
#yd-dashboard-root tbody tr:hover td,
#yd-dashboard-root tbody tr:hover th {
    background: #faf8fb !important;
}
#yd-dashboard-root tbody td:first-child,
#yd-dashboard-root tbody th:first-child {
    border-top-left-radius: 12px;
    border-bottom-left-radius: 12px;
}
#yd-dashboard-root tbody td:last-child,
#yd-dashboard-root tbody th:last-child {
    border-top-right-radius: 12px;
    border-bottom-right-radius: 12px;
}

#yd-dashboard-root .yd-pill.yd-role-super-admin {
    border-color: #bfdbfe !important;
    background: #dbeafe !important;
    color: #1d4ed8 !important;
}
#yd-dashboard-root .yd-pill.yd-role-admin {
    border-color: #d8c8d5 !important;
    background: #eee7ed !important;
    color: #68465f !important;
}
#yd-dashboard-root .yd-pill.yd-role-user {
    border-color: #bbf7d0 !important;
    background: #dcfce7 !important;
    color: #15803d !important;
}
#yd-dashboard-root .yd-role-label {
    display: inline-block;
    padding: 1px 4px;
    border: 1px solid transparent;
    border-radius: 4px;
    font-size: inherit;
    font-weight: 700 !important;
}
#yd-dashboard-root .yd-role-label.yd-role-super-admin { border-color: #bfdbfe !important; background: #dbeafe !important; color: #1d4ed8 !important; }
#yd-dashboard-root .yd-role-label.yd-role-admin { border-color: #d8c8d5 !important; background: #eee7ed !important; color: #68465f !important; }
#yd-dashboard-root .yd-role-label.yd-role-user { border-color: #bbf7d0 !important; background: #dcfce7 !important; color: #15803d !important; }

#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]),
#yd-dashboard-root select {
    max-width: 340px;
    color: #18181b !important;
    box-shadow: none !important;
    outline: none !important;
}
#yd-dashboard-root .yd-allowed-users-menu .yd-allowed-users-search,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .ui-select-group > .yd-allowed-users-search {
    display: block !important;
    width: 100% !important;
    min-width: 100% !important;
    max-width: none !important;
    flex: none !important;
}
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus,
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus-visible,
#yd-dashboard-root textarea:focus,
#yd-dashboard-root textarea:focus-visible,
#yd-dashboard-root select:focus,
#yd-dashboard-root select:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] .yd-allowed-users-search:focus {
    border: 1px solid #017e84 !important;
    color: #18181b !important;
    box-shadow: 0 0 0 3px rgba(1, 126, 132, .32) !important;
    outline: none !important;
}

#yd-dashboard-root,
#yd-dashboard-root *,
body > .yd-modal-backdrop,
body > .yd-modal-backdrop *,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"],
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] * {
    scrollbar-color: #875a7b #f4eff4 !important;
    scrollbar-width: thin !important;
}
#yd-dashboard-root::-webkit-scrollbar,
#yd-dashboard-root *::-webkit-scrollbar,
body > .yd-modal-backdrop::-webkit-scrollbar,
body > .yd-modal-backdrop *::-webkit-scrollbar,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"]::-webkit-scrollbar,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] *::-webkit-scrollbar {
    width: 8px !important;
    height: 8px !important;
}
#yd-dashboard-root::-webkit-scrollbar-track,
#yd-dashboard-root *::-webkit-scrollbar-track,
body > .yd-modal-backdrop::-webkit-scrollbar-track,
body > .yd-modal-backdrop *::-webkit-scrollbar-track,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"]::-webkit-scrollbar-track,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] *::-webkit-scrollbar-track {
    border-radius: 8px !important;
    background: #f4eff4 !important;
}
#yd-dashboard-root::-webkit-scrollbar-thumb,
#yd-dashboard-root *::-webkit-scrollbar-thumb,
body > .yd-modal-backdrop::-webkit-scrollbar-thumb,
body > .yd-modal-backdrop *::-webkit-scrollbar-thumb,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"]::-webkit-scrollbar-thumb,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] *::-webkit-scrollbar-thumb,
#yd-dashboard-root::-webkit-scrollbar-thumb:hover,
#yd-dashboard-root *::-webkit-scrollbar-thumb:hover,
body > .yd-modal-backdrop::-webkit-scrollbar-thumb:hover,
body > .yd-modal-backdrop *::-webkit-scrollbar-thumb:hover,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"]::-webkit-scrollbar-thumb:hover,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] *::-webkit-scrollbar-thumb:hover {
    border: 2px solid #f4eff4 !important;
    border-radius: 8px !important;
    background: #875a7b !important;
}
#yd-dashboard-root::-webkit-scrollbar-corner,
#yd-dashboard-root *::-webkit-scrollbar-corner,
body > .yd-modal-backdrop::-webkit-scrollbar-corner,
body > .yd-modal-backdrop *::-webkit-scrollbar-corner,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"]::-webkit-scrollbar-corner,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] *::-webkit-scrollbar-corner {
    background: #f4eff4 !important;
}

#yd-dashboard-root button,
#yd-dashboard-root a,
#yd-dashboard-root summary,
#yd-dashboard-root input,
#yd-dashboard-root select,
#yd-dashboard-root textarea {
    transition-property: color, background-color, border-color, box-shadow, transform, opacity, filter;
    transition-duration: .22s;
    transition-timing-function: cubic-bezier(.2, .8, .2, 1);
}
#yd-dashboard-root .yd-card,
#yd-dashboard-root .yd-kpi-card,
#yd-dashboard-root .yd-pill,
#yd-dashboard-root .yd-id-badge,
#yd-dashboard-root .yd-role-label,
#yd-dashboard-root .yd-title-icon,
#yd-dashboard-root .yd-kpi-icon,
#yd-dashboard-root .yd-accordion-index,
#yd-dashboard-root .yd-visibility-row,
#yd-dashboard-root .yd-visibility-accordion-item,
#yd-dashboard-root .yd-announcement-card,
#yd-dashboard-root .yd-announcement-avatar,
#yd-dashboard-root .yd-brand-logo,
#yd-dashboard-root .yd-gb-avatar {
    transition-property: color, background-color, border-color, box-shadow, transform, opacity, filter;
    transition-duration: .24s;
    transition-timing-function: cubic-bezier(.2, .8, .2, 1);
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item::after {
    transition: border-color .2s ease, transform .2s ease, opacity .2s ease;
}
@media (max-width: 620px) {
    #yd-dashboard-root .yd-visibility-bulk { gap: 4px; }
    #yd-dashboard-root .yd-visibility-bulk-label { font-size: 12px; }
}
#yd-dashboard-root button,
#yd-dashboard-root button:focus,
#yd-dashboard-root button:focus-visible,
#yd-dashboard-root button:active,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] button,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] button:focus,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] button:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] button:active {
    outline: none !important;
}
@media (prefers-reduced-motion: reduce) {
    #yd-dashboard-root *,
    body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] * {
        animation-duration: .01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: .01ms !important;
        scroll-behavior: auto !important;
    }
}
#yd-dashboard-root .yd-tool-accordion-item[data-portal-account] .yd-tool-accordion-copy strong { color: #000 !important; font-size: 14px !important; font-weight: 700 !important; }
#yd-dashboard-root .yd-portal-account-fields { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding: 0 8px 8px; }
#yd-dashboard-root .yd-portal-account-field { flex: 0 0 50%; min-width: 0; width: 50%; max-width: 50%; }
#yd-dashboard-root .yd-portal-account-value { display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 3px 8px 3px 12px; border: 1px solid var(--border); border-radius: 8px; background: #f1f3f5; }
#yd-dashboard-root .yd-portal-account-value > span { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--ink); font-size: 13px; }
#yd-dashboard-root .yd-portal-copy { display: inline-flex; flex: 0 0 32px; align-items: center; justify-content: center; width: 32px; height: 32px; border: 0; border-radius: 8px; background: #fff !important; color: var(--brand-dark); cursor: pointer; }
#yd-dashboard-root .yd-portal-copy:hover,
#yd-dashboard-root .yd-portal-copy:focus,
#yd-dashboard-root .yd-portal-copy:focus-visible,
#yd-dashboard-root .yd-portal-copy:active { background: #fff !important; }
#yd-dashboard-root .yd-portal-copy i { display: inline-block; }
#yd-dashboard-root .yd-portal-copy.is-copied { color: var(--success); }

#yd-dashboard-root .yd-dashboard-confirm-details { display: grid; gap: 8px; margin: 16px 0 4px; padding: 12px 16px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-soft, #f8f5f7); list-style: none; }
#yd-dashboard-root .yd-dashboard-confirm-details li { display: flex; justify-content: space-between; gap: 16px; color: var(--muted); font-size: 12px; }
#yd-dashboard-root .yd-dashboard-confirm-details strong { color: var(--ink); font-variant-numeric: tabular-nums; }
#yd-dashboard-root .yd-dashboard-confirm-modal .yd-confirm-danger { background: #b42318; border-color: #b42318; }
#yd-dashboard-root .yd-portal-admin-tools { display: flex; flex-wrap: wrap; align-items: end; justify-content: space-between; gap: 12px; margin: 0 0 20px; padding: 16px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface, #fff); }
#yd-dashboard-root .yd-portal-target-field { flex: 1 1 260px; max-width: 420px; margin: 0; }
#yd-dashboard-root .yd-portal-target-field .yd-input { width: 100%; min-height: 40px; }
#yd-dashboard-root .yd-portal-admin-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
#yd-dashboard-root .yd-portal-admin-actions button { min-height: 38px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 12px; font-weight: 700; cursor: pointer; }
#yd-dashboard-root .yd-portal-admin-actions button:disabled { opacity: .55; cursor: not-allowed; }
#yd-dashboard-root .yd-portal-delete-all { background: #fff5f5; color: #b42318; border-color: #f2c6c3 !important; }
#yd-dashboard-root .yd-portal-refresh { background: #fff; color: var(--brand-dark); }
@media(max-width:700px) { #yd-dashboard-root .yd-portal-admin-tools { align-items: stretch; flex-direction: column; } #yd-dashboard-root .yd-portal-target-field { max-width: none; } #yd-dashboard-root .yd-portal-admin-actions button { flex: 1 1 auto; } }

#yd-dashboard-root .yd-portal-search-wrap { position: relative; width: 100%; margin: 0 0 16px; }
#yd-dashboard-root .yd-portal-search-wrap > i { position: absolute; top: 50%; left: 13px; color: var(--muted); font-size: 13px; transform: translateY(-50%); pointer-events: none; }
#yd-dashboard-root .yd-portal-search-wrap .yd-search { width: 100%; max-width: 100%; min-height: 40px; padding: 8px 12px 8px 36px; border: 1px solid var(--border); border-radius: 8px; background: #fff; color: var(--ink); font-size: 13px; }
#yd-dashboard-root .yd-portal-search-wrap .yd-search:focus { border-color: var(--brand); }
#yd-dashboard-root .yd-portal-search-empty { margin: 8px 0 20px; }
#yd-dashboard-root .yd-portal-section { margin: 0 0 32px; padding: 0 0 28px; border: 0 !important; border-bottom: 1px solid var(--border); border-radius: 0; background: transparent !important; box-shadow: none !important; scroll-margin-top: 24px; }
#yd-dashboard-root .yd-portal-section:last-child { margin-bottom: 0; padding-bottom: 0; border-bottom: 0; }
#yd-dashboard-root .yd-portal-section-heading { display: flex; align-items: center; gap: 12px; margin: 0 0 16px; }
#yd-dashboard-root .yd-portal-section-heading h2 { margin: 0; color: var(--ink); font-size: 15px; line-height: 1.35; font-weight: 800; }
#yd-dashboard-root .yd-portal-section-nav { display: flex; align-items: center; gap: 8px; margin: 0 0 24px; padding: 3px 0 12px; overflow-x: auto; scrollbar-width: thin; }
#yd-dashboard-root .yd-portal-section-link { flex: 0 0 auto; padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: #fff; color: var(--brand-dark); font-size: 12px; font-weight: 700; text-decoration: none; white-space: nowrap; transition: background .18s ease, border-color .18s ease, color .18s ease; }
#yd-dashboard-root .yd-portal-section-link:hover { border-color: var(--brand); background: var(--brand-soft); color: var(--brand-dark); }
#yd-dashboard-root .yd-portal-section .yd-tool-accordion-list { padding-bottom: 0; }

#yd-dashboard-root .yd-portal-section .yd-tool-accordion-item[open] > .yd-tool-accordion-body { margin: 4px 8px 8px; padding: 8px; border-radius: 8px; }
#yd-dashboard-root .yd-portal-section .yd-tool-accordion-item[open] > summary { padding-top: 8px; padding-bottom: 8px; }
#yd-dashboard-root .yd-portal-section .yd-tool-accordion-item > summary { min-height: 44px; }
#yd-dashboard-root .yd-portal-section { scroll-margin-top: 20px; }

#yd-dashboard-root {
    --yd-radius-panel: 9px;
    --yd-radius-control: 6px;
    --yd-radius-small: 5px;
    --yd-radius-element: 8px;
}
#yd-dashboard-root :is(.yd-card,.yd-kpi-card,.yd-announcement-card,.yd-modal,.yd-confirm-modal,.yd-message-modal,.yd-tool-card,.yd-panel,.yd-section,.yd-accordion-item,.yd-tool-accordion-item,.yd-visibility-accordion-item) {
    border-radius: var(--yd-radius-panel) !important;
}
#yd-dashboard-root :is(button,input,select,textarea,.yd-btn,.yd-icon-btn,.yd-tab,.yd-nav-item,.yd-portal-account-value,.yd-portal-copy,.yd-portal-section-link,.yd-search,.yd-filter,.yd-input,.yd-select,.yd-textarea,.yd-action-btn) {
    border-radius: var(--yd-radius-control) !important;
}
#yd-dashboard-root :is(.yd-accordion-body,.yd-tool-accordion-body,.yd-visibility-rows,.yd-popover,.yd-tooltip,.yd-empty,.yd-alert,.yd-notice,.yd-form-group,.yd-field,.yd-table-wrap) {
    border-radius: 8px !important;
}
#yd-dashboard-root :is(.yd-dropdown,.yd-menu) { border-radius: 8px !important; }
#yd-dashboard-root :is(.yd-nav,.yd-nav-icon,.yd-brand-logo,.yd-accordion-index,.yd-pagination-link) {
    border-radius: var(--yd-radius-element) !important;
}
#yd-dashboard-root :is(.yd-pill,.yd-badge,.yd-role-label,.yd-id-badge,.yd-status,.yd-status-badge,[class*="pill"],[class*="badge"],[class*="label"],[class*="status"],[class*="id-badge"]) {
    border-radius: 4px !important;
}
#yd-dashboard-root :is(.yd-gb-avatar,.yd-gb-avatar-lg,.yd-gb-ring-lg,.yd-announcement-avatar,[class*="avatar"],[class*="dot"],[class*="progress"]) {
    border-radius: 50% !important;
}
#yd-dashboard-root .yd-switch {
    box-sizing: border-box !important;
    width: 38px !important;
    min-width: 38px !important;
    height: 22px !important;
    padding: 3px !important;
    border-radius: 999px !important;
}
#yd-dashboard-root .yd-switch .yd-switch-knob {
    box-sizing: border-box !important;
    width: 16px !important;
    min-width: 16px !important;
    height: 16px !important;
    border-radius: 50% !important;
}
#yd-dashboard-root .yd-switch.on .yd-switch-knob { transform: translateX(16px) !important; }

#yd-dashboard-root .yd-accordion-list,
#yd-dashboard-root .yd-tool-accordion-list,
#yd-dashboard-root .yd-visibility-accordion-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 20px;
    overflow: visible;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
}
#yd-dashboard-root details.yd-accordion-item,
#yd-dashboard-root details.yd-tool-accordion-item,
#yd-dashboard-root details.yd-visibility-accordion-item {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 2px 5px #29242e08;
    interpolate-size: allow-keywords;
}
#yd-dashboard-root details.yd-accordion-item > summary,
#yd-dashboard-root details.yd-tool-accordion-item > summary,
#yd-dashboard-root details.yd-visibility-accordion-item > summary {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    box-sizing: border-box;
    min-height: 48px;
    padding: 12px 44px 12px 16px !important;
    background: #fff !important;
    color: var(--ink);
    cursor: pointer;
    list-style: none;
    transition: background-color .22s cubic-bezier(.2, .8, .2, 1), color .22s cubic-bezier(.2, .8, .2, 1), border-color .22s cubic-bezier(.2, .8, .2, 1);
}
#yd-dashboard-root details.yd-accordion-item > summary::-webkit-details-marker,
#yd-dashboard-root details.yd-tool-accordion-item > summary::-webkit-details-marker,
#yd-dashboard-root details.yd-visibility-accordion-item > summary::-webkit-details-marker { display: none; }
#yd-dashboard-root details.yd-accordion-item > summary:hover,
#yd-dashboard-root details.yd-tool-accordion-item > summary:hover,
#yd-dashboard-root details.yd-visibility-accordion-item > summary:hover,
#yd-dashboard-root details.yd-accordion-item[open] > summary,
#yd-dashboard-root details.yd-tool-accordion-item[open] > summary,
#yd-dashboard-root details.yd-visibility-accordion-item[open] > summary { background: #f8f5f7 !important; }
#yd-dashboard-root details.yd-accordion-item > summary::after,
#yd-dashboard-root details.yd-tool-accordion-item > summary::after,
#yd-dashboard-root details.yd-visibility-accordion-item > summary::after {
    position: absolute;
    right: 17px;
    width: 7px;
    height: 7px;
    border-right: 2px solid var(--muted);
    border-bottom: 2px solid var(--muted);
    content: '';
    transform: rotate(45deg);
    transition: transform .22s cubic-bezier(.2, .8, .2, 1), border-color .22s cubic-bezier(.2, .8, .2, 1);
}
#yd-dashboard-root details.yd-accordion-item[open] > summary::after,
#yd-dashboard-root details.yd-tool-accordion-item[open] > summary::after,
#yd-dashboard-root details.yd-visibility-accordion-item[open] > summary::after { border-color: var(--brand); transform: rotate(225deg); }
#yd-dashboard-root details.yd-accordion-item > summary:hover::after,
#yd-dashboard-root details.yd-tool-accordion-item > summary:hover::after,
#yd-dashboard-root details.yd-visibility-accordion-item > summary:hover::after { border-color: var(--brand); }
#yd-dashboard-root .yd-accordion-body,
#yd-dashboard-root .yd-tool-accordion-body,
#yd-dashboard-root .yd-visibility-rows {
    margin: 8px !important;
    padding: 12px !important;
    border-radius: 8px;
    background: #fff;
}
#yd-dashboard-root .yd-accordion-body,
#yd-dashboard-root .yd-tool-accordion-body { border: 0; box-shadow: 0 1px 3px #29242e08; }
@supports selector(details::details-content) {
    #yd-dashboard-root details.yd-accordion-item::details-content,
    #yd-dashboard-root details.yd-tool-accordion-item::details-content,
    #yd-dashboard-root details.yd-visibility-accordion-item::details-content {
        display: block;
        block-size: 0;
        min-block-size: 0;
        overflow: hidden;
        transition: block-size .26s cubic-bezier(.2, .8, .2, 1), content-visibility .26s allow-discrete;
    }
    #yd-dashboard-root details.yd-accordion-item[open]::details-content,
    #yd-dashboard-root details.yd-tool-accordion-item[open]::details-content,
    #yd-dashboard-root details.yd-visibility-accordion-item[open]::details-content { block-size: auto; }
}
@media (prefers-reduced-motion: reduce) {
    #yd-dashboard-root details.yd-accordion-item > summary,
    #yd-dashboard-root details.yd-tool-accordion-item > summary,
    #yd-dashboard-root details.yd-visibility-accordion-item > summary { transition-duration: .01ms !important; }
}


input[type="range"] {
    appearance: none !important;
    -webkit-appearance: none !important;
    display: block !important;
    width: 100% !important;
    min-width: 0 !important;
    height: 22px !important;
    margin: 0 !important;
    padding: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
    accent-color: #875a7b !important;
    cursor: pointer !important;
}
input[type="range"]::-webkit-slider-runnable-track {
    height: 6px !important;
    border: 0 !important;
    border-radius: 999px !important;
    background: #e9dfea !important;
}
input[type="range"]::-moz-range-track {
    height: 6px !important;
    border: 0 !important;
    border-radius: 999px !important;
    background: #e9dfea !important;
}
input[type="range"]::-moz-range-progress {
    height: 6px !important;
    border-radius: 999px !important;
    background: #875a7b !important;
}
input[type="range"]::-webkit-slider-thumb {
    appearance: none !important;
    -webkit-appearance: none !important;
    width: 16px !important;
    height: 16px !important;
    margin-top: -4px !important;
    border: 2px solid #fff !important;
    border-radius: 50% !important;
    background: #875a7b !important;
    box-shadow: 0 1px 4px rgba(0, 0, 0, .24) !important;
    cursor: pointer !important;
    transition: none !important;
}
input[type="range"]::-moz-range-thumb {
    width: 12px !important;
    height: 12px !important;
    border: 2px solid #fff !important;
    border-radius: 50% !important;
    background: #875a7b !important;
    box-shadow: 0 1px 4px rgba(0, 0, 0, .24) !important;
    cursor: pointer !important;
    transition: none !important;
}
input[type="range"]:hover::-webkit-slider-thumb,
input[type="range"]:focus::-webkit-slider-thumb,
input[type="range"]:focus-visible::-webkit-slider-thumb,
input[type="range"]:active::-webkit-slider-thumb {
    background: #875a7b !important;
    box-shadow: 0 1px 4px rgba(0, 0, 0, .24) !important;
    transform: none !important;
}
input[type="range"]:hover::-moz-range-thumb,
input[type="range"]:focus::-moz-range-thumb,
input[type="range"]:focus-visible::-moz-range-thumb,
input[type="range"]:active::-moz-range-thumb {
    background: #875a7b !important;
    box-shadow: 0 1px 4px rgba(0, 0, 0, .24) !important;
    transform: none !important;
}
input[type="range"]:disabled {
    opacity: .45 !important;
    cursor: not-allowed !important;
}
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]),
#yd-dashboard-root textarea,
#yd-dashboard-root select {
    box-sizing: border-box !important;
    border-width: 1px !important;
}
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus,
#yd-dashboard-root textarea:focus,
#yd-dashboard-root select:focus {
    border-width: 1px !important;
}

#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]),
#yd-dashboard-root textarea,
#yd-dashboard-root select,
body > .yd-modal-backdrop input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]),
body > .yd-modal-backdrop textarea,
body > .yd-modal-backdrop select,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] input:not([type="hidden"]) {
    box-sizing: border-box !important;
    border: 1px solid var(--border, #d9d4dc) !important;
}
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):hover,
#yd-dashboard-root textarea:hover,
#yd-dashboard-root select:hover,
body > .yd-modal-backdrop input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):hover,
body > .yd-modal-backdrop textarea:hover,
body > .yd-modal-backdrop select:hover,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] input:not([type="hidden"]):hover {
    border-width: 1px !important;
}
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus,
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus-visible,
#yd-dashboard-root textarea:focus,
#yd-dashboard-root textarea:focus-visible,
#yd-dashboard-root select:focus,
#yd-dashboard-root select:focus-visible,
body > .yd-modal-backdrop input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus,
body > .yd-modal-backdrop input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus-visible,
body > .yd-modal-backdrop textarea:focus,
body > .yd-modal-backdrop textarea:focus-visible,
body > .yd-modal-backdrop select:focus,
body > .yd-modal-backdrop select:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] input:not([type="hidden"]):focus,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] input:not([type="hidden"]):focus-visible {
    border: 1px solid #017e84 !important;
    outline: none !important;
    box-shadow: 0 0 0 3px rgba(1, 126, 132, .32) !important;
}
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]),
#yd-dashboard-root textarea,
body > .yd-modal-backdrop input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]),
body > .yd-modal-backdrop textarea,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] input:not([type="hidden"]) {
    border: 1px solid #8c959f !important;
}
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus,
#yd-dashboard-root input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus-visible,
#yd-dashboard-root textarea:focus,
#yd-dashboard-root textarea:focus-visible,
body > .yd-modal-backdrop input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus,
body > .yd-modal-backdrop input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="button"]):not([type="submit"]):not([type="reset"]):focus-visible,
body > .yd-modal-backdrop textarea:focus,
body > .yd-modal-backdrop textarea:focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] input:not([type="hidden"]):focus,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] input:not([type="hidden"]):focus-visible {
    border: 1px solid #017e84 !important;
}
#yd-dashboard-root select,
body > .yd-modal-backdrop select,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger {
    border: 0 !important;
    outline: none !important;
    box-shadow: none !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger:hover:not(:disabled),
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger:hover:not(:disabled),
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select[data-open="true"] > .ui-select-trigger,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .ui-select-trigger:focus-visible,
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select > .yd-dropdown-trigger:focus-visible {
    border: 0 !important;
    box-shadow: none !important;
}
:is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-menu,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"],
#yd-dashboard-root .yd-dropdown-menu,
#yd-dashboard-root .yd-profile-menu {
    border: 0 !important;
}

`;
        style.textContent += `
#yd-dashboard-root :is(button,a,input,select,textarea,[tabindex]):focus-visible,
body > .yd-modal-backdrop :is(button,a,input,select,textarea,[tabindex]):focus-visible,
body > .ui-select-menu.yd-select-portal-menu[data-portal="true"] :is(button,a,input,select,textarea,[tabindex]):focus-visible {
    outline: 2px solid #875a7b !important;
    outline-offset: 2px !important;
}
`;
        (document.head || document.documentElement).appendChild(style);
    };

    const navItems = () => {
        const access = getRoleAccess();
        const items = [['tools', 'fa-solid fa-toolbox', 'Tools'], ['overview', 'fa-solid fa-chart-pie', 'Overview'], ['announcements', 'fa-solid fa-bullhorn', 'Announcements']];
        if (page.location?.hostname?.toLowerCase() !== 'mini-screens.yodawy.com') items.push(['accounts', 'fa-solid fa-globe', 'Portals']);
        if (access.canManageUsers) items.push(['users', 'fa-solid fa-users', 'Users']);
        if (access.canManageUserPermissions || access.canManageSharedTools) items.push(['permissions', 'fa-solid fa-sliders', 'User Permissions']);
        if (access.canManageVisibility) items.push(['visibility', 'fa-solid fa-eye', 'Visibility']);
        if (access.canViewLogs) items.push(['logs', 'fa-solid fa-clock-rotate-left', 'Logs']);
        if (access.canManageSites) items.push(['sites', 'fa-solid fa-globe', 'Website Access']);
        items.push(['passwords', 'fa-solid fa-key', 'Sites Passwords']);
        items.push(['account', 'fa-solid fa-gear', 'Settings']);
        return items;
    };

    const renderShell = body => {
        const user = context.user || {};
        const name = escapeHTML(formatName(user.name || user.id || 'User'));
        const avatar = escapeHTML(initials(user.name || user.id));
        const menu = navItems().map(([id, icon, label]) => '<button type="button" data-page="' + id + '" class="yd-nav ' + (activePage === id ? 'active' : '') + '"><span class="yd-nav-icon"><i class="yd-fa-icon ' + icon + '"></i></span><span>' + escapeHTML(label) + '</span></button>').join('');
        return '<div id="yd-overlay" class="' + (isOpen ? 'open' : '') + '">' +
                '<div id="yd-modal" role="dialog" aria-modal="true" aria-label="Yodawy Dashboard">' +
                    '<header id="yd-header"><div class="yd-brand"><div class="yd-brand-logo">Y</div><div class="yd-brand-title">YODAWY DASHBOARD</div></div>' +
                        '<div class="yd-header-actions">' +
                            '<div class="yd-profile-wrap"><button id="yd-profile-trigger" class="yd-gb-btn" data-action="profile-toggle" aria-expanded="' + String(profileOpen) + '" type="button" aria-label="Account"><span class="yd-gb-avatar">' + avatar + '</span></button>' +
                                '<div id="yd-profile-menu" class="yd-profile-menu"' + (profileOpen ? '' : ' hidden') + '>' +
                                    '<div class="yd-gb-card"><div class="yd-gb-ring-lg"><div class="yd-gb-avatar-lg">' + avatar + '</div></div><div class="yd-gb-name">' + name + '</div><div class="yd-gb-meta">ID: ' + escapeHTML(user.id || user.userId || context.userId || '—') + '</div><div class="yd-gb-pills">' + renderRolePill(context.userRole) + '<span class="yd-pill green">Connected</span></div></div>' +
                                    '<button class="yd-dropdown-action yd-refresh-action" data-action="refresh-connection" type="button"><span class="yd-action-icon"><i class="yd-fa-icon fa-solid fa-arrow-rotate-right"></i></span><span><b>Refresh</b></span></button>' +
                                    '<button class="yd-dropdown-action yd-logout-action" data-action="logout" type="button"><span class="yd-action-icon"><i class="yd-fa-icon fa-solid fa-right-from-bracket"></i></span><span><b>Sign Out</b></span></button>' +
                                '</div></div><button class="yd-close-btn" data-action="close-dashboard" type="button" title="Close"><i class="yd-fa-icon fa-solid fa-xmark yd-inline-icon"></i></button></div>' +
                    '</header><div id="yd-body"><aside id="yd-sidebar"><div class="yd-nav-label">Workspace</div>' + menu + '<div class="yd-sidebar-bottom">Authenticated Workspace<br>Yodawy Tools Cloud · v1</div></aside><main id="yd-main">' + body + '</main></div>' +
                '</div></div>';
    };

    const statCard = (label, value, icon, colorClass = 'purple') =>
        '<div class="yd-kpi-card"><div class="yd-kpi-icon ' + colorClass + '"><i class="yd-fa-icon ' + icon + '"></i></div><div class="yd-kpi-info"><div class="yd-kpi-label">' + escapeHTML(label) + '</div><div class="yd-kpi-value">' + escapeHTML(value) + '</div></div></div>';

    const renderPagination = (currentPage, totalPages, action) => {
        if (totalPages <= 1) return '';
        const firstPage = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
        const lastPage = Math.min(totalPages, firstPage + 4);
        const link = (label, page, active = false, disabled = false, aria = '') =>
            '<li data-slot="pagination-item"><a data-slot="pagination-link" href="#" role="button" tabindex="' + (disabled ? '-1' : '0') + '" data-action="' + escapeHTML(action) + '" data-page="' + page + '" aria-label="' + escapeHTML(aria || String(label)) + '"' +
            (active ? ' aria-current="page" data-active="true"' : '') +
            (disabled ? ' aria-disabled="true"' : '') +
            ' class="yd-pagination-link' + (active ? ' active' : '') + (disabled ? ' disabled' : '') + '">' + label + '</a></li>';
        let pages = '';
        for (let page = firstPage; page <= lastPage; page++) pages += link(String(page), page, page === currentPage, false, 'Page ' + page);
        return '<nav role="navigation" aria-label="pagination" data-slot="pagination" class="yd-pagination"><ul data-slot="pagination-content" class="yd-pagination-content">' + pages + '</ul></nav>';
    };

    const renderOverview = () => {
        const toolList = getTools();
        const visibleTools = toolList.filter(tool => context.userRole === 'SUPER_ADMIN' || context.visibility?.isVisible?.(tool.id, tool));
        const permittedTools = visibleTools.filter(tool => context.permissions?.canUse?.(context.userId || context.user?.id, tool.id) === true);
        const enabledTools = visibleTools.filter(tool => context.settings?.isEnabled?.(tool.id) === true);
        const user = context.user || {};
        return '<section class="yd-welcome"><div><h1>Overview</h1><p>Your centralized Yodawy tools workspace and account status.</p></div></section>' +
            '<section class="yd-stats">' +
                statCard('Tools', visibleTools.length, 'fa-solid fa-toolbox', 'blue') +
                statCard('Permitted', permittedTools.length, 'fa-solid fa-shield-halved', 'green') +
                statCard('Active (ON)', enabledTools.length, 'fa-solid fa-bolt', 'purple') +
                statCard('Status', 'Connected', 'fa-solid fa-cloud', 'green') +
            '</section>' +
            '<section class="yd-info-grid">' +
                '<div class="yd-card"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-user"></i></span><span>Account</span></div>' +
                    '<div class="yd-clean-row"><span class="yd-clean-label">User ID</span><span class="yd-id-badge">' + escapeHTML(user.id || user.userId || context.userId || '—') + '</span></div>' +
                    '<div class="yd-clean-row"><span class="yd-clean-label">Role</span>' + renderRolePill(context.userRole) + '</div>' +
                    '<div class="yd-clean-row"><span class="yd-clean-label">Account Status</span><span class="yd-pill green">' + escapeHTML(user.status || 'Active') + '</span></div>' +
                '</div>' +
                '<div class="yd-card"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-plug-circle-check"></i></span><span>Connection</span></div>' +
                    '<div class="yd-clean-row"><span class="yd-clean-label">System</span><span class="yd-pill green">Connected to system</span></div>' +
                    '<div class="yd-clean-row"><span class="yd-clean-label">Personal Settings</span><span class="yd-pill ' + (context.settings?.isLoaded?.() ? 'green' : 'red') + '">' + (context.settings?.isLoaded?.() ? 'Connected' : 'Unavailable') + '</span></div>' +
                    '<div class="yd-clean-row"><span class="yd-clean-label">Tools Sync</span><span class="yd-pill ' + (context.tools?.isInitialized?.() ? 'blue' : 'yellow') + '">' + (context.tools?.isInitialized?.() ? 'Ready' : 'Pending') + '</span></div>' +
                    '<div class="yd-clean-row"><span class="yd-clean-label">Current Site</span><span class="yd-pill">' + escapeHTML(location.hostname) + '</span></div>' +
                '</div>' +
            '</section>';
    };

    const loadPortalAccounts = async (force = false) => {
        if (portalAccountsLoading || (portalAccounts && !force)) return;
        portalAccountsLoading = true;
        try {
            const api = context?.api || page.YODAWY_API_ENGINE;
            const response = await api?.getPortalAccounts?.(force);
            if (response?.success !== true) throw new Error(response?.error || 'Portal accounts are unavailable.');
            portalAccounts = Array.isArray(response.accounts) ? response.accounts : [];
            page.YODAWY_PORTAL_ACCOUNTS = portalAccounts;
        } catch {
            portalAccounts = [];
            page.YODAWY_PORTAL_ACCOUNTS = [];
        } finally {
            portalAccountsLoading = false;
            if (context && ['tools', 'accounts'].includes(activePage) && isCurrentUI()) render();
        }
    };

    const currentUserIdForPortals = () => String(context?.userId || context?.user?.id || '').trim().toUpperCase();

    const loadPortalManagementAccounts = async (force = false) => {
        const targetUserId = String(selectedPortalUserId || '').trim().toUpperCase();
        if (!targetUserId || (portalManagementAccountsLoading && !force) || (portalManagementAccounts && !force)) return;
        const token = ++portalManagementRequestToken;
        portalManagementAccountsLoading = true;
        portalManagementAccountsError = '';
        try {
            const api = context?.api || page.YODAWY_API_ENGINE;
            const response = await api?.getPortalAccountsForUser?.(targetUserId);
            if (response?.success !== true) throw new Error(response?.error || 'Portal accounts are unavailable.');
            if (token === portalManagementRequestToken && selectedPortalUserId === targetUserId) portalManagementAccounts = Array.isArray(response.accounts) ? response.accounts : [];
        } catch (error) {
            if (token === portalManagementRequestToken && selectedPortalUserId === targetUserId) {
                portalManagementAccounts = [];
                portalManagementAccountsError = error?.message || 'Unable to load this user portal accounts.';
            }
        } finally {
            if (token === portalManagementRequestToken) {
                portalManagementAccountsLoading = false;
                if (context && activePage === 'accounts' && isCurrentUI()) render();
            }
        }
    };

    const renderAccounts = () => {
        const canManage = context?.userRole === 'SUPER_ADMIN';
        const currentUserId = String(context?.userId || context?.user?.id || '').trim().toUpperCase();
        const users = canManage ? getPortalManagementUsers() : [];
        if (canManage) {
            if (!users.some(user => user.id === selectedPortalUserId)) selectedPortalUserId = users.some(user => user.id === currentUserId) ? currentUserId : String(users[0]?.id || '');
            if (selectedPortalUserId && !portalManagementAccounts && !portalManagementAccountsLoading) loadPortalManagementAccounts();
        } else if (!portalAccounts && !portalAccountsLoading) loadPortalAccounts();
        const accounts = canManage ? (Array.isArray(portalManagementAccounts) ? portalManagementAccounts : []) : (Array.isArray(portalAccounts) ? portalAccounts : []);
        const groups = [
            { title: 'Personal - Linked', icon: 'fa-user-check', type: 'PERSONAL', known: true, empty: 'No personal linked accounts.' },
            { title: 'Non-Personal - Linked', icon: 'fa-building-circle-check', type: 'NON-PERSONAL', known: true, empty: 'No non-personal linked accounts.' },
            { title: 'Personal - Unlinked', icon: 'fa-circle-question', type: 'PERSONAL', known: false, empty: 'No personal unlinked accounts.' },
            { title: 'Non-Personal - Unlinked', icon: 'fa-building', type: 'NON-PERSONAL', known: false, empty: 'No non-personal unlinked accounts.' }
        ];
        const renderAccount = (account, index) => {
            const username = String(account.username || '');
            const fallback = username.includes('_') ? username.slice(username.indexOf('_') + 1).trim() : username;
            const title = String(account.label || '').trim() || fallback || username || 'Unnamed Account';
            const searchText = [account.payer, account.provider, account.label, account.username, account.odooKey].filter(Boolean).join(' ').toLocaleLowerCase();
            return '<details class="yd-tool-accordion-item" data-portal-account="' + escapeHTML(account.id) + '" data-portal-search="' + escapeHTML(searchText) + '">' +
                '<summary><span class="yd-tool-accordion-main"><span class="yd-accordion-index">' + String(index + 1).padStart(2, '0') + '</span><span class="yd-tool-accordion-copy"><strong>' + escapeHTML(title) + '</strong></span></span></summary>' +
                '<div class="yd-tool-accordion-body"><div class="yd-portal-account-fields"><div class="yd-portal-account-field"><div class="yd-portal-account-value"><span>' + escapeHTML(username || '—') + '</span><button type="button" class="yd-portal-copy" data-action="copy-portal-value" data-account="' + escapeHTML(account.id) + '" data-field="username" aria-label="Copy username"><i class="yd-fa-icon fa-solid fa-clone"></i></button></div></div><div class="yd-portal-account-field"><div class="yd-portal-account-value"><span>' + escapeHTML(String(account.password || '')) + '</span><button type="button" class="yd-portal-copy" data-action="copy-portal-value" data-account="' + escapeHTML(account.id) + '" data-field="password" aria-label="Copy password"><i class="yd-fa-icon fa-solid fa-clone"></i></button></div></div></div></div></details>';
        };
        const sectionIds = ['personal-linked', 'company-linked', 'personal-unlinked', 'company-unlinked'];
        const populatedGroups = groups.map((group, index) => ({ ...group, index, items: accounts.filter(account => account.accountType === group.type && Boolean(String(account.odooKey || '').trim()) === group.known) })).filter(group => group.items.length);
        const renderGroup = group => '<section class="yd-portal-section" id="yd-portal-section-' + sectionIds[group.index] + '"><div class="yd-portal-section-heading"><h2><i class="yd-fa-icon fa-solid ' + group.icon + '"></i> ' + group.title + '</h2><span class="yd-pill">' + group.items.length + '</span></div><div class="yd-tool-accordion-list">' + group.items.map(renderAccount).join('') + '</div></section>';
        const sectionLinks = populatedGroups.map(group => '<a class="yd-portal-section-link" href="#yd-portal-section-' + sectionIds[group.index] + '">' + group.title + '</a>').join('');
        const adminTools = canManage
            ? '<section class="yd-portal-admin-tools"><div class="yd-field yd-portal-target-field"><label for="yd-portal-target-user">Manage User</label><select id="yd-portal-target-user" class="yd-input"' + (users.length ? '' : ' disabled') + '>' + users.map(user => '<option value="' + escapeHTML(user.id) + '"' + (user.id === selectedPortalUserId ? ' selected' : '') + '>' + escapeHTML(formatName(user.name) + ' · ' + user.id) + '</option>').join('') + '</select></div><div class="yd-portal-admin-actions"><button type="button" class="yd-primary" data-action="import-portal-accounts"' + (users.length ? '' : ' disabled') + '><i class="yd-fa-icon fa-solid fa-file-import"></i><span>Import JSON</span></button><button type="button" class="yd-portal-delete-all" data-action="delete-all-portal-accounts"' + (users.length ? '' : ' disabled') + '><i class="yd-fa-icon fa-regular fa-trash-can"></i><span>Delete All</span></button><button type="button" class="yd-portal-refresh" data-action="refresh-portal-accounts"><i class="yd-fa-icon fa-solid fa-rotate"></i><span>Refresh</span></button><input id="yd-portal-accounts-import-file" type="file" accept=".json,application/json" hidden></div></section>'
            : '';
        const loading = canManage ? portalManagementAccountsLoading : portalAccountsLoading;
        const error = canManage ? portalManagementAccountsError : '';
        const content = loading
            ? '<div class="yd-tool-settings-placeholder"><span class="yd-control-spinner"></span><strong>Loading portal accounts...</strong></div>'
            : error
                ? '<div class="yd-empty">' + escapeHTML(error) + '</div>'
                : '<div class="yd-portal-search-wrap"><i class="yd-fa-icon fa-solid fa-magnifying-glass"></i><input class="yd-search" id="yd-portal-search" type="search" autocomplete="off" placeholder="Search by payer, username or password" aria-label="Search portal accounts"></div><nav class="yd-portal-section-nav" aria-label="Portal account sections">' + sectionLinks + '</nav><div class="yd-empty yd-portal-search-empty"' + (accounts.length ? ' hidden' : '') + '>No portal accounts found for this user.</div>' + populatedGroups.map(renderGroup).join('');
        return '<section class="yd-welcome"><div><h1>Portals</h1><p>View portal usernames and passwords grouped by account type.</p></div></section>' + adminTools + content;
    };

    const renderSplitAccountSettings = settings => {
        if (!portalAccounts && !portalAccountsLoading) loadPortalAccounts();
        if (portalAccountsLoading || !portalAccounts) return '<div class="yd-tool-settings-placeholder"><span class="yd-settings-placeholder-icon"><span class="yd-control-spinner"></span></span><span><strong>Split Account</strong></span></div>';
        const accounts = portalAccounts.filter(account => account.provider === 'METLIFE');
        const types = [...new Set(accounts.map(account => account.accountType).filter(type => ['PERSONAL', 'ALTERNATIVE'].includes(type)))];
        if (!types.length) return '<div class="yd-tool-settings-placeholder"><span class="yd-settings-placeholder-icon"><i class="yd-fa-icon fa-solid fa-circle-info"></i></span><span><strong>Split Account</strong><small>No MetLife accounts are configured for this user.</small></span></div>';
        const options = [
            ...(types.includes('PERSONAL') ? [{ value: 'PERSONAL', label: 'Personal Account' }] : []),
            ...(types.includes('ALTERNATIVE') ? [{ value: 'ALTERNATIVE', label: 'B.Kamal Account' }] : [])
        ];
        const selected = String(settings.preferences?.metlifeSplitAccount || '');
        const value = options.some(option => option.value === selected) ? selected : '';
        return '<div class="yd-field"><label for="yd-metlife-split-account">MetLife Split Account</label><select id="yd-metlife-split-account" data-action="split-account-preference" class="yd-input" aria-label="MetLife Split Account"><option value="">Choose an account</option>' + options.map(option => '<option value="' + option.value + '"' + (value === option.value ? ' selected' : '') + '>' + option.label + '</option>').join('') + '</select><small class="yd-field-hint">This choice is saved to your personal Dashboard settings.</small></div>';
    };

    const parseOrderedPreset = value => {
        if (typeof value !== 'string' || !value) return { name: '', stages: [] };
        try {
            const data = JSON.parse(value);
            const stages = Array.isArray(data?.stages) ? [...new Set(data.stages.map(Number).filter(id => ORDERED_PRESET_STAGE_IDS.has(id)))] : [];
            return { name: stages.length ? String(data.name || '').trim().slice(0, ORDERED_PRESET_NAME_MAX) : '', stages };
        } catch {
            return { name: '', stages: [] };
        }
    };

    const readOrderedPresets = settings => Array.from({ length: ORDERED_PRESET_COUNT }, (_, index) => parseOrderedPreset(settings?.preferences?.[ORDERED_PRESET_KEY_PREFIX + (index + 1)]));

    const orderedPresetTabLabel = (preset, index) => String(preset?.name || '').trim() || 'Preset ' + (index + 1);

    const renderOrderedPresetSettings = settings => {
        if (!orderedPresetDraft) orderedPresetDraft = readOrderedPresets(settings);
        const tab = Math.min(Math.max(orderedPresetTab, 0), ORDERED_PRESET_COUNT - 1);
        const preset = orderedPresetDraft[tab];
        const selected = new Set(preset.stages);
        const disabled = orderedPresetSaving ? ' disabled' : '';
        const tabs = orderedPresetDraft.map((item, index) => '<button type="button" class="yd-ordered-preset-tab' + (index === tab ? ' is-selected' : '') + '" data-action="ordered-preset-tab" data-index="' + index + '" role="tab" id="yd-ordered-preset-tab-' + index + '" aria-selected="' + String(index === tab) + '" aria-controls="yd-ordered-preset-panel"><span>' + escapeHTML(orderedPresetTabLabel(item, index)) + '</span><small>' + item.stages.length + '</small></button>').join('');
        const stages = ORDERED_PRESET_STAGES.map(([id, name]) => '<label class="yd-ordered-preset-stage"><input type="checkbox" data-ordered-preset-stage="' + id + '"' + (selected.has(id) ? ' checked' : '') + disabled + '><span>' + escapeHTML(name) + '</span></label>').join('');
        return '<div class="yd-ordered-presets">' +
            '<div class="yd-ordered-presets-head"><strong>Stage presets</strong><small>The three buttons in the Start window. Pick the stages for each one, then save.</small></div>' +
            '<div class="yd-ordered-preset-tabs" role="tablist" aria-label="Presets">' + tabs + '</div>' +
            '<div class="yd-ordered-preset-panel" id="yd-ordered-preset-panel" role="tabpanel" aria-labelledby="yd-ordered-preset-tab-' + tab + '">' +
            '<div class="yd-field"><label for="yd-ordered-preset-name">Name</label><input id="yd-ordered-preset-name" class="yd-input" type="text" data-ordered-preset-name maxlength="' + ORDERED_PRESET_NAME_MAX + '" value="' + escapeHTML(preset.name) + '" placeholder="Preset ' + (tab + 1) + '" autocomplete="off"' + disabled + '></div>' +
            '<fieldset class="yd-ordered-preset-stages"' + disabled + '><legend>Stages</legend>' + stages + '</fieldset>' +
            '</div>' +
            '<div class="yd-ordered-preset-actions"><small class="yd-field-hint' + (orderedPresetStatus ? ' is-saved' : '') + '" id="yd-ordered-preset-status" role="status" aria-live="polite">' + escapeHTML(orderedPresetStatus || 'Saved to your personal Dashboard settings.') + '</small>' +
            '<button type="button" class="yd-secondary" data-action="clear-ordered-preset"' + disabled + '>Clear preset</button>' +
            '<button type="button" class="yd-primary" data-action="save-ordered-presets"' + disabled + (orderedPresetSaving ? ' aria-busy="true"' : '') + '>' + (orderedPresetSaving ? 'Saving…' : 'Save presets') + '</button></div>' +
            '</div>';
    };

    const saveOrderedPresets = async () => {
        if (orderedPresetSaving || !orderedPresetDraft || !context?.settings) return;
        const named = orderedPresetDraft.findIndex(preset => preset.name.trim() && !preset.stages.length);
        if (named >= 0) {
            orderedPresetTab = named;
            render();
            showMessageDialog('Preset Not Saved', orderedPresetTabLabel(orderedPresetDraft[named], named) + ' has a name but no stages. Pick at least one stage, or clear the preset.');
            return;
        }
        orderedPresetSaving = true;
        orderedPresetStatus = '';
        render();
        try {
            // Start from the newest settings, so a change made in another tab is kept.
            if (typeof context.settings.load === 'function') await context.settings.load();
            const updated = context.settings.getSettings();
            const preferences = { ...(updated.preferences || {}) };
            orderedPresetDraft.forEach((preset, index) => {
                const key = ORDERED_PRESET_KEY_PREFIX + (index + 1);
                const stages = ORDERED_PRESET_STAGES.map(([id]) => id).filter(id => preset.stages.includes(id));
                if (stages.length) preferences[key] = JSON.stringify({ name: preset.name.trim().slice(0, ORDERED_PRESET_NAME_MAX), stages });
                else delete preferences[key];
            });
            updated.preferences = preferences;
            await context.settings.save(updated);
            orderedPresetDraft = null;
            orderedPresetStatus = 'Presets saved.';
            showNotice('Ordered By Warehouse presets saved.');
        } catch (error) {
            showMessageDialog('Presets Not Saved', error?.message || 'Unable to save your presets.');
        } finally {
            orderedPresetSaving = false;
            render();
        }
    };

    const renderToolSettings = id => {
        if (id === 'TOOL-003') return renderSplitAccountSettings(context.settings?.getSettings?.() || {});
        if (id === 'TOOL-012' && context.settings?.isLoaded?.() !== false) {
            try {
                return renderOrderedPresetSettings(context.settings?.getSettings?.() || {});
            } catch {
                orderedPresetDraft = null;
            }
        }
        return '<div class="yd-tool-settings-placeholder"><span class="yd-settings-placeholder-icon"><i class="yd-fa-icon fa-solid fa-sliders"></i></span><span><strong>User Settings</strong><small>No additional settings are available.</small></span></div>';
    };

    const renderTools = () => {
        const allTools = getTools();
        const isSuperAdmin = context.userRole === 'SUPER_ADMIN';
        const visibleTools = allTools.filter(tool => isSuperAdmin || context.visibility?.isVisible?.(tool.id, tool));
        const userId = context.userId || context.user?.id;
        const permittedCount = isSuperAdmin ? 0 : visibleTools.filter(tool => context.permissions?.canUse?.(userId, tool.id) === true).length;
        const onCount = visibleTools.filter(tool => (isSuperAdmin || context.permissions?.canUse?.(userId, tool.id) === true) && context.settings?.isEnabled?.(tool.id) === true).length;
        const renderTool = tool => {
            const id = String(tool.id || '').trim();
            const allowed = isSuperAdmin || context.permissions?.canUse?.(userId, id) === true;
            const storedEnabled = allowed && context.settings?.isEnabled?.(id) === true;
            const pending = pendingLocalTools.get(id);
            const enabled = pending ? pending.enabled === true : storedEnabled;
            const expanded = expandedTools.has(id) ? ' open' : '';
            const status = '<span class="yd-pill ' + (enabled ? 'green' : 'red') + '">' + (enabled ? 'ON' : 'OFF') + '</span>';
            const iconMarkup = renderToolIcon(tool);
            return '<details class="yd-tool-accordion-item" data-tool-accordion data-tool="' + escapeHTML(id) + '"' + expanded + '>' +
                '<summary><span class="yd-tool-accordion-main">' + iconMarkup + '<span class="yd-tool-accordion-copy"><strong><span>' + escapeHTML(tool.name) + '</span></strong><small>' + escapeHTML(id) + '</small></span></span>' +
                '<span class="yd-tool-accordion-actions">' + status + '<button type="button" class="yd-switch ' + (enabled ? 'on' : '') + (pending ? ' is-loading' : '') + '" data-action="toggle-my-tool" data-tool="' + escapeHTML(id) + '" data-enabled="' + String(enabled) + '" ' + (allowed && !pending ? '' : 'disabled') + ' role="switch" aria-checked="' + String(enabled) + '" aria-label="Toggle ' + escapeHTML(tool.name) + '"><span class="yd-switch-knob"></span></button></span></summary>' +
                '<div class="yd-tool-accordion-body">' + renderToolSettings(id) + '</div></details>';
        };
        const grouped = new Map();
        visibleTools.forEach(tool => {
            const category = String(tool.category || 'OTHER TOOLS').trim().toUpperCase() || 'OTHER TOOLS';
            if (!grouped.has(category)) grouped.set(category, []);
            grouped.get(category).push(tool);
        });
        const categories = [...grouped.entries()].sort(([a], [b]) => a === 'APPROVAL TOOLS' ? -1 : b === 'APPROVAL TOOLS' ? 1 : a.localeCompare(b));
        const items = categories.map(([category, tools]) => '<section class="yd-tool-category-section"><h3 class="yd-tool-category-title">' + escapeHTML(category) + '</h3><div class="yd-tool-accordion-list">' + tools.map(renderTool).join('') + '</div></section>').join('');
        return '<section class="yd-welcome"><div><h1>Tools</h1><p>' + (isSuperAdmin ? 'Manage your personal tools and their availability.' : 'Expand a tool to access its personal settings and control its status.') + '</p></div></section>' +
            '<div class="yd-toolbar"><input class="yd-search" id="yd-tool-search" placeholder="Search tools by name or ID"></div>' +
            '<div class="yd-tool-groups">' + (items || '<div class="yd-card yd-empty">No tools available.</div>') + '</div>' +
            '<div class="yd-tool-summary"><span>' + visibleTools.length + ' Tools</span><span>' + permittedCount + ' Permitted</span><span>' + onCount + ' Enabled</span></div>';
    };
    const editActionIcon = '<i class="yd-fa-icon fa-solid fa-pen-to-square"></i>';
    const deleteActionIcon = '<i class="yd-fa-icon fa-regular fa-trash-can"></i>';
    const viewPasswordActionIcon = '<i class="yd-fa-icon fa-solid fa-eye"></i>';

    const renderUsers = () => {
        const baseUsers = getUsers();
        const pendingAdds = getPendingTransactions().filter(item => String(item.action || '').toUpperCase() === 'ADD_USER' && item.targetName);
        const knownNames = new Set(baseUsers.map(user => String(user.name || '').trim().toLocaleLowerCase()));
        const syntheticUsers = pendingAdds.filter(item => !knownNames.has(String(item.targetName || '').trim().toLocaleLowerCase())).map(item => ({
            id: 'PENDING-' + String(item.sequence || '').trim(),
            name: item.targetName,
            role: item.targetRole || 'USER',
            status: 'Active',
            repository: 'PENDING',
            _pending: true,
            _transaction: item
        }));
        const users = [...baseUsers, ...syntheticUsers];
        const isAdmin = context.userRole === 'ADMIN';
        const currentUserId = String(context.userId || context.user?.id || '').trim().toUpperCase();
        const roleDescription = isAdmin ? 'View all accounts, manage and delete USER accounts, and create USER or ADMIN accounts.' : 'Manage registered accounts and their dashboard roles.';
        const rows = users.map(user => {
            const id = String(user.id || '');
            const isSelf = id.trim().toUpperCase() === currentUserId;
            const pending = user._pending ? user._transaction : getPendingUser(user);
            const pendingAction = String(pending?.action || '').toUpperCase();
            const pendingLabel = pendingAction === 'ADD_USER' ? 'Adding' : pendingAction === 'DELETE_USER' ? 'Deleting' : 'Updating';
            const canDelete = getRoleAccess().canDeleteUsers && !isSelf && !user._pending && (!isAdmin || String(user.role || 'USER').toUpperCase() === 'USER');
            const canEdit = getRoleAccess().canEditUsers && !user._pending && (!isAdmin || String(user.role || '').toUpperCase() === 'USER');
            const editButton = canEdit
                ? '<button type="button" class="yd-icon-btn" data-action="edit-user" data-id="' + escapeHTML(id) + '" title="Edit user" aria-label="Edit user"' + (pending ? ' disabled' : '') + '>' + editActionIcon + '</button>'
                : '';
            const deleteButton = canDelete
                ? '<button type="button" class="yd-icon-btn danger" data-action="delete-user" data-id="' + escapeHTML(id) + '" title="Delete user" aria-label="Delete user"' + (pending ? ' disabled' : '') + '>' + deleteActionIcon + '</button>'
                : '';
            const viewPasswordButton = context.userRole === 'SUPER_ADMIN' && !isSelf && !user._pending
                ? '<button type="button" class="yd-icon-btn" data-action="view-user-password" data-id="' + escapeHTML(id) + '" title="View user password" aria-label="View user password"' + (pending ? ' disabled' : '') + '>' + viewPasswordActionIcon + '</button>'
                : '';
            const status = pending ? renderPendingBadge(pendingLabel) : '<span class="yd-pill ' + (String(user.status).toLowerCase() === 'active' ? 'green' : 'red') + '">' + escapeHTML(user.status) + '</span>';
            const repository = user._pending ? 'QUEUED' : String(user.repository || 'Provisioning').toUpperCase();
            const roleMarkup = isAdmin && String(user.role || '').toUpperCase() === 'SUPER_ADMIN' ? '' : renderRolePill(user.role);
            const ctopiaExtension = String(user.ctopiaExtension || '').trim();
            const ctopiaMarkup = '<div class="yd-ctopia-extension-cell" data-yd-ctopia-extension="' + escapeHTML(ctopiaExtension) + '"><span class="yd-id-badge"' + (ctopiaExtension ? '' : ' data-empty="true"') + '>' + escapeHTML(ctopiaExtension || 'Not set') + '</span></div>';
            return '<tr' + (pending ? ' class="yd-pending-row"' : '') + '><td><strong>' + escapeHTML(formatName(user.name)) + '</strong></td><td><span class="yd-id-badge">' + escapeHTML(user._pending ? 'ASSIGNING ID' : id) + '</span></td><td>' + roleMarkup + '</td><td>' + status + '</td><td>' + ctopiaMarkup + '</td><td><span class="yd-repository-name">' + escapeHTML(repository) + '</span></td><td><div class="yd-user-actions">' + editButton + deleteButton + viewPasswordButton + '</div></td></tr>';
        }).join('');
        return '<section class="yd-welcome"><div><h1>Users Directory</h1><p>' + roleDescription + '</p></div>' + (getRoleAccess().canManageUsers ? '<button class="yd-primary" data-action="add-user"><i class="yd-fa-icon fa-solid fa-plus"></i><span>Add User</span></button>' : '') + '</section>' +
            '<div class="yd-toolbar"><input class="yd-search" id="yd-user-search" placeholder="Search by ID, name, role or repository"><span class="yd-pill">' + users.length + ' users</span></div>' +
            '<div class="yd-table-wrap yd-users-table"><table><thead><tr><th>User</th><th>User ID</th><th>Role</th><th>Status</th><th>Qtopia Ext.</th><th>Personal Repository</th><th>Actions</th></tr></thead><tbody>' +
            (rows || '<tr><td colspan="7" class="yd-empty">No users found.</td></tr>') + '</tbody></table></div>';
    };

    const renderPermissions = () => {
        const allUsers = getUsers();
        const isSuperAdmin = context.userRole === 'SUPER_ADMIN';
        const users = allUsers.filter(user => isSuperAdmin ? ['ADMIN', 'USER'].includes(String(user.role || '').toUpperCase()) : String(user.role || '').toUpperCase() === 'USER');
        const tools = getTools();
        const permissions = getRoleEngine()?.getPermissions?.() || {};
        const items = users.map(user => {
            const userId = String(user.id || '').trim().toUpperCase();
            const userPermissions = permissions[userId] || {};
            const active = String(user.status || '').toLowerCase() === 'active';
            const pendingUser = getPendingUser(user);
            let grantedCount = 0, forcedCount = 0;
            const currentStates = tools.map(tool => {
                const record = userPermissions[tool.id] || {};
                const pending = getPendingPermission(userId, tool.id);
                return {
                    granted: pending?.permissionField === 'granted' && typeof pending.permissionValue === 'boolean' ? pending.permissionValue : record.granted === true,
                    forced: pending?.permissionField === 'forcedState' && typeof pending.permissionValue === 'boolean' ? pending.permissionValue : record.forcedState === true
                };
            });
            const allPermitted = currentStates.length > 0 && currentStates.every(state => state.granted);
            const allForced = currentStates.length > 0 && currentStates.every(state => state.forced);
            const bulkPending = Boolean(pendingUser) || pendingPermissionBulk.has(userId) || tools.some(tool => Boolean(getPendingPermission(userId, tool.id)));
            const bulkDisabled = !active || bulkPending || !tools.length;
            const bulkPermittedControl = '<button type="button" class="yd-switch yd-permission-bulk ' + (allPermitted ? 'on' : '') + '" data-action="toggle-permission" data-bulk="true" data-field="granted" data-value="' + String(allPermitted) + '" data-user="' + escapeHTML(userId) + '" role="switch" aria-checked="' + String(allPermitted) + '" aria-label="Toggle all permitted tools for ' + escapeHTML(user.name || userId) + '"' + (bulkDisabled ? ' disabled' : '') + '><span class="yd-switch-knob"></span></button>';
            const bulkForcedControl = isSuperAdmin ? '<button type="button" class="yd-switch yd-switch-forced yd-permission-bulk ' + (allForced ? 'on' : '') + '" data-action="toggle-permission" data-bulk="true" data-field="forcedState" data-value="' + String(allForced) + '" data-user="' + escapeHTML(userId) + '" role="switch" aria-checked="' + String(allForced) + '" aria-label="Toggle all forced states for ' + escapeHTML(user.name || userId) + '"' + (bulkDisabled ? ' disabled' : '') + '><span class="yd-switch-knob"></span></button>' : '<span class="yd-pill yellow">Super Admin Only</span>';
            const rows = tools.map(tool => {
                const record = userPermissions[tool.id] || {};
                const pending = getPendingPermission(userId, tool.id);
                const granted = pending?.permissionField === 'granted' && typeof pending.permissionValue === 'boolean' ? pending.permissionValue : record.granted === true;
                const forced = pending?.permissionField === 'forcedState' && typeof pending.permissionValue === 'boolean' ? pending.permissionValue : record.forcedState === true;
                if (granted) grantedCount++;
                if (forced) forcedCount++;
                const blocked = !active || Boolean(pending || pendingUser || pendingPermissionBulk.has(userId));
                const permissionDisabled = blocked || (!isSuperAdmin && forced);
                const pendingBadge = '';
                const userSettingsKey = Object.keys(context.userSettings || {}).find(id => String(id).trim().toUpperCase() === userId);
                const userToolSettings = context.userSettings?.[userSettingsKey || userId] || {};
                const resolvedUserToolState = context.settings?.resolveUserToolState?.(context.userSettings, userId, tool.id);
                const userToolState = resolvedUserToolState || userToolSettings[tool.id] || (['TOOL-019', 'TOOL-025'].includes(tool.id) ? 'ENABLED' : 'DISABLED');
                const userEnabled = isSuperAdmin && userToolState === 'ENABLED';
                const userEnabledControl = '<div class="yd-permission-control">' + (isSuperAdmin ? '<span class="yd-permission-status-dot ' + (userEnabled ? 'on' : '') + '" title="' + (userEnabled ? 'User Enabled' : 'User Disabled') + '" aria-label="' + (userEnabled ? 'User Enabled' : 'User Disabled') + '"></span>' : '<span class="yd-permission-status-dot" title="Not available for this role"></span>') + '</div>';
                const permittedControl = '<div class="yd-permission-control">' + (!isSuperAdmin && forced ? '<span class="yd-pill yellow" title="Protected by Forced State">Protected</span>' : '<button type="button" class="yd-switch ' + (granted ? 'on' : '') + (pending?.permissionField === 'granted' || pendingUser ? ' is-loading' : '') + '" data-action="toggle-permission" data-field="granted" data-value="' + String(granted) + '" data-user="' + escapeHTML(userId) + '" data-tool="' + escapeHTML(tool.id) + '" role="switch" aria-checked="' + String(granted) + '" aria-label="Permit ' + escapeHTML(tool.name) + '"' + (permissionDisabled ? ' disabled' : '') + '><span class="yd-switch-knob"></span></button>') + '</div>';
                const forcedControl = isSuperAdmin
                    ? '<div class="yd-permission-control"><button type="button" class="yd-switch yd-switch-forced ' + (forced ? 'on' : '') + (pending?.permissionField === 'forcedState' || pendingUser ? ' is-loading' : '') + '" data-action="toggle-permission" data-field="forcedState" data-value="' + String(forced) + '" data-user="' + escapeHTML(userId) + '" data-tool="' + escapeHTML(tool.id) + '" role="switch" aria-checked="' + String(forced) + '" aria-label="Force state for ' + escapeHTML(tool.name) + '"' + (blocked ? ' disabled' : '') + '><span class="yd-switch-knob"></span></button></div>'
                    : '<div class="yd-permission-control">' + (forced ? '<span class="yd-pill yellow" title="Protected by Forced State">Protected</span>' : '') + '</div>';
                return '<div class="yd-permission-row' + (pending || pendingUser || pendingPermissionBulk.has(userId) ? ' is-pending' : '') + '"><div class="yd-permission-tool"><strong>' + renderToolIcon(tool) + '<span>' + escapeHTML(tool.name) + '</span></strong>' + pendingBadge + '<span>' + escapeHTML(tool.id) + '</span></div><div class="yd-permission-controls">' + userEnabledControl + permittedControl + forcedControl + '</div></div>';
            }).join('');
            const expanded = expandedUsers.has(userId) ? ' open' : '';
            const userBadge = '';
            const toolRows = rows || '<div class="yd-empty">No tools are available.</div>';
            return '<details class="yd-accordion-item" data-user-accordion data-user="' + escapeHTML(userId) + '"' + expanded + '><summary><span class="yd-accordion-user"><strong>' + escapeHTML(formatName(user.name)) + ' ' + userBadge + '</strong><small><span class="yd-id-badge">' + escapeHTML(userId) + '</span>' + renderRolePill(user.role) + '</small></span><span class="yd-accordion-summary-meta"><span class="yd-pill green">' + grantedCount + ' Permitted</span><span class="yd-pill blue">' + forcedCount + ' Forced</span></span></summary><div class="yd-accordion-body"><div class="yd-permission-search-wrap"><input type="search" class="yd-permission-search" placeholder="ACTIVE SEARCH" aria-label="Search tools by name or ID"></div><div class="yd-permission-search-empty" hidden>No matching tools found.</div><div class="yd-permission-columns"><span>Tool</span><span>User Enabled</span><span>Permitted' + bulkPermittedControl + '</span><span>Forced State' + bulkForcedControl + '</span></div>' + toolRows + '</div></details>';
        }).join('');
        const description = isSuperAdmin
            ? 'Manage tool access and Forced State for USER and ADMIN accounts.'
            : 'Permit or revoke tool access for USER accounts. Forced State protections cannot be changed.';
        const badge = isSuperAdmin
            ? '<span class="yd-pill yd-role-pill yd-role-super-admin">SUPER ADMIN CONTROL</span>'
            : '<span class="yd-pill yd-role-pill yd-role-admin">ADMIN CONTROL</span>';
        const empty = users.length ? '' : '<div class="yd-empty">No eligible USER accounts found.</div>';
        return '<section class="yd-welcome"><div><h1>User Permissions</h1><p>' + description + '</p></div>' + badge + '</section><div class="yd-accordion-list">' + (items || empty) + '</div>';
    };

    const filterAllowedUsersMenu = (menu, query) => {
        if (!menu) return;
        const normalized = String(query || '').trim().toLocaleLowerCase();
        const options = [...menu.querySelectorAll('.yd-allowed-users-option[data-action="toggle-allowed-user"]')];
        let visible = 0;
        options.forEach(option => {
            const matches = !normalized || option.textContent.toLocaleLowerCase().includes(normalized);
            option.hidden = !matches;
            if (matches) visible++;
        });
        const separator = menu.querySelector('.yd-dropdown-separator');
        if (separator) separator.hidden = Boolean(normalized) && visible === 0;
        const empty = menu.querySelector('.yd-allowed-users-search-empty');
        if (empty) empty.hidden = !normalized || visible > 0;
    };

    const renderAllowedUsersDropdown = (tool, record, users, pending) => {
        const toolId = String(tool.id);
        const draft = visibilityDraft?.toolId === toolId ? visibilityDraft : {
            toolId,
            allUsers: record.visibility === 'PUBLIC',
            allowedUsers: new Set((record.allowedUsers || []).map(id => String(id).trim().toUpperCase()))
        };
        const allSelected = draft.allUsers;
        const activeUsers = users.filter(user => String(user.status || '').toLowerCase() === 'active');
        const selectedCount = allSelected ? activeUsers.length : draft.allowedUsers.size;
        const label = allSelected ? 'All Users' : selectedCount ? selectedCount + ' Selected' : 'No Users Selected';
        const isOpen = openVisibilityToolId === toolId && !pending;
        const userOptions = users.map(user => {
            const id = String(user.id || '').trim().toUpperCase();
            const active = String(user.status || '').toLowerCase() === 'active';
            const selected = allSelected || draft.allowedUsers.has(id);
            return '<button type="button" class="ui-select-option ui-select-item yd-allowed-users-option' + (selected ? ' selected' : '') + '" data-selected="' + String(selected) + '" data-action="toggle-allowed-user" data-tool="' + escapeHTML(toolId) + '" data-user="' + escapeHTML(id) + '" role="option" aria-selected="' + String(selected) + '"' + (!active || pending ? ' disabled' : '') + '><span><i class="yd-fa-icon fa-regular ' + (selected ? 'fa-square-check' : 'fa-square') + '"></i><span class="yd-allowed-user-copy">' + escapeHTML(formatName(user.name)) + '<small>' + escapeHTML(id) + ' · ' + renderRoleLabel(user.role) + '</small></span></span></button>';
        }).join('');
        const pendingLabel = pending?.action === 'SUBMITTING' ? 'Saving' : 'Pending';
        const footer = pending
            ? '<div class="yd-allowed-users-footer">' + renderPendingBadge(pendingLabel) + '</div>'
            : '<div class="yd-allowed-users-footer"><button type="button" class="yd-secondary" data-action="cancel-allowed-users" data-tool="' + escapeHTML(toolId) + '">Cancel</button><button type="button" class="yd-primary" data-action="save-allowed-users" data-tool="' + escapeHTML(toolId) + '">Apply</button></div>';
        const selectedValues = allSelected ? activeUsers.map(user => String(user.id || '').trim().toUpperCase()) : [...draft.allowedUsers];
        return '<div class="ui-select yd-dropdown yd-select-dropdown yd-allowed-users-dropdown' + (isOpen ? ' open' : '') + (pending ? ' disabled' : '') + '" data-multiple="true" data-open="' + String(isOpen) + '" data-placeholder="Select users" data-value="' + escapeHTML(JSON.stringify(selectedValues)) + '" data-tool="' + escapeHTML(toolId) + '">' +
            '<button type="button" class="ui-select-trigger yd-dropdown-trigger" data-action="toggle-dropdown" aria-haspopup="listbox" aria-expanded="' + String(isOpen) + '"' + (pending ? ' disabled' : '') + '><span class="ui-select-value yd-dropdown-value" data-placeholder="' + String(!selectedCount) + '">' + escapeHTML(label) + '</span>' + (pending ? renderPendingBadge(pendingLabel) : '') + '<i class="ui-select-chevron yd-fa-icon fa-solid fa-chevron-down"></i></button>' +
            '<div class="ui-select-menu ui-select-content yd-dropdown-menu yd-allowed-users-menu" role="listbox" aria-multiselectable="true"' + (isOpen ? '' : ' hidden') + '><div class="ui-select-group"><input type="search" class="yd-allowed-users-search" placeholder="ACTIVE SEARCH" aria-label="Search allowed users"><div class="yd-allowed-users-list">' + (userOptions || '<div class="yd-empty">No users available.</div>') + '<div class="yd-allowed-users-search-empty" hidden>No matching users found.</div></div>' + footer + '</div></div></div>';
    };

    const refreshAllowedUsersDropdown = toolId => {
        const root = document.getElementById(CONFIG.ID);
        const current = [...(root?.querySelectorAll('.yd-allowed-users-dropdown') || [])].find(item => item.dataset.tool === toolId);
        const tool = getTools().find(item => String(item.id) === String(toolId));
        if (!current || !tool) return;
        const pending = getPendingVisibility(toolId);
        const shouldRemainOpen = openVisibilityToolId === toolId && !pending;
        const engine = getRoleEngine();
        const record = optimisticVisibility.get(toolId) || (engine?.getVisibility?.() || {})[toolId] || { visibility: 'PRIVATE', allowedUsers: [] };
        const fresh = document.createElement('div');
        fresh.innerHTML = renderAllowedUsersDropdown(tool, record, getVisibilityUsers(), pending);
        const replacement = fresh.firstElementChild;
        if (!replacement) return;
        const currentTrigger = current.querySelector('.ui-select-trigger');
        const nextValue = replacement.querySelector('.ui-select-value');
        const currentValue = currentTrigger?.querySelector('.ui-select-value');
        const currentMenu = getDropdownMenu(current);
        const nextMenu = replacement.querySelector('.ui-select-menu');
        const currentSearch = currentMenu?.querySelector('.yd-allowed-users-search')?.value || '';
        current.dataset.value = replacement.dataset.value;
        current.dataset.open = String(shouldRemainOpen);
        current.classList.toggle('open', shouldRemainOpen);
        current.classList.toggle('disabled', Boolean(pending));
        currentTrigger?.setAttribute('aria-expanded', String(shouldRemainOpen));
        if (currentTrigger) currentTrigger.disabled = Boolean(pending);
        if (currentValue && nextValue) {
            currentValue.textContent = nextValue.textContent;
            currentValue.dataset.placeholder = nextValue.dataset.placeholder;
        }
        if (currentMenu && nextMenu) {
            currentMenu.innerHTML = nextMenu.innerHTML;
            const searchInput = currentMenu.querySelector('.yd-allowed-users-search');
            if (searchInput) {
                searchInput.value = currentSearch;
                filterAllowedUsersMenu(currentMenu, currentSearch);
            }
            currentMenu.hidden = !shouldRemainOpen;
            if (shouldRemainOpen) {
                if (currentMenu.dataset.portal === 'true') positionDropdownMenu(current);
                else openDropdownMenu(current);
            } else closeDropdownMenu(current);
        }
    };

    const renderVisibility = () => {
        const tools = getTools();
        const engine = getRoleEngine();
        const visibility = { ...(engine?.getVisibility?.() || {}), ...Object.fromEntries(optimisticVisibility) };
        const users = getVisibilityUsers();
        const pendingTools = new Map(tools.map(tool => [String(tool.id), getPendingVisibility(String(tool.id))]));
        const pendingUsers = new Map(users.map(user => [String(user.id || '').trim().toUpperCase(), getPendingUser(user)]));
        const isAllowed = (tool, user) => {
            const record = visibility[String(tool.id)] || { visibility: 'PRIVATE', allowedUsers: [] };
            const userId = String(user.id || '').trim().toUpperCase();
            return record.visibility === 'PUBLIC' || (record.allowedUsers || []).some(id => String(id).trim().toUpperCase() === userId);
        };
        const renderSwitch = (tool, user) => {
            const toolId = String(tool.id);
            const userId = String(user.id || '').trim().toUpperCase();
            const allowed = isAllowed(tool, user);
            const pending = getPendingVisibility(toolId, userId);
            const pendingUser = pendingUsers.get(userId);
            const active = String(user.status || '').toLowerCase() === 'active';
            const disabled = Boolean(pending || pendingUser || !active);
            const loading = Boolean(pending || pendingUser);
            const label = (allowed ? 'Remove access for ' : 'Allow access for ') + formatName(user.name) + ' to ' + tool.name;
            return '<div class="yd-visibility-row-control">' +
                (!active && !loading ? '<span class="yd-pill red">Inactive</span>' : '') +
                '<button type="button" class="yd-switch yd-visibility-switch' + (allowed ? ' on' : '') + (loading ? ' is-loading' : '') + '" data-action="toggle-visibility" data-tool="' + escapeHTML(toolId) + '" data-user="' + escapeHTML(userId) + '" data-enabled="' + String(allowed) + '" role="switch" aria-checked="' + String(allowed) + '" aria-label="' + escapeHTML(label) + '"' + (disabled ? ' disabled' : '') + '><span class="yd-switch-knob"></span></button>' +
                '</div>';
        };
        const renderBulkSwitch = (label, mode, targetId, enabled, disabled, targetName, loading = false) => {
            const actionLabel = (enabled ? 'Disable ' : 'Enable ') + label.toLowerCase() + ' for ' + targetName;
            const targetAttribute = mode === 'ALL_TOOLS' ? 'data-user' : 'data-tool';
            return '<span class="yd-visibility-bulk"><span class="yd-visibility-bulk-label">' + label + '</span><button type="button" class="yd-switch yd-visibility-switch yd-visibility-bulk-switch' + (enabled ? ' on' : '') + (loading ? ' is-loading' : '') + '" data-action="toggle-visibility-bulk" data-mode="' + mode + '" ' + targetAttribute + '="' + escapeHTML(targetId) + '" data-enabled="' + String(enabled) + '" role="switch" aria-checked="' + String(enabled) + '" aria-label="' + escapeHTML(actionLabel) + '"' + (disabled ? ' disabled' : '') + '><span class="yd-switch-knob"></span></button></span>';
        };
        const modeCards = '<div class="yd-visibility-modes" data-active-mode="' + visibilityMode + '" role="tablist" aria-label="Visibility layout">' +
            '<button type="button" class="yd-visibility-mode-card' + (visibilityMode === 'USERS' ? ' active' : '') + '" data-action="visibility-mode" data-mode="USERS" role="tab" aria-selected="' + String(visibilityMode === 'USERS') + '"><span class="yd-visibility-mode-icon"><i class="yd-fa-icon fa-solid fa-users"></i></span><span class="yd-visibility-mode-copy"><strong>USERS</strong></span></button>' +
            '<button type="button" class="yd-visibility-mode-card' + (visibilityMode === 'TOOLS' ? ' active' : '') + '" data-action="visibility-mode" data-mode="TOOLS" role="tab" aria-selected="' + String(visibilityMode === 'TOOLS') + '"><span class="yd-visibility-mode-icon"><i class="yd-fa-icon fa-solid fa-toolbox"></i></span><span class="yd-visibility-mode-copy"><strong>TOOLS</strong></span></button></div>';
        let accordions = '';
        if (visibilityMode === 'USERS') {
            accordions = users.map(user => {
                const userId = String(user.id || '').trim().toUpperCase();
                const allowedCount = tools.filter(tool => isAllowed(tool, user)).length;
                const pendingUser = pendingUsers.get(userId);
                const expanded = visibilityExpandedUsers.has(userId) ? ' open' : '';
                const active = String(user.status || '').toLowerCase() === 'active';
                const pendingTool = tools.some(tool => getPendingVisibility(String(tool.id), userId));
                const allToolsEnabled = tools.length > 0 && allowedCount === tools.length;
                const bulkSwitch = renderBulkSwitch('ALL TOOLS', 'ALL_TOOLS', userId, allToolsEnabled, Boolean(!active || pendingUser || pendingTool || !tools.length), formatName(user.name), Boolean(pendingUser || pendingTool));
                const rows = tools.map(tool => {
                    return '<div class="yd-visibility-row"><div class="yd-visibility-row-main"><strong>' + renderToolIcon(tool) + '<span>' + escapeHTML(tool.name) + '</span></strong><small>' + escapeHTML(tool.id) + '</small></div>' + renderSwitch(tool, user) + '</div>';
                }).join('');
                return '<details class="yd-visibility-accordion-item" data-visibility-user="' + escapeHTML(userId) + '"' + expanded + '><summary><span class="yd-visibility-accordion-heading"><strong>' + escapeHTML(formatName(user.name)) + '</strong><small>' + escapeHTML(userId) + ' · ' + escapeHTML(String(user.role || 'USER').replace(/_/g, ' ')) + '</small></span><span class="yd-visibility-accordion-meta"><span class="yd-pill blue">' + allowedCount + ' / ' + tools.length + ' TOOLS</span>' + bulkSwitch + '</span></summary><div class="yd-visibility-rows">' + (rows || '<div class="yd-empty">No tools available.</div>') + '</div></details>';
            }).join('');
            if (!users.length) accordions = '<div class="yd-card yd-empty">No users are available.</div>';
        } else {
            accordions = tools.map(tool => {
                const toolId = String(tool.id);
                const allowedCount = users.filter(user => isAllowed(tool, user)).length;
                const pending = pendingTools.get(toolId);
                const expanded = visibilityExpandedTools.has(toolId) ? ' open' : '';
                const pendingUser = users.some(user => pendingUsers.get(String(user.id || '').trim().toUpperCase()));
                const allUsersEnabled = users.length > 0 && allowedCount === users.length;
                const bulkSwitch = renderBulkSwitch('ALL USERS', 'ALL_USERS', toolId, allUsersEnabled, Boolean(pending || pendingUser || !users.length), tool.name, Boolean(pending || pendingUser));
                const rows = users.map(user =>
                    '<div class="yd-visibility-row"><div class="yd-visibility-row-main"><strong>' + escapeHTML(formatName(user.name)) + '</strong><small>' + escapeHTML(String(user.id || '').trim().toUpperCase()) + ' · ' + escapeHTML(String(user.role || 'USER').replace(/_/g, ' ')) + '</small></div>' + renderSwitch(tool, user) + '</div>'
                ).join('');
                return '<details class="yd-visibility-accordion-item" data-visibility-tool="' + escapeHTML(toolId) + '"' + expanded + '><summary><span class="yd-visibility-accordion-heading"><strong>' + renderToolIcon(tool) + '<span>' + escapeHTML(tool.name) + '</span></strong><small>' + escapeHTML(toolId) + '</small></span><span class="yd-visibility-accordion-meta"><span class="yd-pill blue">' + allowedCount + ' / ' + users.length + ' USERS</span>' + bulkSwitch + '</span></summary><div class="yd-visibility-rows">' + (rows || '<div class="yd-empty">No users are available.</div>') + '</div></details>';
            }).join('');
            if (!tools.length) accordions = '<div class="yd-card yd-empty">No tools are available.</div>';
        }
        return '<section class="yd-welcome"><div><h1>Visibility</h1><p>Control which users can access each shared tool.</p></div><span class="yd-pill blue">SUPER ADMIN CONTROL</span></section>' +
            modeCards + '<div class="yd-visibility-accordion-list">' + accordions + '</div>';
    };

    const renderAnnouncements = () => {
        const posts = context.announcements?.getPosts?.() || [];
        const canManage = getRoleAccess().canManageAnnouncements;
        const role = String(context.userRole || 'USER').trim().toLowerCase().replace(/_/g, '');
        const renderCard = (post, pending = null) => {
            const published = formatAnnouncementDate(post.createdAt || post.updatedAt);
            const cycle = getAnnouncementCycle(post);
            const id = escapeHTML(post.id);
            const authorName = String(post.createdBy || 'Dashboard Team').toLocaleUpperCase();
            const author = escapeHTML(authorName);
            const cycleControl = '<span class="yd-announcement-cycle-box">' + escapeHTML(cycle) + '</span>';
            const state = String(pending?.status || '').toUpperCase();
            const busy = Boolean(pending && state !== 'FAILED');
            const statusBadge = pending ? state === 'FAILED' ? renderFailedBadge('FAILED') : renderPendingBadge(state === 'DELETING' ? 'DELETING' : 'PUBLISHING') : '';
            const actions = canManage && !busy
                ? '<footer class="yd-announcement-footer"><div class="yd-announcement-actions"><button type="button" class="yd-icon-btn" data-action="edit-announcement" data-id="' + id + '" title="Edit announcement" aria-label="Edit announcement">' + editActionIcon + '</button><button type="button" class="yd-icon-btn danger" data-action="delete-announcement" data-id="' + id + '" title="Delete announcement" aria-label="Delete announcement">' + deleteActionIcon + '</button></div></footer>'
                : '';
            return '<article class="yd-announcement-card' + (busy ? ' yd-announcement-pending' : state === 'FAILED' ? ' is-failed' : '') + '" ' + (busy ? 'aria-busy="true" aria-disabled="true"' : '') + '><header class="yd-announcement-head yd-announcement-header"><div class="yd-announcement-author-wrap"><div class="yd-announcement-avatar">' + escapeHTML(initials(authorName)) + '</div><div class="yd-announcement-meta"><strong class="yd-announcement-author"><span class="yd-announcement-by">By:</span> ' + author + '</strong><time class="yd-announcement-date">' + escapeHTML(published.date + ' • ' + published.time) + '<i class="yd-fa-icon fa-regular fa-clock"></i></time>' + statusBadge + '</div></div><div class="yd-announcement-cycle-wrap">' + cycleControl + '</div></header><div class="yd-announcement-body" dir="rtl">' + escapeHTML(post.body) + '</div>' + actions + '</article>';
        };
        const pendingCreates = [...pendingAnnouncements.values()].filter(item => item.action !== 'DELETE_ANNOUNCEMENT');
        const pendingDeletes = new Map([...pendingAnnouncements.values()].filter(item => item.action === 'DELETE_ANNOUNCEMENT').map(item => [String(item.id), item]));
        const cards = [
            ...pendingCreates.map(post => renderCard(post, post)),
            ...posts.map(post => renderCard(post, pendingDeletes.get(String(post.id)) || null))
        ].join('');
        return '<section class="yd-welcome"><div><h1>Announcements</h1><p>Operational messages and important team updates.</p></div>' +
            (canManage ? '<button type="button" class="yd-primary" data-action="add-announcement"><i class="yd-fa-icon fa-solid fa-plus"></i><span>New Announcement</span></button>' : '') +
            '</section><div class="yd-announcement-list" data-role="' + escapeHTML(role) + '">' + (cards || '<div class="yd-card yd-empty">No announcements have been published yet.</div>') + '</div>';
    };

    const openAnnouncementModal = post => {
        const editing = Boolean(post);
        const cycle = getAnnouncementCycle(post || { createdAt: new Date().toISOString() });
        const overlay = document.createElement('div');
        overlay.className = 'yd-modal-backdrop';
        overlay.innerHTML = '<form class="yd-modal yd-announcement-form" role="dialog" aria-modal="true" aria-labelledby="yd-announcement-form-title"><h3 id="yd-announcement-form-title">' + (editing ? 'Edit Announcement' : 'New Announcement') + '</h3><div class="yd-field"><label for="yd-announcement-body">Message</label><textarea id="yd-announcement-body" name="body" maxlength="6000" required placeholder="Write the announcement here...">' + escapeHTML(post?.body || '') + '</textarea></div><div class="yd-field"><label for="yd-announcement-cycle">Cycle</label>' + renderDropdown('cycle', cycle, ANNOUNCEMENT_CYCLES.map(item => ({ value: item, label: item })), { id: 'yd-announcement-cycle', 'data-label': 'Cycle' }) + '</div><div class="yd-modal-actions"><button type="button" class="yd-secondary" data-announcement-cancel>Cancel</button><button type="submit" class="yd-primary">' + (editing ? 'Save Changes' : 'Publish') + '</button></div></form>';
        mountModalOverlay(overlay);
        syncInputSurfaceBackgrounds(overlay);
        const close = () => {
            closeDropdowns(null);
            overlay.remove();
        };
        overlay.addEventListener('click', event => {
            if (event.target === overlay || event.target.closest('[data-announcement-cancel]')) close();
        });
        overlay.querySelector('form').addEventListener('submit', async event => {
            event.preventDefault();
            const form = event.currentTarget;
            const submit = form.querySelector('[type="submit"]');
            const data = new FormData(form);
            const payload = { body: String(data.get('body') || '').trim(), cycle: String(data.get('cycle') || '') };
            if (!payload.body || submit.disabled) return;
            setButtonLoading(submit, editing ? 'Saving' : 'Queuing');
            try {
                if (editing) {
                    await context.announcements.updatePost(post.id, payload);
                    await context.announcements.load();
                    close();
                    render();
                    showNotice('Announcement updated.');
                    return;
                }
                const queued = await context.announcements.queuePost(payload);
                const actor = context.user || {};
                const pending = {
                    requestId: queued.requestId,
                    id: queued.id,
                    body: queued.body,
                    cycle: queued.cycle,
                    createdBy: queued.createdBy || actor.name || context.userId || 'Dashboard Team',
                    createdById: queued.createdById || context.userId || '',
                    createdAt: queued.createdAt || new Date().toISOString(),
                    updatedAt: queued.createdAt || new Date().toISOString(),
                    status: 'PENDING',
                    action: 'CREATE_ANNOUNCEMENT'
                };
                pendingAnnouncements.set(queued.requestId, pending);
                persistPendingAnnouncements();
                const transaction = {
                    requestId: queued.requestId,
                    sequence: queued.sequence,
                    requestType: queued.requestType || 'DASHBOARD_ANNOUNCEMENTS_SYNC',
                    action: 'CREATE_ANNOUNCEMENT',
                    status: 'SENT',
                    actorId: String(context.userId || actor.id || actor.userId || '').trim().toUpperCase(),
                    actorName: formatName(actor.name || context.userId || ''),
                    targetId: queued.id,
                    summary: 'PUBLISH ANNOUNCEMENT · ' + payload.body.slice(0, 90),
                    createdAt: queued.createdAt || new Date().toISOString(),
                    updatedAt: queued.createdAt || new Date().toISOString()
                };
                persistTransaction(transaction);
                close();
                render();
                showNotice('Announcement queued for publishing. You can continue working while it processes.');
                monitorTransaction(transaction);
            } catch (error) {
                submit.disabled = false;
                submit.removeAttribute('aria-busy');
                submit.classList.remove('yd-button-loading');
                submit.textContent = editing ? 'Save Changes' : 'Publish';
                showMessageDialog('Announcement Not Saved', error?.message || 'Unable to submit this announcement.');
            }
        });
    };

    const getLogUsers = () => (Array.isArray(context?.users) ? context.users : []).slice().sort((a, b) =>
        String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''), undefined, { sensitivity: 'base' })
    );

    const loadUserLogs = async () => {
        const users = getLogUsers();
        if (!selectedLogUserId || !users.some(user => String(user.id) === selectedLogUserId)) selectedLogUserId = String(users[0]?.id || '');
        if (!selectedLogUserId) {
            userLogEntries = [];
            userLogsTotal = 0;
            userLogsLoading = false;
            userLogsError = '';
            render();
            return;
        }
        const targetUserId = selectedLogUserId;
        const requestId = ++userLogsRequestId;
        userLogsLoading = true;
        userLogsError = '';
        render();
        try {
            const query = new URLSearchParams({
                userId: targetUserId,
                limit: String(USER_LOGS_PAGE_SIZE),
                offset: String((userLogsPage - 1) * USER_LOGS_PAGE_SIZE)
            }).toString();
            const result = await apiRequest('/api/dashboard/logs?' + query);
            if (requestId !== userLogsRequestId || targetUserId !== selectedLogUserId) return;
            if (result?.success !== true || !Array.isArray(result.logs)) throw new Error(result?.error || 'Unable to load user activity logs.');
            userLogEntries = result.logs;
            userLogsTotal = Math.max(0, Number(result.total) || 0);
        } catch (error) {
            if (requestId === userLogsRequestId) {
                userLogEntries = [];
                userLogsTotal = 0;
                userLogsError = error?.message || 'Unable to load user activity logs.';
            }
        } finally {
            if (requestId === userLogsRequestId) {
                userLogsLoading = false;
                render();
            }
        }
    };

    const renderLogs = () => {
        const users = getLogUsers();
        if (!users.length) return '<div class="yd-network-page yd-logs-page"><section class="yd-welcome"><div><h1>Logs</h1><p>Review each user account and its activity history.</p></div></section><div class="yd-card yd-empty">No users are available.</div></div>';
        if (!users.some(user => String(user.id) === selectedLogUserId)) selectedLogUserId = String(users[0].id);
        const options = users.map(user => '<option value="' + escapeHTML(user.id) + '"' + (String(user.id) === selectedLogUserId ? ' selected' : '') + '>' + escapeHTML(formatName(user.name || user.id)) + ' · ' + escapeHTML(user.id) + '</option>').join('');
        const rows = userLogEntries.map(item => {
            const type = String(item.eventType || '').toUpperCase();
            const labels = {
                LOGIN: ['Logged in with username & password', 'fa-solid fa-right-to-bracket', 'login'],
                TOOL_STARTED: ['Opened tool', 'fa-solid fa-play', 'tool-open'],
                TOOL_STOPPED: ['Closed tool', 'fa-solid fa-stop', 'tool-close']
            };
            const meta = labels[type];
            if (!meta) return '';
            const title = type.startsWith('TOOL_') ? meta[0] + ': ' + (item.toolName || 'Tool') : meta[0];
            return '<article class="yd-log-entry"><span class="yd-log-marker ' + meta[2] + '"><i class="yd-fa-icon ' + meta[1] + '"></i></span><div class="yd-log-copy"><div class="yd-log-copy-head"><strong>' + escapeHTML(title) + '</strong><time>' + escapeHTML(formatDate(item.createdAt)) + '</time></div></div></article>';
        }).join('');
        const totalPages = Math.max(1, Math.ceil(userLogsTotal / USER_LOGS_PAGE_SIZE));
        userLogsPage = Math.min(Math.max(1, userLogsPage), totalPages);
        return '<div class="yd-network-page yd-logs-page">' +
            '<section class="yd-welcome"><div><h1>Logs</h1><p>Sign-ins and tool activity only.</p></div><button type="button" class="yd-secondary" data-action="refresh-user-logs"' + (userLogsLoading ? ' disabled' : '') + '><i class="yd-fa-icon fa-solid fa-rotate"></i><span>Refresh</span></button></section>' +
            '<div class="yd-card yd-logs-toolbar"><div class="yd-logs-select"><label for="yd-logs-user-select">Select User</label><select id="yd-logs-user-select" class="yd-input">' + options + '</select></div><span class="yd-pill">' + userLogsTotal + ' events</span></div>' +
            (userLogsLoading ? '<div class="yd-card yd-empty"><span class="yd-control-spinner"></span> Loading activity history...</div>' : userLogsError ? '<div class="yd-alert yd-alert-error">' + escapeHTML(userLogsError) + '</div>' : '<div class="yd-card yd-log-timeline">' + (rows || '<div class="yd-empty">No activity recorded for this user yet.</div>') + '</div>') +
            (userLogsTotal > USER_LOGS_PAGE_SIZE ? '<div class="yd-network-pagination">' + renderPagination(userLogsPage, totalPages, 'logs-page') + '</div>' : '') +
        '</div>';
    };


    const loadInsurancePasswords = async (force = false, repaint = true) => {
        if (insurancePasswordsRequest) return insurancePasswordsRequest;
        if (insurancePasswords && !force) return insurancePasswords;
        if (!context?.api?.getInsurancePasswords) throw new Error('Insurance password service is unavailable.');
        insurancePasswordsLoading = true;
        insurancePasswordsError = '';
        if (repaint && activePage === 'passwords') render();
        insurancePasswordsRequest = (async () => {
            try {
                const result = await context.api.getInsurancePasswords();
                if (result?.success !== true || !Array.isArray(result.credentials)) throw new Error(result?.error || 'Unable to load insurance credentials.');
                insurancePasswords = Object.fromEntries(result.credentials.map(item => [String(item.provider), item]));
                return insurancePasswords;
            } catch (error) {
                insurancePasswordsError = error?.message || 'Unable to load insurance credentials.';
                throw error;
            } finally {
                insurancePasswordsLoading = false;
                insurancePasswordsRequest = null;
                if (repaint && activePage === 'passwords') render();
            }
        })();
        return insurancePasswordsRequest;
    };

    const renderPasswords = () => {
        const providers = [
            { id: 'NICE_DEER', label: 'NICE DEER', icon: 'fa-solid fa-user-shield', description: 'NiceDeer beneficiary and claim portal' },
            { id: 'I_CARE', label: 'I CARE', icon: 'fa-solid fa-heart-pulse', description: 'I-Care insurance portal' },
            { id: 'PULSE', label: 'PULSE', icon: 'fa-solid fa-wave-square', description: 'Pulse insurance portal' }
        ];
        const isSuperAdmin = context.userRole === 'SUPER_ADMIN';
        const content = providers.map((provider, index) => {
            const record = insurancePasswords?.[provider.id] || { username: '', hasPassword: false, source: 'EMPTY', hasSharedDefault: false, updatedAt: '' };
            const draft = insurancePasswordDrafts.get(provider.id) || {};
            const username = Object.prototype.hasOwnProperty.call(draft, 'username') ? draft.username : record.username || '';
            const password = Object.prototype.hasOwnProperty.call(draft, 'password') ? draft.password : '';
            const passwordPlaceholder = record.hasPassword ? 'Leave blank to keep saved password' : 'Enter password';
            const source = record.source === 'PERSONAL' ? 'PERSONAL OVERRIDE' : record.source === 'SHARED' ? 'SHARED DEFAULT' : 'NOT CONFIGURED';
            const sourceColor = record.source === 'PERSONAL' ? '#875A7B' : record.source === 'SHARED' ? '#1e7e34' : '#5c636a';
            const revealed = revealedInsuranceProviders.has(provider.id);
            const expanded = expandedPasswordProviders.has(provider.id) || (!expandedPasswordProviders.size && index === 0);
            const updated = record.updatedAt ? '<small style="color:#5c636a">Updated: ' + escapeHTML(formatDate(record.updatedAt)) + '</small>' : '';
            return '<details class="yd-password-accordion" data-password-accordion data-provider="' + provider.id + '"' + (expanded ? ' open' : '') + ' style="background:#fff;border:1px solid #e7e1e7;border-radius:12px;overflow:hidden;margin-bottom:12px">' +
                '<summary style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 17px;cursor:pointer;list-style:none;user-select:none">' +
                    '<span style="display:flex;align-items:center;gap:12px;min-width:0"><span style="width:34px;height:34px;border-radius:8px;background:#f8f5f7;color:#875A7B;display:grid;place-items:center"><i class="yd-fa-icon ' + provider.icon + '"></i></span><span style="display:grid;gap:3px"><strong style="font-size:13px;color:#272848">' + provider.label + '</strong><small style="font-size:12px;color:#5c636a">' + provider.description + '</small></span></span>' +
                    '<span style="display:flex;align-items:center;gap:10px;flex-shrink:0"><span style="border-radius:999px;padding:4px 8px;background:' + sourceColor + '14;color:' + sourceColor + ';font-size:12px;font-weight:700">' + source + '</span><i class="yd-fa-icon fa-solid fa-chevron-down" style="color:#5c636a"></i></span>' +
                '</summary>' +
                '<div style="border-top:1px solid #eee8ee;padding:16px 17px 18px">' +
                    '<div class="yd-panel-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px">' +
                        '<div class="yd-field"><label for="yd-insurance-username-' + provider.id + '">Username</label><input class="yd-input" id="yd-insurance-username-' + provider.id + '" data-insurance-field="username" data-provider="' + provider.id + '" type="text" autocomplete="off" spellcheck="false" maxlength="160" value="' + escapeHTML(username) + '" placeholder="Enter username"></div>' +
                        '<div class="yd-field"><label for="yd-insurance-password-' + provider.id + '">Password</label><div style="display:flex;align-items:center;gap:6px"><input class="yd-input" style="min-width:0;flex:1" id="yd-insurance-password-' + provider.id + '" data-insurance-field="password" data-provider="' + provider.id + '" type="' + (revealed ? 'text' : 'password') + '" autocomplete="new-password" spellcheck="false" maxlength="2000" value="' + escapeHTML(password) + '" placeholder="' + escapeHTML(passwordPlaceholder) + '"><button type="button" class="yd-icon-btn" data-action="toggle-insurance-password" data-provider="' + provider.id + '" title="' + (revealed ? 'Hide password' : 'Show password') + '" aria-label="' + (revealed ? 'Hide password' : 'Show password') + '"><i class="yd-fa-icon fa-solid ' + (revealed ? 'fa-eye-slash' : 'fa-eye') + '"></i></button></div></div>' +
                    '</div>' +
                    '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:10px">' +
                        '<div style="display:grid;gap:4px"><small style="color:#5c636a">Saved passwords stay encrypted and are released only to the matching provider login when needed. Leave blank to keep the saved password.</small>' + updated + '</div>' +
                        '<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end">' +
                            (record.source === 'PERSONAL' && record.hasSharedDefault ? '<button type="button" class="yd-secondary" data-action="use-shared-insurance-password" data-provider="' + provider.id + '">Use Shared</button>' : '') +
                            '<button type="button" class="yd-primary" data-action="save-insurance-password" data-provider="' + provider.id + '"><i class="yd-fa-icon fa-solid fa-floppy-disk"></i><span>Save For Me</span></button>' +
                            (isSuperAdmin ? '<button type="button" class="yd-primary" style="background:#68465f;border-color:#68465f" data-action="apply-all-insurance-passwords" data-provider="' + provider.id + '"><i class="yd-fa-icon fa-solid fa-users"></i><span>Update For All Users</span></button>' : '') +
                        '</div>' +
                    '</div>' +
                '</div>' +
            '</details>';
        }).join('');
        return '<section class="yd-welcome"><div><h1>Sites Passwords</h1><p>Store encrypted login credentials for insurance provider websites. Automatic sign-in requests only the matching provider entry.</p></div><button type="button" class="yd-secondary" data-action="refresh-insurance-passwords"><i class="yd-fa-icon fa-solid fa-rotate"></i><span>Refresh</span></button></section>' +
            (insurancePasswordsError ? '<div class="yd-alert yd-alert-error">' + escapeHTML(insurancePasswordsError) + '</div><button type="button" class="yd-secondary" data-action="refresh-insurance-passwords">Try Again</button>' : '') +
            (insurancePasswordsLoading || !insurancePasswords ? '<div class="yd-card yd-empty"><span class="yd-control-spinner"></span> Loading your insurance credentials...</div>' : '<div class="yd-password-list">' + content + '</div>') +
            '<div class="yd-card" style="margin-top:14px"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-shield-halved"></i></span><span>Credential Privacy</span></div><p style="margin:0;color:#5c636a;font-size:12px;line-height:1.6">Passwords are encrypted in DEV D1 and are not returned to this page. When an Approval Provider login page is detected, the approval tool requests only that provider credential. Personal entries belong to your account; shared defaults are available to all users only when SUPER ADMIN configures them.</p></div>';
    };

    const renderSites = () => {
        if (!siteAccessLoaded || siteAccessLoading) return '<section class="yd-welcome"><div><h1>Website Access</h1><p>Loading centralized website rules...</p></div></section><div class="yd-card yd-empty"><span class="yd-control-spinner"></span> Loading site configuration</div>';
        const rows = (siteAccessSites || []).map((site, index) => {
            const protocols = Array.isArray(site.protocols) ? site.protocols : ['https:'];
            const protocol = protocols.includes('https:') && protocols.includes('http:') ? 'both' : protocols.includes('http:') ? 'http:' : 'https:';
            return '<tr class="yd-site-row" data-site-row="' + index + '">' +
                '<td><input class="yd-input" data-site-field="host" value="' + escapeHTML(site.host || '') + '" placeholder="example.com or *.example.com" autocomplete="off"></td>' +
                '<td><input class="yd-input" data-site-field="paths" value="' + escapeHTML((site.paths || ['/*']).join(', ')) + '" placeholder="/*, /web/*" autocomplete="off"></td>' +
                '<td><select class="yd-input" data-site-field="protocol"><option value="https:"' + (protocol === 'https:' ? ' selected' : '') + '>HTTPS</option><option value="http:"' + (protocol === 'http:' ? ' selected' : '') + '>HTTP</option><option value="both"' + (protocol === 'both' ? ' selected' : '') + '>Both</option></select></td>' +
                '<td><input type="checkbox" data-site-field="enabled"' + (site.enabled ? ' checked' : '') + ' aria-label="Enable site"></td>' +
                '<td><button type="button" class="yd-icon-btn danger" data-action="remove-site" data-index="' + index + '" title="Remove website" aria-label="Remove website"><i class="yd-fa-icon fa-regular fa-trash-can"></i></button></td>' +
            '</tr>';
        }).join('');
        return '<div class="yd-sites-page">' +
            '<section class="yd-welcome"><div><h1>Website Access</h1><p>Control exactly which websites and URL paths can activate the universal loader.</p></div><div class="yd-portal-admin-actions"><button type="button" class="yd-secondary" data-action="reload-site-access"><i class="yd-fa-icon fa-solid fa-rotate"></i><span>Refresh</span></button><button type="button" class="yd-primary" data-action="save-site-access"><i class="yd-fa-icon fa-solid fa-cloud-arrow-up"></i><span>Save Changes</span></button></div></section>' +
            (siteAccessError ? '<div class="yd-alert yd-alert-error">' + escapeHTML(siteAccessError) + '</div>' : '') +
            '<div class="yd-card"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-shield-halved"></i></span><span>Global Site Gate</span></div><label class="yd-field" style="display:flex;align-items:center;gap:10px"><input id="yd-site-access-enabled" type="checkbox"' + (siteAccessEnabled ? ' checked' : '') + '>Enable the loader on the websites listed below</label><small class="yd-field-hint">When disabled, the loader will not activate on any website. Changes apply on the next page load.</small></div>' +
            '<div class="yd-card"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-globe"></i></span><span>Allowed Websites</span><span class="yd-pill">' + (siteAccessSites || []).length + ' sites</span></div>' +
            '<div class="yd-table-wrap"><table><thead><tr><th>Hostname</th><th>Allowed Paths</th><th>Protocol</th><th>Enabled</th><th>Action</th></tr></thead><tbody>' + (rows || '<tr><td colspan="5" class="yd-empty">No websites configured.</td></tr>') + '</tbody></table></div>' +
            '<div class="yd-portal-admin-actions" style="margin-top:14px"><button type="button" class="yd-secondary" data-action="add-site"><i class="yd-fa-icon fa-solid fa-plus"></i><span>Add Website</span></button></div></div>' +
            '<div class="yd-field-hint">Use an exact hostname such as <strong>example.com</strong>, or <strong>*.example.com</strong> for subdomains. Paths support * wildcards, for example /* or /web/*.</div>' +
        '</div>';
    };

    const loadSiteAccess = async () => {
        if (siteAccessLoading) return;
        siteAccessLoading = true;
        siteAccessError = '';
        render();
        try {
            const result = await apiRequest('/api/dashboard/site-access');
            if (result?.success !== true || !result.config || !Array.isArray(result.config.sites)) throw new Error('Invalid site access response.');
            siteAccessEnabled = result.config.enabled === true;
            siteAccessSites = result.config.sites;
            siteAccessLoaded = true;
        } catch (error) {
            siteAccessError = error?.message || 'Unable to load website rules.';
            siteAccessSites = [];
            siteAccessLoaded = true;
        } finally {
            siteAccessLoading = false;
            render();
        }
    };

    const renderAccount = () => {
        const user = context.user || {};
        const settings = context.settings?.getSettings?.() || { tools: {} };
        return '<section class="yd-welcome"><div><h1>Settings</h1><p>Personal dashboard preferences and workspace details.</p></div><button class="yd-primary" data-action="save-settings"><i class="yd-fa-icon fa-solid fa-cloud-arrow-up"></i><span>Save Settings</span></button></section>' +
            '<div class="yd-panel-grid"><div class="yd-card"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-sliders"></i></span><span>Personal Dashboard Preferences</span></div>' +
                '<div class="yd-field"><label for="yd-start-page">Default Start Section</label>' + renderDropdown('startPage', settings.startPage === 'overview' ? 'overview' : 'tools', [{ value: 'tools', label: 'Tools' }, { value: 'overview', label: 'Overview' }], { id: 'yd-start-page', 'data-label': 'Start Section' }) + '</div>' +
            '</div><div class="yd-card"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-database"></i></span><span>Repository & Account</span></div>' +
                '<div class="yd-info-row"><span>Full Name</span><strong>' + escapeHTML(formatName(user.name || '—')) + '</strong></div>' +
                '<div class="yd-info-row"><span>User ID</span><strong>' + escapeHTML(user.id || user.userId || context.userId || '—') + '</strong></div>' +
                '<div class="yd-info-row"><span>Role</span><strong>' + renderRolePill(context.userRole) + '</strong></div>' +
                '<div class="yd-info-row"><span>Personal Repository</span><strong>' + escapeHTML(context.personalRepository || '—') + '</strong></div>' +
                '<div class="yd-info-row"><span>Dashboard Repository</span><strong>' + escapeHTML(context.dashboardRepository || '—') + '</strong></div>' +
                '<div class="yd-info-row"><span>Branch</span><strong>' + escapeHTML(context.branch || 'main') + '</strong></div>' +
            '</div><div class="yd-card"><div class="yd-card-title"><span class="yd-title-icon"><i class="yd-fa-icon fa-solid fa-lock"></i></span><span>Change Password</span></div>' +
                '<div class="yd-field"><label for="yd-current-password">Current Password</label><input id="yd-current-password" type="password" autocomplete="current-password" ></div>' +
                '<div class="yd-field"><label for="yd-new-password">New Password</label><input id="yd-new-password" type="password" autocomplete="new-password" ></div>' +
                '<div class="yd-field"><label for="yd-confirm-password">Confirm New Password</label><input id="yd-confirm-password" type="password" autocomplete="new-password" ></div>' +
                '<button type="button" class="yd-primary" data-action="change-password"><i class="yd-fa-icon fa-solid fa-key"></i><span>Update Password</span></button>' +
            '</div></div>';
    };

    const renderPage = () => {
        const access = getRoleAccess();
        if (!access.pages.includes(activePage) || (page.location?.hostname?.toLowerCase() === 'mini-screens.yodawy.com' && activePage === 'accounts')) activePage = 'tools';
        const pages = {
            overview: renderOverview,
            tools: renderTools,
            announcements: renderAnnouncements,
            accounts: renderAccounts,
            users: renderUsers,
            permissions: renderPermissions,
            visibility: renderVisibility,
            logs: renderLogs,
            sites: renderSites,
            passwords: renderPasswords,
            account: renderAccount
        };
        return (pages[activePage] || renderOverview)();
    };

    const captureRenderSearchState = root => {
        const searches = {};
        for (const id of ['yd-portal-search', 'yd-user-search', 'yd-tool-search']) {
            const input = root.querySelector('#' + id);
            if (input) searches[id] = input.value;
        }
        const permissions = {};
        root.querySelectorAll('details[data-user-accordion]').forEach(item => {
            const input = item.querySelector('.yd-permission-search');
            if (input) permissions[item.dataset.user] = input.value;
        });
        return { searches, permissions };
    };

    const restoreRenderSearchState = (root, state) => {
        if (!root || !state) return;
        const restore = (input, value) => {
            if (!input || typeof value !== 'string') return;
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        for (const [id, value] of Object.entries(state.searches || {})) restore(root.querySelector('#' + id), value);
        for (const [userId, value] of Object.entries(state.permissions || {})) {
            const item = [...root.querySelectorAll('details[data-user-accordion]')].find(entry => entry.dataset.user === userId);
            restore(item?.querySelector('.yd-permission-search'), value);
        }
    };

    const captureFocusState = root => {
        const active = document.activeElement;
        if (!active || !root?.contains(active)) return null;
        return { id: active.id || '', action: active.dataset?.action || '', page: active.dataset?.page || '', user: active.dataset?.user || '', tool: active.dataset?.tool || '', field: active.dataset?.field || '', bulk: active.dataset?.bulk || '', provider: active.dataset?.provider || '', permissionUser: active.closest?.('details[data-user-accordion]')?.dataset.user || '' };
    };

    const restoreFocusState = (root, state) => {
        if (!root || !state) return;
        let target = state.id ? root.querySelector('#' + state.id) : null;
        if (!target && state.action) target = [...root.querySelectorAll('[data-action]')].find(item => item.dataset.action === state.action && item.dataset.page === state.page && item.dataset.user === state.user && item.dataset.tool === state.tool && item.dataset.field === state.field && item.dataset.bulk === state.bulk && item.dataset.provider === state.provider);
        if (!target && state.permissionUser) target = [...root.querySelectorAll('details[data-user-accordion]')].find(item => item.dataset.user === state.permissionUser)?.querySelector('.yd-permission-search');
        try { target?.focus({ preventScroll: true }); } catch {}
    };

    const render = () => {
        const root = rootElement;
        if (!isCurrentUI() || !root) return;
        const main = root.querySelector('#yd-main');
        const scrollTop = main?.scrollTop || 0;
        const scrollLeft = main?.scrollLeft || 0;
        const searchState = captureRenderSearchState(root);
        const focusState = captureFocusState(root);
        root.querySelectorAll('details[data-user-accordion]').forEach(item => {
            if (item.open) expandedUsers.add(item.dataset.user);
            else expandedUsers.delete(item.dataset.user);
        });
        root.querySelectorAll('details[data-tool-accordion]').forEach(item => {
            if (item.open) expandedTools.add(item.dataset.tool);
            else expandedTools.delete(item.dataset.tool);
        });
        root.querySelectorAll('details[data-password-accordion]').forEach(item => {
            if (item.open) expandedPasswordProviders.add(item.dataset.provider);
            else expandedPasswordProviders.delete(item.dataset.provider);
        });
        closeDropdowns(null);
        openVisibilityToolId = null;
        root.innerHTML = renderShell(renderPage());
        root.querySelectorAll('i.fa-solid, i.fas, i.fa-regular, i.far, i.fa-brands, i.fab').forEach(icon => icon.classList.add('yd-fa-icon'));
        root.querySelectorAll('details[data-password-accordion]').forEach(item => { item.open = expandedPasswordProviders.has(item.dataset.provider) || (!expandedPasswordProviders.size && item.dataset.provider === 'NICE_DEER'); });
        syncInputSurfaceBackgrounds(root);
        restoreRenderSearchState(root, searchState);
        const nextMain = root.querySelector('#yd-main');
        if (nextMain) { nextMain.scrollTop = scrollTop; nextMain.scrollLeft = scrollLeft; }
        restoreFocusState(root, focusState);
    };

    const captureUIState = noticeMessage => ({
        activePage,
        isOpen,
        profileOpen,
        expandedUsers: [...document.querySelectorAll('#' + CONFIG.ID + ' details[data-user-accordion][open]')].map(item => item.dataset.user),
        expandedTools: [...document.querySelectorAll('#' + CONFIG.ID + ' details[data-tool-accordion][open]')].map(item => item.dataset.tool),
        expandedPasswordProviders: [...document.querySelectorAll('#' + CONFIG.ID + ' details[data-password-accordion][open]')].map(item => item.dataset.provider),
        searches: captureRenderSearchState(rootElement),
        notice: noticeMessage || '',
        noticeType: 'success'
    });

    const reloadLatestDashboardUI = async uiState => {
        const API = context?.api || window.YODAWY_API_ENGINE || page.YODAWY_API_ENGINE;
        if (!API?.getFileContent) throw new Error('Dashboard API Engine is unavailable.');
        const source = await API.getFileContent('CLOUDFLARE/public/runtime/dashboard-ui.js', { timeout: 30000 });
        if (typeof source !== 'string' || !source.includes('page.YODAWY_DASHBOARD_UI')) {
            throw new Error('The latest Dashboard UI source is invalid or unavailable.');
        }
        const registrationGuard = "    if (typeof window.YODAWY_DASHBOARD_UI?.init === 'function' || typeof page.YODAWY_DASHBOARD_UI?.init === 'function') return;\n";
        if (source.split(registrationGuard).length !== 2) {
            throw new Error('The Dashboard UI registration guard could not be safely bypassed.');
        }
        const executableSource = source.replace(registrationGuard, '');
        const previousUI = page.YODAWY_DASHBOARD_UI || window.YODAWY_DASHBOARD_UI;
        if (typeof previousUI?.destroy !== 'function') throw new Error('The current Dashboard UI cannot be safely replaced.');
        const runtimeContext = context;
        const nextOptions = { ...runtimeContext, uiState };
        let nextUI = null;
        try {
            let executionError = null;
            const captureExecutionError = event => {
                executionError = event.error || new Error(event.message || 'The updated Dashboard UI script failed to execute.');
            };
            addWindowEventListener('error', captureExecutionError, true);
            const script = document.createElement('script');
            script.type = 'text/javascript';
            script.textContent = executableSource;
            try {
                (document.head || document.documentElement).appendChild(script);
            } finally {
                script.remove();
                removeWindowEventListener('error', captureExecutionError, true);
            }
            if (executionError) throw executionError;
            nextUI = page.YODAWY_DASHBOARD_UI;
            if (!nextUI || nextUI === previousUI || typeof nextUI.init !== 'function') {
                throw new Error('The updated Dashboard UI did not register in the page window.');
            }
            nextOptions.ui = nextUI;
            await previousUI.destroy();
            await nextUI.init(nextOptions);
            runtimeContext.ui = nextUI;
            return true;
        } catch (error) {
            const failedUI = page.YODAWY_DASHBOARD_UI;
            if (failedUI && failedUI !== previousUI) {
                try { await failedUI.destroy?.(); } catch {}
            }
            window.YODAWY_DASHBOARD_UI = previousUI;
            page.YODAWY_DASHBOARD_UI = previousUI;
            runtimeContext.ui = previousUI;
            nextOptions.ui = previousUI;
            if (!previousUI.getContext?.()) await previousUI.init(nextOptions);
            throw new Error('The previous Dashboard interface was restored. ' + (error?.message || 'The update could not be activated.'));
        }
    };

    const refresh = async () => {
        const runtimeContext = context;
        if (!runtimeContext || !isCurrentUI()) throw new Error('Dashboard context is no longer active.');
        const roleEngine = getRoleEngine(runtimeContext);
        const toolsManager = runtimeContext.tools;
        let previousManifest = [];
        let loadedTools = [];
        try { previousManifest = toolsManager?.getManifest?.() || []; } catch {}
        try { loadedTools = toolsManager?.getLoadedTools?.() || []; } catch {}
        await runtimeContext.api.refresh();
        await Promise.all([
            runtimeContext.permissions?.load?.(),
            runtimeContext.visibility?.load?.(),
            runtimeContext.settings?.load?.(),
            toolsManager?.loadManifest?.(),
            runtimeContext.announcements?.load?.()
        ]);
        if (context !== runtimeContext || !isCurrentUI()) return false;
        if (roleEngine?.refresh) await roleEngine.refresh();
        const nextManifest = toolsManager?.getManifest?.() || [];
        const previousById = new Map(previousManifest.map(tool => [String(tool.id), tool]));
        const nextById = new Map(nextManifest.map(tool => [String(tool.id), tool]));
        const outdatedTools = loadedTools.filter(loaded => {
            const previous = previousById.get(String(loaded.id));
            const next = nextById.get(String(loaded.id));
            return !next || !previous || previous.path !== next.path || previous.sha256 !== next.sha256;
        });
        const skippedTools = [];
        for (const loaded of outdatedTools) {
            if (loaded.destroyable === false || typeof toolsManager?.stop !== 'function') {
                skippedTools.push(loaded.name || loaded.id);
                continue;
            }
            try {
                if (await toolsManager.stop(loaded.id) !== true) skippedTools.push(loaded.name || loaded.id);
            } catch {
                skippedTools.push(loaded.name || loaded.id);
            }
        }
        await toolsManager?.sync?.();
        if (context !== runtimeContext || !isCurrentUI()) return false;
        const message = skippedTools.length
            ? 'Dashboard updated. These tools could not be safely restarted: ' + skippedTools.join(', ')
            : 'Dashboard and available tools updated successfully.';
        await reloadLatestDashboardUI(captureUIState(message));
        return true;
    };

    const persistTransaction = transaction => {
        localTransactions.set(transaction.requestId, transaction);
        persistPendingTransactions();
    };

    const removePendingTransaction = transaction => {
        if (!transaction?.requestId) return;
        localTransactions.delete(transaction.requestId);
        (transaction.targetToolIds || []).forEach(toolId => optimisticVisibility.delete(toolId));
        persistPendingTransactions();
    };

    const refreshDataOnly = async runtimeContext => {
        const current = runtimeContext || context;
        if (!current || context !== current || !isCurrentUI()) return false;
        await current.api.refresh();
        await Promise.all([current.permissions?.load?.(), current.visibility?.load?.(), current.settings?.load?.(), current.tools?.loadManifest?.(), current.announcements?.load?.()]);
        if (context !== current || !isCurrentUI()) return false;
        await getRoleEngine(current)?.refresh?.();
        await current.tools?.sync?.();
        if (context === current && isCurrentUI()) render();
        return true;
    };

    const monitorTransaction = (transaction, transactionEngine = null) => {
        const requestId = transaction?.requestId;
        if (!requestId || trackedTransactions.has(requestId)) return;
        trackedTransactions.add(requestId);
        const task = (async () => {
            const startedAt = Date.now();
            let keepMonitoring = false;
            try {
                const engine = transactionEngine || getRoleEngine();
                if (!engine?.getTransaction) throw new Error('NETWORK transaction engine is unavailable.');
                let result = null;
                while (Date.now() - startedAt < 1800000) {
                    try {
                        result = await engine.getTransaction(requestId);
                    } catch {
                        await new Promise(resolve => setTimeout(resolve, 3500));
                        continue;
                    }
                    const status = String(result?.status || transaction.status || 'SENT').toUpperCase();
                    if (['COMPLETED', 'FAILED', 'REJECTED'].includes(status)) break;
                    await new Promise(resolve => setTimeout(resolve, 4000));
                }
                const status = String(result?.status || '').toUpperCase();
                if (!result || !['COMPLETED', 'FAILED', 'REJECTED'].includes(status)) {
                    keepMonitoring = Boolean(context && localTransactions.has(requestId));
                    showMessageDialog('Still Processing', 'This request is taking longer than expected. It remains queued and locked. The dashboard will keep checking its status.');
                    if (keepMonitoring) setTimeout(() => monitorTransaction(transaction, engine), 15000);
                    return;
                }
                if (status !== 'COMPLETED') throw new Error(result?.error || result?.message || 'The request could not be completed.');
                if (transaction.requestType === 'DASHBOARD_ANNOUNCEMENTS_SYNC' && ['CREATE_ANNOUNCEMENT', 'DELETE_ANNOUNCEMENT'].includes(transaction.action)) {
                    pendingAnnouncements.delete(requestId);
                    persistPendingAnnouncements();
                }
                removePendingTransaction(transaction);
                try { await refreshDataOnly(context); } catch {}
                showNotice((transaction.summary || formatAction(transaction.action)) + ' completed successfully.');
            } catch (error) {
                if (transaction.requestType === 'DASHBOARD_ANNOUNCEMENTS_SYNC' && ['CREATE_ANNOUNCEMENT', 'DELETE_ANNOUNCEMENT'].includes(transaction.action)) {
                    pendingAnnouncements.delete(requestId);
                    persistPendingAnnouncements();
                }
                removePendingTransaction(transaction);
                try { await refreshDataOnly(context); } catch {}
                showMessageDialog('Operation Failed', error?.message || 'The background operation failed. No changes were confirmed.');
            } finally {
                trackedTransactions.delete(requestId);
            }
        })();
        backgroundTransactions.add(task);
        task.finally(() => backgroundTransactions.delete(task)).catch(() => {});
    };

    const resumePendingTransactions = () => {
        const engine = getRoleEngine();
        const serverRecords = engine?.getTransactionHistory?.() || [];
        for (const item of serverRecords) {
            if (!isPendingTransaction(item) || !item.requestId) continue;
            const stored = localTransactions.get(item.requestId) || {};
            const merged = { ...stored, ...item };
            persistTransaction(merged);
        }
        for (const transaction of [...localTransactions.values()]) {
            if (isPendingTransaction(transaction)) monitorTransaction(transaction);
        }
    };

    const runNetworkOperation = async (message, operation, metadata = {}) => {
        const runtimeContext = context;
        if (!runtimeContext || !isCurrentUI()) throw new Error('Dashboard context is no longer active.');
        const transactionEngine = getRoleEngine(runtimeContext);
        const actor = runtimeContext.user || {};
        const actorId = String(runtimeContext.userId || actor.id || actor.userId || '').trim().toUpperCase();
        let request;
        try {
            request = await operation();
            if (!request?.requestId) throw new Error('Cloudflare did not confirm the request.');
        } catch (error) {
            if (Array.isArray(metadata.targetToolIds) && metadata.targetToolIds.length) {
                metadata.targetToolIds.forEach(toolId => optimisticVisibility.delete(toolId));
                render();
            }
            throw error;
        }
        const transaction = {
            ...metadata,
            requestId: request.requestId,
            sequence: request.sequence,
            requestType: 'DASHBOARD_USERS_SYNC',
            status: 'SENT',
            actorId,
            actorName: formatName(actor.name || runtimeContext.userId || ''),
            createdAt: request.createdAt || new Date().toISOString(),
            updatedAt: request.createdAt || new Date().toISOString()
        };
        if (!transaction.summary) transaction.summary = formatAction(transaction.action || message);
        persistTransaction(transaction);
        if (isCurrentUI()) {
            if (metadata.action !== 'MODIFY_TOOL_PERMISSION') render();
            showNotice(message + ' queued. You can continue working while it processes.');
        }
        monitorTransaction(transaction, transactionEngine);
        return request;
    };

    const encodeJSON = value => {
        const bytes = new TextEncoder().encode(JSON.stringify(value, null, 2));
        let binary = '';
        for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
        return btoa(binary);
    };

    const decodeJSON = value => {
        const binary = atob(String(value || '').replace(/\s/g, ''));
        const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
        return JSON.parse(new TextDecoder('utf-8').decode(bytes));
    };

    const appendNetworkActivity = async ({ action, toolId = '', toolName = '', summary = '' }) => {
        const api = context?.api || page.YODAWY_API_ENGINE;
        if (typeof api?.recordActivity !== 'function') throw new Error('Cloudflare activity API is unavailable.');
        const result = await api.recordActivity({ action, toolId, toolName, summary: summary || action });
        if (result?.success !== true) throw new Error(result?.error || 'activity log was not confirmed.');
        await api.refresh();
        await getRoleEngine()?.refresh?.();
        return result;
    };

    const createVisibilityDraft = toolId => {
        const engine = getRoleEngine();
        const record = optimisticVisibility.get(toolId) || (engine?.getVisibility?.() || {})[toolId] || { visibility: 'PRIVATE', allowedUsers: [] };
        const users = getVisibilityUsers();
        const allUsers = record.visibility === 'PUBLIC';
        return {
            toolId,
            allUsers,
            allowedUsers: new Set(allUsers ? users.map(user => String(user.id || '').trim().toUpperCase()) : (record.allowedUsers || []).map(id => String(id).trim().toUpperCase()))
        };
    };

    const openConfirmDialog = (title, message, confirmLabel, onConfirm) => {
        const overlay = document.createElement('div');
        overlay.className = 'yd-modal-backdrop';
        overlay.innerHTML = '<section class="yd-modal yd-confirm-modal" role="dialog" aria-modal="true"><h3>' + escapeHTML(title) + '</h3><p>' + escapeHTML(message) + '</p><div class="yd-modal-actions"><button type="button" class="yd-secondary" data-confirm-cancel>Cancel</button><button type="button" class="yd-danger" data-confirm-accept>' + escapeHTML(confirmLabel) + '</button></div></section>';
        mountModalOverlay(overlay);
        const close = () => overlay.remove();
        overlay.addEventListener('click', event => {
            if (event.target === overlay || event.target.closest('[data-confirm-cancel]')) close();
        });
        overlay.querySelector('[data-confirm-accept]').addEventListener('click', async event => {
            const button = event.currentTarget;
            setButtonLoading(button, 'Submitting');
            try {
                await onConfirm();
                close();
            } catch (error) {
                button.disabled = false;
                button.removeAttribute('aria-busy');
                button.classList.remove('yd-button-loading');
                button.textContent = confirmLabel;
                showMessageDialog('Unable to Submit Request', error?.message || 'The requested action failed.');
            }
        });
    };

    const openUserPasswordModal = async user => {
        if (context.userRole !== 'SUPER_ADMIN' || !user?.id || !context.api?.getUserPassword) throw new Error('Password viewing is available to SUPER ADMIN only.');
        const overlay = document.createElement('div');
        overlay.className = 'yd-modal-backdrop';
        overlay.innerHTML = '<section class="yd-modal yd-user-password-modal" role="dialog" aria-modal="true"><h3>User Password</h3><div class="yd-field"><label>User</label><div class="yd-user-password-identity"><div class="yd-user-password-id"><input type="text" readonly tabindex="-1" dir="ltr" value="' + escapeHTML(user.id) + '"></div><input class="yd-user-password-name" type="text" readonly tabindex="-1" dir="ltr" value="' + escapeHTML(formatName(user.name)) + '"></div></div><div class="yd-field"><label>Password</label><div class="yd-user-password-value"><input id="yd-revealed-user-password" type="text" readonly autocomplete="off" spellcheck="false" placeholder="Loading password..." value=""><button type="button" class="yd-secondary yd-user-password-copy" data-action="copy-user-password" disabled aria-label="Copy password" title="Copy password"><i class="yd-fa-icon fa-solid fa-clone"></i></button></div><p class="yd-user-password-message" role="status">Retrieving encrypted password...</p></div><div class="yd-modal-actions"><button type="button" class="yd-secondary" data-modal-close>Close</button></div></section>';
        mountModalOverlay(overlay);
        const close = () => { const field = overlay.querySelector('#yd-revealed-user-password'); if (field) field.value = ''; overlay.remove(); };
        overlay.addEventListener('click', event => { if (event.target === overlay || event.target.closest('[data-modal-close]')) close(); });
        const message = overlay.querySelector('.yd-user-password-message');
        const input = overlay.querySelector('#yd-revealed-user-password');
        const copy = overlay.querySelector('[data-action="copy-user-password"]');
        const copyIcon = copy.innerHTML;
        try {
            const result = await context.api.getUserPassword(user.id);
            if (!overlay.isConnected) return;
            if (result?.success !== true || typeof result.password !== 'string') throw new Error(result?.message || result?.error || 'Unable to retrieve this password.');
            input.value = result.password;
            copy.disabled = !result.password;
            message.textContent = 'Password retrieved securely. This access has been recorded.';
        } catch (error) {
            if (!overlay.isConnected) return;
            input.value = '';
            message.textContent = error?.message || 'Unable to retrieve this password.';
        }
        overlay.addEventListener('click', async event => {
            const button = event.target.closest('[data-action="copy-user-password"]');
            if (!button || button.disabled || !input.value) return;
            try {
                await navigator.clipboard.writeText(input.value);
                clearTimeout(button._ydCopyTimer);
                button.innerHTML = '<i class="yd-fa-icon fa-solid fa-check"></i>';
                button.classList.add('is-copied');
                button.setAttribute('aria-label', 'Copied');
                button.title = 'Copied';
                button._ydCopyTimer = setTimeout(() => {
                    if (!button.isConnected) return;
                    button.innerHTML = copyIcon;
                    button.classList.remove('is-copied');
                    button.setAttribute('aria-label', 'Copy password');
                    button.title = 'Copy password';
                    button._ydCopyTimer = null;
                }, 1000);
            } catch {
                message.textContent = 'Clipboard access is unavailable. Select and copy the password manually.';
                input.focus();
                input.select();
            }
        });
    };

    const openUserModal = user => {
        const editing = Boolean(user);
        const superAdmin = context.userRole === 'SUPER_ADMIN';
        // A SUPER ADMIN can only change their own Qtopia extension here (the server refuses self role/status edits).
        const selfEdit = editing && String(user.id || '').trim().toUpperCase() === String(context.userId || context.user?.id || '').trim().toUpperCase();
        if (selfEdit && !superAdmin) return;
        const currentExtension = String(user?.ctopiaExtension || '').trim();
        const extensionField = superAdmin && editing && context.api?.setUserCtopiaExtension
            ? '<div class="yd-field"><label for="yd-user-ctopia-extension">Qtopia Extension</label><input id="yd-user-ctopia-extension" name="ctopiaExtension" inputmode="numeric" autocomplete="off" dir="ltr" maxlength="8" value="' + escapeHTML(currentExtension) + '" placeholder="e.g. 1234"></div>'
            : '';
        const overlay = document.createElement('div');
        overlay.className = 'yd-modal-backdrop';
        const roleOptions = selfEdit ? [] : context.userRole === 'SUPER_ADMIN'
            ? [{ value: 'USER', label: 'USER' }, { value: 'ADMIN', label: 'ADMIN' }, { value: 'SUPER_ADMIN', label: 'SUPER ADMIN' }]
            : context.userRole === 'ADMIN' && !editing
                ? [{ value: 'USER', label: 'USER' }, { value: 'ADMIN', label: 'ADMIN' }]
                : [];
        const roleDropdown = roleOptions.length
            ? '<div class="yd-field"><label>Role</label>' + renderDropdown('role', user?.role || 'USER', roleOptions, { 'data-label': 'Roles' }) + '</div>'
            : '';
        const statusDropdown = selfEdit ? '' : '<div class="yd-field"><label>Status</label>' + renderDropdown('status', user?.status || 'Active', [{ value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive' }], { 'data-label': 'Status' }) + '</div>';
        overlay.innerHTML = '<form class="yd-modal" id="yd-user-form">' +
            '<h3>' + (editing ? 'Edit User' : 'Add User') + '</h3>' +
            '<div class="yd-form-grid">' +
                '<div class="yd-field"><label>Full Name</label><input name="name" required' + (selfEdit ? ' readonly tabindex="-1"' : '') + ' value="' + escapeHTML(formatName(user?.name || '')) + '" placeholder="Employee full name"></div>' +
                (selfEdit ? '' : editing ? '<div class="yd-field"><label>Reset Password (Optional)</label><input name="password" type="password"  autocomplete="new-password" placeholder="Leave blank to keep current password"></div>' : '<div class="yd-field"><label>Initial Password</label><input name="password" type="password"  autocomplete="new-password" required placeholder="Enter any password"></div>') +
                roleDropdown + statusDropdown + extensionField +
            '</div>' + (extensionField ? '<p class="yd-modal-note" data-ctopia-extension-message role="status">Qtopia Call in Odoo connects this account only to a Qtopia tab signed in with this extension. Leave it empty to remove it.</p>' : '') + '<div class="yd-modal-actions"><button type="button" class="yd-secondary" data-modal-close>Cancel</button><button type="submit" class="yd-primary">' + (editing ? 'Save Changes' : 'Create User') + '</button></div></form>';
        mountModalOverlay(overlay);
        syncInputSurfaceBackgrounds(overlay);
        const close = () => {
            closeDropdowns(null);
            overlay.remove();
        };
        overlay.addEventListener('click', event => {
            if (event.target === overlay || event.target.closest('[data-modal-close]')) close();
        });
        const extensionInput = overlay.querySelector('input[name="ctopiaExtension"]');
        extensionInput?.addEventListener('input', () => { extensionInput.value = extensionInput.value.replace(/\D/g, '').slice(0, 8); });
        overlay.querySelector('form').addEventListener('submit', async event => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const nextExtension = extensionInput ? extensionInput.value.trim() : currentExtension;
            const extensionChanged = Boolean(extensionInput) && nextExtension !== currentExtension;
            if (extensionInput && nextExtension && !/^[0-9]{2,8}$/.test(nextExtension)) {
                showMessageDialog('Invalid Qtopia Extension', 'The Qtopia extension must be 2 to 8 digits.');
                return;
            }
            const saveExtension = async () => {
                if (!extensionChanged) return;
                const result = await context.api.setUserCtopiaExtension(user.id, nextExtension);
                if (result?.success !== true) throw new Error(result?.message || result?.error || 'Unable to save the Qtopia extension.');
                trackBackground(refresh().catch(() => {}));
            };
            if (selfEdit) {
                const submitButton = event.currentTarget.querySelector('[type="submit"]');
                setButtonLoading(submitButton, 'Saving');
                try {
                    await saveExtension();
                    close();
                } catch (error) {
                    submitButton.disabled = false;
                    submitButton.removeAttribute('aria-busy');
                    submitButton.classList.remove('yd-button-loading');
                    submitButton.textContent = 'Save Changes';
                    showMessageDialog('Unable to save Qtopia extension', error?.data?.message || error?.message || 'The request could not be submitted.');
                }
                return;
            }
            const payload = {
                name: String(form.get('name') || '').trim(),
                status: form.get('status') || 'Active',
                ...(String(form.get('password') || '') ? { password: String(form.get('password') || '') } : {}),
                ...((context.userRole === 'SUPER_ADMIN' || (!editing && context.userRole === 'ADMIN')) ? { role: form.get('role') || 'USER' } : {})
            };
            const normalizedName = payload.name.replace(/\s+/g, ' ').toLocaleLowerCase();
            const duplicatePending = !editing && getPendingTransactions().find(item =>
                String(item.action || '').toUpperCase() === 'ADD_USER' &&
                String(item.targetName || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase() === normalizedName
            );
            if (duplicatePending) {
                showMessageDialog('User Already Queued', formatName(payload.name) + ' is already being created. Wait for that request to finish before submitting another one.');
                return;
            }
            const engine = getRoleEngine();
            const metadata = {
                action: editing ? 'UPDATE_USER' : 'ADD_USER',
                targetId: editing ? user.id : '',
                targetName: payload.name || formatName(user?.name || ''),
                targetRole: payload.role || user?.role || 'USER',
                summary: (editing ? 'UPDATE USER · ' : 'ADD USER · ') + formatName(payload.name || user?.name || '')
            };
            const submitButton = event.currentTarget.querySelector('[type="submit"]');
            setButtonLoading(submitButton, 'Submitting');
            try {
                await saveExtension();
                await runNetworkOperation(editing ? 'Updating user' : 'Creating user', async () => {
                    if (!editing) return engine.addUser(payload);
                    const result = await engine.editUser(user.id, payload);
                    if (payload.password) await context.api.setUserPassword(user.id, payload.password);
                    return result;
                }, metadata);
                close();
            } catch (error) {
                submitButton.disabled = false;
                submitButton.removeAttribute('aria-busy');
                submitButton.classList.remove('yd-button-loading');
                submitButton.textContent = editing ? 'Save Changes' : 'Create User';
                showMessageDialog('Unable to submit user request', error?.data?.message || error?.message || 'The request could not be submitted.');
            }
        });
    };

    let activeMessageDialog = null;
    const showMessageDialog = (title, message, type = 'error') => {
        if (!isCurrentUI()) return;
        const root = document.getElementById(CONFIG.ID);
        if (!root) return;
        const computed = getComputedStyle(root);
        const variables = [...computed].filter(name => name.startsWith('--'));
        if (activeMessageDialog?.isConnected) {
            const section = activeMessageDialog.querySelector('.yd-message-modal');
            const heading = section?.querySelector('h3');
            const body = section?.querySelector('[data-message-details]');
            if (heading && body) {
                const entry = document.createElement('p');
                entry.textContent = title + ': ' + message;
                body.appendChild(entry);
                heading.textContent = 'Multiple Dashboard Messages';
            }
            return;
        }
        const overlay = document.createElement('div');
        overlay.className = 'yd-modal-backdrop';
        variables.forEach(name => overlay.style.setProperty(name, computed.getPropertyValue(name)));
        const icon = type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation';
        overlay.innerHTML = '<section class="yd-modal yd-confirm-modal yd-message-modal" role="dialog" aria-modal="true"><div class="yd-message-icon ' + escapeHTML(type) + '"><i class="yd-fa-icon fa-solid ' + icon + '"></i></div><h3>' + escapeHTML(title) + '</h3><div data-message-details><p>' + escapeHTML(message) + '</p></div><div class="yd-modal-actions"><button type="button" class="yd-primary" data-message-close>OK</button></div></section>';
        overlay.querySelectorAll('i.fa-solid, i.fas, i.fa-regular, i.far, i.fa-brands, i.fab').forEach(icon => icon.classList.add('yd-fa-icon'));
        overlay.setAttribute('data-yd-screenshot-exclude', 'true');
        globalExclusionRegister(overlay);
        document.body.appendChild(overlay);
        activeMessageDialog = overlay;
        const closeButton = overlay.querySelector('[data-message-close]');
        const close = () => {
            overlay.remove();
            if (activeMessageDialog === overlay) activeMessageDialog = null;
            document.removeEventListener('keydown', onKeydown, true);
        };
        const onKeydown = event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            close();
        };
        closeButton?.addEventListener('click', close);
        overlay.addEventListener('click', event => {
            if (event.target === overlay) close();
        });
        document.addEventListener('keydown', onKeydown, true);
        closeButton?.focus();
    };

    let activeDashboardConfirmDialog = null;
    const showDashboardConfirm = options => new Promise(resolve => {
        if (activeDashboardConfirmDialog?.isConnected) activeDashboardConfirmDialog.remove();
        const root = document.getElementById(CONFIG.ID);
        const computed = root ? getComputedStyle(root) : null;
        const overlay = document.createElement('div');
        overlay.className = 'yd-modal-backdrop';
        if (computed) [...computed].filter(name => name.startsWith('--')).forEach(name => overlay.style.setProperty(name, computed.getPropertyValue(name)));
        const details = Array.isArray(options.details) ? options.details : [];
        const rows = details.map(item => '<li><span>' + escapeHTML(item.label) + '</span><strong>' + escapeHTML(item.value) + '</strong></li>').join('');
        const danger = options.danger === true;
        overlay.innerHTML = '<section class="yd-modal yd-confirm-modal yd-dashboard-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="yd-dashboard-confirm-title"><div class="yd-message-icon ' + (danger ? 'error' : 'success') + '"><i class="yd-fa-icon fa-solid ' + (danger ? 'fa-triangle-exclamation' : 'fa-circle-question') + '"></i></div><h3 id="yd-dashboard-confirm-title">' + escapeHTML(options.title || 'Confirm Action') + '</h3><p>' + escapeHTML(options.message || 'Are you sure you want to continue?') + '</p>' + (rows ? '<ul class="yd-dashboard-confirm-details">' + rows + '</ul>' : '') + '<div class="yd-modal-actions"><button type="button" class="yd-secondary" data-confirm-cancel>' + escapeHTML(options.cancelLabel || 'Cancel') + '</button><button type="button" class="yd-primary' + (danger ? ' yd-confirm-danger' : '') + '" data-confirm-accept>' + escapeHTML(options.confirmLabel || 'Confirm') + '</button></div></section>';
        overlay.querySelectorAll('i.fa-solid, i.fas, i.fa-regular, i.far').forEach(icon => icon.classList.add('yd-fa-icon'));
        overlay.setAttribute('data-yd-screenshot-exclude', 'true');
        globalExclusionRegister(overlay);
        document.body.appendChild(overlay);
        activeDashboardConfirmDialog = overlay;
        const finish = value => {
            overlay.remove();
            document.removeEventListener('keydown', onKeydown, true);
            if (activeDashboardConfirmDialog === overlay) activeDashboardConfirmDialog = null;
            resolve(value);
        };
        const onKeydown = event => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            finish(false);
        };
        overlay.querySelector('[data-confirm-cancel]').addEventListener('click', () => finish(false));
        overlay.querySelector('[data-confirm-accept]').addEventListener('click', () => finish(true));
        overlay.addEventListener('click', event => { if (event.target === overlay) finish(false); });
        document.addEventListener('keydown', onKeydown, true);
        overlay.querySelector('[data-confirm-accept]').focus();
    });

    let activePortalDeleteDialog = null;
    const showPortalDeleteDialog = targetUserId => {
        if (context?.userRole !== 'SUPER_ADMIN') return;
        const target = getPortalManagementUsers().find(user => String(user.id || '').trim().toUpperCase() === targetUserId);
        if (!target) {
            showMessageDialog('User Not Found', 'Select an active user before deleting portal accounts.');
            return;
        }
        if (activePortalDeleteDialog?.isConnected) activePortalDeleteDialog.remove();
        const root = document.getElementById(CONFIG.ID);
        const computed = root ? getComputedStyle(root) : null;
        const overlay = document.createElement('div');
        overlay.className = 'yd-modal-backdrop';
        if (computed) [...computed].filter(name => name.startsWith('--')).forEach(name => overlay.style.setProperty(name, computed.getPropertyValue(name)));
        overlay.innerHTML = '<section class="yd-modal yd-confirm-modal yd-portal-delete-modal" role="dialog" aria-modal="true" aria-labelledby="yd-portal-delete-title"><h3 id="yd-portal-delete-title">Delete All Portal Accounts</h3><p>All portal accounts assigned to <strong>' + escapeHTML(formatName(target.name)) + ' (' + escapeHTML(targetUserId) + ')</strong> will be permanently deleted.</p><form id="yd-portal-delete-form"><div class="yd-field"><label for="yd-portal-delete-password">SUPER ADMIN Password</label><input class="yd-input" id="yd-portal-delete-password" type="password" autocomplete="new-password" required></div><div class="yd-field"><label for="yd-portal-delete-password-confirm">Confirm SUPER ADMIN Password</label><input class="yd-input" id="yd-portal-delete-password-confirm" type="password" autocomplete="new-password" required></div><p id="yd-portal-delete-error" role="alert" style="min-height:18px;color:#b42318;font-size:12px;margin:8px 0 0"></p><div class="yd-modal-actions"><button type="button" class="yd-secondary" data-portal-delete-cancel>Cancel</button><button type="submit" class="yd-primary" style="background:#b42318;border-color:#b42318">Delete All</button></div></form></section>';
        overlay.setAttribute('data-yd-screenshot-exclude', 'true');
        globalExclusionRegister(overlay);
        document.body.appendChild(overlay);
        activePortalDeleteDialog = overlay;
        syncInputSurfaceBackgrounds(overlay);
        const form = overlay.querySelector('#yd-portal-delete-form');
        const password = overlay.querySelector('#yd-portal-delete-password');
        const confirmation = overlay.querySelector('#yd-portal-delete-password-confirm');
        const error = overlay.querySelector('#yd-portal-delete-error');
        const submit = form.querySelector('[type="submit"]');
        const close = () => {
            overlay.remove();
            if (activePortalDeleteDialog === overlay) activePortalDeleteDialog = null;
        };
        overlay.querySelector('[data-portal-delete-cancel]').addEventListener('click', close);
        overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const first = String(password.value || '');
            const second = String(confirmation.value || '');
            if (!first || !second) {
                error.textContent = 'Enter the password in both fields.';
                return;
            }
            if (first !== second) {
                error.textContent = 'The two passwords do not match.';
                confirmation.focus();
                return;
            }
            submit.disabled = true;
            submit.setAttribute('aria-busy', 'true');
            submit.innerHTML = '<span class="yd-control-spinner"></span><span>Deleting...</span>';
            error.textContent = '';
            try {
                const api = context?.api || page.YODAWY_API_ENGINE;
                const result = await api?.deletePortalAccountsForUser?.(targetUserId, first, second);
                if (result?.success !== true) throw new Error(result?.error || 'Portal account deletion failed.');
                close();
                portalManagementAccounts = null;
                if (targetUserId === currentUserIdForPortals()) portalAccounts = null;
                await loadPortalManagementAccounts(true);
                render();
                showMessageDialog('Portal Accounts Deleted', 'User: ' + targetUserId + '\nDeleted accounts: ' + result.deleted, 'success');
            } catch (cause) {
                error.textContent = cause?.message || 'Unable to delete portal accounts.';
                submit.disabled = false;
                submit.removeAttribute('aria-busy');
                submit.innerHTML = 'Delete All';
            }
        });
        password.focus();
    };

    const collectSiteAccessForm = () => {
        const root = document.getElementById(CONFIG.ID);
        const rows = [...(root?.querySelectorAll('.yd-site-row') || [])];
        return {
            enabled: root?.querySelector('#yd-site-access-enabled')?.checked === true,
            sites: rows.map(row => {
                const field = name => row.querySelector('[data-site-field="' + name + '"]');
                const protocol = field('protocol')?.value || 'https:';
                return {
                    host: field('host')?.value || '',
                    enabled: field('enabled')?.checked === true,
                    protocols: protocol === 'both' ? ['https:', 'http:'] : [protocol],
                    paths: String(field('paths')?.value || '').split(',').map(item => item.trim()).filter(Boolean)
                };
            })
        };
    };

    const runAction = async (action, button) => {
        try {
            const access = getRoleAccess();
            if (!access.actions.includes(action)) throw new Error('This action is not available for your role.');
            if (action === 'toggle-permission' && button?.dataset.field === 'forcedState' && context.userRole !== 'SUPER_ADMIN') {
                throw new Error('Forced State can only be managed by SUPER ADMIN.');
            }
            if (action === 'refresh-insurance-passwords') {
                insurancePasswords = null;
                await loadInsurancePasswords(true, false);
                render();
                showNotice('Insurance credentials refreshed.');
                return;
            } else if (action === 'toggle-insurance-password') {
                const provider = String(button?.dataset.provider || '');
                const input = document.getElementById('yd-insurance-password-' + provider);
                if (!input) return;
                input.type = input.type === 'password' ? 'text' : 'password';
                revealedInsuranceProviders[input.type === 'text' ? 'add' : 'delete'](provider);
                button.innerHTML = '<i class="yd-fa-icon fa-solid ' + (input.type === 'text' ? 'fa-eye-slash' : 'fa-eye') + '"></i>';
                button.title = input.type === 'text' ? 'Hide password' : 'Show password';
                button.setAttribute('aria-label', button.title);
                return;
            } else if (action === 'save-insurance-password' || action === 'apply-all-insurance-passwords') {
                const provider = String(button?.dataset.provider || '').trim();
                const username = String(document.getElementById('yd-insurance-username-' + provider)?.value || '').trim();
                const password = String(document.getElementById('yd-insurance-password-' + provider)?.value || '');
                const applyToAll = action === 'apply-all-insurance-passwords';
                if (applyToAll && context.userRole !== 'SUPER_ADMIN') throw new Error('Only SUPER ADMIN can update insurance credentials for all users.');
                const hasSavedPassword = insurancePasswords?.[provider]?.hasPassword === true;
                if (!provider || !username || (!password && !hasSavedPassword)) throw new Error('Username and password are required when no saved password exists.');
                if (applyToAll) {
                    const accepted = await showDashboardConfirm({
                        title: 'Update For All Users',
                        message: 'This will replace the shared ' + provider.replaceAll('_', ' ') + ' credentials for every user and remove existing personal overrides for this company. Continue?',
                        confirmLabel: 'Update For All Users',
                        cancelLabel: 'Cancel',
                        danger: true
                    });
                    if (!accepted) return;
                }
                const original = button?.innerHTML || '';
                setButtonLoading(button, applyToAll ? 'Updating' : 'Saving');
                try {
                    const result = await context.api.saveInsurancePassword({ provider, username, password, applyToAll });
                    if (result?.success !== true) throw new Error(result?.error || 'Insurance credentials were not saved.');
                    insurancePasswordDrafts.delete(provider);
                    revealedInsuranceProviders.delete(provider);
                    await loadInsurancePasswords(true, false);
                    render();
                    showNotice(applyToAll ? provider.replaceAll('_', ' ') + ' credentials updated for ' + result.affectedUsers + ' users.' : provider.replaceAll('_', ' ') + ' personal credentials saved.');
                } catch (error) {
                    if (button?.isConnected) {
                        button.disabled = false;
                        button.removeAttribute('aria-busy');
                        button.classList.remove('yd-button-loading');
                        button.innerHTML = original;
                    }
                    throw error;
                }
                return;
            } else if (action === 'use-shared-insurance-password') {
                const provider = String(button?.dataset.provider || '').trim();
                const accepted = await showDashboardConfirm({
                    title: 'Use Shared Credentials',
                    message: 'Your personal ' + provider.replaceAll('_', ' ') + ' override will be removed. You will use the shared credentials instead.',
                    confirmLabel: 'Use Shared',
                    cancelLabel: 'Cancel'
                });
                if (!accepted) return;
                const original = button?.innerHTML || '';
                setButtonLoading(button, 'Updating');
                try {
                    const result = await context.api.resetInsurancePasswordToShared(provider);
                    if (result?.success !== true) throw new Error(result?.error || 'Unable to switch to shared credentials.');
                    insurancePasswordDrafts.delete(provider);
                    revealedInsuranceProviders.delete(provider);
                    await loadInsurancePasswords(true, false);
                    render();
                    showNotice(result.hasSharedDefault ? 'Shared credentials are now active.' : 'Personal credentials removed. No shared default is configured.');
                } catch (error) {
                    if (button?.isConnected) {
                        button.disabled = false;
                        button.removeAttribute('aria-busy');
                        button.classList.remove('yd-button-loading');
                        button.innerHTML = original;
                    }
                    throw error;
                }
                return;
            } else if (action === 'add-site') {
                if (!Array.isArray(siteAccessSites)) siteAccessSites = [];
                if (siteAccessLoaded) siteAccessSites = collectSiteAccessForm().sites;
                siteAccessSites.push({ host: '', enabled: true, protocols: ['https:'], paths: ['/*'] });
                siteAccessError = '';
                render();
                return;
            } else if (action === 'remove-site') {
                siteAccessSites = collectSiteAccessForm().sites;
                const index = Number(button?.dataset.index);
                if (Number.isInteger(index) && index >= 0) siteAccessSites.splice(index, 1);
                render();
                return;
            } else if (action === 'reload-site-access') {
                siteAccessLoaded = false;
                siteAccessSites = null;
                await loadSiteAccess();
                return;
            } else if (action === 'save-site-access') {
                if (siteAccessSaving) return;
                const form = collectSiteAccessForm();
                const sites = form.sites;
                const enabled = form.enabled;
                siteAccessSaving = true;
                setButtonLoading(button, 'Saving');
                try {
                    const result = await apiRequest('/api/dashboard/site-access', { method: 'PUT', body: { enabled, sites } });
                    if (result?.success !== true || !result.config) throw new Error('Website settings were not saved.');
                    siteAccessEnabled = result.config.enabled === true;
                    siteAccessSites = result.config.sites || [];
                    siteAccessLoaded = true;
                    siteAccessError = '';
                    showNotice('Website access rules saved successfully.');
                    render();
                } catch (error) {
                    showMessageDialog('Website Settings Not Saved', error?.message || 'Unable to save website rules.');
                    if (button?.isConnected) {
                        button.disabled = false;
                        button.removeAttribute('aria-busy');
                        button.classList.remove('yd-button-loading');
                    }
                } finally {
                    siteAccessSaving = false;
                }
                return;
            }
            if (action === 'refresh-connection') {
                if (button?.disabled) return;
                if (button) {
                    button.disabled = true;
                    button.setAttribute('aria-busy', 'true');
                    const icon = button.querySelector('.yd-action-icon');
                    const label = button.querySelector('b');
                    if (icon) icon.innerHTML = '<span class="yd-control-spinner"></span>';
                    if (label) label.textContent = 'Refresh';
                }
                showNotice('Refreshing dashboard files, data and available tools...');
                trackBackground(refresh().catch(error => showMessageDialog('Dashboard Refresh Failed', error?.message || 'Unable to refresh the dashboard.')).finally(() => {
                    if (button?.isConnected) {
                        button.disabled = false;
                        button.removeAttribute('aria-busy');
                button.classList.remove('yd-button-loading');
                        const icon = button.querySelector('.yd-action-icon');
                        const label = button.querySelector('b');
                        if (icon) icon.innerHTML = '<i class="yd-fa-icon fa-solid fa-arrow-rotate-right"></i>';
                        if (label) label.textContent = 'Refresh';
                    }
                }), { label: 'Refreshing Dashboard', location: 'Dashboard', stage: 'Refreshing files, data and tools' });
            } else if (action === 'save-settings') {
                const updated = context.settings.getSettings();
                delete updated.displayName;
                updated.startPage = document.getElementById(CONFIG.ID).querySelector('#yd-start-page')?.value || 'tools';
                setButtonLoading(button, 'Saving');
                showNotice('Saving personal dashboard settings in the background...');
                trackBackground((async () => {
                    try {
                        await context.settings.save(updated);
                        try {
                            await appendNetworkActivity({
                                action: 'UPDATE_DASHBOARD_SETTINGS',
                                summary: 'UPDATE DASHBOARD SETTINGS'
                            });
                            showNotice('Personal settings saved and activity log recorded.');
                        } catch (error) {
                            showMessageDialog('Settings Saved · Activity Not Logged', 'Your personal settings were saved successfully, but activity log could not be recorded: ' + (error?.message || 'Unknown error.'));
                        }
                        render();
                    } catch (error) {
                        render();
                        showMessageDialog('Settings Not Saved', error?.message || 'Unable to save personal settings.');
                    }
                })(), { label: 'Saving Personal Settings', location: 'Settings', stage: 'Saving preferences and recording activity log' });
            } else if (action === 'change-password') {
                const currentPassword = document.getElementById('yd-current-password')?.value || '';
                const newPassword = document.getElementById('yd-new-password')?.value || '';
                const confirmPassword = document.getElementById('yd-confirm-password')?.value || '';
                if (!context.cloudAuth?.changePassword) throw new Error('Cloud password service is not connected yet.');
                if (!newPassword) throw new Error('New password is required.');
                if (newPassword !== confirmPassword) throw new Error('New password confirmation does not match.');
                const originalPasswordButton = button?.innerHTML || '';
                setButtonLoading(button, 'Updating');
                try {
                    await context.cloudAuth.changePassword(currentPassword, newPassword);
                    showMessageDialog('Password Updated', 'Your password has been changed. Sign in again with your new password.');
                    context.auth?.logout?.();
                    setTimeout(() => page.location.reload(), 1200);
                    return;
                } catch (error) {
                    if (button?.isConnected) {
                        button.disabled = false;
                        button.removeAttribute('aria-busy');
                        button.classList.remove('yd-button-loading');
                        button.innerHTML = originalPasswordButton;
                    }
                    throw error;
                }
            } else if (action === 'toggle-my-tool') {
                const toolId = button.dataset.tool;
                const nextEnabled = button.dataset.enabled !== 'true';
                if (pendingLocalTools.has(toolId)) return;
                pendingLocalTools.set(toolId, { label: nextEnabled ? 'Enabling' : 'Disabling', enabled: nextEnabled });
                button.classList.toggle('on', nextEnabled);
                button.setAttribute('aria-checked', String(nextEnabled));
                await new Promise(resolve => requestAnimationFrame(resolve));
                render();
                showNotice((nextEnabled ? 'Enabling ' : 'Disabling ') + toolId + '...');
                trackBackground((async () => {
                    try {
                        if (nextEnabled) await context.settings.enableTool(toolId);
                        else await context.settings.disableTool(toolId);
                        await context.tools.syncTool(toolId);
                        if (context.userRole === 'SUPER_ADMIN') {
                            try { await context.api.refresh(); } catch {}
                        }
                        try {
                            const toolName = getTools().find(tool => String(tool.id) === String(toolId))?.name || toolId;
                            await appendNetworkActivity({
                                action: nextEnabled ? 'ENABLE_TOOL' : 'DISABLE_TOOL',
                                toolId,
                                toolName,
                                summary: (nextEnabled ? 'ENABLE TOOL · ' : 'DISABLE TOOL · ') + toolName
                            });
                            pendingLocalTools.delete(toolId);
                            render();
                            showNotice('Tool setting saved and activity log recorded.');
                        } catch (error) {
                            pendingLocalTools.delete(toolId);
                            render();
                            showMessageDialog('Tool Updated · Activity Not Logged', 'The tool state was saved successfully, but activity log could not be recorded: ' + (error?.message || 'Unknown error.'));
                        }
                    } catch (error) {
                        pendingLocalTools.delete(toolId);
                        render();
                        showMessageDialog('Tool Update Failed', error?.message || 'Unable to update this tool.');
                    }
                })(), { label: (nextEnabled ? 'Enabling ' : 'Disabling ') + (getTools().find(tool => String(tool.id) === String(toolId))?.name || toolId), location: 'Tools · ' + toolId, stage: 'Updating personal tool settings and synchronizing the module' });
            } else if (action === 'add-user') {
                openUserModal();
            } else if (action === 'edit-user') {
                if (getPendingUser({ id: button.dataset.id })) return;
                openUserModal(getUsers().find(user => user.id === button.dataset.id));
            } else if (action === 'view-user-password') {
                if (context.userRole !== 'SUPER_ADMIN' || getPendingUser({ id: button.dataset.id })) return;
                setButtonLoading(button, 'Loading');
                try {
                    await openUserPasswordModal(getUsers().find(user => String(user.id).toUpperCase() === String(button.dataset.id).toUpperCase()));
                } finally {
                    if (button.isConnected) {
                        button.disabled = false;
                        button.removeAttribute('aria-busy');
                        button.classList.remove('yd-button-loading');
                    }
                }
            } else if (action === 'delete-user') {
                const user = getUsers().find(item => String(item.id).toUpperCase() === String(button.dataset.id).toUpperCase());
                if (getPendingUser(user)) return;
                openConfirmDialog('Delete User', 'Delete ' + formatName(user?.name || button.dataset.id) + '? This request will be processed through the dashboard queue.', 'Delete User', () => {
                    const metadata = { action: 'DELETE_USER', targetId: button.dataset.id, targetName: formatName(user?.name || button.dataset.id), summary: 'DELETE USER · ' + formatName(user?.name || button.dataset.id) };
                    return runNetworkOperation('Deleting user', () => getRoleEngine().deleteUser(button.dataset.id), metadata);
                });
            } else if (action === 'toggle-visibility-bulk') {
                const mode = String(button.dataset.mode || '');
                const engine = getRoleEngine();
                const users = getVisibilityUsers();
                const tools = getTools();
                const visibility = { ...(engine?.getVisibility?.() || {}), ...Object.fromEntries(optimisticVisibility) };
                if (mode === 'ALL_USERS') {
                    const toolId = String(button.dataset.tool || '').trim();
                    const tool = tools.find(item => String(item.id) === toolId);
                    if (!tool || button.disabled || getPendingVisibility(toolId) || users.some(user => getPendingUser(user))) return;
                    const currentRecord = visibility[toolId] || { visibility: 'PRIVATE', allowedUsers: [] };
                    const currentAllowed = users.length > 0 && users.every(user => {
                        const userId = String(user.id || '').trim().toUpperCase();
                        return currentRecord.visibility === 'PUBLIC' || (currentRecord.visibility === 'SELECTED_USERS' && (currentRecord.allowedUsers || []).some(id => String(id).trim().toUpperCase() === userId));
                    });
                    const nextEnabled = !currentAllowed;
                    const updatedRecord = nextEnabled
                        ? { visibility: 'PUBLIC', allowedUsers: [] }
                        : { visibility: 'SELECTED_USERS', allowedUsers: [] };
                    optimisticVisibility.set(toolId, updatedRecord);
                    pendingVisibilitySubmissions.add(toolId + ':*');
                    render();
                    const metadata = {
                        action: 'UPDATE_VISIBILITY',
                        targetToolIds: [toolId],
                        summary: 'UPDATE VISIBILITY · ALL USERS · ' + tool.name + ' · ' + (nextEnabled ? 'ACCESS ENABLED' : 'ACCESS DISABLED')
                    };
                    try {
                        await runNetworkOperation((nextEnabled ? 'Enabling' : 'Disabling') + ' all users for ' + tool.name, () =>
                            engine.setToolVisibility(toolId, updatedRecord), metadata
                        );
                    } finally {
                        pendingVisibilitySubmissions.delete(toolId + ':*');
                        render();
                    }
                } else if (mode === 'ALL_TOOLS') {
                    const userId = String(button.dataset.user || '').trim().toUpperCase();
                    const user = users.find(item => String(item.id || '').trim().toUpperCase() === userId);
                    if (!user || String(user.status || '').toLowerCase() !== 'active' || button.disabled || getPendingUser(user) || tools.some(tool => getPendingVisibility(String(tool.id), userId))) return;
                    const nextEnabled = button.dataset.enabled !== 'true';
                    const userIds = users.map(item => String(item.id || '').trim().toUpperCase());
                    const changes = [];
                    for (const tool of tools) {
                        const toolId = String(tool.id);
                        const currentRecord = visibility[toolId] || { visibility: 'PRIVATE', allowedUsers: [] };
                        const currentAllowed = currentRecord.visibility === 'PUBLIC' ||
                            (currentRecord.visibility === 'SELECTED_USERS' && (currentRecord.allowedUsers || []).some(id => String(id).trim().toUpperCase() === userId));
                        if (currentAllowed === nextEnabled) continue;
                        const allowedUsers = new Set(currentRecord.visibility === 'PUBLIC'
                            ? userIds
                            : currentRecord.visibility === 'SELECTED_USERS'
                                ? (currentRecord.allowedUsers || []).map(id => String(id).trim().toUpperCase())
                                : []);
                        if (nextEnabled) allowedUsers.add(userId);
                        else allowedUsers.delete(userId);
                        changes.push({ tool, toolId, record: { visibility: 'SELECTED_USERS', allowedUsers: [...allowedUsers] } });
                    }
                    if (!changes.length) {
                        showNotice('All tools already have the requested access state for ' + formatName(user.name) + '.');
                        return;
                    }
                    changes.forEach(({ toolId, record }) => {
                        optimisticVisibility.set(toolId, record);
                        pendingVisibilitySubmissions.add(toolId + ':' + userId);
                    });
                    render();
                    const visibilityChanges = Object.fromEntries(changes.map(({ toolId, record }) => [toolId, record]));
                    const targetToolIds = changes.map(({ toolId }) => toolId);
                    const metadata = {
                        action: 'UPDATE_VISIBILITY',
                        targetId: userId,
                        targetName: formatName(user.name || userId),
                        targetToolIds,
                        summary: 'UPDATE VISIBILITY · ALL TOOLS · ' + formatName(user.name || userId) + ' · ' + targetToolIds.length + ' TOOLS · ' + (nextEnabled ? 'ACCESS ENABLED' : 'ACCESS DISABLED')
                    };
                    try {
                        await runNetworkOperation((nextEnabled ? 'Enabling' : 'Disabling') + ' all ' + targetToolIds.length + ' tools for ' + formatName(user.name || userId), () =>
                            engine.updateVisibility(visibilityChanges, { targetToolIds }), metadata
                        );
                        showNotice('ALL TOOLS access ' + (nextEnabled ? 'enabled' : 'disabled') + ' for ' + formatName(user.name || userId) + '.');
                    } finally {
                        targetToolIds.forEach(toolId => pendingVisibilitySubmissions.delete(toolId + ':' + userId));
                        render();
                    }
                }
            } else if (action === 'toggle-visibility') {
                const toolId = String(button.dataset.tool || '').trim();
                const userId = String(button.dataset.user || '').trim().toUpperCase();
                const engine = getRoleEngine();
                const user = getVisibilityUsers().find(item => String(item.id || '').trim().toUpperCase() === userId);
                const tool = getTools().find(item => String(item.id || '').trim() === toolId);
                if (!tool || !user || button.disabled || getPendingVisibility(toolId, userId) || getPendingUser(user)) return;
                const currentRecord = optimisticVisibility.get(toolId) || (engine?.getVisibility?.() || {})[toolId] || { visibility: 'PRIVATE', allowedUsers: [] };
                const allowedUsers = new Set(currentRecord.visibility === 'PUBLIC'
                    ? getVisibilityUsers().map(item => String(item.id || '').trim().toUpperCase())
                    : (currentRecord.allowedUsers || []).map(id => String(id).trim().toUpperCase()));
                const currentAllowed = currentRecord.visibility === 'PUBLIC' || allowedUsers.has(userId);
                const nextAllowed = !currentAllowed;
                if (nextAllowed) allowedUsers.add(userId);
                else allowedUsers.delete(userId);
                const updatedRecord = { visibility: 'SELECTED_USERS', allowedUsers: [...allowedUsers] };
                optimisticVisibility.set(toolId, updatedRecord);
                pendingVisibilitySubmissions.add(toolId + ':' + userId);
                render();
                const metadata = {
                    action: 'UPDATE_VISIBILITY',
                    targetId: userId,
                    targetName: formatName(user.name || userId),
                    targetToolIds: [toolId],
                    summary: 'UPDATE VISIBILITY · ' + tool.name + ' · ' + formatName(user.name || userId) + ' · ' + (nextAllowed ? 'ACCESS ENABLED' : 'ACCESS DISABLED')
                };
                try {
                    await runNetworkOperation('Updating visibility for ' + formatName(user.name || userId), () =>
                        engine.setToolVisibility(toolId, updatedRecord), metadata
                    );
                } finally {
                    pendingVisibilitySubmissions.delete(toolId + ':' + userId);
                    render();
                }
            } else if (action === 'toggle-permission') {
                if (button.dataset.bulk === 'true') {
                    const field = button.dataset.field || 'granted';
                    const userId = button.dataset.user;
                    if (button.disabled || getPendingUser({ id: userId })) return;
                    if (field === 'forcedState' && context.userRole !== 'SUPER_ADMIN') throw new Error('Forced State can only be managed by SUPER ADMIN.');
                    const engine = getRoleEngine();
                    const tools = engine?.getTools?.() || [];
                    const permissions = engine?.getPermissions?.() || {};
                    const userPermissions = permissions[userId] || {};
                    const nextValue = button.dataset.value !== 'true';
                    const user = getUsers().find(item => String(item.id).toUpperCase() === String(userId).toUpperCase());
                    const targets = tools.filter(tool => {
                        const pending = getPendingPermission(userId, tool.id);
                        const record = userPermissions[tool.id] || {};
                        const current = pending?.permissionField === field && typeof pending.permissionValue === 'boolean' ? pending.permissionValue : record[field] === true;
                        return !pending && current !== nextValue;
                    });
                    if (!targets.length) {
                        showNotice('All tools already have the selected state.');
                        return;
                    }
                    button.disabled = true;
                    button.classList.add('is-loading');
                    button.setAttribute('aria-busy', 'true');
                    pendingPermissionBulk.add(userId);
                    render();
                    try {
                        const api = context?.api || page.YODAWY_API_ENGINE;
                        if (typeof api?.request !== 'function') throw new Error('Cloudflare permissions API is unavailable.');
                        const permissionChanges = Object.fromEntries(targets.map(tool => [String(tool.id), { [field]: nextValue }]));
                        const result = await apiRequest('/api/dashboard/permissions', { method: 'PUT', body: { permissions: { [userId]: permissionChanges } } });
                        if (result?.success !== true) throw new Error(result?.error || 'Bulk permissions were not saved.');
                        await api.refresh();
                        await Promise.all([context.permissions?.load?.(), engine?.refresh?.()]);
                        const actionLabel = field === 'forcedState' ? (nextValue ? 'FORCED STATE ON' : 'FORCED STATE OFF') : (nextValue ? 'PERMITTED' : 'ACCESS REVOKED');
                        await appendNetworkActivity({ action: 'BULK_MODIFY_TOOL_PERMISSION', summary: 'BULK ' + actionLabel + ' · ' + targets.length + ' TOOLS · ' + formatName(user?.name || userId) });
                        showNotice(targets.length + ' tool permissions updated successfully.');
                    } finally {
                        pendingPermissionBulk.delete(userId);
                        if (isCurrentUI()) render();
                    }
                } else {
                const field = button.dataset.field || 'granted';
                const userId = button.dataset.user;
                const toolId = button.dataset.tool;
                if (getPendingPermission(userId, toolId) || getPendingUser({ id: userId }) || button.disabled) return;
                const current = button.dataset.value !== undefined ? button.dataset.value === 'true' : button.dataset.granted === 'true';
                const nextValue = !current;
                const user = getUsers().find(item => String(item.id).toUpperCase() === String(userId).toUpperCase());
                const metadata = {
                    action: 'MODIFY_TOOL_PERMISSION',
                    targetId: userId,
                    targetName: formatName(user?.name || userId),
                    targetToolId: toolId,
                    targetToolIds: [toolId],
                    permissionField: field,
                    permissionValue: nextValue,
                    summary: 'MODIFY TOOL PERMISSION · ' + (field === 'forcedState' ? (nextValue ? 'FORCED STATE ON' : 'FORCED STATE OFF') : (nextValue ? 'PERMITTED' : 'ACCESS REVOKED')) + ' · ' + toolId + ' · ' + formatName(user?.name || userId)
                };
                button.dataset.value = String(nextValue);
                button.classList.toggle('on', nextValue);
                button.setAttribute('aria-checked', String(nextValue));
                if (button.classList.contains('yd-switch')) {
                    button.disabled = true;
                    button.classList.add('is-loading');
                    button.setAttribute('aria-busy', 'true');
                } else setButtonLoading(button, 'Saving');
                await runNetworkOperation(field === 'forcedState' ? 'Updating forced state' : 'Updating tool access', () =>
                    getRoleEngine().setToolPermission(userId, toolId, { [field]: nextValue }), metadata
                );
                            }
            } else if (action === 'save-allowed-users') {
                const toolId = button.dataset.tool;
                const draft = visibilityDraft;
                if (!draft || draft.toolId !== toolId) throw new Error('No allowed-user changes are available to apply.');
                if (getPendingVisibility(toolId)) return;
                const record = draft.allUsers
                    ? { visibility: 'PUBLIC', allowedUsers: [] }
                    : { visibility: 'SELECTED_USERS', allowedUsers: [...draft.allowedUsers] };
                optimisticVisibility.set(toolId, record);
                pendingVisibilitySubmissions.add(toolId + ':*');
                visibilityDraft = null;
                openVisibilityToolId = null;
                closeDropdowns(null);
                render();
                const metadata = { action: 'UPDATE_VISIBILITY', targetToolIds: [toolId], summary: 'UPDATE VISIBILITY · ' + toolId };
                try {
                    await runNetworkOperation('Saving allowed users', () => getRoleEngine().setToolVisibility(toolId, record), metadata);
                } finally {
                    pendingVisibilitySubmissions.delete(toolId + ':*');
                    render();
                }
            } else if (action === 'add-announcement') {
                openAnnouncementModal();
            } else if (action === 'edit-announcement') {
                const post = (context.announcements?.getPosts?.() || []).find(item => item.id === button.dataset.id);
                if (!post) throw new Error('Announcement was not found.');
                openAnnouncementModal(post);
            } else if (action === 'delete-announcement') {
                const post = (context.announcements?.getPosts?.() || []).find(item => item.id === button.dataset.id);
                if (!post) throw new Error('Announcement was not found.');
                if ([...pendingAnnouncements.values()].some(item => item.id === post.id)) return;
                openConfirmDialog('Delete Announcement', 'Delete this announcement?', 'Delete', async () => {
                    const queued = await context.announcements.queueDelete(post.id);
                    const actor = context.user || {};
                    const pending = {
                        requestId: queued.requestId,
                        id: post.id,
                        body: post.body,
                        cycle: post.cycle,
                        createdBy: post.createdBy || actor.name || context.userId || 'Dashboard Team',
                        createdById: post.createdById || context.userId || '',
                        createdAt: post.createdAt || queued.createdAt || new Date().toISOString(),
                        updatedAt: queued.createdAt || new Date().toISOString(),
                        status: 'DELETING',
                        action: 'DELETE_ANNOUNCEMENT'
                    };
                    pendingAnnouncements.set(queued.requestId, pending);
                    persistPendingAnnouncements();
                    const transaction = {
                        requestId: queued.requestId,
                        sequence: queued.sequence,
                        requestType: queued.requestType || 'DASHBOARD_ANNOUNCEMENTS_SYNC',
                        action: 'DELETE_ANNOUNCEMENT',
                        status: 'SENT',
                        actorId: String(context.userId || actor.id || actor.userId || '').trim().toUpperCase(),
                        actorName: formatName(actor.name || context.userId || ''),
                        targetId: post.id,
                        summary: 'DELETE ANNOUNCEMENT · ' + String(post.body || '').slice(0, 90),
                        createdAt: queued.createdAt || new Date().toISOString(),
                        updatedAt: queued.createdAt || new Date().toISOString()
                    };
                    persistTransaction(transaction);
                    render();
                    showNotice('Announcement queued for deletion. The card is disabled while it processes.');
                    monitorTransaction(transaction);
                });
            }
        } catch (error) {
            if (button && ['toggle-permission', 'toggle-visibility-bulk'].includes(action)) render();
            showMessageDialog(error?.partial ? 'Bulk Update Partially Submitted' : 'Operation Not Submitted', error?.message || 'The requested operation could not be submitted.');
        }
    };

    const getDropdownMenu = dropdown => dropdown?._ydSelectMenu || dropdown?.querySelector('.ui-select-menu') || null;

    const positionDropdownMenu = dropdown => {
        const menu = getDropdownMenu(dropdown);
        const trigger = dropdown?.querySelector('.ui-select-trigger');
        if (!menu || !trigger || menu.dataset.portal !== 'true') return;
        const rect = trigger.getBoundingClientRect();
        const viewportWidth = document.documentElement.clientWidth;
        const viewportHeight = document.documentElement.clientHeight;
        if (viewportWidth < 1 || viewportHeight < 1) return;
        const width = Math.max(1, Math.min(Math.max(rect.width, 144), viewportWidth - 24));
        menu.style.setProperty('max-height', 'none', 'important');
        const naturalHeight = Math.max(menu.scrollHeight, menu.getBoundingClientRect().height, 80);
        const roomBelow = Math.max(0, viewportHeight - rect.bottom - 12);
        const roomAbove = Math.max(0, rect.top - 12);
        const openAbove = roomBelow < Math.min(naturalHeight, 320) && roomAbove > roomBelow;
        const availableSpace = openAbove ? roomAbove : roomBelow;
        const maxHeight = Math.max(80, Math.min(320, viewportHeight - 24, availableSpace));
        const renderedHeight = Math.min(naturalHeight, maxHeight);
        const left = Math.max(12, Math.min(rect.left, viewportWidth - width - 12));
        const top = openAbove
            ? Math.max(12, rect.top - renderedHeight - 4)
            : Math.max(12, Math.min(rect.bottom + 4, viewportHeight - renderedHeight - 12));
        menu.dataset.openDirection = openAbove ? 'up' : 'down';
        menu.style.setProperty('position', 'fixed', 'important');
        menu.style.setProperty('left', left + 'px', 'important');
        menu.style.setProperty('right', 'auto', 'important');
        menu.style.setProperty('top', top + 'px', 'important');
        menu.style.setProperty('width', width + 'px', 'important');
        menu.style.setProperty('min-width', width + 'px', 'important');
        menu.style.setProperty('max-width', 'calc(100vw - 24px)', 'important');
        menu.style.setProperty('max-height', maxHeight + 'px', 'important');
        menu.style.setProperty('overflow-y', 'auto', 'important');
        menu.style.setProperty('z-index', '2147483647', 'important');
    };

    const openDropdownMenu = dropdown => {
        const menu = getDropdownMenu(dropdown);
        const trigger = dropdown?.querySelector('.ui-select-trigger');
        if (!menu || !trigger) return;
        dropdown._ydSelectMenu = menu;
        menu._ydSelectOwner = dropdown;
        menu.dataset.portal = 'true';
        menu.classList.add('yd-select-portal-menu');
        menu.hidden = false;
        document.body.appendChild(menu);
        syncInputSurfaceBackgrounds(menu);
        positionDropdownMenu(dropdown);
    };

    const closeDropdownMenu = dropdown => {
        const menu = getDropdownMenu(dropdown);
        if (menu) {
            menu.hidden = true;
            menu.removeAttribute('data-portal');
            menu.classList.remove('yd-select-portal-menu');
            menu.style.cssText = '';
            if (menu.parentElement !== dropdown) dropdown.appendChild(menu);
            delete menu._ydSelectOwner;
        }
        dropdown.querySelector('.ui-select-trigger')?.style.removeProperty('anchor-name');
        dropdown.dataset.open = 'false';
        dropdown.classList.remove('open');
        dropdown.querySelector('.ui-select-trigger')?.setAttribute('aria-expanded', 'false');
    };

    const closeDropdowns = except => {
        document.querySelectorAll('#' + CONFIG.ID + ' .ui-select[data-open="true"], body > .yd-modal-backdrop .ui-select[data-open="true"]').forEach(dropdown => {
            if (dropdown === except) return;
            closeDropdownMenu(dropdown);
        });
    };

    const handleAllowedUsersAction = actionButton => {
        if (!getRoleAccess().canManageVisibility) return false;
        if (actionButton?.dataset.action === 'toggle-allowed-user') {
            const toolId = actionButton.dataset.tool;
            const userId = actionButton.dataset.user;
            if (getPendingVisibility(toolId)) return true;
            if (!visibilityDraft || visibilityDraft.toolId !== toolId) visibilityDraft = createVisibilityDraft(toolId);
            if (visibilityDraft.allUsers) {
                visibilityDraft.allowedUsers = new Set(getVisibilityUsers().map(user => String(user.id || '').trim().toUpperCase()));
                visibilityDraft.allUsers = false;
            }
            if (visibilityDraft.allowedUsers.has(userId)) visibilityDraft.allowedUsers.delete(userId);
            else visibilityDraft.allowedUsers.add(userId);
            openVisibilityToolId = toolId;
            refreshAllowedUsersDropdown(toolId);
            return true;
        }
        if (actionButton?.dataset.action === 'cancel-allowed-users') {
            visibilityDraft = null;
            openVisibilityToolId = null;
            closeDropdowns(null);
            return true;
        }
        if (actionButton?.dataset.action === 'save-allowed-users') {
            runAction('save-allowed-users', actionButton);
            return true;
        }
        return false;
    };

    const handleDropdownSelection = (dropdown, actionButton) => {
        const hidden = dropdown?.querySelector('input[type="hidden"]');
        const menu = getDropdownMenu(dropdown);
        if (!dropdown || !hidden || !menu) return;
        const multiple = dropdown.dataset.multiple === 'true';
        const value = String(actionButton.dataset.value ?? '');
        const currentValues = multiple ? (() => {
            try { return JSON.parse(dropdown.dataset.value || '[]').map(String); } catch { return []; }
        })() : [];
        const values = multiple
            ? currentValues.includes(value) ? currentValues.filter(item => item !== value) : [...currentValues, value]
            : [value];
        const options = [...menu.querySelectorAll('.ui-select-option[data-value]')];
        const selectedOptions = options.filter(option => values.includes(String(option.dataset.value)));
        const placeholder = dropdown.dataset.placeholder || 'Select...';
        const label = selectedOptions.map(option => option.querySelector('span')?.textContent.trim() || option.textContent.trim()).join(', ');
        dropdown.dataset.value = multiple ? JSON.stringify(values) : value;
        hidden.value = multiple ? JSON.stringify(values) : value;
        const valueElement = dropdown.querySelector('.ui-select-value');
        if (valueElement) {
            valueElement.textContent = label || placeholder;
            valueElement.dataset.placeholder = String(!label);
        }
        options.forEach(option => {
            const selected = values.includes(String(option.dataset.value));
            option.dataset.selected = String(selected);
            option.setAttribute('aria-selected', String(selected));
            option.classList.toggle('selected', selected);
        });
        if (multiple) positionDropdownMenu(dropdown);
        else closeDropdowns(null);
        dropdown.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { values } }));
    };

    const bindEvents = root => {
        root.addEventListener('change', async event => {
            if (event.target.matches?.('[data-ordered-preset-stage]')) {
                if (!orderedPresetDraft || orderedPresetSaving) return;
                const preset = orderedPresetDraft[orderedPresetTab];
                const stageId = Number(event.target.dataset.orderedPresetStage);
                preset.stages = event.target.checked ? [...new Set([...preset.stages, stageId])] : preset.stages.filter(id => id !== stageId);
                const count = root.querySelector('#yd-ordered-preset-tab-' + orderedPresetTab + ' small');
                if (count) count.textContent = String(preset.stages.length);
                const status = root.querySelector('#yd-ordered-preset-status');
                if (orderedPresetStatus && status) { orderedPresetStatus = ''; status.classList.remove('is-saved'); status.textContent = 'Saved to your personal Dashboard settings.'; }
                return;
            }
            if (event.target.id === 'yd-logs-user-select') {
                selectedLogUserId = String(event.target.value || '').trim().toUpperCase();
                userLogsPage = 1;
                userLogEntries = [];
                userLogsTotal = 0;
                void loadUserLogs();
                return;
            }
            if (event.target.id === 'yd-portal-target-user') {
                selectedPortalUserId = String(event.target.value || '').trim().toUpperCase();
                portalManagementAccounts = null;
                portalManagementAccountsError = '';
                portalManagementRequestToken++;
                portalManagementAccountsLoading = false;
                loadPortalManagementAccounts(true);
                return;
            }
            if (event.target.id === 'yd-portal-accounts-import-file') {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                try {
                    if (!/\.json$/i.test(file.name)) throw new Error('Select a valid JSON file.');
                    if (!Number.isFinite(file.size) || file.size <= 0) throw new Error('The selected file is empty or unreadable.');
                    if (file.size > 256 * 1024) throw new Error('The selected file exceeds the 256 KB limit.');
                    const targetUserId = String(root.querySelector('#yd-portal-target-user')?.value || selectedPortalUserId || '').trim().toUpperCase();
                    if (!/^Q-[0-9]{3,}$/.test(targetUserId)) throw new Error('Select a user before importing the JSON file.');
                    const source = JSON.parse(await file.text());
                    const expected = ['Personal - Linked', 'Non-Personal - Linked', 'Personal - Unlinked', 'Non-Personal - Unlinked'];
                    if (!source || typeof source !== 'object' || !source.groups || typeof source.groups !== 'object' || expected.some(key => !Array.isArray(source.groups[key])) || Object.keys(source.groups).length !== 4) throw new Error('The JSON structure or group names are invalid.');
                    const payload = { targetUserId, groups: source.groups };
                    const groupCounts = expected.map(key => ({ label: key, value: payload.groups[key].length }));
                    const total = groupCounts.reduce((sum, item) => sum + item.value, 0);
                    if (!total || total > 150) throw new Error('The file must contain between 1 and 150 accounts.');
                    const approved = await showDashboardConfirm({
                        title: 'Import Portal Accounts',
                        message: 'Import ' + total + ' accounts for ' + targetUserId + '? Existing usernames will be skipped. Passwords will be encrypted before saving.',
                        details: groupCounts,
                        confirmLabel: 'Import Accounts'
                    });
                    if (!approved) return;
                    const button = root.querySelector('[data-action="import-portal-accounts"]');
                    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); button.innerHTML = '<span class="yd-control-spinner"></span><span>Importing...</span>'; }
                    const api = context?.api || page.YODAWY_API_ENGINE;
                    const result = await api?.importPortalAccounts?.(payload);
                    if (result?.success !== true) throw new Error(result?.error || 'The account import failed.');
                    portalManagementAccounts = null;
                    if (targetUserId === currentUserIdForPortals()) portalAccounts = null;
                    await loadPortalManagementAccounts(true);
                    render();
                    showMessageDialog('Accounts Imported', 'User: ' + targetUserId + '\nAdded: ' + result.created + '\nSkipped: ' + result.skipped + '\nProcessed: ' + result.processed, 'success');
                } catch (error) {
                    showMessageDialog('Import Failed', error?.message || 'Unable to import the selected JSON file.');
                } finally {
                    const button = root.querySelector('[data-action="import-portal-accounts"]');
                    if (button) { button.disabled = false; button.removeAttribute('aria-busy'); button.innerHTML = '<i class="yd-fa-icon fa-solid fa-file-import"></i><span>Import JSON</span>'; }
                }
                return;
            }
            const select = event.target.closest?.('[data-action="split-account-preference"]');
            if (!select || !root.contains(select)) return;
            const selected = String(select.value || '').toUpperCase();
            if (!['PERSONAL', 'ALTERNATIVE'].includes(selected)) return;
            select.disabled = true;
            try {
                const updated = context.settings.getSettings();
                updated.preferences = { ...(updated.preferences || {}), metlifeSplitAccount: selected };
                await context.settings.save(updated);
                showNotice('MetLife Split Account preference saved.');
            } catch (error) {
                showMessageDialog('Preference Not Saved', error?.message || 'Unable to save your Split account preference.');
                render();
            } finally {
                if (select.isConnected) select.disabled = false;
            }
        });

        root.addEventListener('toggle', event => {
            const openedAccordion = event.target.matches?.('details') ? event.target : null;
            if (openedAccordion?.open) {
                root.querySelectorAll('details[open]').forEach(other => {
                    if (other !== openedAccordion && !other.contains(openedAccordion)) other.open = false;
                });
            }
            const userItem = event.target.closest?.('details[data-user-accordion]');
            const toolItem = event.target.closest?.('details[data-tool-accordion]');
            const visibilityUserItem = event.target.closest?.('details[data-visibility-user]');
            const visibilityToolItem = event.target.closest?.('details[data-visibility-tool]');
            if (visibilityUserItem) {
                if (visibilityUserItem.open) {
                    root.querySelectorAll('details[data-visibility-user]').forEach(other => {
                        if (other !== visibilityUserItem && other.open) other.open = false;
                    });
                    visibilityExpandedUsers.clear();
                    visibilityExpandedUsers.add(visibilityUserItem.dataset.visibilityUser);
                } else visibilityExpandedUsers.delete(visibilityUserItem.dataset.visibilityUser);
            }
            if (visibilityToolItem) {
                if (visibilityToolItem.open) {
                    root.querySelectorAll('details[data-visibility-tool]').forEach(other => {
                        if (other !== visibilityToolItem && other.open) other.open = false;
                    });
                    visibilityExpandedTools.clear();
                    visibilityExpandedTools.add(visibilityToolItem.dataset.visibilityTool);
                } else visibilityExpandedTools.delete(visibilityToolItem.dataset.visibilityTool);
            }
            if (userItem) {
                if (userItem.open) {
                    root.querySelectorAll('details[data-user-accordion]').forEach(other => {
                        if (other !== userItem && other.open) other.open = false;
                    });
                    expandedUsers.clear();
                    expandedUsers.add(userItem.dataset.user);
                } else expandedUsers.delete(userItem.dataset.user);
            }
            if (toolItem) {
                if (toolItem.open) {
                    root.querySelectorAll('details[data-tool-accordion]').forEach(other => {
                        if (other !== toolItem && other.open) other.open = false;
                    });
                    expandedTools.clear();
                    expandedTools.add(toolItem.dataset.tool);
                } else expandedTools.delete(toolItem.dataset.tool);
            }
        }, true);

        root.addEventListener('click', async event => {
            const sectionLink = event.target.closest('.yd-portal-section-link');
            if (sectionLink) {
                event.preventDefault();
                const target = root.querySelector(sectionLink.getAttribute('href'));
                if (target) {
                    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    history.replaceState(null, '', sectionLink.getAttribute('href'));
                }
                return;
            }
            const actionButton = event.target.closest('[data-action]');
            const dropdown = event.target.closest('.yd-dropdown');
            if (actionButton?.dataset.action === 'ordered-preset-tab') {
                event.preventDefault();
                orderedPresetTab = Math.min(Math.max(Number(actionButton.dataset.index) || 0, 0), ORDERED_PRESET_COUNT - 1);
                render();
                root.querySelector('#yd-ordered-preset-tab-' + orderedPresetTab)?.focus();
                return;
            }
            if (actionButton?.dataset.action === 'clear-ordered-preset') {
                event.preventDefault();
                if (!orderedPresetDraft || orderedPresetSaving) return;
                orderedPresetDraft[orderedPresetTab] = { name: '', stages: [] };
                orderedPresetStatus = '';
                render();
                return;
            }
            if (actionButton?.dataset.action === 'save-ordered-presets') {
                event.preventDefault();
                await saveOrderedPresets();
                return;
            }
            if (actionButton?.dataset.action === 'copy-portal-value') {
                event.preventDefault();
                event.stopPropagation();
                const account = (portalAccounts || []).find(item => item.id === actionButton.dataset.account);
                const value = account?.[actionButton.dataset.field];
                if (typeof value !== 'string' || !value) return;
                try {
                    await navigator.clipboard.writeText(value);
                    clearTimeout(actionButton._ydCopyTimer);
                    const icon = actionButton.querySelector('i');
                    icon?.classList.remove('fa-clone');
                    icon?.classList.add('fa-check');
                    actionButton.classList.add('is-copied');
                    actionButton.setAttribute('aria-label', 'Copied');
                    actionButton._ydCopyTimer = setTimeout(() => {
                        if (actionButton.isConnected) {
                            icon?.classList.remove('fa-check');
                            icon?.classList.add('fa-clone');
                            actionButton.classList.remove('is-copied');
                            actionButton.setAttribute('aria-label', actionButton.dataset.field === 'username' ? 'Copy username' : 'Copy password');
                        }
                        actionButton._ydCopyTimer = null;
                    }, 1000);
                } catch {
                    showMessageDialog('Copy Failed', 'Unable to copy this value. Check browser clipboard permissions.');
                }
                return;
            }
            if (actionButton?.dataset.action === 'delete-all-portal-accounts') {
                event.preventDefault();
                event.stopPropagation();
                if (context?.userRole !== 'SUPER_ADMIN') return;
                const targetUserId = String(root.querySelector('#yd-portal-target-user')?.value || selectedPortalUserId || '').trim().toUpperCase();
                showPortalDeleteDialog(targetUserId);
                return;
            }
            if (actionButton?.dataset.action === 'import-portal-accounts') {
                event.preventDefault();
                event.stopPropagation();
                if (context?.userRole !== 'SUPER_ADMIN') return;
                root.querySelector('#yd-portal-accounts-import-file')?.click();
                return;
            }
            if (actionButton?.dataset.action === 'refresh-portal-accounts') {
                event.preventDefault();
                event.stopPropagation();
                if (context?.userRole === 'SUPER_ADMIN') {
                    portalManagementAccounts = null;
                    loadPortalManagementAccounts(true);
                } else {
                    portalAccounts = null;
                    loadPortalAccounts(true);
                }
                render();
                return;
            }
            if (handleAllowedUsersAction(actionButton)) return;
            if (actionButton?.dataset.action === 'toggle-visibility-bulk') {
                event.preventDefault();
                event.stopPropagation();
                runAction(actionButton.dataset.action, actionButton);
                return;
            }
            if (actionButton?.dataset.action === 'visibility-mode') {
                visibilityMode = actionButton.dataset.mode === 'TOOLS' ? 'TOOLS' : 'USERS';
                render();
                return;
            }
            if (actionButton?.dataset.action === 'toggle-dropdown') {
                const opening = dropdown.dataset.open !== 'true';
                if (!opening) {
                    if (dropdown.classList.contains('yd-allowed-users-dropdown')) openVisibilityToolId = null;
                    closeDropdowns(null);
                    return;
                }
                closeDropdowns(dropdown);
                if (dropdown.classList.contains('yd-allowed-users-dropdown')) {
                    const toolId = dropdown.dataset.tool;
                    if (!visibilityDraft || visibilityDraft.toolId !== toolId) visibilityDraft = createVisibilityDraft(toolId);
                    openVisibilityToolId = toolId;
                }
                dropdown.dataset.open = 'true';
                dropdown.classList.add('open');
                dropdown.querySelector('.ui-select-trigger')?.setAttribute('aria-expanded', 'true');
                openDropdownMenu(dropdown);
                return;
            }
            if (actionButton?.dataset.action === 'select-dropdown') {
                handleDropdownSelection(dropdown, actionButton);
                return;
            }
            closeDropdowns(dropdown);
            if (event.target.id === 'yd-overlay') {
                isOpen = false;
                profileOpen = false;
                render();
                return;
            }
            if (actionButton?.dataset.action === 'toggle-my-tool') {
                event.preventDefault();
                event.stopPropagation();
                runAction(actionButton.dataset.action, actionButton);
                return;
            }
            if (actionButton?.dataset.action === 'toggle-dashboard') { isOpen = !isOpen; render(); return; }
            if (actionButton?.dataset.action === 'close-dashboard') { isOpen = false; profileOpen = false; render(); return; }
            if (actionButton?.dataset.action === 'profile-toggle') { profileOpen = !profileOpen; render(); return; }
            if (actionButton?.dataset.action === 'logout') {
                event.preventDefault();
                event.stopPropagation();
                if (actionButton.disabled || typeof context.cloudAuth?.logout !== 'function') return;
                if (!await showDashboardConfirm({ title: 'Sign Out', message: 'Are you sure you want to sign out?', confirmLabel: 'Sign Out', cancelLabel: 'Cancel', danger: true })) return;
                const original = actionButton.innerHTML;
                actionButton.disabled = true;
                actionButton.setAttribute('aria-busy', 'true');
                actionButton.querySelector('.yd-action-icon').innerHTML = '<span class="yd-control-spinner"></span>';
                actionButton.querySelector('b').textContent = 'Signing Out';
                try {
                    await context.cloudAuth.logout();
                } catch (error) {
                    if (actionButton.isConnected) {
                        actionButton.disabled = false;
                        actionButton.removeAttribute('aria-busy');
                        actionButton.innerHTML = original;
                    }
                    showMessageDialog('Sign Out Failed', error?.message || 'Unable to sign out. Please try again.');
                }
                return;
            }
            if (actionButton?.dataset.action === 'logs-page') {
                event.preventDefault();
                userLogsPage = Math.max(1, Number(actionButton.dataset.page) || 1);
                void loadUserLogs();
                return;
            }
            if (actionButton?.dataset.action === 'refresh-user-logs') {
                event.preventDefault();
                void loadUserLogs();
                return;
            }
            const nav = event.target.closest('[data-page]');
            if (nav) {
                const nextPage = nav.dataset.page;
                if (nextPage !== activePage) {
                    expandedUsers.clear();
                    expandedTools.clear();
                    expandedPasswordProviders.clear();
                    visibilityExpandedUsers.clear();
                    visibilityExpandedTools.clear();
                    root.querySelectorAll('details[data-user-accordion], details[data-tool-accordion], details[data-password-accordion], details[data-visibility-user], details[data-visibility-tool]').forEach(item => {
                        item.open = false;
                    });
                }
                activePage = nextPage;
                notice = null;
                profileOpen = false;
                if (activePage !== 'visibility') { visibilityDraft = null; openVisibilityToolId = null; }
                render();
                if (activePage === 'sites' && !siteAccessLoaded) void loadSiteAccess();
                if (activePage === 'passwords') void loadInsurancePasswords().catch(() => {});
                if (activePage === 'logs') void loadUserLogs();
                return;
            }
            if (actionButton?.dataset.action === 'refresh-connection') { runAction('refresh-connection', actionButton); return; }
            if (actionButton) runAction(actionButton.dataset.action, actionButton);
        });

        root.addEventListener('input', event => {
            if (event.target.matches('[data-ordered-preset-name]')) {
                if (!orderedPresetDraft) return;
                const preset = orderedPresetDraft[orderedPresetTab];
                preset.name = String(event.target.value || '').slice(0, ORDERED_PRESET_NAME_MAX);
                const label = root.querySelector('#yd-ordered-preset-tab-' + orderedPresetTab + ' span');
                if (label) label.textContent = orderedPresetTabLabel(preset, orderedPresetTab);
                const status = root.querySelector('#yd-ordered-preset-status');
                if (orderedPresetStatus && status) { orderedPresetStatus = ''; status.classList.remove('is-saved'); status.textContent = 'Saved to your personal Dashboard settings.'; }
                return;
            }
            if (event.target.matches('[data-insurance-field][data-provider]')) {
                const provider = String(event.target.dataset.provider || '');
                const field = String(event.target.dataset.insuranceField || '');
                const current = insurancePasswordDrafts.get(provider) || {};
                if (field === 'username' || field === 'password') insurancePasswordDrafts.set(provider, { ...current, [field]: event.target.value });
            } else if (event.target.id === 'yd-portal-search') {
                const query = event.target.value.trim().toLocaleLowerCase();
                const source = context?.userRole === 'SUPER_ADMIN' ? portalManagementAccounts : portalAccounts;
                const passwordSearch = new Map((source || []).map(account => [String(account.id), String(account.password || '').toLocaleLowerCase()]));
                let totalVisible = 0;
                root.querySelectorAll('.yd-portal-section').forEach(section => {
                    const items = [...section.querySelectorAll('.yd-tool-accordion-item[data-portal-account]')];
                    let visible = 0;
                    items.forEach(item => {
                        const searchText = String(item.dataset.portalSearch || '') + ' ' + (passwordSearch.get(String(item.dataset.portalAccount)) || '');
                        const matches = !query || searchText.includes(query);
                        item.hidden = !matches;
                        if (matches) visible++;
                    });
                    section.hidden = visible === 0;
                    const count = section.querySelector('.yd-portal-section-heading .yd-pill');
                    if (count) count.textContent = String(visible);
                    const link = root.querySelector('.yd-portal-section-link[href="#' + section.id + '"]');
                    if (link) link.hidden = visible === 0;
                    totalVisible += visible;
                });
                const empty = root.querySelector('.yd-portal-search-empty');
                if (empty) empty.hidden = totalVisible !== 0;
            } else if (event.target.id === 'yd-user-search' || event.target.id === 'yd-tool-search') {
                const query = event.target.value.toLowerCase();
                root.querySelectorAll('tbody tr, .yd-tool-accordion-item').forEach(row => {
                    row.hidden = !row.textContent.toLowerCase().includes(query);
                });
                if (event.target.id === 'yd-tool-search') root.querySelectorAll('.yd-tool-category-section').forEach(section => {
                    section.hidden = !section.querySelector('.yd-tool-accordion-item:not([hidden])');
                });
            } else if (event.target.matches('.yd-permission-search')) {
                const body = event.target.closest('.yd-accordion-body');
                const query = event.target.value.trim().toLocaleLowerCase();
                const rows = [...(body?.querySelectorAll('.yd-permission-row') || [])];
                let visible = 0;
                rows.forEach(row => {
                    const matches = !query || row.textContent.toLocaleLowerCase().includes(query);
                    row.hidden = !matches;
                    if (matches) visible++;
                });
                const empty = body?.querySelector('.yd-permission-search-empty');
                if (empty) empty.hidden = !query || visible > 0;
            }
        });

        dropdownMenuInputHandler = event => {
            const searchInput = event.target.closest?.('.yd-allowed-users-search');
            if (!searchInput) return;
            filterAllowedUsersMenu(searchInput.closest('.ui-select-menu'), searchInput.value);
        };
        document.addEventListener('input', dropdownMenuInputHandler);

        dropdownMenuClickHandler = event => {
            const actionButton = event.target.closest?.('.ui-select-menu.yd-select-portal-menu[data-portal="true"] [data-action]');
            if (!actionButton) return;
            const menu = actionButton.closest('.ui-select-menu');
            const dropdown = menu?._ydSelectOwner;
            if (!dropdown || (!root.contains(dropdown) && !dropdown.closest('.yd-modal-backdrop'))) return;
            event._ydSelectHandled = true;
            if (handleAllowedUsersAction(actionButton)) return;
            if (actionButton.dataset.action === 'select-dropdown') {
                handleDropdownSelection(dropdown, actionButton);
                return;
            }
            runAction(actionButton.dataset.action, actionButton);
        };
        document.addEventListener('click', dropdownMenuClickHandler);

        dropdownOutsideClickHandler = event => {
            if (event._ydSelectHandled || event.target.closest?.('.ui-select-menu.yd-select-portal-menu[data-portal="true"]')) return;
            if (!root.contains(event.target)) {
                closeDropdowns(null);
            }
        };
        document.addEventListener('click', dropdownOutsideClickHandler);

        dropdownKeydownHandler = event => {
            if (event.key !== 'Escape') return;
            if (root.querySelector('.ui-select[data-open="true"]')) {
                closeDropdowns(null);
                return;
            }
            if (isOpen) {
                isOpen = false;
                profileOpen = false;
                render();
            }
        };
        document.addEventListener('keydown', dropdownKeydownHandler);

        dropdownScrollHandler = () => root.querySelectorAll('.ui-select[data-open="true"]').forEach(positionDropdownMenu);
        dropdownResizeHandler = () => root.querySelectorAll('.ui-select[data-open="true"]').forEach(positionDropdownMenu);
        document.addEventListener('scroll', dropdownScrollHandler, true);
        addWindowEventListener('resize', dropdownResizeHandler);
    };

    const init = async options => {
        if (context) return true;
        if (!options || options.authenticated !== true || !options.user || !options.tools) {
            throw new Error('Authenticated dashboard context is required.');
        }
        context = options;
        if (context.userId === 'Q-001' && context.userRole === 'SUPER_ADMIN' && typeof context.api?.cleanupUsers === 'function') {
            const cleanup = await context.api.cleanupUsers();
            if (cleanup?.success !== true) throw new Error(cleanup?.error || 'USER_CLEANUP_FAILED');
            if (!cleanup.alreadyApplied && Number(cleanup.deletedCount || 0) > 0) {
                page.setTimeout(() => page.location.reload(), 250);
                return true;
            }
        }
        if (page.location?.hostname?.toLowerCase() !== 'mini-screens.yodawy.com') loadPortalAccounts();
        const uiState = options.uiState && typeof options.uiState === 'object' ? options.uiState : {};
        const defaultPage = context.settings?.getSettings?.()?.startPage;
        const requestedPage = String(uiState.activePage || '');
        activePage = navItems().some(item => item[0] === requestedPage) ? requestedPage : defaultPage === 'overview' ? 'overview' : 'tools';
        selectedLogUserId = String(uiState.selectedLogUserId || context.users?.[0]?.id || '');
        userLogsPage = Math.max(1, Number(uiState.userLogsPage) || 1);
        userLogEntries = [];
        userLogsTotal = 0;
        userLogsError = '';
        userLogsLoading = false;
        expandedUsers.clear();
        expandedTools.clear();
        expandedPasswordProviders.clear();
        (Array.isArray(uiState.expandedUsers) ? uiState.expandedUsers : []).forEach(id => expandedUsers.add(String(id)));
        (Array.isArray(uiState.expandedTools) ? uiState.expandedTools : []).forEach(id => expandedTools.add(String(id)));
        (Array.isArray(uiState.expandedPasswordProviders) ? uiState.expandedPasswordProviders : []).forEach(id => expandedPasswordProviders.add(String(id)));
        restorePendingTransactions();
        restorePendingAnnouncements();
        isOpen = uiState.isOpen === true;
        profileOpen = uiState.profileOpen === true;
        notice = null;
        injectStyles();
        document.getElementById(CONFIG.ID)?.remove();
        const root = document.createElement('div');
        root.id = CONFIG.ID;
        globalExclusionRegister(root);
        rootElement = root;
        document.body.appendChild(root);
        render();
        bindEvents(root);
        restoreRenderSearchState(root, uiState.searches);
        watchLauncher();
        const main = root.querySelector('#yd-main');
        if (main) { main.scrollTop = Number(uiState.scrollTop) || 0; main.scrollLeft = Number(uiState.scrollLeft) || 0; }
        resumePendingTransactions();
        if (activePage === 'passwords') void loadInsurancePasswords().catch(() => {});
        if (activePage === 'logs') void loadUserLogs();
        refreshTimer = null;
        return true;
    };

    const destroy = async () => {
        clearInterval(refreshTimer);
        refreshTimer = null;
        closeDropdowns(null);
        if (dropdownMenuClickHandler) document.removeEventListener('click', dropdownMenuClickHandler);
        if (dropdownMenuInputHandler) document.removeEventListener('input', dropdownMenuInputHandler);
        if (dropdownOutsideClickHandler) document.removeEventListener('click', dropdownOutsideClickHandler);
        if (dropdownKeydownHandler) document.removeEventListener('keydown', dropdownKeydownHandler);
        if (dropdownScrollHandler) document.removeEventListener('scroll', dropdownScrollHandler, true);
        if (dropdownResizeHandler) removeWindowEventListener('resize', dropdownResizeHandler);
        dropdownMenuClickHandler = dropdownMenuInputHandler = dropdownOutsideClickHandler = dropdownKeydownHandler = dropdownScrollHandler = dropdownResizeHandler = null;
        launcherObserver?.disconnect();
        launcherObserver = null;
        launcherObserverTarget = null;
        launcherItem?.remove();
        launcherItem = null;
        miniScreensLauncherItem?.remove();
        miniScreensLauncherItem = null;
        rootElement?.remove();
        if (document.getElementById(CONFIG.STYLE_ID)) document.getElementById(CONFIG.STYLE_ID).remove();
        rootElement = null;
        context = null;
        portalAccounts = null;
        portalAccountsLoading = false;
        insurancePasswords = null;
        insurancePasswordsError = '';
        insurancePasswordDrafts.clear();
        revealedInsuranceProviders.clear();
        expandedPasswordProviders.clear();
        notice = null;
        isOpen = false;
        profileOpen = false;
        expandedUsers.clear();
        expandedTools.clear();
        visibilityExpandedUsers.clear();
        visibilityExpandedTools.clear();
        visibilityMode = 'USERS';
        openVisibilityToolId = null;
        visibilityDraft = null;
        optimisticVisibility.clear();
        pendingVisibilitySubmissions.clear();
        pendingLocalTools.clear();
        trackedTransactions.clear();
        userLogsRequestId++;
        userLogEntries = [];
        userLogsLoading = false;
        return true;
    };

    const getHotState = () => {
        const root = rootElement;
        const main = root?.querySelector('#yd-main');
        return { activePage, expandedUsers: [...expandedUsers], expandedTools: [...expandedTools], expandedPasswordProviders: [...expandedPasswordProviders], selectedLogUserId, userLogsPage, searches: captureRenderSearchState(root), isOpen, profileOpen, scrollTop: main?.scrollTop || 0, scrollLeft: main?.scrollLeft || 0 };
    };

    const dashboardUI = Object.freeze({
        version: 2,
        init,
        getHotState,
        render,
        refresh,
        destroy,
        getContext: () => context,
        getActivePage: () => activePage
    });
    window.YODAWY_DASHBOARD_UI = dashboardUI;
    page.YODAWY_DASHBOARD_UI = dashboardUI;
})();
