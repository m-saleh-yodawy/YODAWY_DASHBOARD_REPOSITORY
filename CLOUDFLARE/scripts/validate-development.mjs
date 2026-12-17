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
  "CLOUDFLARE/public/runtime/core-settings-engine.js",
  "CLOUDFLARE/public/runtime/tool-icons-engine.js",
  "CLOUDFLARE/public/runtime/core-module-loader.js",
  "CLOUDFLARE/public/runtime/dashboard-ui.js",
  "CLOUDFLARE/src/index.js"
]) {
  checkFile(path.join(repoRoot, relative));
}

const settingsEnginePath = path.join(cloudflareRoot, "public", "runtime", "core-settings-engine.js");
const settingsEngineSource = await fs.readFile(settingsEnginePath, "utf8");
const dashboardSourceForSettings = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "dashboard-ui.js"), "utf8");
const noItemsSource = await fs.readFile(path.join(toolsRoot, "no-items-automation.js"), "utf8");
if (!settingsEngineSource.includes("const enqueueMutation") || !settingsEngineSource.includes("const mergeSettings") || !settingsEngineSource.includes("const resolveUserToolState")) failures.push("Personal settings engine is missing serialized updates or shared User Enabled state resolution.");
if (!dashboardSourceForSettings.includes("resolveUserToolState?.(context.userSettings, userId, tool.id)")) failures.push("User Permissions does not use the same default-state resolver as the personal settings engine.");
if (!dashboardSourceForSettings.includes("userToolSettings[tool.id]") || !dashboardSourceForSettings.includes("['TOOL-019', 'TOOL-025'].includes(tool.id) ? 'ENABLED' : 'DISABLED'")) failures.push("User Permissions does not preserve User Enabled state during live UI updates or legacy engine sessions.");
if (!settingsEngineSource.includes("['TOOL-019', 'TOOL-025'].includes(toolId)")) failures.push("Qtopia Call must default to enabled in the Development personal settings engine.");
if (!dashboardSourceForSettings.includes("['TOOL-019', 'TOOL-025'].includes(tool.id)")) failures.push("Qtopia Call must default to enabled in the Development dashboard permissions view.");
if (!dashboardSourceForSettings.includes("await context.api.refresh();")) failures.push("SUPER ADMIN User Enabled status is not refreshed after personal tool updates.");
const noItemsRun = noItemsSource.match(/const run=async\(\)=>\{([\s\S]*?)\n\};\n\nconst registry=/)?.[1] || "";
if (!noItemsRun.includes("catch(error)") || !noItemsRun.includes("finally{") || !noItemsRun.includes("if(!state.destroyed)finish();")) failures.push("No Items Automation does not guarantee cleanup of its running state after errors.");
const legacyPath = path.join(repoRoot, "LEGACY", "portal-tool-old.js");
try {
  const legacySource = await fs.readFile(legacyPath, "utf8");
  const legacyLines = legacySource.split(/\r?\n/).map(line => line.trim());
  const legacyMetadata = tag => {
    const line = legacyLines.find(item => item.startsWith("// @" + tag + " "));
    return line ? line.slice(("// @" + tag).length).trim() : "";
  };
  const legacyMatches = legacyLines.filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
  const expectedLegacyMatches = ["https://odoo.yodawy.com/*", "https://portal.yodawy.com/*"];
  if (legacyMetadata("name") !== "PORTAL TOOL OLD" || legacyMetadata("version") !== "1" || legacyMetadata("author") !== "Mohamed Saleh") failures.push("TOOL-017 metadata does not match its lifecycle contract.");
  if (JSON.stringify(legacyMatches) !== JSON.stringify(expectedLegacyMatches)) failures.push("TOOL-017 must match Odoo and Portal only.");
  if (!legacySource.includes("TOOL-017") || !legacySource.includes("registry[TOOL_ID]") || !/destroy\s*\(/.test(legacySource) && !/destroy\s*:/.test(legacySource)) failures.push("TOOL-017 identity, registry, or destroy lifecycle is missing.");
  checkFile(legacyPath);
} catch {
  failures.push("TOOL-017 source file is missing.");
}
const settingsTestPath = path.join(cloudflareRoot, "scripts", "test-user-settings.mjs");
checkFile(settingsTestPath);
const settingsTest = spawnSync(process.execPath, [settingsTestPath], { encoding: "utf8" });
if (settingsTest.status !== 0) failures.push("USER ENABLED settings regression tests failed: " + (settingsTest.stderr || settingsTest.stdout || "Unknown test failure").trim());

const stockTestPath = path.join(cloudflareRoot, "scripts", "test-stock-checker.mjs");
checkFile(stockTestPath);
const stockTest = spawnSync(process.execPath, [stockTestPath], { encoding: "utf8" });
if (stockTest.status !== 0) failures.push("Stock regression tests failed: " + (stockTest.stderr || stockTest.stdout || "Unknown test failure").trim());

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

const splitSource = await fs.readFile(path.join(toolsRoot, "split-prescription.js"), "utf8");
const stockSource = await fs.readFile(path.join(toolsRoot, "stock-checker.js"), "utf8");
const screenshotSource = await fs.readFile(path.join(toolsRoot, "screenshot.js"), "utf8");
if (!splitSource.includes("yd-tool-icon-host") || !splitSource.includes("#ydDirectSplitButton > .yd-tool-icon-host > svg.yd-tool-icon-svg")) failures.push("Split Prescription SVG icon positioning is missing.");
if (!stockSource.includes(".yd-stock-icon-host") || !stockSource.includes("#ms-stock-hzb-systray-button>.yd-stock-icon-host>svg")) failures.push("Stock systray icon positioning is missing.");
for (const [file, content] of [["tool-icons-engine.js", iconEngine], ["screenshot.js", screenshotSource]]) {
  if (/aria-hidden\\s*=\\s*["']true["']/i.test(content)) failures.push(file + ": aria-hidden=true is not allowed on icons.");
}

const odooSystrayIconEngine = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "tool-icons-engine.js"), "utf8");
if (!odooSystrayIconEngine.includes("const applyOdooSystrayStyle = item =>") || !odooSystrayIconEngine.includes("querySelector('svg.yd-tool-icon-svg')")) failures.push("Shared Odoo systray icon styling is missing.");
const toolsManager = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "core-tools-manager.js"), "utf8");
// Material Symbols draw inside a 20/24 em box, so 18px matches the visual size of the 14px Odoo systray icons.
if (!toolsManager.includes("float: left !important;") || !toolsManager.includes("min-width: 34px !important;") || !toolsManager.includes("font-size: 18px !important;")) failures.push("Tools menu trigger does not match Odoo systray dimensions.");
if (!screenshotSource.includes("No items need to check") || !screenshotSource.includes("button.className=ok.className") || !screenshotSource.includes("handleClick({},button)") || screenshotSource.includes("handleClick({destroyTools:true},button)")) failures.push("Modal Screenshot must use the unified safe capture flow and exclude its own button.");
if (!noItemsSource.includes("requesterToolId:TOOL_ID") || !noItemsSource.includes("coordinator.capture") || !noItemsSource.includes("stopRequested")) failures.push("No Items Automation must use the shared screenshot coordinator and support safe stop requests.");
if (!toolsManager.includes("LEGACY_EXCLUDE_ATTR") || !toolsManager.includes("data-yd-screenshot-exclude") || !toolsManager.includes("pendingStops") || !toolsManager.includes("if (!await destroyTool(toolId)) return false;") || !toolsManager.includes("destroyAll: stopAll") || !toolsManager.includes("rebuildAll")) failures.push("Tools Manager must unify screenshot exclusion markers and expose reliable Destroy/Rebuild lifecycle operations.");
const quotationListGate = toolsManager.match(/QUOTATION_STATION_LIST_TOOL_IDS = new Set\(\[([^\]]*)\]\)/)?.[1] || "";
const quotationFormGate = toolsManager.match(/QUOTATION_STATION_TOOL_IDS = new Set\(\[([^\]]*)\]\)/)?.[1] || "";
if (!quotationListGate.includes("'TOOL-012'") || quotationFormGate.includes("'TOOL-012'") || !toolsManager.includes("QUOTATION_STATION_LIST_TOOL_IDS.has(tool.id) && !isQuotationStationRoute()") || !/params\.get\('action'\) === '548' &&\s*params\.get\('active_id'\) === '69'/.test(toolsManager)) failures.push("Ordered By Warehouse must load only on the Quotation Station ticket routes (action 548, team 69).");
const quantityWarningSource = await fs.readFile(path.join(toolsRoot, "alternative-quantity-warning.js"), "utf8");
const orderedSourceForScreenshot = await fs.readFile(path.join(toolsRoot, "ordered-by-warehouse.js"), "utf8");
const ctopiaSourceForScreenshot = await fs.readFile(path.join(toolsRoot, "ctopia-call.js"), "utf8");
if (!quantityWarningSource.includes("screenshotBehavior:'pause-required'") || !orderedSourceForScreenshot.includes("screenshotBehavior: 'pause-required'") || !orderedSourceForScreenshot.includes("activeWorkers")) failures.push("Quantity Warning and Ordered By Warehouse must safely suspend before clean screenshot capture.");
if (!ctopiaSourceForScreenshot.includes("data-yd-screenshot-exclude") || !ctopiaSourceForScreenshot.includes("data-yd-ctopia-controls")) failures.push("CTOPIA controls must be excluded from clean screenshots without destroying active calls.");

