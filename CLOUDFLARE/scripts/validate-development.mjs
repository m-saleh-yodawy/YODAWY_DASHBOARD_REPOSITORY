import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cloudflareRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(cloudflareRoot, "..");
const manifestPath = path.join(repoRoot, "TOOLS", "manifest.json");
const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
const toolsRoot = path.join(repoRoot, "TOOLS");
const activeTools = manifest.tools.filter(tool => tool.enabled !== false);
const failures = [];
const checkFile = file => {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) failures.push(path.relative(repoRoot, file) + ": " + (result.stderr || result.stdout || "JavaScript syntax check failed").trim());
};
const metadata = (source, tag) => {
  const line = source.split(/\r?\n/).map(item => item.trim()).find(item => item.startsWith("// @" + tag + " "));
  return line ? line.slice(("// @" + tag).length).trim() : "";
};

if (!activeTools.length) failures.push("No enabled tools found in TOOLS/manifest.json.");

for (const tool of activeTools) {
  const file = path.join(toolsRoot, tool.file);
  try {
    const source = await fs.readFile(file, "utf8");
    const matches = source.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
    if (metadata(source, "name") !== tool.name) failures.push(tool.id + ": @name does not match the manifest.");
    if (metadata(source, "version") !== "1") failures.push(tool.id + ": @version must be 1.");
    if (metadata(source, "author") !== "Mohamed Saleh") failures.push(tool.id + ": @author must be Mohamed Saleh.");
    if (!matches.length || JSON.stringify(matches) !== JSON.stringify(tool.matches || [])) failures.push(tool.id + ": manifest match patterns do not match @match metadata.");
    if (!source.includes(tool.id) || !source.includes("TOOL_ID")) failures.push(tool.id + ": tool identity is missing.");
    if (!source.includes("registry[TOOL_ID]")) failures.push(tool.id + ": tool registry registration is missing.");
    if (!source.includes("destroy(") && !source.includes("destroy:")) failures.push(tool.id + ": destroy lifecycle is missing.");
    checkFile(file);
  } catch {
    failures.push(tool.id + ": source file is missing: " + tool.file);
  }
}

for (const relative of [
  "CORE/tools-manager.js",
  "CORE/module-loader.js",
  "CLOUDFLARE/public/runtime/core-tools-manager.js",
  "CLOUDFLARE/public/runtime/tool-icons-engine.js",
  "CLOUDFLARE/public/runtime/core-module-loader.js",
  "CLOUDFLARE/public/runtime/dashboard-ui.js",
  "CLOUDFLARE/src/index.js"
]) {
  checkFile(path.join(repoRoot, relative));
}

for (const relative of ["CLOUDFLARE/migrations", "CLOUDFLARE/public", "CLOUDFLARE/src"]) {
  try {
    await fs.access(path.join(repoRoot, relative));
  } catch {
    failures.push("Required project path is missing: " + relative);
  }
}

const toolIconEnginePath = path.join(cloudflareRoot, "public", "runtime", "tool-icons-engine.js");
const toolIconEngine = await fs.readFile(toolIconEnginePath, "utf8").catch(() => "");
if (!toolIconEngine.includes("const getToolById = toolId =>") || !toolIconEngine.includes("YODAWY_TOOL_ICONS")) failures.push("Shared SVG tool icon engine is missing or invalid.");
for (const relative of ["public/cloud-bootstrap.js", "public/bookmark-bootstrap.js"]) {
  const source = await fs.readFile(path.join(cloudflareRoot, relative), "utf8").catch(() => "");
  if (!source.includes("'tool-icons-engine.js'")) failures.push(relative + ": shared tool icon engine is not loaded.");
}
const dashboardSource = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "dashboard-ui.js"), "utf8");
const toolsManagerSource = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "core-tools-manager.js"), "utf8");
if (!dashboardSource.includes("renderMarkupById?.(tool?.id)")) failures.push("Dashboard UI does not use the shared SVG tool icon engine.");
if (!toolsManagerSource.includes("renderIconById(entry.toolId, 14)")) failures.push("Odoo tools menu does not use the shared tool icon engine.");
for (const tool of activeTools) {
  const icon = String(tool.icon || "").split(/\s+/).find(value => value.startsWith("fa-") && !["fa-solid", "fa-regular", "fa-brands"].includes(value));
  const nativeIcon = icon === "fa-cubes" || icon === "fa-cart-shopping";
  if (!icon || (!nativeIcon && !toolIconEngine.includes("'" + icon + "':"))) failures.push(tool.id + ": shared icon mapping is missing.");
}

