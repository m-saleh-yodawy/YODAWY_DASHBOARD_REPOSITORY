// ==UserScript==
// @name         Stock
// @namespace    https://odoo.yodawy.com/
// @version      1
// @author       Mohamed Saleh
// @match        https://odoo.yodawy.com/web*
// @grant        none
// ==/UserScript==

(async function(){
'use strict';

const TOOL_ID='TOOL-014';
const registry=window.YODAWY_TOOL_INSTANCES ||= Object.create(null);
if(registry[TOOL_ID])return;
const STOCK_LOCATIONS=[
    'AR-PP/Stock',
    'GW/Stock',
    'SIW/Stock',
    'ep/Stock',
    'egw/Stock',
    'esiw/Stock'
];
const WAREHOUSE_ROWS=[
    {key:'AR_PLATINUM',group:'Abu Rawash',type:'Platinum',location:'AR-PP/Stock',mode:'independent'},
    {key:'AR_GOLD',group:'Abu Rawash',type:'Gold',location:'GW/Stock',mode:'independent'},
    {key:'AR_SILVER',group:'Abu Rawash',type:'Silver',location:'SIW/Stock',mode:'independent'},
    {key:'ENGY_PLATINUM',group:'Engy',type:'Platinum',location:'ep/Stock',mode:'independent'},
    {key:'ENGY_GOLD',group:'Engy',type:'Gold',location:'egw/Stock',mode:'independent'},
    {key:'ENGY_SILVER',group:'Engy',type:'Silver',location:'esiw/Stock',mode:'independent'}
];
const PRODUCT_FIELDS=['id','name','display_name','default_code','barcode','hb_id','lst_price','uom_id'];
const ID='ms-stock-hzb-checker';
// Google Material Symbols (Outlined, Apache 2.0) as inline SVG, so the icons never depend on a web font.
const STATUS_BOX_ICON='<svg viewBox="0 -960 960 960" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M200-80q-33 0-56.5-23.5T120-160v-451q-18-11-29-28.5T80-680v-120q0-33 23.5-56.5T160-880h640q33 0 56.5 23.5T880-800v120q0 23-11 40.5T840-611v451q0 33-23.5 56.5T760-80H200Zm0-520v440h560v-440H200Zm-40-80h640v-120H160v120Zm200 280h240v-80H360v80Zm120 20Z"/></svg>';
const STATUS_ALERT_ICON='<svg viewBox="0 -960 960 960" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></svg>';
const LOGO_ICON='<svg viewBox="0 -960 960 960" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M200-80q-33 0-56.5-23.5T120-160v-451q-18-11-29-28.5T80-680v-120q0-33 23.5-56.5T160-880h640q33 0 56.5 23.5T880-800v120q0 23-11 40.5T840-611v451q0 33-23.5 56.5T760-80H200Zm0-520v440h560v-440H200Zm-40-80h640v-120H160v120Zm200 280h240v-80H360v80Zm120 20Z"/></svg>';
const CLOSE_ICON='<svg viewBox="0 -960 960 960" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></svg>';
const SEARCH_ICON='<svg viewBox="0 -960 960 960" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M784-120 532-372q-30 24-69 38t-83 14q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l252 252-56 56ZM380-400q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>';
let locationsCache=null;
let locationsPromise=null;
const uomCache=new Map();
let destroyed=false;
let requestController=new AbortController();
let uiCleanup=null;

function createScopedAbort(){
    const controller=new AbortController();
    if(requestController.signal.aborted){
        controller.abort();
        return {controller,cleanup:()=>{}};
    }
    const onAbort=()=>controller.abort();
    requestController.signal.addEventListener('abort',onAbort,{once:true});
    return {
        controller,
        cleanup:()=>requestController.signal.removeEventListener('abort',onAbort)
    };
}

function cleanFloat(value){
    const num=Number(value);
    if(!Number.isFinite(num))return 0;
    const cleaned=Math.round(num*1e6)/1e6;
    return Object.is(cleaned,-0)?0:cleaned;
}

function floatRound(value,precisionRounding){
    const clean=cleanFloat(value);
    const prec=Number(precisionRounding||0);
    if(!(prec>0))return clean;
    const inv=1/prec;
    if(Number.isFinite(inv)&&Math.abs(inv-Math.round(inv))<1e-9){
        const roundedInv=Math.round(inv);
        return cleanFloat(Math.round(clean*roundedInv)/roundedInv);
    }
    return cleanFloat(Math.round(clean/prec)*prec);
}

function formatFetchQty(value){
    const num=cleanFloat(value);
    return String(num);
}


async function rpc(model,method,kwargs={},signal=requestController.signal,args=[]){
    const r=await fetch(`/web/dataset/call_kw/${model}/${method}`,{
        method:'POST',
        credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
            jsonrpc:'2.0',
            method:'call',
            params:{model,method,args,kwargs},
            id:Date.now()+Math.random()
        }),
        signal
    });
    if(!r.ok)throw Error(`HTTP ${r.status} during ${model}.${method}`);
    const d=await r.json().catch(()=>null);
    if(!d)throw Error(`Invalid response from ${model}.${method}`);
    if(d.error)throw Error(d.error.data?.message||d.error.message||'RPC Error');
    return d.result;
}

async function searchReadAll(model,domain,fields,{order='',pageSize=500,signal=requestController.signal,context=null}={}){
    const countKw=context?{context}:{};
    const totalRaw=await rpc(model,'search_count',countKw,signal,[domain]);
    const total=Number(totalRaw);
    if(!Number.isInteger(total)||total<0)throw Error(`Invalid ${model} count response`);
    if(!total)return [];
    const records=[];
    let offset=0;
    while(offset<total){
        const kw={domain,fields,limit:pageSize,offset};
        if(order)kw.order=order;
        if(context)kw.context=context;
        const batch=await rpc(model,'search_read',kw,signal);
        if(!Array.isArray(batch)||!batch.length)break;
        records.push(...batch);
        offset+=batch.length;
    }
    if(records.length!==total)throw Error(`Incomplete ${model} response (${records.length}/${total})`);
    return records;
}

async function getLocations(){
    if(locationsCache)return locationsCache;
    if(locationsPromise)return locationsPromise;

    locationsPromise=(async()=>{
        const domain=[];
        for(let i=0;i<STOCK_LOCATIONS.length-1;i++)domain.push('|');
        for(const name of STOCK_LOCATIONS)domain.push(['complete_name','=ilike',name]);

        const rootCandidates=await searchReadAll(
            'stock.location',
            domain,
            ['id','name','complete_name','location_id','parent_path','usage','company_id'],
            {pageSize:100,signal:requestController.signal}
        );

        const byKey=new Map();
        for(const target of STOCK_LOCATIONS){
            const lower=target.toLowerCase();
            const matches=rootCandidates.filter(loc=>loc?.usage==='internal'&&String(loc?.complete_name||'').trim().toLowerCase()===lower);
            const exact=matches.filter(loc=>String(loc.complete_name).trim()===target);
            if(exact.length>1||(exact.length===0&&matches.length>1)){
                throw Error(`Duplicate stock location root found: ${target}`);
            }
            const chosen=exact[0]||matches[0]||null;
            if(chosen?.id)byKey.set(target,chosen);
        }

        const missing=STOCK_LOCATIONS.filter(name=>!byKey.has(name));
        if(missing.length)throw Error(`Stock locations not found: ${missing.join(', ')}`);

        const rootIds=[];
        const rootById=new Map();
        for(const [key,loc] of byKey.entries()){
            if(rootById.has(loc.id))throw Error(`Overlapping stock location root ID: ${loc.id}`);
            rootIds.push(loc.id);
            rootById.set(loc.id,{key,prefix:`${String(loc.complete_name||key).trim().toLowerCase()}/`});
        }

        const hierarchyRows=await searchReadAll(
            'stock.location',
            [['id','child_of',rootIds],['usage','=','internal']],
            ['id','name','complete_name','location_id','parent_path','usage','company_id'],
            {pageSize:500,signal:requestController.signal}
        );

        const descendantIdsByKey=new Map(STOCK_LOCATIONS.map(key=>[key,new Set([byKey.get(key).id])]));
        const rowById=new Map(hierarchyRows.filter(r=>r?.id).map(r=>[r.id,r]));

        for(const row of hierarchyRows){
            if(!row?.id||rootById.has(row.id))continue;
            const pathSegments=String(row.parent_path||'').split('/').filter(Boolean);
            const fullLower=String(row.complete_name||'').trim().toLowerCase();
            const matchedKeys=[];

            for(const [rootId,info] of rootById.entries()){
                const inParentPath=pathSegments.includes(String(rootId));
                let inParentChain=false;
                let cur=row;
                const visited=new Set();
                while(cur?.location_id?.[0]&&!visited.has(cur.id)){
                    visited.add(cur.id);
                    if(cur.location_id[0]===rootId){
                        inParentChain=true;
                        break;
                    }
                    cur=rowById.get(cur.location_id[0]);
                }
                if((inParentPath||inParentChain)&&fullLower.startsWith(info.prefix)){
                    matchedKeys.push(info.key);
                }
            }
            if(matchedKeys.length>1)throw Error(`Ambiguous location hierarchy for ${row.complete_name||row.id}`);
            if(matchedKeys.length===1)descendantIdsByKey.get(matchedKeys[0]).add(row.id);
        }

        const locationToKey=new Map();
        const allLocationIds=[];
        for(const key of STOCK_LOCATIONS){
            for(const id of descendantIdsByKey.get(key)){
                if(locationToKey.has(id))throw Error(`Duplicate location mapping for ID ${id}`);
                locationToKey.set(id,key);
                allLocationIds.push(id);
            }
        }

        const actualNames=new Map([...byKey.entries()].map(([key,loc])=>[key,String(loc.complete_name||key).trim()]));
        locationsCache={byKey,descendantIdsByKey,locationToKey,allLocationIds,actualNames};
        return locationsCache;
    })().finally(()=>{
        locationsPromise=null;
    });

    return locationsPromise;
}

