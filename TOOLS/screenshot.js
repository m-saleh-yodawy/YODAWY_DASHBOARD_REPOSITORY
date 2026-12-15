// ==UserScript==
// @name         Screenshot
// @namespace    https://odoo.yodawy.com/
// @version      1
// @author       Mohamed Saleh
// @description  Capture and copy a clean screenshot with all active tools temporarily suspended.
// @match        https://odoo.yodawy.com/web*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function(){
'use strict';

const TOOL_ID='TOOL-019';
const ITEM_ID='yd-screenshot-systray-item';
const BUTTON_ID='yd-screenshot-button';
const OVERLAY_ID='yd-screenshot-overlay';
const STYLE_ID='yd-screenshot-style';
const MARKER='data-yd-screenshot-marker';
const LIBRARY_URL='https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
const registry=window.YODAWY_TOOL_INSTANCES ||= Object.create(null);
if(registry[TOOL_ID])return;

const state={
    destroyed:false,
    suspended:false,
    busy:false,
    item:null,
    button:null,
    style:null,
    observer:null,
    modalObserver:null,
    controller:new AbortController(),
    captureAbortController:null,
    libraryPromise:null,
    toast:null,
    toastTimer:null,
    overlay:null
};

const waitFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));

const removeOverlay=()=>{
    if(state.overlay){
        state.overlay.remove();
        state.overlay=null;
    }
};

const showOverlay=onCancel=>{
    removeOverlay();
    if(state.destroyed||state.suspended)return;
    const overlay=document.createElement('div');
    overlay.id=OVERLAY_ID;
    overlay.setAttribute('data-yd-screenshotshot-exclude','true');
    overlay.className='yd-screenshotshot-exclude';
    overlay.innerHTML=`
        <button id="yd-screenshot-overlay-cancel" type="button" title="Cancel Screenshot" aria-label="Cancel Screenshot">
            <i class="yd-fa-icon fa-solid fa-xmark"></i>
        </button>
        <div id="yd-screenshot-overlay-content">
            <div id="yd-screenshot-spinner">
                <i class="yd-fa-icon fa-solid fa-spinner fa-spin"></i>
            </div>
            <div id="yd-screenshot-overlay-text">Taking screenshot...</div>
        </div>
    `;
    overlay.querySelector('#yd-screenshot-overlay-cancel')?.addEventListener('click',e=>{
        e.preventDefault();
        e.stopPropagation();
        onCancel?.();
    });
    let downOnOverlay=false;
    overlay.addEventListener('pointerdown',e=>{downOnOverlay=e.target===overlay;});
    overlay.addEventListener('click',e=>{
        if(e.target===overlay&&downOnOverlay){
            e.preventDefault();
            e.stopPropagation();
            onCancel?.();
        }
        downOnOverlay=false;
    });
    document.body.appendChild(overlay);
    state.overlay=overlay;
};

const removeToast=()=>{
    if(state.toastTimer)clearTimeout(state.toastTimer);
    state.toastTimer=null;
    state.toast?.remove();
    state.toast=null;
};

const showToast=(message,type='success')=>{
    removeToast();
    if(state.destroyed||state.suspended)return;
    const toast=document.createElement('div');
    toast.id='yd-screenshot-toast';
    toast.setAttribute('data-yd-screenshotshot-exclude','true');
    toast.className='yd-screenshotshot-exclude';
    toast.dataset.type=type;
    toast.textContent=message;
    document.body.appendChild(toast);
    state.toast=toast;
    state.toastTimer=setTimeout(removeToast,4200);
};

