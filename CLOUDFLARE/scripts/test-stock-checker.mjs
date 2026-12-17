import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = await fs.readFile(path.join(root, "TOOLS/stock-checker.js"), "utf8");
const assetSource = await fs.readFile(path.join(root, "CLOUDFLARE/public/tools/stock-checker.js"), "utf8");
const manifest = JSON.parse(await fs.readFile(path.join(root, "TOOLS/manifest.json"), "utf8"));

assert.equal(source, assetSource, "TOOLS/stock-checker.js and CLOUDFLARE/public/tools/stock-checker.js must stay identical");
const toolEntry = manifest.tools.find(t => t.id === "TOOL-014");
assert.ok(toolEntry, "TOOL-014 must exist in TOOLS/manifest.json");
const expectedSha = crypto.createHash("sha256").update(source.replace(/\r\n/g, "\n"), "utf8").digest("hex");
assert.equal(toolEntry.sha256, expectedSha, "TOOLS/manifest.json sha256 must match TOOLS/stock-checker.js");

const nonHeaderLines = source.split(/\r?\n/).slice(9).join("\n");
assert.equal(/\bconsole\.(?:log|warn|error|debug|info)\b/.test(nonHeaderLines), false, "Stock must not contain console logging");

const instrumentedSource = source.replace(
  "registry[TOOL_ID]=instance;",
  "window.__TEST_HOOKS__={getLocations,searchStockProducts,stocksForProduct,stockTotalsForProducts,convertUomQty,floatRound,cleanFloat,formatFetchQty,resetUom:()=>uomCache.clear(),resetLocs:()=>{locationsCache=null;locationsPromise=null;}};\nregistry[TOOL_ID]=instance;"
);

class FakeClassList {
  constructor() { this.set = new Set(); }
  add(...items) { items.forEach(i => this.set.add(i)); }
  remove(...items) { items.forEach(i => this.set.delete(i)); }
  contains(item) { return this.set.has(item); }
  toggle(item) { if (this.set.has(item)) { this.set.delete(item); return false; } this.set.add(item); return true; }
}

class FakeElement {
  constructor(tagName = "div", ownerDocument = null) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.id = "";
    this.classList = new FakeClassList();
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    this.value = "";
    this.disabled = false;
    this.textContent = "";
    this._innerHTML = "";
    this.dataset = {};
    this.style = {
      props: new Map(),
      cssText: "",
      setProperty: (k, v, p) => this.style.props.set(k, p ? `${v}!${p}` : v),
      removeProperty: k => this.style.props.delete(k)
    };
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
    if (k === "id") this.id = String(v);
  }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  prepend(child) {
    child.parentElement = this;
    this.children.unshift(child);
    return child;
  }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(c => c !== this);
    this.parentElement = null;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  async dispatchEvent(event) {
    event.preventDefault ||= () => {};
    event.stopPropagation ||= () => {};
    event.target ||= this;
    for (const fn of this.listeners.get(event.type) || []) {
      await fn(event);
    }
  }
  click() { return this.dispatchEvent({ type: "click" }); }
  focus() {}
  blur() {}
  scrollIntoView() {}
  get firstElementChild() { return this.children[0] || null; }
  set innerHTML(html) {
    this._innerHTML = String(html);
    this.children = [];
    if (this.id === "ms-stock-hzb-checker" && html.includes('id="ms-stock-panel"')) {
      const panel = new FakeElement("div", this.ownerDocument); panel.id = "ms-stock-panel";
      const form = new FakeElement("form", this.ownerDocument); form.id = "ms-stock-form";
      const input = new FakeElement("input", this.ownerDocument); input.id = "ms-stock-input";
      const dropdown = new FakeElement("div", this.ownerDocument); dropdown.id = "ms-stock-dropdown";
      const button = new FakeElement("button", this.ownerDocument); button.id = "ms-stock-search";
      const result = new FakeElement("div", this.ownerDocument); result.id = "ms-stock-result";
      const close = new FakeElement("button", this.ownerDocument); close.id = "ms-stock-close";
      panel.children = [form, input, dropdown, button, result, close];
      this.children = [panel];
      this._byId = {
        "#ms-stock-panel": panel,
        "#ms-stock-form": form,
        "#ms-stock-input": input,
        "#ms-stock-dropdown": dropdown,
        "#ms-stock-search": button,
        "#ms-stock-result": result,
        "#ms-stock-close": close
      };
    } else if (this.id === "ms-stock-hzb-systray-item") {
      const btn = new FakeElement("button", this.ownerDocument); btn.id = "ms-stock-hzb-systray-button";
      btn.parentElement = this;
      this.children = [btn];
    }
  }
  get innerHTML() { return this._innerHTML; }
  querySelector(selector) {
    if (this._byId && this._byId[selector]) return this._byId[selector];
    if (selector === ".ms-stock-product.active") return null;
    const m = selector.match(/^\[data-index="(\d+)"\]$/);
    if (m) {
      const el = new FakeElement("div", this.ownerDocument);
      el.dataset = { index: m[1] };
      return el;
    }
    return null;
  }
  closest() { return null; }
}

