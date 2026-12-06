/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { NextRequest } from "next/server";
import { SESSION_COOKIE, createSessionToken } from "@/lib/auth";
import { setClock } from "@/lib/clock";
import { endpoints } from "@/lib/google/api";
import { OAUTH_COOKIE, maintain } from "@/lib/google/connection";
import { loadNumbers } from "@/lib/google/numbers";
import { CHUNK, drainUploads, setUploadAuto } from "@/lib/google/uploads";
import { newName, orgDir } from "@/lib/media/store";
import AuditLog from "@/models/AuditLog";
import MediaAsset from "@/models/MediaAsset";
import Organization from "@/models/Organization";
import { HouseCredential } from "@/models/Platform";
import Project from "@/models/Project";
import { YtChannel, YtVideo } from "@/models/YouTube";
import { YtConnection, YtPending, YtUpload } from "@/models/YtConnection";
import { proxy } from "@/proxy";
import * as admin from "@/app/api/admin/integracoes/google/route";
import * as orgRoute from "@/app/api/admin/organizations/[id]/route";
import * as partes from "@/app/api/uploads/partes/route";
import * as conexao from "@/app/api/youtube/conexao/route";
import * as callback from "@/app/api/youtube/conexao/callback/route";
import * as confirmar from "@/app/api/youtube/conexao/confirmar/route";
import * as numeros from "@/app/api/youtube/conexao/numeros/route";
import * as envios from "@/app/api/youtube/envios/route";
import * as envio from "@/app/api/youtube/envios/[id]/route";
import { ALL_SCOPES, FAKE_CLIENT, googleFake } from "./google-fake";
import { call, cookieFor, makeOrg, makeUser, setCookieValue, setTestEnv } from "./helpers";

// CONECTAR COM GOOGLE: OAuth, isolamento, interruptor por conta, números e envio sem duplicar.

const APP = "https://contenthub.exemplo.test";
const BACK = `${APP}/api/youtube/conexao/callback`;
let mongo: MongoMemoryServer;
let g: Awaited<ReturnType<typeof googleFake>>;
let dir = "";
let A: any, B: any, adm: any;
let offset = 0;
const logs: string[] = [];

async function side(slug: string) {
  const org = await makeOrg(slug, slug, { youtubeConnectEnabled: true });
  const owner = await makeUser(org._id, "owner", `dona@${slug}.test`);
  const member = await makeUser(org._id, "member", `membro@${slug}.test`);
  const project = await Project.create({ organization: org._id, name: `Projeto ${slug}`, slug: "p" });
  const project2 = await Project.create({ organization: org._id, name: `Projeto 2 ${slug}`, slug: "p2" });
  const channel = await YtChannel.create({ organization: org._id, project: project._id, name: "Canal" });
  return { org, owner, project, project2, channel, cookie: cookieFor(owner), member: cookieFor(member) };
}
beforeAll(async () => {
  setTestEnv();
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a) => void logs.push(a.map(String).join(" ")));
  dir = mkdtempSync(path.join(os.tmpdir(), "contenthub-google-"));
  process.env.MEDIA_DIR = dir;
  process.env.APP_URL = APP;
  g = await googleFake(BACK);
  process.env.GOOGLE_FAKE_URL = g.url;
  setClock(() => Date.now() + offset);
  setUploadAuto(false);
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("google"));
  await Promise.all([YtConnection.init(), YtUpload.init()]);
  A = await side("alfa"); B = await side("beta");
  const o = await makeOrg("Vínculo Digital", "vinculo-digital");
  adm = cookieFor(await makeUser(o._id, "platform_admin", "admin@plataforma.test"));
});
afterAll(async () => {
  setClock(null as any);
  delete process.env.GOOGLE_FAKE_URL;
  delete process.env.APP_URL;
  await mongoose.disconnect();
  await mongo.stop();
  await g.close();
  rmSync(dir, { recursive: true, force: true });
  // nenhum token, código, sessão ou segredo pode ter ido para o log
  expect(logs.join("\n")).not.toMatch(/-secret[oa]-|SIMULADO-segredo/);
});

