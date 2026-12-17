// ==UserScript==
// @name         Ordered By Warehouse
// @namespace    http://tampermonkey.net/
// @version      1
// @author       Mohamed Saleh
// @match        https://odoo.yodawy.com/web*
// @run-at       document-idle
// @grant        none
// @require      https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js
// ==/UserScript==

(function () {
    'use strict';

    const TOOL_ID = 'TOOL-012';
    const INSTANCE_KEY = '__MS_ORDERED_BY_WH__';
    const registry = window.YODAWY_TOOL_INSTANCES ||= Object.create(null);

    if (registry[TOOL_ID]?.destroy?.() === false || window[INSTANCE_KEY]?.destroy?.() === false) return;
    if (registry[TOOL_ID]) delete registry[TOOL_ID];

    const QUOTATION_TEAM_ID = 69;
    // Ordered By WH is 458. Odoo's own stage change sets previous_state_id to the ticket's stage before
    // the move, so the tool writes the stage it read from the ticket.
    const ORDERED_STAGE_ID = 458;
    // The stages the user can run the tool on (Quotation Station ids, read from Odoo's stage list).
    const PICKABLE_STAGES = Object.freeze([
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
    const PICKABLE_STAGE_IDS = new Set(PICKABLE_STAGES.map(([id]) => id));
    const STAGE_STORAGE_KEY = 'yd-ordered-by-wh-stages';
    let activeStageIds = new Set();
    const MAX_CONCURRENT = 10;
    // Failed to get alternatives, an error or any answer other than the limited items: 3 attempts in all.
    // A ticket waiting for its next attempt goes to the back of the queue, so it never holds up the others.
    const MAX_ATTEMPTS = 3;
    const RETRY_DELAY_MS = 5000;
    // Google Material Symbols (Outlined, Apache 2.0) as inline SVG.
    const ICONS = Object.freeze({
        close: '<svg viewBox="0 -960 960 960" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></svg>',
        upload: '<svg viewBox="0 -960 960 960" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M440-200h80v-167l64 64 56-57-160-160-160 160 57 56 63-63v167ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520ZM240-800v200-200 640-640Z"/></svg>',
        start: '<svg viewBox="0 -960 960 960" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M320-200v-560l440 280-440 280Zm80-280Zm0 134 210-134-210-134v268Z"/></svg>',
        pause: '<svg viewBox="0 -960 960 960" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M520-200v-560h240v560H520Zm-320 0v-560h240v560H200Zm400-80h80v-400h-80v400Zm-320 0h80v-400h-80v400Zm0-400v400-400Zm320 0v400-400Z"/></svg>',
        resume: '<svg viewBox="0 -960 960 960" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M320-200v-560l440 280-440 280Zm80-280Zm0 134 210-134-210-134v268Z"/></svg>',
        save: '<svg viewBox="0 -960 960 960" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false"><path d="M840-680v480q0 33-23.5 56.5T760-120H200q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h480l160 160Zm-80 34L646-760H200v560h560v-446ZM480-240q50 0 85-35t35-85q0-50-35-85t-85-35q-50 0-85 35t-35 85q0 50 35 85t85 35ZM240-560h360v-160H240v160Zm-40-86v446-560 114Z"/></svg>',
        check: '<svg viewBox="0 -960 960 960" width="18" height="18" fill="currentColor" aria-hidden="true" focusable="false"><path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/></svg>'
    });
    // Three stage presets per user, kept in the user's dashboard settings (Cloudflare D1) as
    // preferences: each value is a JSON string {"name": "...", "stages": [ids]}.
    const PRESET_COUNT = 3;
    const PRESET_KEY_PREFIX = 'orderedByWh.preset';
    const PRESET_NAME_MAX = 24;

    let ORDERED_CODES = new Set();
    let running = false;
    let paused = false;
    let processing = false;
    let stopRequested = false;
    let activeWorkers = 0;
    let destroyed = false;
    let domController = new AbortController();

    let total = 0;
    let completed = 0;
    let orderedFound = 0;
    let orderedProgress = 0;
    let deletedLogs = 0;
    let skippedTickets = 0;
    // Whole-run progress: every ticket has three steps (fetch, match, note and move), so the bar moves
    // across the entire automation instead of jumping once per finished ticket.
    const STEPS_PER_TICKET = 3;
    let ticketSteps = new Map();

    let report = [];
    let lastLogFormat = 0;

    let xlsxPromise = null;

    async function ensureXLSX() {
        if (window.XLSX?.read && window.XLSX?.utils?.sheet_to_json) return window.XLSX;
        if (!xlsxPromise) {
            xlsxPromise = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                const finish = error => {
                    script.onload = null;
                    script.onerror = null;
                    if (error) {
                        xlsxPromise = null;
                        script.remove();
                        reject(error);
                    } else {
                        resolve(window.XLSX);
                    }
                };
                script.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
                script.async = true;
                script.onload = () => window.XLSX?.read && window.XLSX?.utils?.sheet_to_json
                    ? finish()
                    : finish(new Error('Excel library loaded but is unavailable'));
                script.onerror = () => finish(new Error('Unable to load Excel library. Check the network connection and try again.'));
                (document.head || document.documentElement).appendChild(script);
            });
        }
        return xlsxPromise;
    }

    let alternativeLineModel = null;
    let systrayTimer = null;

    const sleep = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

    function getContext() {
        const context =
              window.odoo?.session_info?.user_context || {};

        return {
            ...context,
            uid: window.odoo?.session_info?.uid,
            allowed_company_ids: [2],
            active_id: 69,
            active_ids: [69]
        };
    }

    async function rpc(url, model, method, args, kwargs = {}) {
        const response = await fetch(url, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', method: 'call', params: { model, method, args, kwargs }, id: Date.now() + Math.random() })
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) throw new Error(`Odoo RPC request failed (${response.status})`);
        if (data.error) {
            const details = data.error.data || {};
            const error = new Error(details.message || data.error.message || 'Odoo RPC Error');
            error.data = details;
            error.odooError = data.error;
            throw error;
        }
        return data.result;
    }

    // ---- Ticket list -------------------------------------------------------------------------
    // The tickets come from Odoo, never from the list on screen (which shows 80 per group): "My Tickets"
    // alone, as Odoo builds it with every other filter removed (Quotation Station, assigned to the
    // signed-in user), in the stages picked at Start. Every matching ticket, with no page limit.
    function m2oId(value) {
        return Number(Array.isArray(value) ? value[0] : value) || 0;
    }

    function currentUserId() {
        return Number(window.odoo?.session_info?.uid || 0);
    }

    function myTicketsDomain() {
        return [['team_id', '=', QUOTATION_TEAM_ID], ['user_id', '=', currentUserId()]];
    }

    async function loadStageCounts() {
        if (!currentUserId()) throw new Error('Odoo user not found');
        const groups = await rpc('/web/dataset/call_kw/helpdesk.ticket/read_group', 'helpdesk.ticket', 'read_group', [], {
            domain: [...myTicketsDomain(), ['stage_id', 'in', [...PICKABLE_STAGE_IDS]]],
            fields: ['stage_id'],
            groupby: ['stage_id'],
            lazy: true,
            context: getContext()
        });
        const counts = new Map();
        const names = new Map();
        for (const group of Array.isArray(groups) ? groups : []) {
            const id = m2oId(group.stage_id);
            counts.set(id, Number(group.stage_id_count ?? group.__count ?? 0) || 0);
            if (Array.isArray(group.stage_id) && group.stage_id[1]) names.set(id, String(group.stage_id[1]));
        }
        return PICKABLE_STAGES.map(([id, name]) => ({ id, name: names.get(id) || name, count: counts.get(id) || 0 }));
    }

    async function loadTickets(stageIds) {
        const stages = [...stageIds].filter(id => PICKABLE_STAGE_IDS.has(id));
        if (!stages.length || !currentUserId()) return [];
        const rows = await rpc('/web/dataset/call_kw/helpdesk.ticket/search_read', 'helpdesk.ticket', 'search_read', [[...myTicketsDomain(), ['stage_id', 'in', stages]]], { fields: ['id'], order: 'id asc', context: getContext() });
        const seen = new Set();
        const tickets = [];
        for (const row of Array.isArray(rows) ? rows : []) {
            const id = Number(row.id);
            if (!Number.isSafeInteger(id) || seen.has(id)) continue;
            seen.add(id);
            tickets.push(id);
        }
        return tickets;
    }

    // The ticket as Odoo has it right before Fetch: still in Quotation Station, still the user's, and
    // still in one of the picked stages.
    async function readTicketStage(ticketId) {
        const row = (await rpc('/web/dataset/call_kw/helpdesk.ticket/read', 'helpdesk.ticket', 'read', [[ticketId], ['stage_id', 'team_id', 'user_id']], { context: getContext() }))?.[0];
        return { stageId: m2oId(row?.stage_id), teamId: m2oId(row?.team_id), userId: m2oId(row?.user_id) };
    }

    // ---- Fetch and limited items ------------------------------------------------------------
    // Per ticket the tool presses Fetch (action_fetch_suitable_alternatives) and acts only when Odoo
    // answers with the limited items modal (alternative.wizard) or writes the limited items table to the
    // chatter. Any other answer (No items need to check, Failed to get alternatives, an Odoo error or any
    // other message) skips the ticket: Odoo logs nothing for those, so nothing is deleted either.
    const WIZARD_MODEL = 'alternative.wizard';
    const DEFAULT_WIZARD_LINE_MODEL = 'alternative.lines.wizard';
    // Odoo writes two chatter messages during Fetch: the JSON request and the limited items table. The
    // tool deletes them only when no limited item is ordered, and never once they are older than this.
    const FETCH_LOG_MAX_AGE_MS = 10 * 60 * 1000;
    const FETCH_LOG_CLOCK_SKEW_MS = 2 * 60 * 1000;

    function normalizeHzb(value) {
        const text = String(value ?? '').trim().replace(/\.0+$/, '');
        return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, '') : '';
    }

    function ticketContext(ticketId) {
        return { ...getContext(), active_id: ticketId, active_ids: [ticketId], active_model: 'helpdesk.ticket' };
    }

    function htmlText(html) {
        const parsed = new DOMParser().parseFromString(String(html || ''), 'text/html');
        return String(parsed.body?.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
    }

    // "NAME ( pack ), 2.0 strip of 10.00 tablet, 12345": the HZB is the last comma part.
    function limitedItem(text) {
        const limitedDrug = String(text || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').replace(/^\s*\*?\s*limited\s+drug\s*:\s*/i, '').trim();
        if (!limitedDrug) return null;
        const lastPart = limitedDrug.split(',').pop();
        const hzb = normalizeHzb(lastPart) || normalizeHzb(limitedDrug.match(/\b\d+\b/g)?.pop());
        return hzb ? { hzb, limitedDrug } : null;
    }

    async function fetchSuitableAlternatives(ticketId) {
        return rpc('/web/dataset/call_button', 'helpdesk.ticket', 'action_fetch_suitable_alternatives', [[ticketId]], { context: ticketContext(ticketId) });
    }

    async function getWizardLineModel() {
        if (alternativeLineModel) return alternativeLineModel;
        try {
            const fields = await rpc('/web/dataset/call_kw/alternative.wizard/fields_get', WIZARD_MODEL, 'fields_get', [['alternative_lines_ids']], { attributes: ['relation'], context: getContext() });
            alternativeLineModel = fields?.alternative_lines_ids?.relation || DEFAULT_WIZARD_LINE_MODEL;
            return alternativeLineModel;
        } catch {
            return DEFAULT_WIZARD_LINE_MODEL;
        }
    }

    // The modal's limited items: every header line of the alternatives table (all of them, not only the
    // 40 the Odoo screen loads) and the "no selected alternatives" list.
    async function readWizardLimitedItems(wizardId, ticketId) {
        const context = ticketContext(ticketId);
        const wizard = (await rpc('/web/dataset/call_kw/alternative.wizard/read', WIZARD_MODEL, 'read', [[wizardId], ['non_selected_drugs', 'alternative_lines_ids']], { context }))?.[0];
        if (!wizard) throw new Error('Limited items modal not found');
        const items = [];
        const lineIds = Array.isArray(wizard.alternative_lines_ids) ? wizard.alternative_lines_ids : [];
        if (lineIds.length) {
            const model = await getWizardLineModel();
            const lines = await rpc(`/web/dataset/call_kw/${model}/read`, model, 'read', [lineIds, ['is_header', 'limited_drug']], { context });
            for (const line of lines || []) if (line.is_header) items.push(limitedItem(line.limited_drug));
        }
        const list = new DOMParser().parseFromString(String(wizard.non_selected_drugs || ''), 'text/html');
        for (const entry of list.querySelectorAll('li')) items.push(limitedItem(entry.textContent));
        return items.filter(Boolean);
    }

    function cleanDrugName(value) {
        return String(value || '')
            .replace(
            /^\s*\*limited\s+drug\s*:\s*/i,
            ''
        )
            .replace(
            /\s+ordered\s*$/i,
            ''
        )
            .trim();
    }

    function addReportRows(ticketId, matches) {
        for (const item of matches || []) {
            report.push({
                'Ticket ID': ticketId,
                'HZB': item.hzb,
                'Product Name': cleanDrugName(
                    item.limitedDrug
                )
            });
        }
    }

    async function downloadReport() {
        if (!report.length) {
            return;
        }

        const library = await ensureXLSX();
        const worksheet =
              library.utils.json_to_sheet(
                  report
              );

        worksheet['!cols'] = [
            { wch: 14 },
            { wch: 14 },
            { wch: 60 }
        ];

        const workbook =
              library.utils.book_new();

        library.utils.book_append_sheet(
            workbook,
            worksheet,
            'Ordered'
        );

        const now =
              new Date();

        const date =
              [
                  now.getFullYear(),
                  String(now.getMonth() + 1).padStart(2, '0'),
                  String(now.getDate()).padStart(2, '0')
              ].join('-');

        const time =
              [
                  String(now.getHours()).padStart(2, '0'),
                  String(now.getMinutes()).padStart(2, '0'),
                  String(now.getSeconds()).padStart(2, '0')
              ].join('-');

        const fileName =
              `ORDERED_BY_WH_${date}_${time}.xlsx`;

        library.writeFile(
            workbook,
            fileName
        );
    }

    async function postLogNote(ticketId, matches) {
        if (!matches.length) return;
        const escapeHtml = value => String(value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        // 15 plain-text shapes, reviewed with the user. Each note picks one shape at random (never the same
        // shape twice in a row) and one spelling of the word: ordered, Ordered or ORDERED.
        const items = matches.map(item => {
            const hzb = String(item.hzb || '').trim();
            const full = cleanDrugName(item.limitedDrug);
            let name = full.replace(/,\s*\d+(?:\.\d+)?\s+(?:(?:pack|strip|box|bottle|vial|sachet)\s+of\b|(?:unit|tablet|capsule)\b).*$/i, '').trim();
            if (hzb) name = name.replace(new RegExp(`,\\s*${hzb}\\s*$`), '').trim();
            const quantity = full.slice(name.length).replace(/^\s*,\s*/, '').replace(hzb ? new RegExp(`,?\\s*${hzb}\\s*$`) : /$^/, '').trim();
            const brand = name.split(/\s*\(|\s+-\s+/)[0].trim() || name;
            return { full: escapeHtml(full), name: escapeHtml(name), quantity: escapeHtml(quantity), hzb: escapeHtml(hzb), brand: escapeHtml(brand), limited: escapeHtml('Limited Drug: ' + full) };
        });
        const words = ['ordered', 'Ordered', 'ORDERED'];
        const word = words[Math.floor(Math.random() * words.length)];
        const shapes = [
            () => [word, ...items.map(item => item.limited)],
            () => [...items.map(item => item.full), word],
            () => items.map(item => `${item.name} ---&gt; ${word}`),
            () => [word],
            () => items.flatMap((item, index) => index ? ['', item.limited, word] : [item.limited, word]),
            () => [...items.map(item => item.limited), word],
            () => items.map(item => `${item.name} - ${item.hzb} --&gt; ${word}`),
            () => items.map(item => `${item.name}, ${word}`),
            () => [word, ...items.map(item => `- ${item.name}`)],
            () => [word, ...items.map(item => `${item.name} (${item.hzb})`)],
            () => items.map(item => `${item.name}, ${item.quantity} -&gt; ${word}`),
            () => items.map(item => `${item.name} &gt;&gt; ${word}`),
            () => [...items.map(item => `${item.name} - ${item.quantity}`), '', word],
            () => items.map(item => item.brand),
            () => [word, ...items.map(item => item.brand)]
        ];
        const choices = shapes.map((_, index) => index + 1).filter(shape => shape !== lastLogFormat);
        const format = choices[Math.floor(Math.random() * choices.length)];
        lastLogFormat = format;
        const body = shapes[format - 1]().join('<br>');
        const context = { ...getContext(), active_id: ticketId, active_ids: [ticketId], active_model: 'helpdesk.ticket' };
        await rpc('/web/dataset/call_kw/helpdesk.ticket/message_post', 'helpdesk.ticket', 'message_post', [[ticketId]], { body, message_type: 'comment', subtype_xmlid: 'mail.mt_note', context });
    }

    async function moveToOrderedByWH(ticketId, previousStageId) {
        const context = {
            ...getContext(),
            active_id: ticketId,
            active_ids: [ticketId],
            active_model: 'helpdesk.ticket'
        };

        const result = await rpc(
            '/web/dataset/call_kw/helpdesk.ticket/write',
            'helpdesk.ticket',
            'write',
            [
                [ticketId],
                {
                    stage_id: ORDERED_STAGE_ID,
                    previous_state_id: previousStageId
                }
            ],
            { context }
        );

        if (result !== true) {
            throw new Error(
                `Stage write failed for ticket ${ticketId}`
            );
        }

        return true;
    }

    // ---- Chatter messages written by Fetch --------------------------------------------------
    function currentPartnerId() {
        return Number(window.odoo?.session_info?.partner_id || 0);
    }

    async function getNewestMessageId(ticketId) {
        const rows = await rpc('/web/dataset/call_kw/mail.message/search_read', 'mail.message', 'search_read', [[['model', '=', 'helpdesk.ticket'], ['res_id', '=', ticketId]]], { fields: ['id'], order: 'id desc', limit: 1, context: getContext() });
        return Number(rows?.[0]?.id) || 0;
    }

    function messageTimestamp(message) {
        const value = String(message?.date || '').trim();
        if (!value) return NaN;
        const timestamp = Date.parse(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
        return Number.isFinite(timestamp) ? timestamp : NaN;
    }

    function isFetchTable(body) {
        return /<table[\s>]/i.test(String(body || '')) && /limited\s+drug\s*:/i.test(htmlText(body));
    }

    function isFetchPayload(body, ticketId) {
        const text = htmlText(body).toLowerCase();
        return text.includes(`ticket:${ticketId}`) && ['payer', 'corporate', 'identifier', 'drugs'].every(key => text.includes(`'${key}'`) || text.includes(`"${key}"`));
    }

    function tableLimitedItems(body) {
        const items = [];
        const html = String(body || '');
        for (const match of html.matchAll(/limited\s+drug\s*:([\s\S]*?)(?=<br\b|<\/p>|<table\b|<\/div>)/gi)) items.push(limitedItem(htmlText(match[1])));
        return items.filter(Boolean);
    }

    function payloadHzbs(body) {
        const text = htmlText(body);
        const drugs = text.slice(text.search(/['"]drugs['"]/));
        return [...drugs.matchAll(/['"]id['"]\s*:\s*['"]?(\d+)/g)].map(match => normalizeHzb(match[1])).filter(Boolean);
    }

    // A message is the tool's to delete only when all of these hold: it is on this ticket, newer than the
    // newest message the ticket had right before Fetch, written by the signed-in user as an Odoo
    // notification (never a note or a message someone typed), it is the limited items table or the JSON
    // request of this ticket, and it is at most 10 minutes old.
    function isFetchLog(message, ticketId, afterId, partnerId, now = Date.now()) {
        const id = Number(message?.id);
        const authorId = Number(Array.isArray(message?.author_id) ? message.author_id[0] : message?.author_id) || 0;
        const timestamp = messageTimestamp(message);
        if (!Number.isSafeInteger(id) || id <= afterId) return false;
        if (message.model !== 'helpdesk.ticket' || Number(message.res_id) !== ticketId) return false;
        if (!partnerId || authorId !== partnerId || message.message_type !== 'notification') return false;
        if (!Number.isFinite(timestamp)) return false;
        const age = now - timestamp;
        if (age > FETCH_LOG_MAX_AGE_MS || age < -FETCH_LOG_CLOCK_SKEW_MS) return false;
        return isFetchTable(message.body) || isFetchPayload(message.body, ticketId);
    }

    async function readFetchLogs(ticketId, afterId) {
        const partnerId = currentPartnerId();
        if (!partnerId) return { tables: [], payloads: [] };
        const rows = await rpc('/web/dataset/call_kw/mail.message/search_read', 'mail.message', 'search_read', [[
            ['model', '=', 'helpdesk.ticket'],
            ['res_id', '=', ticketId],
            ['id', '>', afterId],
            ['author_id', '=', partnerId],
            ['message_type', '=', 'notification']
        ]], { fields: ['id', 'body', 'date', 'author_id', 'message_type', 'model', 'res_id'], order: 'id asc', limit: 20, context: getContext() });
        const logs = (Array.isArray(rows) ? rows : []).filter(message => isFetchLog(message, ticketId, afterId, partnerId));
        return {
            tables: logs.filter(message => isFetchTable(message.body)),
            payloads: logs.filter(message => !isFetchTable(message.body) && isFetchPayload(message.body, ticketId))
        };
    }

    async function deleteFetchLogs(ticketId, afterId, logs) {
        const partnerId = currentPartnerId();
        const now = Date.now();
        const ids = [...new Set([...(logs?.tables || []), ...(logs?.payloads || [])]
            .filter(message => isFetchLog(message, ticketId, afterId, partnerId, now))
            .map(message => Number(message.id)))];
        if (!ids.length) return 0;
        const result = await rpc('/web/dataset/call_kw/mail.message/unlink', 'mail.message', 'unlink', [ids], { context: getContext() });
        return result === true ? ids.length : 0;
    }

    function uniqueByHzb(items) {
        const seen = new Map();
        for (const item of items) if (item?.hzb && !seen.has(item.hzb)) seen.set(item.hzb, item);
        return [...seen.values()];
    }

    // ---- One attempt on one ticket ----------------------------------------------------------
    // Outcomes:
    //   'ordered' moved to Ordered By WH (Fetch messages kept, log note added)
    //   'clean'   no ordered item; the Fetch messages were removed
    //   'skip'    No items need to check, or the ticket left the picked stages, the station or the user
    //   'retry'   Failed to get alternatives, an error, or any answer other than the limited items
    // job.afterId is the ticket's newest message before its first Fetch, so messages left by an earlier
    // attempt are still the tool's to remove.
    const NO_ITEMS_TEXT = /no\s+items?\s+(?:need|needs)\s+to\s+(?:be\s+)?check/i;

    function answerText(value) {
        if (typeof value === 'string') return value;
        try { return JSON.stringify(value ?? ''); } catch { return String(value || ''); }
    }

    function errorText(error) {
        const details = error?.data || error?.odooError?.data || {};
        return [error?.message, details.message, details.name, error?.odooError?.message].filter(Boolean).join(' ');
    }

    async function processTicket(job) {
        if (!running || destroyed) return 'retry';
        const ticketId = job.id;
        const [ticket, newestId] = await Promise.all([readTicketStage(ticketId), getNewestMessageId(ticketId)]);
        if (ticket.teamId !== QUOTATION_TEAM_ID || ticket.userId !== currentUserId() || !activeStageIds.has(ticket.stageId)) return 'skip';
        if (job.afterId === null) job.afterId = newestId;
        const afterId = job.afterId;
        let action;
        try {
            action = await fetchSuitableAlternatives(ticketId);
        } catch (error) {
            return NO_ITEMS_TEXT.test(errorText(error)) ? 'skip' : 'retry';
        }
        markStep(ticketId, 1);
        if (NO_ITEMS_TEXT.test(answerText(action))) return 'skip';
        const wizardId = action && typeof action === 'object' && action.res_model === WIZARD_MODEL ? Number(action.res_id) || 0 : 0;
        const [wizardItems, logs] = await Promise.all([
            wizardId ? readWizardLimitedItems(wizardId, ticketId).catch(() => null) : Promise.resolve(null),
            readFetchLogs(ticketId, afterId).catch(() => null)
        ]);
        const tableItems = (logs?.tables || []).flatMap(message => tableLimitedItems(message.body));
        // Neither the modal nor the table: any other answer.
        if (!wizardId && !tableItems.length) return 'retry';
        const payloadItems = (logs?.payloads || []).flatMap(message => payloadHzbs(message.body)).map(hzb => ({ hzb, limitedDrug: hzb }));
        // The limited items could not be read from anywhere: decide nothing yet.
        if (wizardItems === null && !tableItems.length && !payloadItems.length) return 'retry';
        const limited = uniqueByHzb([...(wizardItems || []), ...tableItems, ...payloadItems]);
        const matches = limited.filter(item => ORDERED_CODES.has(item.hzb));
        markStep(ticketId, 2);
        if (matches.length) {
            orderedFound++;
            updateStats();
            if (ticket.stageId === ORDERED_STAGE_ID) {
                // Already in Ordered By WH: no second move (it would overwrite the previous stage) and
                // no second log note. Its Fetch messages stay.
                orderedProgress++;
                addReportRows(ticketId, matches);
                updateStats();
                return 'ordered';
            }
            // Move first, then the log note: an ordered ticket leaves its stage before anything else.
            try {
                await moveToOrderedByWH(ticketId, ticket.stageId);
            } catch (error) {
                orderedFound--;
                updateStats();
                throw error;
            }
            orderedProgress++;
            addReportRows(ticketId, matches);
            updateStats();
            await postLogNote(ticketId, matches).catch(() => {});
            return 'ordered';
        }
        const removed = await deleteFetchLogs(ticketId, afterId, logs || await readFetchLogs(ticketId, afterId).catch(() => null)).catch(() => 0);
        if (removed) deletedLogs += removed;
        return 'clean';
    }

    function updateStats() {
        const totalEl =
              document.getElementById(
                  'ordered-total'
              );

        const foundEl =
              document.getElementById(
                  'ordered-found'
              );

        const progressEl =
              document.getElementById(
                  'ordered-progress-count'
              );

        const codeEl =
              document.getElementById(
                  'ordered-code-count'
              );

        if (totalEl) {
            totalEl.textContent =
                total;
        }

        if (foundEl) {
            foundEl.textContent =
                orderedFound;
        }

        updateProgress();

        if (progressEl) {
            progressEl.textContent =
                `${orderedProgress}/${orderedFound}`;
        }

        const skippedEl = document.getElementById('ordered-skipped');
        if (skippedEl) skippedEl.textContent = skippedTickets;

        if (codeEl) {
            codeEl.textContent =
                `${ORDERED_CODES.size} HZB`;
        }

        updateCounter();
        updateControls();
    }

    function updateStatus(text) {
        const status =
              document.getElementById(
                  'ordered-status-text'
              );

        if (status) {
            status.textContent =
                text;
        }

        const dot =
              document.getElementById(
                  'ordered-status-dot'
              );

        if (dot) {
            dot.style.background =
                text === 'RUNNING' || String(text).startsWith('FETCH') || String(text).startsWith('FINISHED')
                ? '#1e7e34'
            : text === 'PAUSED' || text === 'STOPPING'
                ? '#b26b00'
            : text === 'ERROR'
                ? '#b3261e'
            : '#5c5560';
        }

        updateCounter();
    }

    function updateControls() {
        const start =
              document.getElementById(
                  'ordered-start'
              );

        const pause =
              document.getElementById(
                  'ordered-pause'
              );

        const resume =
              document.getElementById(
                  'ordered-resume'
              );

        if (!start || !pause || !resume) {
            return;
        }

        start.disabled =
            running;

        pause.disabled =
            !running;

        resume.disabled =
            !running;
    }

    const hasCentralSystray = () => Boolean(window.YODAWY_TOOLS_MANAGER?.systrayMenu?.isActive);

    function registerCentralLauncher() {
        window.YODAWY_TOOLS_MANAGER?.systrayMenu?.register?.(TOOL_ID, {
            launch: () => {
                const panel = document.getElementById('ordered-panel');
                if (panel && !destroyed) panel.classList.toggle('open');
            },
            getCount: () => orderedFound > 99 ? '99+' : String(orderedFound)
        });
    }

    function updateCounter() {
        const counter =
              document.getElementById(
                  'ordered-counter'
              );

        if (counter) {
            counter.textContent =
                orderedFound > 99
                ? '99+'
            : orderedFound;
        }
        window.YODAWY_TOOLS_MANAGER?.systrayMenu?.updateBadges?.();
    }

    async function loadExcel(file) {
        if (!file || destroyed) {
            return;
        }

        try {
            updateStatus(
                'LOADING EXCEL LIBRARY'
            );

            const library = await ensureXLSX();
            if (destroyed) return;

            updateStatus(
                'READING EXCEL'
            );

            const buffer =
                  await file.arrayBuffer();

            const workbook =
                  library.read(
                      buffer,
                      {
                          type: 'array'
                      }
                  );

            const sheetName =
                  workbook.SheetNames[0];

            if (!sheetName) {
                throw new Error(
                    'Excel file is empty'
                );
            }

            const sheet =
                  workbook.Sheets[
                      sheetName
                  ];

            const rows =
                  library.utils.sheet_to_json(
                      sheet,
                      {
                          header: 1,
                          defval: ''
                      }
                  );

            if (!rows.length) {
                throw new Error(
                    'Excel file is empty'
                );
            }

            const headers =
                  rows[0].map(value =>
                              String(value)
                              .trim()
                              .toLowerCase()
                             );

            const hzbIndex =
                  headers.findIndex(
                      header =>
                      header === 'hzb'
                  );

            if (hzbIndex === -1) {
                throw new Error(
                    'HZB column not found'
                );
            }

            const codes =
                  new Set();

            for (
                let i = 1;
                i < rows.length;
                i++
            ) {
                const value =
                      rows[i]?.[hzbIndex];

                if (
                    value === '' ||
                    value === null ||
                    value === undefined
                ) {
                    continue;
                }

                // A number cell (12345 or 12345.0) is one HZB; a text cell may list several.
                const text =
                      typeof value === 'number' ? String(Math.trunc(value)) : String(value).trim();

                const matches =
                      text.replace(/(\d)\.0+\b/g, '$1').match(/\b\d+\b/g);

                if (!matches) {
                    continue;
                }

                for (const code of matches) {
                    const hzb = normalizeHzb(code);
                    if (hzb) codes.add(hzb);
                }
            }

            if (!codes.size) {
                throw new Error(
                    'No HZB values found'
                );
            }

            ORDERED_CODES =
                codes;

            updateStats();

            updateStatus(
                'EXCEL LOADED'
            );

            const fileName =
                  document.getElementById(
                      'ordered-file-name'
                  );

            if (fileName) {
                fileName.textContent =
                    `${file.name} • ${ORDERED_CODES.size} HZB`;
            }

            const input =
                  document.getElementById(
                      'ordered-excel-file'
                  );

            if (input) {
                input.value = '';
            }
        } catch (error) {
            ORDERED_CODES =
                new Set();

            updateStats();

            updateStatus(
                'ERROR'
            );

            const fileName =
                  document.getElementById(
                      'ordered-file-name'
                  );

            if (fileName) {
                fileName.textContent =
                    error.message ||
                    'Excel error';
            }
        }
    }

    function createPanel() {
        if (
            document.getElementById(
                'ordered-panel'
            )
        ) {
            return;
        }

        document
            .getElementById(
            'ordered-style'
        )
            ?.remove();

        const style =
              document.createElement('style');

        style.id =
            'ordered-style';

        style.textContent = `
            #ordered-systray-item{
                display:flex!important;
                align-items:center!important;
                justify-content:center!important;
                width:42px!important;
                height:46px!important;
                padding:0!important;
                margin:0!important;
                flex:0 0 42px!important;
                order:-999!important
            }

            #ordered-systray-button{
                position:relative!important;
                display:flex!important;
                align-items:center!important;
                justify-content:center!important;
                width:42px!important;
                height:46px!important;
                padding:0!important;
                margin:0!important;
                border:0!important;
                background:transparent!important;
                color:rgba(255,255,255,.8)!important;
                cursor:pointer!important;
                outline:0!important
            }

            #ordered-systray-button:hover{
                background:rgba(255,255,255,.08)!important;
                color:#fff!important
            }

            #ordered-systray-button svg{
                display:block!important;
                width:18px!important;
                height:18px!important;
                fill:currentColor!important
            }

            #ordered-counter{
                position:absolute;
                top:6px;
                right:4px;
                min-width:14px;
                height:14px;
                padding:0 3px;
                display:flex;
                align-items:center;
                justify-content:center;
                box-sizing:border-box;
                border-radius:50%;
                background:#875A7B;
                color:#fff;
                font:700 12px/14px Arial,sans-serif;
                pointer-events:none
            }

            #ordered-panel{
                display:none;
                position:fixed;
                right:20px;
                bottom:20px;
                width:600px;
                z-index:999999;
                background:#fff;
                color:#666;
                border:1px solid #68465f;
                border-radius:8px;
                box-shadow:0 4px 12px rgba(0,0,0,.15);
                font-family:-apple-system,BlinkMacSystemFont,
                    "Segoe UI",Roboto,Arial,sans-serif;
                overflow:hidden
            }

            #ordered-panel.open{
                display:block
            }

            #ordered-header{
                height:48px;
                display:flex;
                align-items:center;
                justify-content:space-between;
                padding:0 12px;
                background:#875A7B;
                color:#fff
            }

            #ordered-title{
                display:flex;
                align-items:center;
                gap:9px
            }

            #ordered-logo{
                width:28px;
                height:28px;
                display:flex;
                align-items:center;
                justify-content:center;
                border-radius:4px;
                background:#68465f;
                font-size:13px;
                font-weight:700
            }

            #ordered-name{
                display:flex;
                flex-direction:column;
                line-height:1.2
            }

            #ordered-name strong{
                font-size:13px
            }

            #ordered-name span{
                margin-top:2px;
                font-size:12px;
                color:rgba(255,255,255,.75)
            }

            #ordered-close{
                width:28px;
                height:28px;
                border:1px solid rgba(255,255,255,.35);
                border-radius:4px;
                background:transparent;
                color:#fff;
                cursor:pointer;
                font-size:17px
            }

            #ordered-body{
                padding:12px
            }

            #ordered-code-info{
                display:flex;
                align-items:center;
                justify-content:space-between;
                min-height:42px;
                padding:7px 9px;
                margin-bottom:10px;
                border:1px solid #d9d9d9;
                border-radius:4px
            }

            #ordered-code-label{
                font-size:12px;
                font-weight:600
            }

            #ordered-code-count{
                color:#875A7B;
                font-size:12px;
                font-weight:700
            }

            #ordered-upload{
                display:flex;
                align-items:center;
                gap:8px;
                min-height:42px;
                padding:7px 9px;
                margin-bottom:10px;
                border:1px solid #d9d9d9;
                border-radius:4px;
                background:#fff
            }

            #ordered-upload-button{
                flex:0 0 auto;
                height:28px;
                padding:0 10px;
                border:1px solid #68465f;
                border-radius:4px;
                background:#875A7B;
                color:#fff;
                font-size:12px;
                font-weight:600;
                cursor:pointer
            }

            #ordered-upload-button:hover{
                background:#68465f
            }

            #ordered-file-name{
                min-width:0;
                flex:1;
                overflow:hidden;
                white-space:nowrap;
                text-overflow:ellipsis;
                font-size:12px;
                color:#888
            }

            #ordered-excel-file{
                display:none
            }

            #ordered-stats{
                display:grid;
                grid-template-columns:1fr 1fr;
                gap:7px;
                margin-bottom:10px
            }

            .ordered-stat{
                min-height:52px;
                padding:7px 9px;
                border:1px solid #d9d9d9;
                border-radius:4px;
                background:#fff;
                box-sizing:border-box
            }

            .ordered-stat-label{
                font-size:12px;
                font-weight:600;
                color:#777;
                line-height:1.2
            }

            .ordered-stat-value{
                margin-top:4px;
                color:#875A7B;
                font-size:15px;
                font-weight:700;
                line-height:1
            }

            #ordered-status{
                display:flex;
                align-items:center;
                gap:7px;
                height:32px;
                padding:0 9px;
                margin-bottom:10px;
                background:#f8f8f8;
                border:1px solid #e3e3e3;
                border-radius:4px
            }

            #ordered-status-dot{
                width:7px;
                height:7px;
                border-radius:50%;
                background:#666
            }

            #ordered-status-text{
                font-size:12px;
                font-weight:600
            }

            .ordered-progress-row{
                display:flex;
                align-items:center;
                justify-content:space-between;
                margin-bottom:4px
            }

            .ordered-progress-label{
                font-size:12px;
                font-weight:600;
                color:#777
            }

            .ordered-progress-value{
                font-size:12px;
                font-weight:700;
                color:#875A7B
            }

            .ordered-progress{
                height:4px;
                margin-bottom:9px;
                background:#eee;
                border-radius:4px;
                overflow:hidden
            }

            .ordered-progress-bar{
                width:0;
                height:100%;
                background:#875A7B;
                transition:width .2s ease
            }

            #ordered-controls{
                display:flex;
                gap:7px;
                margin-top:2px
            }

            .ordered-btn{
                height:36px;
                flex:1;
                border:1px solid #68465f;
                border-radius:4px;
                font-size:12px;
                font-weight:600;
                cursor:pointer
            }

            #ordered-start,
            #ordered-resume{
                background:#875A7B;
                color:#fff
            }

            #ordered-pause{
                background:#fff;
                color:#875A7B
            }

            .ordered-btn:hover{
                opacity:.9
            }

            #ordered-start:disabled,
            #ordered-pause:disabled,
            #ordered-resume:disabled{
                background:#aaa;
                border-color:#aaa;
                color:#fff;
                opacity:1;
                cursor:not-allowed
            }

            #ordered-start:disabled:hover,
            #ordered-pause:disabled:hover,
            #ordered-resume:disabled:hover{
                background:#aaa;
                border-color:#aaa;
                color:#fff;
                opacity:1
            }

            /* Material 3 layer, shared with the Stock panel: Roboto type scale, 8px grid, Odoo purple #875a7b for
               actions, one neutral palette. The :is() id chain lifts these rules above the dashboard theme. */
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift){width:600px!important;max-width:calc(100vw - 40px)!important;border:1px solid #e8e2e7!important;border-radius:16px!important;background:#fff!important;color:#1d1b1e!important;box-shadow:0 8px 24px rgba(29,27,30,.16)!important;overflow:hidden!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift),html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) *{font-family:Roboto,"Nunito Sans",Cairo,system-ui,-apple-system,sans-serif!important;letter-spacing:normal!important;text-transform:none!important;box-sizing:border-box!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-header{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:12px!important;height:auto!important;min-height:64px!important;padding:12px 16px!important;border-bottom:1px solid #e8e2e7!important;background:#fff!important;color:#1d1b1e!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-title{display:flex!important;align-items:center!important;gap:12px!important;min-width:0!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-logo{display:grid!important;place-items:center!important;width:40px!important;height:40px!important;flex:0 0 40px!important;border:0!important;border-radius:12px!important;background:#875a7b!important;color:#fff!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-logo svg{display:block!important;width:24px!important;height:24px!important;color:#fff!important;fill:currentColor!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-name{display:flex!important;flex-direction:column!important;min-width:0!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-name strong{color:#1d1b1e!important;font-size:16px!important;font-weight:500!important;line-height:24px!important;white-space:nowrap!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-name span{margin:0!important;color:#5c5560!important;font-size:12px!important;font-weight:400!important;line-height:16px!important;white-space:nowrap!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-close{display:grid!important;place-items:center!important;width:40px!important;height:40px!important;min-width:40px!important;min-height:40px!important;padding:0!important;border:0!important;border-radius:20px!important;background:transparent!important;color:#5c5560!important;box-shadow:none!important;cursor:pointer!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-close svg *,html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-upload-button svg *,html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-btn svg *{fill:currentColor!important;color:inherit!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-close:hover{background:#f8f5f7!important;color:#1d1b1e!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-close svg{display:block!important;width:20px!important;height:20px!important;color:inherit!important;fill:currentColor!important;visibility:visible!important;opacity:1!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-body{display:flex!important;flex-direction:column!important;gap:12px!important;padding:16px!important;background:#f8f5f7!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-upload{display:flex!important;align-items:center!important;gap:12px!important;min-height:0!important;margin:0!important;padding:12px 16px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-upload-button{display:inline-flex!important;align-items:center!important;gap:8px!important;flex:0 0 auto!important;height:40px!important;min-height:40px!important;padding:0 16px 0 12px!important;border:1px solid #cfc6cd!important;border-radius:20px!important;background:#fff!important;color:#875a7b!important;font-size:14px!important;font-weight:500!important;white-space:nowrap!important;cursor:pointer!important;box-shadow:none!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-upload-button:hover{background:#f8f5f7!important;color:#68465f!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-upload-button svg,html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-btn svg{display:block!important;width:20px!important;height:20px!important;flex:0 0 20px!important;fill:currentColor!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-file-name{flex:1 1 auto!important;min-width:0!important;overflow:hidden!important;color:#5c5560!important;font-size:14px!important;font-weight:400!important;text-overflow:ellipsis!important;white-space:nowrap!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-code-info{display:inline-flex!important;align-items:center!important;gap:8px!important;flex:0 0 auto!important;min-height:0!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;white-space:nowrap!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-code-label{color:#5c5560!important;font-size:12px!important;font-weight:500!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-code-count{display:inline-flex!important;align-items:center!important;height:24px!important;padding:0 8px!important;border-radius:8px!important;background:#eee7ed!important;color:#68465f!important;font-size:13px!important;font-weight:500!important;font-variant-numeric:tabular-nums!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-stats{display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:12px!important;margin:0!important}
            @media(max-width:600px){html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-stats{grid-template-columns:repeat(2,minmax(0,1fr))!important}}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift){position:fixed!important;inset:0!important;z-index:2147483646!important;display:flex!important;align-items:center!important;justify-content:center!important;padding:16px!important;box-sizing:border-box!important;background:rgba(29,27,30,.32)!important;font-family:inherit!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-card{display:flex!important;flex-direction:column!important;width:420px!important;max-width:100%!important;max-height:calc(100vh - 32px)!important;overflow:hidden!important;box-sizing:border-box!important;border-radius:16px!important;background:#fff!important;color:#1d1b1e!important;box-shadow:0 8px 24px rgba(0,0,0,.18)!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-head{padding:20px 24px 12px!important;margin:0!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-stage-title{margin:0!important;color:#1d1b1e!important;font-size:20px!important;font-weight:500!important;line-height:28px!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-sub{margin:4px 0 0!important;color:#5c5560!important;font-size:13px!important;font-weight:400!important;line-height:20px!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-row{display:flex!important;align-items:center!important;gap:12px!important;min-height:40px!important;margin:0!important;padding:0 24px!important;box-sizing:border-box!important;cursor:pointer!important;color:#1d1b1e!important;font-size:14px!important;font-weight:400!important;line-height:20px!important;white-space:nowrap!important;background:transparent!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-row:hover{background:#f8f5f7!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-presets{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:8px!important;margin:0!important;padding:4px 24px 12px!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset{display:flex!important;align-items:center!important;min-width:0!important;height:40px!important;margin:0!important;padding:0 4px 0 0!important;box-sizing:border-box!important;border:0!important;border-radius:20px!important;background:#875a7b!important;color:#fff!important;box-shadow:0 1px 2px rgba(0,0,0,.18)!important;overflow:hidden!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset.is-active{background:#68465f!important;box-shadow:0 0 0 2px #fff inset,0 1px 3px rgba(0,0,0,.24)!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-apply{display:inline-flex!important;align-items:center!important;gap:4px!important;flex:1 1 auto!important;min-width:0!important;height:40px!important;margin:0!important;padding:0 4px 0 16px!important;border:0!important;border-radius:20px 0 0 20px!important;background:transparent!important;color:#fff!important;font-size:14px!important;font-weight:500!important;line-height:20px!important;text-transform:none!important;letter-spacing:0!important;text-align:left!important;cursor:pointer!important;box-shadow:none!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-apply svg{flex:0 0 18px!important;fill:#fff!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-label{flex:1 1 auto!important;min-width:0!important;overflow:hidden!important;white-space:nowrap!important;text-overflow:ellipsis!important;color:#fff!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset.is-empty .ordered-preset-label{font-weight:400!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-save{display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:0 0 32px!important;width:32px!important;height:32px!important;margin:0!important;padding:0!important;border:0!important;border-radius:16px!important;background:transparent!important;color:#fff!important;cursor:pointer!important;box-shadow:none!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-save svg{fill:#fff!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-apply:hover:not(:disabled),html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-save:hover:not(:disabled){background:rgba(255,255,255,.14)!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-apply:focus-visible,html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-save:focus-visible{outline:2px solid #fff!important;outline-offset:-4px!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset button:disabled{opacity:.6!important;cursor:default!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-input{flex:1 1 auto!important;min-width:0!important;height:32px!important;margin:0 4px 0 12px!important;padding:0 8px!important;box-sizing:border-box!important;border:0!important;border-bottom:2px solid #fff!important;border-radius:4px 4px 0 0!important;background:rgba(255,255,255,.14)!important;color:#fff!important;font:inherit!important;font-size:14px!important;font-weight:500!important;line-height:20px!important;outline:0!important;box-shadow:none!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-input::placeholder{color:rgba(255,255,255,.72)!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-note{margin:-4px 0 0!important;padding:0 24px 8px!important;color:#5c5560!important;font-size:12px!important;line-height:16px!important;white-space:normal!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-note:empty{display:none!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-preset-note.is-error{color:#b3261e!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-all{min-height:44px!important;border-bottom:1px solid #e8e2e7!important;font-weight:500!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-list{flex:1 1 auto!important;min-height:0!important;overflow:auto!important;padding:4px 0!important;margin:0!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) input[type=checkbox]{appearance:auto!important;-webkit-appearance:checkbox!important;flex:0 0 18px!important;width:18px!important;height:18px!important;margin:0!important;padding:0!important;accent-color:#875a7b!important;cursor:pointer!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-name{flex:1 1 auto!important;min-width:0!important;overflow:hidden!important;text-overflow:ellipsis!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-count{flex:0 0 auto!important;min-width:32px!important;padding:2px 8px!important;box-sizing:border-box!important;border-radius:8px!important;background:#eee7ed!important;color:#68465f!important;font-size:12px!important;font-weight:500!important;line-height:16px!important;text-align:center!important;font-variant-numeric:tabular-nums!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-all .ordered-stage-count{background:transparent!important;color:#5c5560!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-note{padding:12px 24px!important;color:#5c5560!important;font-size:13px!important;line-height:20px!important;white-space:normal!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-actions{display:flex!important;justify-content:flex-end!important;gap:8px!important;margin:0!important;padding:12px 24px 20px!important;border-top:1px solid #e8e2e7!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-btn{display:inline-flex!important;align-items:center!important;justify-content:center!important;height:40px!important;min-width:88px!important;margin:0!important;padding:0 20px!important;box-sizing:border-box!important;border:1px solid #cfc6cd!important;border-radius:20px!important;background:#fff!important;color:#875a7b!important;font-size:14px!important;font-weight:500!important;line-height:20px!important;text-transform:none!important;letter-spacing:0!important;cursor:pointer!important;box-shadow:none!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-btn:hover:not(:disabled){background:#f8f5f7!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-primary{border-color:#875a7b!important;background:#875a7b!important;color:#fff!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-primary:hover:not(:disabled){border-color:#68465f!important;background:#68465f!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-btn:disabled{opacity:.38!important;cursor:default!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stage-btn:focus-visible{outline:2px solid #875a7b!important;outline-offset:2px!important}
            html body #ordered-stage-dialog:is(#ordered-stage-dialog,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) input[type=checkbox]:focus-visible{outline:2px solid #875a7b!important;outline-offset:2px!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stat{display:flex!important;flex-direction:column!important;justify-content:center!important;gap:4px!important;min-height:72px!important;padding:12px 16px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stat-label{color:#5c5560!important;font-size:12px!important;font-weight:500!important;line-height:16px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-stat-value{margin:0!important;color:#1d1b1e!important;font-size:22px!important;font-weight:500!important;line-height:28px!important;font-variant-numeric:tabular-nums!important;white-space:nowrap!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-process{display:flex!important;flex-direction:column!important;gap:12px!important;padding:12px 16px 16px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-progress-row{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:12px!important;margin:0!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-status{display:inline-flex!important;align-items:center!important;gap:8px!important;height:auto!important;min-width:0!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-status-dot{width:8px!important;height:8px!important;flex:0 0 8px!important;border-radius:50%!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-status-text{overflow:hidden!important;color:#1d1b1e!important;font-size:14px!important;font-weight:500!important;line-height:20px!important;text-overflow:ellipsis!important;white-space:nowrap!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-progress-value{flex:0 0 auto!important;color:#5c5560!important;font-size:14px!important;font-weight:500!important;font-variant-numeric:tabular-nums!important;white-space:nowrap!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-progress{height:8px!important;margin:0!important;border-radius:4px!important;background:#eee7ed!important;overflow:hidden!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-progress-bar{height:100%!important;border-radius:4px!important;background:#875a7b!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-controls{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:12px!important;margin:0!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) .ordered-btn{display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:8px!important;height:40px!important;min-height:40px!important;padding:0 16px!important;border-radius:20px!important;font-size:14px!important;font-weight:500!important;line-height:20px!important;white-space:nowrap!important;box-shadow:none!important;opacity:1!important;cursor:pointer!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-start,html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-resume{border:1px solid #875a7b!important;background:#875a7b!important;color:#fff!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-start:hover:not(:disabled),html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-resume:hover:not(:disabled){border-color:#68465f!important;background:#68465f!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-pause{border:1px solid #cfc6cd!important;background:#fff!important;color:#875a7b!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-pause:hover:not(:disabled){background:#f8f5f7!important}
            html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-controls button.ordered-btn:disabled,html body #ordered-panel:is(#ordered-panel,#yd-lift#yd-lift#yd-lift#yd-lift#yd-lift) #ordered-controls button.ordered-btn:disabled:hover{border-color:#e8e2e7!important;background:#eee7ed!important;color:#8a8090!important;cursor:not-allowed!important}
            @media(max-width:600px){
                #ordered-panel{
                    right:10px;
                    bottom:10px;
                    width:calc(100vw - 20px)
                }
            }
        `;

        document.head.appendChild(
            style
        );

        const panel =
              document.createElement('div');

        panel.id =
            'ordered-panel';
        panel.setAttribute('data-yd-screenshot-exclude', 'true');
        window.YODAWY_SCREENSHOT_COORDINATOR?.registerElement?.(panel, { toolId: TOOL_ID });

        panel.innerHTML = `
            <div id="ordered-header">
                <div id="ordered-title">
                    <div id="ordered-logo">${window.YODAWY_TOOL_ICONS?.renderIconById?.(TOOL_ID, 24) || ''}</div>
                    <div id="ordered-name">
                        <strong>Ordered By Warehouse</strong>
                        <span>Moves ordered tickets to the warehouse stage</span>
                    </div>
                </div>
                <button id="ordered-close" type="button" aria-label="Close Ordered By Warehouse" title="Close">${ICONS.close}</button>
            </div>

            <div id="ordered-body">
                <div id="ordered-upload">
                    <button id="ordered-upload-button" type="button">${ICONS.upload}<span>Upload Excel</span></button>
                    <span id="ordered-file-name">No Excel loaded</span>
                    <span id="ordered-code-info"><span id="ordered-code-label">Excel HZB</span><span id="ordered-code-count">0 HZB</span></span>
                    <input id="ordered-excel-file" type="file" accept=".xlsx,.xls">
                </div>

                <div id="ordered-stats">
                    <div class="ordered-stat">
                        <div class="ordered-stat-label">Total tickets</div>
                        <div id="ordered-total" class="ordered-stat-value">0</div>
                    </div>
                    <div class="ordered-stat">
                        <div class="ordered-stat-label">Ordered found</div>
                        <div id="ordered-found" class="ordered-stat-value">0</div>
                    </div>
                    <div class="ordered-stat">
                        <div class="ordered-stat-label">Ordered moved</div>
                        <div id="ordered-progress-count" class="ordered-stat-value">0/0</div>
                    </div>
                    <div class="ordered-stat">
                        <div class="ordered-stat-label">Skipped tickets</div>
                        <div id="ordered-skipped" class="ordered-stat-value">0</div>
                    </div>
                </div>

                <div id="ordered-process">
                    <div class="ordered-progress-row">
                        <span id="ordered-status"><span id="ordered-status-dot"></span><span id="ordered-status-text">IDLE</span></span>
                        <span id="ordered-fetch-count" class="ordered-progress-value">0% · 0/0 tickets</span>
                    </div>
                    <div class="ordered-progress" role="progressbar" aria-label="Total progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="ordered-fetch-bar" class="ordered-progress-bar"></div></div>
                </div>

                <div id="ordered-controls">
                    <button id="ordered-start" class="ordered-btn" type="button">${ICONS.start}<span>Start</span></button>
                    <button id="ordered-pause" class="ordered-btn" type="button" disabled>${ICONS.pause}<span>Pause</span></button>
                    <button id="ordered-resume" class="ordered-btn" type="button" disabled>${ICONS.resume}<span>Resume</span></button>
                </div>
            </div>
        `;

        document.body.appendChild(
            panel
        );

        document
            .getElementById(
            'ordered-upload-button'
        )
            .onclick = () =>
        document
            .getElementById(
            'ordered-excel-file'
        )
            .click();

        document
            .getElementById(
            'ordered-excel-file'
        )
            .addEventListener(
            'change',
            event =>
            loadExcel(
                event.target.files[0]
            )
        );

        document
            .getElementById(
            'ordered-close'
        )
            .onclick = () =>
        panel.classList.remove(
            'open'
        );

        document
            .getElementById(
            'ordered-start'
        )
            .onclick = () =>
        openStagePicker();

        document
            .getElementById(
            'ordered-pause'
        )
            .onclick = () => {
            if (!running) {
                return;
            }

            paused = true;

            updateStatus(
                'PAUSED'
            );

            updateControls();
        };

        document
            .getElementById(
            'ordered-resume'
        )
            .onclick = () => {
            if (!running) {
                return;
            }

            if (!paused) {
                return;
            }

            paused = false;

            updateStatus(
                'RUNNING'
            );

            updateControls();
        };

        updateStats();
        updateProgress();
        updateStatus('IDLE');
        updateControls();
    }

    function createSystray() {
        if (destroyed) {
            return false;
        }

        if (hasCentralSystray()) {
            document.getElementById('ordered-systray-item')?.remove();
            registerCentralLauncher();
            updateCounter();
            return true;
        }

        const systray =
              document.querySelector(
                  'ul.o_menu_systray'
              );

        if (!systray) {
            return false;
        }

        let item =
            document.getElementById(
                'ordered-systray-item'
            );

        if (
            item &&
            item.parentElement !== systray
        ) {
            item.remove();
            item = null;
        }

        if (!item) {
            item =
                document.createElement(
                'li'
            );

            item.id =
                'ordered-systray-item';
            item.setAttribute('data-yd-screenshot-exclude', 'true');
            window.YODAWY_SCREENSHOT_COORDINATOR?.registerElement?.(item, { toolId: TOOL_ID });

            item.className =
                'o_ordered_systray_item';

            item.setAttribute(
                'role',
                'menuitem'
            );

            item.innerHTML = `
                <a
                    id="ordered-systray-button"
                    href="#"
                    role="button"
                    title="Ordered By Warehouse"
                    aria-label="Ordered By Warehouse"
                >
                    ${window.YODAWY_TOOL_ICONS.renderIconById(TOOL_ID)}

                    <span id="ordered-counter">
                        0
                    </span>
                </a>
            `;

            const first =
                  systray.firstElementChild;

            if (first) {
                systray.insertBefore(
                    item,
                    first
                );
            } else {
                systray.appendChild(
                    item
                );
            }

            const button =
                  document.getElementById(
                      'ordered-systray-button'
                  );

            if (button) {
                button.addEventListener(
                    'click',
                    event => {
                        event.preventDefault();
                        event.stopPropagation();

                        const panel =
                              document.getElementById(
                                  'ordered-panel'
                              );

                        if (!panel) {
                            return;
                        }

                        panel.classList.toggle(
                            'open'
                        );
                    }
                );
            }
        }

        updateCounter();

        return true;
    }

function startSystrayWatcher() {
    createSystray();

    if (systrayTimer) {
        clearInterval(
            systrayTimer
        );
    }

    systrayTimer =
        setInterval(
        createSystray,
        1500
    );
}

function markStep(ticketId, step) {
    const previous = ticketSteps.get(ticketId) || 0;
    if (step <= previous) return;
    ticketSteps.set(ticketId, Math.min(STEPS_PER_TICKET, step));
    updateProgress();
}

function updateProgress() {
    let done = 0;
    for (const value of ticketSteps.values()) done += value;
    const percent = total
        ? (completed >= total ? 100 : Math.min(100, Math.floor(done / (total * STEPS_PER_TICKET) * 100)))
        : 0;
    const bar = document.getElementById('ordered-fetch-bar');
    if (bar) {
        bar.style.width = `${percent}%`;
        bar.parentElement?.setAttribute('aria-valuenow', String(percent));
    }
    const count = document.getElementById('ordered-fetch-count');
    if (count) count.textContent = `${percent}% · ${completed}/${total} tickets`;
}

// Workers take the next ticket that is due. A ticket that needs another attempt goes to the back of the
// queue with a short wait, so the other tickets keep moving in the meantime.
function nextDueJob(queue) {
    const now = Date.now();
    const index = queue.findIndex(job => job.notBefore <= now);
    return index === -1 ? null : queue.splice(index, 1)[0];
}

async function runWorker(queue) {
    while (running && !destroyed && !stopRequested) {
        while (paused && running && !destroyed && !stopRequested) await sleep(100);
        if (!running || destroyed || stopRequested) return;
        if (!queue.length) {
            // Another worker may still put a ticket back for a retry.
            if (!activeWorkers) return;
            await sleep(200);
            continue;
        }
        const job = nextDueJob(queue);
        if (!job) {
            const wait = Math.min(...queue.map(item => item.notBefore)) - Date.now();
            await sleep(Math.max(50, Math.min(500, wait)));
            continue;
        }
        activeWorkers++;
        let outcome;
        try {
            job.attempts++;
            outcome = await processTicket(job);
        } catch {
            outcome = 'retry';
        } finally {
            activeWorkers--;
        }
        if (destroyed || stopRequested) return;
        if (outcome === 'retry' && job.attempts < MAX_ATTEMPTS && running) {
            job.notBefore = Date.now() + RETRY_DELAY_MS;
            queue.push(job);
            continue;
        }
        if (outcome === 'retry' || outcome === 'skip') skippedTickets++;
        markStep(job.id, STEPS_PER_TICKET);
        completed++;
        updateProgress();
        updateStats();
        if (completed < total) updateStatus('RUNNING');
    }
}

async function runQueue() {
    if (
        processing ||
        destroyed
    ) {
        return;
    }

    if (!ORDERED_CODES.size) {
        updateStatus(
            'UPLOAD EXCEL'
        );

        return;
    }

    processing = true;

    updateStatus('LOADING TICKETS');

    let tickets = [];

    try {
        tickets = await loadTickets(activeStageIds);
    } catch {
        updateStatus('ERROR');
        processing = false;
        running = false;
        paused = false;
        updateControls();
        return;
    }

    if (destroyed || stopRequested || !running) {
        processing = false;
        return;
    }

    if (!tickets.length) {
        updateStatus(
            'NO TICKETS'
        );

        processing = false;
        running = false;
        paused = false;

        updateControls();

        return;
    }

    total =
        tickets.length;

    completed = 0;
    orderedFound = 0;
    orderedProgress = 0;
    deletedLogs = 0;
    skippedTickets = 0;
    ticketSteps = new Map();
    report = [];
    lastLogFormat = 0;

    updateStats();
    updateProgress();

    updateStatus('RUNNING');

    const queue =
          tickets.map(id => ({ id, attempts: 0, afterId: null, notBefore: 0 }));

    const workers = [];

    for (
        let i = 0;
        i <
        Math.min(
            MAX_CONCURRENT,
            queue.length
        );
        i++
    ) {
        workers.push(
            runWorker(queue)
        );
    }

    await Promise.all(workers);

    if (stopRequested) {
        running = false;
        paused = false;
        updateControls();
        updateStatus('STOPPED');
    } else if (running && !paused && !destroyed) {
        completed =
            total;

        updateStats();
        updateProgress();

        updateStatus(
            `FINISHED • ${orderedProgress} ORDERED • ${skippedTickets} SKIPPED`
            );

        running = false;
        paused = false;

        updateControls();

        await downloadReport();
    }

    processing = false;
}

// ---- Stage picker ------------------------------------------------------------------------------
// Start opens this dialog. It lists the stages the tool can run on with the number of the user's own
// tickets in each (read from Odoo), remembers the last choice, and starts the run on the picked stages.
function readSavedStages() {
    try {
        const saved = JSON.parse(localStorage.getItem(STAGE_STORAGE_KEY) || '[]');
        const ids = Array.isArray(saved) ? saved.map(Number).filter(id => PICKABLE_STAGE_IDS.has(id)) : [];
        return ids.length ? ids : [PICKABLE_STAGES[0][0]];
    } catch {
        return [PICKABLE_STAGES[0][0]];
    }
}

function saveStages(ids) {
    try { localStorage.setItem(STAGE_STORAGE_KEY, JSON.stringify(ids)); } catch {}
}

// ---- Stage presets (per user, in the dashboard settings) ---------------------------------------
function presetKey(index) {
    return `${PRESET_KEY_PREFIX}${index + 1}`;
}

function settingsEngine() {
    const engine = window.YODAWY_SETTINGS_ENGINE;
    try {
        return engine?.isLoaded?.() ? engine : null;
    } catch {
        return null;
    }
}

function parsePreset(value) {
    if (typeof value !== 'string' || !value) return null;
    try {
        const data = JSON.parse(value);
        const stages = Array.isArray(data?.stages)
            ? [...new Set(data.stages.map(Number).filter(id => PICKABLE_STAGE_IDS.has(id)))]
            : [];
        if (!stages.length) return null;
        const name = String(data.name || '').trim().slice(0, PRESET_NAME_MAX);
        return { name, stages };
    } catch {
        return null;
    }
}

async function refreshPresets() {
    try { await settingsEngine()?.load(); } catch {}
    return readPresets();
}

function readPresets() {
    const engine = settingsEngine();
    let preferences = {};
    try { preferences = engine?.getSettings()?.preferences || {}; } catch {}
    return Array.from({ length: PRESET_COUNT }, (_, index) => parsePreset(preferences[presetKey(index)]));
}

async function writePreset(index, preset) {
    const engine = settingsEngine();
    if (!engine) throw new Error('Dashboard settings are not loaded');
    // Read the newest settings first, so a change made in another tab is kept.
    await engine.load();
    const current = engine.getSettings();
    const value = JSON.stringify({
        name: String(preset.name || '').trim().slice(0, PRESET_NAME_MAX),
        stages: [...new Set(preset.stages.map(Number).filter(id => PICKABLE_STAGE_IDS.has(id)))]
    });
    const saved = await engine.save({ ...current, preferences: { ...(current.preferences || {}), [presetKey(index)]: value } });
    return parsePreset(saved?.preferences?.[presetKey(index)]);
}

let stagePickerCleanup = null;

function closeStagePicker() {
    const cleanup = stagePickerCleanup;
    stagePickerCleanup = null;
    cleanup?.();
    document.getElementById('ordered-stage-dialog')?.remove();
}

async function openStagePicker() {
    if (processing || destroyed) return;
    if (!ORDERED_CODES.size) {
        updateStatus('UPLOAD EXCEL');
        return;
    }
    closeStagePicker();
    const escapeHtml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const dialog = document.createElement('div');
    dialog.id = 'ordered-stage-dialog';
    dialog.setAttribute('data-yd-screenshot-exclude', 'true');
    dialog.innerHTML = `
        <div class="ordered-stage-card" role="dialog" aria-modal="true" aria-labelledby="ordered-stage-title">
            <div class="ordered-stage-head">
                <div id="ordered-stage-title">Choose stages</div>
                <div class="ordered-stage-sub">My Tickets in Quotation Station</div>
            </div>
            <div class="ordered-presets" id="ordered-presets" role="group" aria-label="Presets"></div>
            <div class="ordered-preset-note" id="ordered-preset-note" role="status" aria-live="polite"></div>
            <label class="ordered-stage-row ordered-stage-all"><input type="checkbox" id="ordered-stage-all"><span class="ordered-stage-name">Select all</span><span class="ordered-stage-count" id="ordered-stage-all-count"></span></label>
            <div class="ordered-stage-list" id="ordered-stage-list"><div class="ordered-stage-note">Loading stages…</div></div>
            <div class="ordered-stage-actions">
                <button type="button" class="ordered-stage-btn" id="ordered-stage-cancel">Cancel</button>
                <button type="button" class="ordered-stage-btn ordered-stage-primary" id="ordered-stage-go" disabled>Start</button>
            </div>
        </div>`;
    document.body.appendChild(dialog);
    const list = dialog.querySelector('#ordered-stage-list');
    const all = dialog.querySelector('#ordered-stage-all');
    const go = dialog.querySelector('#ordered-stage-go');
    let stages = [];
    const picked = () => [...list.querySelectorAll('input[data-stage]:checked')].map(input => Number(input.dataset.stage));
    const presetRow = dialog.querySelector('#ordered-presets');
    const presetNote = dialog.querySelector('#ordered-preset-note');
    let presets = readPresets();
    let editingPreset = -1;
    let savingPreset = false;
    const stageName = id => stages.find(stage => stage.id === id)?.name || PICKABLE_STAGES.find(([stageId]) => stageId === id)?.[1] || String(id);
    const defaultPresetName = (ids, index) => ids.length === 1 ? stageName(ids[0]) : `Preset ${index + 1}`;
    const presetLabel = (preset, index) => preset ? (preset.name || defaultPresetName(preset.stages, index)) : `Preset ${index + 1}`;
    const sameStages = (a, b) => a.length === b.length && a.every(id => b.includes(id));
    const setPresetNote = (text, error = false) => {
        presetNote.textContent = text || '';
        presetNote.classList.toggle('is-error', Boolean(error));
    };
    const markActivePreset = () => {
        const ids = picked();
        for (const chip of presetRow.querySelectorAll('.ordered-preset[data-preset]')) {
            const preset = presets[Number(chip.dataset.preset)];
            const active = Boolean(preset && stages.length && ids.length && sameStages(preset.stages, ids));
            chip.classList.toggle('is-active', active);
            chip.querySelector('[data-preset-apply]')?.setAttribute('aria-pressed', String(active));
        }
    };
    const renderPresets = () => {
        const ready = stages.length > 0 && !savingPreset;
        const canSave = ready && Boolean(settingsEngine());
        presetRow.innerHTML = presets.map((preset, index) => {
            if (index === editingPreset) {
                return `<div class="ordered-preset is-editing" data-preset="${index}">`
                    + `<input type="text" class="ordered-preset-input" data-preset-name="${index}" maxlength="${PRESET_NAME_MAX}" value="${escapeHtml(preset?.name || '')}" placeholder="${escapeHtml(defaultPresetName(picked(), index))}" aria-label="Preset ${index + 1} name"${savingPreset ? ' disabled' : ''}>`
                    + `<button type="button" class="ordered-preset-save" data-preset-confirm="${index}" aria-label="Save preset ${index + 1}" title="Save"${savingPreset ? ' disabled' : ''}>${ICONS.check}</button></div>`;
            }
            const label = presetLabel(preset, index);
            const title = preset ? preset.stages.map(stageName).join(', ') : 'Empty: pick stages, then save them here';
            return `<div class="ordered-preset${preset ? '' : ' is-empty'}" data-preset="${index}">`
                + `<button type="button" class="ordered-preset-apply" data-preset-apply="${index}" aria-pressed="false" title="${escapeHtml(title)}"${ready ? '' : ' disabled'}><span class="ordered-preset-label">${escapeHtml(label)}</span></button>`
                + `<button type="button" class="ordered-preset-save" data-preset-save="${index}" aria-label="Save the selected stages as ${escapeHtml(label)}" title="${canSave ? 'Save the selected stages here' : 'Dashboard settings are not available'}"${canSave ? '' : ' disabled'}>${ICONS.save}</button></div>`;
        }).join('');
        markActivePreset();
    };
    const editPreset = index => {
        if (!picked().length) {
            setPresetNote('Pick at least one stage, then save it as a preset.', true);
            return;
        }
        if (!settingsEngine()) {
            setPresetNote('Dashboard settings are not available. Reload the page and try again.', true);
            return;
        }
        editingPreset = index;
        setPresetNote('Name the preset, then press Enter to save it.');
        renderPresets();
        const input = presetRow.querySelector('.ordered-preset-input');
        input?.focus();
        input?.select();
    };
    const cancelPresetEdit = () => {
        editingPreset = -1;
        setPresetNote('');
        renderPresets();
    };
    const confirmPreset = async index => {
        if (savingPreset || index !== editingPreset) return;
        const ids = picked();
        if (!ids.length) {
            setPresetNote('Pick at least one stage, then save it as a preset.', true);
            return;
        }
        const name = String(presetRow.querySelector('.ordered-preset-input')?.value || '').trim();
        savingPreset = true;
        setPresetNote('Saving…');
        renderPresets();
        try {
            const saved = await writePreset(index, { name, stages: ids });
            if (!dialog.isConnected) return;
            if (!saved) throw new Error('Preset was not saved');
            presets[index] = saved;
            editingPreset = -1;
            setPresetNote(`Saved ${presetLabel(saved, index)} to your dashboard settings.`);
        } catch {
            if (!dialog.isConnected) return;
            setPresetNote('Could not save the preset. Check your connection and try again.', true);
        } finally {
            savingPreset = false;
            if (dialog.isConnected) renderPresets();
        }
        presetRow.querySelector(`[data-preset-apply="${index}"]`)?.focus();
    };
    const applyPreset = index => {
        const preset = presets[index];
        if (!preset) {
            editPreset(index);
            return;
        }
        const ids = new Set(preset.stages);
        for (const input of list.querySelectorAll('input[data-stage]')) input.checked = ids.has(Number(input.dataset.stage));
        setPresetNote('');
        refresh();
    };
    presetRow.addEventListener('click', event => {
        const button = event.target.closest?.('button');
        if (!button || button.disabled) return;
        if (button.dataset.presetConfirm !== undefined) { confirmPreset(Number(button.dataset.presetConfirm)); return; }
        if (editingPreset >= 0) cancelPresetEdit();
        if (button.dataset.presetApply !== undefined) applyPreset(Number(button.dataset.presetApply));
        else if (button.dataset.presetSave !== undefined) editPreset(Number(button.dataset.presetSave));
    });
    presetRow.addEventListener('keydown', event => {
        if (event.key === 'Enter' && event.target.matches?.('.ordered-preset-input')) {
            event.preventDefault();
            confirmPreset(Number(event.target.dataset.presetName));
        }
    });
    const refresh = () => {
        const ids = new Set(picked());
        const tickets = stages.filter(stage => ids.has(stage.id)).reduce((sum, stage) => sum + stage.count, 0);
        all.checked = Boolean(stages.length) && ids.size === stages.length;
        all.indeterminate = ids.size > 0 && ids.size < stages.length;
        go.disabled = !ids.size;
        go.textContent = ids.size ? `Start · ${tickets} ticket${tickets === 1 ? '' : 's'}` : 'Start';
        markActivePreset();
    };
    const onKey = event => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        if (editingPreset >= 0) {
            if (!savingPreset) cancelPresetEdit();
            return;
        }
        closeStagePicker();
    };
    renderPresets();
    const close = () => closeStagePicker();
    document.addEventListener('keydown', onKey, true);
    stagePickerCleanup = () => document.removeEventListener('keydown', onKey, true);
    dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
    dialog.querySelector('#ordered-stage-cancel').addEventListener('click', close);
    all.addEventListener('change', () => {
        for (const input of list.querySelectorAll('input[data-stage]')) input.checked = all.checked;
        refresh();
    });
    list.addEventListener('change', refresh);
    go.addEventListener('click', () => {
        const ids = picked();
        if (!ids.length) return;
        saveStages(ids);
        close();
        startAutomation(ids);
    });
    try {
        stages = await loadStageCounts();
    } catch {
        if (!dialog.isConnected) return;
        list.innerHTML = '<div class="ordered-stage-note">Could not load the stages from Odoo. Close and press Start again.</div>';
        return;
    }
    if (!dialog.isConnected) return;
    const saved = new Set(readSavedStages());
    list.innerHTML = stages.map(stage => `<label class="ordered-stage-row"><input type="checkbox" data-stage="${stage.id}"${saved.has(stage.id) ? ' checked' : ''}><span class="ordered-stage-name">${escapeHtml(stage.name)}</span><span class="ordered-stage-count">${stage.count}</span></label>`).join('');
    dialog.querySelector('#ordered-stage-all-count').textContent = String(stages.reduce((sum, stage) => sum + stage.count, 0));
    presets = await refreshPresets();
    if (!dialog.isConnected) return;
    renderPresets();
    refresh();
    go.focus();
}

function startAutomation(stageIds) {
    if (
        processing ||
        destroyed
    ) {
        return;
    }

    const stages = new Set([...(stageIds || [])].map(Number).filter(id => PICKABLE_STAGE_IDS.has(id)));
    if (!stages.size) return;
    activeStageIds = stages;

    if (!ORDERED_CODES.size) {
        updateStatus(
            'UPLOAD EXCEL'
        );

        return;
    }

    running = true;
    paused = false;
    stopRequested = false;
    activeWorkers = 0;

    total = 0;
    completed = 0;
    orderedFound = 0;
    orderedProgress = 0;
    deletedLogs = 0;
    skippedTickets = 0;
    ticketSteps = new Map();
    report = [];

    updateStats();
    updateProgress();
    updateControls();

    updateStatus(
        'RUNNING'
    );

    runQueue();
}

function destroy() {
    if (destroyed) return true;
    if (running || processing) {
        stopRequested = true;
        paused = false;
        updateControls();
        updateStatus('STOPPING');
        document.getElementById('ordered-panel')?.style.setProperty('display', 'none', 'important');
        document.getElementById('ordered-systray-item')?.style.setProperty('display', 'none', 'important');
        return false;
    }

    destroyed = true;
    running = false;
    paused = false;
    domController.abort();

    if (systrayTimer) {
        clearInterval(
            systrayTimer
        );

        systrayTimer = null;
    }

    document
        .getElementById(
        'ordered-panel'
    )
        ?.remove();

    document
        .getElementById(
        'ordered-systray-item'
    )
        ?.remove();

    document
        .getElementById(
        'ordered-style'
    )
        ?.remove();

    closeStagePicker();
    window.YODAWY_TOOLS_MANAGER?.systrayMenu?.unregister?.(TOOL_ID);
    if (window[INSTANCE_KEY] === api) delete window[INSTANCE_KEY];
    if (registry[TOOL_ID] === api) delete registry[TOOL_ID];
    return true;
}

const api = {
    id: TOOL_ID,
    path: 'TOOLS/ordered-by-warehouse.js',
    screenshotBehavior: 'pause-required',
    supportsPause: true,
    destroy,
    async pause() {
        if (destroyed) return true;
        if (running) {
            paused = true;
            updateControls();
            updateStatus('PAUSED');
        }
        document.getElementById('ordered-panel')?.style.setProperty('display', 'none', 'important');
        document.getElementById('ordered-systray-item')?.style.setProperty('display', 'none', 'important');
        const deadline = Date.now() + 7000;
        while (activeWorkers && Date.now() < deadline) await sleep(25);
        if (activeWorkers && !stopRequested) {
            paused = false;
            document.getElementById('ordered-panel')?.style.removeProperty('display');
            document.getElementById('ordered-systray-item')?.style.removeProperty('display');
            updateControls();
            updateStatus('RUNNING');
        }
        return activeWorkers === 0;
    },
    async suspend() {
        return this.pause();
    },
    async resume() {
        if (destroyed) return false;
        stopRequested = false;
        if (running && paused) {
            paused = false;
            updateControls();
            updateStatus('RUNNING');
        }
        document.getElementById('ordered-panel')?.style.removeProperty('display');
        document.getElementById('ordered-systray-item')?.style.removeProperty('display');
        if (!document.getElementById('ordered-panel')) init();
        return true;
    },
    async refresh() {
        if (destroyed) return false;
        if (!document.getElementById('ordered-panel')) init();
        updateStats();
        updateProgress();
        updateControls();
        return true;
    }
};

window[INSTANCE_KEY] = api;
registry[TOOL_ID] = api;

function init() {
    if (destroyed) {
        return;
    }

    createPanel();
    startSystrayWatcher();
}

if (
    document.readyState ===
    'loading'
) {
    document.addEventListener('DOMContentLoaded', init, { once: true, signal: domController.signal });
} else {
    init();
}
})();
