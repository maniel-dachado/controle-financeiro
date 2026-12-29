import test from "node:test";
import assert from "node:assert/strict";
import { saveSupabaseConfig } from "../src/services/storage.js";
import { signIn, getQuoteSession } from "../src/services/supabase-client.js";
import { refreshQuotes } from "../src/services/market-data.js";

const supabaseConfig = { url: "https://projeto.example", anonKey: "sb_publishable_chave_ficticia" };
const b3 = { symbol: "PETR4", quoteSource: "edge_b3" };
const btc = { symbol: "BTC", quoteSource: "crypto_public" };

test("renova a sessão somente para consulta B3 pendente e mantém cripto se a renovação falhar", async t => {
  const storage = new Map();
  globalThis.window = { localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } };
  t.after(() => { delete globalThis.window; });
  saveSupabaseConfig(supabaseConfig);
  const user = { id: "exemplo" };
  let attempts = 0;
  let authorization;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url.endsWith("grant_type=password")) {
      return Response.json({ access_token: "antigo", refresh_token: "exemplo", expires_in: 10, user });
    }
    if (url.endsWith("grant_type=refresh_token")) {
      if (++attempts === 1) return new Response(null, { status: 503 });
      return Response.json({ access_token: "novo", refresh_token: "outro", user });
    }
    if (url.includes("api.coingecko.com")) {
      return Response.json({ bitcoin: { brl: 25, last_updated_at: Math.floor(Date.now() / 1000) } });
    }
    authorization = init.headers.Authorization;
    return Response.json({ quotes: [{ symbol: "PETR4", priceCents: 1234, updatedAt: new Date().toISOString() }] });
  });
  await signIn({ email: "teste@example.org", password: "ficticia" });
  let calls = 0;
  const options = { supabaseConfig, getB3Session: () => {
    calls++;
    return getQuoteSession(supabaseConfig.url, user.id);
  } };
  await refreshQuotes([btc], options);
  assert.equal(calls, 0);
  const partial = await refreshQuotes([btc, b3], { ...options, force: true });
  assert.equal(partial.updates["crypto_public:BTC"].priceCents, 2500);
  assert.deepEqual(partial.errors.map(item => item.symbol), ["PETR4"]);
  assert.equal(authorization, undefined);
  const result = await refreshQuotes([b3], options);
  assert.equal(result.updates["edge_b3:PETR4"].priceCents, 1234);
  assert.equal(authorization, "Bearer novo");
  await refreshQuotes([b3], options);
  assert.equal(calls, 2);
});