function createFakeDom() {
  const nav = new FakeElement("ul");
  const body = new FakeElement("body");
  const doc = {
    body,
    documentElement: body,
    createElement: tag => new FakeElement(tag, doc),
    getElementById: id => {
      const walk = node => {
        if (node.id === id) return node;
        if (node._byId) {
          for (const sub of Object.values(node._byId)) if (sub.id === id) return sub;
        }
        for (const c of node.children || []) {
          const found = walk(c);
          if (found) return found;
        }
        return null;
      };
      return walk(body) || walk(nav);
    },
    querySelector: selector => selector === ".o_main_navbar .o_menu_systray" ? nav : null
  };
  body.ownerDocument = doc;
  nav.ownerDocument = doc;
  return { doc, body, nav };
}

function mountWithMockRpc(rpcHandler) {
  const { doc, body, nav } = createFakeDom();
  const windowObj = {
    YODAWY_TOOL_INSTANCES: Object.create(null),
    YODAWY_TOOL_ICONS: { renderIconById: () => '<i class="fa-solid fa-cubes"></i>' },
    YODAWY_SCREENSHOT_COORDINATOR: { registerElement: () => {} }
  };
  const fetchMock = async (url, init) => {
    const reqBody = JSON.parse(init.body);
    const { model, method, args, kwargs } = reqBody.params;
    if (init.signal?.aborted) {
      const err = new Error("Aborted");
      err.name = "AbortError";
      throw err;
    }
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        reject(err);
      };
      init.signal?.addEventListener("abort", onAbort, { once: true });
      Promise.resolve(rpcHandler(model, method, args || [], kwargs || {}, init.signal))
        .then(result => {
          init.signal?.removeEventListener("abort", onAbort);
          resolve({
            ok: true,
            status: 200,
            json: async () => ({ jsonrpc: "2.0", id: reqBody.id, result })
          });
        })
        .catch(err => {
          init.signal?.removeEventListener("abort", onAbort);
          reject(err);
        });
    });
  };
  const ctx = {
    window: windowObj,
    document: doc,
    fetch: fetchMock,
    AbortController,
    Event,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout,
    clearTimeout
  };
  vm.runInNewContext(instrumentedSource, ctx);
  return { window: windowObj, document: doc, body, nav, hooks: windowObj.__TEST_HOOKS__ };
}

const DEFAULT_LOCATIONS = [
  { id: 127, name: "Stock", complete_name: "AR-PP/Stock", location_id: [126, "AR-PP"], parent_path: "1/126/127/", usage: "internal", company_id: [2, "Woods Pharma LLC"] },
  { id: 617, name: "Stock", complete_name: "GW/Stock", location_id: [616, "GW"], parent_path: "1/616/617/", usage: "internal", company_id: [2, "Woods Pharma LLC"] },
  { id: 631, name: "Stock", complete_name: "SIW/Stock", location_id: [630, "SIW"], parent_path: "1/630/631/", usage: "internal", company_id: [2, "Woods Pharma LLC"] },
  { id: 645, name: "Stock", complete_name: "ep/Stock", location_id: [644, "ep"], parent_path: "1/644/645/", usage: "internal", company_id: [2, "Woods Pharma LLC"] },
  { id: 673, name: "Stock", complete_name: "egw/Stock", location_id: [672, "egw"], parent_path: "1/672/673/", usage: "internal", company_id: [2, "Woods Pharma LLC"] },
  { id: 659, name: "Stock", complete_name: "esiw/Stock", location_id: [658, "esiw"], parent_path: "1/658/659/", usage: "internal", company_id: [2, "Woods Pharma LLC"] },
  { id: 901, name: "Bin A", complete_name: "ep/Stock/Bin A", location_id: [645, "ep/Stock"], parent_path: "1/644/645/901/", usage: "internal", company_id: [2, "Woods Pharma LLC"] },
  { id: 902, name: "Shelf 1", complete_name: "ep/Stock/Bin A/Shelf 1", location_id: [901, "ep/Stock/Bin A"], parent_path: "1/644/645/901/902/", usage: "internal", company_id: [2, "Woods Pharma LLC"] }
];

