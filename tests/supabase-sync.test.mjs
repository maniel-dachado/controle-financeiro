import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyState, saveSupabaseConfig } from "../src/services/storage.js";
import { getSession, signIn, signOut, refreshSession, pullRemoteState, pushRemoteState } from "../src/services/supabase-client.js";

const owner = { projectUrl: "https://projeto.example", userId: "usuario-a" };
const anonKey = "sb_publishable_exemplo_ficticio";
const version = "2026-12-28T10:12:34.123456+00:00";

async function connect(t) {
  const storage = new Map();
  globalThis.window = { localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } };
  t.after(() => { delete globalThis.window; });
  saveSupabaseConfig({ url: owner.projectUrl, anonKey });
  const network = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ access_token: "ficticio", refresh_token: "inicial", user: { id: owner.userId } }));
  await signIn({ email: "teste@example.org", password: "ficticia" });
  return network;
}

test("o primeiro envio não substitui um backup criado simultaneamente", async t => {
  const network = await connect(t);
  network.mock.mockImplementation(async () => new Response(null, { status: 409 }));
  await assert.rejects(pushRemoteState(createEmptyState(), null, owner), /backup mudou/);
  const [, options] = network.mock.calls.at(-1).arguments;
  assert.equal(options.method, "POST");
  assert.equal(options.headers.Prefer, "return=representation");
});

test("a atualização preserva os microssegundos e recusa uma versão desatualizada", async t => {
  const network = await connect(t);
  network.mock.mockImplementation(async () => Response.json([]));
  await assert.rejects(pushRemoteState(createEmptyState(), version, owner), /backup mudou/);
  const [url, options] = network.mock.calls.at(-1).arguments;
  assert.equal(options.method, "PATCH");
  assert.equal(new URL(url).searchParams.get("updated_at"), "eq." + version);
  assert.equal(new URL(url).searchParams.get("user_id"), "eq." + owner.userId);
});

test("uma troca de projeto não reaproveita a sessão anterior", async t => {
  const network = await connect(t);
  saveSupabaseConfig({ url: "https://outro.example", anonKey });
  assert.equal(getSession(), null);
  await assert.rejects(pushRemoteState(createEmptyState(), null, owner));
  assert.equal(network.mock.callCount(), 1);
});

const credentials = { email: "teste@example.org", password: "ficticia" };
function session(token) {
  return { access_token: token, refresh_token: "renovar-" + token, user: { id: owner.userId } };
}

test("consultas com 401 renovam a sessão e repetem a busca com a nova autorização", async t => {
  const network = await connect(t);
  network.mock.mockImplementation(async (url, options) => {
    if (url.endsWith("grant_type=refresh_token")) return Response.json(session("nova"));
    return options.headers.Authorization === "Bearer nova" ? Response.json([]) : new Response(null, { status: 401 });
  });
  assert.equal(await pullRemoteState(), null);
  assert.equal(getSession().refresh_token, "renovar-nova");
  assert.equal(network.mock.callCount(), 4);
});

test("renovações concorrentes da mesma sessão fazem uma só requisição", async t => {
  const network = await connect(t);
  network.mock.mockImplementation(async () => Response.json(session("nova")));
  const results = await Promise.all([refreshSession(), refreshSession()]);
  assert.deepEqual(results.map(item => item.access_token), ["nova", "nova"]);
  assert.equal(network.mock.callCount(), 2);
});

test("um novo login não compartilha a renovação anterior ainda em curso", async t => {
  const network = await connect(t);
  const pending = Promise.withResolvers();
  network.mock.mockImplementationOnce(() => pending.promise);
  const previous = refreshSession();
  network.mock.mockImplementation(async () => Response.json(session("atual")));
  await signIn(credentials);
  network.mock.mockImplementation(async () => Response.json(session("renovada")));
  const next = refreshSession();
  pending.resolve(Response.json(session("antiga")));
  await assert.rejects(previous, /sessão mudou/);
  assert.equal((await next).access_token, "renovada");
  assert.equal(getSession().access_token, "renovada");
});

test("sair durante a leitura da resposta impede a reativação da sessão", async t => {
  const network = await connect(t);
  network.mock.mockImplementation(async url => url.endsWith("/logout") ? new Response(null) : {
    ok: true,
    async json() {
      await signOut();
      return session("antiga");
    },
  });
  await assert.rejects(refreshSession(), /sessão mudou/);
  assert.equal(getSession(), null);
});