const addStyle=()=>{
    if(state.style?.isConnected)return;
    const style=document.createElement('style');
    style.id=STYLE_ID;
    style.textContent=
        '#'+ITEM_ID+'{display:flex!important;align-items:center!important;justify-content:center!important;width:42px!important;height:46px!important;padding:0!important;margin:0!important;flex:0 0 42px!important;order:-998!important}\n'+
        '#'+BUTTON_ID+'{position:relative!important;display:flex!important;align-items:center!important;justify-content:center!important;width:42px!important;height:46px!important;padding:0!important;margin:0!important;border:0!important;border-radius:0!important;background:transparent!important;color:rgba(255,255,255,.88)!important;cursor:pointer!important}\n'+
        '#'+BUTTON_ID+':hover{background:rgba(255,255,255,.08)!important;color:#fff!important}\n'+
        '#'+BUTTON_ID+':disabled{opacity:.55!important;cursor:wait!important}\n'+
        '#'+BUTTON_ID+' > svg.yd-tool-icon-svg{display:block!important;width:18px!important;height:18px!important;min-width:18px!important;max-width:18px!important;flex:0 0 18px!important;stroke:currentColor!important}\n'+
        '#'+BUTTON_ID+'.yd-screenshot-working > svg.yd-tool-icon-svg{animation:yd-screenshot-pulse .8s ease-in-out infinite alternate}\n'+
        '@keyframes yd-screenshot-pulse{from{opacity:.45;transform:scale(.9)}to{opacity:1;transform:scale(1.08)}}\n'+
        '#'+OVERLAY_ID+'{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;background:rgba(0,0,0,.68)!important;backdrop-filter:blur(2px)!important;-webkit-backdrop-filter:blur(2px)!important;z-index:2147483646!important;display:flex!important;align-items:center!important;justify-content:center!important;box-sizing:border-box!important;pointer-events:all!important;user-select:none!important}\n'+
        '#yd-screenshot-overlay-cancel{position:absolute!important;top:18px!important;right:22px!important;width:38px!important;height:38px!important;border:0!important;border-radius:50%!important;background:rgba(255,255,255,.18)!important;color:#fff!important;display:flex!important;align-items:center!important;justify-content:center!important;cursor:pointer!important;transition:background .2s,transform .15s!important;z-index:2147483647!important}\n'+
        '#yd-screenshot-overlay-cancel:hover{background:rgba(255,255,255,.32)!important;transform:scale(1.08)!important}\n'+
        '#yd-screenshot-overlay-cancel i{font-size:18px!important;line-height:1!important}\n'+
        '#yd-screenshot-overlay-content{display:flex!important;flex-direction:column!important;align-items:center!important;gap:14px!important;color:#fff!important;text-align:center!important}\n'+
        '#yd-screenshot-spinner{font-size:42px!important;color:#fff!important;line-height:1!important}\n'+
        '#yd-screenshot-overlay-text{font:600 15px/1.4 Arial,sans-serif!important;letter-spacing:.3px!important;color:#f0eaf0!important}\n'+
        '#yd-screenshot-toast{position:fixed!important;right:22px!important;bottom:22px!important;z-index:2147483647!important;max-width:min(420px,calc(100vw - 44px))!important;padding:11px 15px!important;border:1px solid #ddd2dc!important;border-radius:8px!important;background:#fff!important;color:#302631!important;box-shadow:0 8px 28px #24162726!important;font:600 13px/1.5 Arial,sans-serif!important;pointer-events:none!important}\n'+
        '#yd-screenshot-toast[data-type="error"]{border-color:#e8b6bd!important;color:#a21d2d!important}\n'+
        '#yd-screenshot-toast[data-type="warning"]{border-color:#ead7a8!important;color:#7a5814!important}';
    document.head.appendChild(style);
    state.style=style;
};

const hasCentralSystray=()=>Boolean(window.YODAWY_TOOLS_MANAGER?.systrayMenu?.isActive);

const registerCentralLauncher=()=>{
    window.YODAWY_TOOLS_MANAGER?.systrayMenu?.register?.(TOOL_ID,{
        launch:()=>handleClick()
    });
};

const placeButton=()=>{
    if(state.destroyed||state.suspended||!document.body)return false;
    if(hasCentralSystray()){
        state.item?.remove();
        registerCentralLauncher();
        return true;
    }
    const nav=document.querySelector('ul.o_menu_systray[role="menu"],ul.o_menu_systray');
    if(!nav)return false;
    if(state.item.parentElement!==nav)nav.insertBefore(state.item,nav.firstElementChild);
    return true;
};

