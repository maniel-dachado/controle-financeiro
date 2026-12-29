import test from "node:test";
import assert from "node:assert/strict";

// Exercita o handler real sem servidor, credenciais ou chamadas à rede.
const origin = "https://site.example";
const endpoint = "https://projeto.example/functions/v1/market-quotes";
const authEndpoint = "https://projeto.example/auth/v1/user";
let handler;

test.before(async () => {
  globalThis.Deno = { serve: fn => { handler = fn; } };
  await import("../supabase/functions/market-quotes/index.ts");
});
test.after(() => { delete globalThis.Deno; });

function setup(t, { env = {}, authStatus = 200, results = [] } = {}) {
  const config = {
    ALLOWED_ORIGIN: origin,
    SUPABASE_URL: "https://projeto.example/",
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: "publica-ficticia" }),
    SUPABASE_ANON_KEY: "legada-ficticia",
    BRAPI_TOKEN: "brapi-ficticio",
    ...env,
  };
  Deno.env = { get: key => config[key] };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, headers: options.headers });
    if (url === authEndpoint) return Response.json({}, { status: authStatus });
    return Response.json({ results });
  });
  return calls;
}

function invoke({ method = "POST", source = origin, symbols = ["PETR4"], signed = true } = {}) {
  const headers = { Origin: source, "Content-Type": "application/json" };
  if (signed) headers.Authorization = "Bearer sessao-ficticia";
  return handler(new Request(endpoint, {
    method, headers, body: method === "POST" ? JSON.stringify({ symbols }) : undefined,
  }));
}

test("CORS aceita a origem configurada e recusa outras antes de consultar serviços", async t => {
  const calls = setup(t);
  const preflight = await invoke({ method: "OPTIONS", signed: false });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  const denied = await invoke({ source: "https://outro.example" });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has("access-control-allow-origin"), false);
  assert.equal(calls.length, 0);
});

test("sem sessão ou com sessão recusada, a função não consulta a brapi", async t => {
  const calls = setup(t, { authStatus: 401 });
  assert.equal((await invoke({ signed: false })).status, 401);
  assert.equal((await invoke()).status, 401);
  assert.deepEqual(calls.map(call => call.url), [authEndpoint]);
});

test("chave legada funciona e os símbolos restritos exigem BRAPI_TOKEN", async t => {
  const calls = setup(t, { env: { SUPABASE_PUBLISHABLE_KEYS: undefined, BRAPI_TOKEN: undefined } });
  const result = await invoke({ symbols: ["BBDC4"] });
  assert.match((await result.json()).errors[0].reason, /BRAPI_TOKEN/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.apikey, "legada-ficticia");
});

test("sem token da brapi só envia símbolos públicos após autenticar", async t => {
  const calls = setup(t, { env: { BRAPI_TOKEN: undefined }, results: [
    { symbol: "PETR4", regularMarketPrice: 41.63, regularMarketTime: "2026-12-28T21:00:00Z" },
  ] });
  const response = await invoke({ symbols: ["PETR4", "BBDC4"] });
  const { quotes, errors } = await response.json();
  assert.equal(quotes[0].priceCents, 4163);
  assert.equal(errors[0].symbol, "BBDC4");
  assert.equal(calls[1].url, "https://brapi.dev/api/quote/PETR4");
  assert.equal(calls[1].headers.Authorization, undefined);
});

test("lote inválido ou acima do limite não chega à brapi", async t => {
  const calls = setup(t);
  assert.equal((await invoke({ symbols: ["!"] })).status, 400);
  assert.equal((await invoke({ symbols: Array(21).fill("PETR4") })).status, 400);
  assert.deepEqual(calls.map(call => call.url), [authEndpoint, authEndpoint]);
});

test("consulta autenticada separa credenciais, preserva o horário e descarta preços sem data", async t => {
  const calls = setup(t, { results: [
    { symbol: "PETR4", regularMarketPrice: 41.63, regularMarketTime: "2026-12-28T18:00:00-03:00" },
    { symbol: "VALE3", regularMarketPrice: 55.22 },
    { symbol: "ITUB4", regularMarketPrice: 25, regularMarketTime: "2026-12-28T21:00:00Z" },
  ] });
  const response = await invoke({ symbols: ["petr4", " PETR4 ", "VALE3"] });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.deepEqual(calls, [
    { url: authEndpoint, headers: { apikey: "publica-ficticia", Authorization: "Bearer sessao-ficticia" } },
    { url: "https://brapi.dev/api/quote/PETR4,VALE3", headers: { Authorization: "Bearer brapi-ficticio", Accept: "application/json" } },
  ]);
  const { quotes, errors } = await response.json();
  assert.deepEqual(quotes, [{ symbol: "PETR4", priceCents: 4163, updatedAt: "2026-12-28T21:00:00.000Z" }]);
  assert.deepEqual(errors.map(error => error.symbol), ["VALE3"]);
});