const stockIcon = manifest.tools.find(tool => tool.id === "TOOL-014")?.icon;
const orderedIcon = manifest.tools.find(tool => tool.id === "TOOL-012")?.icon;
if (stockIcon !== "fa-solid fa-cubes") failures.push("Stock must use fa-solid fa-cubes.");
if (orderedIcon !== "fa-solid fa-cart-shopping") failures.push("Ordered By Warehouse must use fa-solid fa-cart-shopping.");
if (!toolIconEngine.includes("const renderIconById =") || !toolIconEngine.includes("const SYMBOL_PATHS") || !toolIconEngine.includes("'fa-cubes': 'inventory_2'") || !toolIconEngine.includes("'fa-cart-shopping': 'shopping_cart'")) failures.push("Tool icons must render Google Material Symbols.");
const stockToolSource = await fs.readFile(path.join(toolsRoot, "stock-checker.js"), "utf8");
const orderedToolSource = await fs.readFile(path.join(toolsRoot, "ordered-by-warehouse.js"), "utf8");
if (!orderedToolSource.includes("const FETCH_LOG_MAX_AGE_MS = 10 * 60 * 1000;") || !orderedToolSource.includes("message.message_type !== 'notification'") || !orderedToolSource.includes("id <= afterId") || !orderedToolSource.includes("authorId !== partnerId") || !orderedToolSource.includes("action.res_model === WIZARD_MODEL") || !orderedToolSource.includes("'non_selected_drugs', 'alternative_lines_ids'") || /sleep\(10000\)/.test(orderedToolSource)) failures.push("Ordered By Warehouse must read every limited item, skip any other Fetch answer without retrying, and delete only its own fresh Fetch notifications (newer than the ticket's last message, at most 10 minutes old).");
if (orderedToolSource.includes("o_data_row") || !orderedToolSource.includes("async function loadTickets(stageIds)") || !orderedToolSource.includes("const MAX_ATTEMPTS = 3;") || !orderedToolSource.includes("previous_state_id: previousStageId") || !orderedToolSource.includes("id=\"ordered-skipped\"")) failures.push("Ordered By Warehouse must take its tickets from Odoo (not the rows on screen), try a ticket at most 3 times, keep the ticket's real previous stage and count skipped tickets.");
if (!orderedToolSource.includes("return [['team_id', '=', QUOTATION_TEAM_ID], ['user_id', '=', currentUserId()]];") || !orderedToolSource.includes("const PICKABLE_STAGES = Object.freeze([") || !orderedToolSource.includes("ticket.userId !== currentUserId() || !activeStageIds.has(ticket.stageId)") || !orderedToolSource.includes("id=\"ordered-stage-all\"") || /search_read', \[\[\.\.\.myTicketsDomain\(\), \['stage_id', 'in', stages\]\]\], \{[^}]*limit:/.test(orderedToolSource)) failures.push("Ordered By Warehouse must run on My Tickets (Quotation Station, assigned to the signed-in user) in the stages picked at Start, with Select all, and read every ticket without a page limit.");
const stageIdsIn = (source, marker) => { const start = source.indexOf(marker); if (start < 0) return ""; const end = source.indexOf("]);", start); return [...source.slice(start, end).matchAll(/\[(\d+), /g)].map(match => match[1]).join(","); };
const orderedToolStageIds = stageIdsIn(orderedToolSource, "const PICKABLE_STAGES = Object.freeze([");
const dashboardPresetStageIds = stageIdsIn(dashboardSource, "const ORDERED_PRESET_STAGES = Object.freeze([");
if (!orderedToolSource.includes("const PRESET_COUNT = 3;") || !orderedToolSource.includes("const PRESET_KEY_PREFIX = 'orderedByWh.preset';") || !orderedToolSource.includes("id=\"ordered-presets\"") || !orderedToolSource.includes("window.YODAWY_SETTINGS_ENGINE") || /engine\.save\(|ordered-preset-input|data-preset-save/.test(orderedToolSource)) failures.push("The Start window of Ordered By Warehouse must only apply the three stage presets from the user's dashboard settings, never edit or save them.");
if (!dashboardSource.includes("const ORDERED_PRESET_KEY_PREFIX = 'orderedByWh.preset';") || !dashboardSource.includes("const ORDERED_PRESET_COUNT = 3;") || !dashboardSource.includes("if (id === 'TOOL-012' && context.settings?.isLoaded?.() !== false)") || !dashboardSource.includes("data-action=\"save-ordered-presets\"") || !dashboardSource.includes("const preferences = { ...(updated.preferences || {}) };")) failures.push("The dashboard must let each user edit the three Ordered By Warehouse presets in My tools and save them as string preferences, merged with the other preferences.");
if (!dashboardSource.includes("const orderedPresetTabLabel = index => 'Preset ' + (index + 1);") || !orderedToolSource.includes("const presetLabel = index => `Preset ${index + 1}`;") || /data-ordered-preset-name|preset\.name/.test(dashboardSource) || /preset\.name|data\.name/.test(orderedToolSource)) failures.push("Ordered By Warehouse presets are named Preset 1, Preset 2 and Preset 3; only their stages can be changed.");
if (!orderedToolStageIds || orderedToolStageIds !== dashboardPresetStageIds) failures.push("The dashboard preset stages must be the same stages, in the same order, as PICKABLE_STAGES in TOOLS/ordered-by-warehouse.js.");
if (!stockToolSource.includes("renderIconById(TOOL_ID)") || !orderedToolSource.includes("renderIconById(TOOL_ID)")) failures.push("Stock and Ordered By Warehouse must use native Font Awesome icons.");
if (toolIconEngine.includes("Font Awesome 6 Free")) failures.push("Tool icons must not depend on the Font Awesome font.");

const developmentPreparation = await fs.readFile(path.join(cloudflareRoot, "scripts", "prepare-development.mjs"), "utf8");
const developmentWorkflow = await fs.readFile(path.join(repoRoot, ".github", "workflows", "deploy-cloudflare-development.yml"), "utf8");
const cloudBootstrapSource = await fs.readFile(path.join(cloudflareRoot, "public", "cloud-bootstrap.js"), "utf8");
const siteAccess = JSON.parse(await fs.readFile(path.join(cloudflareRoot, "public", "site-access.json"), "utf8"));
const expectedHosts = ["odoo.yodawy.com", "portal.yodawy.com"];
const actualHosts = (siteAccess.sites || []).map(site => site.host).sort();
if (siteAccess.enabled !== true || JSON.stringify(actualHosts) !== JSON.stringify([...expectedHosts].sort()) || siteAccess.sites.some(site => site.enabled !== true || JSON.stringify(site.protocols) !== JSON.stringify(["https:"]) || JSON.stringify(site.paths) !== JSON.stringify(["/*"]))) failures.push("Canonical site access must retain only Odoo and Portal for Production.");
const approvalHosts = ["mini-screens.yodawy.com", "nicedeer.net", "pulse-egp.nextcarehealth.com"];
if (approvalHosts.some(host => !developmentPreparation.includes(host) || !workerSource.includes(host))) failures.push("Development Approval host configuration is incomplete.");
if (!developmentPreparation.includes('host: "mini-screens.yodawy.com", paths: ["/approval-task-view/*"]')) failures.push("Mini Screens must be restricted to approval-task pages.");
if (!developmentPreparation.includes('"DEVELOPMENT", "TOOLS", approvalToolFile') || !developmentPreparation.includes('"TOOL-023"')) failures.push("DEV build must register Approval in its own manifest.");
if (!developmentWorkflow.includes("https://odoo.yodawy.com") || !developmentWorkflow.includes("https://portal.yodawy.com") || !developmentWorkflow.includes("https://mini-screens.yodawy.com") || !developmentWorkflow.includes("https://nicedeer.net") || !developmentWorkflow.includes("https://pulse-egp.nextcarehealth.com") || !developmentWorkflow.includes("blocked_headers")) failures.push("DEV deployment must verify all five CORS origins.");
if (!workerSource.includes("CORE_SITE_CONFIGS") || !workerSource.includes("DEVELOPMENT_SITE_CONFIGS") || !workerSource.includes("getSiteConfigs(env)")) failures.push("Worker must keep Approval site access Development-only.");
if (["TOOL-007", "TOOL-021", "TOOL-022"].some(id => manifest.tools.find(tool => tool.id === id)?.enabled !== false)) failures.push("Retired third-party tools must remain disabled.");
for (const tool of activeTools) if ((tool.matches || []).some(match => !["https://odoo.yodawy.com/", "https://portal.yodawy.com/"].some(host => match.startsWith(host)))) failures.push(tool.id + ": canonical Production tools may only target Odoo and Portal.");

const insuranceMigration = await fs.readFile(path.join(cloudflareRoot, "migrations", "0027_insurance_passwords.sql"), "utf8").catch(() => "");
if (!insuranceMigration.includes("CREATE TABLE insurance_password_defaults") || !insuranceMigration.includes("CREATE TABLE insurance_password_overrides")) failures.push("Insurance password migration is missing required credential tables.");
if (!workerSource.includes("INSURANCE_PASSWORD_PROVIDERS") || !workerSource.includes("encryptInsurancePassword") || !workerSource.includes("decryptInsurancePassword") || !workerSource.includes("UPDATE_INSURANCE_CREDENTIALS_ALL") || !workerSource.includes("/api/dashboard/insurance-passwords/retrieve") || !workerSource.includes("RETRIEVE_INSURANCE_CREDENTIALS")) failures.push("Insurance credential API, on-demand retrieval or encrypted shared-default workflow is missing.");
const insuranceSettingsStart = workerSource.indexOf('if (path === "/api/dashboard/insurance-passwords" && request.method === "GET") {');
const insuranceSettingsEnd = workerSource.indexOf('if (path === "/api/dashboard/insurance-passwords/retrieve" && request.method === "POST") {', insuranceSettingsStart);
const insuranceSettingsSource = insuranceSettingsStart >= 0 && insuranceSettingsEnd > insuranceSettingsStart ? workerSource.slice(insuranceSettingsStart, insuranceSettingsEnd) : "";
if (!insuranceSettingsSource.includes("hasPassword: Boolean(row?.encrypted_password && row?.encryption_iv)") || insuranceSettingsSource.includes("decryptInsurancePassword")) failures.push("Sites Passwords settings must return credential metadata only, never decrypted passwords.");
if (!workerSource.includes('"insurance_password_defaults"') || !workerSource.includes('"insurance_password_overrides"')) failures.push("DEV readiness check does not include insurance credential tables.");
const dashboardUIForPasswords = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "dashboard-ui.js"), "utf8");
const dashboardApiForPasswords = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "cloud-api-engine.js"), "utf8");
if (!dashboardUIForPasswords.includes("Sites Passwords") || !dashboardUIForPasswords.includes("renderPasswords") || !dashboardUIForPasswords.includes("apply-all-insurance-passwords") || !dashboardUIForPasswords.includes("data-password-accordion") || !dashboardUIForPasswords.includes("Leave blank to keep saved password")) failures.push("Sites Passwords dashboard tab or its personal/shared credential controls are missing.");
if (!dashboardApiForPasswords.includes("getInsurancePasswords") || !dashboardApiForPasswords.includes("getInsurancePassword") || !dashboardApiForPasswords.includes("saveInsurancePassword") || !dashboardApiForPasswords.includes("resetInsurancePasswordToShared")) failures.push("Cloud API engine is missing insurance credential methods.");