const watchNavbar=()=>{
    if(hasCentralSystray()){
        state.item?.remove();
        registerCentralLauncher();
        return;
    }
    if(state.observer||state.destroyed||state.suspended||!document.body)return;
    state.observer=new MutationObserver(()=>{
        if(!state.suspended&&!state.destroyed&&!state.item.isConnected)placeButton();
    });
    state.observer.observe(document.body,{childList:true,subtree:true});
    placeButton();
};

const MODAL_BUTTON_ATTR='data-yd-screenshot-modal-button';

const syncNoItemsScreenshotButtons=()=>{
    if(state.destroyed||state.suspended)return;
    const activeFooters=new Set();
    document.querySelectorAll('.modal-dialog .modal-footer').forEach(footer=>{
        const modal=footer.closest('.modal-dialog');
        if(!modal||!/No items need to check/i.test(modal.innerText||''))return;
        activeFooters.add(footer);
        if(footer.querySelector('['+MODAL_BUTTON_ATTR+'="true"]'))return;
        const ok=footer.querySelector('button.btn-primary');
        if(!ok)return;
        const button=document.createElement('button');
        button.type='button';
        button.className=ok.className;
        button.textContent='Screenshot';
        button.title='Capture this Odoo validation message';
        button.setAttribute('aria-label','Screenshot');
        button.setAttribute(MODAL_BUTTON_ATTR,'true');
        button.setAttribute('data-yd-screenshotshot-exclude','true');
        button.classList.add('yd-screenshotshot-exclude');
        button.addEventListener('click',event=>{
            event.preventDefault();
            event.stopPropagation();
            handleClick({},button);
        },{signal:state.controller.signal});
        ok.insertAdjacentElement('afterend',button);
    });
    document.querySelectorAll('['+MODAL_BUTTON_ATTR+'="true"]').forEach(button=>{
        if(!activeFooters.has(button.closest('.modal-footer')))button.remove();
    });
};

const watchNoItemsModal=()=>{
    if(state.modalObserver||state.destroyed||state.suspended||!document.body)return;
    state.modalObserver=new MutationObserver(syncNoItemsScreenshotButtons);
    state.modalObserver.observe(document.body,{childList:true,subtree:true,characterData:true});
    syncNoItemsScreenshotButtons();
};

const ensureLibrary=async()=>{
    if(typeof window.html2canvas==='function')return window.html2canvas;
    if(!state.libraryPromise){
        state.libraryPromise=new Promise((resolve,reject)=>{
            const script=document.createElement('script');
            let timer=setTimeout(()=>{
                script.remove();
                reject(new Error('SCREENSHOT_LIBRARY_TIMEOUT'));
            },15000);
            script.src=LIBRARY_URL;
            script.async=true;
            script.crossOrigin='anonymous';
            script.onload=()=>{
                clearTimeout(timer);
                timer=null;
                if(typeof window.html2canvas==='function')resolve(window.html2canvas);
                else reject(new Error('SCREENSHOT_LIBRARY_UNAVAILABLE'));
            };
            script.onerror=()=>{
                if(timer)clearTimeout(timer);
                script.remove();
                reject(new Error('SCREENSHOT_LIBRARY_LOAD_FAILED'));
            };
            (document.head||document.documentElement).appendChild(script);
        }).catch(error=>{
            state.libraryPromise=null;
            throw error;
        });
    }
    return state.libraryPromise;
};

