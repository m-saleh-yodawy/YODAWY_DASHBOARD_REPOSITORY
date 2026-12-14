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
const validationRef = process.env.GITHUB_BASE_REF || process.env.GITHUB_REF || "refs/heads/develop";
const isDevelopmentValidation = validationRef === "develop" || validationRef === "refs/heads/develop" || validationRef.startsWith("refs/heads/feature/");
if (isDevelopmentValidation) {
  if (!settingsEngineSource.includes("const enqueueMutation") || !settingsEngineSource.includes("const mergeSettings") || !settingsEngineSource.includes("const resolveUserToolState")) failures.push("Personal settings engine is missing serialized updates or shared User Enabled state resolution.");
  if (!dashboardSourceForSettings.includes("resolveUserToolState?.(context.userSettings, userId, tool.id)")) failures.push("User Permissions does not use the same default-state resolver as the personal settings engine.");
  if (!dashboardSourceForSettings.includes("userToolSettings[tool.id]") || !dashboardSourceForSettings.includes("(tool.id === 'TOOL-019' ? 'ENABLED' : 'DISABLED')")) failures.push("User Permissions does not preserve User Enabled state during live UI updates or legacy engine sessions.");
  if (!dashboardSourceForSettings.includes("await context.api.refresh();")) failures.push("SUPER ADMIN User Enabled status is not refreshed after personal tool updates.");
}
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
if (stockTest.status !== 0) failures.push("Stock Checker regression tests failed: " + (stockTest.stderr || stockTest.stdout || "Unknown test failure").trim());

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
if (!stockSource.includes(".yd-stock-icon-host") || !stockSource.includes("#ms-stock-hzb-systray-button>.yd-stock-icon-host>i.fa-solid")) failures.push("Stock Checker Font Awesome icon positioning is missing.");
for (const [file, content] of [["tool-icons-engine.js", iconEngine], ["screenshot.js", screenshotSource]]) {
  if (/aria-hidden\\s*=\\s*["']true["']/i.test(content)) failures.push(file + ": aria-hidden=true is not allowed on icons.");
}

const odooSystrayIconEngine = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "tool-icons-engine.js"), "utf8");
if (!odooSystrayIconEngine.includes("const applyOdooSystrayStyle = item =>") || !odooSystrayIconEngine.includes("fontFamily:") || !odooSystrayIconEngine.includes("i.fa-solid.fa-cubes, i.fa-solid.fa-cart-shopping")) failures.push("Shared Odoo systray icon styling is missing.");
const toolsManager = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "core-tools-manager.js"), "utf8");
if (!toolsManager.includes("float: left !important;") || !toolsManager.includes("min-width: 34px !important;") || !toolsManager.includes("font-size: 14px !important;")) failures.push("Tools menu trigger does not match Odoo systray dimensions.");
const quantityWarningSource = await fs.readFile(path.join(toolsRoot, "alternative-quantity-warning.js"), "utf8");
const orderedSourceForScreenshot = await fs.readFile(path.join(toolsRoot, "ordered-by-warehouse.js"), "utf8");
const ctopiaSourceForScreenshot = await fs.readFile(path.join(toolsRoot, "ctopia-call.js"), "utf8");
if (!screenshotSource.includes("const cleanCapture=") || !screenshotSource.includes("data-yd-screenshotshot-exclude") || !screenshotSource.includes("data-yd-screenshot-exclude")) failures.push("Screenshot must use the clean capture flow and recognize both screenshot exclusion markers.");
if (!noItemsSource.includes("requesterToolId:TOOL_ID") || !noItemsSource.includes("coordinator.capture") || !noItemsSource.includes("stopRequested") || !noItemsSource.includes("SCREENSHOT_COORDINATOR_UNAVAILABLE")) failures.push("No Items Automation must use the central clean screenshot coordinator and safely honor stop requests.");
if (!toolsManager.includes("LEGACY_EXCLUDE_ATTR") || !toolsManager.includes("data-yd-screenshot-exclude") || !toolsManager.includes("pendingStops") || !toolsManager.includes("if (!await destroyTool(toolId)) return false;") || !toolsManager.includes("destroyAll: stopAll") || !toolsManager.includes("rebuildAll")) failures.push("Tools Manager must support unified clean screenshot exclusions and safe Destroy/Rebuild lifecycle controls.");
if (!quantityWarningSource.includes("screenshotBehavior:'pause-required'") || !orderedSourceForScreenshot.includes("screenshotBehavior: 'pause-required'") || !orderedSourceForScreenshot.includes("activeWorkers")) failures.push("Quantity Warning and Ordered By Warehouse must safely suspend before clean screenshot capture.");
if (!ctopiaSourceForScreenshot.includes("data-yd-screenshot-exclude") || !ctopiaSourceForScreenshot.includes("data-yd-ctopia-controls") || !ctopiaSourceForScreenshot.includes("screenshotBehavior: 'hide-only'")) failures.push("CTOPIA controls must be excluded without destroying active calls during screenshot capture.");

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
const developmentWorkflow = await fs.readFile(path.join(repoRoot, ".github", "workflows", "deploy-cloudflare-development.yml"), "utf8");
const loaderSource = await fs.readFile(path.join(cloudflareRoot, "tampermonkey-loader.js"), "utf8");
const cloudBootstrapSource = await fs.readFile(path.join(cloudflareRoot, "public", "cloud-bootstrap.js"), "utf8");
const siteAccess = JSON.parse(await fs.readFile(path.join(cloudflareRoot, "public", "site-access.json"), "utf8"));
const expectedHosts = ["odoo.yodawy.com", "portal.yodawy.com"];
const actualHosts = (siteAccess.sites || []).map(site => site.host).sort();
if (siteAccess.enabled !== true || JSON.stringify(actualHosts) !== JSON.stringify([...expectedHosts].sort()) || siteAccess.sites.some(site => site.enabled !== true || JSON.stringify(site.protocols) !== JSON.stringify(["https:"]) || JSON.stringify(site.paths) !== JSON.stringify(["/*"]))) failures.push("Site access must contain only enabled Odoo and Portal hosts.");
const loaderMatches = loaderSource.split("\n").map(line => line.trim()).filter(line => line.startsWith("// @match ")).map(line => line.slice(10).trim());
if (loaderMatches.length !== 2 || !loaderMatches.includes("https://odoo.yodawy.com/*") || !loaderMatches.includes("https://portal.yodawy.com/*")) failures.push("Loader must match Odoo and Portal only.");
if (["mini-screens.yodawy.com", "nicedeer.net", "i-care.globemedegypt.com"].some(host => developmentPreparation.includes(host) || cloudBootstrapSource.includes(host))) failures.push("DEV runtime still contains a third-party site integration.");
if (!developmentPreparation.includes('const expectedHosts = ["odoo.yodawy.com", "portal.yodawy.com"]')) failures.push("DEV preparation does not validate the two approved hosts.");
if (!developmentWorkflow.includes("https://odoo.yodawy.com") || !developmentWorkflow.includes("https://portal.yodawy.com") || !developmentWorkflow.includes("https://nicedeer.net") || !developmentWorkflow.includes("blocked_headers")) failures.push("DEV deployment must verify both approved CORS origins and reject other origins.");
if (workerSource.includes("mini-screens.yodawy.com") || workerSource.includes("nicedeer.net") || workerSource.includes("i-care.globemedegypt.com") || workerSource.includes("ALLOWED_ORIGINS")) failures.push("Worker CORS or site access contains a third-party host.");
if (!workerSource.includes('new Set(["https://odoo.yodawy.com", "https://portal.yodawy.com"])') || !workerSource.includes("SITE_HOST_SET")) failures.push("Worker host allowlist is not restricted to Odoo and Portal.");
if (["TOOL-007", "TOOL-021", "TOOL-022"].some(id => manifest.tools.find(tool => tool.id === id)?.enabled !== false)) failures.push("Tools targeting sites outside Odoo and Portal must be disabled.");
for (const tool of activeTools) if ((tool.matches || []).some(match => !["https://odoo.yodawy.com/", "https://portal.yodawy.com/"].some(host => match.startsWith(host)))) failures.push(tool.id + ": active tools may only target Odoo or Portal.");