const DEFAULT_UOMS = [
  { id: 1, name: "tablet", category_id: [7, "tablet"], uom_type: "reference", factor: 1, factor_inv: 1, rounding: 0.01 },
  { id: 29, name: "strip of 10.00 tablet", category_id: [7, "tablet"], uom_type: "bigger", factor: 0.1, factor_inv: 10, rounding: 0.01 },
  { id: 33, name: "pack of 30.00 tablet", category_id: [7, "tablet"], uom_type: "bigger", factor: 1 / 30, factor_inv: 30, rounding: 0.01 },
  { id: 90, name: "unit-int", category_id: [7, "tablet"], uom_type: "bigger", factor: 1 / 30, factor_inv: 30, rounding: 1 },
  { id: 99, name: "ml", category_id: [8, "liquid"], uom_type: "reference", factor: 1, factor_inv: 1, rounding: 0.01 }
];

const DEFAULT_PRODUCTS = [
  { id: 32415, name: "TRIVAROL", display_name: "TRIVAROL ( 20 Tablets / 2 STRIPS )", default_code: "", barcode: "6220001", hb_id: "40", lst_price: 25, uom_id: [29, "strip of 10.00 tablet"], type: "product" },
  { id: 50001, name: "OTHER 40MG", display_name: "OTHER 40MG", default_code: "", barcode: "6224001", hb_id: "4010", lst_price: 10, uom_id: [29, "strip of 10.00 tablet"], type: "product" },
  { id: 21155, name: "CONCOR 10MG", display_name: "CONCOR 10MG 30", default_code: "", barcode: "", hb_id: "11519", lst_price: 50, uom_id: [29, "strip of 10.00 tablet"], type: "product" },
  { id: 42923, name: "CONCOR 10MG OOS", display_name: "CONCOR 10MG - 20 Tablets", default_code: "", barcode: "", hb_id: "13203", lst_price: 30, uom_id: [29, "strip of 10.00 tablet"], type: "product" },
  { id: 66023, name: "CONCOR 10MG SVC", display_name: "CONCOR 10MG - 20 Tablets", default_code: "", barcode: "", hb_id: false, lst_price: 30, uom_id: [29, "strip of 10.00 tablet"], type: "service" }
];

