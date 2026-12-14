import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = await fs.readFile(path.join(root, "CLOUDFLARE/public/runtime/core-settings-engine.js"), "utf8");
let stored = { userId: "Q-001", tools: {}, startPage: "tools", preferences: {} };
let writes = 0;
let failNext = false;
let permissionGranted = true;
const window = {
    YODAWY_API_ENGINE: {
        getFileContent: async () => JSON.stringify(stored),
        put: async (url, body) => {
            assert.equal(url, "/api/dashboard/settings");
            writes++;
            await new Promise(resolve => setTimeout(resolve, 8));
            if (failNext) {
                failNext = false;
                throw new Error("SIMULATED_WRITE_FAILURE");
            }
            stored = JSON.parse(JSON.stringify(body.settings));
            return { success: true, settings: JSON.parse(JSON.stringify(stored)) };
        }
    },
    YODAWY_AUTH_ENGINE: {
        getUserId: () => "Q-001",
        isAuthenticated: () => true,
        getRole: () => "USER"
    },
    YODAWY_PERMISSIONS_ENGINE: {
        isLoaded: () => true,
        canUse: () => permissionGranted
    }
};
vm.runInNewContext(source, { window, setTimeout });
const engine = window.YODAWY_SETTINGS_ENGINE;
await engine.load();

assert.equal(engine.getToolState("TOOL-019"), "ENABLED");
assert.equal(engine.getToolState("TOOL-004"), "DISABLED");
assert.equal(engine.resolveUserToolState({ "q-002": {} }, "Q-002", "TOOL-019"), "ENABLED");
assert.equal(engine.resolveUserToolState({ "q-002": {} }, "Q-002", "TOOL-004"), "DISABLED");
assert.equal(engine.resolveUserToolState({ "q-002": { "TOOL-019": "DISABLED" } }, "Q-002", "TOOL-019"), "DISABLED");
assert.equal(engine.resolveUserToolState({ "q-002": { "TOOL-004": "ENABLED" } }, "Q-002", "TOOL-004"), "ENABLED");

await Promise.all([
    engine.enableTool("TOOL-004"),
    engine.enableTool("TOOL-006"),
    engine.enableTool("TOOL-008")
]);
assert.equal(engine.isEnabled("TOOL-004"), true);
assert.equal(engine.isEnabled("TOOL-006"), true);
assert.equal(engine.isEnabled("TOOL-008"), true);
assert.equal(writes, 3);

const first = engine.enableTool("TOOL-014");
const snapshot = engine.getSettings();
snapshot.startPage = "overview";
const second = engine.save(snapshot);
await Promise.all([first, second]);
assert.equal(engine.isEnabled("TOOL-014"), true);
assert.equal(engine.getSettings().startPage, "overview");

const preferenceSnapshot = engine.getSettings();
const preferenceSave = engine.save({
    ...preferenceSnapshot,
    preferences: { ...preferenceSnapshot.preferences, testFlag: true }
});
const latestToolSave = engine.enableTool("TOOL-015");
await Promise.all([preferenceSave, latestToolSave]);
assert.equal(engine.getSettings().preferences.testFlag, true);
assert.equal(engine.isEnabled("TOOL-015"), true);

failNext = true;
await assert.rejects(engine.disableTool("TOOL-006"), /SIMULATED_WRITE_FAILURE/);
assert.equal(engine.isEnabled("TOOL-006"), true);
await engine.disableTool("TOOL-008");
assert.equal(engine.isEnabled("TOOL-008"), false);

permissionGranted = false;
await assert.rejects(engine.enableTool("TOOL-012"), /Tool permission is not granted/);
assert.equal(engine.isEnabled("TOOL-012"), false);

process.stdout.write("USER ENABLED settings tests passed: default states, case-insensitive user lookup, serialized writes, concurrent merge, failure recovery, and permission enforcement.\n");