const captureCanvas=async()=>{
    await ensureLibrary();
    const root=document.documentElement;
    const body=document.body;
    const fixed=[];
    // Viewport-only dimensions: capture strictly visible webpage viewport inside the active tab
    const viewportWidth=Math.max(1,Math.round(window.visualViewport?.width||window.innerWidth||root.clientWidth||0));
    const viewportHeight=Math.max(1,Math.round(window.visualViewport?.height||window.innerHeight||root.clientHeight||0));
    const scrollX=Math.round(window.scrollX??window.pageXOffset??root.scrollLeft??0);
    const scrollY=Math.round(window.scrollY??window.pageYOffset??root.scrollTop??0);
    const scale=window.devicePixelRatio||1;

    try{
        try{await document.fonts?.ready;}catch{}
        await waitFrame();
        const rawCanvas=await window.html2canvas(root,{
            backgroundColor:'#fff',
            scale,
            useCORS:true,
            allowTaint:false,
            logging:false,
            imageTimeout:0,
            x:scrollX,
            y:scrollY,
            width:viewportWidth,
            height:viewportHeight,
            windowWidth:window.innerWidth||viewportWidth,
            windowHeight:window.innerHeight||viewportHeight,
            scrollX:0,
            scrollY:0,
            onclone:clonedDocument=>{
                clonedDocument.querySelectorAll('body *').forEach(element=>{
                    const marker=element.getAttribute(MARKER);
                    if(!marker)return;
                    const item=fixed.find(entry=>entry.marker===marker);
                    if(!item)return;
                    element.style.setProperty('position','absolute','important');
                    element.style.setProperty('left',item.left+'px','important');
                    element.style.setProperty('top',item.top+'px','important');
                    element.style.setProperty('right','auto','important');
                    element.style.setProperty('bottom','auto','important');
                    element.style.setProperty('transform','none','important');
                });
            },
            ignoreElements:element=>{
                const selector='[data-yd-screenshot-exclude="true"],[data-yd-screenshotshot-exclude="true"],.yd-screenshot-exclude,.yd-screenshotshot-exclude,#yd-screenshot-toast,#yd-screenshot-overlay,#yd-tools-systray-item,#yd-tools-systray-dropdown,#noitems-panel,#noitems-systray-item,#ordered-panel,#ordered-systray-item,#ms-stock-hzb-checker,#ms-stock-hzb-systray-item,#ydDirectSplitButton,#ydDirectSplitDialog,#tm-confirmation-buttons,#tmSplitButton,#tm-split-selector-button';
                return element.id===ITEM_ID||element.getAttribute('data-yd-screenshotshot-exclude')==='true'||element.getAttribute('data-yd-screenshot-exclude')==='true'||element.classList?.contains('yd-screenshotshot-exclude')||element.classList?.contains('yd-screenshot-exclude')||element.matches?.(selector)||element.closest?.(selector);
            }
        });

        const targetPixelWidth=Math.max(1,Math.round(viewportWidth*scale));
        const targetPixelHeight=Math.max(1,Math.round(viewportHeight*scale));
        let finalCanvas=rawCanvas;
        if(rawCanvas&&(rawCanvas.width!==targetPixelWidth||rawCanvas.height!==targetPixelHeight)){
            const normalizedCanvas=document.createElement('canvas');
            normalizedCanvas.width=targetPixelWidth;
            normalizedCanvas.height=targetPixelHeight;
            const ctx=normalizedCanvas.getContext('2d');
            if(ctx){
                ctx.imageSmoothingEnabled=true;
                ctx.imageSmoothingQuality='high';
                const sourceX=rawCanvas.width>targetPixelWidth?Math.min(Math.max(0,Math.round(scrollX*scale)),rawCanvas.width-targetPixelWidth):0;
                const sourceY=rawCanvas.height>targetPixelHeight?Math.min(Math.max(0,Math.round(scrollY*scale)),rawCanvas.height-targetPixelHeight):0;
                const sourceWidth=Math.min(rawCanvas.width-sourceX,targetPixelWidth);
                const sourceHeight=Math.min(rawCanvas.height-sourceY,targetPixelHeight);
                ctx.drawImage(rawCanvas,sourceX,sourceY,sourceWidth,sourceHeight,0,0,sourceWidth,sourceHeight);
                finalCanvas=normalizedCanvas;
            }
        }

        return await new Promise((resolve,reject)=>{
            finalCanvas.toBlob(blob=>blob?resolve(blob):reject(new Error('SCREENSHOT_IMAGE_CREATION_FAILED')),'image/png');
        });
    }finally{
        fixed.forEach(({element,previous})=>{
            if(previous===null)element.removeAttribute(MARKER);
            else element.setAttribute(MARKER,previous);
        });
    }
};