// 1-4, 7-10: Six locations, child locations once, reservations, UOM conversion, rounding, Out of Stock, Engy breakdown UI
{
  const manyQuants = Array.from({ length: 1205 }, (_, i) => ({
    product_id: [32415, "TRIVAROL"],
    location_id: [i === 0 ? 645 : (i === 1 ? 901 : (i === 2 ? 902 : (i === 3 ? 127 : 659))), "loc"],
    quantity: i === 0 ? 5 : (i === 1 ? 10 : (i === 2 ? 20 : (i === 3 ? 7 : 0))),
    reserved_quantity: i === 1 ? 3 : 0,
    product_uom_id: i === 2 ? [1, "tablet"] : [29, "strip of 10.00 tablet"]
  }));
  manyQuants.push({ product_id: [32415, "TRIVAROL"], location_id: [673, "egw/Stock"], quantity: 10, reserved_quantity: 13, product_uom_id: [29, "strip of 10.00 tablet"] });
  manyQuants.push({ product_id: [32415, "TRIVAROL"], location_id: [673, "egw/Stock"], quantity: 5, reserved_quantity: 0, product_uom_id: [29, "strip of 10.00 tablet"] });
  manyQuants.push({ product_id: [32415, "TRIVAROL"], location_id: [617, "GW/Stock"], quantity: 0.04, reserved_quantity: 0, product_uom_id: [1, "tablet"] });
  manyQuants.push({ product_id: [32415, "TRIVAROL"], location_id: [617, "GW/Stock"], quantity: 0.04, reserved_quantity: 0, product_uom_id: [1, "tablet"] });

  const env = mountWithMockRpc((model, method, args, kwargs) => {
    const dom = kwargs?.domain || args?.[0] || [];
    if (model === "stock.location" && method === "search_count") {
      if (dom?.[0]?.[0] === "id") return DEFAULT_LOCATIONS.length;
      return 6;
    }
    if (model === "stock.location" && method === "search_read") {
      if (dom?.[0]?.[0] === "id") {
        return DEFAULT_LOCATIONS.slice(kwargs.offset || 0, (kwargs.offset || 0) + (kwargs.limit || 500));
      }
      return DEFAULT_LOCATIONS.slice(0, 6);
    }
    if (model === "uom.uom" && method === "search_count") return DEFAULT_UOMS.length;
    if (model === "uom.uom" && method === "search_read") return DEFAULT_UOMS;
    if (model === "stock.quant" && method === "search_count") return manyQuants.length;
    if (model === "stock.quant" && method === "search_read") {
      return manyQuants.slice(kwargs.offset || 0, (kwargs.offset || 0) + (kwargs.limit || 1000));
    }
    if (model === "product.product" && method === "read") return [{ id: 32415, uom_id: [29, "strip of 10.00 tablet"] }];
    if (model === "product.product" && method === "search_count") return 1;
    if (model === "product.product" && method === "search_read") return [DEFAULT_PRODUCTS[0]];
    if (model === "stock.quant" && method === "read_group") return [];
    throw new Error(`Unexpected RPC: ${model}.${method}`);
  });

  const locs = await env.hooks.getLocations();
  assert.equal(locs.byKey.size, 6);
  assert.deepEqual([...locs.descendantIdsByKey.get("ep/Stock")], [645, 901, 902]);
  assert.equal(locs.allLocationIds.length, 8);

  const stock = await env.hooks.stocksForProduct(32415);
  const byKey = Object.fromEntries(stock.rows.map(r => [r.key, r]));
  // ep/Stock: 5 + (10 - 3) + (20 tablets = 2 strips) = 14 strips; AR-PP/Stock = 7. Engy is never added to Abu Rawash.
  assert.equal(byKey.AR_PLATINUM.quantity, 7);
  assert.equal(byKey.ENGY_PLATINUM.ownQuantity, 14);
  assert.equal(byKey.ENGY_PLATINUM.quantity, 14);
  assert.equal("pairedQuantity" in byKey.ENGY_PLATINUM, false);
  // egw/Stock: (10 - 13) + 5 = 2; GW/Stock: (0.04 + 0.04 tablets = 0.008 strips -> rounds to 0.01!)
  assert.equal(byKey.ENGY_GOLD.ownQuantity, 2);
  assert.equal(byKey.AR_GOLD.quantity, 0.01);
  assert.equal(byKey.ENGY_GOLD.quantity, 2);
  // Silver is 0 in both
  assert.equal(byKey.AR_SILVER.quantity, 0);
  assert.equal(byKey.ENGY_SILVER.quantity, 0);

  // Test floatRound when rounding >= 1 (regression fix)
  assert.equal(env.hooks.floatRound(14.6, 1), 15);
  assert.equal(env.hooks.floatRound(14.4, 1), 14);
  assert.equal(env.hooks.floatRound(12.3, 5), 10);

  // Verify UI renders each warehouse on its own: no breakdown, no Out of Stock badge on rows
  const input = env.document.getElementById("ms-stock-input");
  const btn = env.document.getElementById("ms-stock-search");
  const resultEl = env.document.getElementById("ms-stock-result");
  input.value = "40";
  await btn.click();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(resultEl.innerHTML.includes("ms-stock-row-breakdown"), false, "Rows must not show a combined breakdown");
  assert.equal(resultEl.innerHTML.includes("COMBINED"), false, "Engy must not be labelled as combined");
  assert.equal(resultEl.innerHTML.includes("ms-stock-row-location"), false, "Rows must not show location names");
  assert.equal(resultEl.innerHTML.includes("ep/Stock"), false, "Rows must not show the physical location path");
  assert.equal(resultEl.innerHTML.includes("Out of Stock"), false, "Stock rows must not show an Out of Stock badge");
  env.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();
}