async function getUoms(ids,signal){
    const uniqueIds=[...new Set((ids||[]).map(Number).filter(id=>Number.isInteger(id)&&id>0))];
    const missing=uniqueIds.filter(id=>!uomCache.has(id));
    if(missing.length){
        const rows=await searchReadAll(
            'uom.uom',
            [['id','in',missing]],
            ['id','name','category_id','uom_type','factor','factor_inv','rounding'],
            {pageSize:200,signal,context:{active_test:false}}
        );
        for(const row of rows){
            if(row?.id)uomCache.set(row.id,row);
        }
    }
    const stillMissing=uniqueIds.filter(id=>!uomCache.has(id));
    if(stillMissing.length)throw Error(`UOM record not found: ${stillMissing.join(', ')}`);
    const result=new Map();
    for(const id of uniqueIds)result.set(id,uomCache.get(id));
    return result;
}

function convertUomQty(qty,fromUom,toUom,roundOutput=true){
    const num=Number(qty||0);
    if(!fromUom||!toUom||fromUom.id===toUom.id)return roundOutput?floatRound(num,toUom?.rounding):num;
    const fromCat=fromUom.category_id?.[0];
    const toCat=toUom.category_id?.[0];
    if(!fromCat||!toCat||fromCat!==toCat){
        throw Error(`Incompatible UOM categories: ${fromUom.name||fromUom.id} vs ${toUom.name||toUom.id}`);
    }
    const fromFactor=Number(fromUom.factor||0);
    const toFactor=Number(toUom.factor||0);
    if(!(fromFactor>0)||!(toFactor>0)){
        throw Error(`Invalid UOM conversion factor: ${fromUom.name||fromUom.id} -> ${toUom.name||toUom.id}`);
    }
    const inRef=fromUom.uom_type==='bigger'&&Number(fromUom.factor_inv)>0
        ?num*Number(fromUom.factor_inv)
        :num/fromFactor;
    const converted=toUom.uom_type==='bigger'&&Number(toUom.factor_inv)>0
        ?inRef/Number(toUom.factor_inv)
        :inRef*toFactor;
    return roundOutput?floatRound(converted,toUom.rounding):converted;
}

function productData(p){
    return {
        id:p.id,
        display_name:p.display_name||p.name||'',
        default_code:p.default_code||'',
        barcode:p.barcode||'',
        hb_id:p.hb_id||'',
        lst_price:Number(p.lst_price||0),
        uom_id:Array.isArray(p.uom_id)?p.uom_id:null
    };
}

async function searchStockProducts(value,signal){
    const text=value.trim();
    if(!text)return[];

    const locations=await getLocations();
    const locationIds=locations.allLocationIds;

    const [exactRows,quantGroups,catalogRows]=await Promise.all([
        searchReadAll(
            'product.product',
            ['|','|',['hb_id','=',text],['default_code','=',text],['barcode','=',text]],
            PRODUCT_FIELDS,
            {pageSize:100,signal}
        ),
        rpc('stock.quant','read_group',{limit:200},signal,[
            ['&',['location_id','in',locationIds],['product_id','ilike',text]],
            ['product_id'],
            ['product_id']
        ]),
        rpc('product.product','search_read',{
            domain:[
                '&',
                '|',['type','=','product'],['hb_id','!=',false],
                '|','|',['hb_id','=ilike',`${text}%`],['default_code','=ilike',`${text}%`],['name','ilike',text]
            ],
            fields:PRODUCT_FIELDS,
            limit:100,
            order:'name asc'
        },signal)
    ]);

    const byId=new Map();
    for(const row of exactRows){
        if(row?.id&&!byId.has(row.id))byId.set(row.id,productData(row));
    }

    const missingQuantIds=[...new Set(
        (quantGroups||[]).map(x=>x.product_id?.[0]).filter(id=>id&&!byId.has(id))
    )];

    if(missingQuantIds.length){
        const rows=await searchReadAll(
            'product.product',
            [['id','in',missingQuantIds]],
            PRODUCT_FIELDS,
            {pageSize:200,order:'name asc',signal}
        );
        for(const row of rows){
            if(row?.id&&!byId.has(row.id))byId.set(row.id,productData(row));
        }
    }

    for(const row of catalogRows||[]){
        if(row?.id&&!byId.has(row.id))byId.set(row.id,productData(row));
    }

    if(!byId.size){
        const rows=await rpc('product.product','search_read',{
            domain:[
                '|','|','|',
                ['default_code','ilike',text],
                ['barcode','ilike',text],
                ['name','ilike',text],
                ['hb_id','ilike',text]
            ],
            fields:PRODUCT_FIELDS,
            limit:100
        },signal);
        for(const row of rows||[]){
            if(row?.id&&!byId.has(row.id))byId.set(row.id,productData(row));
        }
    }

    const lower=text.toLowerCase();
    return [...byId.values()].sort((a,b)=>{
        const aHzb=String(a.hb_id||'').trim().toLowerCase();
        const bHzb=String(b.hb_id||'').trim().toLowerCase();
        const aRank=aHzb===lower?0:(aHzb.startsWith(lower)?1:(aHzb?2:3));
        const bRank=bHzb===lower?0:(bHzb.startsWith(lower)?1:(bHzb?2:3));
        if(aRank!==bRank)return aRank-bRank;
        return a.display_name.localeCompare(b.display_name,undefined,{numeric:true,sensitivity:'base'});
    });
}

// Total available stock (on hand - reserved) of each product across the six warehouses, in its own UoM.
async function stockTotalsForProducts(productIds,signal){
    const ids=[...new Set((productIds||[]).filter(id=>Number.isInteger(id)&&id>0))];
    const totals=new Map(ids.map(id=>[id,0]));
    if(!ids.length)return totals;
    const locations=await getLocations();
    const groups=await rpc('stock.quant','read_group',{lazy:false},signal,[
        ['&',['location_id','in',locations.allLocationIds],['product_id','in',ids]],
        ['product_id','quantity:sum','reserved_quantity:sum'],
        ['product_id']
    ]);
    for(const group of groups||[]){
        const id=group.product_id?.[0];
        if(!totals.has(id))continue;
        totals.set(id,cleanFloat(Number(group.quantity||0)-Number(group.reserved_quantity||0)));
    }
    return totals;
}

