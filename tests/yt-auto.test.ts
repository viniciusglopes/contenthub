/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { NextRequest } from "next/server";
import { setClock } from "@/lib/clock";
import { OAUTH_COOKIE } from "@/lib/google/connection";
import { DECLARATION, normalizePolicy, parsePolicyInput, previewText, schedule } from "@/lib/google/auto";
import { drainUploads, setUploadAuto } from "@/lib/google/uploads";
import { addDays, dayKey } from "@/lib/instagram/dates";
import AuditLog from "@/models/AuditLog";
import MediaAsset from "@/models/MediaAsset";
import Organization from "@/models/Organization";
import Project from "@/models/Project";
import { YtChannel, YtVideo } from "@/models/YouTube";
import { YtConnection, YtPending, YtUpload } from "@/models/YtConnection";
import { proxy } from "@/proxy";
import * as admin from "@/app/api/admin/integracoes/google/route";
import * as callback from "@/app/api/youtube/conexao/callback/route";
import * as conexao from "@/app/api/youtube/conexao/route";
import * as confirmar from "@/app/api/youtube/conexao/confirmar/route";
import * as envio from "@/app/api/youtube/envios/[id]/route";
import * as automatico from "@/app/api/youtube/automatico/route";
import * as partes from "@/app/api/automacao/youtube/partes/route";
import * as publicar from "@/app/api/automacao/youtube/publicar/route";
import * as avisos from "@/app/api/automacao/youtube/avisos/route";
import * as barrar from "@/app/api/automacao/youtube/barrar/route";
import { ALL_SCOPES, FAKE_CLIENT, googleFake } from "./google-fake";
import { call, cookieFor, makeOrg, makeUser, setCookieValue, setTestEnv } from "./helpers";

// ES-0369: PUBLICAÇÃO AUTOMÁTICA DO YOUTUBE. Política por projeto, token de servidor, envio agendado
// (privado + publishAt + sintético + não infantil), prévia para o Telegram e barrar.

const APP = "https://contenthub.exemplo.test";
const BACK = `${APP}/api/youtube/conexao/callback`;
const BOT = "token-da-automacao-de-teste-0123456789abcdef";
const FORCE = "https://www.googleapis.com/auth/youtube.force-ssl";
const H = 3_600_000;
let mongo: MongoMemoryServer;
let g: Awaited<ReturnType<typeof googleFake>>;
let dir = "";
let A: any, B: any, adm: any;
let offset = 0;
const BASE = Date.parse("2026-12-26T12:00:00Z"); // 09:00 em Brasília
const now = () => BASE + offset;
const logs: string[] = [];