// 6: Exact HBZ lookup when >100 partial matches exist & out-of-stock name search
{
  const partialSpam = Array.from({ length: 120 }, (_, i) => ({
    id: 70000 + i,
    name: `PARTIAL ${i}`,
    display_name: `PARTIAL ${i}`,
    default_code: "",
    barcode: `40${i}`,
    hb_id: `40${i}`,
    lst_price: 5,
    uom_id: [29, "strip"],
    type: "product"
  }));
  const env = mountWithMockRpc((model, method, args, kwargs) => {
    if (model === "stock.location" && method === "search_count") return 6;
    if (model === "stock.location" && method === "search_read") return DEFAULT_LOCATIONS.slice(0, 6);
    if (model === "product.product" && method === "search_count") {
      const domStr = JSON.stringify(args?.[0] || kwargs?.domain || []);
      if (domStr.includes('["hb_id","=","40"]')) return 1;
      if (domStr.includes('"id","in"')) return 1;
      return 0;
    }
    if (model === "product.product" && method === "search_read") {
      const domStr = JSON.stringify(kwargs?.domain || []);
      if (domStr.includes('["hb_id","=","40"]')) return [DEFAULT_PRODUCTS[0]];
      if (domStr.includes('"name","ilike","concor"')) return [DEFAULT_PRODUCTS[2], DEFAULT_PRODUCTS[3]];
      if (domStr.includes('"id","in"')) return [DEFAULT_PRODUCTS[2]];
      return partialSpam.slice(0, 100);
    }
    if (model === "stock.quant" && method === "read_group") {
      const domStr = JSON.stringify(args?.[0] || []);
      if (domStr.includes('"concor"')) return [{ product_id: [21155, "CONCOR 10MG 30"] }];
      return [];
    }
    return [];
  });

  const hzb40 = await env.hooks.searchStockProducts("40");
  assert.equal(hzb40[0].id, 32415, "Exact HBZ '40' must be returned at index 0 despite >100 partial matches");

  const concor = await env.hooks.searchStockProducts("concor");
  assert.ok(concor.some(p => p.id === 42923), "Out-of-stock storable CONCOR product must not be hidden by stocked CONCOR items");
  assert.equal(concor.some(p => p.id === 66023), false, "Service duplicate without HBZ must be excluded");
  env.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();
}

// 11: Missing location & duplicate location root must throw errors, not zero
{
  const envMissing = mountWithMockRpc((model, method) => {
    if (model === "stock.location" && method === "search_count") return 5;
    if (model === "stock.location" && method === "search_read") return DEFAULT_LOCATIONS.slice(0, 5);
    return [];
  });
  await assert.rejects(() => envMissing.hooks.stocksForProduct(32415), /Stock locations not found: esiw\/Stock/);
  envMissing.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();

  const dupLocs = [...DEFAULT_LOCATIONS.slice(0, 6), { ...DEFAULT_LOCATIONS[0], id: 999 }];
  const envDup = mountWithMockRpc((model, method) => {
    if (model === "stock.location" && method === "search_count") return dupLocs.length;
    if (model === "stock.location" && method === "search_read") return dupLocs;
    return [];
  });
  await assert.rejects(() => envDup.hooks.getLocations(), /Duplicate stock location root found: AR-PP\/Stock/);
  envDup.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();
}

// 12: Missing product, missing UOM, incompatible UOM category must throw errors
{
  const env = mountWithMockRpc((model, method, args, kwargs) => {
    if (model === "stock.location" && method === "search_count") return 6;
    if (model === "stock.location" && method === "search_read") return DEFAULT_LOCATIONS.slice(0, 6);
    if (model === "stock.quant" && method === "search_count") return 0;
    if (model === "product.product" && method === "read") return [];
    return [];
  });
  await assert.rejects(() => env.hooks.stocksForProduct(999999), /Product record \(999999\) not found/);
  env.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();

  const envUom = mountWithMockRpc((model, method) => {
    if (model === "stock.location" && method === "search_count") return 6;
    if (model === "stock.location" && method === "search_read") return DEFAULT_LOCATIONS.slice(0, 6);
    if (model === "stock.quant" && method === "search_count") return 1;
    if (model === "stock.quant" && method === "search_read") return [{ product_id: [1, "X"], location_id: [645, "ep/Stock"], quantity: 5, reserved_quantity: 0, product_uom_id: [99, "ml"] }];
    if (model === "product.product" && method === "read") return [{ id: 1, uom_id: [29, "strip"] }];
    if (model === "uom.uom" && method === "search_count") return 2;
    if (model === "uom.uom" && method === "search_read") return [DEFAULT_UOMS[1], DEFAULT_UOMS[4]];
    return [];
  });
  await assert.rejects(() => envUom.hooks.stocksForProduct(1), /Incompatible UOM categories/);
  envUom.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();
}