// Yodawy Screenshot Helper extension (EXTENSIONS/screenshot-helper): when installed it marks the
// page and captures the visible tab as an exact PNG with no permission prompt at all.
const HELPER_ATTR='data-yd-screenshot-helper';
const hasScreenshotHelper=()=>document.documentElement?.hasAttribute(HELPER_ATTR)===true;

const dataUrlToBlob=dataUrl=>{
    const match=/^data:([^;,]+);base64,(.*)$/.exec(String(dataUrl||''));
    if(!match)throw new Error('SCREENSHOT_HELPER_BAD_IMAGE');
    const binary=atob(match[2]);
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return new Blob([bytes],{type:match[1]});
};

const requestHelperCapture=()=>new Promise((resolve,reject)=>{
    const id='yd-shot-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    const origin=location.origin;
    let timer=null;
    const onMessage=event=>{
        if(event.source!==window||event.origin!==origin)return;
        const data=event.data;
        if(!data||data.type!=='yd-screenshot-helper:result'||data.id!==id)return;
        window.removeEventListener('message',onMessage);
        clearTimeout(timer);
        if(data.ok&&data.dataUrl){
            try{resolve(dataUrlToBlob(data.dataUrl));}catch(error){reject(error);}
        }else{
            reject(new Error(data.error||'SCREENSHOT_HELPER_FAILED'));
        }
    };
    window.addEventListener('message',onMessage);
    timer=setTimeout(()=>{
        window.removeEventListener('message',onMessage);
        reject(new Error('SCREENSHOT_HELPER_TIMEOUT'));
    },8000);
    window.postMessage({type:'yd-screenshot-helper:capture',id},origin);
});

// If the helper fails mid-capture (removed or updated while Odoo stayed open), html2canvas
// still produces the image while the tools are hidden.
const createHelperGrabber=()=>({
    grab:async()=>{
        try{
            return await requestHelperCapture();
        }catch{
            return await captureCanvas();
        }
    },
    release(){}
});

// Native tab capture (Chromium): the browser hands over the real pixels of this tab, so the
// image is exactly what Odoo shows, with no re-rendering. It needs one "Allow" click per shot.
// Anything else (no API, not Chromium, capture failure) falls back to html2canvas.
const supportsTabCapture=()=>{
    if(typeof navigator.mediaDevices?.getDisplayMedia!=='function')return false;
    const brands=navigator.userAgentData?.brands;
    if(Array.isArray(brands))return brands.some(b=>/Chromium|Google Chrome|Microsoft Edge/i.test(b.brand));
    return /Chrome\/|Edg\//.test(navigator.userAgent)&&!/Firefox\//.test(navigator.userAgent);
};

// Must be called synchronously inside the click handler (needs the user gesture).
const requestTabStream=()=>{
    if(!supportsTabCapture())return null;
    try{
        return navigator.mediaDevices.getDisplayMedia({
            video:{displaySurface:'browser',frameRate:{ideal:30}},
            audio:false,
            preferCurrentTab:true,
            selfBrowserSurface:'include',
            surfaceSwitching:'exclude',
            systemAudio:'exclude',
            monitorTypeSurfaces:'exclude'
        });
    }catch{
        return null;
    }
};

const stopStream=stream=>{
    try{stream?.getTracks().forEach(track=>track.stop());}catch{}
};