async function side(slug: string) {
  const org = await makeOrg(slug, slug, { youtubeConnectEnabled: true });
  const owner = await makeUser(org._id, "owner", `dona@${slug}.test`, { name: `Dona ${slug}` });
  const member = await makeUser(org._id, "member", `membro@${slug}.test`);
  const project = await Project.create({ organization: org._id, name: `Projeto ${slug}`, slug: "p" });
  const channel = await YtChannel.create({ organization: org._id, project: project._id, name: "Canal" });
  return { org, owner, project, channel, cookie: cookieFor(owner), member: cookieFor(member) };
}
beforeAll(async () => {
  setTestEnv();
  for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a) => void logs.push(a.map(String).join(" ")));
  dir = mkdtempSync(path.join(os.tmpdir(), "contenthub-ytauto-"));
  process.env.MEDIA_DIR = dir;
  process.env.APP_URL = APP;
  process.env.CONTENTHUB_BOT_TOKEN = BOT;
  process.env.YT_AUTO_PUBLISH_ENABLED = "true";
  g = await googleFake(BACK);
  process.env.GOOGLE_FAKE_URL = g.url;
  setClock(now);
  setUploadAuto(false);
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("ytauto"));
  await Promise.all([YtConnection.init(), YtUpload.init()]);
  A = await side("alfa"); B = await side("beta");
  const o = await makeOrg("Vínculo Digital", "vinculo-digital");
  adm = cookieFor(await makeUser(o._id, "platform_admin", "admin@plataforma.test"));
  expect((await call(admin.PUT, { method: "PUT", path: "/x", cookie: adm, body: { acao: "salvar", ...FAKE_CLIENT } })).status).toBe(200);
});
afterAll(async () => {
  setClock(null as any);
  for (const k of ["GOOGLE_FAKE_URL", "APP_URL", "CONTENTHUB_BOT_TOKEN", "YT_AUTO_PUBLISH_ENABLED"]) delete process.env[k];
  await mongoose.disconnect();
  await mongo.stop();
  await g.close();
  rmSync(dir, { recursive: true, force: true });
  expect(logs.join("\n")).not.toMatch(/-secret[oa]-|SIMULADO-segredo|token-da-automacao/);
});
beforeEach(async () => {
  offset = 0;
  process.env.YT_AUTO_PUBLISH_ENABLED = "true";
  Object.assign(g, { uploadError: "", chunkFails: 0, loseFinal: false, updateError: "", keepPublishAt: false });
  g.updates.length = 0;
  g.channels.pessoal.videos = [];
  g.sessions.clear();
  for (const m of [YtConnection, YtPending, YtUpload, YtVideo]) await m.collection.deleteMany({});
  await AuditLog.collection.deleteMany({});
  await Project.collection.updateMany({}, { $unset: { ytAuto: "" } });
  await Organization.updateMany({ slug: { $in: ["alfa", "beta"] } }, { $set: { youtubeConnectEnabled: true } });
});

async function connect(s = A, scopes = ALL_SCOPES) {
  const r = await call(conexao.POST, { method: "POST", path: "/x", cookie: s.cookie, body: { project: String(s.project._id), aceite: true } });
  const jar = `${s.cookie}; ${setCookieValue(r.headers, OAUTH_COOKIE)}`;
  await call(callback.GET, { path: g.approve(r.data.url, g.channels.pessoal, { scopes }).replace(APP, ""), cookie: jar });
  const st = (await call(conexao.GET, { path: `/x?project=${s.project._id}`, cookie: s.cookie })).data;
  expect((await call(confirmar.POST, { method: "POST", path: "/x", cookie: s.cookie, body: { pendente: st.pending._id, aceitar: true } })).status).toBe(200);
}
const policyPut = (body: any, s = A, cookie = s.cookie) => call(automatico.PUT, { method: "PUT", path: "/x", cookie, body: { project: String(s.project._id), ...body } });
const turnOn = (s = A, extra: any = {}) => policyPut({ enabled: true, declaracao: true, previewTo: "194543050", ...extra }, s);
const bot = (token = BOT) => ({ authorization: `Bearer ${token}` });
const pub = (body: any, token = BOT) => call(publicar.POST, { method: "POST", path: "/x", headers: bot(token), body });
const mp4 = () => readFileSync(path.join(import.meta.dirname, "fixtures", "reel-ok.mp4"));
async function sendParts(projectId: string, token = BOT) {
  const b = mp4();
  const id = Math.random().toString(16).slice(2).padEnd(32, "a").slice(0, 32);
  let res: any;
  for (let from = 0; from < b.length; ) {
    const piece = b.subarray(from, Math.min(b.length, from + 1024 * 1024));
    const r: Response = await partes.POST(new NextRequest(`http://localhost/x?project=${projectId}&envio=${id}&de=${from}&total=${b.length}&name=video.mp4`, { method: "POST", headers: bot(token), body: new Uint8Array(piece) }), { params: Promise.resolve({}) } as any);
    res = { status: r.status, data: await r.json() };
    if (r.status !== 200 || res.data.done) break;
    from = res.data.next;
  }
  return res;
}
const day = (n: number) => addDays(dayKey(BASE), n);
const longBody = (asset: string, o: any = {}) => ({ project: String(A.project._id), ref: "mz-video02", kind: "video", asset, title: "Why You'd Never Want To Meet A Humboldt Squid", description: "Linha 1\nFontes: NOAA", tags: "deep sea, squid", date: day(3), ...o });
const last = () => YtUpload.collection.findOne({}, { sort: { _id: -1 } }) as Promise<any>;