async function stocksForProduct(product,signal){
    const productId=Number(typeof product==='object'?product?.id:product);
    if(!Number.isInteger(productId)||productId<=0)throw Error('Invalid product ID');
    const locations=await getLocations();

    const [rows,productRows]=await Promise.all([
        searchReadAll(
            'stock.quant',
            [
                ['location_id','in',locations.allLocationIds],
                ['product_id','=',productId]
            ],
            ['product_id','quantity','reserved_quantity','location_id','product_uom_id'],
            {pageSize:1000,signal}
        ),
        typeof product==='object'&&product.uom_id?.[0]
            ?Promise.resolve(null)
            :rpc('product.product','read',{fields:['id','uom_id']},signal,[[productId]])
    ]);

    if(productRows&&!productRows[0]?.id)throw Error(`Product record (${productId}) not found`);

    const resolvedProductUom=typeof product==='object'&&product.uom_id?.[0]
        ?product.uom_id
        :(Array.isArray(productRows?.[0]?.uom_id)?productRows[0].uom_id:null);

    let targetUomId=resolvedProductUom?.[0]||null;
    let targetUomName=resolvedProductUom?.[1]||'';

    if(!targetUomId){
        const quantUom=rows.find(r=>Array.isArray(r.product_uom_id)&&r.product_uom_id[0])?.product_uom_id;
        if(quantUom){
            targetUomId=quantUom[0];
            targetUomName=quantUom[1]||'';
        }
    }

    const neededUomIds=new Set();
    if(targetUomId)neededUomIds.add(targetUomId);
    for(const row of rows){
        if(row.product_uom_id?.[0])neededUomIds.add(row.product_uom_id[0]);
    }

    const uoms=neededUomIds.size?await getUoms([...neededUomIds],signal):new Map();
    if(targetUomId&&!uoms.has(targetUomId))throw Error(`Product UOM record (${targetUomId}) not found`);

    const targetUom=targetUomId?uoms.get(targetUomId):null;
    if(targetUom?.name)targetUomName=targetUom.name;

    const perLocationRaw=new Map(STOCK_LOCATIONS.map(key=>[key,0]));

    for(const row of rows){
        const key=locations.locationToKey.get(row.location_id?.[0]);
        if(!key)continue;
        const available=Number(row.quantity||0)-Number(row.reserved_quantity||0);
        const quantUomId=row.product_uom_id?.[0]||targetUomId;
        if(quantUomId&&targetUomId&&quantUomId!==targetUomId&&!uoms.has(quantUomId)){
            throw Error(`Quant UOM record (${quantUomId}) not found`);
        }
        const fromUom=quantUomId?uoms.get(quantUomId):targetUom;
        const converted=convertUomQty(available,fromUom,targetUom,false);
        perLocationRaw.set(key,(perLocationRaw.get(key)||0)+converted);
    }

    const rounding=targetUom?.rounding;
    const warehouseRows=WAREHOUSE_ROWS.map(spec=>{
        const locationName=locations.actualNames.get(spec.location)||spec.location;
        const rawOwn=perLocationRaw.get(spec.location)||0;
        const ownQuantity=floatRound(rawOwn,rounding);

        // Every warehouse shows only its own stock: Engy is never added to Abu Rawash.
        return {
            ...spec,
            locationName,
            ownQuantity,
            quantity:ownQuantity,
            uomName:targetUomName,
            uom:targetUom
        };
    });

    return {
        uomId:targetUomId,
        uomName:targetUomName,
        rows:warehouseRows
    };
}

