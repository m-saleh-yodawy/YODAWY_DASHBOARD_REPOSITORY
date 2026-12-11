import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cloudflareRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(cloudflareRoot, "..");
const buildRoot = path.join(cloudflareRoot, ".dev-build");
const publicRoot = path.join(buildRoot, "public");
const productionUrl = "https://yodawy-dashboard.m-saleh-yodawy.workers.dev";
const databaseId = String(process.env.CLOUDFLARE_DEV_D1_DATABASE_ID || "").trim();
const workerUrl = String(process.env.CLOUDFLARE_DEV_WORKER_URL || "").trim().replace(/\/+$/, "");
const productionConfig = await fs.readFile(path.join(cloudflareRoot, "wrangler.jsonc"), "utf8");
const productionDatabaseId = productionConfig.match(/"database_name"\s*:\s*"yodawy-dashboard"\s*,\s*"database_id"\s*:\s*"([0-9a-f-]{36})"/i)?.[1] || "";

if (!/^[0-9a-f-]{36}$/i.test(databaseId)) throw new Error("CLOUDFLARE_DEV_D1_DATABASE_ID must contain the DEV D1 database UUID.");
if (!productionDatabaseId) throw new Error("Could not determine the Production D1 database ID from wrangler.jsonc.");
if (databaseId.toLowerCase() === productionDatabaseId.toLowerCase()) throw new Error("Development cannot use the Production D1 database.");
if (!workerUrl) throw new Error("CLOUDFLARE_DEV_WORKER_URL is required.");
const parsedWorkerUrl = new URL(workerUrl);
if (parsedWorkerUrl.protocol !== "https:" || !parsedWorkerUrl.hostname.startsWith("yodawy-dashboard-dev.") || !parsedWorkerUrl.hostname.endsWith(".workers.dev") || parsedWorkerUrl.hostname === new URL(productionUrl).hostname || parsedWorkerUrl.username || parsedWorkerUrl.password || parsedWorkerUrl.port || parsedWorkerUrl.pathname !== "/" || parsedWorkerUrl.search || parsedWorkerUrl.hash || workerUrl === productionUrl) {
  throw new Error("CLOUDFLARE_DEV_WORKER_URL must be the isolated HTTPS DEV workers.dev URL, not Production.");
}

const validation = spawnSync(process.execPath, [path.join(cloudflareRoot, "scripts", "validate-development.mjs")], { encoding: "utf8" });
if (validation.status !== 0) throw new Error((validation.stderr || validation.stdout || "Development validation failed").trim());

await fs.rm(buildRoot, { recursive: true, force: true });
await fs.mkdir(publicRoot, { recursive: true });
await fs.cp(path.join(cloudflareRoot, "public"), publicRoot, { recursive: true });
const devSiteAccessPath = path.join(publicRoot, "site-access.json");
const devSiteAccess = JSON.parse(await fs.readFile(devSiteAccessPath, "utf8"));
const expectedCoreHosts = ["odoo.yodawy.com", "portal.yodawy.com"];
const actualCoreHosts = (devSiteAccess.sites || []).map(site => site.host).sort();
if (devSiteAccess.enabled !== true || JSON.stringify(actualCoreHosts) !== JSON.stringify(expectedCoreHosts) || devSiteAccess.sites.some(site => site.enabled !== true || JSON.stringify(site.protocols) !== JSON.stringify(["https:"]) || JSON.stringify(site.paths) !== JSON.stringify(["/*"]))) throw new Error("Canonical site access must retain only the two Production hosts.");
const developmentSites = [
  { host: "mini-screens.yodawy.com", paths: ["/approval-task-view/*"] },
  { host: "nicedeer.net", paths: ["/*"] },
  { host: "pulse-egp.nextcarehealth.com", paths: ["/*"] },
  { host: "192.168.192.232", paths: ["/QCC/QCC.php*"] }
];
devSiteAccess.sites = [...devSiteAccess.sites, ...developmentSites.map(site => ({ host: site.host, enabled: true, protocols: ["https:"], paths: [...site.paths] }))];
await fs.writeFile(devSiteAccessPath, JSON.stringify(devSiteAccess, null, 2) + "\\n");