const confirmationSource = await fs.readFile(path.join(toolsRoot, "confirmation-type.js"), "utf8").catch(() => "");
const confirmationTooltipMappings = [
  "[1, 'W - W', 'Confirmed with alternatives']",
  "[2, 'WO - W', 'Confirmed without alternatives']",
  "[3, 'UR', 'Unresolved']",
  "[4, 'W - WO', 'Confirmed with alternative ( without call )']",
  "[5, 'WO - WO', 'Confirmed without alternative ( without call )']"
];
for (const mapping of confirmationTooltipMappings) {
  if (!confirmationSource.includes(mapping)) failures.push("Confirmation Type tooltip mapping is missing: " + mapping);
}
if (!confirmationSource.includes("TYPES.forEach(([id, label, description])") || !confirmationSource.includes("title: description") || !confirmationSource.includes("button.setAttribute('aria-label', description)")) failures.push("Confirmation Type buttons must expose their matching description on hover and to assistive technology.");
const confirmationWidthRules = confirmationSource.match(/#\$\{C\.I\}\{display:flex;flex:2 1 0%/g) || [];
if (confirmationWidthRules.length !== 2 || !confirmationSource.includes("max-width:68px")) failures.push("Confirmation Type: dedicated toolbar width or readable equal button sizing is missing.");

if (!confirmationSource.includes("findButtonBox()") || !confirmationSource.includes("nativeCount > 0") || !confirmationSource.includes("rect.width > 0")) failures.push("Confirmation Type: visible Odoo statistics toolbar selection is missing.");
if (!confirmationSource.includes("scheduleRender()") || !confirmationSource.includes("node.matches('.oe_button_box, .oe_stat_button')") || !confirmationSource.includes("container.parentElement !== box")) failures.push("Confirmation Type: toolbar reinjection after Odoo rerender is missing.");

if (!confirmationSource.includes(".tm-confirm-btn:hover{cursor:pointer}") || !confirmationSource.includes(".tm-confirm-btn:focus-visible") || !confirmationSource.includes("background:\${C.COLOR};color:#fff;border:0;outline:0;box-shadow:none;transform:none;opacity:1")) failures.push("Confirmation Type buttons must retain the Odoo fill with cursor-only hover feedback and no state decoration.");
if (confirmationSource.includes(".tm-confirm-btn:hover{opacity:.85}") || confirmationSource.includes(".tm-confirm-btn:active{transform:scale(.96)") || confirmationSource.includes("0 0 0 2px #fff inset")) failures.push("Confirmation Type buttons must not change opacity, scale or add active-state shadows.");

const splitToolbarSource = await fs.readFile(path.join(toolsRoot, "split-prescription.js"), "utf8").catch(() => "");
if (!splitToolbarSource.includes("function findButtonBox()") || !splitToolbarSource.includes("nativeCount > 0") || !splitToolbarSource.includes("rect.width > 0") || !splitToolbarSource.includes("item.style.visibility !== 'hidden'")) failures.push("Split: visible Odoo statistics toolbar selection is missing.");
if (!splitToolbarSource.includes("const existing = document.getElementById(CONFIG.BUTTON_ID);") || !splitToolbarSource.includes("button.parentElement !== container") || !splitToolbarSource.includes("button.nextSibling !== target")) failures.push("Split: an existing button cannot be relocated to the active Odoo toolbar.");
if (!splitToolbarSource.includes("function scheduleInit()") || !splitToolbarSource.includes("attributeFilter: ['class', 'style']") || !splitToolbarSource.includes("window.addEventListener('resize', layoutChange);")) failures.push("Split: toolbar visibility, rerender and resize recovery is missing.");

const developmentPreparationSource = await fs.readFile(path.join(cloudflareRoot, "scripts", "prepare-development.mjs"), "utf8");

const productionDeploymentPath = path.join(repoRoot, ".github", "workflows", "sync-tools-to-cloudflare.yml");
const productionDeploymentSource = await fs.readFile(productionDeploymentPath, "utf8");
const developmentDeploymentWorkflow = await fs.readFile(path.join(repoRoot, ".github", "workflows", "deploy-cloudflare-development.yml"), "utf8");
const dashboardUIForApproval = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "dashboard-ui.js"), "utf8");
const approvalToolPath = path.join(repoRoot, "DEVELOPMENT", "TOOLS", "multi-provider-approval.js");
const approvalToolSource = await fs.readFile(approvalToolPath, "utf8").catch(() => "");
const approvalMatches = approvalToolSource.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
const expectedApprovalMatches = ["https://mini-screens.yodawy.com/approval-task-view/*", "https://nicedeer.net/*", "https://pulse-egp.nextcarehealth.com/*"];
if (!approvalToolSource.includes("const TOOL_ID = 'TOOL-023'") || !approvalToolSource.includes("registry[TOOL_ID]") || !approvalToolSource.includes("PAGE.YODAWY_SHARED_STORE") || !approvalToolSource.includes("destroy: async")) failures.push("Multi Provider Approval must use dashboard registration, shared storage and destroy lifecycle.");
if (JSON.stringify(approvalMatches) !== JSON.stringify(expectedApprovalMatches)) failures.push("Multi Provider Approval match patterns are invalid.");
if (!approvalToolSource.includes("misrhealthcare: Object.freeze({ id: '8', name: 'Misr Healthcare' })") || !approvalToolSource.includes("egycare: Object.freeze({ id: '2', name: 'EGYCare' })")) failures.push("NiceDeer Misr Health Care and EGYCare Payer IDs are incorrect.");
if (!approvalToolSource.includes("const getMiniVCNs =") || !approvalToolSource.includes("const keyLabels = labels.filter(node => /^prescriptionkey\\d*$/.test(normalize(node.textContent).replace(/:$/, '')));") || !approvalToolSource.includes("const keyRank = node => Number(normalize(node.textContent).replace(/:$/, '').match(/^prescriptionkey(\\d*)$/)?.[1] || 1);") || !approvalToolSource.includes("const seen = new Set();") || !approvalToolSource.includes("if (normalized.length >= 5 && normalized.length <= 14 && !seen.has(normalized))")) failures.push("Mini Screens must extract Prescription Keys as unique VCNs, preserving primary-key order and removing duplicates.");
if (!approvalToolSource.includes("['Reference', 'Partner Card', 'Sec. Reference']") || !approvalToolSource.includes("if (!vcns.length && !reference)")) failures.push("NiceDeer must use the Mini Screens Reference only when no VCN exists.");
if (!approvalToolSource.includes("task.vcns.map((vcn, index)") || !approvalToolSource.includes("VCN: ${pending.vcn}") || !approvalToolSource.includes("await setValue(vcn, pending.vcn)")) failures.push("NiceDeer must open one independent search tab per unique VCN.");
if (approvalToolSource.includes("const payerOption = options.find") || !approvalToolSource.includes("const payerOption = await waitFor(() => [...payerSelect.options].find(option => option.value === String(pending.payerId)), 15000, 250).catch(() => null);") || !approvalToolSource.includes("input instanceof page.HTMLSelectElement") || !approvalToolSource.includes("searchMode: pending.vcn ? 'vcn' : 'reference'") || !approvalToolSource.includes("const expected = pending.vcn ? '' : normalizeDigits(pending.reference);") || !approvalToolSource.includes("if (!pending.vcn && expected && result.card !== expected)")) failures.push("NiceDeer search must select the mapped Payer, use exactly one search field, and validate results according to the search mode.");
if (!developmentPreparationSource.includes('"DEVELOPMENT", "TOOLS", approvalToolFile') || !developmentPreparationSource.includes('"TOOL-023"')) failures.push("DEV preparation does not add Approval to its generated manifest and assets.");
if (!developmentPreparationSource.includes("devPermissions.replaceAll") || !developmentPreparationSource.includes("devSettings.replace")) failures.push("DEV Approval permissions and User Enabled defaults are not configured.");
if (!developmentPreparationSource.includes("new Set([...toolFiles, legacyFile, approvalToolFile, receiptToolFile])")) failures.push("DEV asset cleanup must preserve the Development-only Approval tool.");
if (!developmentDeploymentWorkflow.includes('"DEVELOPMENT/**"')) failures.push("DEV tool changes do not trigger Development deployment.");
if (productionDeploymentSource.includes("DEVELOPMENT/TOOLS") || productionDeploymentSource.includes("multi-provider-approval.js") || productionDeploymentSource.includes("multi-provider-receipt-bridge.js")) failures.push("Development-only Approval or Receipt Bridge tools are referenced by Production deployment.");
if (await fs.access(path.join(repoRoot, "DEVELOPMENT", "PROJECTS", "yodawy-multi-provider-approval.user.js")).then(() => true).catch(() => false)) failures.push("The obsolete standalone Approval project still exists.");
if (!dashboardUIForApproval.includes("const platformTools = tools.filter(matchesCurrentPage);")) failures.push("Dashboard tool listings must be filtered by current site.");
if (!dashboardUIForApproval.includes("['mini-screens.yodawy.com', 'nicedeer.net', 'pulse-egp.nextcarehealth.com'].includes(host)")) failures.push("Dashboard launcher is not available on all Approval sites.");
checkFile(approvalToolPath);