const createTabGrabber=async stream=>{
    const track=stream.getVideoTracks()[0];
    if(!track||track.getSettings?.().displaySurface&&track.getSettings().displaySurface!=='browser'){
        stopStream(stream);
        throw new Error('SCREENSHOT_TAB_ONLY');
    }
    const video=document.createElement('video');
    video.muted=true;
    video.playsInline=true;
    video.srcObject=stream;
    await video.play();
    // Frames reach the page a little after the browser captures them, so a frame delivered just
    // after the tools were hidden can still show them. Wait SETTLE_MS after the clean paint and
    // make sure at least one frame arrived after it; then the video shows the clean page.
    const SETTLE_MS=150;
    let lastDelivered=0;
    const canTrack=typeof video.requestVideoFrameCallback==='function';
    const onFrame=now=>{
        lastDelivered=now;
        if(video.srcObject)video.requestVideoFrameCallback(onFrame);
    };
    if(canTrack)video.requestVideoFrameCallback(onFrame);
    const sleep=ms=>new Promise(resolve=>setTimeout(resolve,Math.max(0,ms)));
    const settle=async cleanSince=>{
        const since=Number.isFinite(cleanSince)?cleanSince:performance.now();
        await sleep(since+SETTLE_MS-performance.now());
        const deadline=since+SETTLE_MS*2;
        while(canTrack&&lastDelivered<since&&performance.now()<deadline)await sleep(16);
    };
    const release=()=>{
        stopStream(stream);
        video.srcObject=null;
    };
    // cleanSince: time of the first animation frame after the tools were hidden. A frame captured
    // after it shows the clean page; anything earlier may still show a tool.
    const grab=async({cleanSince}={})=>{
        try{
            await settle(cleanSince);
            const width=video.videoWidth,height=video.videoHeight;
            if(!width||!height)throw new Error('SCREENSHOT_EMPTY');
            const canvas=document.createElement('canvas');
            canvas.width=width;
            canvas.height=height;
            canvas.getContext('2d').drawImage(video,0,0,width,height);
            release();
            return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('SCREENSHOT_IMAGE_CREATION_FAILED')),'image/png'));
        }finally{
            release();
        }
    };
    return {grab,release};
};

const prepareGrabber=async(streamPromise,signal)=>{
    if(!streamPromise)return null;
    let stream;
    try{
        stream=await streamPromise;
    }catch(error){
        if(error?.name==='NotAllowedError'||error?.name==='AbortError')throw new DOMException('Screenshot cancelled','AbortError');
        return null;
    }
    if(signal?.aborted){
        stopStream(stream);
        throw new DOMException('Screenshot cancelled','AbortError');
    }
    try{
        const grabber=await createTabGrabber(stream);
        signal?.addEventListener('abort',grabber.release,{once:true});
        return grabber;
    }catch{
        stopStream(stream);
        return null;
    }
};

