(() => {
    'use strict';
    const page = window;
    if (page.YODAWY_TOOL_ICONS?.renderSvgById) return;
    const ICONS = Object.freeze({
        'fa-clipboard-check': '<rect x="5" y="4.5" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 11h3M8.5 15l2 2 5-5"/>',
        'fa-table-list': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M13 13h4M13 16h4"/>',
        'fa-triangle-exclamation': '<path d="M10.3 3.8 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3h.01"/>',
        'fa-id-card': '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5.5 16c.5-2 4.5-2 5 0M13 10h5M13 14h5"/>',
        'fa-list-check': '<path d="m3 6 1.5 1.5L7 5M10 6h11M3 12l1.5 1.5L7 11M10 12h11M3 18l1.5 1.5L7 17M10 18h11"/>',
        'fa-note-sticky': '<path d="M5 3h14v12l-6 6H5z"/><path d="M13 21v-6h6M8 8h8M8 12h5"/>',
        'fa-arrows-left-right': '<path d="M8 7 4 11l4 4M4 11h16M16 7l4 4-4 4"/>',
        'fa-cart-shopping': 'M0 24C0 10.7 10.7 0 24 0L69.5 0c22 0 41.5 12.8 50.6 32l411 0c26.3 0 45.5 25 38.6 50.4l-41 152.3c-8.5 31.4-37 53.3-69.5 53.3l-288.5 0 5.4 28.5c2.2 11.3 12.1 19.5 23.6 19.5L488 336c13.3 0 24 10.7 24 24s-10.7 24-24 24l-288.3 0c-34.6 0-64.3-24.6-70.7-58.5L77.4 54.5c-.7-3.8-4-6.5-7.9-6.5L24 48C10.7 48 0 37.3 0 24zM128 464a48 48 0 1 1 96 0 48 48 0 1 1 -96 0zm336-48a48 48 0 1 1 0 96 48 48 0 0 1 0-96z',
        'fa-warehouse': '<path d="M3 10 12 4l9 6v10H3zM3 10h18M7 20v-6h10v6M10 14v6m4-6v6"/>',
        'fa-cubes': 'M290.8 48.6l78.4 29.7L288 109.5 206.8 78.3l78.4-29.7c1.8-.7 3.8-.7 5.7 0zM136 92.5l0 112.2c-1.3 .4-2.6 .8-3.9 1.3l-96 36.4C14.4 250.6 0 271.5 0 294.7L0 413.9c0 22.2 13.1 42.3 33.5 51.3l96 42.2c14.4 6.3 30.7 6.3 45.1 0L288 457.5l113.5 49.9c14.4 6.3 30.7 6.3 45.1 0l96-42.2c20.3-8.9 33.5-29.1 33.5-51.3l0-119.1c0-23.3-14.4-44.1-36.1-52.4l-96-36.4c-1.3-.5-2.6-.9-3.9-1.3l0-112.2c0-23.3-14.4-44.1-36.1-52.4l-96-36.4c-12.8-4.8-26.9-4.8-39.7 0l-96 36.4C150.4 48.4 136 69.3 136 92.5zM392 210.6l-82.4 31.2 0-89.2L392 121l0 89.6zM154.8 250.9l78.4 29.7L152 311.7 70.8 280.6l78.4-29.7c1.8-.7 3.8-.7 5.7 0zm18.8 204.4l0-100.5L256 323.2l0 95.9-82.4 36.2zM421.2 250.9c1.8-.7 3.8-.7 5.7 0l78.4 29.7L424 311.7l-81.2-31.1 78.4-29.7zM523.2 421.2l-77.6 34.1 0-100.5L528 323.2l0 90.7c0 3.2-1.9 6-4.8 7.3z',
        'fa-file-medical': '<path d="M6 3h8l4 4v14H6zM14 3v5h4"/><path d="M12 11v6m-3-3h6"/>',
        'fa-scissors': '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="m8 8 12 12M8 16 20 4M14 10l-3 3"/>',
        'fa-arrows-split-up-and-left': '<path d="M342.6-22.6c-12.5-12.5-32.8-12.5-45.3 0l-96 96c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0l41.4-41.4 0 195.9c-18.8-10.9-40.7-17.1-64-17.1l-114.7 0 41.4-41.4c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-96 96c-12.5 12.5-12.5 32.8 0 45.3l96 96c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L109.3 320 224 320c35.3 0 64 28.7 64 64 0 70.7 57.3 128 128 128l32 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-32 0c-35.3 0-64-28.7-64-64l0-306.7 41.4 41.4c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3l-96-96z"/>',
        'fa-camera': '<path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
        'fa-file-circle-plus': '<path d="M5 3h8l4 4v4M13 3v5h5M5 3v18h8"/><circle cx="18" cy="17" r="4"/><path d="M18 15v4m-2-2h4"/>',
        'fa-puzzle-piece': '<path d="M8 4h3a2 2 0 1 1 4 0h3v5a2 2 0 1 1 0 4v7H8v-4a2 2 0 1 0-4 0v-5h4z"/>'
    });
    const getToolById = toolId => {
        try {
            const id = String(toolId || '').trim();
            const tools = page.YODAWY_TOOLS_MANAGER?.getManifest?.();
            return id && Array.isArray(tools) ? tools.find(tool => String(tool?.id || '').trim() === id) || null : null;
        } catch { return null; }
    };
    const getIconClassById = toolId => String(getToolById(toolId)?.icon || '').trim();
    const normalizeSize = value => Math.round(Math.min(64, Math.max(8, Number(value) || 16)));
    const normalizeClass = value => String(value || '').trim().split(/\s+/).filter(item => /^[a-z0-9_-]+$/i.test(item)).join(' ');
    const renderSvg = (tool, size = 16, className = '') => {
        const classes = String(tool?.icon || '').trim().split(/\s+/);
        const name = classes.find(value => value.startsWith('fa-') && !['fa-solid', 'fa-regular', 'fa-brands'].includes(value));
        const paths = ICONS[name] || ICONS['fa-puzzle-piece'];
        const classAttribute = normalizeClass(className);
        const dimension = normalizeSize(size);
        const solid = ['fa-arrows-split-up-and-left', 'fa-cubes', 'fa-cart-shopping'].includes(name);
        const viewBoxes = { 'fa-arrows-split-up-and-left': '0 0 512 512', 'fa-cubes': '0 0 576 512', 'fa-cart-shopping': '0 0 576 512' };
        const viewBox = viewBoxes[name] || '0 0 24 24';
        const paint = solid ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
        const label = String(tool?.name || 'Tool icon').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
        return '<svg' + (classAttribute ? ' class="' + classAttribute + '"' : '') + ' viewBox="' + viewBox + '" width="' + dimension + '" height="' + dimension + '" ' + paint + ' role="img" aria-label="' + label + '" style="display:inline-block;vertical-align:middle;flex-shrink:0">' + paths + '</svg>';
    };
    const renderSvgById = (toolId, size = 16, className = 'yd-tool-icon-svg') => renderSvg(getToolById(toolId), size, className);
    const renderMarkupById = (toolId, wrapperClass = 'yd-tool-inline-icon', size = 16) => {
        const classAttribute = normalizeClass(wrapperClass);
        return '<span' + (classAttribute ? ' class="' + classAttribute + '"' : '') + '>' + renderSvgById(toolId, size) + '</span>';
    };
    const applyOdooSystrayStyle = item => {
        try {
            if (!(item instanceof HTMLElement) || !item.matches('ul.o_menu_systray > li')) return false;
            const button = item.querySelector(':scope > button');
            const svg = button?.querySelector('svg.yd-tool-icon-svg');
            if (!button || !svg || getComputedStyle(item).display === 'none') return false;
            const set = (element, properties) => Object.entries(properties).forEach(([key, value]) => element.style.setProperty(key, value, 'important'));
            set(item, {
                position: 'relative',
                display: 'block',
                float: 'left',
                width: 'auto',
                minWidth: '0',
                height: '46px',
                padding: '0',
                margin: '0',
                flex: '0 0 auto',
                boxSizing: 'border-box'
            });
            set(button, {
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 'auto',
                minWidth: '34px',
                height: '46px',
                padding: '0 10px',
                margin: '0',
                border: '0',
                borderRadius: '0',
                background: 'transparent',
                color: 'rgba(255,255,255,.9)',
                cursor: 'pointer',
                lineHeight: '46px',
                boxSizing: 'border-box',
                textDecoration: 'none'
            });
            let icon = svg.parentElement;
            if (!icon.matches('i.yd-tool-systray-icon')) {
                const wrapper = document.createElement('i');
                wrapper.className = 'fa yd-tool-systray-icon';
                svg.replaceWith(wrapper);
                wrapper.appendChild(svg);
                icon = wrapper;
            }
            set(icon, {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '14px',
                minWidth: '14px',
                height: '14px',
                margin: '0',
                padding: '0',
                font: 'normal normal normal 14px/1 FontAwesome',
                fontStyle: 'normal',
                lineHeight: '1',
                verticalAlign: 'middle',
                color: 'inherit',
                flex: '0 0 14px'
            });
            set(svg, {
                display: 'inline-block',
                position: 'static',
                width: '14px',
                minWidth: '14px',
                maxWidth: '14px',
                height: '14px',
                minHeight: '14px',
                maxHeight: '14px',
                margin: '0',
                padding: '0',
                flex: '0 0 14px',
                lineHeight: '1',
                verticalAlign: 'middle',
                transform: 'none',
                overflow: 'visible',
                color: 'inherit',
                stroke: 'currentColor'
            });
            return true;
        } catch { return false; }
    };
    const initOdooSystrayStyles = () => {
        const bind = () => {
            const nav = document.querySelector('ul.o_menu_systray');
            if (!nav) return null;
            const apply = () => [...nav.children].forEach(applyOdooSystrayStyle);
            apply();
            const observer = new MutationObserver(apply);
            observer.observe(nav, { childList: true, subtree: true });
            return observer;
        };
        if (page.YODAWY_TOOL_ICONS_SYSTRAY_OBSERVER) return;
        const observer = bind();
        if (observer) {
            page.YODAWY_TOOL_ICONS_SYSTRAY_OBSERVER = observer;
            return;
        }
        const rootObserver = new MutationObserver(() => {
            const observer = bind();
            if (observer) {
                page.YODAWY_TOOL_ICONS_SYSTRAY_OBSERVER = observer;
                rootObserver.disconnect();
            }
        });
        rootObserver.observe(document.documentElement, { childList: true, subtree: true });
    };
    Object.defineProperty(page, 'YODAWY_TOOL_ICONS', {
        value: Object.freeze({ getToolById, getIconClassById, renderSvg, renderSvgById, renderMarkupById, applyOdooSystrayStyle, initOdooSystrayStyles }),
        configurable: true
    });
    initOdooSystrayStyles();
})();