const ctopiaToolPath = path.join(toolsRoot, "ctopia-call.js");
const ctopiaToolSource = await fs.readFile(ctopiaToolPath, "utf8").catch(() => "");
const ctopiaMatches = ctopiaToolSource.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
if (!ctopiaToolSource.includes("const TOOL_ID = 'TOOL-025'") || !ctopiaToolSource.includes("registry[TOOL_ID]") || !ctopiaToolSource.includes("YODAWY_CLOUD_CONTEXT") || !ctopiaToolSource.includes("PAGE.localStorage") || ctopiaToolSource.includes("YODAWY_SHARED_STORE") || !ctopiaToolSource.includes("/api/ctopia/device/auto-pair") || !ctopiaToolSource.includes("/api/ctopia/requests") || ctopiaToolSource.includes("PAGE.prompt") || ctopiaToolSource.includes("pairingCode") || !ctopiaToolSource.includes("void autoConnect();") || !ctopiaToolSource.includes("destroy: async")) failures.push("Qtopia Call must use authenticated automatic device pairing, without manual codes or shared local storage.");
if (JSON.stringify(ctopiaMatches) !== JSON.stringify(["https://odoo.yodawy.com/web*"])) failures.push("Qtopia Call must run only on the Odoo ticket site.");
if (!ctopiaToolSource.includes("const rowKind = node =>") || !ctopiaToolSource.includes("!/\\p{L}/u.test(value)") || !ctopiaToolSource.includes("[data-yd-ctopia-row][data-yd-ctopia-kind=single] > :first-child,[data-yd-ctopia-row][data-yd-ctopia-kind=single] > :first-child *{flex:0 0 auto!important;width:auto!important") || !ctopiaToolSource.includes("white-space:nowrap!important;overflow-wrap:normal!important")) failures.push("Qtopia Call must keep number-only phone fields on one line and wrap only Phone notes with words.");
if (!ctopiaToolSource.includes("const CALL_ICON = '<svg") || !ctopiaToolSource.includes("const END_ICON = '<svg") || !ctopiaToolSource.includes("data-yd-ctopia-timer") || !ctopiaToolSource.includes("width:34px!important") || !ctopiaToolSource.includes("height:24px!important") || !ctopiaToolSource.includes("border-radius:6px!important") || !ctopiaToolSource.includes("margin-inline-start:20px!important") || !ctopiaToolSource.includes("data-yd-ctopia-row") || !ctopiaToolSource.includes("[data-yd-ctopia-row] > :first-child") || !ctopiaToolSource.includes("overflow-wrap:anywhere!important") || ctopiaToolSource.includes("width:max-content!important") || !ctopiaToolSource.includes("flex-wrap:nowrap!important") || !ctopiaToolSource.includes("[data-yd-ctopia-row][data-yd-ctopia-kind=text] > :first-child") || !ctopiaToolSource.includes("state.greenUntil = Date.now() + 3000") || !ctopiaToolSource.includes("@keyframes yd-ctopia-ringing") || !ctopiaToolSource.includes("2.2s ease-in-out infinite") || !ctopiaToolSource.includes("data-calling=true") || !ctopiaToolSource.includes("color:#000!important") || !ctopiaToolSource.includes("width:76px!important") || !ctopiaToolSource.includes("background:transparent!important") || !ctopiaToolSource.includes("font-variant-numeric:tabular-nums!important") || !ctopiaToolSource.includes("data-yd-ctopia-controls") || !ctopiaToolSource.includes("data-yd-ctopia-status") || !ctopiaToolSource.includes("data-yd-ctopia-refresh") || !ctopiaToolSource.includes("const busy = Boolean(state.activeCall") || !ctopiaToolSource.includes("row.parentNode?.insertBefore(node, row)")) failures.push("Qtopia Call must show the fixed-size handset buttons while connected (hidden only when disconnected and no call is active), show a link status with a Refresh button, keep each phone row inside its Odoo field (wrapping text, controls 20px after the number), and use a transparent fixed-width tabular timer.");
if (!ctopiaToolSource.includes("pairDevice") || !ctopiaToolSource.includes("waitForCallState") || !ctopiaToolSource.includes("cancelRequest") || !ctopiaToolSource.includes("data-yd-ctopia-cancel") || !ctopiaToolSource.includes("formatDuration(active.connectedAt)") || !ctopiaToolSource.includes("/cancel") || !workerSource.includes("/api/ctopia/device/auto-pair") || !workerSource.includes("CTOPIA_MULTIPLE_ACTIVE_DEVICES") || !workerSource.includes("CTOPIA_NO_ACTIVE_DEVICE")) failures.push("CTOPIA pairing, call cancellation, connected-call timer and phone validation are incomplete.");
if (!manifest.tools.some(tool => tool.id === "TOOL-025" && tool.file === "ctopia-call.js" && tool.enabled === true)) failures.push("TOOL-025 must be registered and enabled in the Development tool manifest.");
checkFile(ctopiaToolPath);
const ctopiaBridgePath = path.join(cloudflareRoot, "public", "runtime", "ctopia-call-bridge.js");
const ctopiaBridgeSource = await fs.readFile(ctopiaBridgePath, "utf8").catch(() => "");
checkFile(ctopiaBridgePath);
if (!ctopiaBridgeSource.includes("const wait = ms => new Promise(resolve => PAGE.setTimeout(resolve, ms))") || !ctopiaBridgeSource.includes("phonePage.DialByLine('audio', undefined, phone)") || !ctopiaBridgeSource.includes("getNativePhonePage") || !ctopiaBridgeSource.includes("/api/ctopia/bridge/next") || !ctopiaBridgeSource.includes("/api/ctopia/bridge/ack")) failures.push("CTOPIA bridge must create outbound calls through the native QCC WebRTC phone and acknowledge authenticated Worker requests.");
if (!ctopiaBridgeSource.includes("const armNativeCall = async phone =>") || !ctopiaBridgeSource.includes("phonePage.DialByLine('audio', undefined, phone)") || !ctopiaBridgeSource.includes("phonePage.countSessions() > 0") || !ctopiaBridgeSource.includes("candidate.SipSession") || !ctopiaBridgeSource.includes("candidate.SipSession.data?.dst") || ctopiaBridgeSource.includes("Answer_Type_JS = 'Auto_Answer'") || ctopiaBridgeSource.includes("installAutoAnswerHook")) failures.push("CTOPIA must use the native outbound WebRTC dialer directly without creating an AMI-originated inbound call or forcing auto-answer.");
if (!ctopiaBridgeSource.includes("window.__YD_CTOPIA_DEVICE__") || ctopiaBridgeSource.includes("STORE.listen") || /pairing code|enter this code/i.test(ctopiaBridgeSource)) failures.push("CTOPIA bridge must start from the QCC bookmarklet device without manual pairing codes or cross-origin local storage.");
if (!ctopiaBridgeSource.includes("typeof session.cancel === 'function'") || !ctopiaBridgeSource.includes("await session.cancel()") || !ctopiaBridgeSource.includes("await waitForCallEnd(item, expected)") || !ctopiaBridgeSource.includes("currentState === 'terminated'") || !workerSource.includes("path.endsWith(\"/cancel\")") || !workerSource.includes("body.status === \"ENDED\"")) failures.push("CTOPIA must cancel the native outbound SIP INVITE and maintain the complete call end/cancel lifecycle.");
if (!ctopiaBridgeSource.includes("getElementById('regStatus')") || !ctopiaBridgeSource.includes("/registered/i.test(sipStatus)") || !ctopiaBridgeSource.includes("phonePage.countSessions() > 0") || !ctopiaBridgeSource.includes("phonePage.DialByLine")) failures.push("CTOPIA outbound calls must use the phone's native SIP Registered status and busy-session check, without requiring queue login.");
if (!ctopiaBridgeSource.includes("stateChange.addListener") || !ctopiaBridgeSource.includes("currentState === 'established'") || !ctopiaBridgeSource.includes("expected.customerAnswered = true") || !ctopiaBridgeSource.includes("expected.connectedAt = Date.now()") || !ctopiaBridgeSource.includes("expected.answerEvent = 'sip-established'") || !ctopiaBridgeSource.includes("currentState === 'terminated'") || !ctopiaBridgeSource.includes("expected.endedAt = Date.now()") || !ctopiaBridgeSource.includes("candidate.SipSession.data?.dst") || !ctopiaBridgeSource.includes("new Set(getNativePhoneLines(phonePage).map(line => String(line.LineNumber)))") || !ctopiaBridgeSource.includes("phonePage.eval('Array.isArray(Lines)') === true") || !ctopiaBridgeSource.includes("getElementById('Phone_Frame')?.contentWindow") || ctopiaBridgeSource.includes("phonePage.Lines")) failures.push("CTOPIA must track the native SIP.js outbound session from INVITE through Established and Terminated states.");
if (!workerSource.includes('answerEvent !== "sip-established"') || !workerSource.includes("autoAnswered: body.autoAnswered === true") || workerSource.includes("body.autoAnswered !== true")) failures.push("CTOPIA Worker must accept authenticated native SIP.js answer confirmation without requiring Auto Answer.");
if (!ctopiaBridgeSource.includes("connectedAcknowledged") || !ctopiaBridgeSource.includes("const endState = await waitForCallEnd(item, expected)") || ctopiaBridgeSource.includes("if (expected?.customerAnswered) {\\n                    await terminateSession(expected.session)")) failures.push("CTOPIA must not hang up an established native SIP call because its status acknowledgement failed.");
if (!ctopiaBridgeSource.includes("const terminateExpectedCall = async expected =>") || !ctopiaBridgeSource.includes("expected.phonePage.endSession(expected.line.LineNumber)") || !ctopiaBridgeSource.includes("expected.endRequested")) failures.push("Odoo END CALL must use the native QCC endSession routine so QCC teardown stops its own timer and removes the active line.");
if (!workerSource.includes('{ host: "192.168.192.232", paths: ["/QCC/QCC.php*", "/QCC/WebRTCPhone/*"] }') || !developmentPreparation.includes('host: "192.168.192.232", paths: ["/QCC/QCC.php*", "/QCC/WebRTCPhone/*"]') || !developmentWorkflow.includes("https://192.168.192.232")) failures.push("CTOPIA must be restricted to the QCC parent page and embedded WebRTC phone paths in DEV Worker site access.");
if (!developmentPreparation.includes('host: "192.168.192.232", paths: ["/QCC/QCC.php*", "/QCC/WebRTCPhone/*"]') || !developmentPreparation.includes("'TOOL-025'")) failures.push("DEV bookmarklet preparation must allow the exact CTOPIA QCC parent and phone iframe paths and register TOOL-025.");
if (!developmentWorkflow.includes("runtime/ctopia-call-bridge.js") || !developmentWorkflow.includes("api/tools/assets/ctopia-call.js") || !developmentWorkflow.includes("https://192.168.192.232")) failures.push("DEV workflow must verify CTOPIA tool, bridge and CORS origin.");
checkFile(ctopiaBridgePath);
const ctopiaExtensionMigration = await fs.readFile(path.join(cloudflareRoot, "migrations", "0029_ctopia_extension_binding.sql"), "utf8").catch(() => "");
if (!ctopiaExtensionMigration.includes("ADD COLUMN ctopia_extension") || !ctopiaExtensionMigration.includes("idx_users_ctopia_extension") || !ctopiaExtensionMigration.includes("ctopia_devices ADD COLUMN extension")) failures.push("CTOPIA extension binding migration is incomplete.");
if (!workerSource.includes('path.endsWith("/ctopia-extension") && request.method === "PUT"') || !workerSource.includes("CTOPIA_EXTENSION_NOT_CONFIGURED") || !workerSource.includes("CTOPIA_EXTENSION_IN_USE") || !workerSource.includes("CTOPIA_EXTENSION_NOT_DETECTED") || !workerSource.includes("AND extension = ? AND expires_at > ?") || !workerSource.includes("d.extension = u.ctopia_extension")) failures.push("CTOPIA pairing and call routing must be bound to the account's SUPER ADMIN-managed extension.");
if (!/ctopia-extension"\) && request\.method === "PUT"\) \{\n\s+if \(!isSuper\) return forbidden\(\);/.test(workerSource)) failures.push("Only a SUPER ADMIN may change a user's CTOPIA extension.");
if (!ctopiaBridgeSource.includes("LONG_POLL_SECONDS") || !ctopiaBridgeSource.includes("const waitSeconds = first ? 0 : LONG_POLL_SECONDS") || !ctopiaBridgeSource.includes("'&wait=' + waitSeconds") || ctopiaBridgeSource.includes("cache: 'no-store'") || !ctopiaBridgeSource.includes("const nextControl = async (item, expected, since) =>") || !ctopiaToolSource.includes("'?wait=' + LONG_POLL_SECONDS") || !workerSource.includes("const ctopiaWaitSeconds = request =>") || !workerSource.includes("ctopiaCallKey(row) === since")) failures.push("Qtopia bridge and Odoo tool must use Worker long polling without disabling the CORS preflight cache.");
if (!ctopiaToolSource.includes("data-yd-tip") || !ctopiaToolSource.includes("'Call via Qtopia'") || !ctopiaToolSource.includes("[data-yd-ctopia-status][data-state=connected]") || !ctopiaToolSource.includes("[data-yd-ctopia-status][data-state=disconnected]") || ctopiaToolSource.includes("textContent = label[mode]")) failures.push("Qtopia Call must show the link as a green/red status dot with a tooltip.");
if (!ctopiaToolSource.includes("const extractPhones = value =>") || !ctopiaToolSource.includes("const phonesFor = node =>") || !ctopiaToolSource.includes("span[name=\"ticket_phone\"]')) return phones") || !ctopiaToolSource.includes("const chooseNumber = (phones, returnFocus) =>") || !ctopiaToolSource.includes("refs.status.hidden = !isLead") || !ctopiaToolSource.includes("refs.refresh.hidden = !isLead")) failures.push("Qtopia Call must read numbers from the Phone note, ask which number to call when there are several, and show the link status once per form.");
if (!ctopiaToolSource.includes("const ringDeadline = Date.now() + 190000") || !ctopiaToolSource.includes("!active.connectedAt && Date.now() > ringDeadline")) failures.push("Qtopia Call must not time out answered calls.");
if (!ctopiaBridgeSource.includes("const detectExtension = () =>") || !ctopiaBridgeSource.includes("/api/ctopia/bridge/next?extension=")) failures.push("CTOPIA bridge must report the extension signed in on the QCC page.");
const ctopiaMigration = await fs.readFile(path.join(cloudflareRoot, "migrations", "0028_ctopia_call_bridge.sql"), "utf8").catch(() => "");
if (!ctopiaMigration.includes("CREATE TABLE ctopia_devices") || !ctopiaMigration.includes("CREATE TABLE ctopia_call_requests") || !ctopiaMigration.includes("device_token_hash")) failures.push("CTOPIA automatic pairing and call queue migration is incomplete.");
if (!workerSource.includes("const ctopiaRoutes = async") || !workerSource.includes("/api/ctopia/device/auto-pair") || workerSource.includes("/api/ctopia/device/pair") || workerSource.includes("pairingCode") || !workerSource.includes("/api/ctopia/bridge/next") || !workerSource.includes("/api/ctopia/bridge/ack") || !workerSource.includes("CTOPIA_DEVICE_OFFLINE") || !workerSource.includes("CTOPIA_MULTIPLE_ACTIVE_DEVICES") || !workerSource.includes("CTOPIA_NO_ACTIVE_DEVICE") || !workerSource.includes("if (!qccOrigin) return forbidden();") || !workerSource.includes("if (!odooOrigin) return forbidden();")) failures.push("Worker must authenticate Odoo pairing and restrict device queue operations to the QCC origin.");
if (!cloudBootstrapSource.includes("PAGE.__YD_CLOUD_ENVIRONMENT__")) failures.push("Cloud bootstrap must continue to expose its environment marker.");
if (cloudBootstrapSource.includes("ctopia-call-bridge.js") || cloudBootstrapSource.includes("STORE.shared !== true") || cloudBootstrapSource.includes("DEV_BRIDGE_SHARED_STORAGE_REQUIRED")) failures.push("CTOPIA QCC activation must not be embedded in the Dashboard bootstrap.");
const launcherSource = await fs.readFile(path.join(cloudflareRoot, "public", "launcher.js"), "utf8");
const bookmarkBootstrapSource = await fs.readFile(path.join(cloudflareRoot, "public", "bookmark-bootstrap.js"), "utf8");
if (!bookmarkBootstrapSource.includes("20261212-role-engine-fix-v1") || !bookmarkBootstrapSource.includes("__YD_BOOKMARK_BOOTSTRAP__")) failures.push("Bookmarklet bootstrap guard or fixed asset version is outdated.");
if (!launcherSource.includes("document.currentScript?.src") || !launcherSource.includes("workerOrigin + '/bookmark-bootstrap.js?v=")) failures.push("The bookmarklet launcher must load the bootstrap from its own Worker origin.");
if (!launcherSource.includes("const QCC_HOST = '192.168.192.232';") || !launcherSource.includes("workerOrigin + '/api/ctopia/device'") || !launcherSource.includes("workerOrigin + '/runtime/ctopia-call-bridge.js?v=") || !launcherSource.includes("Object.defineProperty(window, '__YD_CTOPIA_DEVICE__'") || launcherSource.includes("yodawy-dashboard.m-saleh-yodawy.workers.dev")) failures.push("The bookmarklet launcher must start the Qtopia bridge on the QCC page from its own Worker origin.");
if (!workerSource.includes('const QCC_ORIGIN = "https://192.168.192.232";') || !workerSource.includes('if (origin === QCC_ORIGIN && new URL(request.url).pathname.startsWith("/api/ctopia/")) return origin;') || !workerSource.includes("const qccOrigin = origin === QCC_ORIGIN;")) failures.push("The Worker must allow the QCC origin on the CTOPIA routes only, in every environment.");
const productionWorkflowSource = await fs.readFile(path.join(repoRoot, ".github", "workflows", "sync-tools-to-cloudflare.yml"), "utf8");
if (!productionWorkflowSource.includes("Origin: https://192.168.192.232") || !productionWorkflowSource.includes('const expected=["odoo.yodawy.com","portal.yodawy.com"]')) failures.push("The Production workflow must keep site access to Odoo and Portal and verify QCC CORS on the CTOPIA routes.");
if (!developmentPreparation.includes("productionUrl") || !developmentPreparation.includes("patchAssets")) failures.push("DEV bookmarklet preparation must rewrite all Worker assets into the isolated DEV origin.");

const receiptToolPath = path.join(repoRoot, "DEVELOPMENT", "TOOLS", "multi-provider-receipt-bridge.js");
const receiptToolSource = await fs.readFile(receiptToolPath, "utf8").catch(() => "");
const receiptToolMatches = receiptToolSource.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
const expectedReceiptMatches = ["https://nicedeer.net/Apps/NewPharmacy/Claim/*", "https://mini-screens.yodawy.com/approval-task-view/*"];
if (!receiptToolSource.includes("const TOOL_ID = 'TOOL-024'") || !receiptToolSource.includes("registry[TOOL_ID]") || !receiptToolSource.includes("page.YODAWY_SHARED_STORE") || !receiptToolSource.includes("destroy: async")) failures.push("Multi-Payer Receipt Bridge must use dashboard registration, shared storage and destroy lifecycle.");
if (JSON.stringify(receiptToolMatches) !== JSON.stringify(expectedReceiptMatches)) failures.push("Multi-Payer Receipt Bridge site match patterns are invalid.");
if (!receiptToolSource.includes("/apps/newpharmacy/report/printreceipt") || !receiptToolSource.includes("isMiniReceipt") || !receiptToolSource.includes("application/pdf") || !receiptToolSource.includes("Claimidstr")) failures.push("Receipt Bridge must capture only verified A4 NiceDeer PDF receipts.");
if (!receiptToolSource.includes("const normalizeIdentity = value =>") || !receiptToolSource.includes("/[^\\p{L}\\p{N}]/gu") || !receiptToolSource.includes("verifyPatientIdentity") || !receiptToolSource.includes("matchingTargets")) failures.push("Receipt Bridge must match the active MiniScreens payer/card dynamically, including Unicode payer names.");
if (!receiptToolSource.includes("RUNTIME_ENVIRONMENT !== 'PRODUCTION'") || !receiptToolSource.includes("automatic MiniScreens upload is blocked") || !receiptToolSource.includes("showFallbackDownload(blob, filename)")) failures.push("Receipt Bridge must block live MiniScreens uploads in Development and unknown environments.");
if (!receiptToolSource.includes("attachments.${attachmentIndex}.ssNumber") || !receiptToolSource.includes("childSaved && parentSaved && inputSaved") || !receiptToolSource.includes("previousUrls")) failures.push("Receipt Bridge must prevent duplicate attachments and verify the saved Claim ID.");
if (!developmentPreparationSource.includes('const receiptToolFile = "multi-provider-receipt-bridge.js";') || !developmentPreparationSource.includes('"TOOL-024"') || !developmentPreparationSource.includes("receiptToolFile")) failures.push("DEV preparation does not register, copy and preserve the Multi-Payer Receipt Bridge.");
if (!developmentPreparationSource.includes("['TOOL-019', 'TOOL-023', 'TOOL-024', 'TOOL-025'].includes(toolId)") || !developmentPreparationSource.includes("['TOOL-019', 'TOOL-023', 'TOOL-024', 'TOOL-025'].includes(tool.id)")) failures.push("DEV Receipt Bridge default permission or User Enabled state is missing.");
checkFile(receiptToolPath);
if (!developmentPreparationSource.includes("databaseId.toLowerCase() === productionDatabaseId.toLowerCase()")) failures.push("DEV preparation does not reject the Production D1 database ID.");
if (cloudBootstrapSource.includes("installDevelopmentMutationGuard") || cloudBootstrapSource.includes("DEV_ODOO_MUTATION_BLOCKED") || cloudBootstrapSource.includes("DEV_ODOO_ACTION_BLOCKED") || cloudBootstrapSource.includes("DEV_ODOO_UPLOAD_BLOCKED") || cloudBootstrapSource.includes("xhr.send = function (body)")) failures.push("DEV must use the same unrestricted Odoo RPC and XHR behavior as Production.");
if (cloudBootstrapSource.includes("PAGE.fetch = async") || cloudBootstrapSource.includes("xhr.open = function (method, url)")) failures.push("DEV must not wrap Odoo fetch or XMLHttpRequest requests with a mutation filter.");
if (!cloudBootstrapSource.includes("const installDevelopmentStorageIsolation =") || !cloudBootstrapSource.includes("isolateStorage('localStorage'") || !cloudBootstrapSource.includes("isolateStorage('sessionStorage'")) failures.push("DEV browser storage must remain namespaced independently of Odoo request permissions.");
if (developmentPreparationSource.includes("LIVE WRITES BLOCKED") || developmentPreparationSource.includes("LIVE ODOO WRITES BLOCKED")) failures.push("DEV environment indicator must not claim that Odoo live writes are blocked.");
if (!cloudBootstrapSource.includes("const ASSET_VERSION = '20261212-role-engine-fix-v1';")) failures.push("DEV runtime asset version must advance for the role engine bootstrap fix.");

if (!cloudBootstrapSource.includes("fetch: workerFetch")) failures.push("Cloud bootstrap must expose its CSP-safe Worker transport to runtime engines.");
if (!cloudBootstrapSource.includes("const installProviderSessionPropagation =") || !cloudBootstrapSource.includes("target.searchParams.set('yd_session', sessionId)") || !cloudBootstrapSource.includes("PAGE.document.addEventListener('auxclick', decorateEvent, true)") || !cloudBootstrapSource.includes("PAGE.document.addEventListener('click', decorateEvent, true)") || !cloudBootstrapSource.includes("installProviderSessionPropagation();")) failures.push("NiceDeer same-origin links and new tabs must preserve the approval task identity independently of the Worker connection.");
if (approvalToolSource.includes("YODAWY_DEV_WORKER_RELAY_REGISTER") || approvalToolSource.includes("registerRelay") || !approvalToolSource.includes("await gmSet(entry.item, entry.sessionId)") || !approvalToolSource.includes("${LOGIN}?yd_session=${encodeURIComponent(entry.sessionId)}")) failures.push("NiceDeer approval tabs must retain their task identity without registering a temporary Worker relay.");
const niceDeerRunSource = approvalToolSource.split("const runNiceDeer = async () => {")[1]?.split("const installPulseGuards")[0] || "";
if (!approvalToolSource.includes("const STANDALONE_LOGIN_ATTEMPT_KEY = 'yd_nicedeer_standalone_login_attempt_v1'") || !niceDeerRunSource.includes("if (destroyed) return;") || !niceDeerRunSource.includes("Date.now() - attemptedAt < 10 * 60 * 1000") || !niceDeerRunSource.includes("prepareProviderLogin('NICE_DEER')")) failures.push("NiceDeer must auto-fill saved credentials on a standalone login page without requiring a Mini Screens approval session.");
if (!approvalToolSource.includes("location.replace(NICE_SEARCH)") || !approvalToolSource.includes("['checking_login', 'submitting_login', 'manual_login'].includes(pending.stage)") || !approvalToolSource.includes("const prepareProviderLogin = async provider =>") || !approvalToolSource.includes("insurance-passwords/retrieve") || !approvalToolSource.includes("prepareProviderLogin('NICE_DEER')") || !approvalToolSource.includes("prepareProviderLogin('PULSE')") || !approvalToolSource.includes("pending.authBatchId") || !approvalToolSource.includes("loginAttemptedAt")) failures.push("Approval providers must retrieve matching Sites Passwords credentials, coordinate multi-tab login, and resume after manual or automatic login.");
if (cloudBootstrapSource.includes("PAGE.opener") || cloudBootstrapSource.includes("relayClients.has(event.source)")) failures.push("NiceDeer Worker relay must not depend on a cross-origin window opener.");
if (!cloudBootstrapSource.includes("DEV_WORKER_PATH_ALLOWED(target)") || !cloudBootstrapSource.includes("DEV_WORKER_BODY_LIMIT") || !cloudBootstrapSource.includes("DEV_WORKER_RESPONSE_LIMIT") || !cloudBootstrapSource.includes("DEV_GM_NETWORK_ERROR")) failures.push("Direct DEV Worker requests must restrict API/runtime paths and bound request and response bodies.");
if (!cloudBootstrapSource.includes("AUTH_REFRESH_LOCK_KEY") || !cloudBootstrapSource.includes("adoptSharedSession") || !cloudBootstrapSource.includes("if (error.status !== 401) throw error;")) failures.push("Cloud authentication must coordinate token rotation across tabs and preserve refresh tokens after network failures.");
if (!cloudBootstrapSource.includes("style.textContent = (await response.text()).replace(/@font-face") || !cloudBootstrapSource.includes("const source = await response.text();") || !cloudBootstrapSource.includes("script.textContent = source;")) failures.push("Cloud bootstrap must inline validated Worker styles and runtime scripts to avoid external CSP blocks.");
const cloudApiNetworkSource = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "cloud-api-engine.js"), "utf8");
const liveUpdateNetworkSource = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "live-update-engine.js"), "utf8");
const toolsManagerNetworkSource = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "core-tools-manager.js"), "utf8");
if (!cloudApiNetworkSource.includes("(context()?.fetch || fetch)") || !liveUpdateNetworkSource.includes("global.YODAWY_CLOUD_CONTEXT?.fetch || fetch") || !toolsManagerNetworkSource.includes("page.YODAWY_CLOUD_CONTEXT?.fetch || page.fetch?.bind(page)")) failures.push("Tool assets, live updates and icon fonts must use the CSP-safe Worker transport when available.");
if (/^\s{2}push:/m.test(productionDeploymentSource)) failures.push("Production deployment must not run automatically on push.");
if (!productionDeploymentSource.includes("confirm_production") || !productionDeploymentSource.includes("github.event.inputs.confirm_production == 'YES'")) failures.push("Production deployment does not require an explicit dispatch confirmation.");
if (!productionDeploymentSource.includes("environment: production") || !productionDeploymentSource.includes('if [ -z "$CLOUDFLARE_D1_API_TOKEN" ]')) failures.push("Production deployment must require its protected environment and D1 credentials.");
if (await fs.access(path.join(repoRoot, ".github", "workflows", "deploy-cloudflare-worker.yml")).then(() => true).catch(() => false)) failures.push("The duplicate Production deployment workflow is still present.");
const materialThemePath = path.join(cloudflareRoot, "public", "runtime", "material-theme.css");
const materialThemeSource = await fs.readFile(materialThemePath, "utf8").catch(() => "");
const confirmationThemeContract = materialThemeSource.slice(materialThemeSource.lastIndexOf("#yd-ticket-action-bar .tm-confirm-btn,"));
if (!confirmationThemeContract.includes("#yd-ticket-action-bar .tm-confirm-btn:hover:not(.tm-active)") || !confirmationThemeContract.includes("#tm-confirmation-buttons .tm-confirm-btn:hover:not(.tm-active)")) failures.push("Confirmation Type theme must override the exact compound hover selectors that otherwise change unselected button colors.");
if (!confirmationThemeContract.includes("background: #875A7B !important;") || !confirmationThemeContract.includes("border: 0 !important;") || !confirmationThemeContract.includes("outline: 0 !important;") || !confirmationThemeContract.includes("box-shadow: none !important;") || !confirmationThemeContract.includes("cursor: pointer !important;") || !confirmationThemeContract.includes("opacity: 1 !important;") || !confirmationThemeContract.includes("transition: none !important;")) failures.push("Confirmation Type Material theme must enforce fixed Odoo fill and pointer-only hover without visual effects.");
const standaloneDashboardSource = await fs.readFile(path.join(cloudflareRoot, "public", "index.html"), "utf8").catch(() => "");
const requiredMaterialSelectors = [
  "#875a7b",
  "#32a09d",
  "#f7f7f7",
  "#343a40",
  "color-scheme: light !important",
  ".yd-users-table tbody tr:nth-child(even)",
  "#yd-dashboard-root .yd-tool-accordion-item > summary",
  "--yd-m3-primary",
  "--yd-m3-surface-container",
  "#yd-dashboard-root",
  "#noitems-panel",
  "#ordered-panel",
  "#ms-stock-panel",
  "#ms-stock-search",
  ".yds-panel",
  ".yd-open-erx-modal",
  ".yodawy-limited-accordion",
  ".yd-com-toast",
  ".yd-mc-layer",
  ".o_Message_commands [data-yd-log-note-tool]",
  "#yd-screenshot-overlay",
  "#yd-provider-approval-toast",
  "#yd-open-provider-approval",
  "#yd-nd-receipt-bridge-toast",
  "#yd-nd-receipt-fallback",
  "#app.app",
  "@media (prefers-color-scheme: dark)"
];
for (const selector of requiredMaterialSelectors) {
  if (!materialThemeSource.includes(selector)) failures.push("Material Design 3 theme is missing " + selector + ".");
}
if (!cloudBootstrapSource.includes("material-theme.css?v=") || !cloudBootstrapSource.includes("yd-material-theme-style") || !cloudBootstrapSource.includes("MATERIAL_THEME_STYLESHEET_NOT_APPLIED")) failures.push("Cloud bootstrap does not load and apply the shared Material Design 3 theme.");
if (!bookmarkBootstrapSource.includes("material-theme.css?v=") || !bookmarkBootstrapSource.includes("yd-material-theme-style") || !bookmarkBootstrapSource.includes("MATERIAL_THEME_STYLESHEET_NOT_APPLIED")) failures.push("Bookmarklet bootstrap does not load the shared Material theme, so the two launchers would look different.");
{
  const themeSource = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "material-theme.css"), "utf8");
  if (!themeSource.includes("--yd-ui-surface-contract: 3;") || !themeSource.includes("--yd-o-action: #017e84;") || !themeSource.includes("--yd-o-brand: #875a7b;")) failures.push("material-theme.css must end with the Odoo harmony layer (surface contract 3).");
  const tiny = [...themeSource.matchAll(/font-size\s*:\s*(\d+(?:\.\d+)?)px/g)].filter(match => Number(match[1]) < 12);
  if (tiny.length) failures.push("material-theme.css sets text below the 12px floor: " + tiny.slice(0, 5).map(match => match[0]).join(", "));
}
if (!cloudBootstrapSource.includes("await YODAWY.tools.sync();\n        (PAGE.document.head || PAGE.document.documentElement).append(themeStyle);")) failures.push("Material theme must be the final stylesheet after Dashboard and tool initialization.");
if (!standaloneDashboardSource.includes("/runtime/material-theme.css")) failures.push("Standalone Dashboard does not load the shared Material Design 3 theme.");
if (!standaloneDashboardSource.includes('<meta name="theme-color" content="#875A7B">')) failures.push("Standalone browser theme color must match the Odoo brand purple.");
const dashboardUISourceForTheme = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "dashboard-ui.js"), "utf8").catch(() => "");
if (!dashboardUISourceForTheme.includes("yd-roboto-font") || !standaloneDashboardSource.includes("fonts.googleapis.com/css2?family=Roboto")) failures.push("Material typography must load Roboto in the Cloud Dashboard and standalone page.");

