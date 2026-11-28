// ==UserScript==
// @name         Create Chronic OM
// @namespace    https://odoo.yodawy.com/
// @version      1
// @description  Open Chronic Order Management ticket creation in an Odoo native dialog.
// @author       Mohamed Saleh
// @match        https://odoo.yodawy.com/web*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
    'use strict';

    const TOOL_ID = 'TOOL-020';
    const BUTTON_ID = 'ydCreateChronicOmButton';
    const STYLE_ID = 'ydCreateChronicOmStyle';
    const ACTION_ID = 548;
    const TEAM_ID = 42;
    const registry = window.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID] || location.hostname !== 'odoo.yodawy.com') return;

    const state = { destroyed: false, suspended: false, opening: false, observer: null, frame: 0 };
    const params = () => new URLSearchParams(location.hash.replace(/^#/, ''));
    const routeValue = name => params().get(name) || new URLSearchParams(location.search).get(name) || '';
    const ticketId = () => /^\d+$/.test(routeValue('id')) ? Number(routeValue('id')) : 0;

    const ticketTeamId = () => {
        const id = ticketId();
        const renderedIds = [...document.querySelectorAll('.o_form_view[data-res-id],.o_form_renderer[data-res-id],[data-oe-model="helpdesk.ticket"][data-oe-id]')].map(node => Number(node.getAttribute('data-res-id') || node.getAttribute('data-oe-id') || 0)).filter(Number.isSafeInteger);
        if (id && renderedIds.length && !renderedIds.includes(id)) return 0;
        for (const node of document.querySelectorAll('[name="team_id"]')) {
            const values = [node.getAttribute('raw-value'),node.getAttribute('data-id'),node.getAttribute('data-value'),node.querySelector('[raw-value]')?.getAttribute('raw-value'),node.querySelector('[data-id]')?.getAttribute('data-id')];
            for (const value of values) {
                const text = String(value || '').trim();
                const numeric = text.match(/^\s*\[?\s*(\d+)(?=\s*[,;} \]])/) || text.match(/^\s*(\d+)\s*$/);
                if (numeric) return Number(numeric[1]);
                if (text.toLowerCase() === 'quotation station') return 69;
            }
            const label = String(node.querySelector('.o_field_many2one_selection')?.textContent || node.textContent || '').replace(/\s+/g,' ').trim().toLowerCase();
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

    const getActionService = () => {
        const services = window.odoo?.__DEBUG__?.services || {};
        const root = window.odoo?.__WOWL_DEBUG__?.root;
        const direct = [services.action,services['web.ActionManager'],root?.env?.services?.action,root?.component?.env?.services?.action];
        const isActionService = value => {
            try { return typeof value?.doAction === 'function' ? value : null; } catch { return null; }
        };
        for (const value of direct) {
            const service = isActionService(value);
            if (service) return service;
        }
        const visited = new WeakSet();
        const queue = [root,root?.component];
        for (const element of document.querySelectorAll('.o_web_client,.o_web_client *')) {
            try {
                const owl = element.__owl__;
                if (owl) queue.push(owl.component,owl.parent,owl);
            } catch {}
        }
        const keys = ['env','component','parent','__parentedChildren','children','__owl__','root','app','controller','currentController','activeController'];
        let count = 0;
        while (queue.length && count++ < 2500) {
            const value = queue.shift();
            if (!value || typeof value !== 'object' || visited.has(value)) continue;
            visited.add(value);
            const service = isActionService(value.env?.services?.action || value.services?.action);
            if (service) return service;
            for (const key of keys) {
                try {
                    const child = value[key];
                    if (!child || typeof child !== 'object') continue;
                    if (Array.isArray(child)) queue.push(...child);
                    else if (child instanceof Map || child instanceof Set) queue.push(...child.values());
                    else queue.push(child);
                } catch {}
            }
        }
        return null;
    };

    const getActionContext = () => {
        const session = window.odoo?.session_info;
        return {
            ...(session?.user_context || {}),
            active_model: 'helpdesk.ticket',
            active_id: TEAM_ID,
            active_ids: [TEAM_ID],
            default_team_id: TEAM_ID,
            params: { action: ACTION_ID,active_id: TEAM_ID,cids: Number(routeValue('cids')) || 2,id: false,menu_id: 366,model: 'helpdesk.ticket',view_type: 'form' }
        };
    };

    const loadCreateAction = async () => {
        const response = await fetch('/web/action/load',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',method:'call',params:{action_id:ACTION_ID,context:getActionContext()},id:Date.now()})});
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) throw new Error('Odoo could not load the Chronic OM action.');
        if (payload.error) throw new Error(payload.error.data?.message || payload.error.message || 'Odoo action loading failed.');
        const loaded = payload.result;
        if (!loaded || loaded.type !== 'ir.actions.act_window' || loaded.res_model !== 'helpdesk.ticket') throw new Error('Action 548 did not return a Helpdesk Ticket action.');
        const context = loaded.context && typeof loaded.context === 'object' ? loaded.context : {};
        const views = Array.isArray(loaded.views) ? loaded.views : [];
        const formView = views.find(view => Array.isArray(view) && view[1] === 'form');
        if (!formView) throw new Error('The Chronic OM action does not contain a form view.');
        return {...loaded,name:'Create Chronic OM Ticket',target:'new',res_id:false,views:[formView,...views.filter(view => view !== formView)],view_mode:'form',context:{...context,...getActionContext()}};
    };

    const notify = message => {
        document.querySelector('.yd-com-toast')?.remove();
        const toast = document.createElement('div');
        toast.className = 'yd-com-toast';
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(),5000);
    };

    const openCreateDialog = async button => {
        if (state.destroyed || state.suspended || state.opening) return;
        if (document.querySelector('.o_dialog')) return;
        state.opening = true;
        button.disabled = true;
        button.dataset.loading = '1';
        try {
            const service = getActionService();
            if (!service) throw new Error('Odoo Action Service is unavailable. Refresh Odoo and try again.');
            await service.doAction(await loadCreateAction());
        } catch (error) {
            notify(error?.message || 'Could not open the Chronic OM form.');
        } finally {
            state.opening = false;
            if (button.isConnected) {
                button.disabled = false;
                delete button.dataset.loading;
            }
        }
    };

    const addStyle = () => {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = '#' + BUTTON_ID + '{cursor:pointer!important}#' + BUTTON_ID + ':hover{background:#f8f5f7!important}#' + BUTTON_ID + '[data-loading="1"]{opacity:.55;pointer-events:none}.yd-com-toast{position:fixed;right:22px;bottom:22px;z-index:2147483647;max-width:min(440px,calc(100vw - 32px));padding:12px 16px;border:1px solid #e5d8e3;border-radius:9px;background:#68465f;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.2);font:600 12px/1.5 Nunito,Arial,sans-serif}';
        document.head.appendChild(style);
    };

    const removeButton = () => document.getElementById(BUTTON_ID)?.remove();

    const render = () => {
        if (state.destroyed || state.suspended) return;
        if (!isQuotationTicket()) {
            removeButton();
            return;
        }
        const box = [...document.querySelectorAll('.o_not_full.oe_button_box,.oe_button_box')].find(node => node.isConnected);
        if (!box || document.getElementById(BUTTON_ID)) return;
        const button = document.createElement('button');
        button.id = BUTTON_ID;
        button.type = 'button';
        button.className = 'btn oe_stat_button';
        button.title = 'Create a Chronic Order Management ticket';
        button.setAttribute('aria-label','Create Chronic OM Ticket');
        button.setAttribute('data-yd-screenshot-exclude','true');
        button.innerHTML = '<i class="yd-fa-icon fa-solid fa-file-circle-plus fa-fw o_button_icon"></i><div class="o_stat_info"><span class="o_stat_text">Chronic OM</span></div>';
        button.addEventListener('click',event => {event.preventDefault();event.stopPropagation();openCreateDialog(button);});
        const split = box.querySelector(':scope > #ydDirectSplitButton');
        if (split) box.insertBefore(button,split.nextSibling);
        else box.appendChild(button);
    };

    const scheduleRender = () => {
        if (state.destroyed || state.suspended || state.frame) return;
        state.frame = requestAnimationFrame(() => {state.frame = 0;render();});
    };

    const observe = () => {
        if (state.destroyed || state.suspended || state.observer || !document.body) return;
        state.observer = new MutationObserver(scheduleRender);
        state.observer.observe(document.body,{childList:true,subtree:true});
    };

    const instance = Object.freeze({
        id:TOOL_ID,
        path:'TOOLS/create-chronic-om.js',
        screenshotBehavior:'hide-only',
        supportsPause:true,
        init(){if(state.destroyed||state.suspended)return false;addStyle();observe();render();return true;},
        pause(){if(state.destroyed)return true;state.suspended=true;if(state.frame)cancelAnimationFrame(state.frame);state.frame=0;state.observer?.disconnect();state.observer=null;removeButton();return true;},
        suspend(){return this.pause();},
        resume(){if(state.destroyed)return false;state.suspended=false;observe();render();return true;},
        refresh(){if(state.destroyed||state.suspended)return false;render();return true;},
        destroy(){if(state.destroyed)return true;state.destroyed=true;if(state.frame)cancelAnimationFrame(state.frame);state.observer?.disconnect();state.observer=null;removeButton();document.getElementById(STYLE_ID)?.remove();document.querySelectorAll('.yd-com-toast').forEach(node=>node.remove());if(registry[TOOL_ID]===instance)delete registry[TOOL_ID];return true;}
    });

    registry[TOOL_ID]=instance;
    instance.init();
})();