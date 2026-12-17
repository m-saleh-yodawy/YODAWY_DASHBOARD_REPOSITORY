const encoder = new TextEncoder();
const ACCESS_TTL = 900;
const REFRESH_TTL = 2592000;
const CORE_SITE_CONFIGS = Object.freeze([
  { host: "odoo.yodawy.com", paths: ["/*"] },
  { host: "portal.yodawy.com", paths: ["/*"] }
]);
const DEVELOPMENT_SITE_CONFIGS = Object.freeze([
  { host: "mini-screens.yodawy.com", paths: ["/approval-task-view/*"] },
  { host: "nicedeer.net", paths: ["/*"] },
  { host: "pulse-egp.nextcarehealth.com", paths: ["/*"] },
  { host: "192.168.192.232", paths: ["/QCC/QCC.php*", "/QCC/WebRTCPhone/*"] }
]);
const getSiteConfigs = env => env?.YODAWY_ENVIRONMENT === "DEVELOPMENT" ? [...CORE_SITE_CONFIGS, ...DEVELOPMENT_SITE_CONFIGS] : [...CORE_SITE_CONFIGS];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
const hex = data => [...new Uint8Array(data)].map(value => value.toString(16).padStart(2, "0")).join("");
const digest = async value => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const randomToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map(value => value.toString(16).padStart(2, "0")).join("");
const passwordKey = async (password, salt) => {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const saltBytes = Uint8Array.from(salt.match(/.{2}/g), value => parseInt(value, 16));
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: 100000 }, material, 256));
};
const createPasswordHash = async password => { const salt = randomToken().slice(0, 32); return salt + ":" + await passwordKey(password, salt); };
const verifyPassword = async (password, stored) => {
  if (!stored || !stored.includes(":")) return false;
  const [salt, expected] = stored.split(":");
  const actual = await passwordKey(password, salt);
  return actual.length === expected.length && [...actual].every((value, index) => value === expected[index]);
};
const userPasswordKey = async env => {
  const secret = String(env.AUTH_SECRET || "");
  if (secret.length < 32) throw new Error("AUTH_SECRET_TOO_SHORT");
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: encoder.encode("YODAWY_DASHBOARD_PASSWORDS_V1"), info: encoder.encode("USER_PASSWORD_ENCRYPTION_V1") }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
};
const encryptUserPassword = async (env, password) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await userPasswordKey(env);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(password));
  return { iv: btoa(String.fromCharCode(...iv)), ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))) };
};
const decryptUserPassword = async (env, ciphertext, iv) => {
  const key = await userPasswordKey(env);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(atob(iv), char => char.charCodeAt(0)) }, key, Uint8Array.from(atob(ciphertext), char => char.charCodeAt(0)));
  return new TextDecoder().decode(plain);
};
const normalizePersonName = value => String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US").replace(/(^|[\s'’-])\p{L}/gu, char => char.toLocaleUpperCase("en-US"));
const buildPersonalRepository = (userId, name) => userId + "_" + name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const sign = async (payload, secret) => {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const body = btoa(String.fromCharCode(...encoder.encode(JSON.stringify(payload)))).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return body + "." + btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
};
const verifyAccess = async (token, secret) => {
  try {
    const [body, signature] = token.split(".");
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const raw = Uint8Array.from(atob(signature.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
    if (!await crypto.subtle.verify("HMAC", key, raw, encoder.encode(body))) return null;
    const payload = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/")));
    return payload.exp > Math.floor(Date.now() / 1000) ? payload : null;
  } catch { return null; }
};
// The Qtopia (QCC) page talks only to the CTOPIA call bridge routes. It is allowed there in every
// environment, so the bookmarklet works on QCC in Production without adding QCC to site access.
const QCC_ORIGIN = "https://192.168.192.232";
const allowedOrigin = (request, env) => {
  const origin = request.headers.get("origin") || "";
  if (origin === QCC_ORIGIN && new URL(request.url).pathname.startsWith("/api/ctopia/")) return origin;
  const origins = new Set(getSiteConfigs(env).map(site => "https://" + site.host));
  return origins.has(origin) ? origin : "";
};
const respond = (request, env, data, status = 200) => {
  const headers = new Headers(json(data, status).headers);
  const origin = allowedOrigin(request, env);
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-headers", "content-type, authorization, x-setup-secret");
    headers.set("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    headers.set("vary", "Origin");
  }
  return new Response(JSON.stringify(data), { status, headers });
};
const readBody = async request => { try { const value = await request.json(); return value && typeof value === "object" ? value : {}; } catch { return {}; } };
const readSiteAccessConfig = async env => ({ version: 1, enabled: true, sites: getSiteConfigs(env).map(site => ({ host: site.host, enabled: true, protocols: ["https:"], paths: [...site.paths] })) });
const issueSession = async (env, user, request) => {
  const now = Math.floor(Date.now() / 1000);
  const refresh = randomToken();
  const sessionId = randomToken();
  await env.DB.prepare("INSERT INTO sessions (session_id_hash, user_id, expires_at, created_at, last_seen_at, refresh_token_hash, device_label) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(await digest(sessionId), user.user_id, now + REFRESH_TTL, now, now, await digest(refresh), (request.headers.get("user-agent") || "").slice(0, 160)).run();
  return { accessToken: await sign({ sub: user.user_id, role: user.role, exp: now + ACCESS_TTL, sid: sessionId }, env.AUTH_SECRET), refreshToken: refresh, expiresIn: ACCESS_TTL, user: { id: user.user_id, name: user.name, role: user.role, repository: user.personal_repository || "" } };
};
const authenticate = async (request, env) => {
  const token = (request.headers.get("authorization") || "").replace("Bearer ", "").trim();
  if (!token) return null;
  const payload = await verifyAccess(token, env.AUTH_SECRET);
  if (!payload) return null;
  const session = await env.DB.prepare("SELECT s.session_id_hash, u.user_id, u.name, u.role, u.status, u.personal_repository FROM sessions s JOIN users u ON u.user_id = s.user_id WHERE s.session_id_hash = ? AND s.user_id = ? AND s.expires_at > ? AND s.revoked_at IS NULL").bind(await digest(payload.sid), payload.sub, Math.floor(Date.now() / 1000)).first();
  return session && session.status === "Active" ? session : null;
};
const authRoutes = async (request, env, path) => {
  if (!env.AUTH_SECRET) return respond(request, env, { success: false, error: "AUTH_NOT_CONFIGURED" }, 503);
  if (path === "/api/auth/setup-password" && request.method === "POST") {
    const body = await readBody(request);
    const setupSecret = String(request.headers.get("x-setup-secret") || "");
    const userId = String(body.username || "").trim().toUpperCase();
    const password = String(body.password || "");
    if (!env.SETUP_SECRET || setupSecret !== env.SETUP_SECRET) return respond(request, env, { success: false, error: "SETUP_FORBIDDEN" }, 403);
    if (!/^Q-[0-9]{3,}$/.test(userId) || !password) return respond(request, env, { success: false, error: "INVALID_SETUP_DATA" }, 400);
    const hash = await createPasswordHash(password);
    const encrypted = await encryptUserPassword(env, password);
    const result = await env.DB.prepare("UPDATE users SET password_hash = ?, password_ciphertext = ?, password_encryption_iv = ?, password_changed_at = ? WHERE user_id = ? AND status = 'Active' AND password_hash IS NULL").bind(hash, encrypted.ciphertext, encrypted.iv, Math.floor(Date.now() / 1000), userId).run();
    return result.meta?.changes === 1 ? respond(request, env, { success: true, userId }) : respond(request, env, { success: false, error: "USER_ALREADY_INITIALIZED_OR_NOT_FOUND" }, 409);
  }
  if (path === "/api/auth/login" && request.method === "POST") {
    const body = await readBody(request);
    const userId = String(body.username || "").trim().toUpperCase();
    const password = String(body.password || "");
    if (!/^Q-[0-9]{3,}$/i.test(userId) || !password) return respond(request, env, { success: false, error: "INVALID_CREDENTIALS" }, 400);
    const user = await env.DB.prepare("SELECT * FROM users WHERE user_id = ?").bind(userId).first();
    const now = Math.floor(Date.now() / 1000);
    if (!user || user.status !== "Active" || user.locked_until > now || !user.password_hash || !await verifyPassword(password, user.password_hash)) {
      if (user) await env.DB.prepare("UPDATE users SET failed_login_count = failed_login_count + 1, locked_until = CASE WHEN failed_login_count + 1 >= 8 THEN ? ELSE locked_until END WHERE user_id = ?").bind(now + 900, userId).run();
      return respond(request, env, { success: false, error: "INVALID_CREDENTIALS" }, 401);
    }
    await env.DB.prepare("UPDATE users SET failed_login_count = 0, locked_until = 0 WHERE user_id = ?").bind(userId).run();
    const session = await issueSession(env, user, request);
    try {
      await env.DB.prepare("INSERT INTO user_activity_logs (user_id, actor_id, event_type, details_json, created_at) VALUES (?, ?, 'LOGIN', ?, ?)").bind(user.user_id, user.user_id, JSON.stringify({ deviceLabel: (request.headers.get("user-agent") || "").slice(0, 160) }), new Date().toISOString()).run();
    } catch {}
    return respond(request, env, { success: true, ...session });
  }
  if (path === "/api/auth/refresh" && request.method === "POST") {
    const token = String((await readBody(request)).refreshToken || "");
    if (!/^[a-f0-9]{64}$/.test(token)) return respond(request, env, { success: false, error: "SESSION_INVALID" }, 401);
    const now = Math.floor(Date.now() / 1000);
    const session = await env.DB.prepare("SELECT s.session_id_hash, s.user_id, u.name, u.role, u.status, u.personal_repository FROM sessions s JOIN users u ON u.user_id = s.user_id WHERE s.refresh_token_hash = ? AND s.expires_at > ? AND s.revoked_at IS NULL").bind(await digest(token), now).first();
    if (!session || session.status !== "Active") return respond(request, env, { success: false, error: "SESSION_INVALID" }, 401);
    await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE session_id_hash = ?").bind(now, session.session_id_hash).run();
    return respond(request, env, { success: true, ...(await issueSession(env, session, request)) });
  }
  if (path === "/api/auth/me" && request.method === "GET") {
    const user = await authenticate(request, env);
    return user ? respond(request, env, { success: true, user: { id: user.user_id, name: user.name, role: user.role } }) : respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
  }
  if (path === "/api/auth/change-password" && request.method === "POST") {
    const user = await authenticate(request, env);
    if (!user) return respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
    const body = await readBody(request);
    const next = String(body.newPassword || "");
    if (!next) return respond(request, env, { success: false, error: "PASSWORD_REQUIRED" }, 400);
    const record = await env.DB.prepare("SELECT password_hash FROM users WHERE user_id = ?").bind(user.user_id).first();
    if (!await verifyPassword(String(body.currentPassword || ""), record?.password_hash)) return respond(request, env, { success: false, error: "CURRENT_PASSWORD_INVALID" }, 401);
    const hash = await createPasswordHash(next);
    const encrypted = await encryptUserPassword(env, next);
    const now = Math.floor(Date.now() / 1000);
    await env.DB.batch([env.DB.prepare("UPDATE users SET password_hash = ?, password_ciphertext = ?, password_encryption_iv = ?, password_changed_at = ?, failed_login_count = 0, locked_until = 0 WHERE user_id = ?").bind(hash, encrypted.ciphertext, encrypted.iv, now, user.user_id), env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(now, user.user_id)]);
    return respond(request, env, { success: true, message: "PASSWORD_CHANGED" });
  }
  if (path === "/api/auth/logout" && request.method === "POST") {
    const user = await authenticate(request, env);
    if (user) {
      const timestamp = Math.floor(Date.now() / 1000);
      try {
        await env.DB.prepare("INSERT INTO user_activity_logs (user_id, actor_id, event_type, details_json, created_at) VALUES (?, ?, 'LOGOUT', '{}', ?)").bind(user.user_id, user.user_id, new Date(timestamp * 1000).toISOString()).run();
      } catch {}
      await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE session_id_hash = ?").bind(timestamp, user.session_id_hash).run();
    }
    return respond(request, env, { success: true });
  }
  return null;
};


const portalAccountKey = async env => {
  const raw = String(env.PORTALS_ENCRYPTION_KEY || "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) throw new Error("PORTAL_ACCOUNTS_KEY_NOT_CONFIGURED");
  const bytes = Uint8Array.from(atob(raw.replace(/-/g, "+").replace(/_/g, "/") + "="), char => char.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("PORTAL_ACCOUNTS_KEY_INVALID");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
};
const encryptPortalPassword = async (env, password) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await portalAccountKey(env);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(password));
  return { iv: btoa(String.fromCharCode(...iv)), ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))) };
};
const decryptPortalPassword = async (env, ciphertext, iv) => {
  const key = await portalAccountKey(env);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(atob(iv), char => char.charCodeAt(0)) }, key, Uint8Array.from(atob(ciphertext), char => char.charCodeAt(0)));
  return new TextDecoder().decode(plain);
};
const INSURANCE_PASSWORD_PROVIDERS = Object.freeze(["NICE_DEER", "I_CARE", "PULSE"]);
const insurancePasswordKey = async env => {
  const raw = String(env.PORTALS_ENCRYPTION_KEY || "");
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) throw new Error("INSURANCE_PASSWORD_KEY_NOT_CONFIGURED");
  const bytes = Uint8Array.from(atob(raw.replace(/-/g, "+").replace(/_/g, "/") + "="), char => char.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("INSURANCE_PASSWORD_KEY_INVALID");
  const material = await crypto.subtle.importKey("raw", bytes, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: encoder.encode("YODAWY_DASHBOARD_INSURANCE_V1"), info: encoder.encode("INSURANCE_PASSWORD_ENCRYPTION_V1") }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
};
const encryptInsurancePassword = async (env, password) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await insurancePasswordKey(env);
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(password));
  return { iv: btoa(String.fromCharCode(...iv)), ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))) };
};
const decryptInsurancePassword = async (env, ciphertext, iv) => {
  const key = await insurancePasswordKey(env);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Uint8Array.from(atob(iv), char => char.charCodeAt(0)) }, key, Uint8Array.from(atob(ciphertext), char => char.charCodeAt(0)));
  return new TextDecoder().decode(plain);
};