// 13: Incomplete API response (search_count != returned records) must fail explicitly
{
  const env = mountWithMockRpc((model, method) => {
    if (model === "stock.location" && method === "search_count") return 6;
    if (model === "stock.location" && method === "search_read") return DEFAULT_LOCATIONS.slice(0, 6);
    if (model === "stock.quant" && method === "search_count") return 10;
    if (model === "stock.quant" && method === "search_read") return [];
    if (model === "product.product" && method === "read") return [{ id: 32415, uom_id: [29, "strip"] }];
    return [];
  });
  await assert.rejects(() => env.hooks.stocksForProduct(32415), /Incomplete stock\.quant response/);
  env.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();
}

// 14 & 15: Stale autocomplete cannot overwrite cleared/newer query & destroy() cancels requests and cleans up UI
{
  let slowResolve = null;
  let abortedCount = 0;
  const env = mountWithMockRpc((model, method, args, kwargs, signal) => {
    if (model === "stock.location" && method === "search_count") return 6;
    if (model === "stock.location" && method === "search_read") return DEFAULT_LOCATIONS.slice(0, 6);
    if (model === "product.product" && method === "search_count") {
      return new Promise((resolve, reject) => {
        signal?.addEventListener("abort", () => { abortedCount++; reject(Object.assign(new Error("Aborted"), { name: "AbortError" })); });
        slowResolve = () => resolve(0);
      });
    }
    return [];
  });

  const input = env.document.getElementById("ms-stock-input");
  const dropdown = env.document.getElementById("ms-stock-dropdown");
  input.value = "trivarol";
  await input.dispatchEvent({ type: "input" });
  await new Promise(r => setTimeout(r, 300));
  assert.ok(dropdown.classList.contains("open"));

  // Clear input before in-flight lookup finishes
  input.value = "";
  await input.dispatchEvent({ type: "input" });
  assert.equal(dropdown.classList.contains("open"), false, "Clearing input must close dropdown and abort in-flight lookup");
  assert.ok(abortedCount >= 1, "In-flight lookup signal must be aborted when input is cleared");
  if (slowResolve) slowResolve();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(dropdown.classList.contains("open"), false, "Aborted lookup must not reopen dropdown");

  // Lifecycle pause, resume, destroy
  const instance = env.window.YODAWY_TOOL_INSTANCES["TOOL-014"];
  assert.equal(instance.pause(), true);
  assert.equal(env.document.getElementById("ms-stock-hzb-checker").style.props.get("display"), "none!important");
  assert.equal(instance.resume(), true);
  assert.equal(env.document.getElementById("ms-stock-hzb-checker").style.props.has("display"), false);
  assert.equal(instance.destroy(), true);
  assert.equal(env.document.getElementById("ms-stock-hzb-checker"), null);
  assert.equal(env.document.getElementById("ms-stock-hzb-systray-item"), null);
  assert.equal(env.window.YODAWY_TOOL_INSTANCES["TOOL-014"], undefined);
}

// Dropdown totals: sum of the six warehouses (on hand - reserved); zero shows Out of Stock
{
  let groupCall = null;
  const env = mountWithMockRpc((model, method, args, kwargs) => {
    if (model === "stock.location" && method === "search_count") return 6;
    if (model === "stock.location" && method === "search_read") return DEFAULT_LOCATIONS.slice(0, 6);
    if (model === "stock.quant" && method === "read_group") {
      groupCall = { args, kwargs };
      return [{ product_id: [1, "A"], quantity: 815, reserved_quantity: 15 }, { product_id: [2, "B"], quantity: 3, reserved_quantity: 3 }];
    }
    return [];
  });
  const totals = await env.hooks.stockTotalsForProducts([1, 2, 3]);
  assert.equal(totals.get(1), 800);
  assert.equal(totals.get(2), 0);
  assert.equal(totals.get(3), 0);
  assert.deepEqual(groupCall.args[2], ["product_id"]);
  assert.ok(JSON.stringify(groupCall.args[0]).includes('["product_id","in",[1,2,3]]'));
  env.window.YODAWY_TOOL_INSTANCES["TOOL-014"].destroy();
}

process.stdout.write("Stock regression tests passed: 6-location resolution, hierarchy deduplication, quant pagination, exact HZB search, OOS name search, UOM conversion & rounding, error propagation, stale lookup cancellation, and lifecycle cleanup.\n");