const requiredSurfaceContract = [
  "--yd-ui-surface-contract: 2;",
  "--yd-ui-canvas: #f7f5f7;",
  "--yd-ui-surface-parent: #ffffff;",
  "--yd-ui-surface-child: #faf8fa;",
  "--yd-ui-surface-hover: #f0eaf0;",
  "--yd-ui-outline: #e4dde4;"
];
for (const token of requiredSurfaceContract) {
  if (!materialThemeSource.includes(token)) failures.push("Surface hierarchy contract is missing " + token);
}
const requiredHoverSelectors = [
  "#yd-dashboard-root .yd-nav:not(.active):hover",
  "#yd-dashboard-root tbody tr:hover td",
  ":is(#yd-dashboard-root, body > .yd-modal-backdrop) .ui-select-item:hover",
  ".yds-panel .yds-drug:hover",
  "#ms-stock-panel .ms-stock-product:hover",
  ".yodawy-limited-accordion .yodawy-accordion-header:hover",
  "#yds-buttons .yds-button:hover:not(.yds-button-primary):not(:disabled)"
];
for (const selector of requiredHoverSelectors) {
  if (!materialThemeSource.includes(selector)) failures.push("Unified hover contract is missing " + selector);
}
if (!materialThemeSource.includes("background: var(--yd-ui-surface-hover) !important;") ||
    !materialThemeSource.includes("background: var(--yd-ui-primary-hover) !important;")) {
  failures.push("Neutral and primary hover colors must remain distinct.");
}

