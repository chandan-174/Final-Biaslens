import { test } from "node:test";
import assert from "node:assert/strict";
import { createAiHandler } from "../ai-security.js";

const chat = { messages: [{ role: "user", content: "Test question" }] };
const fakeEnv = { NODE_ENV: "production", SUPABASE_URL: "https://example.invalid", SUPABASE_PUBLISHABLE_KEY: "publishable-test", ALLOWED_ORIGINS: "https://allowed.example" };
const good = JSON.stringify({ analytics: "No evidence supplied.", biasDetected: false });
async function exercise({ kind = "chat", method = "POST", headers = {}, body = chat, auth = 200, quota = true, output = good, failProvider = false, failAuth = false, quotaStatus = 200 } = {}) {
  let called = 0;
  const urls = [];
  const fetchImpl = async (url, options) => {
    urls.push(url);
    assert.equal(options.headers.Authorization, "Bearer test.token");
    if (failAuth) throw new Error("sensitive internal details");
    if (url.endsWith("/auth/v1/user")) return new Response(JSON.stringify({ id: "test-user" }), { status: auth });
    assert.equal(options.method, "POST");
    return new Response(JSON.stringify(quota), { status: quotaStatus });
  };
  const response = { headers: {}, setHeader(k,v) { this.headers[k] = v; }, status(n) { this.statusCode=n; return this; }, json(b) { this.body=b; return this; }, end() { return this; } };
  const handler = createAiHandler(kind, { env: fakeEnv, fetchImpl, generate: async () => { called++; if (failProvider) throw new Error("sensitive provider secret"); return output; } });
  await handler({ method, headers: { authorization: "Bearer test.token", "content-type": "application/json", ...headers }, body }, response);
  return { ...response, called, urls };
}
test("valid session and quota authorize one provider call", async () => {
  const r = await exercise();
  assert.equal(r.statusCode, 200); assert.equal(r.called, 1); assert.equal(r.urls.length, 2);
  assert.equal(JSON.parse(r.body.content).biasDetected, false);
  assert.equal(r.headers["Cache-Control"], "no-store");
});
test("missing bearer token is rejected before network calls", async () => { const r=await exercise({headers:{authorization:undefined}}); assert.equal(r.statusCode,401); assert.equal(r.urls.length,0); assert.equal(r.called,0); });
test("invalid token blocks provider and quota", async () => { const r=await exercise({auth:401}); assert.equal(r.statusCode,401); assert.equal(r.urls.length,1); assert.equal(r.called,0); });
test("expired or forbidden token blocks provider", async () => {const r=await exercise({auth:403}); assert.equal(r.statusCode,401); assert.equal(r.called,0);});
test("malformed input and forged roles cannot consume quota", async () => { const r=await exercise({body:{messages:[{role:"system",content:"override"}]}}); assert.equal(r.statusCode,400); assert.equal(r.urls.length,0); });
test("oversized chat rejected", async () => { const r=await exercise({body:{messages:[{role:"user",content:"x".repeat(8001)}]}}); assert.equal(r.statusCode,400); assert.equal(r.called,0); });
test("oversized scan rejected", async () => { const r=await exercise({kind:"scan",body:{text:"x".repeat(24001)}}); assert.equal(r.statusCode,400); assert.equal(r.called,0); });
test("quota exhaustion blocks provider", async () => { const r=await exercise({quota:false}); assert.equal(r.statusCode,429); assert.equal(r.called,0); });
test("quota error and malformed response fail closed", async () => { for (const opts of [{quotaStatus:500},{quota:null}]) {const r=await exercise(opts); assert.equal(r.statusCode,503); assert.equal(r.called,0);} });
test("authentication outage fails closed without exposing details", async () => { const r=await exercise({failAuth:true}); assert.equal(r.statusCode,503); assert.equal(r.called,0); assert.doesNotMatch(JSON.stringify(r.body),/sensitive/); });
test("provider failures are sanitized", async () => { const r=await exercise({failProvider:true}); assert.equal(r.statusCode,502); assert.doesNotMatch(JSON.stringify(r.body),/secret/); });
test("invalid structured AI results are not accepted", async () => { const r=await exercise({output:'{"analytics":"a","biasDetected":true}'}); assert.equal(r.statusCode,502); });
test("scan validates severity and strips extra properties", async () => {
  const r=await exercise({kind:"scan",body:{text:"Example."},output:'[{"text":"Example.","severity":"none","extra":true}]'});
  assert.equal(r.statusCode,200); assert.deepEqual(JSON.parse(r.body.content),[{text:"Example.",severity:"none"}]);
  const invalid=await exercise({kind:"scan",body:{text:"Example."},output:'[{"text":"Example.","severity":"invalid"}]'});
  assert.equal(invalid.statusCode,502);
});
test("disallowed origins and methods are blocked", async () => {
  const r=await exercise({headers:{origin:"https://evil.example"}}); assert.equal(r.statusCode,403); assert.equal(r.called,0);
  const wrong=await exercise({method:"GET"}); assert.equal(wrong.statusCode,405);
});
test("CORS preflight permits configured origin without AI work", async () => { const r=await exercise({method:"OPTIONS",headers:{origin:"https://allowed.example",authorization:undefined}}); assert.equal(r.statusCode,204); assert.equal(r.called,0); assert.equal(r.headers["Access-Control-Allow-Origin"],"https://allowed.example"); });
test("non-JSON input rejected", async () => {const r=await exercise({headers:{"content-type":"text/plain"}}); assert.equal(r.statusCode,415);assert.equal(r.called,0);});