const portalAccountRoutes = async (request, env, path) => {
  const actor = await authenticate(request, env);
  if (!actor) return respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
  const isSuper = actor.role === "SUPER_ADMIN";
  const now = new Date().toISOString();
  const forbidden = () => respond(request, env, { success: false, error: "FORBIDDEN" }, 403);
  const normalizeOdooKey = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s*\(\d+\)\s*$/, "").replace(/[^a-z0-9]/g, "");
  const upstreamGraphql = async (url, query, variables = {}, operationName = "") => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "origin": "https://portal.yodawy.com",
          "referer": "https://portal.yodawy.com/"
        },
        body: JSON.stringify({ operationName, query, variables }),
        signal: controller.signal
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || data.errors?.length) throw new Error("UPSTREAM_GRAPHQL_FAILED");
      return data.data || {};
    } finally {
      clearTimeout(timeout);
    }
  };
  if (path === "/api/open-erx/accounts" && request.method === "POST") {
    const body = await readBody(request);
    const requestedKey = normalizeOdooKey(body.odooKey);
    if (!requestedKey) return respond(request, env, { success: false, error: "INVALID_ODOO_KEY" }, 400);
    const rows = await env.DB.prepare("SELECT account_id, account_type, label, username, odoo_key FROM portal_accounts WHERE owner_user_id = ? AND provider = 'PORTAL' AND enabled = 1 AND odoo_key IS NOT NULL AND account_type IN ('PERSONAL', 'NON-PERSONAL') ORDER BY account_type, label").bind(actor.user_id).all();
    const accounts = (rows.results || []).filter(row => normalizeOdooKey(row.odoo_key) === requestedKey).map(row => ({
      id: row.account_id,
      accountType: row.account_type,
      label: row.label,
      username: row.username,
      odooKey: row.odoo_key
    }));
    return respond(request, env, { success: true, accounts });
  }
  if (path === "/api/open-erx/split/graphql" && request.method === "POST") {
    const body = await readBody(request);
    const accountId = String(body.accountId || "").trim();
    const operationName = String(body.operationName || "").trim();
    const query = String(body.query || "");
    const variables = body.variables && typeof body.variables === "object" && !Array.isArray(body.variables) ? body.variables : {};
    const allowedOperations = new Set(["GetOdooPayerCorporate", "InsuranceAgencyPrescription", "GetPrescriptionDetails", "addNewChronicPrescription"]);
    const declaredOperation = query.match(/\b(?:query|mutation)\s+([A-Za-z0-9_]+)/)?.[1] || "";
    if (!/^PA-[A-Z0-9]{8,32}$/.test(accountId) || !allowedOperations.has(operationName) || declaredOperation !== operationName || query.length > 30000) return respond(request, env, { success: false, status: 400, error: "INVALID_SPLIT_GRAPHQL_REQUEST" });
    if (operationName === "addNewChronicPrescription" && (!variables.input || typeof variables.input !== "object" || !Array.isArray(variables.input.medications) || variables.input.isChronic !== true || !Array.isArray(variables.input.tags) || !variables.input.tags.includes("SPLIT"))) return respond(request, env, { success: false, status: 400, error: "INVALID_SPLIT_INPUT" });
    const account = await env.DB.prepare("SELECT account_id, username, encrypted_password, encryption_iv FROM portal_accounts WHERE account_id = ? AND owner_user_id = ? AND provider = 'PORTAL' AND enabled = 1").bind(accountId, actor.user_id).first();
    if (!account) return respond(request, env, { success: false, status: 403, error: "FORBIDDEN" });
    let password;
    try { password = await decryptPortalPassword(env, account.encrypted_password, account.encryption_iv); } catch { return respond(request, env, { success: false, status: 503, error: "PORTAL_CREDENTIALS_UNAVAILABLE" }); }
    const loginQuery = "query Index {ViewerQuery {...F0}} fragment F0 on Viewer {_SplitLogin:CallCenterLogIn(username:" + JSON.stringify(account.username) + ",password:" + JSON.stringify(password) + ") {token,id,groupId,isAdmin,isKsysAdmin,userName,groupName,branchId,insuranceAgencyId,agentType,insuranceAgencyName,channel,newPharmacyPortal}}";
    let loginData;
    try {
      loginData = await upstreamGraphql("https://aws.yodawy.com/MobileWCF.svc/api/secure/GraphQl", loginQuery, {}, "Index");
    } catch {
      password = "";
      return respond(request, env, { success: false, status: 502, error: "PORTAL_LOGIN_REQUEST_FAILED" });
    }
    password = "";
    const login = loginData?.ViewerQuery?._SplitLogin;
    if (!login?.token || !login?.insuranceAgencyId || !login?.agentType) return respond(request, env, { success: false, status: 401, error: "PORTAL_LOGIN_FAILED" });
    if (operationName === "InsuranceAgencyPrescription") {
      variables.filter = {
        ...(variables.filter || {}),
        AgencyId: String(login.insuranceAgencyId),
        AgentType: String(login.agentType),
        BranchId: String(login.branchId || ""),
        PharmacyId: ""
      };
    }
    if (operationName === "addNewChronicPrescription") {
      if (env.YODAWY_ENVIRONMENT === "DEVELOPMENT" && env.DEV_ALLOW_EXTERNAL_MUTATIONS !== "true") {
        return respond(request, env, { success: false, status: 403, error: "DEV_EXTERNAL_MUTATION_DISABLED", message: "External Portal mutations are disabled by default in DEVELOPMENT." }, 403);
      }
      variables.input = {
        ...variables.input,
        insuranceCompanyId: String(login.insuranceAgencyId),
        branchId: String(login.branchId || ""),
        groupId: String(login.groupId || "")
      };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch("https://chronicapi.yodawy.com/graphql", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "authorization": "Bearer " + login.token,
          "origin": "https://portal.yodawy.com",
          "referer": "https://portal.yodawy.com/"
        },
        body: JSON.stringify({ operationName, query, variables }),
        signal: controller.signal
      });
      const raw = await response.text().catch(() => "");
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch {}
      const errors = Array.isArray(data?.errors) ? data.errors.map(error => ({
        message: String(error?.message || "GraphQL error").slice(0, 300),
        code: error?.extensions?.code || null,
        path: Array.isArray(error?.path) ? error.path.join(".").slice(0, 200) : null
      })) : [];
      if (!response.ok || !data || errors.length || !data.data) {
        const status = response.status || (errors.length ? 422 : 502);
        return respond(request, env, {
          success: false,
          status,
          error: status === 401 ? "PORTAL_API_UNAUTHORIZED" : "PORTAL_GRAPHQL_FAILED",
          details: {
            operation: operationName,
            status: response.status,
            statusText: String(response.statusText || "").slice(0, 120),
            contentType: response.headers.get("content-type") || "",
            errors,
            response: data ? "" : raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400)
          }
        });
      }
      return respond(request, env, { success: true, data: data.data });
    } catch (error) {
      return respond(request, env, { success: false, status: 502, error: error?.name === "AbortError" ? "PORTAL_GRAPHQL_TIMEOUT" : "PORTAL_GRAPHQL_REQUEST_FAILED" });
    } finally {
      clearTimeout(timeout);
      login.token = "";
    }
  }
  if (path === "/api/open-erx/edit" && request.method === "POST") {
    const body = await readBody(request);
    const accountId = String(body.accountId || "").trim();
    const prescriptionId = String(body.prescriptionId || "").trim();
    const action = String(body.action || "").trim();
    if (!/^PA-[A-Z0-9]{8,32}$/.test(accountId) || !["search","validate","save","details"].includes(action) || (action !== "search" && (!prescriptionId || prescriptionId.length > 128))) return respond(request, env, { success: false, error: action === "search" ? "INVALID_ERX_EDIT_ACCOUNT" : "INVALID_ERX_EDIT_REQUEST" }, 400);
    const account = await env.DB.prepare("SELECT account_id, label, odoo_key, username, encrypted_password, encryption_iv FROM portal_accounts WHERE account_id = ? AND owner_user_id = ? AND provider = 'PORTAL' AND enabled = 1").bind(accountId, actor.user_id).first();
    if (!account) return forbidden();
    let password;
    try { password = await decryptPortalPassword(env, account.encrypted_password, account.encryption_iv); } catch { return respond(request, env, { success: false, error: "PORTAL_CREDENTIALS_UNAVAILABLE" }, 503); }
    const loginQuery = "query Index {ViewerQuery {...F0}} fragment F0 on Viewer {_OpenErxLogin:CallCenterLogIn(username:" + JSON.stringify(account.username) + ",password:" + JSON.stringify(password) + ") {token,id,groupId,isAdmin,isKsysAdmin,userName,groupName,branchId,insuranceAgencyId,agentType,insuranceAgencyName,channel,newPharmacyPortal}}";
    let login;
    try { login = (await upstreamGraphql("https://aws.yodawy.com/MobileWCF.svc/api/secure/GraphQl", loginQuery, {}, "Index"))?.ViewerQuery?._OpenErxLogin; } catch { password = ""; return respond(request, env, { success: false, error: "PORTAL_LOGIN_REQUEST_FAILED" }, 502); }
    password = "";
    if (!login?.token || !login?.insuranceAgencyId || !login?.agentType) return respond(request, env, { success: false, error: "PORTAL_LOGIN_FAILED" }, 401);
    const gql = async (operationName, query, variables = {}) => {
      const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 18000);
      try { const response = await fetch("https://chronicapi.yodawy.com/graphql", { method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer " + login.token, "origin": "https://portal.yodawy.com", "referer": "https://portal.yodawy.com/" }, body: JSON.stringify({ operationName, query, variables }), signal: controller.signal }); const raw = await response.text().catch(() => ""); let data = null; try { data = raw ? JSON.parse(raw) : null; } catch {} const errors = Array.isArray(data?.errors) ? data.errors.map(e => ({ message: String(e?.message || "GraphQL error").slice(0,300), code: e?.extensions?.code || null, path: Array.isArray(e?.path) ? e.path.join(".").slice(0,200) : null, reason: String(e?.extensions?.exception?.message || e?.extensions?.originalError?.message || "").slice(0,300) || null, exception: String(e?.extensions?.exception?.name || e?.extensions?.exception?.type || "").slice(0,120) || null, stack: Array.isArray(e?.extensions?.exception?.stacktrace) ? e.extensions.exception.stacktrace.slice(0,4).map(x => String(x).slice(0,240)) : null })) : []; if (!response.ok || !data || errors.length || !data.data) { const error = new Error("CHRONIC_GRAPHQL_FAILED"); error.details = { operation: operationName, status: response.status, statusText: String(response.statusText || "").slice(0,120), contentType: response.headers.get("content-type") || "", message: String(data?.message || data?.error || "").slice(0,300), errors, response: data ? "" : raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0,500) }; throw error; } return data.data; } finally { clearTimeout(timeout); }
    };
    try {
      if (action === "search") {
        const query = "query GetUniversalDrugs($filter: SearchFilter!) { GetUniversalDrugs(filter: $filter) { id drugName drugNameandForm form subform price mainQuantity subformQuantity mainForm { name } drug_dosage_form_id subformSoldInPart drugSubForm { name } medicalFormKey medicalForm } }";
        const result = await gql("GetUniversalDrugs", query, { filter: { InsuranceAgencyId: login.insuranceAgencyId, Text: String(body.text || "").slice(0,100) } });
        login.token = "";
        return respond(request, env, { success: true, drugs: result.GetUniversalDrugs || [] });
      }
      if (action === "validate") {
        const query = "query CheckEditMatchingPrescription($input: PrescriptionEditCheck!) { CheckEditMatchingPrescription(input: $input) { message isSuccess } }";
        const result = await gql("CheckEditMatchingPrescription", query, { input: { PrescriptionId: prescriptionId, Medications: Array.isArray(body.medications) ? body.medications : [] } });
        login.token = "";
        return respond(request, env, { success: true, validation: result.CheckEditMatchingPrescription || null });
      }
      if (action === "save") {
        if (env.YODAWY_ENVIRONMENT === "DEVELOPMENT" && env.DEV_ALLOW_EXTERNAL_MUTATIONS !== "true") {
          login.token = "";
          return respond(request, env, { success: false, error: "DEV_EXTERNAL_MUTATION_DISABLED", message: "External Portal mutations are disabled by default in DEVELOPMENT." }, 403);
        }
        const query = "mutation example ($input:PrescriptionEditInput!) { UpdatePrescriptionMedicationsQuantities(input:$input) { isSuccess message } }";
        const medications = (Array.isArray(body.medications) ? body.medications : []).map((item, index) => ({
          DrugId: String(item.DrugId || ""),
          Quantity: Number(item.Quantity),
          ReplacementId: "",
          ReplacementIndex: -1,
          DeleteIt: Boolean(item.DeleteIt),
          AddIt: Boolean(item.AddIt),
          QuantityType: String(item.QuantityType || "SUB"),
          Index: Number.isInteger(Number(item.Index)) ? Number(item.Index) : index
        }));
        if (!medications.length || medications.some(item => !item.DrugId || !Number.isInteger(item.Quantity) || item.Quantity < 1)) throw new Error("INVALID_PRESCRIPTION_CHANGES");
        const normalizeAmount = value => Number.isFinite(Number(value)) ? String(Number(value)) : "0";
        const input = { PrescriptionId: prescriptionId, Medications: medications, MaxAmount: normalizeAmount(body.MaxAmount), CoPayment: normalizeAmount(body.CoPayment), Note: body.Note ?? null, Diagnosis: Array.isArray(body.Diagnosis) ? body.Diagnosis : [], ApprovalNumber: String(body.ApprovalNumber ?? "") };
        const result = await gql(null, query, { input });
        login.token = "";
        return respond(request, env, { success: true, result: result.UpdatePrescriptionMedicationsQuantities || null });
      }
      const query = "query EditPrescriptionDetails { GetPrescriptionDetails(ePrescriptionId:" + JSON.stringify(prescriptionId) + ") { id Medications { DrugId DrugName Form SubForm { id Name } Quantity IsDisposed DisposedQuantity Price ActiveIngred DrugForm { id Key Name } SubFormQuantity QuantityType SubformSoldInPart FormSoldInPart FormQuantity MainForm Note CombinedSentence DrugTotal IsRejected DispensePrice MRFHIRReference Drug_Dosage_Form_Id } CoPayment Note ApprovalNumber IssuingDate IsChronic Tags RelativeDocumentId ApprovalResponse DisposingMaxValue BranchId BranchName DoctorName Source PrescriptionSerial ClaimFormType InsuranceCardNumber PatientNameEn PatientName CreationDate ExpiryDate PrescriptionNumber StartDate MobileNumber Status { id StatusName } FHIRReference } }";
      const result = await gql("EditPrescriptionDetails", query);
      login.token = "";
      const details = result.GetPrescriptionDetails;
      return respond(request, env, { success: true, prescription: details ? {
        id: details.id,
        formNumber: details.FHIRReference,
        prescriptionNumber: details.PrescriptionNumber,
        doctorName: details.DoctorName,
        creationDate: details.CreationDate,
        expiryDate: details.ExpiryDate,
        startDate: details.StartDate,
        status: details.Status?.StatusName || "",
        coPayment: details.CoPayment,
        disposingMaxValue: details.DisposingMaxValue,
        approvalNumber: details.ApprovalNumber,
        note: details.Note,
        mobileNumber: details.MobileNumber || "",
        dateOfBirth: details.DateOfBirth || "",
        insuranceCardNumber: details.InsuranceCardNumber || "",
        branchName: details.BranchName || "",
        source: details.Source,
        approvalResponse: details.ApprovalResponse || "",
        isChronic: Boolean(details.IsChronic),
        medications: Array.isArray(details.Medications) ? details.Medications : []
      } : null });
    } catch (error) {
      login.token = "";
      return respond(request, env, { success: false, error: error.message || "ERX_EDIT_REQUEST_FAILED", ...(error.details ? { details: error.details } : {}) }, 502);
    }
  }
  if (path === "/api/open-erx/run" && request.method === "POST") {
    const body = await readBody(request);
    const accountId = String(body.accountId || "").trim();
    const cardNumber = String(body.cardNumber || "").trim();
    const prescriptionId = String(body.prescriptionId || "").trim();
    if (!/^PA-[A-Z0-9]{8,32}$/.test(accountId) || !cardNumber || cardNumber.length > 80 || !prescriptionId) return respond(request, env, { success: false, error: "INVALID_OPEN_ERX_REQUEST" }, 400);
    const account = await env.DB.prepare("SELECT account_id, account_type, label, username, odoo_key, encrypted_password, encryption_iv FROM portal_accounts WHERE account_id = ? AND owner_user_id = ? AND provider = 'PORTAL' AND enabled = 1 AND odoo_key IS NOT NULL AND account_type IN ('PERSONAL', 'NON-PERSONAL')").bind(accountId, actor.user_id).first();
    if (!account) return forbidden();
    let password;
    try {
      password = await decryptPortalPassword(env, account.encrypted_password, account.encryption_iv);
    } catch {
      return respond(request, env, { success: false, error: "PORTAL_CREDENTIALS_UNAVAILABLE" }, 503);
    }
    const loginQuery = "query Index {ViewerQuery {...F0}} fragment F0 on Viewer {_OpenErxLogin:CallCenterLogIn(username:" + JSON.stringify(account.username) + ",password:" + JSON.stringify(password) + ") {token,id,groupId,isAdmin,isKsysAdmin,userName,groupName,branchId,insuranceAgencyId,agentType,insuranceAgencyName,channel,newPharmacyPortal}}";
    let login;
    try {
      const data = await upstreamGraphql("https://aws.yodawy.com/MobileWCF.svc/api/secure/GraphQl", loginQuery, {}, "Index");
      login = data?.ViewerQuery?._OpenErxLogin;
    } catch {
      password = "";
      return respond(request, env, { success: false, error: "PORTAL_LOGIN_REQUEST_FAILED" }, 502);
    }
    password = "";
    if (!login?.token || !login?.insuranceAgencyId || !login?.agentType) return respond(request, env, { success: false, error: "PORTAL_LOGIN_FAILED" }, 401);
    const chronicGraphql = async (operationName, query, variables = {}) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 18000);
      try {
        const response = await fetch("https://chronicapi.yodawy.com/graphql", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "authorization": "Bearer " + login.token,
            "origin": "https://portal.yodawy.com",
            "referer": "https://portal.yodawy.com/"
          },
          body: JSON.stringify({ operationName, query, variables }),
          signal: controller.signal
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data || data.errors?.length) throw new Error("CHRONIC_GRAPHQL_FAILED");
        return data.data || {};
      } finally {
        clearTimeout(timeout);
      }
    };
    const filter = {
      AgencyId: login.insuranceAgencyId,
      CardNumber: cardNumber,
      AgentType: String(login.agentType),
      BranchId: String(login.branchId),
      PharmacyId: ""
    };
    let validation;
    try {
      const query = "query CheckCardNumberValidation($filter: AgencyPrescriptionsFilterInput!) { CheckCardNumberValidation(filter: $filter) { isSuccess message model { PatientName DateofBirth MobileNumber __typename } __typename } }";
      const result = await chronicGraphql("CheckCardNumberValidation", query, { filter });
      validation = result?.CheckCardNumberValidation;
    } catch {
      login.token = "";
      return respond(request, env, { success: false, error: "CARD_VALIDATION_REQUEST_FAILED" }, 502);
    }
    if (!validation?.isSuccess) {
      login.token = "";
      return respond(request, env, { success: false, error: "CARD_NUMBER_NOT_VALID", message: String(validation?.message || "Card number was not accepted.") }, 422);
    }
    const matchedId = String(body.prescriptionId || "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(matchedId)) {
      login.token = "";
      return respond(request, env, { success: false, error: "INVALID_PRESCRIPTION_ID" }, 400);
    }
    const detailsQuery = "query OpenErxPrescriptionDetails { GetPrescriptionDetails(ePrescriptionId: " + JSON.stringify(matchedId) + ") { id Medications { DrugId DrugName Form SubForm { id Name } Quantity IsDisposed DisposedQuantity Price ActiveIngred DrugForm { id Key Name } SubFormQuantity QuantityType SubformSoldInPart FormSoldInPart FormQuantity MainForm Note CombinedSentence DrugTotal IsRejected DispensePrice MRFHIRReference Drug_Dosage_Form_Id } CoPayment Note ApprovalNumber IssuingDate IsChronic Tags RelativeDocumentId ApprovalResponse DisposingMaxValue DateOfBirth BranchId BranchName DoctorName Location { coordinates } Source PrescriptionSerial ClaimFormType InsuranceCardNumber PatientNameEn PatientName CreationDate ExpiryDate PrescriptionNumber StartDate MobileNumber Status { id StatusName } FHIRReference } }";
    let details;
    try {
      const result = await chronicGraphql("OpenErxPrescriptionDetails", detailsQuery);
      details = result?.GetPrescriptionDetails;
    } catch {
      login.token = "";
      return respond(request, env, { success: false, error: "PRESCRIPTION_DETAILS_FAILED" }, 502);
    }
    login.token = "";
    if (!details || ![details.id, details.FHIRReference, details.PrescriptionNumber, details.PrescriptionSerial].some(value => normalizeOdooKey(value) === normalizeOdooKey(matchedId))) return respond(request, env, { success: false, error: "PRESCRIPTION_REFERENCE_MISMATCH" }, 409);
    return respond(request, env, {
      success: true,
      account: { id: account.account_id, label: account.label, username: account.username, accountType: account.account_type, odooKey: account.odoo_key },
      patient: { name: details.PatientName || details.PatientNameEn || "", mobileNumber: details.MobileNumber || "", dateOfBirth: details.DateOfBirth || "" },
      prescription: {
        id: details.id,
        formNumber: details.FHIRReference,
        prescriptionNumber: details.PrescriptionNumber,
        doctorName: details.DoctorName,
        creationDate: details.CreationDate,
        expiryDate: details.ExpiryDate,
        startDate: details.StartDate,
        status: details.Status?.StatusName || "",
        coPayment: details.CoPayment,
        disposingMaxValue: details.DisposingMaxValue,
        approvalNumber: details.ApprovalNumber,
        note: details.Note,
        mobileNumber: details.MobileNumber || "",
        dateOfBirth: details.DateOfBirth || "",
        insuranceCardNumber: details.InsuranceCardNumber || cardNumber,
        branchName: details.BranchName || "",
        source: details.Source,
        approvalResponse: details.ApprovalResponse || "",
        isChronic: Boolean(details.IsChronic),
        medications: Array.isArray(details.Medications) ? details.Medications : []
      }
    });
  }
  if (path === "/api/portal-accounts" && request.method === "GET") {
    const requestedUserId = String(new URL(request.url).searchParams.get("userId") || "").trim().toUpperCase();
    const targetUserId = requestedUserId || actor.user_id;
    if (targetUserId !== actor.user_id && !isSuper) return forbidden();
    if (!/^Q-[0-9]{3,}$/.test(targetUserId) || !await env.DB.prepare("SELECT 1 FROM users WHERE user_id = ? AND status = 'Active'").bind(targetUserId).first()) return respond(request, env, { success: false, error: "INVALID_ACCOUNT_TARGET" }, 400);
    const rows = await env.DB.prepare("SELECT account_id, provider, account_type, label, username, odoo_key, encrypted_password, encryption_iv FROM portal_accounts WHERE owner_user_id = ? AND enabled = 1 ORDER BY account_type, odoo_key, label").bind(targetUserId).all();
    try {
      const accounts = await Promise.all((rows.results || []).map(async row => ({
        id: row.account_id,
        provider: row.provider,
        accountType: row.account_type,
        label: row.label,
        username: row.username,
        odooKey: row.odoo_key,
        password: await decryptPortalPassword(env, row.encrypted_password, row.encryption_iv),
        isPersonal: row.account_type === "PERSONAL"
      })));
      return respond(request, env, { success: true, targetUserId, accounts });
    } catch (error) {
      return respond(request, env, { success: false, error: error.message }, 503);
    }
  }
  if (path === "/api/portal-accounts/delete-all" && request.method === "POST") {
    if (!isSuper) return forbidden();
    let body;
    try { body = await readBody(request); }
    catch { return respond(request, env, { success: false, error: "INVALID_DELETE_REQUEST" }, 400); }
    const targetUserId = String(body.targetUserId || "").trim().toUpperCase();
    const password = String(body.password || "");
    const passwordConfirm = String(body.passwordConfirm || "");
    if (!/^Q-[0-9]{3,}$/.test(targetUserId) || !password || password !== passwordConfirm) return respond(request, env, { success: false, error: password !== passwordConfirm ? "PASSWORDS_DO_NOT_MATCH" : "INVALID_DELETE_REQUEST" }, 400);
    if (!await env.DB.prepare("SELECT 1 FROM users WHERE user_id = ? AND status = 'Active'").bind(targetUserId).first()) return respond(request, env, { success: false, error: "INVALID_ACCOUNT_TARGET" }, 400);
    const admin = await env.DB.prepare("SELECT password_hash, failed_login_count, locked_until FROM users WHERE user_id = ? AND status = 'Active'").bind(actor.user_id).first();
    const timestamp = Math.floor(Date.now() / 1000);
    if (!admin || Number(admin.locked_until || 0) > timestamp) return respond(request, env, { success: false, error: "ACCOUNT_TEMPORARILY_LOCKED" }, 423);
    if (!admin.password_hash || !await verifyPassword(password, admin.password_hash)) {
      await env.DB.prepare("UPDATE users SET failed_login_count = failed_login_count + 1, locked_until = CASE WHEN failed_login_count + 1 >= 8 THEN ? ELSE locked_until END WHERE user_id = ?").bind(timestamp + 900, actor.user_id).run();
      return respond(request, env, { success: false, error: "INVALID_ADMIN_PASSWORD" }, 401);
    }
    await env.DB.prepare("UPDATE users SET failed_login_count = 0, locked_until = 0 WHERE user_id = ?").bind(actor.user_id).run();
    const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM portal_accounts WHERE owner_user_id = ?").bind(targetUserId).first();
    const total = Number(count?.total || 0);
    const deletedAt = new Date().toISOString();
    const deletion = env.DB.prepare("DELETE FROM portal_accounts WHERE owner_user_id = ?").bind(targetUserId);
    const audit = env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'PORTAL_ACCOUNT_DELETE_ALL', 'PORTAL_ACCOUNT', ?, ?, ?)").bind(actor.user_id, targetUserId, JSON.stringify({ deleted: total }), deletedAt);
    await env.DB.batch([deletion, audit]);
    return respond(request, env, { success: true, targetUserId, deleted: total });
  }
  if (path === "/api/portal-accounts" && request.method === "POST") {
    const body = await readBody(request);
    const provider = String(body.provider || "PORTAL").trim().toUpperCase();
    const label = String(body.label || "").trim();
    const accountType = String(body.accountType || "PERSONAL").trim().toUpperCase();
    const odooKey = String(body.odooKey || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const targets = isSuper && Array.isArray(body.targetUserIds) ? [...new Set(body.targetUserIds.map(value => String(value).trim().toUpperCase()))] : [actor.user_id];
    if (provider !== "PORTAL" || !["PERSONAL", "NON-PERSONAL"].includes(accountType) || !label || label.length > 160 || odooKey.length > 160 || !username || username.length > 160 || !password || !targets.length || targets.length > 300) return respond(request, env, { success: false, error: "INVALID_ACCOUNT_DATA" }, 400);
    if (!isSuper && body.targetUserIds !== undefined) return forbidden();
    for (const userId of targets) {
      if (!/^Q-[0-9]{3,}$/.test(userId) || !await env.DB.prepare("SELECT 1 FROM users WHERE user_id = ? AND status = 'Active'").bind(userId).first()) return respond(request, env, { success: false, error: "INVALID_ACCOUNT_TARGET" }, 400);
    }
    let encrypted;
    try { encrypted = await encryptPortalPassword(env, password); }
    catch (error) { return respond(request, env, { success: false, error: error.message }, 503); }
    const statements = targets.map(userId => env.DB.prepare("INSERT INTO portal_accounts (account_id, owner_user_id, provider, account_type, label, username, odoo_key, encrypted_password, encryption_iv, encryption_version, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)").bind("PA-" + randomToken().slice(0, 20).toUpperCase(), userId, provider, accountType, label, username, odooKey || null, encrypted.ciphertext, encrypted.iv, now, now));
    await env.DB.batch(statements);
    return respond(request, env, { success: true, createdFor: targets.length });
  }
  const accountMatch = path.match(/^\/api\/portal-accounts\/([A-Za-z0-9-]+)\/credentials$/);
  if (accountMatch && request.method === "POST") {
    const id = decodeURIComponent(accountMatch[1]);
    const account = await env.DB.prepare("SELECT account_id, provider, account_type, username, odoo_key, encrypted_password, encryption_iv FROM portal_accounts WHERE account_id = ? AND owner_user_id = ? AND enabled = 1").bind(id, actor.user_id).first();
    if (!account) return forbidden();
    try {
      const password = await decryptPortalPassword(env, account.encrypted_password, account.encryption_iv);
      return respond(request, env, { success: true, credentials: { accountId: account.account_id, provider: account.provider, accountType: account.account_type, username: account.username, odooKey: account.odoo_key, password } });
    } catch (error) {
      return respond(request, env, { success: false, error: error.message }, 503);
    }
  }
  if (accountMatch && request.method === "DELETE") {
    const id = decodeURIComponent(accountMatch[1]);
    const result = await env.DB.prepare("DELETE FROM portal_accounts WHERE account_id = ? AND owner_user_id = ?").bind(id, actor.user_id).run();
    return result.meta?.changes ? respond(request, env, { success: true }) : respond(request, env, { success: false, error: "NOT_FOUND_OR_FORBIDDEN" }, 404);
  }
  if (path === "/api/portal-accounts/import" && request.method === "POST") {
    if (!isSuper) return forbidden();
    const length = Number(request.headers.get("content-length") || 0);
    if (length > 256 * 1024) return respond(request, env, { success: false, error: "IMPORT_TOO_LARGE" }, 413);
    let body;
    try {
      const raw = await request.arrayBuffer();
      if (raw.byteLength > 256 * 1024) return respond(request, env, { success: false, error: "IMPORT_TOO_LARGE" }, 413);
      body = JSON.parse(new TextDecoder().decode(raw));
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("INVALID_IMPORT");
    } catch {
      return respond(request, env, { success: false, error: "INVALID_IMPORT" }, 400);
    }
    const targetUserId = String(body.targetUserId || "").trim().toUpperCase();
    const groups = body.groups;
    const definitions = [
      ["Personal - Linked", "PERSONAL", true],
      ["Non-Personal - Linked", "NON-PERSONAL", true],
      ["Personal - Unlinked", "PERSONAL", false],
      ["Non-Personal - Unlinked", "NON-PERSONAL", false]
    ];
    if (!/^Q-[0-9]{3,}$/.test(targetUserId) || !groups || typeof groups !== "object" || Array.isArray(groups)) return respond(request, env, { success: false, error: "INVALID_IMPORT" }, 400);
    if (!await env.DB.prepare("SELECT 1 FROM users WHERE user_id = ? AND status = 'Active'").bind(targetUserId).first()) return respond(request, env, { success: false, error: "INVALID_ACCOUNT_TARGET" }, 400);
    const records = [];
    for (const [group, accountType, requiresKey] of definitions) {
      if (!Array.isArray(groups[group])) return respond(request, env, { success: false, error: "INVALID_IMPORT_GROUP", group }, 400);
      for (const item of groups[group]) {
        const label = String(item?.payer || item?.label || "").trim();
        const username = String(item?.username || "").trim();
        const password = String(item?.password || "");
        const odooKey = String(item?.odooKey || "").trim();
        if (!label || label.length > 160 || !username || username.length > 160 || !password || odooKey.length > 160 || (requiresKey && !odooKey) || (!requiresKey && odooKey)) return respond(request, env, { success: false, error: "INVALID_IMPORT_RECORD", group }, 400);
        records.push({ label, username, password, odooKey, accountType });
      }
    }
    if (!records.length || records.length > 150) return respond(request, env, { success: false, error: "INVALID_IMPORT_COUNT" }, 400);
    const seen = new Set();
    for (const item of records) {
      const key = item.username.toLowerCase();
      if (seen.has(key)) return respond(request, env, { success: false, error: "DUPLICATE_IMPORT_USERNAME" }, 409);
      seen.add(key);
    }
    const prepared = [];
    let skipped = 0;
    for (const item of records) {
      const existing = await env.DB.prepare("SELECT account_id FROM portal_accounts WHERE owner_user_id = ? AND provider = 'PORTAL' AND LOWER(username) = LOWER(?) AND enabled = 1 LIMIT 1").bind(targetUserId, item.username).first();
      if (existing) { skipped++; continue; }
      let encrypted;
      try { encrypted = await encryptPortalPassword(env, item.password); }
      catch (error) { return respond(request, env, { success: false, error: error.message }, 503); }
      prepared.push(env.DB.prepare("INSERT INTO portal_accounts (account_id, owner_user_id, provider, account_type, label, username, odoo_key, encrypted_password, encryption_iv, encryption_version, enabled, created_at, updated_at) VALUES (?, ?, 'PORTAL', ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)").bind("PA-" + randomToken().slice(0, 20).toUpperCase(), targetUserId, item.accountType, item.label, item.username, item.odooKey || null, encrypted.ciphertext, encrypted.iv, now, now));
    }
    for (let index = 0; index < prepared.length; index += 50) await env.DB.batch(prepared.slice(index, index + 50));
    await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'PORTAL_ACCOUNT_IMPORT', 'PORTAL_ACCOUNT', ?, ?, ?)").bind(actor.user_id, targetUserId, JSON.stringify({ created: prepared.length, skipped, total: records.length }), now).run();
    return respond(request, env, { success: true, targetUserId, created: prepared.length, skipped, processed: records.length });
  }
  if (path === "/api/portal-accounts/bulk-missing/personal-first" && request.method === "POST") {
    if (!isSuper) return forbidden();
    const body = await readBody(request);
    const provider = String(body.provider || "PORTAL").trim().toUpperCase();
    const label = String(body.label || "").trim();
    const accountType = String(body.accountType || "NON-PERSONAL").trim().toUpperCase();
    const odooKey = String(body.odooKey || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const dryRun = body.dryRun === true;
    if (provider !== "PORTAL" || accountType !== "NON-PERSONAL" || !label || label.length > 160 || !odooKey || odooKey.length > 160 || !username || username.length > 160 || (!dryRun && !password)) return respond(request, env, { success: false, error: "INVALID_ACCOUNT_DATA" }, 400);
    const users = await env.DB.prepare("SELECT user_id, name FROM users WHERE status = 'Active' ORDER BY user_id").all();
    const targets = users.results || [];
    if (!targets.length || targets.length > 300) return respond(request, env, { success: false, error: "INVALID_ACCOUNT_TARGETS" }, 400);
    const targetIds = targets.map(user => user.user_id);
    const requestedKey = normalizeOdooKey(odooKey);
    if (!requestedKey) return respond(request, env, { success: false, error: "INVALID_ODOO_KEY" }, 400);
    const placeholders = targetIds.map(() => "?").join(",");
    const existingRows = await env.DB.prepare("SELECT owner_user_id, account_type, odoo_key, label FROM portal_accounts WHERE owner_user_id IN (" + placeholders + ") AND provider = 'PORTAL' AND enabled = 1").bind(...targetIds).all();
    const accountStates = new Map(targetIds.map(userId => [userId, { personal: false, general: false }]));
    for (const row of existingRows.results || []) {
      if (normalizeOdooKey(row.odoo_key) !== requestedKey && normalizeOdooKey(row.label) !== requestedKey) continue;
      const state = accountStates.get(row.owner_user_id);
      if (!state) continue;
      if (row.account_type === "PERSONAL") state.personal = true;
      if (row.account_type === "NON-PERSONAL") state.general = true;
    }
    const missingTargets = targets.filter(user => {
      const state = accountStates.get(user.user_id);
      return !state.personal && !state.general;
    });
    const skippedPersonal = targets.filter(user => accountStates.get(user.user_id)?.personal).length;
    const skippedExistingGeneral = targets.filter(user => !accountStates.get(user.user_id)?.personal && accountStates.get(user.user_id)?.general).length;
    const summary = {
      success: true,
      odooKey,
      dryRun,
      totalUsers: targets.length,
      createdFor: missingTargets.length,
      skippedPersonal,
      skippedExistingGeneral,
      missingUsers: missingTargets.map(user => ({ userId: user.user_id, name: user.name }))
    };
    if (dryRun || !missingTargets.length) return respond(request, env, summary);
    let encrypted;
    try { encrypted = await encryptPortalPassword(env, password); }
    catch (error) { return respond(request, env, { success: false, error: error.message }, 503); }
    const statements = missingTargets.map(user => env.DB.prepare("INSERT INTO portal_accounts (account_id, owner_user_id, provider, account_type, label, username, odoo_key, encrypted_password, encryption_iv, encryption_version, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)").bind("PA-" + randomToken().slice(0, 20).toUpperCase(), user.user_id, provider, accountType, label, username, odooKey, encrypted.ciphertext, encrypted.iv, now, now));
    await env.DB.batch(statements);
    await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'PORTAL_ACCOUNT_BULK_ADD_MISSING', 'PORTAL_ACCOUNT', ?, ?, ?)").bind(actor.user_id, "BULK", JSON.stringify({ provider, accountType, odooKey, created: missingTargets.length, skippedPersonal, skippedExistingGeneral, totalUsers: targets.length }), now).run();
    return respond(request, env, { ...summary, dryRun: false, createdFor: missingTargets.length, missingUsers: undefined });
  }
  return null;
};

