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
    const ROW_ID = 'ydCreateChronicOmRow';
    const INPUT_ID = 'ydCreateChronicOmInput';
    const BUTTON_ID = 'ydCreateChronicOmExternalButton';
    const STYLE_ID = 'ydCreateChronicOmStyle';
    const API_KEY = '__YODAWY_CHRONIC_OM_FORM_DIALOG__';
    const PROMISE_KEY = '__YODAWY_CHRONIC_OM_FORM_DIALOG_PROMISE__';
    const ACTION_ID = 548;
    const TEAM_ID = 42;
    const registry = window.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID] || location.hostname !== 'odoo.yodawy.com') return;

    document.getElementById('ydCreateChronicOmButton')?.remove();

    const state = { destroyed: false, suspended: false, opening: false, observer: null, frame: 0, dialog: null, createdRecord: null };
    const params = () => new URLSearchParams(location.hash.replace(/^#/, ''));
    const routeValue = name => params().get(name) || new URLSearchParams(location.search).get(name) || '';
    const ticketId = () => /^\d+$/.test(routeValue('id')) ? Number(routeValue('id')) : 0;

    const ticketTeamId = () => {
        const id = ticketId();
        const renderedIds = [...document.querySelectorAll('.o_form_view[data-res-id],.o_form_renderer[data-res-id],[data-oe-model="helpdesk.ticket"][data-oe-id]')].filter(node => !node.closest('.modal,.o_dialog')).map(node => Number(node.getAttribute('data-res-id') || node.getAttribute('data-oe-id') || 0)).filter(Number.isSafeInteger);
        if (id && renderedIds.length && !renderedIds.includes(id)) return 0;
        const nodes = [...document.querySelectorAll('[name="team_id"]')].filter(node => !node.closest('.modal,.o_dialog'));
        for (const node of nodes) {
            const values = [node.getAttribute('raw-value'),node.getAttribute('data-id'),node.getAttribute('data-value'),node.querySelector('[raw-value]')?.getAttribute('raw-value'),node.querySelector('[data-id]')?.getAttribute('data-id')];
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

    const getFormViewDialog = async () => {
        if (window[API_KEY]) return window[API_KEY];
        if (window[PROMISE_KEY]) return window[PROMISE_KEY];
        if (typeof window.odoo?.define !== 'function') throw new Error('Odoo Dialog modules are unavailable. Refresh the Odoo page.');
        const promise = new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Odoo FormViewDialog module did not finish loading.')), 12000);
            try {
                window.odoo.define('yodawy.create_chronic_om.dialog.' + Date.now(), ['web.view_dialogs','web.Widget'], require => {
                    const FormViewDialog = require('web.view_dialogs')?.FormViewDialog;
                    const Widget = require('web.Widget');
                    if (typeof FormViewDialog !== 'function' || typeof Widget !== 'function') throw new Error('Odoo FormViewDialog is unavailable.');
                    const api = { FormViewDialog, owner: new Widget() };
                    window[API_KEY] = api;
                    clearTimeout(timer);
                    resolve(api);
                    return api;
                });
            } catch (error) {
                clearTimeout(timer);
                reject(error);
            }
        });
        window[PROMISE_KEY] = promise;
        promise.catch(() => { if (window[PROMISE_KEY] === promise) delete window[PROMISE_KEY]; });
        return promise;
    };

    const getActionContext = () => {
        const userContext = window.odoo?.session_info?.user_context || {};
        const cids = Number(routeValue('cids')) || 2;
        return {
            ...userContext,
            allowed_company_ids: userContext.allowed_company_ids || [cids],
            active_model: 'helpdesk.ticket',
            active_id: TEAM_ID,
            active_ids: [TEAM_ID],
            default_team_id: TEAM_ID,
            params: { action: ACTION_ID,active_id: TEAM_ID,cids,id: false,menu_id: 366,model: 'helpdesk.ticket',view_type: 'form' }
        };
    };

    const loadCreateFormView = async () => {
        const response = await fetch('/web/action/load', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0',method: 'call',params: { action_id: ACTION_ID,additional_context: getActionContext() },id: Date.now() })
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) throw new Error('Odoo could not load the Chronic OM action.');
        if (payload.error) throw new Error(payload.error.data?.message || payload.error.message || 'Odoo action loading failed.');
        const action = payload.result;
        if (!action || action.type !== 'ir.actions.act_window' || action.res_model !== 'helpdesk.ticket') throw new Error('Action 548 did not return a Helpdesk Ticket action.');
        const form = Array.isArray(action.views) ? action.views.find(view => Array.isArray(view) && view[1] === 'form') : null;
        const context = action.context && typeof action.context === 'object' ? action.context : {};
        return { viewId: Number.isInteger(form?.[0]) ? form[0] : false, context: { ...context,...getActionContext() } };
    };

    const updateFieldValue = record => {
        const input = document.getElementById(INPUT_ID);
        const id = Number(record?.id || record?.res_id || 0);
        const name = String(record?.data?.display_name || record?.data?.name || '');
        if (!input || !id) return;
        state.createdRecord = { id,name };
        input.value = name || 'OM #' + id;
        input.dataset.recordId = String(id);
        input.title = 'Open OM Ticket #' + id;
    };

    const notify = message => {
        document.querySelector('.yd-com-toast')?.remove();
        const toast = document.createElement('div');
        toast.className = 'yd-com-toast';
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(),5000);
    };

    const openNativeDialog = async () => {
        if (state.destroyed || state.suspended || state.opening) return;
        if (state.dialog && !state.dialog.isDestroyed?.()) return;
        state.opening = true;
        const button = document.getElementById(BUTTON_ID);
        if (button) { button.disabled = true; button.dataset.loading = '1'; }
        try {
            const [{ FormViewDialog,owner },{ viewId,context }] = await Promise.all([getFormViewDialog(),loadCreateFormView()]);
            const existing = state.createdRecord;
            const dialog = new FormViewDialog(owner,{
                res_model: 'helpdesk.ticket',
                res_id: existing?.id || false,
                context,
                view_id: viewId,
                title: existing ? 'Open: OM' : 'Create: OM',
                readonly: false,
                disable_multiple_selection: true,
                on_saved: record => updateFieldValue(record)
            });
            state.dialog = dialog;
            dialog.on('closed',state,() => { if (state.dialog === dialog) state.dialog = null; });
            dialog.open();
        } catch (error) {
            notify(error?.message || 'Could not open the OM form.');
        } finally {
            state.opening = false;
            if (button?.isConnected) { button.disabled = false; delete button.dataset.loading; }
        }
    };

    const createFieldRow = () => {
        const form = [...document.querySelectorAll('.o_form_view')].find(node => !node.closest('.modal,.o_dialog') && node.querySelector('[name="partner_id"]'));
        const partner = form?.querySelector('[name="partner_id"]');
        const partnerRow = partner?.closest('tr');
        if (!partnerRow || !partnerRow.parentElement || document.getElementById(ROW_ID)) return false;
        const row = document.createElement('tr');
        row.id = ROW_ID;
        row.innerHTML = '<td class="o_td_label"><label class="o_form_label" for="' + INPUT_ID + '">OM</label></td><td style="width:100%"><div class="o_field_widget o_field_many2one o_with_button" aria-atomic="true" name="om_ticket_id"><div class="o_input_dropdown"><input type="text" class="o_input ui-autocomplete-input" autocomplete="off" id="' + INPUT_ID + '" placeholder="Create OM Ticket" readonly><a role="button" class="o_dropdown_button" draggable="false" aria-disabled="true"></a></div><button type="button" id="' + BUTTON_ID + '" class="fa fa-external-link btn btn-secondary o_external_button" tabindex="-1" draggable="false" aria-label="Open OM Ticket" title="Create OM Ticket"></button></div></td>';
        partnerRow.insertAdjacentElement('afterend',row);
        const open = event => { event.preventDefault();event.stopPropagation();openNativeDialog(); };
        row.querySelector('#' + BUTTON_ID).addEventListener('click',open);
        row.querySelector('#' + INPUT_ID).addEventListener('click',open);
        return true;
    };

    const addStyle = () => {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent =
            '#' + ROW_ID + ' .o_dropdown_button{pointer-events:none!important}' +
            '#' + ROW_ID + ' input{cursor:pointer!important;background:#fff!important}' +
            '#' + BUTTON_ID + '{cursor:pointer!important}' +
            '#' + BUTTON_ID + ':hover{background:#eee7ed!important;color:#68465f!important}' +
            '#' + BUTTON_ID + '[data-loading="1"]{opacity:.55;pointer-events:none}' +
            '.yd-com-toast{position:fixed;right:22px;bottom:22px;z-index:2147483647;max-width:min(440px,calc(100vw - 32px));padding:12px 16px;border:1px solid #e5d8e3;border-radius:9px;background:#68465f;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.2);font:600 12px/1.5 Nunito,Arial,sans-serif}';
        document.head.appendChild(style);
    };

    const removeFieldRow = () => document.getElementById(ROW_ID)?.remove();

    const render = () => {
        if (state.destroyed || state.suspended) return;
        if (!isQuotationTicket()) { removeFieldRow();return; }
        createFieldRow();
    };

    const scheduleRender = () => {
        if (state.destroyed || state.suspended || state.frame) return;
        state.frame = requestAnimationFrame(() => { state.frame = 0;render(); });
    };

    const observe = () => {
        if (state.destroyed || state.suspended || state.observer || !document.body) return;
        state.observer = new MutationObserver(scheduleRender);
        state.observer.observe(document.body,{childList:true,subtree:true});
    };

    const instance = Object.freeze({
        id: TOOL_ID,
        path: 'TOOLS/create-chronic-om.js',
        screenshotBehavior: 'hide-only',
        supportsPause: true,
        init() { if (state.destroyed || state.suspended) return false;addStyle();observe();render();return true; },
        pause() { if (state.destroyed) return true;state.suspended = true;if (state.frame) cancelAnimationFrame(state.frame);state.frame = 0;state.observer?.disconnect();state.observer = null;removeFieldRow();return true; },
        suspend() { return this.pause(); },
        resume() { if (state.destroyed) return false;state.suspended = false;observe();render();return true; },
        refresh() { if (state.destroyed || state.suspended) return false;render();return true; },
        destroy() {
            if (state.destroyed) return true;
            state.destroyed = true;
            if (state.frame) cancelAnimationFrame(state.frame);
            state.observer?.disconnect();
            state.observer = null;
            state.dialog?.close();
            state.dialog = null;
            removeFieldRow();
            document.getElementById(STYLE_ID)?.remove();
            document.querySelectorAll('.yd-com-toast').forEach(node => node.remove());
            if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
            return true;
        }
    });

    registry[TOOL_ID] = instance;
    instance.init();
})();