function escapeHTML(value){
    return String(value??'')
        .replace(/&/g,'&amp;')
        .replace(/</g,'&lt;')
        .replace(/>/g,'&gt;')
        .replace(/"/g,'&quot;')
        .replace(/'/g,'&#039;');
}

function getPriceInfo(product){
    const text=String(product.display_name||product.name||'')
        .toLowerCase()
        .replace(/[(),]/g,' ')
        .replace(/\s+/g,' ')
        .trim();

    const price=Number(product.lst_price||0);
    const units={
        flexpen:'FLEXPEN',
        syringe:'SYRINGE',
        amp:'AMP',
        penfil:'PENFIL',
        vial:'VIAL',
        sachet:'SACHET',
        strip:'STRIP'
    };

    const patterns=[
        ['flexpen',/(\d+(?:\.\d+)?)\s*(?:flexpen|flexpens|flexben|flexbens)\b/i],
        ['syringe',/(\d+(?:\.\d+)?)\s*(?:syringe|syringes|سرنجة|سرنجات)\b/i],
        ['amp',/(\d+(?:\.\d+)?)\s*(?:amp|amps|ampoule|ampoules|ampule|ampules|امبول|امبولات|أمبول|أمبولات)\b/i],
        ['penfil',/(\d+(?:\.\d+)?)\s*(?:penfil|penfils|penfill|penfills)\b/i],
        ['vial',/(\d+(?:\.\d+)?)\s*(?:vial|vials|فيال|فيالات|قارورة|قوارير)\b/i],
        ['sachet',/(\d+(?:\.\d+)?)\s*(?:sachet|sachets|ساشيه|ساشيهات)\b/i],
        ['strip',/(\d+(?:\.\d+)?)\s*(?:strip|strips|شريط|شرائط)\b/i]
    ];

    for(const [type,regex] of patterns){
        const match=text.match(regex);
        if(match){
            const count=Number(match[1]);
            if(count>0){
                return {
                    unitPrice:price,
                    unit:units[type],
                    boxPrice:price*count,
                    box:'BOX'
                };
            }
        }
    }

    if(/\b(?:oral\s+drops?|drops?|solution|syrup|cream|ointment|gel|lotion|spray|powder|suspension|emulsion|soap|shampoo|mouthwash)\b|(?:نقط|قطرة|شراب|كريم|مرهم|جل|لوشن|بخاخ|بودرة|معلق|مستحلب)/i.test(text)){
        return {unitPrice:price,unit:'BOX',boxPrice:price,box:'BOX'};
    }

    if(/\bbox(?:es)?\b|علبة|علب/i.test(text)){
        return {unitPrice:price,unit:'BOX',boxPrice:price,box:'BOX'};
    }

    if(/\b(?:penfil|penfils|penfill|penfills|cartridge|cartridges|carroule|carroules)\b|خرطوشة|خراطيش/i.test(text)){
        return {unitPrice:price,unit:'PENFIL',boxPrice:null,box:'BOX'};
    }

    if(/\bsachet(?:s)?\b|ساشيه|ساشيهات/i.test(text)){
        return {unitPrice:price,unit:'SACHET',boxPrice:null,box:'BOX'};
    }

    if(/\bvial(?:s)?\b|فيال|فيالات|قارورة|قوارير/i.test(text)){
        return {unitPrice:price,unit:'VIAL',boxPrice:null,box:'BOX'};
    }

    if(/\bflexpen(?:s)?\b|\bflexben(?:s)?\b/i.test(text)){
        return {unitPrice:price,unit:'FLEXPEN',boxPrice:null,box:'BOX'};
    }

    if(/\bsyringe(?:s)?\b|سرنجة|سرنجات/i.test(text)){
        return {unitPrice:price,unit:'SYRINGE',boxPrice:null,box:'BOX'};
    }

    if(/\b(?:amp|amps|ampoule|ampoules|ampule|ampules)\b|امبول|امبولات|أمبول|أمبولات/i.test(text)){
        return {unitPrice:price,unit:'AMP',boxPrice:null,box:'BOX'};
    }

    if(/\b(?:strip|strips)\b|شريط|شرائط/i.test(text)){
        return {unitPrice:price,unit:'STRIP',boxPrice:null,box:'BOX'};
    }

    return {unitPrice:price,unit:'BOX',boxPrice:price,box:'BOX'};
}

function priceHTML(product){
    const info=getPriceInfo(product);
    let html=`<span class="ms-stock-price-values"><span>${info.unitPrice.toFixed(2)} L.E / ${escapeHTML(info.unit)}</span>`;

    if(info.boxPrice!==null&&Number.isFinite(info.boxPrice)&&info.unit!=='BOX'){
        html+=`<span class="ms-stock-price-divider">•</span><span>${info.boxPrice.toFixed(2)} L.E / ${escapeHTML(info.box)}</span>`;
    }

    return html+'</span>';
}

function createUI(){
    if(destroyed||uiCleanup)return;
    if(requestController.signal.aborted)requestController=new AbortController();

    const root=document.body||document.documentElement;
    if(!root)return;

    const host=document.createElement('div');
    host.id=ID;
    host.setAttribute('data-yd-screenshot-exclude','true');
    window.YODAWY_SCREENSHOT_COORDINATOR?.registerElement?.(host,{toolId:TOOL_ID});
    host.style.cssText='all:initial!important;position:fixed!important;right:20px!important;bottom:20px!important;width:1000px!important;max-width:calc(100vw - 40px)!important;z-index:2147483647!important;pointer-events:auto!important;display:block!important;font-family:"Nunito Sans","Cairo",system-ui,-apple-system,sans-serif!important';
    root.appendChild(host);

    host.innerHTML=`
<style>
#ms-stock-panel,#ms-stock-panel *{box-sizing:border-box!important;font-family:"Nunito Sans","Cairo",system-ui,-apple-system,sans-serif!important}
#ms-stock-panel{display:none!important;width:100%!important;height:min(620px,calc(100vh - 40px))!important;max-height:calc(100vh - 40px)!important;min-height:320px!important;flex-direction:column!important;overflow:hidden!important;border:1px solid #e8e2e7!important;border-radius:16px!important;background:#f8f5f7!important;color:#1d1b1e!important;box-shadow:0 18px 56px rgba(23,19,28,.2)!important;pointer-events:auto!important}
#ms-stock-panel.open{display:flex!important}
#ms-stock-header{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:14px!important;flex:0 0 62px!important;min-height:62px!important;padding:0 18px!important;border-bottom:1px solid #e8e2e7!important;background:#fff!important}
#ms-stock-title{display:flex!important;align-items:center!important;gap:11px!important;min-width:0!important}
#ms-stock-logo{display:grid!important;place-items:center!important;width:36px!important;height:36px!important;flex:0 0 36px!important;border:1px solid #875a7b!important;border-radius:12px!important;background:#875a7b!important;color:#fff!important;font-size:15px!important}
#ms-stock-name{display:flex!important;flex-direction:column!important;min-width:0!important;line-height:1.2!important}
#ms-stock-name strong{overflow:hidden!important;color:#1d1b1e!important;font-size:14px!important;font-weight:700!important;letter-spacing:-.01em!important;text-overflow:ellipsis!important;white-space:nowrap!important}
#ms-stock-name span{margin-top:4px!important;color:#5c5560!important;font-size:12px!important;font-weight:500!important}
#ms-stock-header-actions{display:flex!important;align-items:center!important;gap:12px!important;flex:0 0 auto!important}
#ms-stock-close{display:grid!important;place-items:center!important;width:32px!important;height:32px!important;padding:0!important;margin:0!important;border:1px solid #e8e2e7!important;border-radius:8px!important;background:#fff!important;color:#5c5560!important;cursor:pointer!important;font-size:13px!important;outline:0!important;transition:background .15s,border-color .15s,color .15s!important}
#ms-stock-close:hover{border-color:#cfc6cd!important;background:#f8f5f7!important;color:#68465f!important}
#ms-stock-body{display:flex!important;flex:1 1 auto!important;flex-direction:column!important;gap:12px!important;min-height:0!important;padding:14px!important;background:#f8f5f7!important}
#ms-stock-form{flex:0 0 auto!important;margin:0!important;padding:0!important}
#ms-stock-search-box{position:relative!important;display:flex!important;align-items:center!important;gap:0!important;padding:10px 12px!important;margin:0!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:0 2px 5px rgba(41,36,46,.035)!important}





#ms-stock-search-field{position:relative!important;display:flex!important;flex:1 1 auto!important;align-items:center!important;gap:8px!important;width:100%!important;min-width:0!important}
#ms-stock-search-icon{display:grid!important;place-items:center!important;width:18px!important;height:18px!important;flex:0 0 18px!important;color:#5c5560!important;font-size:13px!important}
#ms-stock-input-wrap{position:relative!important;flex:1 1 auto!important;min-width:0!important}
#ms-stock-input{display:block!important;width:100%!important;height:36px!important;min-height:36px!important;padding:0 11px!important;margin:0!important;border:1px solid #e8e2e7!important;border-radius:8px!important;outline:0!important;background:#fff!important;color:#1d1b1e!important;font-size:12px!important;font-weight:600!important;line-height:36px!important;box-shadow:none!important;appearance:none!important;-webkit-appearance:none!important;transition:border-color .15s,box-shadow .15s!important}
#ms-stock-input:focus{border-color:#875a7b!important;box-shadow:0 0 0 3px rgba(135,90,123,.12)!important}
#ms-stock-input::placeholder{color:#5c5560!important;font-weight:400!important;opacity:1!important}
#ms-stock-search{display:inline-flex!important;align-items:center!important;justify-content:center!important;height:36px!important;min-height:36px!important;flex:0 0 auto!important;padding:0 16px!important;margin:0!important;border:1px solid #875a7b!important;border-radius:8px!important;background:#875a7b!important;color:#fff!important;font-size:12px!important;font-weight:700!important;letter-spacing:.025em!important;cursor:pointer!important;outline:0!important;transition:background .15s,border-color .15s,box-shadow .15s!important}
#ms-stock-search:hover{border-color:#68465f!important;background:#68465f!important;box-shadow:0 2px 6px rgba(104,70,95,.16)!important}
#ms-stock-search:disabled{border-color:#cfc6cd!important;background:#cfc6cd!important;cursor:not-allowed!important;box-shadow:none!important}
#ms-stock-dropdown{display:none!important;position:absolute!important;top:calc(100% + 6px)!important;left:0!important;right:0!important;max-height:280px!important;overflow-y:auto!important;overflow-x:hidden!important;z-index:2147483647!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:0 12px 28px rgba(23,19,28,.14)!important}
#ms-stock-dropdown.open{display:block!important}
.ms-stock-product{display:block!important;width:100%!important;padding:10px 12px!important;margin:0!important;border:0!important;border-bottom:1px solid #e8e2e7!important;background:#fff!important;color:#5c5560!important;cursor:pointer!important;font-size:12px!important;line-height:1.4!important;text-align:left!important;transition:background .12s!important}
.ms-stock-product:last-child{border-bottom:0!important}
.ms-stock-product:hover,.ms-stock-product.active{background:#f8f5f7!important}
.ms-stock-product-name{display:block!important;color:#1d1b1e!important;font-size:12px!important;font-weight:700!important}
.ms-stock-product-hzb{display:inline-flex!important;margin-top:5px!important;padding:2px 6px!important;border-radius:4px!important;background:#f8f5f7!important;color:#68465f!important;font-size:12px!important;font-weight:700!important}
.ms-stock-product-price{display:block!important;margin-top:5px!important;color:#875a7b!important;font-size:12px!important;font-weight:700!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product{display:flex!important;align-items:flex-start!important;justify-content:space-between!important;gap:12px!important}
.ms-stock-product-main{display:block!important;flex:1 1 auto!important;min-width:0!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-total{flex:0 0 auto!important;align-self:center!important;padding:3px 8px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#e0f2f1!important;color:#00494d!important;font-size:12px!important;font-weight:800!important;font-variant-numeric:tabular-nums!important;white-space:nowrap!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-total:empty{display:none!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-total.oos{border-color:#f9dedc!important;background:#f9dedc!important;color:#b3261e!important;text-transform:uppercase!important}
.ms-stock-dropdown-status{display:block!important;padding:13px!important;color:#5c5560!important;font-size:12px!important;text-align:center!important}
.ms-stock-dropdown-status.error{color:#b3261e!important;font-weight:600!important}
#ms-stock-result{display:flex!important;flex:1 1 auto!important;flex-direction:column!important;gap:10px!important;min-height:0!important;overflow-y:auto!important;overflow-x:hidden!important;padding:0!important;border:0!important;border-radius:0!important;background:transparent!important}
.ms-stock-status{display:flex!important;flex:1 1 auto!important;align-items:center!important;justify-content:center!important;gap:12px!important;min-height:180px!important;padding:24px!important;border:1px dashed #e8e2e7!important;border-radius:12px!important;background:#fff!important;color:#5c5560!important}
.ms-stock-status.error{border-color:#f9dedc!important;background:#fff!important;color:#b3261e!important}
.ms-stock-status-icon{display:grid!important;place-items:center!important;width:42px!important;height:42px!important;flex:0 0 42px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#f8f5f7!important;color:#875a7b!important;font-size:17px!important}
.ms-stock-status.error .ms-stock-status-icon{border-color:#f9dedc!important;background:#f9dedc!important;color:#b3261e!important}
.ms-stock-status-copy{display:flex!important;flex-direction:column!important;gap:4px!important;min-width:0!important}
.ms-stock-status-copy strong{color:#5c5560!important;font-size:12px!important;font-weight:700!important}
.ms-stock-status-copy span{color:#5c5560!important;font-size:12px!important;font-weight:500!important;line-height:1.5!important}
.ms-stock-result-title{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:14px!important;min-width:0!important;padding:12px 14px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:0 2px 5px rgba(41,36,46,.035)!important}
.ms-stock-product-identity{display:flex!important;flex:1 1 auto!important;flex-direction:column!important;gap:5px!important;min-width:0!important}
.ms-stock-product-name{display:block!important;overflow:hidden!important;color:#1d1b1e!important;font-size:12px!important;font-weight:700!important;line-height:1.35!important;text-overflow:ellipsis!important}
.ms-stock-result-hzb{display:inline-flex!important;align-items:center!important;width:max-content!important;max-width:100%!important;padding:3px 7px!important;border:1px solid #e8e2e7!important;border-radius:4px!important;background:#f8f5f7!important;color:#68465f!important;font-size:12px!important;font-weight:700!important;white-space:nowrap!important}
.ms-stock-result-price{display:flex!important;flex:0 0 auto!important;flex-direction:column!important;align-items:flex-end!important;gap:4px!important;max-width:48%!important;padding-left:10px!important;color:#875a7b!important;font-size:12px!important;font-weight:700!important;text-align:right!important;white-space:normal!important}
.ms-stock-result-price::before{content:"Price";color:#5c5560!important;font-size:12px!important;font-weight:700!important;letter-spacing:.06em!important}
.ms-stock-price-values{display:flex!important;align-items:center!important;justify-content:flex-end!important;gap:9px!important;max-width:100%!important;color:#875a7b!important;font-size:12px!important;font-weight:700!important;line-height:1.25!important;white-space:nowrap!important}
.ms-stock-price-divider{color:#5c5560!important;font-weight:500!important}
.ms-stock-groups{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;align-items:stretch!important;gap:10px!important}
.ms-stock-group{display:flex!important;flex-direction:column!important;height:100%!important;min-width:0!important;padding:10px!important;margin:0!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:0 2px 5px rgba(41,36,46,.025)!important}
.ms-stock-group-header{display:flex!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;padding:0 1px 9px!important;margin:0 0 8px!important;border-bottom:1px solid #e8e2e7!important;color:#1d1b1e!important;font-size:12px!important;font-weight:700!important;letter-spacing:0!important}
.ms-stock-group-name{display:inline-flex!important;align-items:center!important;gap:7px!important;min-width:0!important}
.ms-stock-group-name::before{content:"";width:7px;height:7px;flex:0 0 7px;border-radius:50%;background:#875a7b}
.ms-stock-group-count{flex:0 0 auto!important;color:#5c5560!important;font-size:12px!important;font-weight:700!important;letter-spacing:.035em!important;white-space:nowrap!important}
.ms-stock-group-rows{display:flex!important;flex:1 1 auto!important;flex-direction:column!important;gap:7px!important}
.ms-stock-row{display:flex!important;flex:1 1 0!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;min-width:0!important;min-height:54px!important;padding:8px 9px!important;margin:0!important;border:1px solid #e8e2e7!important;border-radius:8px!important;background:#fff!important;transition:border-color .12s,background .12s!important}
.ms-stock-row-left{display:flex!important;align-items:center!important;gap:7px!important;min-width:0!important}
.ms-stock-row-badge{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:67px!important;flex:0 0 auto!important;padding:5px 7px!important;border-radius:8px!important;color:#1d1b1e!important;font-size:12px!important;font-weight:700!important;letter-spacing:.025em!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row-badge.platinum{border:1px solid #000!important;background:#1c1c1e!important;color:#fff!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row-badge.gold{border:1px solid #b8961e!important;background:#d4af37!important;color:#2b2100!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row-badge.silver{border:1px solid #a6a6a6!important;background:#c0c0c0!important;color:#1f2328!important}
.ms-stock-row-right{display:flex!important;flex:0 0 auto!important;flex-direction:column!important;align-items:flex-end!important;justify-content:center!important;min-width:0!important;text-align:right!important}
.ms-stock-row-qty{display:flex!important;align-items:baseline!important;justify-content:flex-end!important;gap:4px!important;color:#875a7b!important;font-size:16px!important;font-weight:800!important;line-height:1.15!important;white-space:nowrap!important}
.ms-stock-row-uom{color:#5c5560!important;font-size:12px!important;font-weight:600!important}
#ms-stock-hzb-systray-item{display:flex!important;align-items:center!important;justify-content:center!important;width:42px!important;height:46px!important;padding:0!important;margin:0!important;flex:0 0 42px!important}
#ms-stock-hzb-systray-button{display:flex!important;align-items:center!important;justify-content:center!important;width:42px!important;height:46px!important;padding:0!important;margin:0!important;border:0!important;background:transparent!important;color:rgba(255,255,255,.8)!important;cursor:pointer!important;outline:0!important}
#ms-stock-hzb-systray-button:hover{background:rgba(255,255,255,.08)!important;color:#fff!important}
#ms-stock-hzb-systray-button>.yd-stock-icon-host{display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:0 0 18px!important;width:18px!important;height:18px!important;min-width:18px!important;color:inherit!important;line-height:1!important}
#ms-stock-hzb-systray-button>.yd-stock-icon-host>svg{display:block!important;width:18px!important;height:18px!important;margin:0!important;color:inherit!important;fill:currentColor!important}
/* The dashboard theme restyles #ms-stock-panel (white header text, padded pill buttons); these
   three-id rules keep the panel's own header, close button and icons readable. */
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-header{background:#fff!important;color:#1d1b1e!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-name strong{color:#1d1b1e!important;font-size:15px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-name span{color:#5c5560!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-logo,#ms-stock-hzb-checker #ms-stock-panel #ms-stock-logo *{color:#fff!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close{display:grid!important;place-items:center!important;width:32px!important;height:32px!important;min-width:32px!important;min-height:32px!important;padding:0!important;border:1px solid #e8e2e7!important;border-radius:8px!important;background:#fff!important;color:#5c5560!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close *{color:inherit!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close:hover{border-color:#cfc6cd!important;background:#f8f5f7!important;color:#68465f!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close svg,#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-icon svg{display:block!important;width:16px!important;height:16px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-icon{color:#5c5560!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-status-icon svg{display:block!important;width:20px!important;height:20px!important}
/* Material 3 layer for the Stock panel: one type scale (Roboto), an 8px spacing grid and the Odoo tokens - teal #875a7b for actions and focus, purple #875a7b for where you are. Tier colours mark the warehouse categories. Three-id selectors keep the dashboard theme from overriding them. */
#ms-stock-hzb-checker #ms-stock-panel{height:auto!important;min-height:0!important;max-height:calc(100vh - 40px)!important;border:1px solid #e8e2e7!important;border-radius:16px!important;background:#fff!important;color:#1d1b1e!important}
#ms-stock-hzb-checker #ms-stock-panel,#ms-stock-hzb-checker #ms-stock-panel *{font-family:Roboto,"Nunito Sans",Cairo,system-ui,-apple-system,sans-serif!important;letter-spacing:normal!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-header{flex:0 0 auto!important;min-height:64px!important;padding:12px 16px!important;border-bottom:1px solid #e8e2e7!important;background:#fff!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-header *{color:inherit!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-title{gap:12px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-name strong{color:#1d1b1e!important;font-size:16px!important;font-weight:500!important;line-height:24px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-name span{margin:0!important;color:#5c5560!important;font-size:12px!important;font-weight:400!important;line-height:16px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close{width:40px!important;height:40px!important;min-width:40px!important;min-height:40px!important;padding:0!important;border:0!important;border-radius:20px!important;background:transparent!important;color:#5c5560!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close:hover{background:#f8f5f7!important;color:#1d1b1e!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close svg{width:20px!important;height:20px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-body{flex:0 1 auto!important;min-height:0!important;gap:12px!important;padding:16px!important;overflow:visible!important;background:#f8f5f7!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-box{padding:8px 8px 8px 16px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:none!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-field{gap:12px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-icon{color:#5c5560!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-input{height:48px!important;min-height:48px!important;padding:0 16px!important;border:1px solid #cfc6cd!important;border-radius:8px!important;background:#fff!important;color:#1d1b1e!important;font-size:16px!important;font-weight:500!important;line-height:normal!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-input:focus{border-color:#875a7b!important;box-shadow:inset 0 0 0 1px #875a7b!important;outline:0!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-input::placeholder{color:#5c5560!important;font-weight:400!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search{height:40px!important;min-height:40px!important;padding:0 24px!important;border:0!important;border-radius:20px!important;background:#875a7b!important;color:#fff!important;font-size:14px!important;font-weight:500!important;line-height:20px!important;text-transform:none!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search:hover{background:#68465f!important;color:#fff!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-dropdown{border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:0 4px 12px rgba(29,27,30,.16)!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product{gap:16px!important;padding:12px 16px!important;border:0!important;border-bottom:1px solid #e8e2e7!important;background:#fff!important;color:#1d1b1e!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product:hover,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product.active{background:#f8f5f7!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-head,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-identity{display:flex!important;flex-direction:row!important;flex-wrap:wrap!important;align-items:center!important;gap:8px!important;min-width:0!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-name{color:#1d1b1e!important;font-size:14px!important;font-weight:500!important;line-height:20px!important;white-space:normal!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-hzb,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-hzb{display:inline-flex!important;align-items:center!important;height:24px!important;margin:0!important;padding:0 8px!important;border:0!important;border-radius:8px!important;background:#eee7ed!important;color:#68465f!important;font-size:13px!important;font-weight:500!important;font-variant-numeric:tabular-nums!important;white-space:nowrap!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-price{display:block!important;margin-top:4px!important;color:#5c5560!important;font-size:12px!important;font-weight:400!important;line-height:16px!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-total{display:inline-flex!important;align-items:center!important;height:24px!important;padding:0 8px!important;border:0!important;border-radius:8px!important;font-size:12px!important;font-weight:500!important;text-transform:none!important;white-space:nowrap!important}
/* Fixed result area: title 64 + gap 12 + one warehouse group of three 80px rows (326) = 402px, so the panel keeps one height in every state. */
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-result{height:402px!important;flex:0 1 402px!important;min-height:0!important;gap:12px!important;overflow-y:auto!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-status{height:100%!important;min-height:0!important;flex:1 1 auto!important;box-sizing:border-box!important;padding:24px!important;border:1px dashed #e8e2e7!important;border-radius:12px!important;background:#fff!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-title{height:64px!important;min-height:64px!important;flex:0 0 64px!important;box-sizing:border-box!important;padding:12px 16px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:none!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-title .ms-stock-product-name,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-title strong{color:#1d1b1e!important;font-size:16px!important;font-weight:500!important;line-height:24px!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-groups{gap:12px!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-group{height:auto!important;min-height:0!important;padding:12px!important;border:1px solid #e8e2e7!important;border-radius:12px!important;background:#fff!important;box-shadow:none!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-group-header{padding:0 0 12px!important;margin:0 0 12px!important;border-bottom:1px solid #e8e2e7!important;color:#1d1b1e!important;font-size:14px!important;font-weight:500!important;text-transform:none!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-group-count{padding:2px 8px!important;border:0!important;border-radius:8px!important;background:#f8f5f7!important;color:#5c5560!important;font-size:12px!important;font-weight:500!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-group-rows{gap:8px!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row:hover{height:80px!important;min-height:80px!important;flex:0 0 80px!important;gap:12px!important;padding:12px 16px!important;border:1px solid #e8e2e7!important;border-radius:8px!important;background:#fff!important;color:#1d1b1e!important;box-shadow:none!important;transform:none!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row-badge{min-width:80px!important;height:28px!important;padding:0 12px!important;border-radius:8px!important;font-size:12px!important;font-weight:500!important;letter-spacing:normal!important;text-transform:none!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row-qty{color:#1d1b1e!important;font-size:22px!important;font-weight:500!important;line-height:28px!important;font-variant-numeric:tabular-nums!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-row-uom{color:#5c5560!important;font-size:12px!important;font-weight:400!important}
html body #ms-stock-hzb-checker #ms-stock-panel #ms-stock-header #ms-stock-header-actions #ms-stock-close#ms-stock-close{border:0!important;box-shadow:none!important;outline:0!important;background:transparent!important;color:#5c5560!important}
html body #ms-stock-hzb-checker #ms-stock-panel #ms-stock-header #ms-stock-header-actions #ms-stock-close#ms-stock-close:hover{background:#f8f5f7!important;color:#1d1b1e!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close:focus-visible{box-shadow:0 0 0 2px #875a7b!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product .ms-stock-price-values{justify-content:flex-start!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-main{display:flex!important;flex:1 1 auto!important;flex-direction:column!important;align-items:flex-start!important;gap:4px!important;min-width:0!important;text-align:start!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-price,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-price *,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-price .ms-stock-price-values,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-price .ms-stock-price-values *{color:#5c5560!important;font-size:12px!important;font-weight:500!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-price .ms-stock-price-values,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-price .ms-stock-price-values *{color:#1d1b1e!important;font-size:14px!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-total{background:#f8f5f7!important;color:#1d1b1e!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-product-total.oos{border:0!important;background:#f9dedc!important;color:#b3261e!important;text-transform:none!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-input::-webkit-search-cancel-button{-webkit-appearance:none!important;appearance:none!important;width:20px!important;height:20px!important;margin:0!important;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='%235c5560' d='M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'/%3E%3C/svg%3E") center/20px 20px no-repeat!important;cursor:pointer!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-title .ms-stock-product-identity{flex-wrap:nowrap!important}
#ms-stock-hzb-checker #ms-stock-panel .ms-stock-result-title .ms-stock-product-name{overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important}
/* One input size whether typed or picked from the dropdown. */
html body #ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-box #ms-stock-input,html body #ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-box #ms-stock-input:focus,html body #ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-box #ms-stock-input:not(:placeholder-shown),html body #ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-box #ms-stock-input:-webkit-autofill{font-size:16px!important;font-weight:500!important;line-height:24px!important;font-family:Roboto,"Nunito Sans",Cairo,system-ui,-apple-system,sans-serif!important;letter-spacing:normal!important;text-transform:none!important;-webkit-text-fill-color:#1d1b1e!important}
html body #ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-box #ms-stock-input::placeholder{font-size:16px!important;font-weight:400!important;-webkit-text-fill-color:#5c5560!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-logo svg,#ms-stock-hzb-checker #ms-stock-panel .ms-stock-status-icon svg{display:block!important;width:24px!important;height:24px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-close svg,#ms-stock-hzb-checker #ms-stock-panel #ms-stock-search-icon svg{display:block!important;width:20px!important;height:20px!important}
#ms-stock-hzb-checker #ms-stock-panel #ms-stock-logo{width:40px!important;height:40px!important;flex:0 0 40px!important;border:0!important;border-radius:12px!important;background:#875a7b!important;color:#fff!important}
@media(max-width:760px){
#ms-stock-hzb-checker{right:10px!important;bottom:10px!important;width:calc(100vw - 20px)!important;max-width:calc(100vw - 20px)!important}
#ms-stock-panel{height:min(680px,calc(100vh - 20px))!important;max-height:calc(100vh - 20px)!important}
.ms-stock-groups{grid-template-columns:1fr!important}
.ms-stock-result-title{align-items:flex-start!important}
}
@media(max-width:480px){
#ms-stock-header{padding:0 12px!important}
#ms-stock-body{padding:10px!important;gap:9px!important}
#ms-stock-search-box{padding:10px!important}
#ms-stock-search-field{gap:6px!important}
#ms-stock-search{padding:0 11px!important}
.ms-stock-result-title{flex-direction:column!important;gap:8px!important}
.ms-stock-result-price{max-width:100%!important;align-items:flex-start!important;padding-left:0!important;text-align:left!important}
.ms-stock-price-values{justify-content:flex-start!important;gap:7px!important;font-size:12px!important}
.ms-stock-groups{align-items:stretch!important}
.ms-stock-group{height:auto!important}
.ms-stock-row{flex:0 0 auto!important;padding:7px!important}
.ms-stock-row-badge{min-width:60px!important}
}
</style>

<div id="ms-stock-panel">
    <div id="ms-stock-header">
        <div id="ms-stock-title">
            <div id="ms-stock-logo">${LOGO_ICON}</div>
            <div id="ms-stock-name">
                <strong>Stock</strong>
                <span>Live warehouse availability</span>
            </div>
        </div>
        <div id="ms-stock-header-actions">
            <button id="ms-stock-close" type="button" aria-label="Close Stock" title="Close">${CLOSE_ICON}</button>
        </div>
    </div>

    <div id="ms-stock-body">
        <form id="ms-stock-form" autocomplete="off" novalidate>
            <div id="ms-stock-search-box">
                <div id="ms-stock-search-field">
                    <span id="ms-stock-search-icon">${SEARCH_ICON}</span>
                    <div id="ms-stock-input-wrap">
                        <input id="ms-stock-input" type="search" name="ms_stock_search_x7k9" placeholder="Search product or HZB..." autocomplete="new-password" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-form-type="other" role="combobox" aria-autocomplete="list" aria-expanded="false">
                        <div id="ms-stock-dropdown"></div>
                    </div>
                    <button id="ms-stock-search" type="submit">Search</button>
                </div>
            </div>
        </form>

        <div id="ms-stock-result">
            <div class="ms-stock-status">
                <div class="ms-stock-status-icon">${STATUS_BOX_ICON}</div>
                <div class="ms-stock-status-copy">
                    <strong>Ready to check stock</strong>
                    <span>Search for a product or HZB to view availability across Abu Rawash and Engy.</span>
                </div>
            </div>
        </div>
    </div>

</div>`;

    const panel=host.querySelector('#ms-stock-panel');
    const input=host.querySelector('#ms-stock-input');
    const form=host.querySelector('#ms-stock-form');
    const button=host.querySelector('#ms-stock-search');
    const result=host.querySelector('#ms-stock-result');
    const close=host.querySelector('#ms-stock-close');
    const dropdown=host.querySelector('#ms-stock-dropdown');

    let searching=false;
    let lookupTimer=null;
    let blurTimer=null;
    let observer=null;
    let lookupId=0;
    let searchId=0;
    let activeLookupController=null;
    let activeSearchController=null;
    let products=[];
    let selectedProduct=null;
    let selectedQueryText='';
    let activeIndex=-1;

    const isAbortError=err=>destroyed||err?.name==='AbortError';

    const showStatus=(text,isError=false)=>{
        result.innerHTML=`<div class="ms-stock-status${isError?' error':''}">
            <div class="ms-stock-status-icon">${isError?STATUS_ALERT_ICON:STATUS_BOX_ICON}</div>
            <div class="ms-stock-status-copy">
                <strong>${isError?'Unable to complete lookup':'Stock lookup'}</strong>
                <span>${escapeHTML(text)}</span>
            </div>
        </div>`;
    };

    const closeDropdown=()=>{
        dropdown.classList.remove('open');
        dropdown.innerHTML='';
        input.setAttribute('aria-expanded','false');
        products=[];
        activeIndex=-1;
    };

    const resetSearch=()=>{
        clearTimeout(lookupTimer);
        lookupTimer=null;
        clearTimeout(blurTimer);
        blurTimer=null;
        lookupId++;
        searchId++;
        activeLookupController?.abort();
        activeLookupController=null;
        activeSearchController?.abort();
        activeSearchController=null;
        searching=false;
        button.disabled=false;
        button.textContent='Search';
        input.value='';
        selectedProduct=null;
        selectedQueryText='';
        closeDropdown();
        showStatus('Search for a product or HZB');
    };

    const renderProducts=list=>{
        products=list||[];
        activeIndex=-1;

        if(!products.length){
            dropdown.innerHTML='<div class="ms-stock-dropdown-status">No product found in the 6 warehouses</div>';
            dropdown.classList.add('open');
            input.setAttribute('aria-expanded','true');
            return;
        }

        dropdown.innerHTML=products.map((p,i)=>`
            <div class="ms-stock-product" data-index="${i}" role="option">
                <div class="ms-stock-product-main">
                    <div class="ms-stock-product-head">
                    <span class="ms-stock-product-name">${escapeHTML(p.display_name)}</span>
                    ${p.hb_id?`<span class="ms-stock-product-hzb">HZB ${escapeHTML(p.hb_id)}</span>`:''}
                    </div>
                    <span class="ms-stock-product-price">${priceHTML(p)}</span>
                </div>
                <span class="ms-stock-product-total" data-product-id="${Number(p.id)||0}"></span>
            </div>
        `).join('');

        dropdown.classList.add('open');
        input.setAttribute('aria-expanded','true');
        void fillTotals(products);
    };

    // Total of the six warehouses next to each product; zero everywhere shows Out of Stock.
    let totalsId=0;
    const fillTotals=async list=>{
        const id=++totalsId;
        try{
            const totals=await stockTotalsForProducts(list.map(p=>p.id),requestController.signal);
            if(destroyed||id!==totalsId||products!==list)return;
            for(const element of dropdown.querySelectorAll('.ms-stock-product-total')){
                const total=totals.get(Number(element.dataset.productId));
                if(total===undefined)continue;
                const product=list.find(p=>p.id===Number(element.dataset.productId));
                const unit=Array.isArray(product?.uom_id)?product.uom_id[1]:'';
                element.classList.toggle('oos',total<=0);
                element.textContent=total>0?formatFetchQty(total):'Out of Stock';
                element.title=total>0?`${formatFetchQty(total)} ${unit} in the 6 warehouses`.trim():'Out of stock in the 6 warehouses';
            }
        }catch(err){
            if(isAbortError(err))return;
        }
    };

    const renderRowHTML=stock=>{
        const qtyStr=formatFetchQty(stock.quantity);
        const uomHTML=stock.uomName?` <span class="ms-stock-row-uom">${escapeHTML(stock.uomName)}</span>`:'';
        return `
            <div class="ms-stock-row">
                <div class="ms-stock-row-left">
                    <span class="ms-stock-row-badge ${stock.type.toLowerCase()}">${escapeHTML(stock.type)}</span>
                </div>
                <div class="ms-stock-row-right">
                    <div class="ms-stock-row-qty">${escapeHTML(qtyStr)}${uomHTML}</div>
                </div>
            </div>
        `;
    };

    const renderStockResult=(product,data)=>{
        const abuRawashRows=data.rows.filter(r=>r.group==='Abu Rawash');
        const engyRows=data.rows.filter(r=>r.group==='Engy');
        const groupHTML=(name,items)=>`
            <section class="ms-stock-group">
                <div class="ms-stock-group-header">
                    <span class="ms-stock-group-name">${escapeHTML(name)}</span>
                    <span class="ms-stock-group-count">${items.length} locations</span>
                </div>
                <div class="ms-stock-group-rows">${items.map(renderRowHTML).join('')}</div>
            </section>
        `;

        result.innerHTML=`
            <div class="ms-stock-result-title">
                <div class="ms-stock-product-identity">
                    <strong class="ms-stock-product-name">${escapeHTML(product.display_name)}</strong>
                    ${product.hb_id?`<span class="ms-stock-result-hzb">HZB ${escapeHTML(product.hb_id)}</span>`:''}
                </div>
                <div class="ms-stock-result-price">${priceHTML(product)}</div>
            </div>
            <div class="ms-stock-groups">
                ${groupHTML('Abu Rawash',abuRawashRows)}
                ${groupHTML('Engy',engyRows)}
            </div>
        `;
    };

    const search=async()=>{
        const value=input.value.trim();

        if(!value){
            showStatus('Enter product or HZB');
            input.focus();
            return;
        }

        clearTimeout(lookupTimer);
        lookupTimer=null;
        clearTimeout(blurTimer);
        blurTimer=null;
        lookupId++;
        activeLookupController?.abort();
        activeLookupController=null;

        const id=++searchId;
        activeSearchController?.abort();
        const {controller:searchCtrl,cleanup:cleanupSearchSignal}=createScopedAbort();
        activeSearchController=searchCtrl;

        searching=true;
        button.disabled=true;
        button.textContent='...';
        closeDropdown();
        showStatus('Checking 6 warehouses (Abu Rawash + Engy)...');

        try{
            let targetProduct=selectedProduct&&value===selectedQueryText?selectedProduct:null;

            if(!targetProduct){
                selectedProduct=null;
                selectedQueryText='';
                const list=await searchStockProducts(value,searchCtrl.signal);
                if(destroyed||id!==searchId)return;

                if(list.length===1){
                    targetProduct=list[0];
                    selectedProduct=targetProduct;
                    selectedQueryText=value;
                }else if(list.length>1){
                    renderProducts(list);
                    showStatus('Select a matching product from the list');
                    return;
                }else{
                    showStatus('No product found in the 6 warehouses');
                    return;
                }
            }

            const data=await stocksForProduct(targetProduct,searchCtrl.signal);
            if(destroyed||id!==searchId)return;

            renderStockResult(targetProduct,data);
        }catch(err){
            if(isAbortError(err)||id!==searchId)return;
            showStatus(err?.message||'Stock search error',true);
        }finally{
            cleanupSearchSignal();
            if(activeSearchController===searchCtrl)activeSearchController=null;
            if(!destroyed&&id===searchId){
                searching=false;
                button.disabled=false;
                button.textContent='Search';
            }
        }
    };

    const selectProduct=product=>{
        if(!product)return;
        clearTimeout(lookupTimer);
        lookupTimer=null;
        clearTimeout(blurTimer);
        blurTimer=null;
        lookupId++;
        activeLookupController?.abort();
        activeLookupController=null;
        selectedProduct=product;
        input.value=product.display_name||'';
        selectedQueryText=input.value.trim();
        closeDropdown();
        search();
    };

    const lookup=async value=>{
        const id=++lookupId;
        activeLookupController?.abort();

        if(!value){
            activeLookupController=null;
            closeDropdown();
            return;
        }

        const {controller:lookupCtrl,cleanup:cleanupLookupSignal}=createScopedAbort();
        activeLookupController=lookupCtrl;

        products=[];
        activeIndex=-1;
        dropdown.innerHTML='<div class="ms-stock-dropdown-status">Searching products...</div>';
        dropdown.classList.add('open');
        input.setAttribute('aria-expanded','true');

        try{
            const list=await searchStockProducts(value,lookupCtrl.signal);
            if(destroyed||id!==lookupId)return;
            renderProducts(list);
        }catch(err){
            if(isAbortError(err)||id!==lookupId)return;
            products=[];
            activeIndex=-1;
            dropdown.innerHTML=`<div class="ms-stock-dropdown-status error">${escapeHTML(err?.message||'Search error')}</div>`;
            dropdown.classList.add('open');
            input.setAttribute('aria-expanded','true');
        }finally{
            cleanupLookupSignal();
            if(activeLookupController===lookupCtrl)activeLookupController=null;
        }
    };

    input.addEventListener('input',e=>{
        e.stopPropagation();
        selectedProduct=null;
        selectedQueryText='';
        clearTimeout(lookupTimer);
        lookupTimer=null;
        lookupId++;
        activeLookupController?.abort();
        activeLookupController=null;

        const value=input.value.trim();

        if(!value){
            closeDropdown();
            return;
        }

        lookupTimer=setTimeout(()=>lookup(value),250);
    });

    input.addEventListener('keydown',e=>{
        e.stopPropagation();

        if((e.key==='ArrowDown'||e.key==='ArrowUp')&&products.length){
            e.preventDefault();

            activeIndex=e.key==='ArrowDown'
                ?Math.min(activeIndex+1,products.length-1)
                :Math.max(activeIndex-1,0);

            dropdown.querySelector('.ms-stock-product.active')?.classList.remove('active');

            const item=dropdown.querySelector(`[data-index="${activeIndex}"]`);
            item?.classList.add('active');
            item?.scrollIntoView({block:'nearest'});
            return;
        }

        if(e.key==='Enter'&&activeIndex>=0&&products[activeIndex]){
            e.preventDefault();
            selectProduct(products[activeIndex]);
            return;
        }

        if(e.key==='Escape'){
            e.preventDefault();
            closeDropdown();
        }
    });

    input.addEventListener('blur',()=>{
        clearTimeout(blurTimer);
        blurTimer=setTimeout(closeDropdown,250);
    });

    dropdown.addEventListener('mousedown',e=>{
        const item=e.target.closest('.ms-stock-product');
        if(!item)return;
        e.preventDefault();
        e.stopPropagation();
        selectProduct(products[Number(item.dataset.index)]);
    });

    form.addEventListener('submit',e=>{
        e.preventDefault();
        e.stopPropagation();
        search();
    });

    button.addEventListener('click',e=>{
        e.preventDefault();
        e.stopPropagation();
        search();
    });

    close.addEventListener('click',e=>{
        e.preventDefault();
        e.stopPropagation();
        resetSearch();
        panel.classList.remove('open');
        input.blur();
    });

    const systrayItem=document.createElement('li');
    systrayItem.id='ms-stock-hzb-systray-item';
    systrayItem.setAttribute('data-yd-screenshot-exclude','true');
    window.YODAWY_SCREENSHOT_COORDINATOR?.registerElement?.(systrayItem,{toolId:TOOL_ID});
    systrayItem.setAttribute('role','menuitem');
    systrayItem.innerHTML=`
        <button id="ms-stock-hzb-systray-button" type="button" title="Stock" aria-label="Stock">
            <span class="yd-stock-icon-host">${window.YODAWY_TOOL_ICONS.renderIconById(TOOL_ID)}</span>
        </button>`;

    const systrayButton=systrayItem.firstElementChild;

    systrayButton.addEventListener('mousedown',e=>e.stopPropagation());
    systrayButton.addEventListener('mouseup',e=>e.stopPropagation());
    systrayButton.addEventListener('click',e=>{
        e.preventDefault();
        e.stopPropagation();
        panel.classList.toggle('open');
        if(panel.classList.contains('open'))input.focus();
    });

    let refreshSystray=null;

    const insertSystray=()=>{
        const nav=document.querySelector('.o_main_navbar .o_menu_systray');
        if(!nav)return false;
        if(systrayItem.parentElement!==nav)nav.prepend(systrayItem);
        return true;
    };

    refreshSystray=insertSystray;

    if(!insertSystray()){
        observer=new MutationObserver(()=>{
            if(insertSystray()){
                observer.disconnect();
                observer=null;
            }
        });
        observer.observe(root,{childList:true,subtree:true});
    }

    uiCleanup=()=>{
        clearTimeout(lookupTimer);
        clearTimeout(blurTimer);
        lookupTimer=null;
        blurTimer=null;
        lookupId++;
        searchId++;
        activeLookupController?.abort();
        activeLookupController=null;
        activeSearchController?.abort();
        activeSearchController=null;
        observer?.disconnect();
        observer=null;
        refreshSystray=null;
        requestController.abort();
        panel.classList.remove('open');
        host.remove();
        systrayItem.remove();
        uiCleanup=null;
        return true;
    };

    return {refreshSystray};
}

let uiHandles=null;

const instance={
    id:TOOL_ID,
    path:'TOOLS/stock-checker.js',
    screenshotBehavior:'hide-only',
    supportsPause:true,
    pause(){
        if(destroyed)return true;
        document.getElementById(ID)?.style.setProperty('display','none','important');
        document.getElementById('ms-stock-hzb-systray-item')?.style.setProperty('display','none','important');
        return true;
    },
    suspend(){
        return this.pause();
    },
    resume(){
        if(destroyed)return false;
        document.getElementById(ID)?.style.removeProperty('display');
        document.getElementById('ms-stock-hzb-systray-item')?.style.removeProperty('display');
        if(!document.getElementById(ID)){
            requestController=new AbortController();
            uiHandles=createUI();
        }
        return true;
    },
    refresh(){
        if(destroyed)return false;
        if(!document.getElementById(ID))uiHandles=createUI();
        else uiHandles?.refreshSystray?.();
        return true;
    },
    destroy(){
        if(destroyed)return true;
        destroyed=true;
        if(uiCleanup)uiCleanup();
        uiHandles=null;
        requestController.abort();
        locationsCache=null;
        locationsPromise=null;
        uomCache.clear();
        if(registry[TOOL_ID]===instance)delete registry[TOOL_ID];
        return true;
    }
};
registry[TOOL_ID]=instance;
uiHandles=createUI();
})();