const iconEnginePath = path.join(cloudflareRoot, "public", "runtime", "tool-icons-engine.js");
const iconEngine = await fs.readFile(iconEnginePath, "utf8").catch(() => "");
if (!iconEngine.includes("getIconClassById") || !iconEngine.includes("renderSvgById") || !iconEngine.includes("renderMarkupById")) failures.push("Shared tool icon engine is missing required manifest-based renderers.");
for (const [toolId, file, marker] of [
  ["TOOL-008", "no-items-automation.js", "renderSvgById(TOOL_ID"],
  ["TOOL-012", "ordered-by-warehouse.js", "renderIconById(TOOL_ID"],
  ["TOOL-014", "stock-checker.js", "renderIconById(TOOL_ID"],
  ["TOOL-018", "split-prescription.js", "renderSvgById(TOOL_ID"],
  ["TOOL-019", "screenshot.js", "renderSvgById(TOOL_ID"],
  ["TOOL-020", "create-chronic-om.js", "getIconClassById(TOOL_ID"]
]) {
  const source = await fs.readFile(path.join(toolsRoot, file), "utf8").catch(() => "");
  if (!source.includes(marker)) failures.push(toolId + ": tool icon is not sourced from the shared manifest renderer.");
}
const workerSource = await fs.readFile(path.join(cloudflareRoot, "src", "index.js"), "utf8");
if (workerSource.includes("TOOL_ICON_FALLBACKS")) failures.push("Worker contains a duplicate tool icon map.");
if (!workerSource.includes('env.YODAWY_ENVIRONMENT === "DEVELOPMENT" ? ["https://mini-screens.yodawy.com", "https://nicedeer.net"] : []')) failures.push("MiniScreens and NiceDeer CORS must be enabled only for the DEVELOPMENT Worker.");

const splitSource = await fs.readFile(path.join(toolsRoot, "split-prescription.js"), "utf8");
const stockSource = await fs.readFile(path.join(toolsRoot, "stock-checker.js"), "utf8");
const screenshotSource = await fs.readFile(path.join(toolsRoot, "screenshot.js"), "utf8");
if (!splitSource.includes("yd-tool-icon-host") || !splitSource.includes("#ydDirectSplitButton > .yd-tool-icon-host > svg.yd-tool-icon-svg")) failures.push("Split Prescription SVG icon positioning is missing.");
if (!stockSource.includes(".yd-stock-icon-host") || !stockSource.includes("#ms-stock-hzb-systray-button>.yd-stock-icon-host>i.fa-solid")) failures.push("Stock Checker Font Awesome icon positioning is missing.");
for (const [file, content] of [["tool-icons-engine.js", iconEngine], ["screenshot.js", screenshotSource]]) {
  if (/aria-hidden\\s*=\\s*["']true["']/i.test(content)) failures.push(file + ": aria-hidden=true is not allowed on icons.");
}

const odooSystrayIconEngine = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "tool-icons-engine.js"), "utf8");
if (!odooSystrayIconEngine.includes("const applyOdooSystrayStyle = item =>") || !odooSystrayIconEngine.includes("fontFamily:") || !odooSystrayIconEngine.includes("i.fa-solid.fa-cubes, i.fa-solid.fa-cart-shopping")) failures.push("Shared Odoo systray icon styling is missing.");
const toolsManager = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "core-tools-manager.js"), "utf8");
if (!toolsManager.includes("float: left !important;") || !toolsManager.includes("min-width: 34px !important;") || !toolsManager.includes("font-size: 14px !important;")) failures.push("Tools menu trigger does not match Odoo systray dimensions.");

const stockIcon = manifest.tools.find(tool => tool.id === "TOOL-014")?.icon;
const orderedIcon = manifest.tools.find(tool => tool.id === "TOOL-012")?.icon;
if (stockIcon !== "fa-solid fa-cubes") failures.push("Stock Checker must use fa-solid fa-cubes.");
if (orderedIcon !== "fa-solid fa-cart-shopping") failures.push("Ordered By Warehouse must use fa-solid fa-cart-shopping.");
if (!toolIconEngine.includes("const renderIconById =") || !toolIconEngine.includes("iconClass === 'fa-solid fa-cubes'") || !toolIconEngine.includes("iconClass === 'fa-solid fa-cart-shopping'")) failures.push("Stock and Ordered By Warehouse native Font Awesome renderer is missing.");
const stockToolSource = await fs.readFile(path.join(toolsRoot, "stock-checker.js"), "utf8");
const orderedToolSource = await fs.readFile(path.join(toolsRoot, "ordered-by-warehouse.js"), "utf8");
if (!stockToolSource.includes("renderIconById(TOOL_ID)") || !orderedToolSource.includes("renderIconById(TOOL_ID)")) failures.push("Stock and Ordered By Warehouse must use native Font Awesome icons.");
if (toolIconEngine.includes("'fa-cubes':") || toolIconEngine.includes("'fa-cart-shopping':")) failures.push("Stock and Ordered By Warehouse must not be rendered as SVG.");