const saveClient = (body: any = FAKE_CLIENT, cookie = adm) => call(admin.PUT, { method: "PUT", path: "/x", cookie, body: { acao: "salvar", ...body } });
beforeEach(async () => {
  offset = 0;
  Object.assign(g, { tokenError: "", revokeFails: false, dataError: "", analyticsError: "", uploadError: "", chunkFails: 0, loseFinal: false });
  g.channels.pessoal.videos = [];
  g.sessions.clear();
  for (const m of [YtConnection, YtPending, YtUpload]) await m.collection.deleteMany({});
  await Organization.updateMany({ slug: { $in: ["alfa", "beta"] } }, { $set: { youtubeConnectEnabled: true } });
  expect((await saveClient()).status).toBe(200);
});

const start = async (s = A, project = s.project) => {
  const r = await call(conexao.POST, { method: "POST", path: "/x", cookie: s.cookie, body: { project: String(project._id), aceite: true } });
  return { ...r, jar: `${s.cookie}; ${setCookieValue(r.headers, OAUTH_COOKIE)}` };
};
const back = async (url: string, cookie: string) => {
  const r = await call(callback.GET, { path: url.replace(APP, ""), cookie });
  return { to: new URL(r.headers.get("location")!), code: new URL(r.headers.get("location")!).searchParams.get("yt") };
};
const state = async (s = A, project = s.project) => (await call(conexao.GET, { path: `/x?project=${project._id}`, cookie: s.cookie })).data;
const answer = (id: string, aceitar: boolean, cookie = A.cookie) => call(confirmar.POST, { method: "POST", path: "/x", cookie, body: { pendente: id, aceitar } });
async function connect(s = A, ch = g.channels.pessoal, o: any = {}, project = s.project) {
  const r = await start(s, project);
  expect((await back(g.approve(r.data.url, ch, o), r.jar)).code).toBe("confirmar");
  return answer((await state(s, project)).pending._id, true, s.cookie);
}
const off = (project = A.project, extra = "", cookie = A.cookie) => call(conexao.DELETE, { method: "DELETE", path: `/x?project=${project._id}${extra}`, cookie });

describe("cadastro do cliente (administrador)", () => {
  it("aceita o JSON, guarda criptografado e nunca devolve o segredo", async () => {
    const json = JSON.stringify({ web: { client_id: FAKE_CLIENT.clientId, client_secret: FAKE_CLIENT.clientSecret, redirect_uris: [BACK] } });
    const r = await saveClient({ json });
    expect(r.data).toMatchObject({ redirectUri: BACK, hasClient: true, lastTest: { ok: true } });
    expect(r.text).not.toContain(FAKE_CLIENT.clientSecret);
    const doc: any = await HouseCredential.findOne({ service: "google_oauth" }).lean();
    expect(JSON.stringify(doc)).not.toContain(FAKE_CLIENT.clientSecret);
  });
  it("recusa JSON errado, sem a URI, segredo errado, e quem não é administrador", async () => {
    const web = { client_id: FAKE_CLIENT.clientId, client_secret: FAKE_CLIENT.clientSecret };
    for (const json of ["{", JSON.stringify({ type: "service_account" }), JSON.stringify({ installed: web }), JSON.stringify({ web: { ...web, redirect_uris: ["https://outro.test"] } })]) expect((await saveClient({ json })).status).toBe(400);
    expect((await saveClient({ ...FAKE_CLIENT, clientSecret: "segredo-errado-0000000" })).status).toBe(400);
    expect((await saveClient(FAKE_CLIENT, A.cookie)).status).toBe(404);
    expect((await call(admin.GET, { path: "/x", cookie: A.cookie })).status).toBe(404);
  });
  it("não deixa apagar o cliente com canal ligado", async () => {
    await connect();
    expect((await call(admin.PUT, { method: "PUT", path: "/x", cookie: adm, body: { acao: "apagar" } })).status).toBe(409);
  });
  it("o simulador não existe em produção", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(endpoints().token).toBe("https://oauth2.googleapis.com/token");
    vi.unstubAllEnvs();
    vi.stubEnv("GOOGLE_FAKE_URL", "http://atacante.test:80");
    expect(endpoints().token).toBe("https://oauth2.googleapis.com/token");
    vi.unstubAllEnvs();
  });
});