const ctopiaDeviceFromRequest = async (request, env) => {
  const token = String((request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim());
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  return env.DB.prepare("SELECT d.device_id, d.owner_user_id, d.status, d.expires_at, d.last_seen_at, d.extension, u.ctopia_extension AS owner_extension FROM ctopia_devices d LEFT JOIN users u ON u.user_id = d.owner_user_id WHERE d.device_token_hash = ?").bind(await digest(token)).first();
};
const CTOPIA_EXTENSION_PATTERN = /^[0-9]{2,8}$/;
// Long polling: the Worker holds a request for up to CTOPIA_MAX_WAIT_SECONDS and answers as soon as the
// state changes, so idle Qtopia tabs make one request every few seconds instead of one or two per second.
const CTOPIA_MAX_WAIT_SECONDS = 8;
const ctopiaSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ctopiaWaitSeconds = request => Math.max(0, Math.min(CTOPIA_MAX_WAIT_SECONDS, Math.floor(Number(new URL(request.url).searchParams.get("wait")) || 0)));
const ctopiaCallKey = row => {
  let callState = "";
  try { callState = String(JSON.parse(row.result_json || "{}").callState || ""); } catch {}
  return String(row.status || "") + ":" + callState;
};
const normalizeCtopiaExtension = value => {
  const extension = String(value ?? "").trim();
  return CTOPIA_EXTENSION_PATTERN.test(extension) ? extension : "";
};
const ctopiaRoutes = async (request, env, path) => {
  const now = Math.floor(Date.now() / 1000);
  const origin = request.headers.get("origin") || "";
  const qccOrigin = origin === QCC_ORIGIN;
  const odooOrigin = origin === "https://odoo.yodawy.com";
  const forbidden = () => respond(request, env, { success: false, error: "FORBIDDEN" }, 403);
  const deviceFromRequest = async () => {
    if (!qccOrigin) return null;
    const device = await ctopiaDeviceFromRequest(request, env);
    if (!device || device.status === "REVOKED" || (device.status === "PAIRING" && Number(device.expires_at) <= now)) return null;
    return device;
  };
  if (path === "/api/ctopia/device" && request.method === "POST") {
    if (!qccOrigin) return forbidden();
    const active = await env.DB.prepare("SELECT COUNT(*) AS total FROM ctopia_devices WHERE status = 'PAIRING' AND expires_at > ?").bind(now).first();
    if (Number(active?.total || 0) >= 100) return respond(request, env, { success: false, error: "PAIRING_CAPACITY_REACHED" }, 429);
    const deviceId = "CT-" + randomToken().slice(0, 24).toUpperCase();
    const deviceToken = randomToken();
    await env.DB.prepare("INSERT INTO ctopia_devices (device_id, device_token_hash, status, created_at, expires_at, last_seen_at) VALUES (?, ?, 'PAIRING', ?, ?, ?)").bind(deviceId, await digest(deviceToken), now, now + 600, now).run();
    await env.DB.prepare("DELETE FROM ctopia_devices WHERE status = 'PAIRING' AND expires_at <= ?").bind(now).run();
    return respond(request, env, { success: true, deviceId, deviceToken, expiresAt: (now + 600) * 1000 });
  }
  if (path === "/api/ctopia/device/status" && request.method === "GET") {
    const device = await deviceFromRequest();
    if (!device) return respond(request, env, { success: false, error: "CTOPIA_DEVICE_INVALID_OR_EXPIRED" }, 401);
    await env.DB.prepare("UPDATE ctopia_devices SET last_seen_at = ? WHERE device_id = ?").bind(now, device.device_id).run();
    return respond(request, env, { success: true, deviceId: device.device_id, paired: device.status === "PAIRED", online: true });
  }
  if (path === "/api/ctopia/device/auto-pair" && request.method === "POST") {
    if (!odooOrigin) return forbidden();
    const actor = await authenticate(request, env);
    if (!actor) return respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
    const extensionRow = await env.DB.prepare("SELECT ctopia_extension FROM users WHERE user_id = ?").bind(actor.user_id).first();
    const extension = normalizeCtopiaExtension(extensionRow?.ctopia_extension);
    if (!extension) return respond(request, env, { success: false, paired: false, error: "CTOPIA_EXTENSION_NOT_CONFIGURED", message: "No Qtopia extension is registered for your account. Ask the super admin to add it in the dashboard Users page." });
    const activeOwned = await env.DB.prepare("SELECT device_id FROM ctopia_devices WHERE owner_user_id = ? AND status = 'PAIRED' AND extension = ? AND last_seen_at >= ? ORDER BY last_seen_at DESC LIMIT 2").bind(actor.user_id, extension, now - 15).all();
    const ownedDevices = activeOwned.results || [];
    if (ownedDevices.length > 1) return respond(request, env, { success: false, error: "CTOPIA_MULTIPLE_ACTIVE_DEVICES", message: "More than one Qtopia tab is connected to your account. Close the extra tab, then reconnect." }, 409);
    if (ownedDevices.length === 1) return respond(request, env, { success: true, deviceId: ownedDevices[0].device_id, extension, paired: true, automatic: true });
    const candidates = await env.DB.prepare("SELECT device_id FROM ctopia_devices WHERE owner_user_id IS NULL AND status = 'PAIRING' AND extension = ? AND expires_at > ? AND last_seen_at >= ? ORDER BY last_seen_at DESC LIMIT 2").bind(extension, now, now - 15).all();
    const devices = candidates.results || [];
    if (!devices.length) return respond(request, env, { success: false, paired: false, error: "CTOPIA_NO_ACTIVE_DEVICE", extension, message: "No open Qtopia tab is signed in with extension " + extension + ". Open Qtopia, sign in with your extension, run its bookmarklet, then reconnect." });
    if (devices.length > 1) return respond(request, env, { success: false, error: "CTOPIA_MULTIPLE_ACTIVE_DEVICES", extension, message: "More than one Qtopia tab is open with extension " + extension + ". Close the extra tab, then reconnect." }, 409);
    const deviceId = devices[0].device_id;
    const claimed = await env.DB.prepare("UPDATE ctopia_devices SET owner_user_id = ?, status = 'PAIRED', expires_at = 0 WHERE device_id = ? AND owner_user_id IS NULL AND status = 'PAIRING' AND extension = ? AND expires_at > ? AND last_seen_at >= ?").bind(actor.user_id, deviceId, extension, now, now - 15).run();
    if (!claimed.meta?.changes) return respond(request, env, { success: false, error: "CTOPIA_DEVICE_ALREADY_CLAIMED", message: "The Qtopia tab was claimed by another session. Reconnect to try again." }, 409);
    await env.DB.prepare("UPDATE ctopia_devices SET status = 'REVOKED' WHERE owner_user_id = ? AND status = 'PAIRED' AND device_id <> ? AND last_seen_at < ?").bind(actor.user_id, deviceId, now - 15).run();
    await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'AUTO_PAIR_CTOPIA_DEVICE', 'CTOPIA_DEVICE', ?, ?, ?)").bind(actor.user_id, deviceId, JSON.stringify({ deviceId, extension, automatic: true }), new Date(now * 1000).toISOString()).run();
    return respond(request, env, { success: true, deviceId, extension, paired: true, automatic: true });
  }
  if (path === "/api/ctopia/requests" && request.method === "POST") {
    if (!odooOrigin) return forbidden();
    const actor = await authenticate(request, env);
    if (!actor) return respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
    const body = await readBody(request);
    const deviceId = String(body.deviceId || "").trim();
    const phone = String(body.phone || "").replace(/\D/g, "");
    if (!/^CT-[A-F0-9]{24}$/.test(deviceId) || phone.length < 7 || phone.length > 15) return respond(request, env, { success: false, error: "INVALID_CTOPIA_CALL_REQUEST" }, 400);
    const device = await env.DB.prepare("SELECT d.device_id, d.last_seen_at FROM ctopia_devices d JOIN users u ON u.user_id = d.owner_user_id WHERE d.device_id = ? AND d.owner_user_id = ? AND d.status = 'PAIRED' AND d.extension IS NOT NULL AND d.extension = u.ctopia_extension").bind(deviceId, actor.user_id).first();
    if (!device) return respond(request, env, { success: false, error: "CTOPIA_DEVICE_NOT_PAIRED" }, 404);
    if (now - Number(device.last_seen_at || 0) > 15) return respond(request, env, { success: false, error: "CTOPIA_DEVICE_OFFLINE" }, 409);
    const requestId = "CALL-" + randomToken().slice(0, 24).toUpperCase();
    await env.DB.prepare("INSERT INTO ctopia_call_requests (request_id, device_id, owner_user_id, phone, status, created_at, updated_at, expires_at) VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?)").bind(requestId, deviceId, actor.user_id, phone, now, now, now + 180).run();
    return respond(request, env, { success: true, requestId, expiresAt: (now + 180) * 1000 });
  }
  if (path.startsWith("/api/ctopia/requests/") && path.endsWith("/cancel") && request.method === "POST") {
    if (!odooOrigin) return forbidden();
    const actor = await authenticate(request, env);
    if (!actor) return respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
    const requestId = decodeURIComponent(path.slice("/api/ctopia/requests/".length, -"/cancel".length));
    const row = await env.DB.prepare("SELECT request_id, status, result_json FROM ctopia_call_requests WHERE request_id = ? AND owner_user_id = ?").bind(requestId, actor.user_id).first();
    if (!row) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_FOUND" }, 404);
    const result = JSON.parse(row.result_json || "{}");
    if (["PENDING", "PROCESSING"].includes(row.status)) {
      result.callState = "CANCELLED";
      result.message = "Call cancelled by the Odoo user.";
      const cancelled = await env.DB.prepare("UPDATE ctopia_call_requests SET status = 'ERROR', result_json = ?, updated_at = ? WHERE request_id = ? AND owner_user_id = ? AND status IN ('PENDING', 'PROCESSING')").bind(JSON.stringify(result), now, requestId, actor.user_id).run();
      if (cancelled.meta?.changes) return respond(request, env, { success: true, requestId, status: "ERROR", result });
    }
    const latest = await env.DB.prepare("SELECT status, result_json FROM ctopia_call_requests WHERE request_id = ? AND owner_user_id = ?").bind(requestId, actor.user_id).first();
    if (!latest) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_FOUND" }, 404);
    const latestResult = JSON.parse(latest.result_json || "{}");
    if (latest.status === "SENT" && latestResult.callState === "CONNECTED") {
      latestResult.callState = "ENDING";
      latestResult.message = "Call termination requested by the Odoo user.";
      const ending = await env.DB.prepare("UPDATE ctopia_call_requests SET result_json = ?, updated_at = ? WHERE request_id = ? AND owner_user_id = ? AND status = 'SENT' AND result_json = ?").bind(JSON.stringify(latestResult), now, requestId, actor.user_id, latest.result_json).run();
      if (ending.meta?.changes) return respond(request, env, { success: true, requestId, status: "SENT", result: latestResult });
      const refreshed = await env.DB.prepare("SELECT status, result_json FROM ctopia_call_requests WHERE request_id = ? AND owner_user_id = ?").bind(requestId, actor.user_id).first();
      return respond(request, env, { success: true, requestId, status: refreshed.status, result: JSON.parse(refreshed.result_json || "{}") });
    }
    return respond(request, env, { success: true, requestId, status: latest.status, result: latestResult });
  }
  if (path.startsWith("/api/ctopia/requests/") && request.method === "GET") {
    if (!odooOrigin) return forbidden();
    const actor = await authenticate(request, env);
    if (!actor) return respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
    const requestId = decodeURIComponent(path.slice("/api/ctopia/requests/".length));
    const since = String(new URL(request.url).searchParams.get("since") || "");
    const deadline = Date.now() + ctopiaWaitSeconds(request) * 1000;
    const readRow = async () => {
      const row = await env.DB.prepare("SELECT request_id, status, result_json, expires_at FROM ctopia_call_requests WHERE request_id = ? AND owner_user_id = ?").bind(requestId, actor.user_id).first();
      const current = Math.floor(Date.now() / 1000);
      if (row && ["PENDING", "PROCESSING"].includes(row.status) && Number(row.expires_at) <= current) {
        await env.DB.prepare("UPDATE ctopia_call_requests SET status = 'EXPIRED', updated_at = ? WHERE request_id = ? AND status IN ('PENDING', 'PROCESSING')").bind(current, requestId).run();
        row.status = "EXPIRED";
      }
      return row;
    };
    let row = await readRow();
    if (!row) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_FOUND" }, 404);
    while (since && ctopiaCallKey(row) === since && Date.now() + 750 < deadline) {
      await ctopiaSleep(750);
      row = await readRow();
      if (!row) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_FOUND" }, 404);
    }
    return respond(request, env, { success: true, requestId, status: row.status, result: JSON.parse(row.result_json || "{}"), key: ctopiaCallKey(row) });
  }
  if (path.startsWith("/api/ctopia/bridge/calls/") && request.method === "GET") {
    const device = await deviceFromRequest();
    if (!device || device.status !== "PAIRED") return respond(request, env, { success: false, error: "CTOPIA_DEVICE_NOT_PAIRED" }, 401);
    const requestId = decodeURIComponent(path.slice("/api/ctopia/bridge/calls/".length));
    const since = String(new URL(request.url).searchParams.get("since") || "");
    const deadline = Date.now() + ctopiaWaitSeconds(request) * 1000;
    const readRow = async () => {
      const row = await env.DB.prepare("SELECT request_id, phone, status, result_json, expires_at FROM ctopia_call_requests WHERE request_id = ? AND device_id = ?").bind(requestId, device.device_id).first();
      const current = Math.floor(Date.now() / 1000);
      if (row && ["PENDING", "PROCESSING"].includes(row.status) && Number(row.expires_at) <= current) {
        const expired = JSON.stringify({ callState: "EXPIRED", message: "The call request expired before the customer answered." });
        await env.DB.prepare("UPDATE ctopia_call_requests SET status = 'EXPIRED', result_json = ?, updated_at = ? WHERE request_id = ? AND status IN ('PENDING', 'PROCESSING')").bind(expired, current, requestId).run();
        row.status = "EXPIRED";
        row.result_json = expired;
      }
      return row;
    };
    if (now - Number(device.last_seen_at || 0) >= 2) await env.DB.prepare("UPDATE ctopia_devices SET last_seen_at = ? WHERE device_id = ? AND status = 'PAIRED'").bind(now, device.device_id).run();
    let row = await readRow();
    if (!row) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_FOUND" }, 404);
    while (since && ctopiaCallKey(row) === since && Date.now() + 750 < deadline) {
      await ctopiaSleep(750);
      row = await readRow();
      if (!row) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_FOUND" }, 404);
    }
    return respond(request, env, { success: true, requestId, phone: row.phone, status: row.status, result: JSON.parse(row.result_json || "{}"), key: ctopiaCallKey(row) });
  }
  if (path === "/api/ctopia/bridge/next" && request.method === "GET") {
    const device = await deviceFromRequest();
    if (!device) return respond(request, env, { success: false, error: "CTOPIA_DEVICE_INVALID_OR_EXPIRED" }, 401);
    const extension = normalizeCtopiaExtension(new URL(request.url).searchParams.get("extension"));
    if (!extension) return respond(request, env, { success: false, error: "CTOPIA_EXTENSION_NOT_DETECTED", message: "The extension signed in on this Qtopia page could not be read." }, 400);
    const ownerMismatch = device.status === "PAIRED" && device.owner_user_id && device.owner_extension !== extension;
    if (ownerMismatch) {
      await env.DB.batch([
        env.DB.prepare("UPDATE ctopia_devices SET owner_user_id = NULL, status = 'PAIRING', extension = ?, expires_at = ?, last_seen_at = ? WHERE device_id = ?").bind(extension, now + 600, now, device.device_id),
        env.DB.prepare("UPDATE ctopia_call_requests SET status = 'ERROR', result_json = ?, updated_at = ? WHERE device_id = ? AND status IN ('PENDING', 'PROCESSING')").bind(JSON.stringify({ callState: "CANCELLED", message: "The extension signed in on this Qtopia tab no longer matches the paired account." }), now, device.device_id),
        env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'UNPAIR_CTOPIA_DEVICE_EXTENSION_MISMATCH', 'CTOPIA_DEVICE', ?, ?, ?)").bind(device.owner_user_id, device.device_id, JSON.stringify({ deviceId: device.device_id, reportedExtension: extension, accountExtension: device.owner_extension || null }), new Date(now * 1000).toISOString())
      ]);
      return respond(request, env, { success: true, paired: false, extension, request: null });
    }
    const pairedNow = device.status === "PAIRED" && Boolean(device.owner_user_id);
    // An unpaired tab that keeps polling stays available (sliding expiry); abandoned tabs still expire.
    if (!pairedNow) await env.DB.prepare("UPDATE ctopia_devices SET extension = ?, last_seen_at = ?, expires_at = ? WHERE device_id = ? AND status = 'PAIRING'").bind(extension, now, now + 600, device.device_id).run();
    else if (device.extension !== extension || now - Number(device.last_seen_at || 0) >= 2) await env.DB.prepare("UPDATE ctopia_devices SET extension = ?, last_seen_at = ? WHERE device_id = ?").bind(extension, now, device.device_id).run();
    if (pairedNow) await env.DB.prepare("UPDATE ctopia_call_requests SET status = 'EXPIRED', updated_at = ? WHERE device_id = ? AND status IN ('PENDING', 'PROCESSING') AND expires_at <= ?").bind(now, device.device_id, now).run();
    const deadline = Date.now() + ctopiaWaitSeconds(request) * 1000;
    let status = device.status;
    let owner = device.owner_user_id || null;
    let pendingId = "";
    if (pairedNow) pendingId = (await env.DB.prepare("SELECT request_id FROM ctopia_call_requests WHERE device_id = ? AND status = 'PENDING' AND expires_at > ? ORDER BY created_at ASC LIMIT 1").bind(device.device_id, now).first())?.request_id || "";
    while (true) {
      if (status === "PAIRED" && owner && pendingId) {
        const current = Math.floor(Date.now() / 1000);
        const claimed = await env.DB.prepare("UPDATE ctopia_call_requests SET status = 'PROCESSING', updated_at = ? WHERE request_id = ? AND device_id = ? AND status = 'PENDING' AND expires_at > ?").bind(current, pendingId, device.device_id, current).run();
        if (claimed.meta?.changes) {
          const item = await env.DB.prepare("SELECT request_id, phone, expires_at FROM ctopia_call_requests WHERE request_id = ?").bind(pendingId).first();
          return respond(request, env, { success: true, paired: true, extension, request: { requestId: item.request_id, phone: item.phone, expiresAt: Number(item.expires_at) * 1000 } });
        }
        pendingId = "";
      }
      if (Date.now() + 1000 >= deadline) break;
      await ctopiaSleep(1000);
      const current = Math.floor(Date.now() / 1000);
      const fresh = await env.DB.prepare("SELECT d.status, d.owner_user_id, (SELECT r.request_id FROM ctopia_call_requests r WHERE r.device_id = d.device_id AND r.status = 'PENDING' AND r.expires_at > ? ORDER BY r.created_at ASC LIMIT 1) AS pending_id FROM ctopia_devices d WHERE d.device_id = ?").bind(current, device.device_id).first();
      if (!fresh || fresh.status === "REVOKED") return respond(request, env, { success: false, error: "CTOPIA_DEVICE_INVALID_OR_EXPIRED" }, 401);
      const changed = fresh.status !== status || (fresh.owner_user_id || null) !== owner;
      status = fresh.status;
      owner = fresh.owner_user_id || null;
      pendingId = fresh.pending_id || "";
      if (changed && !(status === "PAIRED" && owner && pendingId)) break;
    }
    return respond(request, env, { success: true, paired: status === "PAIRED" && Boolean(owner), extension, request: null });
  }
  if (path === "/api/ctopia/bridge/ack" && request.method === "POST") {
    const device = await deviceFromRequest();
    if (!device || device.status !== "PAIRED") return respond(request, env, { success: false, error: "CTOPIA_DEVICE_NOT_PAIRED" }, 401);
    const body = await readBody(request);
    const requestId = String(body.requestId || "").trim();
    const row = await env.DB.prepare("SELECT status, result_json FROM ctopia_call_requests WHERE request_id = ? AND device_id = ?").bind(requestId, device.device_id).first();
    if (!row) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_FOUND" }, 404);
    const result = JSON.parse(row.result_json || "{}");
    const message = String(body.message || "").slice(0, 300);
    const sourceDiagnostics = body.diagnostics && typeof body.diagnostics === "object" ? body.diagnostics : null;
    const diagnostics = sourceDiagnostics ? {
      eventCount: Math.max(0, Math.min(100000, Number(sourceDiagnostics.eventCount) || 0)),
      eventTypes: Array.isArray(sourceDiagnostics.eventTypes) ? sourceDiagnostics.eventTypes.slice(0, 12).map(item => ({ name: String(item?.name || "").slice(0, 40), count: Math.max(0, Math.min(100000, Number(item?.count) || 0)) })) : [],
      lastDialStatus: String(sourceDiagnostics.lastDialStatus || "").slice(0, 24),
      answerEvent: String(sourceDiagnostics.answerEvent || "").slice(0, 24),
      answerEventDetails: sourceDiagnostics.answerEventDetails && typeof sourceDiagnostics.answerEventDetails === "object" ? {
        context: String(sourceDiagnostics.answerEventDetails.context || "").slice(0, 80),
        destContext: String(sourceDiagnostics.answerEventDetails.destContext || "").slice(0, 80),
        phoneMatched: sourceDiagnostics.answerEventDetails.phoneMatched === true,
        outboundContext: sourceDiagnostics.answerEventDetails.outboundContext === true,
        agentMatch: sourceDiagnostics.answerEventDetails.agentMatch === true,
        customerUniqueMatch: sourceDiagnostics.answerEventDetails.customerUniqueMatch === true,
        dialStatus: String(sourceDiagnostics.answerEventDetails.dialStatus || "").slice(0, 24)
      } : null,
      newstateUpCount: Math.max(0, Math.min(100000, Number(sourceDiagnostics.newstateUpCount) || 0)),
      lastNewstateUp: sourceDiagnostics.lastNewstateUp && typeof sourceDiagnostics.lastNewstateUp === "object" ? {
        phoneMatched: sourceDiagnostics.lastNewstateUp.phoneMatched === true,
        agentMatch: sourceDiagnostics.lastNewstateUp.agentMatch === true,
        outboundContext: sourceDiagnostics.lastNewstateUp.outboundContext === true,
        linkedMatch: sourceDiagnostics.lastNewstateUp.linkedMatch === true,
        uniqueMatch: sourceDiagnostics.lastNewstateUp.uniqueMatch === true,
        customerUniqueMatch: sourceDiagnostics.lastNewstateUp.customerUniqueMatch === true,
        context: String(sourceDiagnostics.lastNewstateUp.context || "").slice(0, 80),
        destContext: String(sourceDiagnostics.lastNewstateUp.destContext || "").slice(0, 80)
      } : null,
      lastEvent: sourceDiagnostics.lastEvent && typeof sourceDiagnostics.lastEvent === "object" ? {
        type: String(sourceDiagnostics.lastEvent.type || "").slice(0, 24),
        subEvent: String(sourceDiagnostics.lastEvent.subEvent || "").slice(0, 24),
        dialStatus: String(sourceDiagnostics.lastEvent.dialStatus || "").slice(0, 24),
        channelStateDesc: String(sourceDiagnostics.lastEvent.channelStateDesc || "").slice(0, 24),
        context: String(sourceDiagnostics.lastEvent.context || "").slice(0, 80),
        destContext: String(sourceDiagnostics.lastEvent.destContext || "").slice(0, 80),
        payloadType: String(sourceDiagnostics.lastEvent.payloadType || "").slice(0, 12),
        payloadKeys: Array.isArray(sourceDiagnostics.lastEvent.payloadKeys) ? sourceDiagnostics.lastEvent.payloadKeys.slice(0, 16).map(value => String(value).slice(0, 40)) : [],
        eventFields: Array.isArray(sourceDiagnostics.lastEvent.eventFields) ? sourceDiagnostics.lastEvent.eventFields.slice(0, 24).map(value => String(value).slice(0, 40)) : [],
        phoneMatched: sourceDiagnostics.lastEvent.phoneMatched === true,
        agentMatch: sourceDiagnostics.lastEvent.agentMatch === true,
        outboundContext: sourceDiagnostics.lastEvent.outboundContext === true,
        linkedMatch: sourceDiagnostics.lastEvent.linkedMatch === true,
        uniqueMatch: sourceDiagnostics.lastEvent.uniqueMatch === true
      } : null
    } : null;
    const diagnosticFields = diagnostics ? { diagnostics } : {};
    let status = row.status;
    if (body.status === "CONNECTED") {
      const answerEvent = String(sourceDiagnostics?.answerEvent || "").trim();
      const connectedAt = Number(body.connectedAt || 0);
      if (row.status !== "PROCESSING" || body.customerAnswered !== true || answerEvent !== "sip-established" || !Number.isFinite(connectedAt) || connectedAt <= 0) return respond(request, env, { success: false, error: "CTOPIA_CUSTOMER_ANSWER_NOT_CONFIRMED" }, 409);
      status = "SENT";
      Object.assign(result, { callState: "CONNECTED", message: message || "Customer answered.", phone: String(body.phone || "").replace(/\D/g, "").slice(0, 15), httpStatus: Number(body.httpStatus || 0) || 0, autoAnswered: body.autoAnswered === true, customerAnswered: true, connectedAt, ...diagnosticFields });
    } else if (body.status === "ENDED") {
      if (row.status !== "SENT" || !["CONNECTED", "ENDING"].includes(result.callState)) return respond(request, env, { success: false, error: "CTOPIA_CALL_NOT_CONNECTED" }, 409);
      status = "SENT";
      Object.assign(result, { callState: "ENDED", message: message || "Call ended.", endedAt: Number(body.endedAt || now * 1000), ...diagnosticFields });
    } else if (body.status === "ERROR") {
      if (row.status === "ERROR" && result.callState === "CANCELLED") return respond(request, env, { success: true, requestId, status: row.status, result });
      if (row.status !== "PROCESSING") return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_ACTIVE" }, 409);
      status = "ERROR";
      Object.assign(result, { callState: "FAILED", message: message || "Qtopia call failed.", phone: String(body.phone || "").replace(/\D/g, "").slice(0, 15), httpStatus: Number(body.httpStatus || 0) || 0, autoAnswered: body.autoAnswered === true, ...diagnosticFields });
    } else {
      return respond(request, env, { success: false, error: "INVALID_CTOPIA_ACK_STATUS" }, 400);
    }
    const updated = await env.DB.prepare("UPDATE ctopia_call_requests SET status = ?, result_json = ?, updated_at = ? WHERE request_id = ? AND device_id = ? AND status = ?").bind(status, JSON.stringify(result), now, requestId, device.device_id, row.status).run();
    if (!updated.meta?.changes) return respond(request, env, { success: false, error: "CTOPIA_REQUEST_NOT_ACTIVE" }, 409);
    await env.DB.prepare("UPDATE ctopia_devices SET last_seen_at = ? WHERE device_id = ? AND status = 'PAIRED'").bind(now, device.device_id).run();
    return respond(request, env, { success: true, requestId, status, result });
  }
  return respond(request, env, { success: false, error: "NOT_FOUND" }, 404);
};

