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
        'fa-cart-shopping': '<path d="M96 0C107.5 0 117.4 8.19 119.6 19.51L121.1 32H541.8C562.1 32 578.3 52.25 572.6 72.66L518.6 264.7C514.7 278.5 502.1 288 487.8 288H170.7L179.9 336H488C501.3 336 512 346.7 512 360C512 373.3 501.3 384 488 384H159.1C148.5 384 138.6 375.8 136.4 364.5L76.14 48H24C10.75 48 0 37.25 0 24C0 10.75 10.75 0 24 0H96zM128 464C128 437.5 149.5 416 176 416C202.5 416 224 437.5 224 464C224 490.5 202.5 512 176 512C149.5 512 128 490.5 128 464zM512 464C512 437.5 490.5 416 464 416C437.5 416 416 437.5 416 464C416 490.5 437.5 512 464 512C490.5 512 512 490.5 512 464z"/>',
        'fa-warehouse': '<path d="M3 10 12 4l9 6v10H3zM3 10h18M7 20v-6h10v6M10 14v6m4-6v6"/>',
        'fa-cubes': '<path d="M172.1 40.16L268.1 3.76C280.9-1.089 295.1-1.089 307.9 3.76L403.9 40.16C425.6 48.41 440 69.25 440 92.52V204.7C441.3 205.1 442.6 205.5 443.9 205.1L539.9 242.4C561.6 250.6 576 271.5 576 294.7V413.9C576 436.1 562.9 456.2 542.5 465.1L446.5 507.3C432.2 513.7 415.8 513.7 401.5 507.3L288 457.5L174.5 507.3C160.2 513.7 143.8 513.7 129.5 507.3L33.46 465.1C13.13 456.2 0 436.1 0 413.9V294.7C0 271.5 14.39 250.6 36.15 242.4L132.1 205.1C133.4 205.5 134.7 205.1 136 204.7V92.52C136 69.25 150.4 48.41 172.1 40.16V40.16zM290.8 48.64C289 47.95 286.1 47.95 285.2 48.64L206.8 78.35L287.1 109.5L369.2 78.35L290.8 48.64zM392 210.6V121L309.6 152.6V241.8L392 210.6zM154.8 250.9C153 250.2 150.1 250.9 149.2 250.9L70.81 280.6L152 311.7L233.2 280.6L154.8 250.9zM173.6 455.3L256 419.1V323.2L173.6 354.8V455.3zM342.8 280.6L424 311.7L505.2 280.6L426.8 250.9C432.2 513.7 415.8 513.7 401.5 507.3L288 457.5L174.5 507.3C160.2 513.7 143.8 513.7 129.5 507.3L33.46 465.1C13.13 456.2 0 436.1 0 413.9V294.7C0 271.5 14.39 250.6 36.15 242.4L132.1 205.1C133.4 205.5 134.7 205.1 136 204.7V92.52C136 69.25 150.4 48.41 172.1 40.16V40.16z"/>',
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