const toolsRoot = path.join(repoRoot, "TOOLS");
const legacyRoot = path.join(repoRoot, "LEGACY");
const assetsRoot = path.join(publicRoot, "tools");
const manifestPath = path.join(toolsRoot, "manifest.json");
const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
const byFile = new Map(manifest.tools.map(tool => [tool.file, tool]));
const toolFiles = (await fs.readdir(toolsRoot)).filter(file => file.endsWith(".js") && !/^(test-|.*\.(test|spec))/i.test(file)).sort();
if (!toolFiles.length) throw new Error("No official tool source files were found.");
let nextId = manifest.tools.reduce((max, tool) => Math.max(max, Number(String(tool.id).match(/TOOL-(\d+)/)?.[1] || 0)), 0) + 1;
await fs.mkdir(assetsRoot, { recursive: true });

const activeTools = [];
for (const file of toolFiles) {
  const sourcePath = path.join(toolsRoot, file);
  const source = await fs.readFile(sourcePath, "utf8");
  const lines = source.split(/\r?\n/).map(line => line.trim());
  const metadata = tag => {
    const line = lines.find(item => item.startsWith("// @" + tag + " "));
    return line ? line.slice(("// @" + tag).length).trim() : "";
  };
  const name = metadata("name") || path.basename(file, ".js");
  const description = metadata("description");
  const matches = lines.filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
  if (!matches.length) throw new Error(file + " must declare at least one @match pattern.");
  if (/\b(?:odoo|portal)\b/i.test(name)) throw new Error(file + " has a platform-specific tool name.");
  const version = metadata("version");
  if (version && version !== "1") throw new Error(file + " must use @version 1.");

  let tool = byFile.get(file);
  if (!tool) {
    tool = { id: "TOOL-" + String(nextId++).padStart(3, "0"), file, name, description: description || "", enabled: true };
    manifest.tools.push(tool);
    byFile.set(file, tool);
  }

  tool.name = name;
  if (description) tool.description = description;
  tool.matches = matches;
  tool.enabled = true;
  if (byFile.get(file)?.icon) tool.icon = byFile.get(file).icon;
  tool.sha256 = crypto.createHash("sha256").update(source, "utf8").digest("hex");
  delete tool.version;
  await fs.copyFile(sourcePath, path.join(assetsRoot, file));
  activeTools.push(tool);
}


const approvalToolFile = "multi-provider-approval.js";
const approvalToolSource = await fs.readFile(path.join(repoRoot, "DEVELOPMENT", "TOOLS", approvalToolFile), "utf8");
const approvalToolMatches = approvalToolSource.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
const expectedApprovalMatches = ["https://mini-screens.yodawy.com/approval-task-view/*", "https://nicedeer.net/*", "https://pulse-egp.nextcarehealth.com/*"];
if (approvalToolMatches.length !== expectedApprovalMatches.length || JSON.stringify(approvalToolMatches) !== JSON.stringify(expectedApprovalMatches) || !approvalToolSource.includes("const TOOL_ID = 'TOOL-023'") || !approvalToolSource.includes("PAGE.YODAWY_SHARED_STORE")) throw new Error("Development Multi Provider Approval tool metadata or runtime bridge is invalid.");
if (manifest.tools.some(tool => tool.id === "TOOL-023" || tool.file === approvalToolFile)) throw new Error("Development Multi Provider Approval identity already exists in the canonical manifest.");
const approvalTool = { id: "TOOL-023", file: approvalToolFile, name: "Multi Provider Approval", description: "Run payer-specific approval workflows from Mini Screens, NiceDeer and NextCare PULSE.", enabled: true, sha256: crypto.createHash("sha256").update(approvalToolSource, "utf8").digest("hex"), matches: approvalToolMatches, icon: "fa-solid fa-id-card", category: "APPROVAL TOOLS" };
manifest.tools.push(approvalTool);
activeTools.push(approvalTool);
await fs.copyFile(path.join(repoRoot, "DEVELOPMENT", "TOOLS", approvalToolFile), path.join(assetsRoot, approvalToolFile));