const developmentPreparation = await fs.readFile(path.join(cloudflareRoot, "scripts", "prepare-development.mjs"), "utf8");
if (!developmentPreparation.includes('const devAllowedOrigins = [parsedWorkerUrl.origin, "https://mini-screens.yodawy.com", "https://nicedeer.net"]')) failures.push("DEV CORS allowlist must include both MiniScreens and NiceDeer.");
const developmentWorkflow = await fs.readFile(path.join(repoRoot, ".github", "workflows", "deploy-cloudflare-development.yml"), "utf8");
if (!developmentWorkflow.includes("preflight_headers") || !developmentWorkflow.includes("runtime/fa-icons.css") || !developmentWorkflow.includes("access-control-allow-origin: https://mini-screens.yodawy.com") || !developmentWorkflow.includes("access-control-allow-origin: *")) failures.push("DEV deployment must verify MiniScreens API preflight and anonymous runtime stylesheet CORS.");
const approvalTools = manifest.tools.filter(tool => ["TOOL-021", "TOOL-022"].includes(tool.id));
if (approvalTools.length !== 2 || approvalTools.some(tool => tool.category !== "APPROVAL TOOLS")) failures.push("NiceDeer tools must be registered under APPROVAL TOOLS.");
if (!dashboardSource.includes("yd-tool-category-section") || !dashboardSource.includes("tool.category")) failures.push("Dashboard Tools view does not render categories.");
const directApprovalSource = await fs.readFile(path.join(toolsRoot, "nicedeer-direct-approval.js"), "utf8");
const receiptBridgeSource = await fs.readFile(path.join(toolsRoot, "nicedeer-receipt-bridge.js"), "utf8");
const loaderSource = await fs.readFile(path.join(cloudflareRoot, "tampermonkey-loader.js"), "utf8");
const cloudBootstrapSource = await fs.readFile(path.join(cloudflareRoot, "public", "cloud-bootstrap.js"), "utf8");
const bookmarkBootstrapSource = await fs.readFile(path.join(cloudflareRoot, "public", "bookmark-bootstrap.js"), "utf8");
if (!directApprovalSource.includes("YODAWY_SHARED_STORE") || /\bGM_/.test(directApprovalSource)) failures.push("NiceDeer Direct Approval must use the shared Tampermonkey storage bridge.");
if (!receiptBridgeSource.includes("YODAWY_SHARED_STORE") || /\bGM_/.test(receiptBridgeSource)) failures.push("NiceDeer Receipt Bridge must use the shared Tampermonkey storage bridge.");
if (!loaderSource.includes("// @grant        GM_getValue") || !loaderSource.includes("// @grant        GM_setValue") || !loaderSource.includes("// @grant        GM_deleteValue") || !loaderSource.includes("get:GM_getValue") || !loaderSource.includes("set:GM_setValue") || !loaderSource.includes("remove:GM_deleteValue")) failures.push("Legacy-compatible Tampermonkey Loader storage contract is incomplete.");
if (!cloudBootstrapSource.includes("YODAWY_SHARED_STORE") || !cloudBootstrapSource.includes("yd_shared_store_keys_v1") || !cloudBootstrapSource.includes("typeof STORE.list === 'function'") || !cloudBootstrapSource.includes("YD_SHARED_POLL_")) failures.push("Cloud Bootstrap does not provide the legacy shared storage list and polling fallbacks.");
if (!cloudBootstrapSource.includes("YD_CLOUD_BOOTSTRAP_STATUS__") || !cloudBootstrapSource.includes("YODAWY DASHBOARD FAILED TO START")) failures.push("Cloud Bootstrap startup diagnostics are missing.");
if (!cloudBootstrapSource.includes("PAGE.fetch(API + '/system-messages.json'") || !cloudBootstrapSource.includes("response = await PAGE.fetch(API + path")) failures.push("Cloud Bootstrap API requests must use the MiniScreens page fetch context.");
if (!bookmarkBootstrapSource.includes("PAGE.fetch(API + '/system-messages.json'") || !bookmarkBootstrapSource.includes("response = await PAGE.fetch(API + path")) failures.push("Bookmark Bootstrap API requests must use the host page fetch context.");
if (!toolIconEngine.includes("'fa-user-check':") || !toolIconEngine.includes("'fa-file-pdf':")) failures.push("NiceDeer approval tool icons are missing.");
if (!developmentPreparation.includes('const devAllowedOrigins = [parsedWorkerUrl.origin, "https://mini-screens.yodawy.com", "https://nicedeer.net"]')) failures.push("DEV CORS allowlist must include both MiniScreens and NiceDeer.");
if (!developmentPreparation.includes("https://nicedeer.net/*") || !developmentPreparation.includes("nicedeer.net")) failures.push("DEV Loader and isolated site-access build must include NiceDeer.");
const productionSiteAccess = JSON.parse(await fs.readFile(path.join(cloudflareRoot, "public", "site-access.json"), "utf8"));
if (productionSiteAccess.sites.some(site => site.host === "nicedeer.net")) failures.push("Production site-access.json must not enable NiceDeer.");
if (!workerSource.includes('"https://mini-screens.yodawy.com", "https://nicedeer.net"')) failures.push("Worker CORS must include NiceDeer only under DEVELOPMENT.");
if (!workerSource.includes("addDevelopmentSites")) failures.push("DEV NiceDeer site access must be enforced by the Worker even when D1 site settings already exist.");
const categoryMigration = await fs.readFile(path.join(cloudflareRoot, "migrations", "0026_tool_categories.sql"), "utf8");
if (!categoryMigration.includes("ALTER TABLE tools ADD COLUMN category") || !categoryMigration.includes("APPROVAL TOOLS")) failures.push("Tool category migration is missing or invalid.");
if (!developmentWorkflow.includes("access-control-allow-origin: https://nicedeer.net") || !developmentWorkflow.includes("nicedeer.net/*")) failures.push("DEV deployment must verify NiceDeer CORS and Loader access.");