describe("interruptor por conta", () => {
  it("nasce desligado, só o administrador liga, e vale no servidor", async () => {
    expect((await makeOrg("Nova", "nova")).youtubeConnectEnabled).toBe(false);
    const put = (on: boolean, cookie: string) => call(orgRoute.PUT, { method: "PUT", path: "/x", cookie, params: { id: String(A.org._id) }, body: { youtubeConnectEnabled: on } });
    expect((await put(false, adm)).data.youtubeConnectEnabled).toBe(false);
    expect(await AuditLog.countDocuments({ action: "cliente.youtube_google_desligado" })).toBe(1);
    expect((await state()).available).toBe(false);
    expect((await start()).status).toBe(403);
    expect((await put(true, A.cookie)).status).toBe(404);
    expect((await state()).available).toBe(false);
    await put(true, adm);
    expect((await state()).available).toBe(true);
  });
  it("desligado no meio do caminho: nem a volta nem a confirmação gravam", async () => {
    const r = await start();
    const url = g.approve(r.data.url, g.channels.pessoal);
    await Organization.updateOne({ _id: A.org._id }, { $set: { youtubeConnectEnabled: false } });
    expect((await back(url, r.jar)).code).toBe("indisponivel");
    await Organization.updateOne({ _id: A.org._id }, { $set: { youtubeConnectEnabled: true } });
    const r2 = await start();
    await back(g.approve(r2.data.url, g.channels.pessoal), r2.jar);
    const id = (await state()).pending._id;
    await Organization.updateOne({ _id: A.org._id }, { $set: { youtubeConnectEnabled: false } });
    expect((await answer(id, true)).status).toBe(403);
    expect(await YtConnection.collection.countDocuments()).toBe(0);
  });
  it("sem cliente cadastrado a tela diz indisponível, sem erro", async () => {
    await HouseCredential.deleteOne({ service: "google_oauth" });
    expect((await state()).available).toBe(false);
    expect((await start()).status).toBe(409);
  });
});