const dashboardRoutes = async (request, env, path) => {
  const actor = await authenticate(request, env);
  if (!actor) return respond(request, env, { success: false, error: "UNAUTHORIZED" }, 401);
  const role = actor.role;
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  const isSuper = role === "SUPER_ADMIN";
  const now = new Date().toISOString();
  const body = request.method === "GET" ? {} : await readBody(request);
  const forbidden = () => respond(request, env, { success: false, error: "FORBIDDEN" }, 403);
  if (path === "/api/dashboard/site-access" && request.method === "GET") {
    if (!isSuper) return forbidden();
    return respond(request, env, { success: true, config: await readSiteAccessConfig(env) });
  }
  if (path === "/api/dashboard/site-access" && request.method === "PUT") {
    if (!isSuper) return forbidden();
    const expectedSites = getSiteConfigs(env);
    if (body.enabled !== true || !Array.isArray(body.sites) || body.sites.length !== expectedSites.length) return respond(request, env, { success: false, error: "INVALID_SITE_ACCESS_CONFIG" }, 400);
    const records = new Map(body.sites.map(site => [String(site?.host || "").trim().toLowerCase(), site]));
    if (records.size !== expectedSites.length || expectedSites.some(expected => {
      const site = records.get(expected.host);
      return !site || site.enabled !== true || JSON.stringify(site.protocols) !== JSON.stringify(["https:"]) || JSON.stringify(site.paths) !== JSON.stringify(expected.paths);
    }) || [...records.keys()].some(host => !expectedSites.some(site => site.host === host))) return respond(request, env, { success: false, error: "INVALID_ENVIRONMENT_SITE_ACCESS_CONFIG" }, 400);
    const config = await readSiteAccessConfig(env);
    const now = new Date().toISOString();
    await env.DB.prepare("INSERT INTO network_transactions (request_id, request_type, status, payload_json, result_json, created_at, updated_at) VALUES (?, 'SITE_ACCESS_CONFIG', 'COMPLETED', ?, '{}', ?, ?) ON CONFLICT(request_id) DO UPDATE SET request_type = excluded.request_type, status = excluded.status, payload_json = excluded.payload_json, updated_at = excluded.updated_at").bind("SITE_ACCESS_CONFIG_V1", JSON.stringify(config), now, now).run();
    await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'UPDATE_SITE_ACCESS', 'DASHBOARD', 'SITE_ACCESS', ?, ?)").bind(actor.user_id, JSON.stringify({ enabled: true, siteCount: expectedSites.length }), now).run();
    return respond(request, env, { success: true, config });
  }
  if (path === "/api/dashboard/tools/manifest" && request.method === "GET") {
    if (!env.ASSETS?.fetch) return respond(request, env, { success: false, error: "TOOL_ASSETS_UNAVAILABLE" }, 503);
    try {
      const result = role === "ADMIN"
        ? await env.DB.prepare("SELECT DISTINCT t.tool_id AS id, t.name, t.description, t.version, t.asset_path AS path, t.match_patterns, t.enabled, t.icon, t.category FROM tools t INNER JOIN tool_visibility v ON v.tool_id = t.tool_id LEFT JOIN tool_visibility_users vu ON vu.tool_id = t.tool_id AND vu.user_id = ? WHERE t.enabled = 1 AND (v.mode = 'PUBLIC' OR (v.mode = 'SELECTED_USERS' AND vu.user_id IS NOT NULL)) ORDER BY CAST(SUBSTR(t.tool_id, 6) AS INTEGER) ASC, t.tool_id ASC").bind(actor.user_id).all()
        : await env.DB.prepare("SELECT tool_id AS id, name, description, version, asset_path AS path, match_patterns, enabled, icon, category FROM tools WHERE enabled = 1 ORDER BY CAST(SUBSTR(tool_id, 6) AS INTEGER) ASC, tool_id ASC").all();
      const seenIds = new Set();
      const seenPaths = new Set();
      const resolved = await Promise.all((result.results || []).map(async tool => {
        const id = String(tool.id || "").trim();
        const name = String(tool.name || "").trim();
        const path = String(tool.path || "").trim();
        const icon = String(tool.icon || "").trim();
        const filename = path.split("/").pop();
        const unavailable = reason => ({ unavailable: { id: id || tool.id, name: name || tool.name, path: path || tool.path, reason } });
        try {
          if (!id || !name) return unavailable("INVALID_TOOL_ID_OR_NAME");
          if (!/^[a-z0-9-]+\.js$/i.test(filename)) return unavailable("INVALID_TOOL_ASSET_PATH");
          let matches = [];
          try {
            const parsed = JSON.parse(tool.match_patterns || "[]");
            if (Array.isArray(parsed)) matches = [...new Set(parsed.filter(value => typeof value === "string" && value.trim()))];
          } catch {}
          if (!matches.length) return unavailable("MISSING_TOOL_MATCH_PATTERNS");
          const pathKey = filename.toLowerCase();
          if (seenIds.has(id) || seenPaths.has(pathKey)) return unavailable("DUPLICATE_TOOL_ID_OR_PATH");
          seenIds.add(id);
          seenPaths.add(pathKey);
          const assetUrl = new URL("/tools/" + encodeURIComponent(filename), request.url);
          assetUrl.searchParams.set("v", env.CF_VERSION_METADATA?.id || "latest");
          const asset = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET", cache: "no-store" }));
          if (!asset.ok || !/javascript|ecmascript/i.test(asset.headers.get("content-type") || "")) return unavailable("TOOL_ASSET_UNAVAILABLE");
          const source = await asset.arrayBuffer();
          const sha256 = hex(await crypto.subtle.digest("SHA-256", source));
          return { tool: { ...tool, id, name, path, icon, matches, sha256 } };
        } catch {
          return unavailable("TOOL_ASSET_CHECK_FAILED");
        }
      }));
      const tools = resolved.filter(item => item.tool).map(item => item.tool);
      const unavailable = resolved.filter(item => item.unavailable).map(item => item.unavailable);
      return respond(request, env, { success: true, tools, unavailable, generatedAt: now });
    } catch (error) {
      return respond(request, env, { success: false, error: error.message || "TOOL_MANIFEST_FAILED" }, 503);
    }
  }
  if (path === "/api/dashboard/bootstrap" && request.method === "GET") {
    const [users, tools, permissions, visibility, visibleUsers, settings, userSettings, announcements, transactions, activity] = await Promise.all([
      isAdmin ? env.DB.prepare("SELECT user_id AS id, name, role, status, personal_repository AS repository, ctopia_extension AS ctopiaExtension, strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS createdAt FROM users ORDER BY user_id").all() : Promise.resolve({ results: [] }),
      role === "ADMIN"
        ? env.DB.prepare("SELECT DISTINCT t.tool_id AS id, t.name, t.description, t.version, t.asset_path AS path, t.sha256, t.match_patterns, t.enabled, t.icon, t.category FROM tools t INNER JOIN tool_visibility v ON v.tool_id = t.tool_id LEFT JOIN tool_visibility_users vu ON vu.tool_id = t.tool_id AND vu.user_id = ? WHERE t.enabled = 1 AND (v.mode = 'PUBLIC' OR (v.mode = 'SELECTED_USERS' AND vu.user_id IS NOT NULL)) ORDER BY CAST(SUBSTR(t.tool_id, 6) AS INTEGER) ASC, t.tool_id ASC").bind(actor.user_id).all()
        : env.DB.prepare("SELECT tool_id AS id, name, description, version, asset_path AS path, sha256, match_patterns, enabled, icon, category FROM tools WHERE enabled = 1 ORDER BY CAST(SUBSTR(tool_id, 6) AS INTEGER) ASC, tool_id ASC").all(),
      isAdmin ? env.DB.prepare("SELECT user_id, tool_id, can_use, forced_state, permission_type FROM tool_permissions").all() : env.DB.prepare("SELECT user_id, tool_id, can_use, forced_state, permission_type FROM tool_permissions WHERE user_id = ?").bind(actor.user_id).all(),
      env.DB.prepare("SELECT tool_id, mode FROM tool_visibility").all(),
      isAdmin ? env.DB.prepare("SELECT v.tool_id, v.user_id FROM tool_visibility_users v INNER JOIN users u ON u.user_id = v.user_id WHERE u.role IN ('USER', 'ADMIN')").all() : env.DB.prepare("SELECT v.tool_id, v.user_id FROM tool_visibility_users v INNER JOIN users u ON u.user_id = v.user_id WHERE v.user_id = ? AND u.role = 'USER'").bind(actor.user_id).all(),
      env.DB.prepare("SELECT settings_json FROM user_settings WHERE user_id = ?").bind(actor.user_id).first(),
      isSuper ? env.DB.prepare("SELECT user_id, settings_json FROM user_settings").all() : Promise.resolve({ results: [] }),
      env.DB.prepare("SELECT announcement_id AS id, author_id, author_name, body, cycle, created_at, updated_at, updated_by FROM announcements ORDER BY created_at DESC").all(),
      isSuper ? env.DB.prepare("SELECT request_id, request_type, status, payload_json, result_json, created_at, updated_at FROM network_transactions WHERE request_type <> 'SITE_ACCESS_CONFIG' ORDER BY created_at DESC LIMIT 500").all() : Promise.resolve({ results: [] }),
      isAdmin ? env.DB.prepare("SELECT a.id, a.actor_id, u.name AS actor_name, a.action, a.entity_type, a.entity_id, a.details_json, a.created_at FROM audit_logs a LEFT JOIN users u ON u.user_id = a.actor_id ORDER BY a.id DESC LIMIT 500").all() : env.DB.prepare("SELECT a.id, a.actor_id, u.name AS actor_name, a.action, a.entity_type, a.entity_id, a.details_json, a.created_at FROM audit_logs a LEFT JOIN users u ON u.user_id = a.actor_id WHERE a.actor_id = ? ORDER BY a.id DESC LIMIT 200").bind(actor.user_id).all()
    ]);
    const permissionMap = {};
    const visibleToolIds = new Set((tools.results || []).map(item => item.id));
    for (const item of permissions.results || []) {
      if (role === "ADMIN" && !visibleToolIds.has(item.tool_id)) continue;
      const key = item.user_id;
      (permissionMap[key] ||= {})[item.tool_id] = { enabled: Boolean(item.can_use), forced: Boolean(item.forced_state), type: item.permission_type };
    }
    const userSettingsMap = {};
    if (isSuper) for (const item of userSettings.results || []) { try { userSettingsMap[item.user_id] = JSON.parse(item.settings_json || "{}").tools || {}; } catch { userSettingsMap[item.user_id] = {}; } }
    const visibilityMap = {};
    for (const item of visibility.results || []) {
      if (role === "ADMIN" && !visibleToolIds.has(item.tool_id)) continue;
      visibilityMap[item.tool_id] = { visibility: item.mode, allowedUsers: [] };
    }
    for (const item of visibleUsers.results || []) {
      if (role === "ADMIN" && !visibleToolIds.has(item.tool_id)) continue;
      (visibilityMap[item.tool_id] ||= { visibility: "PRIVATE", allowedUsers: [] }).allowedUsers.push(item.user_id);
    }
    const toolList = (tools.results || []).map(item => {
      let matches = [];
      try {
        const parsed = JSON.parse(item.match_patterns || "[]");
        if (Array.isArray(parsed)) matches = parsed.filter(value => typeof value === "string" && value.trim());
      } catch {}
      const { match_patterns, ...tool } = item;
      return { ...tool, matches };
    });
    return respond(request, env, { success: true, user: { id: actor.user_id, name: actor.name, role, repository: actor.personal_repository || "" }, users: isAdmin ? users.results : [], tools: toolList, permissions: permissionMap, visibility: visibilityMap, userSettings: isSuper ? userSettingsMap : {}, settings: settings ? JSON.parse(settings.settings_json) : { userId: actor.user_id, tools: {}, startPage: "tools" }, announcements: announcements.results || [], transactions: (transactions.results || []).map(item => ({ ...item, payload: JSON.parse(item.payload_json || "{}"), result: JSON.parse(item.result_json || "{}") })), auditLogs: (activity.results || []).map(item => ({ ...item, details: JSON.parse(item.details_json || "{}") })) });
  }
  if (path === "/api/dashboard/logs" && request.method === "GET") {
    if (!isSuper) return forbidden();
    const query = new URL(request.url).searchParams;
    const userId = String(query.get("userId") || "").trim().toUpperCase();
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.get("limit") || "50", 10) || 50));
    const offset = Math.min(1000000, Math.max(0, Number.parseInt(query.get("offset") || "0", 10) || 0));
    if (!/^Q-[0-9]{3,}$/.test(userId)) return respond(request, env, { success: false, error: "INVALID_LOG_USER" }, 400);
    const target = await env.DB.prepare("SELECT user_id AS id, name, role, status, strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS createdAt FROM users WHERE user_id = ?").bind(userId).first();
    if (!target) return respond(request, env, { success: false, error: "USER_NOT_FOUND" }, 404);
    const [count, result] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS total FROM user_activity_logs WHERE user_id = ? AND event_type IN ('LOGIN', 'TOOL_STARTED', 'TOOL_STOPPED')").bind(userId).first(),
      env.DB.prepare("SELECT id, event_type AS eventType, tool_id AS toolId, tool_name AS toolName, created_at AS createdAt FROM user_activity_logs WHERE user_id = ? AND event_type IN ('LOGIN', 'TOOL_STARTED', 'TOOL_STOPPED') ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?").bind(userId, limit, offset).all()
    ]);
    const logs = result.results || [];
    return respond(request, env, { success: true, user: target, total: Number(count?.total || 0), limit, offset, logs });
  }
  if (path === "/api/dashboard/activity" && request.method === "POST") {
    const action = String(body.action || "").trim().toUpperCase();
    const toolId = String(body.toolId || "").trim();
    const toolName = String(body.toolName || "").trim();
    const summary = String(body.summary || action).trim();
    if (!/^[A-Z0-9_-]{2,80}$/.test(action) || toolId.length > 128 || toolName.length > 160 || !summary || summary.length > 500) return respond(request, env, { success: false, error: "INVALID_ACTIVITY" }, 400);
    const entityType = toolId ? "TOOL" : "DASHBOARD";
    const entityId = toolId || null;
    if (action === "TOOL_STARTED" || action === "TOOL_STOPPED") {
      if (!toolId || !toolName || !/^[A-Za-z0-9_-]{1,128}$/.test(toolId)) return respond(request, env, { success: false, error: "INVALID_TOOL_ACTIVITY" }, 400);
      await env.DB.prepare("INSERT INTO user_activity_logs (user_id, actor_id, event_type, tool_id, tool_name, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(actor.user_id, actor.user_id, action, toolId, toolName, JSON.stringify({ summary }), now).run();
    }
    await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(actor.user_id, action, entityType, entityId, JSON.stringify({ summary, toolName }), now).run();
    return respond(request, env, { success: true });
  }
  if (path === "/api/dashboard/insurance-passwords" && request.method === "GET") {
    try {
      const [personalResult, sharedResult] = await Promise.all([
        env.DB.prepare("SELECT provider, username, encrypted_password, encryption_iv, updated_at FROM insurance_password_overrides WHERE owner_user_id = ?").bind(actor.user_id).all(),
        env.DB.prepare("SELECT provider, username, encrypted_password, encryption_iv, updated_at FROM insurance_password_defaults").all()
      ]);
      const personal = new Map((personalResult.results || []).map(row => [row.provider, row]));
      const shared = new Map((sharedResult.results || []).map(row => [row.provider, row]));
      const credentials = INSURANCE_PASSWORD_PROVIDERS.map(provider => {
        const override = personal.get(provider);
        const fallback = shared.get(provider);
        const row = override || fallback;
        return { provider, username: row?.username || "", hasPassword: Boolean(row?.encrypted_password && row?.encryption_iv), source: override ? "PERSONAL" : fallback ? "SHARED" : "EMPTY", hasSharedDefault: Boolean(fallback), updatedAt: row?.updated_at || "" };
      });
      await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'VIEW_INSURANCE_CREDENTIAL_SETTINGS', 'INSURANCE_CREDENTIALS', ?, ?, ?)").bind(actor.user_id, actor.user_id, JSON.stringify({ providers: INSURANCE_PASSWORD_PROVIDERS }), now).run();
      return respond(request, env, { success: true, credentials });
    } catch {
      return respond(request, env, { success: false, error: "INSURANCE_CREDENTIALS_UNAVAILABLE" }, 503);
    }
  }
  if (path === "/api/dashboard/insurance-passwords/retrieve" && request.method === "POST") {
    const provider = String(body.provider || "").trim().toUpperCase();
    if (!INSURANCE_PASSWORD_PROVIDERS.includes(provider)) return respond(request, env, { success: false, error: "INVALID_INSURANCE_PROVIDER" }, 400);
    try {
      const [personal, shared] = await Promise.all([
        env.DB.prepare("SELECT username, encrypted_password, encryption_iv FROM insurance_password_overrides WHERE owner_user_id = ? AND provider = ?").bind(actor.user_id, provider).first(),
        env.DB.prepare("SELECT username, encrypted_password, encryption_iv FROM insurance_password_defaults WHERE provider = ?").bind(provider).first()
      ]);
      const row = personal || shared;
      if (!row?.encrypted_password || !row?.encryption_iv || !row?.username) return respond(request, env, { success: false, error: "INSURANCE_CREDENTIALS_NOT_CONFIGURED" }, 404);
      const password = await decryptInsurancePassword(env, row.encrypted_password, row.encryption_iv);
      await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'RETRIEVE_INSURANCE_CREDENTIALS', 'INSURANCE_CREDENTIALS', ?, ?, ?)").bind(actor.user_id, provider, JSON.stringify({ provider, source: personal ? "PERSONAL" : "SHARED" }), now).run();
      return respond(request, env, { success: true, credentials: { provider, username: row.username, password } });
    } catch {
      return respond(request, env, { success: false, error: "INSURANCE_CREDENTIALS_UNAVAILABLE" }, 503);
    }
  }
  if (path === "/api/dashboard/insurance-passwords" && request.method === "PUT") {
    const provider = String(body.provider || "").trim().toUpperCase();
    const username = String(body.username || "").trim();
    const submittedPassword = String(body.password ?? "");
    const applyToAll = body.applyToAll === true;
    if (!INSURANCE_PASSWORD_PROVIDERS.includes(provider) || !username || username.length > 160 || submittedPassword.length > 2000) return respond(request, env, { success: false, error: "INVALID_INSURANCE_CREDENTIALS" }, 400);
    if (applyToAll && !isSuper) return forbidden();
    const [personal, shared] = await Promise.all([
      env.DB.prepare("SELECT encrypted_password, encryption_iv FROM insurance_password_overrides WHERE owner_user_id = ? AND provider = ?").bind(actor.user_id, provider).first(),
      env.DB.prepare("SELECT encrypted_password, encryption_iv FROM insurance_password_defaults WHERE provider = ?").bind(provider).first()
    ]);
    let password = submittedPassword;
    if (!password) {
      const existing = personal || shared;
      if (existing?.encrypted_password && existing?.encryption_iv) {
        try { password = await decryptInsurancePassword(env, existing.encrypted_password, existing.encryption_iv); }
        catch { return respond(request, env, { success: false, error: "INSURANCE_PASSWORD_DECRYPTION_FAILED" }, 503); }
      }
    }
    if (!password) return respond(request, env, { success: false, error: "PASSWORD_REQUIRED" }, 400);
    let encrypted;
    try { encrypted = await encryptInsurancePassword(env, password); }
    catch { return respond(request, env, { success: false, error: "INSURANCE_PASSWORD_ENCRYPTION_UNAVAILABLE" }, 503); }
    if (applyToAll) {
      const users = await env.DB.prepare("SELECT COUNT(*) AS total FROM users").first();
      const affectedUsers = Number(users?.total || 0);
      await env.DB.batch([
        env.DB.prepare("INSERT INTO insurance_password_defaults (provider, username, encrypted_password, encryption_iv, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET username = excluded.username, encrypted_password = excluded.encrypted_password, encryption_iv = excluded.encryption_iv, updated_by = excluded.updated_by, updated_at = excluded.updated_at").bind(provider, username, encrypted.ciphertext, encrypted.iv, actor.user_id, now),
        env.DB.prepare("DELETE FROM insurance_password_overrides WHERE provider = ?").bind(provider),
        env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'UPDATE_INSURANCE_CREDENTIALS_ALL', 'INSURANCE_CREDENTIALS', ?, ?, ?)").bind(actor.user_id, provider, JSON.stringify({ provider, scope: "ALL_USERS", affectedUsers }), now)
      ]);
      return respond(request, env, { success: true, provider, scope: "ALL_USERS", affectedUsers });
    }
    await env.DB.batch([
      env.DB.prepare("INSERT INTO insurance_password_overrides (owner_user_id, provider, username, encrypted_password, encryption_iv, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(owner_user_id, provider) DO UPDATE SET username = excluded.username, encrypted_password = excluded.encrypted_password, encryption_iv = excluded.encryption_iv, updated_by = excluded.updated_by, updated_at = excluded.updated_at").bind(actor.user_id, provider, username, encrypted.ciphertext, encrypted.iv, actor.user_id, now),
      env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'UPDATE_INSURANCE_CREDENTIALS_PERSONAL', 'INSURANCE_CREDENTIALS', ?, ?, ?)").bind(actor.user_id, provider, JSON.stringify({ provider, scope: "PERSONAL" }), now)
    ]);
    return respond(request, env, { success: true, provider, scope: "PERSONAL" });
  }
  if (path.startsWith("/api/dashboard/insurance-passwords/") && request.method === "DELETE") {
    let provider = "";
    try { provider = decodeURIComponent(path.split("/").pop()).trim().toUpperCase(); } catch {}
    if (!INSURANCE_PASSWORD_PROVIDERS.includes(provider)) return respond(request, env, { success: false, error: "INVALID_INSURANCE_PROVIDER" }, 400);
    const result = await env.DB.prepare("DELETE FROM insurance_password_overrides WHERE owner_user_id = ? AND provider = ?").bind(actor.user_id, provider).run();
    const shared = await env.DB.prepare("SELECT 1 AS configured FROM insurance_password_defaults WHERE provider = ?").bind(provider).first();
    await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'RESET_INSURANCE_CREDENTIALS', 'INSURANCE_CREDENTIALS', ?, ?, ?)").bind(actor.user_id, provider, JSON.stringify({ provider, resetToShared: Boolean(shared), removedPersonalOverride: Number(result.meta?.changes || 0) > 0 }), now).run();
    return respond(request, env, { success: true, provider, hasSharedDefault: Boolean(shared) });
  }
  if (path === "/api/dashboard/settings" && request.method === "GET") {
    const row = await env.DB.prepare("SELECT settings_json FROM user_settings WHERE user_id = ?").bind(actor.user_id).first();
    return respond(request, env, { success: true, settings: row ? JSON.parse(row.settings_json) : { userId: actor.user_id, tools: {}, startPage: "tools" } });
  }
  if (path === "/api/dashboard/settings" && request.method === "PUT") {
    const value = body.settings;
    if (!value || typeof value !== "object" || Array.isArray(value) || (value.userId && value.userId !== actor.user_id) || !value.tools || typeof value.tools !== "object" || Array.isArray(value.tools)) return respond(request, env, { success: false, error: "INVALID_SETTINGS" }, 400);
    const entries = Object.entries(value.tools);
    if (entries.length > 500 || entries.some(([id, state]) => !/^[A-Za-z0-9_-]{1,128}$/.test(id) || !["ENABLED", "DISABLED"].includes(state))) return respond(request, env, { success: false, error: "INVALID_TOOL_SETTINGS" }, 400);
    const startPage = String(value.startPage || "tools").toLowerCase();
    if (!["overview", "tools"].includes(startPage)) return respond(request, env, { success: false, error: "INVALID_START_PAGE" }, 400);
    const preferences = value.preferences && typeof value.preferences === "object" && !Array.isArray(value.preferences) ? value.preferences : {};
    if (Object.keys(preferences).length > 100 || Object.entries(preferences).some(([key, item]) => !/^[A-Za-z0-9_.-]{1,100}$/.test(key) || (typeof item !== "string" && typeof item !== "boolean" && typeof item !== "number"))) return respond(request, env, { success: false, error: "INVALID_SETTINGS_PREFERENCES" }, 400);
    const settings = { userId: actor.user_id, tools: Object.fromEntries(entries), startPage, preferences };
    await env.DB.prepare("INSERT INTO user_settings (user_id, settings_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at").bind(actor.user_id, JSON.stringify(settings), now).run();
    return respond(request, env, { success: true, settings });
  }
  if (path === "/api/dashboard/permissions" && request.method === "PUT") {
    if (!isAdmin || !body.permissions || typeof body.permissions !== "object" || Array.isArray(body.permissions)) return forbidden();
    const adminVisibleToolIds = role === "ADMIN"
      ? new Set((await env.DB.prepare("SELECT DISTINCT t.tool_id FROM tools t INNER JOIN tool_visibility v ON v.tool_id = t.tool_id LEFT JOIN tool_visibility_users vu ON vu.tool_id = t.tool_id AND vu.user_id = ? WHERE t.enabled = 1 AND (v.mode = 'PUBLIC' OR (v.mode = 'SELECTED_USERS' AND vu.user_id IS NOT NULL))").bind(actor.user_id).all()).results.map(item => item.tool_id))
      : null;
    const statements = [];
    for (const [rawUserId, tools] of Object.entries(body.permissions)) {
      const userId = String(rawUserId).trim().toUpperCase();
      if (!/^Q-[0-9]{3,}$/.test(userId) || !tools || typeof tools !== "object" || Array.isArray(tools)) return respond(request, env, { success: false, error: "INVALID_PERMISSION_TARGET" }, 400);
      const target = await env.DB.prepare("SELECT role FROM users WHERE user_id = ?").bind(userId).first();
      if (!target || !["USER", "ADMIN"].includes(target.role) || (role === "ADMIN" && target.role !== "USER")) return forbidden();
      for (const [toolId, state] of Object.entries(tools)) {
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(toolId)) return respond(request, env, { success: false, error: "INVALID_TOOL_ID" }, 400);
        if (role === "ADMIN" && !adminVisibleToolIds.has(toolId)) return forbidden();
        const objectState = state !== null && typeof state === "object" && !Array.isArray(state);
        if (state !== null && typeof state === "object" && !objectState) return respond(request, env, { success: false, error: "INVALID_PERMISSION_STATE" }, 400);
        const current = await env.DB.prepare("SELECT can_use, forced_state, permission_type FROM tool_permissions WHERE user_id = ? AND tool_id = ?").bind(userId, toolId).first();
        if (role === "ADMIN") {
          if (objectState && (Object.prototype.hasOwnProperty.call(state, "forcedState") || Object.prototype.hasOwnProperty.call(state, "forced") || Object.keys(state).some(key => !["granted", "enabled"].includes(key)))) return forbidden();
          const enabled = objectState ? state.granted ?? state.enabled : state;
          if (typeof enabled !== "boolean") return respond(request, env, { success: false, error: "INVALID_PERMISSION_STATE" }, 400);
          if (current?.forced_state) return respond(request, env, { success: false, error: "PERMISSION_FORCED" }, 409);
          statements.push(env.DB.prepare("INSERT INTO tool_permissions (user_id, tool_id, can_use, forced_state, permission_type, updated_at) VALUES (?, ?, ?, 0, 'USER', ?) ON CONFLICT(user_id, tool_id) DO UPDATE SET can_use = excluded.can_use, updated_at = excluded.updated_at WHERE tool_permissions.forced_state = 0").bind(userId, toolId, enabled ? 1 : 0, now));
        } else {
          if (objectState && Object.keys(state).some(key => !["granted", "enabled", "forcedState", "forced", "type"].includes(key))) return respond(request, env, { success: false, error: "INVALID_PERMISSION_STATE" }, 400);
          const hasGranted = objectState && (Object.prototype.hasOwnProperty.call(state, "granted") || Object.prototype.hasOwnProperty.call(state, "enabled"));
          const hasForced = objectState && (Object.prototype.hasOwnProperty.call(state, "forcedState") || Object.prototype.hasOwnProperty.call(state, "forced"));
          const enabled = hasGranted ? state.granted ?? state.enabled : current ? Boolean(current.can_use) : typeof state === "boolean" ? state : false;
          const forcedValue = hasForced ? state.forcedState ?? state.forced : Boolean(current?.forced_state);
          const type = objectState && Object.prototype.hasOwnProperty.call(state, "type") ? state.type : current?.permission_type || "USER";
          if (typeof enabled !== "boolean" || typeof forcedValue !== "boolean" || !["USER", "ADMIN"].includes(type)) return respond(request, env, { success: false, error: "INVALID_PERMISSION_STATE" }, 400);
          statements.push(env.DB.prepare("INSERT INTO tool_permissions (user_id, tool_id, can_use, forced_state, permission_type, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, tool_id) DO UPDATE SET can_use = excluded.can_use, forced_state = excluded.forced_state, permission_type = excluded.permission_type, updated_at = excluded.updated_at").bind(userId, toolId, enabled ? 1 : 0, forcedValue ? 1 : 0, type, now));
        }
      }
    }
    if (statements.length) await env.DB.batch(statements);
    return respond(request, env, { success: true, updated: statements.length });
  }
  if (path === "/api/dashboard/visibility" && request.method === "PUT") {
    if (!isSuper || !body.visibility || typeof body.visibility !== "object" || Array.isArray(body.visibility)) return forbidden();
    const statements = [];
    const eligibleVisibilityUsers = new Set((await env.DB.prepare("SELECT user_id FROM users WHERE role IN ('USER', 'ADMIN')").all()).results.map(user => String(user.user_id).trim().toUpperCase()));
    for (const [toolId, record] of Object.entries(body.visibility)) {
      const mode = String(record?.visibility || "PRIVATE").toUpperCase();
      if (!["PRIVATE", "PUBLIC", "SELECTED_USERS"].includes(mode) || !Array.isArray(record.allowedUsers)) continue;
      statements.push(env.DB.prepare("INSERT INTO tool_visibility (tool_id, mode, updated_at) VALUES (?, ?, ?) ON CONFLICT(tool_id) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at").bind(toolId, mode, now));
      statements.push(env.DB.prepare("DELETE FROM tool_visibility_users WHERE tool_id = ?").bind(toolId));
      for (const userId of [...new Set(record.allowedUsers.map(value => String(value).trim().toUpperCase()).filter(userId => userId && eligibleVisibilityUsers.has(userId)))]) {
        statements.push(env.DB.prepare("INSERT OR IGNORE INTO tool_visibility_users (tool_id, user_id) VALUES (?, ?)").bind(toolId, userId));
      }
    }
    if (statements.length) await env.DB.batch(statements);
    return respond(request, env, { success: true });
  }
  if (path === "/api/dashboard/users" && request.method === "POST") {
    if (!isAdmin) return forbidden();
    const name = normalizePersonName(body.name);
    const newRole = String(body.role || "USER").trim().toUpperCase();
    const status = String(body.status || "Active").trim();
    const password = String(body.password || "");
    if (!name || name.length > 100 || (role === "ADMIN" ? !["USER", "ADMIN"].includes(newRole) : !["USER", "ADMIN", "SUPER_ADMIN"].includes(newRole)) || !["Active", "Inactive"].includes(status) || !password) return respond(request, env, { success: false, error: "INVALID_USER" }, 400);
    const duplicate = await env.DB.prepare("SELECT user_id FROM users WHERE LOWER(name) = LOWER(?) LIMIT 1").bind(name).first();
    if (duplicate) return respond(request, env, { success: false, error: "USER_NAME_EXISTS" }, 409);
    const sequence = await env.DB.prepare("SELECT COALESCE(MAX(CAST(SUBSTR(user_id, 3) AS INTEGER)), 0) + 1 AS next_id FROM users WHERE user_id GLOB 'Q-[0-9]*'").first();
    const userId = "Q-" + String(sequence?.next_id || 1).padStart(3, "0");
    const repository = buildPersonalRepository(userId, name);
    const passwordHash = await createPasswordHash(password);
    const encrypted = await encryptUserPassword(env, password);
    const passwordChangedAt = Math.floor(Date.now() / 1000);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (user_id, name, role, status, personal_repository, password_hash, password_ciphertext, password_encryption_iv, password_changed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(userId, name, newRole, status, repository, passwordHash, encrypted.ciphertext, encrypted.iv, passwordChangedAt, now, now),
      env.DB.prepare("INSERT INTO user_activity_logs (user_id, actor_id, event_type, details_json, created_at) VALUES (?, ?, 'ACCOUNT_CREATED', ?, ?)").bind(userId, actor.user_id, JSON.stringify({ createdBy: actor.user_id, createdByName: actor.name }), now)
    ]);
    return respond(request, env, { success: true, user: { id: userId, name, role: newRole, status, repository } }, 201);
  }
  if (path === "/api/dashboard/users/cleanup" && request.method === "POST") {
    if (!isSuper || actor.user_id !== "Q-001") return forbidden();
    const keeper = await env.DB.prepare("SELECT user_id, name, role, status FROM users WHERE user_id = 'Q-001'").first();
    if (!keeper || keeper.role !== "SUPER_ADMIN" || keeper.status !== "Active" || String(keeper.name || "").trim().replace(/\s+/g, " ").toUpperCase() !== "MOHAMED SALEH") return respond(request, env, { success: false, error: "PROTECTED_ADMIN_ACCOUNT_INVALID" }, 409);
    const requestId = "USER_CLEANUP_KEEP_Q001_20261121";
    const previous = await env.DB.prepare("SELECT status, result_json FROM network_transactions WHERE request_id = ?").bind(requestId).first();
    if (previous?.status === "COMPLETED") {
      let result = {};
      try { result = JSON.parse(previous.result_json || "{}"); } catch {}
      return respond(request, env, { success: true, alreadyApplied: true, deletedCount: Number(result.deletedCount || 0), deletedUsers: Array.isArray(result.deletedUsers) ? result.deletedUsers : [], nextUserId: "Q-002" });
    }
    const targets = await env.DB.prepare("SELECT user_id, name, role FROM users WHERE user_id <> 'Q-001' ORDER BY user_id").all();
    const deletedUsers = (targets.results || []).map(user => ({ id: user.user_id, name: user.name, role: user.role }));
    const details = { keptUserId: "Q-001", deletedUsers, deletedCount: deletedUsers.length, nextUserId: "Q-002", preservedAnnouncementAuthorNames: true };
    const result = { deletedUsers: deletedUsers.map(user => user.id), deletedCount: deletedUsers.length, nextUserId: "Q-002" };
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO network_transactions (request_id, request_type, status, payload_json, result_json, created_at, updated_at) VALUES (?, 'USER_CLEANUP', 'RUNNING', ?, '{}', ?, ?)").bind(requestId, JSON.stringify({ keepUserId: "Q-001" }), now, now),
      env.DB.prepare("UPDATE announcements SET author_id = 'Q-001' WHERE author_id <> 'Q-001' AND EXISTS (SELECT 1 FROM network_transactions WHERE request_id = ? AND status = 'RUNNING')").bind(requestId),
      env.DB.prepare("DELETE FROM users WHERE user_id <> 'Q-001' AND EXISTS (SELECT 1 FROM network_transactions WHERE request_id = ? AND status = 'RUNNING')").bind(requestId),
      env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) SELECT ?, 'DELETE_OTHER_USERS', 'USER', 'BULK', ?, ? WHERE EXISTS (SELECT 1 FROM network_transactions WHERE request_id = ? AND status = 'RUNNING')").bind(actor.user_id, JSON.stringify(details), now, requestId),
      env.DB.prepare("UPDATE network_transactions SET status = 'COMPLETED', result_json = ?, updated_at = ? WHERE request_id = ? AND status = 'RUNNING'").bind(JSON.stringify(result), now, requestId)
    ]);
    const completed = await env.DB.prepare("SELECT status, result_json FROM network_transactions WHERE request_id = ?").bind(requestId).first();
    let finalResult = result;
    try { if (completed?.result_json) finalResult = JSON.parse(completed.result_json); } catch {}
    if (completed?.status !== "COMPLETED") return respond(request, env, { success: false, error: "USER_CLEANUP_NOT_COMPLETED" }, 503);
    return respond(request, env, { success: true, alreadyApplied: false, ...finalResult });
  }
  if (path.startsWith("/api/dashboard/users/") && path.endsWith("/password") && request.method === "GET") {
    if (!isSuper) return forbidden();
    const userId = decodeURIComponent(path.split("/").slice(-2, -1)[0]).trim().toUpperCase();
    const target = await env.DB.prepare("SELECT user_id, name, role, password_ciphertext, password_encryption_iv FROM users WHERE user_id = ?").bind(userId).first();
    if (!target) return respond(request, env, { success: false, error: "USER_NOT_FOUND" }, 404);
    if (!target.password_ciphertext || !target.password_encryption_iv) return respond(request, env, { success: false, error: "PASSWORD_NOT_AVAILABLE", message: "This password was created before password recovery was enabled. Reset it to make it viewable." }, 409);
    try {
      const password = await decryptUserPassword(env, target.password_ciphertext, target.password_encryption_iv);
      await env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'VIEW_USER_PASSWORD', 'USER', ?, ?, ?)").bind(actor.user_id, userId, JSON.stringify({ targetName: target.name, targetRole: target.role }), now).run();
      return respond(request, env, { success: true, user: { id: target.user_id, name: target.name, role: target.role }, password });
    } catch {
      return respond(request, env, { success: false, error: "PASSWORD_DECRYPTION_FAILED" }, 503);
    }
  }
  if (path.startsWith("/api/dashboard/users/") && path.endsWith("/password") && request.method === "POST") {
    if (!isAdmin) return forbidden();
    const userId = decodeURIComponent(path.split("/").slice(-2, -1)[0]).trim().toUpperCase();
    const target = await env.DB.prepare("SELECT role, status FROM users WHERE user_id = ?").bind(userId).first();
    const password = String(body.password || "");
    if (!target || target.status !== "Active" || (role === "ADMIN" && target.role !== "USER")) return forbidden();
    if (!password) return respond(request, env, { success: false, error: "PASSWORD_REQUIRED" }, 400);
    const hash = await createPasswordHash(password);
    const encrypted = await encryptUserPassword(env, password);
    const timestamp = Math.floor(Date.now() / 1000);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET password_hash = ?, password_ciphertext = ?, password_encryption_iv = ?, password_changed_at = ?, failed_login_count = 0, locked_until = 0 WHERE user_id = ?").bind(hash, encrypted.ciphertext, encrypted.iv, timestamp, userId),
      env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(timestamp, userId)
    ]);
    return respond(request, env, { success: true, userId });
  }
  if (path.startsWith("/api/dashboard/users/") && path.endsWith("/ctopia-extension") && request.method === "PUT") {
    if (!isSuper) return forbidden();
    const userId = decodeURIComponent(path.split("/").slice(-2, -1)[0]).trim().toUpperCase();
    const target = await env.DB.prepare("SELECT user_id, name, ctopia_extension FROM users WHERE user_id = ?").bind(userId).first();
    if (!target) return respond(request, env, { success: false, error: "USER_NOT_FOUND" }, 404);
    const raw = body.extension === null || body.extension === undefined ? "" : String(body.extension).trim();
    const extension = raw ? normalizeCtopiaExtension(raw) : "";
    if (raw && !extension) return respond(request, env, { success: false, error: "INVALID_CTOPIA_EXTENSION", message: "The Qtopia extension must be 2 to 8 digits." }, 400);
    const previous = target.ctopia_extension || null;
    if ((previous || "") === extension) return respond(request, env, { success: true, user: { id: userId, ctopiaExtension: previous } });
    if (extension) {
      const owner = await env.DB.prepare("SELECT user_id, name FROM users WHERE ctopia_extension = ? AND user_id <> ? LIMIT 1").bind(extension, userId).first();
      if (owner) return respond(request, env, { success: false, error: "CTOPIA_EXTENSION_IN_USE", message: "Extension " + extension + " is already registered to " + owner.name + " (" + owner.user_id + ")." }, 409);
    }
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET ctopia_extension = ?, updated_at = ? WHERE user_id = ?").bind(extension || null, now, userId),
      env.DB.prepare("UPDATE ctopia_devices SET owner_user_id = NULL, status = 'PAIRING', expires_at = ? WHERE owner_user_id = ? AND status = 'PAIRED'").bind(Math.floor(Date.now() / 1000) + 600, userId),
      env.DB.prepare("INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details_json, created_at) VALUES (?, 'SET_CTOPIA_EXTENSION', 'USER', ?, ?, ?)").bind(actor.user_id, userId, JSON.stringify({ targetName: target.name, previousExtension: previous, extension: extension || null }), now)
    ]);
    return respond(request, env, { success: true, user: { id: userId, ctopiaExtension: extension || null } });
  }
  if (path.startsWith("/api/dashboard/users/") && request.method === "PATCH") {
    if (!isAdmin) return forbidden();
    const userId = decodeURIComponent(path.split("/").pop()).trim().toUpperCase();
    const target = await env.DB.prepare("SELECT user_id, role, status FROM users WHERE user_id = ?").bind(userId).first();
    if (!target || (role === "ADMIN" && target.role !== "USER") || userId === actor.user_id) return forbidden();
    if (Object.prototype.hasOwnProperty.call(body, "id") || Object.prototype.hasOwnProperty.call(body, "userId") || Object.prototype.hasOwnProperty.call(body, "username")) return respond(request, env, { success: false, error: "USER_ID_IMMUTABLE" }, 400);
    const nextRole = body.role === undefined ? target.role : String(body.role).toUpperCase();
    const nextStatus = body.status === undefined ? target.status : String(body.status);
    const nextName = body.name === undefined ? null : normalizePersonName(body.name);
    if (nextName !== null && (!nextName || nextName.length > 100)) return respond(request, env, { success: false, error: "INVALID_NAME" }, 400);
    if (nextName !== null) {
      const duplicate = await env.DB.prepare("SELECT user_id FROM users WHERE LOWER(name) = LOWER(?) AND user_id <> ? LIMIT 1").bind(nextName, userId).first();
      if (duplicate) return respond(request, env, { success: false, error: "USER_NAME_EXISTS" }, 409);
    }
    const nextRepository = nextName === null ? null : buildPersonalRepository(userId, nextName);
    if (![ "USER", "ADMIN", "SUPER_ADMIN" ].includes(nextRole) || ![ "Active", "Inactive" ].includes(nextStatus) || (role === "ADMIN" && nextRole !== "USER")) return respond(request, env, { success: false, error: "INVALID_USER_UPDATE" }, 400);
    if (target.role === "SUPER_ADMIN" && (nextRole !== "SUPER_ADMIN" || nextStatus !== "Active")) {
      const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'SUPER_ADMIN' AND status = 'Active'").first();
      if (Number(count?.total || 0) <= 1) return respond(request, env, { success: false, error: "LAST_SUPER_ADMIN" }, 400);
    }
    await env.DB.prepare("UPDATE users SET name = COALESCE(?, name), personal_repository = COALESCE(?, personal_repository), role = ?, status = ?, updated_at = ? WHERE user_id = ?").bind(nextName, nextRepository, nextRole, nextStatus, now, userId).run();
    if (nextStatus !== "Active") await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(Math.floor(Date.now() / 1000), userId).run();
    return respond(request, env, { success: true, user: { id: userId, name: nextName, role: nextRole, status: nextStatus, repository: nextRepository } });
  }
  if (path.startsWith("/api/dashboard/users/") && request.method === "DELETE") {
    if (!isAdmin) return forbidden();
    const userId = decodeURIComponent(path.split("/").pop()).toUpperCase();
    const target = await env.DB.prepare("SELECT role FROM users WHERE user_id = ?").bind(userId).first();
    if (!target || userId === actor.user_id || (role === "ADMIN" && target.role !== "USER")) return forbidden();
    if (target.role === "SUPER_ADMIN") {
      const count = await env.DB.prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'SUPER_ADMIN' AND status = 'Active'").first();
      if (Number(count?.total || 0) <= 1) return respond(request, env, { success: false, error: "LAST_SUPER_ADMIN" }, 409);
    }
    await env.DB.prepare("DELETE FROM users WHERE user_id = ?").bind(userId).run();
    return respond(request, env, { success: true });
  }
  if (path === "/api/dashboard/users" && request.method === "GET") {
    if (!isAdmin) return forbidden();
    const result = await env.DB.prepare("SELECT user_id AS id, name, role, status, personal_repository AS repository, ctopia_extension AS ctopiaExtension FROM users ORDER BY user_id").all();
    return respond(request, env, { success: true, users: result.results || [] });
  }
  if (path === "/api/dashboard/announcements" && request.method === "GET") {
    const result = await env.DB.prepare("SELECT announcement_id AS id, author_id, author_name, body, created_at, updated_at FROM announcements ORDER BY created_at DESC").all();
    return respond(request, env, { success: true, announcements: result.results || [] });
  }
  if (path === "/api/dashboard/announcements" && request.method === "POST") {
    if (!isAdmin || typeof body.body !== "string" || !body.body.trim() || body.body.length > 6000) return respond(request, env, { success: false, error: "INVALID_ANNOUNCEMENT" }, 400);
    const requestedId = String(body.id || "").trim();
    const id = requestedId && /^[A-Za-z0-9_-]{1,100}$/.test(requestedId) ? requestedId : "ANN-" + randomToken().slice(0, 20).toUpperCase();
    await env.DB.prepare("INSERT INTO announcements (announcement_id, author_id, author_name, body, cycle, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, actor.user_id, actor.name, body.body.trim(), String(body.cycle || ""), now, now, actor.user_id).run();
    return respond(request, env, { success: true, id });
  }
  if (path.startsWith("/api/dashboard/announcements/") && request.method === "PATCH") {
    if (!isAdmin) return forbidden();
    const id = decodeURIComponent(path.split("/").pop());
    const text = String(body.body || "").trim();
    if (!text || text.length > 10000) return respond(request, env, { success: false, error: "INVALID_ANNOUNCEMENT" }, 400);
    const result = await env.DB.prepare("UPDATE announcements SET body = ?, cycle = ?, updated_at = ?, updated_by = ? WHERE announcement_id = ?").bind(text, String(body.cycle || ""), now, actor.user_id, id).run();
    return result.meta?.changes ? respond(request, env, { success: true, id }) : respond(request, env, { success: false, error: "NOT_FOUND" }, 404);
  }
  if (path.startsWith("/api/dashboard/announcements/") && request.method === "DELETE") {
    if (!isAdmin) return forbidden();
    const id = decodeURIComponent(path.split("/").pop());
    await env.DB.prepare("DELETE FROM announcements WHERE announcement_id = ?").bind(id).run();
    return respond(request, env, { success: true });
  }
  if (path === "/api/dashboard/transactions" && request.method === "GET") {
    if (!isSuper) return forbidden();
    const result = await env.DB.prepare("SELECT request_id, request_type, status, payload_json, result_json, created_at, updated_at FROM network_transactions WHERE request_type <> 'SITE_ACCESS_CONFIG' ORDER BY created_at DESC LIMIT 500").all();
    return respond(request, env, { success: true, transactions: (result.results || []).map(item => ({ ...item, payload: JSON.parse(item.payload_json || "{}"), result: JSON.parse(item.result_json || "{}") })) });
  }
  if (path === "/api/dashboard/transactions" && request.method === "POST") {
    if (!isAdmin || !body.requestId || !body.requestType || !body.payload || typeof body.payload !== "object") return forbidden();
    await env.DB.prepare("INSERT INTO network_transactions (request_id, request_type, status, payload_json, result_json, created_at, updated_at) VALUES (?, ?, 'PENDING', ?, '{}', ?, ?)").bind(String(body.requestId), String(body.requestType), JSON.stringify(body.payload), now, now).run();
    return respond(request, env, { success: true, requestId: body.requestId });
  }
  return null;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/site-access.json") {
      if (request.method !== "GET") return new Response(null, { status: 405 });
      const config = await readSiteAccessConfig(env);
      const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store, no-cache, must-revalidate, max-age=0", "x-content-type-options": "nosniff" });
      const origin = allowedOrigin(request, env);
      if (origin) headers.set("access-control-allow-origin", origin);
      return new Response(JSON.stringify(config), { headers });
    }
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") {
        const origin = allowedOrigin(request, env);
        return new Response(null, { status: 204, headers: origin ? { "access-control-allow-origin": origin, "access-control-allow-methods": "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS", "access-control-allow-headers": "content-type, authorization, x-setup-secret", "access-control-max-age": "86400", "vary": "Origin" } : {} });
      }
      if (url.pathname.startsWith("/api/tools/assets/")) {
        if (!["GET", "HEAD"].includes(request.method)) return respond(request, env, { success: false, error: "METHOD_NOT_ALLOWED" }, 405);
        let filename = "";
        try { filename = decodeURIComponent(url.pathname.slice("/api/tools/assets/".length)); } catch {}
        if (!/^[a-z0-9-]+\.js$/i.test(filename)) return respond(request, env, { success: false, error: "INVALID_TOOL_ASSET" }, 400);
        const assetUrl = new URL("/tools/" + encodeURIComponent(filename), request.url);
        assetUrl.search = url.search;
        const asset = await env.ASSETS.fetch(new Request(assetUrl, { method: request.method, cache: "no-store" }));
        const headers = new Headers(asset.headers);
        headers.set("cache-control", "no-store, no-cache, must-revalidate, max-age=0");
        headers.set("cdn-cache-control", "no-store");
        const origin = allowedOrigin(request, env);
        headers.delete("access-control-allow-origin");
        if (origin) headers.set("access-control-allow-origin", origin);
        headers.set("access-control-allow-methods", "GET, HEAD, OPTIONS");
        headers.set("vary", "Origin");
        return new Response(request.method === "HEAD" ? null : asset.body, { status: asset.status, statusText: asset.statusText, headers });
      }
      if (url.pathname === "/api/version" && request.method === "GET") return respond(request, env, { success: true, version: env.CF_VERSION_METADATA?.id || "unversioned", environment: env.YODAWY_ENVIRONMENT || "PRODUCTION" });
      if (url.pathname === "/api/health" && request.method === "GET") return respond(request, env, { success: true, service: "YODAWY Dashboard API", status: "online", version: "2", environment: env.YODAWY_ENVIRONMENT || "PRODUCTION" });
      if (url.pathname === "/api/ready" && request.method === "GET") {
        try {
          const required = ["users", "sessions", "tools", "tool_permissions", "tool_visibility", "tool_visibility_users", "user_settings", "announcements", "network_transactions", "audit_logs", "user_activity_logs", "portal_accounts", "insurance_password_defaults", "insurance_password_overrides", "ctopia_devices", "ctopia_call_requests"];
          const result = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (" + required.map(() => "?").join(",") + ")").bind(...required).all();
          const existing = new Set((result.results || []).map(item => item.name));
          const missing = required.filter(name => !existing.has(name));
          const ready = missing.length === 0;
          return respond(request, env, { success: ready, database: ready ? "connected" : "schema_incomplete", missingTables: missing }, ready ? 200 : 503);
        } catch { return respond(request, env, { success: false, database: "unavailable" }, 503); }
      }
      if (url.pathname.startsWith("/api/ctopia/")) return ctopiaRoutes(request, env, url.pathname);
      if (url.pathname.startsWith("/api/portal-accounts") || url.pathname.startsWith("/api/open-erx/")) {
        const accounts = await portalAccountRoutes(request, env, url.pathname);
        if (accounts) return accounts;
      }
      const auth = await authRoutes(request, env, url.pathname);
      if (auth) return auth;
      if (url.pathname.startsWith("/api/dashboard/")) {
        const dashboard = await dashboardRoutes(request, env, url.pathname);
        if (dashboard) return dashboard;
      }
      return respond(request, env, { success: false, error: "NOT_FOUND" }, 404);
    }
    const response = await env.ASSETS.fetch(request);
    if (url.pathname.startsWith("/runtime/webfonts/")) {
      const headers = new Headers(response.headers);
      headers.delete("access-control-allow-origin");
      const origin = allowedOrigin(request, env);
      headers.delete("access-control-allow-origin");
      if (origin) { headers.set("access-control-allow-origin", origin); headers.set("vary", "Origin"); }
      headers.set("access-control-allow-methods", "GET, HEAD, OPTIONS");
      headers.set("cross-origin-resource-policy", "cross-origin");
      headers.set("cache-control", "public, max-age=31536000, immutable");
      if (url.pathname.endsWith(".woff2")) headers.set("content-type", "font/woff2");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }
    const origin = allowedOrigin(request, env);
    const headers = new Headers(response.headers);
    headers.delete("access-control-allow-origin");
    if (!origin) return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    headers.set("access-control-allow-origin", origin);
    headers.set("vary", "Origin");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};
