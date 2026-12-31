// Shared by the Express and Vercel handlers. Never trust a caller's user ID.
const MAX_BODY_BYTES = 96 * 1024;
const bytes = (value) => Buffer.byteLength(value, "utf8");
const reply = (res, status, body) => res.status(status).json(body);

function parseInput(kind, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  if (bytes(JSON.stringify(body)) > MAX_BODY_BYTES) return null;
  if (kind === "scan") {
    return typeof body.text === "string" && body.text.trim() && body.text.length <= 24000
      ? { text: body.text.trim() } : null;
  }
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > 25) return null;
  const messages = [];
  for (const message of body.messages) {
    if (!message || !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string" || !message.content.trim() ||
        message.content.length > 8000) return null;
    messages.push({ role: message.role, content: message.content.trim() });
  }
  if (messages.at(-1).role !== "user" || messages.reduce((n, m) => n + m.content.length, 0) > 40000) return null;
  return { messages };
}

function validateOutput(kind, raw) {
  const result = JSON.parse(raw);
  if (kind === "scan") {
    if (!Array.isArray(result) || result.length === 0 || result.length > 2000 ||
        !result.every(s => s && typeof s.text === "string" && s.text.trim() &&
          ["none", "low", "medium", "high"].includes(s.severity) &&
          (s.severity === "none" || (typeof s.biasType === "string" && typeof s.explanation === "string")))) {
      throw new Error("Invalid scan response");
    }
    return result.map(({ text, severity, biasType, explanation }) => ({
      text, severity, ...(severity !== "none" ? { biasType, explanation } : {}),
    }));
  }
  if (!result || typeof result.analytics !== "string" || !result.analytics.trim() ||
      typeof result.biasDetected !== "boolean") throw new Error("Invalid chat response");
  const { analytics, biasDetected, biasType, biasSeverity, biasTrigger, biasExplanation, recommendations } = result;
  if (biasDetected && (typeof biasType !== "string" || !["High", "Medium", "Low"].includes(biasSeverity) ||
      typeof biasTrigger !== "string" || typeof biasExplanation !== "string" ||
      !Array.isArray(recommendations) || !recommendations.every(r => typeof r === "string"))) {
    throw new Error("Invalid bias response");
  }
  return { analytics, biasDetected, ...(biasDetected ? { biasType, biasSeverity, biasTrigger, biasExplanation, recommendations } : {}) };
}

function allowedOrigin(origin, env, host) {
  if (!origin) return true; // Authentication remains mandatory for non-browser callers.
  const configured = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const vercelOrigins = [env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL].filter(Boolean).map(h => "https://" + h);
  const localOrigins = env.NODE_ENV !== "production" ? ["http://localhost:8080", "http://127.0.0.1:8080"] : [];
  // Same-origin browser calls to the deployment; don't trust a client-supplied origin alone.
  const sameOrigin = host && /^[-.a-z0-9]+(?::[0-9]+)?$/i.test(host) && origin === "https://" + host;
  return sameOrigin || [...configured, ...vercelOrigins, ...localOrigins].includes(origin);
}

function supabaseConfig(env) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase not configured");
  const base = new URL(url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (base.protocol !== "https:" && !(local && base.protocol === "http:")) throw new Error("Invalid Supabase URL");
  return { base: base.origin, key };
}

async function authorizedFetch(path, token, env, fetchImpl, method = "GET") {
  const { base, key } = supabaseConfig(env);
  return fetchImpl(base + path, {
    method,
    headers: { apikey: key, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
}

// Dependency injection permits credential-free tests on both deployment paths.
export function createAiHandler(kind, { generate, env = process.env, fetchImpl = globalThis.fetch }) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    const origin = req.headers.origin;
    if (!allowedOrigin(origin, env, req.headers.host)) return reply(res, 403, { error: "Origin not allowed" });
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    }
    if (req.method === "OPTIONS") return res.status(204).end();
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST, OPTIONS");
      return reply(res, 405, { error: "Method not allowed" });
    }
    const match = typeof req.headers.authorization === "string" &&
      /^Bearer ([A-Za-z0-9._~-]{1,8192})$/i.exec(req.headers.authorization);
    if (!match) return reply(res, 401, { error: "Sign in to use AI" });
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
      return reply(res, 415, { error: "Expected JSON" });
    }
    const input = parseInput(kind, req.body);
    if (!input) return reply(res, 400, { error: "Invalid or oversized AI request" });
    const token = match[1];
    try {
      const auth = await authorizedFetch("/auth/v1/user", token, env, fetchImpl);
      if (auth.status === 401 || auth.status === 403) return reply(res, 401, { error: "Session expired or invalid" });
      if (!auth.ok || !(await auth.json()).id) return reply(res, 503, { error: "Authentication unavailable" });
      const quota = await authorizedFetch("/rest/v1/rpc/consume_ai_quota", token, env, fetchImpl, "POST");
      if (!quota.ok) return reply(res, 503, { error: "AI quota service unavailable" });
      const allowed = await quota.json();
      if (allowed === false) return reply(res, 429, { error: "AI request limit reached. Try again later." });
      if (allowed !== true) return reply(res, 503, { error: "AI quota service unavailable" });
    } catch {
      return reply(res, 503, { error: "Authentication or quota service unavailable" });
    }
    try {
      const result = validateOutput(kind, await generate(kind, input));
      return reply(res, 200, { content: JSON.stringify(result) });
    } catch (error) {
      if (error?.code === "AI_NOT_CONFIGURED") return reply(res, 503, { error: "Gemini is not configured for this deployment. Local analysis remains available." });
      // Do not log or return provider errors, prompts, authorization headers or API keys.
      return reply(res, 502, { error: "AI service unavailable or returned an invalid response" });
    }
  };
}