const insuranceMigration = await fs.readFile(path.join(cloudflareRoot, "migrations", "0027_insurance_passwords.sql"), "utf8").catch(() => "");
if (!insuranceMigration.includes("CREATE TABLE insurance_password_defaults") || !insuranceMigration.includes("CREATE TABLE insurance_password_overrides")) failures.push("Insurance password migration is missing required credential tables.");
if (!workerSource.includes("INSURANCE_PASSWORD_PROVIDERS") || !workerSource.includes("encryptInsurancePassword") || !workerSource.includes("decryptInsurancePassword") || !workerSource.includes("UPDATE_INSURANCE_CREDENTIALS_ALL")) failures.push("Insurance credential API or encrypted shared-default workflow is missing.");
if (!workerSource.includes('"insurance_password_defaults"') || !workerSource.includes('"insurance_password_overrides"')) failures.push("DEV readiness check does not include insurance credential tables.");
const dashboardUIForPasswords = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "dashboard-ui.js"), "utf8");
const dashboardApiForPasswords = await fs.readFile(path.join(cloudflareRoot, "public", "runtime", "cloud-api-engine.js"), "utf8");
if (!dashboardUIForPasswords.includes("PASSWORDS") || !dashboardUIForPasswords.includes("renderPasswords") || !dashboardUIForPasswords.includes("apply-all-insurance-passwords") || !dashboardUIForPasswords.includes("data-password-accordion")) failures.push("PASSWORDS dashboard tab or its personal/shared credential controls are missing.");
if (!dashboardApiForPasswords.includes("getInsurancePasswords") || !dashboardApiForPasswords.includes("saveInsurancePassword") || !dashboardApiForPasswords.includes("resetInsurancePasswordToShared")) failures.push("Cloud API engine is missing insurance credential methods.");

