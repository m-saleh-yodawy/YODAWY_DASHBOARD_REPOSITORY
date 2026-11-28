// ==UserScript==
// @name         Create Chronic OM
// @namespace    https://odoo.yodawy.com/
// @version      1
// @description  Open Chronic OM creation in the native Odoo FormViewDialog from Quotation Station.
// @author       Mohamed Saleh
// @match        https://odoo.yodawy.com/web*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
    'use strict';

    const TOOL_ID = 'TOOL-020';
    const STYLE_ID = 'ydCreateChronicOmStyle';
    const ACTION_ID = 548;
    const TEAM_ID = 42;
    const MENU_ID = 366;
    const registry = window.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID] || location.hostname !== 'odoo.yodawy.com') return;

    document.getElementById('ydCreateChronicOmButton')?.remove();
    document.getElementById('ydCreateChronicOmRow')?.remove();

    const state = { destroyed: false, suspended: false, opening: false, dialog: null };
    const params = () => new URLSearchParams(location.hash.replace(/^#/, ''));
    const routeValue = name => params().get(name) || new URLSearchParams(location.search).get(name) || '';
    const ticketId = () => /^\d+$/.test(routeValue('id')) ? Number(routeValue('id')) : 0;

    const ticketTeamId = () => {
        const id = ticketId();
        const renderedIds = [...document.querySelectorAll('.o_form_view[data-res-id],.o_form_renderer[data-res-id],[data-oe-model="helpdesk.ticket"][data-oe-id]')]
            .filter(node => !node.closest('.modal,.o_dialog'))
            .map(node => Number(node.getAttribute('data-res-id') || node.getAttribute('data-oe-id') || 0))
            .filter(Number.isSafeInteger);
        if (id && renderedIds.length && !renderedIds.includes(id)) return 0;
        const nodes = [...document.querySelectorAll('[name="team_id"]')].filter(node => !node.closest('.modal,.o_dialog'));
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
                const numeric = text.match(/^\s*\[?\s*(\d+)(?=\s*[,;}\]])/) || text.match(/^\s*(\d+)\s*$/);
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

    const isQuotationTicket = () => {
        if (location.hostname !== 'odoo.yodawy.com' || !ticketId() || routeValue('model') !== 'helpdesk.ticket' || routeValue('view_type') !== 'form') return false;
        const stationRoute = routeValue('action') === '548' && routeValue('active_id') === '69' && routeValue('menu_id') === '366';
        if (stationRoute) return !ticketTeamId() || ticketTeamId() === 69;
        const contactRoute = routeValue('action') === '542' && routeValue('menu_id') === '320' && /^\d+$/.test(routeValue('active_id'));
        return contactRoute && ticketTeamId() === 69;
    };

    const resolveLiveParent = webClient => {
        const currentController = webClient?.action_manager?.getCurrentController?.();
        const candidates = [currentController?.widget, webClient?.action_manager, webClient];
        return candidates.find(widget => widget && typeof widget.trigger_up === 'function' && !widget.isDestroyed?.()) || null;
    };

    const getOdooDialogContext = async () => {
        const services = window.odoo?.__DEBUG__?.services;
        const cachedDialog = services?.['web.view_dialogs']?.FormViewDialog;
        const cachedClient = services?.['web.web_client'] || services?.['root.widget'];
        if (typeof cachedDialog === 'function') {
            const parentWidget = resolveLiveParent(cachedClient);
            if (parentWidget) return { FormViewDialog: cachedDialog, parentWidget };
        }
        if (typeof window.odoo?.define !== 'function') throw new Error('Odoo Dialog modules are unavailable. Refresh the Odoo page.');
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Odoo FormViewDialog module did not finish loading.')), 12000);
            try {
                window.odoo.define('yodawy.create_chronic_om.dialog.' + Date.now(), ['web.view_dialogs', 'web.web_client'], require => {
                    clearTimeout(timer);
                    try {
                        const FormViewDialog = require('web.view_dialogs')?.FormViewDialog;
                        const webClient = require('web.web_client');
                        const parentWidget = resolveLiveParent(webClient);
                        if (typeof FormViewDialog !== 'function') throw new Error('Odoo FormViewDialog is unavailable.');
                        if (!parentWidget) throw new Error('Odoo WebClient parent widget is unavailable. Refresh the Odoo page.');
                        const result = { FormViewDialog, parentWidget };
                        resolve(result);
                        return result;
                    } catch (error) {
                        reject(error);
                        return null;
                    }
                });
            } catch (error) {
                clearTimeout(timer);
                reject(error);
            }
        });
    };

    const callKw = async (model, method, args, kwargs = {}) => {
        const userContext = window.odoo?.session_info?.user_context || {};
        const response = await fetch('/web/dataset/call_kw/' + model + '/' + method, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'call',
                params: { model, method, args, kwargs: { ...kwargs, context: { ...userContext } } },
                id: Date.now()
            })
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) throw new Error('Odoo could not read the Quotation data.');
        if (payload.error) throw new Error(payload.error.data?.message || payload.error.message || 'Odoo data request failed.');
        return payload.result;
    };

    const MONTHS = [
        ['January', ['january', 'jan', 'يناير']],
        ['February', ['february', 'feb', 'فبراير']],
        ['March', ['march', 'mar', 'مارس']],
        ['April', ['april', 'apr', 'إبريل', 'ابريل']],
        ['May', ['may', 'مايو']],
        ['June', ['june', 'jun', 'يونيو']],
        ['July', ['july', 'jul', 'يوليو']],
        ['August', ['august', 'aug', 'أغسطس', 'اغسطس']],
        ['September', ['september', 'sept', 'sep', 'سبتمبر']],
        ['October', ['october', 'oct', 'أكتوبر', 'اكتوبر']],
        ['November', ['november', 'nov', 'نوفمبر']],
        ['December', ['december', 'dec', 'ديسمبر']]
    ];

    const resolveCycleName = sourceLabel => {
        const label = String(sourceLabel || '').trim().toLowerCase();
        const monthIndex = MONTHS.findIndex(([, aliases]) => aliases.some(alias => label.includes(alias)));
        if (monthIndex < 0) return '';
        const dateParts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', year: 'numeric', month: 'numeric' }).formatToParts(new Date());
        const currentYear = Number(dateParts.find(part => part.type === 'year')?.value);
        const currentMonth = Number(dateParts.find(part => part.type === 'month')?.value);
        const monthDifference = monthIndex + 1 - currentMonth;
        const targetYear = currentYear + (monthDifference < -6 ? 1 : monthDifference > 6 ? -1 : 0);
        return MONTHS[monthIndex][0] + ' ' + targetYear;
    };

    const loadQuotationDefaults = async () => {
        const id = ticketId();
        if (!id || !isQuotationTicket()) throw new Error('The current Quotation ticket could not be identified.');
        const records = await callKw('helpdesk.ticket', 'read', [[id], ['name', 'cycle_id']]);
        const record = Array.isArray(records) ? records[0] : null;
        if (!record) throw new Error('Quotation ticket data was not found.');
        const defaults = {};
        const name = typeof record.name === 'string' ? record.name : '';
        if (name.trim()) defaults.default_name = name;
        let cycleMessage = '';
        const sourceCycleLabel = Array.isArray(record.cycle_id) ? record.cycle_id[1] : '';
        if (sourceCycleLabel) {
            const targetCycleName = resolveCycleName(sourceCycleLabel);
            if (!targetCycleName) {
                cycleMessage = 'The Quotation Cycle could not be recognized. OM Cycle was left blank.';
            } else {
                const cycles = await callKw('yodawy.cycle', 'search_read', [[['name', '=', targetCycleName]]], {
                    fields: ['id', 'name'],
                    limit: 2
                });
                const matches = Array.isArray(cycles) ? cycles.filter(cycle => cycle.name === targetCycleName) : [];
                if (matches.length === 1 && Number(matches[0].id) > 0) {
                    defaults.default_cycle_id = Number(matches[0].id);
                } else {
                    cycleMessage = matches.length > 1
                        ? 'More than one Odoo Cycle matches ' + targetCycleName + '. OM Cycle was left blank.'
                        : 'Odoo Cycle ' + targetCycleName + ' was not found. OM Cycle was left blank.';
                }
            }
        } else {
            cycleMessage = 'The Quotation has no Cycle selected. OM Cycle was left blank.';
        }
        return { defaults, cycleMessage };
    };

    const getActionContext = (defaults = {}) => {
        const userContext = window.odoo?.session_info?.user_context || {};
        const cids = Number(routeValue('cids')) || 2;
        return {
            ...userContext,
            allowed_company_ids: userContext.allowed_company_ids || [cids],
            active_model: 'helpdesk.ticket',
            active_id: TEAM_ID,
            active_ids: [TEAM_ID],
            default_team_id: TEAM_ID,
            ...defaults,
            params: { action: ACTION_ID, active_id: TEAM_ID, cids, id: false, menu_id: MENU_ID, model: 'helpdesk.ticket', view_type: 'form' }
        };
    };

    const loadCreateFormView = async defaults => {
        const response = await fetch('/web/action/load', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { action_id: ACTION_ID, additional_context: getActionContext(defaults) }, id: Date.now() })
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) throw new Error('Odoo could not load the Chronic OM action.');
        if (payload.error) throw new Error(payload.error.data?.message || payload.error.message || 'Odoo action loading failed.');
        const action = payload.result;
        if (!action || action.type !== 'ir.actions.act_window' || action.res_model !== 'helpdesk.ticket') throw new Error('Action 548 did not return a Helpdesk Ticket action.');
        const form = Array.isArray(action.views) ? action.views.find(view => Array.isArray(view) && view[1] === 'form') : null;
        const actionContext = action.context && typeof action.context === 'object' ? action.context : {};
        return { viewId: Number.isInteger(form?.[0]) ? form[0] : false, context: { ...actionContext, ...getActionContext(defaults) } };
    };

    const notify = message => {
        document.querySelector('.yd-com-toast')?.remove();
        const toast = document.createElement('div');
        toast.className = 'yd-com-toast';
        toast.setAttribute('data-yd-screenshot-exclude', 'true');
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 5000);
    };

    const addStyle = () => {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = '.yd-com-toast{position:fixed;right:22px;bottom:22px;z-index:2147483647;max-width:min(440px,calc(100vw - 32px));padding:12px 16px;border:1px solid #e5d8e3;border-radius:9px;background:#68465f;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.2);font:600 12px/1.5 Nunito,Arial,sans-serif}';
        (document.head || document.documentElement).appendChild(style);
    };

    const openNativeDialog = async () => {
        if (state.destroyed || state.suspended || state.opening || !isQuotationTicket()) return;
        if (state.dialog && !state.dialog.isDestroyed?.()) return;
        state.opening = true;
        try {
            const [{ FormViewDialog, parentWidget }, quotation] = await Promise.all([getOdooDialogContext(), loadQuotationDefaults()]);
            const { viewId, context } = await loadCreateFormView(quotation.defaults);
            if (state.destroyed || state.suspended) return;
            const dialog = new FormViewDialog(parentWidget, {
                res_model: 'helpdesk.ticket',
                res_id: false,
                context,
                view_id: viewId,
                title: 'Create: OM',
                readonly: false,
                disable_multiple_selection: true,
                on_saved: record => {
                    const createdId = Number(record?.id || record?.res_id || 0);
                    notify(createdId ? 'Created OM Ticket #' + createdId : 'OM Ticket saved.');
                }
            });
            state.dialog = dialog;
            dialog.on('closed', state, () => {
                if (state.dialog === dialog) state.dialog = null;
            });
            dialog.open();
            if (quotation.cycleMessage) notify(quotation.cycleMessage);
        } catch (error) {
            notify(error?.message || 'Could not open the OM form.');
        } finally {
            state.opening = false;
        }
    };

    const syncLauncher = () => {
        const menu = window.YODAWY_TOOLS_MANAGER?.systrayMenu;
        if (!menu) return;
        if (!state.destroyed && !state.suspended && isQuotationTicket()) {
            menu.register?.(TOOL_ID, { launch: openNativeDialog });
        } else {
            menu.unregister?.(TOOL_ID);
        }
    };

    const onHashChange = () => syncLauncher();

    const instance = Object.freeze({
        id: TOOL_ID,
        path: 'TOOLS/create-chronic-om.js',
        icon: 'fa-solid fa-file-circle-plus',
        screenshotBehavior: 'hide-only',
        supportsPause: true,
        init() {
            if (state.destroyed || state.suspended) return false;
            addStyle();
            window.addEventListener('hashchange', onHashChange);
            syncLauncher();
            return true;
        },
        pause() {
            if (state.destroyed) return true;
            state.suspended = true;
            window.YODAWY_TOOLS_MANAGER?.systrayMenu?.unregister?.(TOOL_ID);
            return true;
        },
        suspend() { return this.pause(); },
        resume() {
            if (state.destroyed) return false;
            state.suspended = false;
            addStyle();
            syncLauncher();
            return true;
        },
        refresh() {
            if (state.destroyed || state.suspended) return false;
            addStyle();
            syncLauncher();
            return true;
        },
        destroy() {
            if (state.destroyed) return true;
            state.destroyed = true;
            state.suspended = true;
            window.removeEventListener('hashchange', onHashChange);
            window.YODAWY_TOOLS_MANAGER?.systrayMenu?.unregister?.(TOOL_ID);
            try { state.dialog?.close?.(); } catch {}
            state.dialog = null;
            document.getElementById(STYLE_ID)?.remove();
            document.querySelectorAll('.yd-com-toast').forEach(node => node.remove());
            if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
            return true;
        }
    });

    registry[TOOL_ID] = instance;
    instance.init();
})();