const insuranceMigration = await fs.readFile(path.join(cloudflareRoot, "migrations", "0027_insurance_passwords.sql"), "utf8").catch(() => "");
if (!insuranceMigration.includes("CREATE TABLE insurance_password_defaults") || !insuranceMigration.includes("CREATE TABLE insurance_password_overrides")) failures.push("Insurance password migration is missing required credential tables.");
if (!workerSource.includes("INSURANCE_PASSWORD_PROVIDERS") || !workerSource.includes("encryptInsurancePassword") || !workerSource.includes("decryptInsurancePassword") || !workerSource.includes("UPDATE_INSURANCE_CREDENTIALS_ALL")) failures.push("Insurance credential API or encrypted shared-default workflow is missing.");
if (!workerSource.includes('"insurance_password_defaults"') || !workerSource.includes('"insurance_password_overrides"')) failures.push("DEV readiness check does not include insurance credential tables.");
const dashboardUIForPasswords = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "dashboard-ui.js"), "utf8");
const dashboardApiForPasswords = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "cloud-api-engine.js"), "utf8");
if (!dashboardUIForPasswords.includes("PASSWORDS") || !dashboardUIForPasswords.includes("renderPasswords") || !dashboardUIForPasswords.includes("apply-all-insurance-passwords") || !dashboardUIForPasswords.includes("data-password-accordion")) failures.push("PASSWORDS dashboard tab or its personal/shared credential controls are missing.");
if (!dashboardApiForPasswords.includes("getInsurancePasswords") || !dashboardApiForPasswords.includes("saveInsurancePassword") || !dashboardApiForPasswords.includes("resetInsurancePasswordToShared")) failures.push("Cloud API engine is missing insurance credential methods.");
if (!directApprovalSource.includes("getInsurancePasswords") || !directApprovalSource.includes("loginWithStoredCredentials") || !directApprovalSource.includes("pending.credentials?.password") || !directApprovalSource.includes("stage: 'logging-in'")) failures.push("NiceDeer Direct Approval must retrieve and use stored NICE DEER credentials for automatic login.");
if (!directApprovalSource.includes("https://nicedeer.net/Account/SwitchDomain*")) failures.push("NiceDeer Direct Approval must match the session switch route.");
if (!cloudBootstrapSource.includes("PAGE.location.hostname.toLowerCase() === 'nicedeer.net'") || !cloudBootstrapSource.includes("loadInsuranceTool('nicedeer-direct-approval.js')") || !cloudBootstrapSource.includes("return;")) failures.push("NiceDeer must load insurance tools without starting Dashboard authentication.");
if (!dashboardUIForPasswords.includes("position:fixed;top:8px;right:12px") || !dashboardUIForPasswords.includes("rect.top < 140")) failures.push("MiniScreens Dashboard launcher fallback positioning is missing.");
if (!developmentPreparation.includes("YODAWY DEV LOADER FAILED:") || !developmentPreparation.includes("loaderFailureHandler")) failures.push("DEV Loader failure diagnostics are missing.");
if (failures.length) {
  process.stderr.write(failures.map(item => "ERROR: " + item).join("\n") + "\n");
  process.exit(1);
}

process.stdout.write("Validated " + activeTools.length + " active tools, shared SVG icons, and core Cloudflare runtime modules.\n");