const receiptToolFile = "multi-provider-receipt-bridge.js";
const receiptToolSource = await fs.readFile(path.join(repoRoot, "DEVELOPMENT", "TOOLS", receiptToolFile), "utf8");
const receiptToolMatches = receiptToolSource.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
const expectedReceiptMatches = ["https://nicedeer.net/Apps/NewPharmacy/Claim/*", "https://mini-screens.yodawy.com/approval-task-view/*"];
if (JSON.stringify(receiptToolMatches) !== JSON.stringify(expectedReceiptMatches) || !receiptToolSource.includes("const TOOL_ID = 'TOOL-024'") || !receiptToolSource.includes("page.YODAWY_SHARED_STORE") || !receiptToolSource.includes("RUNTIME_ENVIRONMENT !== 'PRODUCTION'")) throw new Error("Development Multi-Payer Receipt Bridge metadata or runtime safety is invalid.");
if (manifest.tools.some(tool => tool.id === "TOOL-024" || tool.file === receiptToolFile)) throw new Error("Development Multi-Payer Receipt Bridge identity already exists in the canonical manifest.");
const receiptTool = { id: "TOOL-024", file: receiptToolFile, name: "Multi-Payer Receipt Bridge", description: "Transfer verified A4 receipts for supported NiceDeer payers to matching MiniScreens approval tasks.", enabled: true, sha256: crypto.createHash("sha256").update(receiptToolSource, "utf8").digest("hex"), matches: receiptToolMatches, icon: "fa-solid fa-file-pdf", category: "APPROVAL TOOLS" };
manifest.tools.push(receiptTool);
activeTools.push(receiptTool);
await fs.copyFile(path.join(repoRoot, "DEVELOPMENT", "TOOLS", receiptToolFile), path.join(assetsRoot, receiptToolFile));

