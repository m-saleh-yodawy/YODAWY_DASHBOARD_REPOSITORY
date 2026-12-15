// ==UserScript==
// @name         Create OM
// @namespace    https://odoo.yodawy.com/
// @version      1
// @description  Create an OM ticket in the native Odoo FormViewDialog from Quotation Station.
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
        const context = { ...userContext, ...(kwargs.context || {}) };
        const response = await fetch('/web/dataset/call_kw/' + model + '/' + method, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                jsonrpc: '2.0',
                method: 'call',
                params: { model, method, args, kwargs: { ...kwargs, context } },
                id: Date.now()
            })
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) throw new Error('Odoo request failed for ' + model + '.' + method + '.');
        if (payload.error) throw new Error(payload.error.data?.message || payload.error.message || 'Odoo request failed for ' + model + '.' + method + '.');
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

    const parseCycle = value => {
        const label = String(value || '').trim().toLowerCase().replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
        const month = MONTHS.find(([name, aliases]) => aliases.some(alias => label.includes(alias)));
        const year = label.match(/(?:^|\D)(20\d{2})(?!\d)/)?.[1];
        return month && year ? { name: month[0] + ' ' + year, year: Number(year) } : null;
    };

    const normalizeReference = value => String(value ?? '')
        .normalize('NFKC')
        .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632))
        .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 1776))
        .replace(/\s+/g, '')
        .toUpperCase();

    const normalizeContactName = value => String(value || '')
        .normalize('NFKC')
        .replace(/[ـ\u064B-\u065F\u0670]/g, '')
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLocaleLowerCase();

    const extractContactName = subject => {
        const match = String(subject || '').trim().match(/^\s*\(?\s*(.*?)\s+-\s+(.*?)\s*\)?\s*$/);
        if (!match) return null;
        const name = match[2].replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '').replace(/[^\p{L}\p{M}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
        return name ? { subjectReference: normalizeReference(match[1]), name } : null;
    };

    const resolveQuotationSource = async () => {
        const results = await callKw('ticket.source', 'name_search', [], {
            name: 'Quotation',
            args: [],
            operator: 'ilike',
            limit: 2
        });
        const exact = (Array.isArray(results) ? results : []).filter(item => normalizeContactName(item?.[1]) === 'quotation' && Number(item?.[0]) > 0);
        return exact.length === 1 ? Number(exact[0][0]) : 0;
    };

    const resolveContact = async (customerName, quotationReference, defaults) => {
        const cleanName = String(customerName || '').trim();
        const expectedReference = normalizeReference(quotationReference);
        if (!cleanName || !expectedReference) return { message: 'Contact was not selected: the Quotation name or Reference is missing.' };

        const searchResults = await callKw('res.partner', 'name_search', [], {
            name: cleanName,
            args: [],
            operator: 'ilike',
            limit: 50
        });
        if (!Array.isArray(searchResults) || !searchResults.length) return { message: 'No Contact results were found for the Quotation customer name.' };
        if (searchResults.length >= 50) return { message: 'Contact search returned too many results. Contact was left unselected for safety.' };

        const partnerIds = [...new Set(searchResults.map(item => Number(item?.[0])).filter(id => Number.isSafeInteger(id) && id > 0))];
        if (!partnerIds.length) return { message: 'Contact search did not return valid records.' };

        const partners = await callKw('res.partner', 'read', [partnerIds], { fields: ['name'] });
        const expectedName = normalizeContactName(cleanName);
        const exactNameMatches = (Array.isArray(partners) ? partners : []).filter(partner =>
            Number(partner?.id) > 0 && normalizeContactName(partner?.name) === expectedName
        );
        if (!exactNameMatches.length) return { message: 'No Contact matched the complete Quotation customer name. Contact was left unselected.' };
        if (exactNameMatches.length > 20) return { message: 'Too many Contacts have the same full name. Contact was left unselected for safety.' };

        const context = getActionContext(defaults);
        const fieldValues = {
            name: defaults.default_name || '',
            team_id: TEAM_ID,
            cycle_id: defaults.default_cycle_id || false,
            ticket_source: defaults.default_ticket_source || false,
            partner_id: false,
            partner_card_id: false,
            user_ref: false,
            mobile: false,
            partner_name: '',
            commercial_partner_id: false
        };
        const fieldSpec = {
            name: '',
            team_id: '1',
            cycle_id: '1',
            ticket_source: '1',
            partner_id: '1',
            partner_card_id: '1',
            user_ref: '',
            mobile: '',
            partner_name: '',
            commercial_partner_id: '1'
        };
        const verified = [];

        for (const partner of exactNameMatches) {
            const partnerId = Number(partner.id);
            const values = { ...fieldValues, partner_id: partnerId };
            const result = await callKw('helpdesk.ticket', 'onchange', [[], values, 'partner_id', fieldSpec], { context });
            const changed = result?.value || {};
            const candidateReference = normalizeReference(changed.user_ref);
            if (candidateReference && candidateReference === expectedReference) {
                verified.push({
                    id: partnerId,
                    name: String(partner.name || cleanName),
                    reference: String(changed.user_ref),
                    mobile: String(changed.mobile || '')
                });
            }
        }

        if (verified.length !== 1) {
            return {
                message: verified.length > 1
                    ? 'Multiple Contacts matched the same complete Reference. Contact was left unselected.'
                    : 'No Contact matched both the complete customer name and complete Reference. Contact was left unselected.'
            };
        }

        const match = verified[0];
        return {
            defaults: {
                default_partner_id: match.id,
                default_user_ref: match.reference,
                default_mobile: match.mobile
            },
            message: ''
        };
    };

    const loadQuotationDefaults = async () => {
        const id = ticketId();
        if (!id || !isQuotationTicket()) throw new Error('The current Quotation ticket could not be identified.');
        const records = await callKw('helpdesk.ticket', 'read', [[id], ['name', 'cycle_id', 'user_ref']]);
        const record = Array.isArray(records) ? records[0] : null;
        if (!record) throw new Error('Quotation ticket data was not found.');

        const defaults = {};
        const messages = [];
        const name = typeof record.name === 'string' ? record.name : '';
        const quotationReference = String(record.user_ref || '');
        if (name.trim()) defaults.default_name = name;

        const sourceCycleId = Number(Array.isArray(record.cycle_id) ? record.cycle_id[0] : 0);
        const sourceCycleLabel = Array.isArray(record.cycle_id) ? record.cycle_id[1] : '';
        if (sourceCycleId && parseCycle(sourceCycleLabel)) {
            defaults.default_cycle_id = sourceCycleId;
        } else {
            messages.push(sourceCycleLabel
                ? 'Quotation Cycle must contain a valid month and year. OM Cycle was left blank.'
                : 'The Quotation has no Cycle selected. OM Cycle was left blank.');
        }

        try {
            const sourceId = await resolveQuotationSource();
            if (sourceId) defaults.default_ticket_source = sourceId;
            else messages.push('The exact Quotation Source was not found. Please select Source manually.');
        } catch {
            messages.push('Quotation Source could not be verified. Please select Source manually.');
        }

        const contact = extractContactName(name);
        if (!contact) {
            messages.push('Contact was left unselected because the Quotation Subject could not be split into card Reference and customer name.');
        } else if (normalizeReference(contact.subjectReference) !== normalizeReference(quotationReference)) {
            messages.push('Contact was left unselected because the Subject card number does not match the Quotation Reference.');
        } else {
            try {
                const match = await resolveContact(contact.name, quotationReference, defaults);
                Object.assign(defaults, match.defaults || {});
                if (match.message) messages.push(match.message);
            } catch {
                messages.push('Contact could not be verified against the complete Quotation Reference. Contact was left unselected.');
            }
        }

        return { defaults, messages };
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
        style.textContent = '.modal.yd-create-om-wide>.modal-dialog.modal-lg{width:1300px!important;max-width:calc(100vw - 32px)!important;min-width:0!important;margin-left:auto!important;margin-right:auto!important;box-sizing:border-box!important}.modal.yd-create-om-wide>.modal-dialog>.modal-content{width:100%;min-width:0;box-sizing:border-box}.modal.yd-create-om-wide>.modal-dialog>.modal-content>.modal-body{min-width:0;max-width:100%;box-sizing:border-box}.modal.yd-create-om-wide .o_form_view.o_form_editable .oe_title{display:block!important;float:none!important;width:max-content!important;max-width:100%!important;min-width:0!important;padding-right:0!important;box-sizing:border-box!important}.modal.yd-create-om-wide .o_form_view.o_form_editable .oe_title>h1{display:block!important;width:max-content!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important}.modal.yd-create-om-wide .o_form_view.o_form_editable .oe_title>h1 input[name="name"]{display:inline-block!important;width:auto!important;max-width:100%!important;min-width:0!important;box-sizing:border-box!important;vertical-align:baseline!important}@media screen and (min-width:1332px){.modal.yd-create-om-wide>.modal-dialog.modal-lg{width:1300px!important;max-width:calc(100vw - 32px)!important}}@media screen and (min-width:768px) and (max-width:1331.98px){.modal.yd-create-om-wide>.modal-dialog.modal-lg{width:calc(100vw - 32px)!important;max-width:calc(100vw - 32px)!important}}@media screen and (max-width:767.98px){.modal.yd-create-om-wide>.modal-dialog.modal-lg{width:calc(100vw - 16px)!important;max-width:calc(100vw - 16px)!important;margin:8px auto!important}}.yd-com-toast{position:fixed;right:22px;bottom:22px;z-index:2147483647;max-width:min(440px,calc(100vw - 32px));padding:12px 16px;border:1px solid #e5d8e3;border-radius:8px;background:#68465f;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.2);font:600 12px/1.5 Nunito,Arial,sans-serif}';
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
                dialogClass: 'yd-create-om-wide-body',
                on_saved: record => {
                    const createdId = Number(record?.id || record?.res_id || 0);
                    notify(createdId ? 'Created OM Ticket #' + createdId : 'OM Ticket saved.');
                }
            });
            state.dialog = dialog;

            let subjectObserver = null;
            let subjectFrame = 0;
            const getModalElement = () => dialog.$modal?.[0] || document.querySelector('.modal:has(.yd-create-om-wide-body)') || document.querySelector('.modal.show:has(input[name="name"])');

            const fitSubjectWidth = () => {
                const modal = getModalElement();
                if (modal && !modal.classList.contains('yd-create-om-wide')) {
                    modal.classList.add('yd-create-om-wide');
                }
                const input = (modal || document).querySelector('.o_form_view .oe_title input[name="name"]');
                if (!input) return false;
                const value = String(input.value || '');
                if (!value) return false;
                if (!input.hasAttribute('dir')) {
                    input.setAttribute('dir', 'auto');
                }
                const styles = getComputedStyle(input);
                const measure = document.createElement('span');
                measure.textContent = value;
                measure.style.cssText = 'position:fixed;left:-100000px;top:0;display:inline-block;width:max-content;max-width:none;min-width:0;white-space:pre;visibility:hidden;pointer-events:none;margin:0;padding:0;border:0';
                for (const key of ['fontFamily','fontSize','fontStyle','fontWeight','fontStretch','fontVariant','fontKerning','fontFeatureSettings','fontVariationSettings','letterSpacing','wordSpacing','textTransform']) {
                    if (styles[key]) measure.style[key] = styles[key];
                }
                (modal || document.body).appendChild(measure);
                const textWidth = measure.getBoundingClientRect().width;
                measure.remove();
                if (!Number.isFinite(textWidth) || !textWidth) return false;
                const extra = ['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth']
                    .reduce((total,key) => total + (parseFloat(styles[key]) || 0),0) + 16;
                const sheet = input.closest('.o_form_sheet');
                const form = input.closest('.o_form_view');
                const available = Math.max(120, (sheet?.clientWidth || form?.clientWidth || modal?.clientWidth || window.innerWidth) - 24);
                const measured = Math.ceil(textWidth + extra);
                const width = Math.min(measured, available);
                const heading = input.closest('h1');
                const title = input.closest('.oe_title');
                input.style.setProperty('width', width + 'px', 'important');
                input.style.setProperty('max-width', '100%', 'important');
                input.scrollLeft = 0;
                if (heading) {
                    heading.style.setProperty('width', 'max-content', 'important');
                    heading.style.setProperty('max-width', '100%', 'important');
                }
                if (title) {
                    title.style.setProperty('width', 'max-content', 'important');
                    title.style.setProperty('max-width', '100%', 'important');
                }
                return width >= Math.min(measured, available);
            };

            let subjectRetries = 0;
            const scheduleSubjectWidth = () => {
                if (subjectFrame) cancelAnimationFrame(subjectFrame);
                subjectFrame = requestAnimationFrame(() => {
                    subjectFrame = 0;
                    const fitted = fitSubjectWidth();
                    if (!fitted && subjectRetries++ < 15) scheduleSubjectWidth();
                    else if (fitted) subjectRetries = 0;
                });
            };

            const onSubjectInput = event => {
                if (event.target?.matches?.('.o_form_view .oe_title input[name="name"]')) {
                    scheduleSubjectWidth();
                }
            };

            document.addEventListener('input', onSubjectInput, true);
            document.addEventListener('change', onSubjectInput, true);

            dialog.opened(() => {
                const modal = getModalElement();
                if (modal) {
                    modal.classList.add('yd-create-om-wide');
                    subjectObserver = new MutationObserver(scheduleSubjectWidth);
                    subjectObserver.observe(modal, { childList: true, subtree: true, attributes: true, attributeFilter: ['value', 'class'] });
                }
                scheduleSubjectWidth();
            });

            scheduleSubjectWidth();
            for (const delay of [60, 150, 300, 600, 1000]) {
                setTimeout(() => {
                    if (state.dialog === dialog && !dialog.isDestroyed?.()) scheduleSubjectWidth();
                }, delay);
            }

            dialog.on('closed', state, () => {
                subjectObserver?.disconnect();
                subjectObserver = null;
                if (subjectFrame) cancelAnimationFrame(subjectFrame);
                subjectFrame = 0;
                document.removeEventListener('input', onSubjectInput, true);
                document.removeEventListener('change', onSubjectInput, true);
                if (state.dialog === dialog) state.dialog = null;
            });
            dialog.open();
            dialog.$modal?.[0]?.setAttribute('data-yd-screenshot-exclude', 'true');
            if (quotation.messages.length) notify(quotation.messages.join(' '));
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
        icon: window.YODAWY_TOOL_ICONS.getIconClassById(TOOL_ID),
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