const cleanCapture=async(signal,captureOptions={})=>{
    const grabber=captureOptions.useHelper?createHelperGrabber():await prepareGrabber(captureOptions.tabStream,signal);
    if(signal?.aborted){
        grabber?.release();
        throw new DOMException('Screenshot cancelled','AbortError');
    }
    const coordinator=window.YODAWY_SCREENSHOT_COORDINATOR;
    if(coordinator&&typeof coordinator.capture==='function'){
        try{
            return await coordinator.capture({
                requesterToolId:TOOL_ID,
                scale:Math.min(2,Math.max(1,window.devicePixelRatio||1)),
                renderer:typeof window.html2canvas==='function'?window.html2canvas:undefined,
                grabFrame:grabber?grabber.grab:undefined,
                destroyTools:captureOptions.destroyTools===true
            });
        }finally{
            grabber?.release();
        }
    }
    if(captureOptions.destroyTools===true){
        grabber?.release();
        throw new Error('SCREENSHOT_COORDINATOR_UNAVAILABLE');
    }
    const excludedSelectors=[
        '#yd-dashboard-menu-item','#yd-launcher','#yd-dashboard-root','.yd-select-portal-menu',
        '#yodawy-dev-mode-banner','#yd-cloud-error','#yd-screenshot-systray-item','#yd-screenshot-toast',
        '#yd-screenshot-overlay','#yd-tools-systray-item','#yd-tools-menu-item',
        '#noitems-panel','#noitems-systray-item','#ordered-panel','#ordered-systray-item',
        '#ms-stock-hzb-checker','#ms-stock-hzb-systray-item','#ydDirectSplitButton','#ydDirectSplitDialog',
        '#tm-confirmation-buttons','#tm-alt-call-popup','.yodawy-copy-success','.yd-open-erx-backdrop',
        '[data-yd-log-note-tool]','.ms-alt-qty-warning','.yd-mc-layer','[data-yd-screenshotshot-exclude="true"]','.yd-screenshotshot-exclude','[data-yd-screenshot-exclude="true"]','.yd-screenshot-exclude'
    ].join(',');
    const entries=Object.entries(registry).filter(([id,instance])=>id!==TOOL_ID&&instance&&typeof instance==='object'&&instance.screenshotBehavior==='pause-required');
    const paused=[];
    const hidden=[];
    let blob=null;
    let captureError=null;
    const restoreErrors=[];
    try{
        if(signal?.aborted)throw new DOMException('Screenshot cancelled','AbortError');
        if(!grabber)await ensureLibrary();
        if(signal?.aborted)throw new DOMException('Screenshot cancelled','AbortError');
        for(const [id,instance] of entries){
            const pauseFn=typeof instance.pause==='function'?instance.pause.bind(instance):typeof instance.suspend==='function'?instance.suspend.bind(instance):null;
            if(!pauseFn)continue;
            const result=await pauseFn();
            if(result===false)throw new Error('TOOL_BUSY: '+id);
            paused.push({id,instance});
        }
        document.querySelectorAll(excludedSelectors).forEach(el=>{
            hidden.push({el,d:el.style.getPropertyValue('display'),dp:el.style.getPropertyPriority('display'),v:el.style.getPropertyValue('visibility'),vp:el.style.getPropertyPriority('visibility')});
            el.style.setProperty('display','none','important');
            el.style.setProperty('visibility','hidden','important');
        });
        let cleanSince;
        requestAnimationFrame(()=>{cleanSince=performance.now();});
        await waitFrame();
        if(signal?.aborted)throw new DOMException('Screenshot cancelled','AbortError');
        blob=grabber?await grabber.grab({cleanSince}):await captureCanvas();
    }catch(error){
        captureError=error;
    }finally{
        grabber?.release();
        for(const s of hidden.reverse()){
            if(s.d)s.el.style.setProperty('display',s.d,s.dp);else s.el.style.removeProperty('display');
            if(s.v)s.el.style.setProperty('visibility',s.v,s.vp);else s.el.style.removeProperty('visibility');
        }
        for(const item of paused.reverse()){
            try{
                const result=await item.instance.resume?.();
                if(result===false)restoreErrors.push(item.id);
            }catch{
                restoreErrors.push(item.id);
            }
        }
        await waitFrame();
    }
    if(restoreErrors.length)throw new Error('RESTORE_FAILED: '+restoreErrors.join(', '));
    if(captureError)throw captureError;
    if(!blob)throw new Error('SCREENSHOT_EMPTY');
    return blob;
};

const downloadBlob=blob=>{
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    link.href=url;
    link.download='Odoo-Clean-Screenshot-'+stamp+'.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
};

const runCapture=async(signal,captureOptions={})=>{
    const capturePromise=cleanCapture(signal,captureOptions);
    let copied=false;
    if(navigator.clipboard?.write&&typeof ClipboardItem==='function'){
        try{
            // Rapid clipboard write with direct Promise resolving
            const item=new ClipboardItem({'image/png':capturePromise});
            await navigator.clipboard.write([item]);
            copied=true;
        }catch{
            // Fallback: wait for blob and write
            try{
                const blob=await capturePromise;
                if(signal?.aborted)throw new DOMException('Screenshot cancelled','AbortError');
                const item=new ClipboardItem({'image/png':blob});
                await navigator.clipboard.write([item]);
                copied=true;
            }catch{}
        }
    }
    if(signal?.aborted)throw new DOMException('Screenshot cancelled','AbortError');
    const blob=await capturePromise;
    if(copied){
        showToast('Clean screenshot copied to clipboard');
        return;
    }
    downloadBlob(blob);
    showToast('Clipboard unavailable — clean screenshot downloaded','warning');
};