const legacyFile = "portal-tool-old.js";
const legacyPath = path.join(legacyRoot, legacyFile);
let legacySha = null;
let legacyMatches = [];
try {
  const legacySource = await fs.readFile(legacyPath, "utf8");
  legacySha = crypto.createHash("sha256").update(legacySource, "utf8").digest("hex");
  legacyMatches = legacySource.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
  if (!legacyMatches.length) throw new Error("PORTAL TOOL OLD must declare at least one @match pattern.");
  await fs.copyFile(legacyPath, path.join(assetsRoot, legacyFile));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const activeFiles = new Set([...toolFiles, approvalToolFile, receiptToolFile]);
if (!activeFiles.has('ctopia-call.js') || !activeTools.some(tool => tool.id === 'TOOL-025' && tool.file === 'ctopia-call.js')) throw new Error('CTOPIA Call must be included in the Development dashboard tools registry.');
for (const tool of manifest.tools) {
  if (!activeFiles.has(tool.file)) tool.enabled = false;
  delete tool.version;
}

const preservedAssets = new Set([...toolFiles, legacyFile, approvalToolFile, receiptToolFile]);
for (const file of await fs.readdir(assetsRoot)) {
  if (file.endsWith(".js") && !preservedAssets.has(file)) await fs.unlink(path.join(assetsRoot, file));
}

manifest.tools.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
await fs.writeFile(path.join(buildRoot, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

const quote = value => "'" + String(value ?? "").replace(/'/g, "''") + "'";
const statements = activeTools.map(tool =>
  "INSERT INTO tools (tool_id, name, description, version, asset_path, sha256, enabled, match_patterns, icon, category) VALUES (" +
  [tool.id, tool.name, tool.description, "1", "TOOLS/" + tool.file, tool.sha256, 1, JSON.stringify(tool.matches), tool.icon || "", tool.category || "OTHER TOOLS"].map(quote).join(", ") +
  ") ON CONFLICT(tool_id) DO UPDATE SET name=excluded.name, description=excluded.description, version=excluded.version, asset_path=excluded.asset_path, sha256=excluded.sha256, enabled=1, match_patterns=excluded.match_patterns, icon=excluded.icon, category=excluded.category, updated_at=CURRENT_TIMESTAMP;"
);

if (legacySha) statements.push("UPDATE tools SET sha256=" + quote(legacySha) + ", match_patterns=" + quote(JSON.stringify(legacyMatches)) + ", updated_at=CURRENT_TIMESTAMP WHERE tool_id=" + quote("TOOL-017") + ";");
for (const tool of manifest.tools.filter(item => !item.enabled)) {
  statements.push("UPDATE tools SET enabled=0, updated_at=CURRENT_TIMESTAMP WHERE tool_id=" + quote(tool.id) + ";");
}
for (const tool of activeTools) {
  const visibility = ["TOOL-004", "TOOL-019", "TOOL-023", "TOOL-024", "TOOL-025"].includes(tool.id) ? "PUBLIC" : "PRIVATE";
  statements.push("INSERT OR IGNORE INTO tool_visibility (tool_id, mode, updated_at) VALUES (" + quote(tool.id) + ", " + quote(visibility) + ", CURRENT_TIMESTAMP);");
}
await fs.writeFile(path.join(buildRoot, "sync-tools.sql"), statements.join("\n") + "\n");

let replacements = 0;
const patchAssets = async directory => {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await patchAssets(target);
      continue;
    }
    if (!/\.(js|html|json|css)$/i.test(entry.name)) continue;
    const source = await fs.readFile(target, "utf8");
    const count = source.split(productionUrl).length - 1;
    if (count) {
      replacements += count;
      await fs.writeFile(target, source.split(productionUrl).join(workerUrl));
    }
  }
};
await patchAssets(publicRoot);

for (const relative of ["runtime-config.js", "cloud-bootstrap.js"]) {
  const target = path.join(publicRoot, relative);
  const source = await fs.readFile(target, "utf8");
  if (source.includes(productionUrl) || !source.includes(workerUrl)) throw new Error(relative + " was not isolated from the Production Worker.");
}


const devPermissionsPath = path.join(publicRoot, "runtime", "core-permissions-engine.js");
let devPermissions = await fs.readFile(devPermissionsPath, "utf8");
const permissionMarker = "toolId === 'TOOL-019'";
if ((devPermissions.match(/toolId === 'TOOL-019'/g) || []).length < 3) throw new Error("Unexpected DEV permissions engine structure.");
devPermissions = devPermissions.replaceAll(permissionMarker, "(toolId === 'TOOL-019' || toolId === 'TOOL-023' || toolId === 'TOOL-024' || toolId === 'TOOL-025')");
await fs.writeFile(devPermissionsPath, devPermissions);
const devSettingsPath = path.join(publicRoot, "runtime", "core-settings-engine.js");
let devSettings = await fs.readFile(devSettingsPath, "utf8");
devSettings = devSettings.replace("return ['TOOL-019', 'TOOL-025'].includes(toolId) ? 'ENABLED' : 'DISABLED';", "return ['TOOL-019', 'TOOL-023', 'TOOL-024', 'TOOL-025'].includes(toolId) ? 'ENABLED' : 'DISABLED';").replace("return toolId === 'TOOL-019' ? 'ENABLED' : 'DISABLED';", "return ['TOOL-019', 'TOOL-023', 'TOOL-024', 'TOOL-025'].includes(toolId) ? 'ENABLED' : 'DISABLED';");
if (!devSettings.includes("['TOOL-019', 'TOOL-023', 'TOOL-024', 'TOOL-025'].includes(toolId)")) throw new Error("DEV Approval default-enabled state was not configured.");
await fs.writeFile(devSettingsPath, devSettings);
const devDashboardPath = path.join(publicRoot, "runtime", "dashboard-ui.js");
let devDashboard = await fs.readFile(devDashboardPath, "utf8");
devDashboard = devDashboard.replaceAll("(tool.id === 'TOOL-019' ? 'ENABLED' : 'DISABLED')", "(['TOOL-019', 'TOOL-023', 'TOOL-024', 'TOOL-025'].includes(tool.id) ? 'ENABLED' : 'DISABLED')");
await fs.writeFile(devDashboardPath, devDashboard);

const runtimeConfigPath = path.join(publicRoot, "runtime-config.js");
let runtimeConfig = await fs.readFile(runtimeConfigPath, "utf8");
if (!runtimeConfig.includes("VERSION: 1")) throw new Error("Could not mark the DEV runtime configuration.");
runtimeConfig = runtimeConfig.replace("VERSION: 1", "ENVIRONMENT: 'DEVELOPMENT',\n        VERSION: 1");
await fs.writeFile(runtimeConfigPath, runtimeConfig);

const banner = '<div id="yodawy-dev-mode-banner" data-yd-screenshot-exclude="true" title="YODAWY DEVELOPMENT" aria-label="YODAWY DEVELOPMENT" style="position:fixed;z-index:2147483647;top:8px;left:50%;transform:translateX(-50%);box-sizing:border-box;padding:7px 13px;border:1px solid #f59e0b;border-radius:999px;background:#78350f;color:#fff;font:700 11px/1.2 Arial,sans-serif;letter-spacing:.3px;white-space:nowrap;box-shadow:0 3px 12px #0005;pointer-events:none">YODAWY DEVELOPMENT</div>';
const indexPath = path.join(publicRoot, "index.html");
let html = await fs.readFile(indexPath, "utf8");
if (!html.includes("yodawy-dev-mode-banner")) {
  if (!/<body\b[^>]*>/i.test(html)) throw new Error("Could not inject the DEV environment indicator into index.html.");
  html = html.replace(/<body\b[^>]*>/i, match => match + banner);
}
await fs.writeFile(indexPath, html);

const bootstrapPath = path.join(publicRoot, "cloud-bootstrap.js");
let bootstrap = await fs.readFile(bootstrapPath, "utf8");
const pageBanner = '(()=>{try{const d=PAGE?.document;if(!d?.body||d.getElementById("yodawy-dev-mode-banner"))return;const e=d.createElement("div");e.id="yodawy-dev-mode-banner";e.setAttribute("data-yd-screenshot-exclude","true");e.title="YODAWY DEVELOPMENT";e.setAttribute("aria-label","YODAWY DEVELOPMENT");e.textContent="YODAWY DEVELOPMENT";e.style.cssText="position:fixed;z-index:2147483647;top:8px;left:50%;transform:translateX(-50%);box-sizing:border-box;padding:7px 13px;border:1px solid #f59e0b;border-radius:999px;background:#78350f;color:#fff;font:700 11px/1.2 Arial,sans-serif;letter-spacing:.3px;white-space:nowrap;box-shadow:0 3px 12px #0005;pointer-events:none";d.body.append(e)}catch{}})();\n';
await fs.writeFile(bootstrapPath, pageBanner + bootstrap);

const loaderSource = await fs.readFile(path.join(cloudflareRoot, "tampermonkey-loader.js"), "utf8");
let devLoader = loaderSource
  .replace(/\/\/ @name\s+YODAWY CLOUD LOADER/, "// @name         YODAWY DEVELOPMENT CLOUD LOADER")
  .replace(/\/\/ @connect\s+yodawy-dashboard\.m-saleh-yodawy\.workers\.dev/, "// @connect      " + parsedWorkerUrl.hostname)
  .replace("k='__YD_CLOUD_LOADER__',d='__YD_DEV_CLOUD_LOADER__'", "k='__YD_DEV_CLOUD_LOADER__',d='__YD_CLOUD_LOADER__'")
  .split(productionUrl).join(workerUrl);
devLoader = devLoader.replace(
  "(p,{get:GM_getValue,set:GM_setValue,remove:GM_deleteValue})",
  "(p,{shared:true,get:(key,fallback)=>GM_getValue('yd-dev:'+key,fallback),set:(key,value)=>GM_setValue('yd-dev:'+key,value),remove:key=>GM_deleteValue('yd-dev:'+key),request:get})"
);
devLoader = devLoader.replace(
  "// @match        https://portal.yodawy.com/*",
  [
    "// @match        https://portal.yodawy.com/*",
    "// @match        https://mini-screens.yodawy.com/approval-task-view/*",
    "// @match        https://nicedeer.net/*",
    "// @match        https://pulse-egp.nextcarehealth.com/*",
    "// @match        https://192.168.192.232/QCC/QCC.php*"
  ].join("\n")
);
const loaderFailureMarker = "catch{delete p[k];delete p[d]}})();";
const loaderFailureHandler = 'catch(e){delete p[k];delete p[d];try{const d=p.document;if(d?.body){let n=d.getElementById("yd-dev-loader-error");if(!n){n=d.createElement("div");n.id="yd-dev-loader-error";n.setAttribute("data-yd-screenshot-exclude","true");n.style.cssText="position:fixed;z-index:2147483646;top:34px;right:12px;max-width:min(460px,calc(100% - 24px));padding:10px 13px;border-left:4px solid #dc4343;border-radius:8px;background:#20242c;color:#fff;font:12px/1.5 Arial,sans-serif;box-shadow:0 4px 16px #0003";d.body.append(n)}n.textContent="YODAWY DEV LOADER FAILED: "+String(e?.message||e||"Unknown error")}}catch{}})();';
if (!devLoader.includes(loaderFailureMarker)) throw new Error("Could not install the DEV Loader failure diagnostic.");
devLoader = devLoader.replace(loaderFailureMarker, loaderFailureHandler);
if (!loaderSource.includes('// @grant        GM_xmlhttpRequest') || !loaderSource.includes('GM_xmlhttpRequest({') || !loaderSource.includes('// @connect      yodawy-dashboard.m-saleh-yodawy.workers.dev')) throw new Error('The existing Tampermonkey Loader must retain its current GM_xmlhttpRequest grant and Worker connection permission.');
const expectedDevLoaderMatches = [
  "https://odoo.yodawy.com/*",
  "https://portal.yodawy.com/*",
  "https://mini-screens.yodawy.com/approval-task-view/*",
  "https://nicedeer.net/*",
  "https://pulse-egp.nextcarehealth.com/*",
  "https://192.168.192.232/QCC/QCC.php*"
];
const actualDevLoaderMatches = devLoader.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
if (JSON.stringify(actualDevLoaderMatches) !== JSON.stringify(expectedDevLoaderMatches)) throw new Error("DEV Loader site match metadata must be six separate, exact @match lines.");
const devLoaderIssues = [
  ...(devLoader.includes(productionUrl) ? ["Production Worker URL remains"] : []),
  ...(!devLoader.includes(workerUrl) ? ["DEV Worker URL is missing"] : []),
  ...(!devLoader.includes("k='__YD_DEV_CLOUD_LOADER__',d='__YD_CLOUD_LOADER__'") || !devLoader.includes("p[k]||p[d]") ? ["DEV and Production Loader mutual exclusion is missing"] : []),
  ...(!devLoader.includes("yd-dev:'+key") ? ["DEV Tampermonkey storage namespace is missing"] : []),
  ...(!devLoader.includes("// @match        https://odoo.yodawy.com/*") ? ["Odoo match is missing"] : []),
  ...(!devLoader.includes("// @match        https://portal.yodawy.com/*") ? ["Portal match is missing"] : []),
  ...(!devLoader.includes("// @match        https://mini-screens.yodawy.com/approval-task-view/*") ? ["Mini Screens Approval match is missing"] : []),
  ...(!devLoader.includes("// @match        https://nicedeer.net/*") ? ["NiceDeer match is missing"] : []),
  ...(!devLoader.includes("// @match        https://pulse-egp.nextcarehealth.com/*") ? ["NextCare PULSE match is missing"] : []),
  ...(!devLoader.includes("// @match        https://192.168.192.232/QCC/QCC.php*") ? ["CTOPIA QCC match is missing"] : []),
  ...(devLoader.includes("// @match        *://*/*") ? ["Wildcard match remains"] : []),
  ...(!devLoader.includes("YODAWY DEV LOADER FAILED:") ? ["DEV Loader failure diagnostics are missing"] : []),
];
if (devLoaderIssues.length) throw new Error("Failed to isolate DEV Tampermonkey Loader: " + devLoaderIssues.join(", "));
await fs.writeFile(path.join(publicRoot, "yodawy-dev-loader.user.js"), devLoader);

const verifyIsolation = async directory => {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await verifyIsolation(target);
      continue;
    }
    if (!/\.(js|html|json|css)$/i.test(entry.name)) continue;
    const content = await fs.readFile(target, "utf8");
    if (content.includes(productionUrl) || content.includes(productionDatabaseId)) {
      throw new Error("Isolation violation: Production reference found in " + path.relative(publicRoot, target));
    }
  }
};
await verifyIsolation(publicRoot);

const template = await fs.readFile(path.join(cloudflareRoot, "wrangler.development.template.jsonc"), "utf8");
if (!template.includes("__DEV_D1_DATABASE_ID__")) throw new Error("Development Wrangler template is missing the D1 placeholder.");
const generatedConfig = template.replace("__DEV_D1_DATABASE_ID__", databaseId);
await fs.writeFile(path.join(cloudflareRoot, "wrangler.development.generated.jsonc"), generatedConfig);

process.stdout.write("Prepared isolated DEV Worker assets and configuration.\n");
process.stdout.write("Worker: " + workerUrl + "\n");
process.stdout.write("DEV D1: yodawy-dashboard-dev (" + databaseId + ")\n");
process.stdout.write("Allowed sites: https://odoo.yodawy.com, https://portal.yodawy.com\n");
process.stdout.write("Production URL rewrites: " + replacements + "\n");
process.stdout.write("DEV userscript: " + workerUrl + "/yodawy-dev-loader.user.js\n");