describe("autorização", () => {
  it("pede só 3 escopos, offline, PKCE; confirma antes de gravar; token nunca sai", async () => {
    const r = await start();
    const q = new URL(r.data.url).searchParams;
    expect(q.get("scope")!.split(" ").sort()).toEqual([...ALL_SCOPES].sort());
    expect([q.get("access_type"), q.get("code_challenge_method"), q.get("redirect_uri")]).toEqual(["offline", "S256", BACK]);
    expect(r.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    const b = await back(g.approve(r.data.url, g.channels.marca), r.jar);
    expect(b.to.origin).toBe(APP);
    expect([...b.to.searchParams.keys()].sort()).toEqual(["aba", "project", "view", "yt"]);
    expect(await YtConnection.collection.countDocuments()).toBe(0);
    const s = await state();
    expect(s.pending).toMatchObject({ title: "Marca Exemplo", handle: "@marcaexemplo", missing: [] });
    expect((await answer(s.pending._id, true)).data.connected).toBe(true);
    const after = await state();
    expect(after.connection).toMatchObject({ status: "ativa", title: "Marca Exemplo" });
    expect(JSON.stringify([s, after])).not.toMatch(/secret|Token"/);
    expect(JSON.stringify(await YtConnection.collection.find().toArray())).not.toMatch(/-secreto-/);
  });
  it("state inválido, repetido, vencido, de outra sessão, outra conta ou sem o cookie: nada grava", async () => {
    const r = await start();
    const ok = g.approve(r.data.url, g.channels.pessoal);
    const forged = new URL(ok); forged.searchParams.set("state", `${forged.searchParams.get("state")}x`);
    expect((await back(forged.toString(), r.jar)).code).toBe("estado");
    expect((await back(ok, A.cookie)).code).toBe("estado");
    expect((await back(ok, r.jar.replace(A.cookie, B.cookie))).code).toBe("estado");
    const other = `${SESSION_COOKIE}=${createSessionToken({ uid: String(A.owner._id), sv: A.owner.sessionVersion }, Date.now() + 5000)}`;
    expect((await back(ok, r.jar.replace(A.cookie, other))).code).toBe("estado");
    expect((await back(ok, r.jar)).code).toBe("confirmar");
    expect((await back(ok, r.jar)).code).toBe("estado");
    const r2 = await start();
    const late = g.approve(r2.data.url, g.channels.pessoal);
    offset = 11 * 60_000;
    expect((await back(late, r2.jar)).code).toBe("estado");
    expect(await YtConnection.collection.countDocuments()).toBe(0);
  });
  it("cancelou, sem canal, sem refresh token, sem permissão de ler, cadastro recusado", async () => {
    const run = async (ch: any, o: any = {}) => { const r = await start(); return (await back(g.approve(r.data.url, ch, o), r.jar)).code; };
    expect(await run(null, { deny: true })).toBe("cancelado");
    expect(await run(null)).toBe("sem_canal");
    expect(await run(g.channels.pessoal, { noRefresh: true })).toBe("sem_renovacao");
    expect(await run(g.channels.pessoal, { scopes: ALL_SCOPES.slice(1) })).toBe("permissao");
    const r = await start();
    g.tokenError = "invalid_client";
    expect((await back(g.approve(r.data.url, g.channels.pessoal), r.jar)).code).toBe("config");
    expect((await call(admin.GET, { path: "/x", cookie: adm })).data.lastTest.ok).toBe(false);
    expect(await YtPending.collection.countDocuments()).toBe(0);
    expect(await YtConnection.collection.countDocuments()).toBe(0);
  });
  it("'Não é este' revoga e descarta; escopo parcial liga com aviso", async () => {
    const r = await start();
    await back(g.approve(r.data.url, g.channels.pessoal), r.jar);
    const n = g.revoked;
    expect((await answer((await state()).pending._id, false)).data.connected).toBe(false);
    expect(g.revoked).toBe(n + 1);
    expect((await state()).connection).toBeNull();
    await connect(A, g.channels.pessoal, { scopes: ALL_SCOPES.slice(0, 2) });
    expect((await state()).connection.missing).toEqual(["envio"]);
  });
  it("membro não conecta, não confirma, não desconecta; outra conta não vê nem mexe", async () => {
    const body = { project: String(A.project._id), aceite: true };
    expect((await call(conexao.POST, { method: "POST", path: "/x", cookie: A.member, body })).status).toBe(403);
    expect((await call(conexao.POST, { method: "POST", path: "/x", cookie: B.cookie, body })).status).toBe(404);
    expect((await call(conexao.POST, { method: "POST", path: "/x", cookie: A.cookie, body: { project: body.project } })).status).toBe(400);
    const r = await start();
    await back(g.approve(r.data.url, g.channels.pessoal), r.jar);
    const id = (await state()).pending._id;
    expect((await answer(id, true, A.member)).status).toBe(403);
    expect((await answer(id, true, B.cookie)).status).toBe(404);
    await answer(id, true);
    expect((await off(A.project, "", A.member)).status).toBe(403);
    expect((await off(A.project, "", B.cookie)).status).toBe(404);
    expect((await call(conexao.GET, { path: `/x?project=${A.project._id}`, cookie: B.cookie })).status).toBe(404);
    expect((await state()).connection.status).toBe("ativa");
  });
  it("não troca de canal por engano nem liga o mesmo canal em dois projetos", async () => {
    await connect();
    expect((await connect(A, g.channels.marca)).status).toBe(409);
    expect((await connect(A, g.channels.pessoal, {}, A.project2)).status).toBe(409);
    expect((await state()).connection.title).toBe("Histórias de Exemplo");
  });
});

describe("token e desconexão", () => {
  const refresh = () => call(numeros.POST, { method: "POST", path: "/x", cookie: A.cookie, body: { project: String(A.project._id) } });
  it("renova no servidor quando vence e quando o Google responde 401", async () => {
    await connect();
    const n = g.refreshes;
    offset = 2 * 3_600_000;
    expect((await refresh()).status).toBe(200);
    expect(g.refreshes).toBe(n + 1);
    g.killAccess(); offset += 11 * 60_000;
    expect((await refresh()).status).toBe(200);
    expect(g.refreshes).toBe(n + 2);
  });
  it("acesso removido no Google vira conexão caída, apaga token e números, e reconecta", async () => {
    await connect();
    g.revokeAll();
    expect((await refresh()).status).toBe(409);
    const doc: any = await YtConnection.collection.findOne();
    expect([doc.status, doc.refreshToken, doc.accessToken, doc.stats]).toEqual(["caida", "", "", null]);
    expect((await state()).connection.status).toBe("caida");
    await connect();
    expect((await state()).connection.status).toBe("ativa");
  });
  it("Google fora do ar não derruba a conexão", async () => {
    await connect();
    offset = 2 * 3_600_000; g.tokenError = "503";
    expect((await refresh()).status).toBe(502);
    expect((await state()).connection.status).toBe("ativa");
  });
  it("desconectar revoga e apaga; sem resposta do Google só apaga se a pessoa pedir", async () => {
    await connect();
    g.revokeFails = true;
    expect((await off()).status).toBe(502);
    expect((await state()).connection.status).toBe("ativa");
    g.revokeFails = false;
    const n = g.revoked;
    expect((await off()).data).toEqual({ revoked: true });
    expect(g.revoked).toBe(n + 1);
    expect(await YtConnection.collection.countDocuments()).toBe(0);
    await connect(); g.revokeFails = true;
    expect((await off(A.project, "&so_aqui=1")).data).toEqual({ revoked: false });
    expect(await YtConnection.collection.countDocuments()).toBe(0);
  });
  it("rotina: confirma todo dia e apaga a conexão caída depois de 7 dias", async () => {
    await connect();
    g.revokeAll();
    offset = 25 * 3_600_000;
    await maintain(loadNumbers);
    expect((await state()).connection.status).toBe("caida");
    offset += 8 * 86_400_000;
    await maintain(loadNumbers);
    expect(await YtConnection.collection.countDocuments()).toBe(0);
  });
  it("números: canal vazio, canal com vídeos, cache e Analytics fora", async () => {
    await connect();
    expect((await refresh()).data.connection.stats).toMatchObject({ subscribers: 0, videos: 0, list: [], partial: false });
    const n = g.calls.length;
    expect((await refresh()).data.cached).toBe(true);
    expect(g.calls.length).toBe(n);
    await off(); await connect(A, g.channels.marca);
    const s = (await refresh()).data.connection.stats;
    expect(s.period).toMatchObject({ minutes: 281520, avgPercent: 43.8 });
    expect(s.list[1]).toMatchObject({ title: "O trem que sumiu do mapa", avgPercent: 47.3 });
    offset = 11 * 60_000; g.analyticsError = "accessNotConfigured";
    const t = (await refresh()).data.connection.stats;
    expect([t.views, t.period, t.analyticsError !== ""]).toEqual([913200, null, true]);
  });
});

describe("envio de vídeo", () => {
  const SIZE = CHUNK * 2 + 12345;
  async function ready(s = A) {
    const video = await YtVideo.create({ organization: s.org._id, channel: s.channel._id, project: s.project._id, workingTitle: "V", status: "pronto" });
    const file = newName("mp4");
    await import("node:fs/promises").then((m) => m.mkdir(orgDir(s.org._id), { recursive: true }));
    const buf = Buffer.alloc(SIZE); for (let i = 0; i < SIZE; i += 997) buf[i] = i % 251;
    writeFileSync(path.join(orgDir(s.org._id), file), buf);
    const asset = await MediaAsset.create({ organization: s.org._id, kind: "video", file, mime: "video/mp4", bytes: SIZE });
    return { video, asset, sha: createHash("sha256").update(buf).digest("hex") };
  }
  const bodyOf = (x: any, o: any = {}) => ({ video: String(x.video._id), asset: String(x.asset._id), title: "Título exato", description: "Linha 1\nLinha 2", tags: "história, trem", madeForKids: false, synthetic: true, confirm: true, channelId: g.channels.pessoal.id, privacyStatus: "public", ...o });
  const post = (x: any, o: any = {}, cookie = A.cookie) => call(envios.POST, { method: "POST", path: "/x", cookie, body: bodyOf(x, o) });
  const act = (id: string, acao: string, cookie = A.cookie) => call(envio.PUT, { method: "PUT", path: "/x", cookie, params: { id }, body: { acao } });
  const last = () => YtUpload.collection.findOne({}, { sort: { _id: -1 } }) as Promise<any>;
  const inChannel = () => g.channels.pessoal.videos.length;

  it("sobe em pedaços, íntegro, sempre privado, com os dados exatos", async () => {
    await connect();
    const x = await ready();
    expect((await post(x)).status).toBe(201);
    await drainUploads();
    const u = await last();
    expect([u.status, u.privacy, u.sent, u.sessionUri]).toEqual(["enviado", "private", SIZE, ""]);
    const s = [...g.sessions.values()][0];
    expect(s.hash.digest("hex")).toBe(x.sha);
    expect(s.meta).toEqual({ snippet: { title: "Título exato", description: "Linha 1\nLinha 2", tags: ["história", "trem"] }, status: { privacyStatus: "private", selfDeclaredMadeForKids: false, containsSyntheticMedia: true } });
    expect(s.query.get("notifySubscribers")).toBe("false");
    expect((await call(envios.GET, { path: `/x?video=${x.video._id}`, cookie: A.cookie })).text).not.toMatch(/-secret[oa]|sessionUri/);
  });
  it("recusa sem resposta de infantil/sintético, sem confirmação, canal trocado, cartão não pronto, membro, outra conta e interruptor desligado", async () => {
    await connect();
    const x = await ready();
    for (const o of [{ madeForKids: undefined }, { synthetic: "sim" }, { confirm: false }, { channelId: "UCoutro" }, { title: "a".repeat(101) }, { title: "<b>" }, { description: "é".repeat(2501) }]) expect((await post(x, o)).status).toBe(400);
    expect((await post(x, {}, A.member)).status).toBe(403);
    expect((await post(x, {}, B.cookie)).status).toBe(404);
    expect((await post(x, { asset: String((await ready(B)).asset._id) })).status).toBe(404);
    await YtVideo.updateOne({ organization: A.org._id, _id: x.video._id }, { $set: { status: "roteiro" } });
    expect((await post(x)).status).toBe(409);
    await YtVideo.updateOne({ organization: A.org._id, _id: x.video._id }, { $set: { status: "pronto" } });
    await Organization.updateOne({ _id: A.org._id }, { $set: { youtubeConnectEnabled: false } });
    expect((await post(x)).status).toBe(403);
    expect(await YtUpload.collection.countDocuments()).toBe(0);
  });
  it("cliques repetidos e dois executores: um vídeo só", async () => {
    await connect();
    const x = await ready();
    expect((await Promise.all([post(x), post(x), post(x)])).map((r) => r.status).sort()).toEqual([201, 409, 409]);
    await Promise.all([drainUploads(), drainUploads()]);
    expect([inChannel(), g.sessions.size]).toEqual([1, 1]);
    expect((await post(x)).status).toBe(409);
    expect((await post(x, { again: String((await last())._id) })).status).toBe(201);
  });
  it("queda no meio: retoma na mesma sessão, do ponto que o YouTube diz", async () => {
    await connect();
    const x = await ready();
    await post(x);
    g.chunkFails = 1;
    await drainUploads();
    expect((await last()).status).toBe("fila");
    offset = 60_000;
    await drainUploads();
    expect([(await last()).status, inChannel(), g.sessions.size]).toEqual(["enviado", 1, 1]);
    expect([...g.sessions.values()][0].hash.digest("hex")).toBe(x.sha);
  });
  it("resposta final perdida: não manda outra vez, mesmo com a sessão sumida", async () => {
    await connect();
    const x = await ready();
    await post(x); g.loseFinal = true;
    await drainUploads();
    expect([(await last()).status, inChannel()]).toEqual(["fila", 1]);
    g.expireSessions(); offset = 60_000;
    await drainUploads();
    expect([(await last()).status, inChannel(), g.sessions.size]).toEqual(["enviado", 1, 1]);
    // e se o vídeo não aparece no canal: para em "conferir"
    const y = await ready();
    await post(y, { title: "Outro" }); g.loseFinal = true;
    await drainUploads();
    g.channels.pessoal.videos = []; g.expireSessions(); offset = 120_000;
    await drainUploads(); offset = 3_600_000; await drainUploads();
    expect([(await last()).status, inChannel(), g.sessions.size]).toEqual(["conferir", 0, 2]);
    expect((await act(String((await last())._id), "continuar")).status).toBe(409);
  });
  it("servidor caiu com o envio travado: outro executor assume sem duplicar", async () => {
    await connect();
    const x = await ready();
    await post(x); g.chunkFails = 1;
    await drainUploads();
    await YtUpload.collection.updateMany({}, { $set: { status: "enviando", lockId: "morto", lockedAt: new Date() } });
    await drainUploads();
    expect((await last()).status).toBe("enviando");
    offset = 13 * 60_000;
    await drainUploads();
    expect([(await last()).status, inChannel(), g.sessions.size]).toEqual(["enviado", 1, 1]);
  });
  it("cancelar, erro definitivo com mensagem clara e continuar", async () => {
    await connect();
    const x = await ready();
    const id = (await post(x)).data._id;
    expect((await act(id, "cancelar", B.cookie)).status).toBe(404);
    expect((await act(id, "cancelar", A.member)).status).toBe(403);
    expect((await act(id, "cancelar")).data.status).toBe("cancelado");
    await drainUploads();
    expect([inChannel(), g.sessions.size]).toEqual([0, 0]);
    g.uploadError = "uploadLimitExceeded";
    const id2 = (await post(x)).data._id;
    await drainUploads();
    const u = await last();
    expect([u.status, /limite de vídeos/.test(u.error)]).toEqual(["falhou", true]);
    g.uploadError = "";
    expect((await act(id2, "continuar")).status).toBe(200);
    await drainUploads();
    expect([(await last()).status, inChannel()]).toEqual(["enviado", 1]);
  });
  it("desconectar cancela a fila e apaga o que veio do YouTube", async () => {
    await connect();
    await post(await ready()); await drainUploads();
    await post(await ready(), { title: "Na fila" });
    await off();
    await drainUploads();
    const all: any[] = await YtUpload.collection.find().sort({ _id: 1 }).toArray();
    expect(all.map((u) => [u.status, u.videoId])).toEqual([["enviado", ""], ["cancelado", ""]]);
    expect(inChannel()).toBe(1);
  });
});

describe("arquivo em pedaços", () => {
  const mp4 = () => readFileSync(path.join(import.meta.dirname, "fixtures", "reel-ok.mp4"));
  const send = async (b: Buffer, id: string, from: number, total: number, cookie = A.cookie) => {
    const res: Response = await partes.POST(new NextRequest(`http://localhost/x?envio=${id}&de=${from}&total=${total}&name=corte.mp4`, { method: "POST", headers: { cookie }, body: new Uint8Array(b) }), { params: Promise.resolve({}) } as any);
    return { status: res.status, data: await res.json() };
  };
  it("monta, aceita pedaço repetido, confere o tipo e não mistura contas", async () => {
    const b = mp4(); const half = Math.floor(b.length / 2); const id = "a".repeat(32);
    expect((await send(b.subarray(0, half), id, 0, b.length)).data).toEqual({ done: false, next: half });
    expect((await send(b.subarray(half), id, half, b.length, B.cookie)).status).toBe(409);
    expect((await send(b.subarray(half), id, half, b.length, A.member)).status).toBe(403);
    expect((await send(b.subarray(0, 10), id, 10, b.length)).data).toEqual({ done: false, next: half });
    const end = await send(b.subarray(half), id, half, b.length);
    expect(end.data.done).toBe(true);
    const a: any = await MediaAsset.findOne({ organization: A.org._id, _id: end.data.asset._id }).lean();
    expect(readFileSync(path.join(orgDir(A.org._id), a.file)).equals(b)).toBe(true);
    expect((await send(Buffer.from("isto nao e um video, e texto puro"), "b".repeat(32), 0, 33)).status).toBe(415);
    expect((await send(b.subarray(0, 10), "../../../etc/passwd", 0, b.length)).status).toBe(400);
    expect((await send(b.subarray(0, 10), "c".repeat(32), 0, 2 * 1024 ** 3)).status).toBe(413);
  });
});

describe("página pública de privacidade", () => {
  it("só /privacidade abre sem login; o resto continua fechado", () => {
    const go = (p: string) => proxy(new NextRequest(`http://localhost${p}`));
    expect(go("/privacidade").headers.get("x-middleware-next")).toBe("1");
    for (const p of ["/", "/privacidade/x", "/privacidadex", "/?view=youtube", "/conta"]) expect(go(p).headers.get("location"), p).toMatch(/^http:\/\/localhost\/login/);
    for (const p of ["/api/youtube/conexao", "/api/youtube/conexao/callback", "/api/youtube/envios", "/api/uploads/partes", "/api/admin/integracoes/google", "/api/privacidade"]) expect(go(p).status, p).toBe(401);
  });
});