const handleClick=(captureOptions={},triggerButton=null)=>{
    if(state.destroyed||state.suspended||state.busy)return;
    state.busy=true;
    const activeButtons=[...new Set([state.button,triggerButton].filter(Boolean))];
    activeButtons.forEach(button=>button.disabled=true);
    state.button?.classList.add('yd-screenshot-working');
    removeToast();

    const abortController=new AbortController();
    state.captureAbortController=abortController;
    const useHelper=hasScreenshotHelper();
    const tabStream=useHelper?null:requestTabStream();

    showOverlay(()=>{
        abortController.abort();
        removeOverlay();
        showToast('Screenshot cancelled','warning');
    });

    runCapture(abortController.signal,{...captureOptions,tabStream,useHelper}).catch(error=>{
        if(abortController.signal.aborted||error?.name==='AbortError')return;
        const message=String(error?.message||'SCREENSHOT_FAILED');
        const detail=message==='SCREENSHOT_CAPTURE_IN_PROGRESS'?'A screenshot capture is already in progress.':message.startsWith('TOOL_BUSY:')?'A tool is currently running: '+message.slice(10)+'. Stop it and try again.':message.startsWith('RESTORE_FAILED:')?'Some tools did not resume: '+message.slice(15)+'. Refresh Odoo before continuing.':message;
        showToast(detail,'error');
    }).finally(()=>{
        state.busy=false;
        state.captureAbortController=null;
        removeOverlay();
        activeButtons.forEach(button=>{if(button.isConnected)button.disabled=false;});
        state.button?.classList.remove('yd-screenshot-working');
    });
};

const item=document.createElement('li');
item.id=ITEM_ID;
item.setAttribute('data-yd-screenshotshot-exclude','true');
item.setAttribute('role','menuitem');
item.innerHTML='<button id="'+BUTTON_ID+'" type="button" title="Screenshot" aria-label="Screenshot">'+window.YODAWY_TOOL_ICONS.renderSvgById(TOOL_ID,18,'yd-tool-icon-svg')+'</button>';
state.item=item;
state.button=item.querySelector('button');
state.button.addEventListener('click',handleClick,{signal:state.controller.signal});
const unregisterExclusion=window.YODAWY_SCREENSHOT_COORDINATOR?.registerElement?.(item,{toolId:TOOL_ID});

const instance={
    id:TOOL_ID,
    path:'TOOLS/screenshot.js',
    icon:window.YODAWY_TOOL_ICONS.getIconClassById(TOOL_ID),
    screenshotBehavior:'hide-only',
    supportsPause:false,
    suspend(){
        if(state.destroyed)return true;
        state.suspended=true;
        state.captureAbortController?.abort();
        removeOverlay();
        removeToast();
        state.item.style.setProperty('display','none','important');
        return true;
    },
    resume(){
        if(state.destroyed)return false;
        state.suspended=false;
        state.item.style.removeProperty('display');
        addStyle();
        watchNavbar();
        watchNoItemsModal();
        state.button.disabled=state.busy;
        return true;
    },
    refresh(){
        if(state.destroyed)return false;
        addStyle();
        placeButton();
        return true;
    },
    destroy(){
        if(state.destroyed)return true;
        if(state.busy)return false;
        state.destroyed=true;
        state.suspended=true;
        try{unregisterExclusion?.();}catch{}
        window.YODAWY_TOOLS_MANAGER?.systrayMenu?.unregister?.(TOOL_ID);
        state.controller.abort();
        state.captureAbortController?.abort();
        state.modalObserver?.disconnect();
        state.modalObserver=null;
        document.querySelectorAll('['+MODAL_BUTTON_ATTR+'="true"]').forEach(button=>button.remove());
        removeOverlay();
        state.observer?.disconnect();
        state.observer=null;
        removeToast();
        state.item.remove();
        state.style?.remove();
        state.style=null;
        if(registry[TOOL_ID]===instance)delete registry[TOOL_ID];
        return true;
    }
};

registry[TOOL_ID]=instance;
addStyle();
watchNavbar();
watchNoItemsModal();
if(!supportsTabCapture()&&!hasScreenshotHelper())ensureLibrary().catch(()=>{});
})();