import test from "node:test";
import assert from "node:assert/strict";
import { refreshQuotes } from "../src/services/market-data.js";

const config = {
  force: true,
  supabaseConfig: { url: "https://projeto.example/", anonKey: "publica-ficticia" },
  session: { access_token: "sessao-ficticia" },
};
const asset = symbol => ({ symbol, quoteSource: "edge_b3" });

test("B3 exige sessão, evita chamadas sem login e sinaliza sessão recusada", async t => {
  const network = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }));
  const assets = [asset("PETR4")];
  const offline = await refreshQuotes(assets, { ...config, session: null });
  assert.match(offline.errors[0].reason, /login/);
  assert.equal(network.mock.callCount(), 0);
  const refused = await refreshQuotes(assets, config);
  assert.equal(network.mock.callCount(), 1);
  assert.match(refused.errors[0].reason, /sessão expirada/i);
  assert.equal(Object.keys(refused.updates).length, 0);
});

test("B3 envia apenas símbolos únicos em lotes autenticados de até 20", async t => {
  const assets = Array.from({ length: 21 }, (_, i) => asset("TEST" + i));
  const updatedAt = "2025-01-02T14:00:00Z";
  const network = t.mock.method(globalThis, "fetch", async (_, options) => {
    const { symbols } = JSON.parse(options.body);
    return Response.json({ quotes: symbols.map(symbol => ({ symbol, priceCents: 1234, updatedAt })) });
  });
  const result = await refreshQuotes([...assets, asset("test0")], config);
  assert.deepEqual(result.errors, []);
  assert.equal(Object.keys(result.updates).length, 21);
  assert.equal(result.updates["edge_b3:TEST20"].lastQuotedAt, updatedAt);
  assert.equal(network.mock.callCount(), 2);
  for (const [i, call] of network.mock.calls.entries()) {
    const [url, options] = call.arguments;
    assert.equal(url, "https://projeto.example/functions/v1/market-quotes");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.apikey, config.supabaseConfig.anonKey);
    assert.equal(options.headers.Authorization, "Bearer sessao-ficticia");
    assert.deepEqual(JSON.parse(options.body), {
      symbols: assets.slice(i * 20, (i + 1) * 20).map(item => item.symbol),
    });
  }
});