const requiredToolHoverSelectors = [
  "#yd-dashboard-root .yd-profile-menu .yd-dropdown-action:hover .yd-action-icon",
  "#noitems-panel tbody tr:hover td",
  ".yd-open-erx-modal tbody tr:hover td",
  ":is(#noitems-panel, #ordered-panel, #ms-stock-panel, .yds-panel, .yd-open-erx-modal) :is(input, select, textarea):hover:not(:disabled)",
  "#yd-dashboard-root .yd-tool-accordion-item[open] > summary"
];
for (const selector of requiredToolHoverSelectors) {
  if (!materialThemeSource.includes(selector)) failures.push("Nested tool hover or surface state is missing " + selector);
}


const requiredVisualSystem = [
  "--yd-space-1: 4px;",
  "--yd-space-2: 8px;",
  "--yd-space-3: 12px;",
  "--yd-space-4: 16px;",
  "--yd-space-5: 20px;",
  "--yd-space-6: 24px;",
  "--yd-icon-nav: 16px;",
  "--yd-icon-tool: 18px;",
  "--yd-icon-control: 16px;",
  "--yd-icon-kpi: 20px;",
  "#yd-dashboard-root .yd-permission-columns",
  "background: #f0eaf0 !important;",
  "#yd-dashboard-root .yd-permission-row",
  "background: var(--yd-ui-surface-parent) !important;",
  "#yd-dashboard-root .yd-nav-icon",
  "width: 32px !important;",
  "#yd-dashboard-root .yd-tool-inline-icon",
  "width: 30px !important;",
  "#yd-dashboard-root .yd-switch",
  "width: 40px !important;",
  "min-height: 60px !important;",
  "padding: var(--yd-space-4) !important;",
  "border-radius: var(--yd-radius-card) !important;"
];
for (const rule of requiredVisualSystem) {
  if (!materialThemeSource.includes(rule)) failures.push("Unified palette, spacing, icon and control system is missing " + rule);
}
const visualSystemVersion = materialThemeSource.lastIndexOf("--yd-ui-surface-contract: 2;");
const finalThemeVersion = materialThemeSource.lastIndexOf("--yd-space-1: 4px;");
if (visualSystemVersion < 0 || finalThemeVersion < visualSystemVersion) failures.push("The updated design system must be the final theme layer.");


const globalDocumentStyleRules = [...materialThemeSource.matchAll(/(?:^|\n)\s*((?::root|html|body)(?:\s*,\s*(?::root|html|body))*)\s*\{([^}]*)\}/g)];
if (globalDocumentStyleRules.some(match => /(?:^|\n)\s*(?:color-scheme|font-family|font-size|line-height|letter-spacing|background|color)\s*:/m.test(match[2]))) {
  failures.push("Material theme must not change Odoo document typography, color scheme, background or text colors.");
}
if (/@media \(prefers-color-scheme: dark\) \{\s*:root,\s*html,\s*body,/s.test(materialThemeSource)) {
  failures.push("Dark-mode Material overrides must not target the Odoo document root.");
}
if (!/#yd-dashboard-root\s*\{[^}]*font-family:\s*Roboto,/s.test(materialThemeSource)) {
  failures.push("Dashboard typography must remain scoped to the dashboard root.");
}

if (failures.length) {
  process.stderr.write(failures.map(item => "ERROR: " + item).join("\n") + "\n");
  process.exit(1);
}

process.stdout.write("Validated " + activeTools.length + " active tools, shared SVG icons, and core Cloudflare runtime modules.\n");