const confirmationSource = await fs.readFile(path.join(toolsRoot, "confirmation-type.js"), "utf8").catch(() => "");
const confirmationWidthRules = confirmationSource.match(/#\$\{C\.I\}\{display:flex;flex:2 1 0%/g) || [];
if (confirmationWidthRules.length !== 2 || !confirmationSource.includes("max-width:68px")) failures.push("Confirmation Type: dedicated toolbar width or readable equal button sizing is missing.");

if (!confirmationSource.includes("findButtonBox()") || !confirmationSource.includes("nativeCount > 0") || !confirmationSource.includes("rect.width > 0")) failures.push("Confirmation Type: visible Odoo statistics toolbar selection is missing.");
if (!confirmationSource.includes("scheduleRender()") || !confirmationSource.includes("node.matches('.oe_button_box, .oe_stat_button')") || !confirmationSource.includes("container.parentElement !== box")) failures.push("Confirmation Type: toolbar reinjection after Odoo rerender is missing.");

const developmentPreparationSource = await fs.readFile(path.join(cloudflareRoot, "scripts", "prepare-development.mjs"), "utf8");

const productionDeploymentPath = path.join(repoRoot, ".github", "workflows", "sync-tools-to-cloudflare.yml");
const productionDeploymentSource = await fs.readFile(productionDeploymentPath, "utf8");
const developmentProjectPath = path.join(repoRoot, "DEVELOPMENT", "PROJECTS", "yodawy-multi-provider-approval.user.js");
const developmentProjectSource = await fs.readFile(developmentProjectPath, "utf8").catch(() => "");
const developmentDeploymentWorkflow = await fs.readFile(path.join(repoRoot, ".github", "workflows", "deploy-cloudflare-development.yml"), "utf8");
if (!developmentProjectSource.startsWith("// ==UserScript==")) failures.push("Multi Provider Approval must remain a standalone Tampermonkey project.");
for (const metadata of ["// @name         Yodawy - Multi Provider Approval", "// @version      1", "// @author       Mohamed Saleh", "// @match        https://mini-screens.yodawy.com/approval-task-view/*", "// @match        https://nicedeer.net/*", "// @match        https://pulse-egp.nextcarehealth.com/*"]) if (!developmentProjectSource.includes(metadata)) failures.push("Multi Provider Approval project metadata is missing: " + metadata);
if (!developmentProjectSource.includes("const mountDashboardButton =") || !developmentProjectSource.includes("#nav-wrapper") || !developmentProjectSource.includes("yd-mini-dashboard-link")) failures.push("Mini Screens Dashboard button is missing from Multi Provider Approval.");
if (!developmentProjectSource.includes("const DASHBOARD_URL = 'https://yodawy-dashboard.m-saleh-yodawy.workers.dev'")) failures.push("Multi Provider Approval must point to Production URL in canonical source so the DEV build can rewrite it safely.");
if (!developmentPreparationSource.includes('"DEVELOPMENT", "PROJECTS"') || !developmentPreparationSource.includes("yodawy-multi-provider-approval.user.js")) failures.push("DEV build does not copy the standalone project into its isolated assets.");
if (!developmentDeploymentWorkflow.includes('"DEVELOPMENT/**"')) failures.push("DEV project changes do not trigger a Development deployment.");
if (productionDeploymentSource.includes("DEVELOPMENT/PROJECTS") || productionDeploymentSource.includes("yodawy-multi-provider-approval.user.js")) failures.push("Development-only Multi Provider Approval is referenced by the Production deployment pipeline.");
if (!developmentPreparationSource.includes("databaseId.toLowerCase() === productionDatabaseId.toLowerCase()")) failures.push("DEV preparation does not reject the Production D1 database ID.");
if (!developmentPreparationSource.includes("yd-dev:'+key") || !developmentPreparationSource.includes("__YD_DEV_CLOUD_LOADER__") || !developmentPreparationSource.includes("__YD_CLOUD_LOADER__")) failures.push("DEV Loader does not isolate Tampermonkey session storage and mutually exclude Production.");
if (!cloudBootstrapSource.includes("installDevelopmentMutationGuard") || !cloudBootstrapSource.includes("DEV_ODOO_MUTATION_BLOCKED") || !cloudBootstrapSource.includes("DEV_ODOO_ACTION_BLOCKED")) failures.push("DEV runtime does not block direct Odoo writes and action calls.");
if (!cloudBootstrapSource.includes("isolateStorage('localStorage'") || !cloudBootstrapSource.includes("isolateStorage('sessionStorage'")) failures.push("DEV runtime does not isolate Odoo localStorage and sessionStorage.");
if (!cloudBootstrapSource.includes("safeMethods.has(rpcMethod)") || !cloudBootstrapSource.includes("DEV_EXTERNAL_MUTATION_BLOCKED")) failures.push("DEV runtime mutation allowlist or external Portal protection is missing.");
if (/^\s{2}push:/m.test(productionDeploymentSource)) failures.push("Production deployment must not run automatically on push.");
if (!productionDeploymentSource.includes("confirm_production") || !productionDeploymentSource.includes("github.event.inputs.confirm_production == 'YES'")) failures.push("Production deployment does not require an explicit dispatch confirmation.");
if (!productionDeploymentSource.includes("environment: production") || !productionDeploymentSource.includes('if [ -z "$CLOUDFLARE_D1_API_TOKEN" ]')) failures.push("Production deployment must require its protected environment and D1 credentials.");
if (await fs.access(path.join(repoRoot, ".github", "workflows", "deploy-cloudflare-worker.yml")).then(() => true).catch(() => false)) failures.push("The duplicate Production deployment workflow is still present.");
if (failures.length) {
  process.stderr.write(failures.map(item => "ERROR: " + item).join("\n") + "\n");
  process.exit(1);
}

process.stdout.write("Validated " + activeTools.length + " active tools, shared SVG icons, and core Cloudflare runtime modules.\n");
