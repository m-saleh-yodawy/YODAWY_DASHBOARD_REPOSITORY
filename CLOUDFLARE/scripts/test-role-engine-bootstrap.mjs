import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = file => fs.readFile(path.join(root, file), "utf8");
const [cloud, bookmark, user, admin, superAdmin, messageText] = await Promise.all([
  read("public/cloud-bootstrap.js"),
  read("public/bookmark-bootstrap.js"),
  read("public/runtime/user-engine.js"),
  read("public/runtime/admin-engine.js"),
  read("public/runtime/super-admin-engine.js"),
  read("public/system-messages.json")
]);

for (const [name, source] of [["cloud", cloud], ["bookmark", bookmark]]) {
  assert.match(source, /RUNTIME_ASSET_UNAVAILABLE/);
  assert.match(source, /RUNTIME_ASSET_INVALID/);
  assert.match(source, /content-type/);
  assert.match(source, /ROLE_ENGINE_NOT_REGISTERED/);
  assert.match(source, /ROLE_ENGINE_INIT_MISSING/);
  assert.match(source, /ROLE_ENGINE_INIT_FAILED/);
  assert.match(source, /typeof engine\\.initialize === 'function'/);
  assert.match(source, /typeof YODAWY\\.init !== 'function'/);
}

assert.match(cloud, /__YD_CLOUD_BOOTSTRAP_PROMISE__/);
assert.match(bookmark, /__YD_BOOKMARK_BOOTSTRAP__/);

for (const [name, source, globalName, contextName] of [
  ["USER", user, "YODAWY_USER_ENGINE", "userEngine"],
  ["ADMIN", admin, "YODAWY_ADMIN_ENGINE", "adminEngine"],
  ["SUPER_ADMIN", superAdmin, "YODAWY_SUPER_ADMIN_ENGINE", "superAdminEngine"]
]) {
  assert.doesNotMatch(source, new RegExp("if\\\\s*\\\\(global\\\\." + globalName + "\\\\)\\\\s*return"));
  assert.match(source, new RegExp("global\\\\." + globalName + "\\\\s*=\\\\s*API"));
  assert.match(source, new RegExp("YODAWY\\\\." + contextName + "\\\\s*=\\\\s*API"));
  assert.match(source, /YODAWY\\.init = async \\(\\)/);
  assert.match(source, /return true;/);
}

const messages = JSON.parse(messageText).messages;
for (const code of [
  "RUNTIME_ASSET_UNAVAILABLE",
  "RUNTIME_ASSET_INVALID",
  "ROLE_ENGINE_NOT_REGISTERED",
  "ROLE_ENGINE_INIT_MISSING",
  "ROLE_ENGINE_INIT_FAILED"
]) {
  assert.ok(messages[code]?.title, "Missing error title: " + code);
  assert.ok(messages[code]?.message, "Missing error message: " + code);
}

process.stdout.write("Role engine bootstrap checks passed.\\n");
