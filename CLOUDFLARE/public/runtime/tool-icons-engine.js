(() => {
    'use strict';
    const page = window;
    if (page.YODAWY_TOOL_ICONS?.renderSvgById) return;
    const ICONS = Object.freeze({
        'fa-clipboard-check': '<rect x="5" y="4.5" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 11h3M8.5 15l2 2 5-5"/>',
        'fa-user-check': '<circle cx="9" cy="8" r="3"/><path d="M3 20c.4-3 2.6-5 6-5 1.5 0 2.8.4 3.8 1.2M15 12l2 2 4-4"/>',
        'fa-file-pdf': '<path d="M6 3h8l4 4v14H6zM14 3v5h5"/><path d="M8 13h8M8 17h6"/>',
        'fa-table-list': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M13 13h4M13 16h4"/>',
        'fa-triangle-exclamation': '<path d="M10.3 3.8 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3h.01"/>',
        'fa-id-card': '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5.5 16c.5-2 4.5-2 5 0M13 10h5M13 14h5"/>',
        'fa-list-check': '<path d="m3 6 1.5 1.5L7 5M10 6h11M3 12l1.5 1.5L7 11M10 12h11M3 18l1.5 1.5L7 17M10 18h11"/>',
        'fa-note-sticky': '<path d="M5 3h14v12l-6 6H5z"/><path d="M13 21v-6h6M8 8h8M8 12h5"/>',
        'fa-arrows-left-right': '<path d="M8 7 4 11l4 4M4 11h16M16 7l4 4-4 4"/>',
        'fa-warehouse': '<path d="M3 10 12 4l9 6v10H3zM3 10h18M7 20v-6h10v6M10 14v6m4-6v6"/>',
        'fa-file-medical': '<path d="M6 3h8l4 4v14H6zM14 3v5h4"/><path d="M12 11v6m-3-3h6"/>',
        'fa-scissors': '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="m8 8 12 12M8 16 20 4M14 10l-3 3"/>',
        'fa-arrows-split-up-and-left': '<path d="M342.6-22.6c-12.5-12.5-32.8-12.5-45.3 0l-96 96c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0l41.4-41.4 0 195.9c-18.8-10.9-40.7-17.1-64-17.1l-114.7 0 41.4-41.4c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-96 96c-12.5 12.5-12.5 32.8 0 45.3l96 96c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L109.3 320 224 320c35.3 0 64 28.7 64 64 0 70.7 57.3 128 128 128l32 0c17.7 0 32-14.3 32-32s-14.3-32-32-32l-32 0c-35.3 0-64-28.7-64-64l0-306.7 41.4 41.4c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3l-96-96z"/>',
        'fa-camera': '<path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
        'fa-file-circle-plus': '<path d="M5 3h8l4 4v4M13 3v5h5M5 3v18h8"/><circle cx="18" cy="17" r="4"/><path d="M18 15v4m-2-2h4"/>',
        'fa-phone': '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.7 2.8a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.35 1.84.58 2.8.7A2 2 0 0 1 22 16.92z"/>',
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
        const solid = name === 'fa-arrows-split-up-and-left';
        const viewBoxes = { 'fa-arrows-split-up-and-left': '0 0 512 512' };
        const viewBox = viewBoxes[name] || '0 0 24 24';
        const paint = solid ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
        const label = String(tool?.name || 'Tool icon').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
        return '<svg' + (classAttribute ? ' class="' + classAttribute + '"' : '') + ' viewBox="' + viewBox + '" width="' + dimension + '" height="' + dimension + '" ' + paint + ' role="img" aria-label="' + label + '" style="display:inline-block;vertical-align:middle;flex-shrink:0">' + paths + '</svg>';
    };
    const renderSvgById = (toolId, size = 16, className = 'yd-tool-icon-svg') => renderSvg(getToolById(toolId), size, className);
    const renderIconById = (toolId, size = 16, className = '') => {
        const iconClass = getIconClassById(toolId);
        if (iconClass === 'fa-solid fa-cubes' || iconClass === 'fa-solid fa-cart-shopping') return '<i class="' + iconClass + '"></i>';
        return renderSvgById(toolId, size, className || 'yd-tool-icon-svg');
    };
    const renderMarkupById = (toolId, wrapperClass = 'yd-tool-inline-icon', size = 16) => {
        const classAttribute = normalizeClass(wrapperClass);
        return '<span' + (classAttribute ? ' class="' + classAttribute + '"' : '') + '>' + renderIconById(toolId, size) + '</span>';
    };
    const applyOdooSystrayStyle = item => {
        try {
            if (!(item instanceof HTMLElement) || !item.matches('ul.o_menu_systray > li')) return false;
            const button = item.querySelector(':scope > button, :scope > a');
            const iconNode = button?.querySelector('svg.yd-tool-icon-svg, i.fa-solid.fa-cubes, i.fa-solid.fa-cart-shopping');
            if (!button || !iconNode || getComputedStyle(item).display === 'none') return false;
            const set = (element, properties) => Object.entries(properties).forEach(([key, value]) => element.style.setProperty(key, value, 'important'));
            set(item, { position: 'relative', display: 'block', float: 'left', width: 'auto', minWidth: '0', height: '46px', padding: '0', margin: '0', flex: '0 0 auto', boxSizing: 'border-box' });
            set(button, { position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 'auto', minWidth: '34px', height: '46px', padding: '0 10px', margin: '0', border: '0', borderRadius: '0', background: 'transparent', color: 'rgba(255,255,255,.9)', cursor: 'pointer', lineHeight: '46px', boxSizing: 'border-box', textDecoration: 'none' });
            const container = iconNode.parentElement === button ? iconNode : iconNode.parentElement;
            if (container !== button) set(container, { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '14px', minWidth: '14px', height: '14px', margin: '0', padding: '0', lineHeight: '1', verticalAlign: 'middle', color: 'inherit', flex: '0 0 14px' });
            set(iconNode, { display: 'inline-block', position: 'static', width: '14px', minWidth: '14px', maxWidth: '14px', height: '14px', minHeight: '14px', maxHeight: '14px', margin: '0', padding: '0', flex: '0 0 14px', fontFamily: '"YD Font Awesome 6 Free",FontAwesome', fontWeight: '900', fontSize: '14px', fontStyle: 'normal', lineHeight: '1', verticalAlign: 'middle', transform: 'none', overflow: 'visible', color: 'inherit' });
            return true;
        } catch { return false; }
    };
    const ensureNativeFontAwesomeStyles = () => {
        if (document.getElementById('yd-native-tool-icon-styles')) return;
        const style = document.createElement('style');
        style.id = 'yd-native-tool-icon-styles';
        style.textContent = 'i.fa-solid.fa-cubes,i.fa-solid.fa-cart-shopping{font-family:"YD Font Awesome 6 Free",FontAwesome!important;font-weight:900!important;font-style:normal!important;line-height:1!important}i.fa-solid.fa-cubes::before{content:"\\f1b3"!important}i.fa-solid.fa-cart-shopping::before{content:"\\f07a"!important}';
        (document.head || document.documentElement).appendChild(style);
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
        value: Object.freeze({ getToolById, getIconClassById, renderSvg, renderSvgById, renderIconById, renderMarkupById, applyOdooSystrayStyle, initOdooSystrayStyles }),
        configurable: true
    });
    ensureNativeFontAwesomeStyles();
    initOdooSystrayStyles();
})();
