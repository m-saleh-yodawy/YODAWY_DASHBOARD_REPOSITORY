// ==UserScript==
// @name         Text Condenser
// @version      1
// @namespace    http://tampermonkey.net/
// @description  Turns grey text on Odoo pages black so tickets are easier to read
// @author       Mohamed Saleh
// @match        https://odoo.yodawy.com/web*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const TOOL_ID = 'TOOL-026';
    const registry = window.YODAWY_TOOL_INSTANCES ||= Object.create(null);
    if (registry[TOOL_ID]) return;

    const STYLE_ID = 'yd-text-condenser-style';
    const COLOR_ATTR = 'data-yd-tc-color';
    const OPACITY_ATTR = 'data-yd-tc-opacity';
    // Odoo's own top bar stays as it is, and so do the Yodawy tools, which have their own colours.
    const SKIP_SELECTOR = '.o_main_navbar, [id^="yd-"], [id^="ms-"], [class^="yd-"], [class*=" yd-"], [data-yd-screenshot-exclude], script, style, noscript, svg';
    const FORM_FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);
    // The Odoo rules that set grey text or fade it with opacity (body, smart buttons, status bar, chatter, muted text).
    const CSS = `
body { color: #000 !important; }
.o_form_view .oe_button_box .oe_stat_button,
.o_form_view .oe_button_box .oe_stat_button .o_stat_text,
.o_form_view .oe_button_box .oe_stat_button .o_stat_value,
.o_form_view .o_form_statusbar > .o_statusbar_status > .o_arrow_button:not(.btn-primary):not(.o_arrow_button_current),
.text-muted, .o_form_label, .o_Message_date, .o_MessageList_separatorLabel,
.breadcrumb-item.active, .o_pager_value, .o_pager_limit {
    color: #000 !important;
}
.o_form_view .oe_button_box .oe_stat_button, .o_form_label_empty, .o_field_empty { opacity: 1 !important; }
[${COLOR_ATTR}] { color: #000 !important; }
[${OPACITY_ATTR}] { opacity: 1 !important; }
`;

    let destroyed = false;
    let active = false;
    let observer = null;
    let timer = 0;
    const pending = new Set();

    const parseColor = value => {
        const match = /rgba?\(([^)]+)\)/.exec(value || '');
        if (!match) return null;
        const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        if (parts.length < 3 || parts.slice(0, 3).some(Number.isNaN)) return null;
        return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 && !Number.isNaN(parts[3]) ? parts[3] : 1 };
    };
    // Grey: the three channels are close to each other, and the colour is neither white nor already black.
    // A transparent black (for example rgba(0,0,0,.6)) also reads as grey.
    const isGrey = value => {
        const color = parseColor(value);
        if (!color || color.a === 0) return false;
        const high = Math.max(color.r, color.g, color.b);
        const low = Math.min(color.r, color.g, color.b);
        if (high - low > 24) return false;
        if (low >= 235) return false;
        return high > 20 || color.a < 1;
    };
    const hasOwnText = element => {
        if (FORM_FIELDS.has(element.tagName)) return true;
        if (element.tagName === 'I' && /\bfa\b|\bfa-/.test(element.className || '')) return true;
        for (const node of element.childNodes) if (node.nodeType === 3 && node.nodeValue.trim()) return true;
        return false;
    };
    const skipped = element => Boolean(element.closest(SKIP_SELECTOR));

    const clear = root => {
        if (root.nodeType !== 1) return;
        root.removeAttribute?.(COLOR_ATTR);
        root.removeAttribute?.(OPACITY_ATTR);
        root.querySelectorAll(`[${COLOR_ATTR}],[${OPACITY_ATTR}]`).forEach(element => {
            element.removeAttribute(COLOR_ATTR);
            element.removeAttribute(OPACITY_ATTR);
        });
    };
    const condense = element => {
        if (!hasOwnText(element) || skipped(element)) return;
        const style = getComputedStyle(element);
        if (isGrey(style.color)) element.setAttribute(COLOR_ATTR, '');
        const opacity = Number(style.opacity);
        if (opacity > 0.3 && opacity < 1 && style.visibility !== 'hidden') element.setAttribute(OPACITY_ATTR, '');
    };
    const scan = root => {
        if (destroyed || !active || !root || root.nodeType !== 1 || !root.isConnected) return;
        clear(root);
        condense(root);
        root.querySelectorAll('*').forEach(condense);
    };
    const flush = () => {
        timer = 0;
        if (destroyed || !active) { pending.clear(); return; }
        const roots = [...pending].filter(node => node.isConnected);
        pending.clear();
        // Scan only the outermost changed nodes: a parent scan already covers its children.
        roots.filter(node => !roots.some(other => other !== node && other.contains(node))).forEach(scan);
    };
    const queue = node => {
        if (!node || node.nodeType !== 1) return;
        pending.add(node);
        if (!timer) timer = setTimeout(flush, 120);
    };

    const addStyle = () => {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        (document.head || document.documentElement).append(style);
    };
    const start = () => {
        if (destroyed || active || !document.body) return false;
        active = true;
        addStyle();
        observer = new MutationObserver(records => {
            for (const record of records) {
                if (record.type === 'childList') record.addedNodes.forEach(queue);
                else queue(record.target);
            }
        });
        // Our own markers are data attributes, so watching class and style never loops.
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
        queue(document.body);
        return true;
    };
    const stop = () => {
        active = false;
        observer?.disconnect();
        observer = null;
        clearTimeout(timer);
        timer = 0;
        pending.clear();
        document.getElementById(STYLE_ID)?.remove();
        if (document.body) clear(document.body);
        return true;
    };

    const instance = {
        id: TOOL_ID,
        path: 'TOOLS/text-condenser.js',
        // Screenshots keep the black text: only the Yodawy controls are hidden.
        screenshotBehavior: 'hide-only',
        supportsPause: true,
        pause() { return stop(); },
        suspend() { return stop(); },
        resume() { return destroyed ? false : (active || start()); },
        refresh() {
            if (destroyed) return false;
            if (!active) return start();
            queue(document.body);
            return true;
        },
        destroy() {
            if (destroyed) return true;
            stop();
            destroyed = true;
            if (registry[TOOL_ID] === instance) delete registry[TOOL_ID];
            return true;
        }
    };
    registry[TOOL_ID] = instance;
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', () => start(), { once: true });
})();