describe("regras puras", () => {
  const p = normalizePolicy({ enabled: true, time: "13:00", shortsTime: "15:30", shortsDays: [1, 2, 3], previewHours: 24 });
  it("horário de Brasília vira UTC; Short pelo vídeo longo; padrão no 1º dia que cabe a prévia", () => {
    expect(schedule(p, { kind: "video", date: "2026-12-29" }, BASE).toISOString()).toBe("2026-12-29T16:00:00.000Z");
    expect(schedule(p, { kind: "video", date: "2026-12-29", time: "08:05" }, BASE).toISOString()).toBe("2026-12-29T11:05:00.000Z");
    const long = new Date("2026-12-29T16:00:00Z");
    expect(schedule(p, { kind: "short", after: long, n: 2 }, BASE).toISOString()).toBe("2026-12-31T18:30:00.000Z");
    expect(schedule(p, { kind: "video", publishAt: "2026-12-30T13:00:00-03:00" }, BASE).toISOString()).toBe("2026-12-30T16:00:00.000Z");
    // fila: sábado 26/12; padrão (tg 40721) longo na quinta, Shorts segunda e sábado
    expect(schedule(p, { kind: "video" }, BASE).toISOString()).toBe("2026-12-31T16:00:00.000Z");
    expect(schedule(p, { kind: "video", taken: [new Date("2026-12-31T16:00:00Z")] }, BASE).toISOString()).toBe("2027-01-07T16:00:00.000Z");
    expect(schedule(p, { kind: "short" }, BASE).toISOString()).toBe("2026-12-28T18:30:00.000Z");
    expect(schedule(p, { kind: "short", taken: [new Date("2026-12-28T18:30:00Z")] }, BASE).toISOString()).toBe("2027-01-02T18:30:00.000Z");
    // domingo 27/12 15h BRT: o Short de segunda 15h30 não cabe a prévia de 24 h + 1 h => sábado
    expect(schedule(p, { kind: "short" }, Date.parse("2026-12-27T18:00:00Z")).toISOString()).toBe("2027-01-02T18:30:00.000Z");
  });
  it("recusa cedo demais (o YouTube publicaria na hora), sem fuso, longe demais, Short sem referência e n fora", () => {
    const bad = (i: any) => { try { schedule(p, i, BASE); return ""; } catch (e: any) { return e.field; } };
    expect(bad({ kind: "video", date: "2026-12-27", time: "09:00" })).toBe("publishAt");
    expect(bad({ kind: "video", publishAt: "2026-12-30T13:00:00" })).toBe("publishAt");
    expect(bad({ kind: "video", publishAt: "2025-01-01T13:00:00Z" })).toBe("publishAt");
    expect(bad({ kind: "video", date: "2027-12-30" })).toBe("publishAt");
    expect(bad({ kind: "video", date: "30/12/2026" })).toBe("date");
    expect(bad({ kind: "video", date: "2026-12-30", time: "25:00" })).toBe("time");
    expect(bad({ kind: "short", after: new Date("2026-12-29T16:00:00Z"), n: 4 })).toBe("n");
  });
  it("campos da política conferidos; padrão desligado", () => {
    const d = normalizePolicy(undefined);
    expect([d.enabled, d.time, d.shortsTime, d.longWeekdays, d.shortWeekdays, d.shortsDays, d.previewHours]).toEqual([false, "14:00", "14:00", [4], [1, 6], [1, 2, 3], 24]);
    expect(parsePolicyInput({ longWeekdays: "4, 1", shortWeekdays: [6, 3, 3] }, d)).toMatchObject({ longWeekdays: [1, 4], shortWeekdays: [3, 6] });
    expect(() => parsePolicyInput({ shortWeekdays: [7] }, d)).toThrow();
    expect(parsePolicyInput({ shortsDays: "3, 1, 1", previewHours: 12, previewTo: " 194543050 " }, d)).toMatchObject({ shortsDays: [1, 3], previewHours: 12, previewTo: "194543050" });
    for (const b of [{ time: "9h" }, { shortsDays: [0] }, { shortsDays: [] }, { previewHours: 0 }, { previewHours: 73 }, { previewTo: "@vinicius" }]) expect(() => parsePolicyInput(b, d)).toThrow();
  });
  it("prévia em texto plano, com título, horário, link, código e como barrar", () => {
    const t = previewText({ title: "Lula", kind: "short", publishAt: new Date("2026-12-29T16:00:00Z"), videoId: "abc123", code: "k7m2pq", project: "p1" }, "The Midnight Zone", "https://ch.test/");
    expect(t).toContain("Título: Lula");
    expect(t).toContain("Publica em: 29/12 às 13:00 (Brasília)");
    expect(t).toContain("https://youtu.be/abc123");
    expect(t).toContain("barrar k7m2pq");
    expect(t).toContain("https://ch.test/?view=youtube&project=p1&aba=automatico");
    expect(t).not.toMatch(/[*_`]|—|–/);
    expect(previewText({ title: "S", kind: "short", publishAt: new Date(), videoId: "x", code: "c", project: "p", related: { ref: "", videoId: "Np4rca5QgVo" } }, "MZ")).toContain("Vídeo relacionado (pôr no app do YouTube ou no Studio, a API não aceita): https://youtu.be/Np4rca5QgVo");
  });
});

describe("política do projeto (tela, só o dono)", () => {
  it("nasce desligada; ligar exige a declaração; quem ligou, versão e texto ficam gravados e na auditoria", async () => {
    const r0 = await call(automatico.GET, { path: `/x?project=${A.project._id}`, cookie: A.member });
    expect([r0.status, r0.data.policy.enabled, r0.data.serverOn]).toEqual([200, false, true]);
    expect((await policyPut({ enabled: true, declaracao: true }, A, A.member)).status).toBe(403);
    expect((await policyPut({ enabled: true })).status).toBe(400);
    const r = await turnOn();
    expect(r.status).toBe(200);
    expect(r.data.policy).toMatchObject({ enabled: true, version: 1, enabledByName: "Dona alfa", previewTo: "194543050", declaration: DECLARATION(24) });
    const a: any = await AuditLog.findOne({ action: "youtube.automatico_ligado" }).lean();
    expect([a.meta.declaration, String(a.organization)]).toEqual([DECLARATION(24), String(A.org._id)]);
    // mudar as horas da prévia muda o texto: nova versão
    expect((await policyPut({ previewHours: 12 })).data.policy).toMatchObject({ version: 2, declaration: DECLARATION(12) });
    expect((await policyPut({ enabled: false })).data.policy.enabled).toBe(false);
    expect(await AuditLog.countDocuments({ action: "youtube.automatico_desligado" })).toBe(1);
    // a outra conta não mexe
    expect((await policyPut({ enabled: true, declaracao: true }, A, B.cookie)).status).toBe(404);
  });
  it("conta sem a ligação do YouTube liberada não liga", async () => {
    await Organization.updateOne({ _id: A.org._id }, { $set: { youtubeConnectEnabled: false } });
    expect((await turnOn()).status).toBe(403);
  });
});

describe("token da automação", () => {
  it("sem token, token errado, CRON_TOKEN ou token curto no servidor: 401; o token não abre rota de login", async () => {
    await connect(); await turnOn();
    for (const t of ["", "errado-errado-errado-errado-errado-errado", process.env.CRON_TOKEN!]) expect((await pub(longBody("x"), t)).status).toBe(401);
    process.env.CONTENTHUB_BOT_TOKEN = "curto";
    expect((await pub(longBody("x"), "curto")).status).toBe(401);
    process.env.CONTENTHUB_BOT_TOKEN = BOT;
    expect((await call(automatico.GET, { path: `/x?project=${A.project._id}`, headers: bot() })).status).toBe(401);
    expect((await call(avisos.GET, { path: "/x", headers: bot() })).status).toBe(200);
    // proxy: deixa passar só com o token da automação, e só no prefixo dela
    const go = (p: string, auth?: string) => proxy(new NextRequest(`http://localhost${p}`, { headers: auth ? { authorization: auth } : {} }));
    expect(go("/api/automacao/youtube/avisos", `Bearer ${BOT}`).status).toBe(200);
    expect(go("/api/automacao/youtube/avisos", `Bearer ${process.env.CRON_TOKEN}`).status).toBe(401);
    expect(go("/api/automacao/youtube/avisos").status).toBe(401);
    expect(go("/api/youtube/automatico", `Bearer ${BOT}`).status).toBe(401);
  });
  it("as três chaves: servidor, conta e projeto; projeto que não existe = 404", async () => {
    await connect();
    expect((await pub(longBody("x"))).data.field).toBe("politica");
    expect((await sendParts(String(A.project._id))).status).toBe(403);
    await turnOn();
    process.env.YT_AUTO_PUBLISH_ENABLED = "false";
    expect((await pub(longBody("x"))).data.field).toBe("servidor");
    process.env.YT_AUTO_PUBLISH_ENABLED = "true";
    await Organization.updateOne({ _id: A.org._id }, { $set: { youtubeConnectEnabled: false } });
    expect((await pub(longBody("x"))).data.field).toBe("conta");
    await Organization.updateOne({ _id: A.org._id }, { $set: { youtubeConnectEnabled: true } });
    expect((await pub(longBody("x", { project: String(new mongoose.Types.ObjectId()) }))).status).toBe(404);
    expect(await YtUpload.collection.countDocuments()).toBe(0);
  });
  it("arquivo de outra conta não serve, mesmo com o token", async () => {
    await connect(A); await turnOn(A); await connect(B); await turnOn(B);
    const fileB = await sendParts(String(B.project._id));
    expect(fileB.data.done).toBe(true);
    expect((await pub(longBody(fileB.data.asset._id))).status).toBe(404);
    expect(await MediaAsset.countDocuments({ organization: B.org._id, _id: fileB.data.asset._id })).toBe(1);
  });
});

describe("envio automático agendado", () => {
  it("arquivo em pedaços, cartão sem checklist humano, envio privado com publishAt, sintético e não infantil; mesma ref não duplica", async () => {
    await connect(); await turnOn();
    const f = await sendParts(String(A.project._id));
    expect(f.data.done).toBe(true);
    const r = await pub(longBody(f.data.asset._id));
    expect(r.status).toBe(201);
    expect(r.data.upload).toMatchObject({ status: "fila", auto: true, kind: "video", ref: "mz-video02", publishAt: `${day(3)}T17:00:00.000Z` });
    expect(r.data.upload.code).toMatch(/^[a-z2-9]{6}$/);
    expect((await pub(longBody(f.data.asset._id))).status).toBe(200);
    expect(await YtUpload.collection.countDocuments()).toBe(1);
    const card: any = await YtVideo.findOne({ organization: A.org._id }).lean();
    expect([card.status, card.auto.ref, card.checklistBy]).toEqual(["pronto", "mz-video02", expect.stringContaining("Política de publicação automática v1 (ligada por Dona alfa")]);
    await drainUploads();
    const u = await last();
    expect([u.status, u.privacy, u.error]).toEqual(["enviado", "private", ""]);
    const s = [...g.sessions.values()][0];
    expect(s.meta.status).toEqual({ privacyStatus: "private", selfDeclaredMadeForKids: false, containsSyntheticMedia: true, publishAt: `${day(3)}T17:00:00.000Z` });
    expect(s.query.get("notifySubscribers")).toBe("false");
    const a: any = await AuditLog.findOne({ action: "youtube.envio_automatico" }).lean();
    expect(a.meta).toMatchObject({ automatico: true, ref: "mz-video02", kind: "video", synthetic: true, madeForKids: false, politica: { version: 1, enabledByName: "Dona alfa", declaration: DECLARATION(24) } });
  });
  it("Shorts nos dias da política, contados do vídeo longo; ref de outro projeto não vale", async () => {
    await connect(); await turnOn(A, { shortsDays: "1, 2, 3", shortsTime: "15:00" });
    const f = await sendParts(String(A.project._id));
    await pub(longBody(f.data.asset._id));
    const sh = await pub({ project: String(A.project._id), ref: "mz-video02-short2", kind: "short", asset: f.data.asset._id, title: "Short 2", after: "mz-video02", n: 2 });
    expect([sh.status, sh.data.upload.publishAt]).toEqual([201, `${day(5)}T18:00:00.000Z`]);
    expect((await pub({ project: String(A.project._id), ref: "mz-x-short", kind: "short", asset: f.data.asset._id, title: "S", after: "nao-existe", n: 1 })).status).toBe(404);
  });
  it("fila: Shorts de vídeo antigo (relatedVideoId) pegam os próximos dias livres de Short; longos os de longo", async () => {
    await connect(); await turnOn();
    const f = await sendParts(String(A.project._id));
    const short = (ref: string, o: any = {}) => pub({ project: String(A.project._id), ref, kind: "short", asset: f.data.asset._id, title: ref, relatedVideoId: "Np4rca5QgVo", ...o });
    const s2 = await short("mz-v1-short2");
    const s3 = await short("mz-v1-short3");
    // sábado 26/12 09:00 BRT: segunda 28/12 14h e sábado 02/01 14h
    expect([s2.data.upload.publishAt, s3.data.upload.publishAt]).toEqual(["2026-12-28T17:00:00.000Z", "2027-01-02T17:00:00.000Z"]);
    expect(s2.data.upload.related).toEqual({ ref: "", videoId: "Np4rca5QgVo" });
    const l1 = await pub(longBody(f.data.asset._id, { date: undefined, ref: "mz-video02" }));
    const l2 = await pub(longBody(f.data.asset._id, { date: undefined, ref: "mz-video03" }));
    expect([l1.data.upload.publishAt, l2.data.upload.publishAt]).toEqual(["2026-12-31T17:00:00.000Z", "2027-01-07T17:00:00.000Z"]);
    // Short do vídeo novo, sem n: entra na fila de Short e aponta para o longo
    const s4 = await short("mz-video02-short1", { relatedVideoId: undefined, after: "mz-video02" });
    expect([s4.data.upload.publishAt, s4.data.upload.related.ref]).toEqual(["2027-01-04T17:00:00.000Z", "mz-video02"]);
    // barrado sai da fila: o dia fica livre de novo
    await call(barrar.POST, { method: "POST", path: "/x", headers: bot(), body: { code: s2.data.upload.code } });
    expect((await short("mz-v1-short4")).data.upload.publishAt).toBe("2026-12-28T17:00:00.000Z");
    expect((await short("mz-x", { relatedVideoId: "curto" })).data.field).toBe("relatedVideoId");
  });
  it("validações: ref, kind, título, horário cedo demais, sem ficha do canal, sem canal ligado", async () => {
    await turnOn();
    const f = await sendParts(String(A.project._id));
    expect((await pub(longBody(f.data.asset._id))).data.field).toBe("conexao");
    await connect();
    for (const [o, field] of [[{ ref: "A B" }, "ref"], [{ kind: "reel" }, "kind"], [{ title: "<b>" }, "title"], [{ date: day(1), time: "09:00" }, "publishAt"]] as const) expect((await pub(longBody(f.data.asset._id, o))).data.field).toBe(field);
    await YtChannel.collection.deleteMany({ project: A.project._id });
    expect((await pub(longBody(f.data.asset._id))).data.field).toBe("canal");
    await YtChannel.create({ organization: A.org._id, project: A.project._id, name: "Canal" });
    expect(await YtUpload.collection.countDocuments()).toBe(0);
  });
  it("política desligada depois de pedir, ou envio que não acabou até a hora da prévia: nada vai ao YouTube", async () => {
    await connect(); await turnOn();
    const f = await sendParts(String(A.project._id));
    await pub(longBody(f.data.asset._id));
    await policyPut({ enabled: false });
    await drainUploads();
    expect([(await last()).status, g.sessions.size]).toEqual(["falhou", 0]);
    expect((await last()).error).toMatch(/desligada neste projeto/);
    await turnOn();
    await pub(longBody(f.data.asset._id, { ref: "mz-video03" }));
    offset = 2 * 86_400_000 + 6 * H; // passou da hora da prévia (dia 3 14:00 BRT - 24 h)
    await drainUploads();
    expect([(await last()).status, g.sessions.size]).toEqual(["falhou", 0]);
    expect((await last()).error).toMatch(/antes da hora da prévia/);
  });
});

describe("prévia e barrar", () => {
  async function scheduled(scopes = ALL_SCOPES) {
    await connect(A, scopes); await turnOn();
    const f = await sendParts(String(A.project._id));
    const r = await pub(longBody(f.data.asset._id));
    await drainUploads();
    return r.data.upload;
  }
  it("prévia só a partir de publishAt - 24 h, no chat da política, e não repete depois de marcada", async () => {
    const u = await scheduled();
    expect((await call(avisos.GET, { path: "/x", headers: bot() })).data.previews).toEqual([]);
    offset = Date.parse(u.publishAt) - 24 * H - BASE + 60_000;
    const r = await call(avisos.GET, { path: "/x", headers: bot() });
    expect(r.data.previews).toHaveLength(1);
    expect(r.data.previews[0]).toMatchObject({ id: u._id, code: u.code, chatId: "194543050" });
    expect(r.data.previews[0].text).toContain(`barrar ${u.code}`);
    expect(r.data.previews[0].text).toContain("Projeto: Projeto alfa");
    expect((await call(avisos.POST, { method: "POST", path: "/x", headers: bot(), body: { id: u._id, tipo: "previa" } })).data.marked).toBe(true);
    expect((await call(avisos.GET, { path: "/x", headers: bot() })).data.previews).toEqual([]);
    // depois do horário não aparece mais
    await YtUpload.collection.updateMany({}, { $set: { previewSentAt: null } });
    offset = Date.parse(u.publishAt) - BASE + 1000;
    expect((await call(avisos.GET, { path: "/x", headers: bot() })).data.previews).toEqual([]);
  });
  it("barrar antes do envio: cancela, nada vai ao YouTube, sem prévia", async () => {
    await connect(); await turnOn();
    const f = await sendParts(String(A.project._id));
    const u = (await pub(longBody(f.data.asset._id))).data.upload;
    const r = await call(barrar.POST, { method: "POST", path: "/x", headers: bot(), body: { code: u.code, por: "Vinicius" } });
    expect([r.status, r.data.block, r.data.upload.status]).toEqual([200, "barrado", "cancelado"]);
    await drainUploads();
    expect(g.sessions.size).toBe(0);
    offset = 3 * 86_400_000;
    const n = (await call(avisos.GET, { path: "/x", headers: bot() })).data;
    expect([n.previews.length, n.problems.length]).toEqual([0, 0]);
    expect(await AuditLog.countDocuments({ action: "youtube.automatico_barrado" })).toBe(1);
  });
  it("barrar depois do envio sem o escopo de alterar vídeo: vira 'manual' e aviso de problema", async () => {
    const u = await scheduled();
    const r = await call(barrar.POST, { method: "POST", path: "/x", headers: bot(), body: { code: u.code } });
    expect([r.data.block, g.updates.length]).toEqual(["manual", 0]);
    expect(r.data.message).toMatch(/YouTube Studio/);
    const n = (await call(avisos.GET, { path: "/x", headers: bot() })).data;
    expect(n.problems.map((p: any) => p.code)).toEqual([u.code]);
  });
  it("com YT_PEDIR_GERENCIAR o Google é pedido com o escopo extra e a tela oferece reconectar até ele vir", async () => {
    process.env.YT_PEDIR_GERENCIAR = "true";
    try {
      const r = await call(conexao.POST, { method: "POST", path: "/x", cookie: A.cookie, body: { project: String(A.project._id), aceite: true } });
      expect(new URL(r.data.url).searchParams.get("scope")!.split(" ")).toContain(FORCE);
      await connect();
      expect((await call(conexao.GET, { path: `/x?project=${A.project._id}`, cookie: A.cookie })).data.connection.extraMissing).toEqual(["gerenciar"]);
      await connect(A, [...ALL_SCOPES, FORCE]); // reconectar o mesmo canal: atualiza no lugar
      const c = (await call(conexao.GET, { path: `/x?project=${A.project._id}`, cookie: A.cookie })).data.connection;
      expect([c.extraMissing, c.status]).toEqual([[], "ativa"]);
      expect(await YtConnection.countDocuments({ organization: A.org._id })).toBe(1);
    } finally {
      delete process.env.YT_PEDIR_GERENCIAR;
    }
  });
  it("barrar depois do envio com o escopo: tira o agendamento mandando o status inteiro e confere lendo de volta", async () => {
    const u = await scheduled([...ALL_SCOPES, FORCE]);
    const r = await call(envio.PUT, { method: "PUT", path: "/x", cookie: A.cookie, params: { id: u._id }, body: { acao: "barrar" } });
    expect([r.status, r.data.block]).toEqual([200, "barrado"]);
    expect(g.updates[0].status).toEqual({ privacyStatus: "private", embeddable: true, publicStatsViewable: true, license: "youtube", selfDeclaredMadeForKids: false, containsSyntheticMedia: true });
    expect(g.channels.pessoal.videos[0].meta.status.publishAt).toBeUndefined();
  });
  it("o YouTube aceita mas o agendamento continua: 'conferir'; recusa: 'conferir' com motivo", async () => {
    const u = await scheduled([...ALL_SCOPES, FORCE]);
    g.keepPublishAt = true;
    expect((await call(barrar.POST, { method: "POST", path: "/x", headers: bot(), body: { code: u.code } })).data.block).toBe("conferir");
    await YtUpload.collection.updateMany({}, { $set: { block: "" } });
    g.keepPublishAt = false; g.updateError = "forbidden";
    const r = await call(barrar.POST, { method: "POST", path: "/x", headers: bot(), body: { code: u.code } });
    expect([r.data.block, /forbidden/.test(r.data.message)]).toEqual(["conferir", true]);
  });
  it("depois do horário não barra; outra conta, membro e envio manual não barram pelo ContentHub", async () => {
    const u = await scheduled();
    expect((await call(envio.PUT, { method: "PUT", path: "/x", cookie: B.cookie, params: { id: u._id }, body: { acao: "barrar" } })).status).toBe(404);
    expect((await call(envio.PUT, { method: "PUT", path: "/x", cookie: A.member, params: { id: u._id }, body: { acao: "barrar" } })).status).toBe(403);
    offset = Date.parse(u.publishAt) - BASE + 1000;
    expect((await call(barrar.POST, { method: "POST", path: "/x", headers: bot(), body: { code: u.code } })).status).toBe(409);
    await YtUpload.collection.updateMany({}, { $set: { auto: false } });
    expect((await call(envio.PUT, { method: "PUT", path: "/x", cookie: A.cookie, params: { id: u._id }, body: { acao: "barrar" } })).status).toBe(404);
  });
});
