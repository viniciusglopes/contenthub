/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { hasAi } from "@/lib/hub-ia";
import { allows, areasOf, limitLevel, parseBrl } from "@/lib/studio/areas";
import { resolveChain, runChain } from "@/lib/studio/chain";
import { estimateFor } from "@/lib/studio/studio";
import { monthStart } from "@/lib/studio/cost";
import { assertCloudArea, cloudCredFor } from "@/lib/studio/tts-cloud";
import { drain, setAutoKick } from "@/lib/studio/jobs";
import { ProviderError, setStudioFetch } from "@/lib/studio/providers";
import AiUsage from "@/models/AiUsage";
import ApiCredential from "@/models/ApiCredential";
import Organization from "@/models/Organization";
import { AiReserve, FxRate, HouseCredential, PlatformSettings } from "@/models/Platform";
import Project from "@/models/Project";
import StudioJob from "@/models/StudioJob";
import * as apiCred from "@/app/api/api-credentials/route";
import * as chaves from "@/app/api/estudio/chaves/route";
import * as kitRoute from "@/app/api/estudio/kit/route";
import * as roteiro from "@/app/api/estudio/roteiro/route";
import * as trabalhos from "@/app/api/estudio/trabalhos/route";
import { call, cookieFor, makeOrg, makeUser, setTestEnv } from "./helpers";
import { KIT_DENTISTA, REEL_CURTO, fakeMedia, studioFake } from "./studio-fake";

// QUEM PODE USAR + LIMITES EM REAIS + GRÁTIS PRIMEIRO (ES-0183). Provedores simulados: nada é pago.
const fake = studioFake();
let mongo: MongoMemoryServer;
let org: any, owner = "", member = "", pid = "";
const put = (body: any, cookie = owner) => call(chaves.PUT, { method: "PUT", path: "/api/estudio/chaves", cookie, body });
const key = (service: string, extra: any = {}) => put({ service, apiKey: `chave-de-teste-${service}-0001`, ...extra });
const state = async (cookie = owner) => (await call(chaves.GET, { path: "/api/estudio/chaves", cookie })).data as any;
const names = async (p: any, areas: any) => (await resolveChain(org._id, p, areas)).map((c) => c.service);
const spend = (service: string, brl: number, extra: any = {}) => AiUsage.create({ organization: org._id, at: new Date(), purpose: "texto", service, costUsd: brl / 5, costBrl: brl, fxRate: 5, ok: true, house: false, ...extra });
/** Chamada paga simulada: custa exatamente a estimativa. 1M tokens de entrada. */
const M = { inTokens: 1_000_000, outTokens: 0 };
const run = (areas: any, fn: (s: string, m: any) => any = (s) => s, extra: any = {}) => runChain({ org: org._id, purpose: "texto", areas, units: () => M, what: "t", ...extra }, async (c, _s, m) => fn(c.service, m));

beforeAll(async () => {
  setTestEnv();
  setStudioFetch(fake.fetch);
  setAutoKick(false);
  fakeMedia();
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("areas"));
  org = await makeOrg("Cliente Áreas", "cliente-areas");
  owner = cookieFor(await makeUser(org._id, "owner", "dona@areas.test"));
  member = cookieFor(await makeUser(org._id, "member", "membro@areas.test"));
  pid = String((await Project.create({ organization: org._id, name: "P", slug: "p" }))._id);
  expect((await call(kitRoute.PUT, { method: "PUT", path: "/api/estudio/kit", cookie: owner, body: { project: pid, ...KIT_DENTISTA } })).status).toBe(200);
});
afterAll(async () => { setStudioFetch(null); await mongoose.disconnect(); await mongo.stop(); });
beforeEach(async () => {
  for (const X of [AiUsage, ApiCredential, StudioJob]) await (X as any).deleteMany({ organization: org._id });
  for (const X of [HouseCredential, PlatformSettings, AiReserve]) await (X as any).deleteMany({});
  await Organization.updateOne({ _id: org._id }, { $unset: { studio: 1, ai: 1 } });
  await Organization.updateOne({ _id: org._id }, { $set: { "studio.capUsd": 1000 } });
  fake.reset();
});

describe("regras puras", () => {
  it("rede vira área; nada informado é 'sem rede', nunca tudo", () => {
    expect(areasOf(undefined)).toEqual(["sem_rede"]);
    expect(areasOf(["inventada"])).toEqual(["sem_rede"]);
    expect(allows(["youtube"], ["sem_rede"])).toBe(false);
    expect(allows(["youtube"], ["youtube", "instagram"])).toBe(false);
    expect(allows([], ["youtube", "instagram"])).toBe(true);
  });
  it("valor em reais e níveis de 80% e 100%", () => {
    expect([parseBrl("1.500,50"), parseBrl("1.500"), parseBrl("12.5"), parseBrl(""), parseBrl("0"), parseBrl(50)]).toEqual([1500.5, 1500, 12.5, null, 0, 50]);
    expect([parseBrl("-3"), parseBrl("abc")]).toEqual([NaN, NaN]);
    expect([limitLevel(79, 100), limitLevel(80, 100), limitLevel(100, 100), limitLevel(0, 0)]).toEqual(["ok", "alerta", "atingido", "atingido"]);
  });
  it("a tela não oferece a chave da casa no lugar da própria restrita", () => {
    const k = { service: "openai", active: true, hasKey: true, purposes: ["texto"], areas: ["youtube"] };
    expect(hasAi({ keys: [k], house: { texto: ["openai"] } }, "texto", ["instagram"])).toBe(false);
    expect(hasAi({ keys: [k], house: {} }, "texto", ["youtube"])).toBe(true);
  });
});

describe("quem pode usar", () => {
  it("isola por área, e post para várias redes exige chave liberada para todas", async () => {
    await key("anthropic", { areas: ["youtube"] });
    await key("openai", { areas: ["instagram", "youtube"], purposes: ["texto"] });
    expect(await names("texto", ["youtube"])).toEqual(["anthropic", "openai"]);
    expect(await names("texto", ["instagram"])).toEqual(["openai"]);
    expect(await names("texto", ["instagram", "youtube"])).toEqual(["openai"]);
    expect(await names("texto", ["instagram", "tiktok"])).toEqual([]);
    expect(await names("texto", ["sem_rede"])).toEqual([]);
    await expect(run(undefined)).rejects.toThrow(/liberada para conteúdo sem rede definida.*Hub de IA › Chaves de IA/);
  });
  it("chave antiga (sem os campos novos) continua servindo a tudo", async () => {
    await key("anthropic");
    await ApiCredential.collection.updateMany({ organization: org._id }, { $unset: { areas: 1, limitBrl: 1, freePlan: 1 } });
    for (const a of [["youtube"], ["instagram", "tiktok"], ["sem_rede"]]) expect(await names("texto", a)).toEqual(["anthropic"]);
    expect((await state()).keys[0]).toMatchObject({ areas: [], limitBrl: null, freePlan: false });
    expect((await run(["youtube"])).result).toBe("anthropic");
  });
  it("falha não passa para chave de outra área", async () => {
    await key("anthropic", { areas: ["youtube"] });
    await key("openai", { areas: ["instagram"], purposes: ["texto"] });
    const called: string[] = [];
    await expect(run(["youtube"], (s) => { called.push(s); throw new ProviderError("saldo", "acabou"); })).rejects.toThrow(/YouTube.*Hub de IA/);
    expect(called).toEqual(["anthropic"]);
  });
  it("chave da casa: respeita área, e não entra no lugar da própria restrita", async () => {
    await key("anthropic", { areas: ["youtube"] });
    const raw: any = await ApiCredential.findOne({ organization: org._id }).lean();
    await HouseCredential.create({ service: "anthropic", label: "A", credentials: raw.credentials, purposes: ["texto"], active: true });
    expect(await names("texto", ["instagram"])).toEqual([]);
    await ApiCredential.deleteMany({ organization: org._id });
    expect(await names("texto", ["instagram"])).toEqual(["anthropic"]);
    await HouseCredential.updateOne({}, { $set: { areas: ["youtube"] } });
    expect(await names("texto", ["instagram"])).toEqual([]);
  });
  it("as rotas aplicam a rede do pedido: roteiro, e Reel com voz", async () => {
    await key("anthropic", { areas: ["youtube"] });
    await key("openai", { areas: ["youtube"], purposes: ["voz"] });
    const script = (redes: any) => call(roteiro.POST, { method: "POST", path: "/api/estudio/roteiro", cookie: owner, body: { project: pid, tipo: "temas", tema: "clareamento", redes, confirm: true } });
    for (const redes of [["instagram"], ["instagram", "youtube"], [], undefined]) expect((await script(redes)).status).toBe(400);
    expect(await AiUsage.countDocuments({ organization: org._id })).toBe(0);
    const job = (redes: any, extra = {}) => call(trabalhos.POST, { method: "POST", path: "/api/estudio/trabalhos", cookie: owner, body: { project: pid, kind: "reel_montado", script: REEL_CURTO, voz: true, redes, confirm: true, ...extra } });
    expect((await job(["instagram"])).status).toBe(400);
    const ok = await job(["youtube"]);
    expect(ok.status).toBe(201);
    // a regra vale de novo na hora de rodar a fila
    await put({ service: "openai", areas: ["instagram"] });
    await drain({ wait: true });
    const j: any = await StudioJob.findOne({ organization: org._id }).lean();
    expect(j.input).toMatchObject({ redes: ["youtube"], areas: ["youtube"] });
    expect(j.error).toMatch(/liberada para YouTube/);
    expect(await AiUsage.countDocuments({ organization: org._id, purpose: "voz" })).toBe(0);
  });
  it("voz escolhida no padrão não é trocada escondido", async () => {
    await key("azure", { areas: ["youtube"], extra: { region: "brazilsouth" } });
    const cred = await cloudCredFor(org._id, "azure");
    expect(() => assertCloudArea(cred, "azure", ["instagram"])).toThrow(/não está liberada para Instagram/);
    expect(() => assertCloudArea(cred, "azure", ["youtube"])).not.toThrow();
  });
  it("só o dono muda; 'só estas' vazio é recusado; membro não apaga pela rota antiga", async () => {
    await key("anthropic", { areas: ["youtube"], limitBrl: "50" });
    expect((await put({ service: "anthropic", areas: null }, member)).status).toBe(403);
    expect((await put({ areaLimits: { youtube: 1 } }, member)).status).toBe(403);
    expect((await put({ service: "anthropic", areas: [] })).status).toBe(400);
    expect((await put({ service: "anthropic", areas: ["orkut"] })).status).toBe(400);
    expect((await put({ areaLimits: { youtube: "-1" } })).status).toBe(400);
    expect((await call(apiCred.DELETE, { method: "DELETE", path: "/api/api-credentials?service=anthropic", cookie: member })).status).toBe(403);
    expect((await call(apiCred.POST, { method: "POST", path: "/api/api-credentials", cookie: member, body: { service: "anthropic", label: "x", credentials: { apiKey: "outra-chave-0001" } } })).status).toBe(403);
    expect((await state(member)).keys[0]).toMatchObject({ areas: ["youtube"], limitBrl: 50 });
  });
});

describe("limites em reais", () => {
  const cost = async () => (await estimateFor(org._id, "texto", ["youtube"], () => M)).usd;
  const rate = async () => ((await FxRate.findOne().sort({ date: -1 }).lean()) as any)?.rate as number | undefined;
  const brlOf = async (usd: number) => usd * ((await rate()) ?? (await import("@/lib/studio/cost").then((m) => m.usdBrl())).rate);

  it("IA no limite: tenta outra da mesma área; sem outra, 402 sem chamar ninguém", async () => {
    await key("anthropic", { limitBrl: 10 });
    await spend("anthropic", 10);
    let n = 0;
    await expect(run(["youtube"], () => n++)).rejects.toMatchObject({ status: 402 });
    expect(n).toBe(0);
    await key("openai", { purposes: ["texto"], areas: ["youtube"] });
    expect((await run(["youtube"])).result).toBe("openai");
    await expect(run(["instagram"])).rejects.toMatchObject({ status: 402 });
  });
  it("limite por área conta o post multi-rede nas duas, e linha antiga em sem rede", async () => {
    await key("anthropic");
    expect((await put({ areaLimits: { youtube: "10", sem_rede: "10", instagram: "" } })).status).toBe(200);
    await spend("anthropic", 10, { areas: ["youtube", "instagram"] });
    await AiUsage.collection.insertOne({ organization: org._id, at: new Date(), service: "anthropic", purpose: "texto", costUsd: 2, costBrl: 10, ok: true, house: false });
    await expect(run(["youtube"])).rejects.toThrow(/limite de YouTube/);
    await expect(run(["youtube", "tiktok"])).rejects.toMatchObject({ status: 402 });
    await expect(run([])).rejects.toMatchObject({ status: 402 });
    expect((await run(["instagram"])).result).toBe("anthropic");
    expect((await state()).areaSpent).toMatchObject({ youtube: 10, sem_rede: 10 });
  });
  it("mês passado (Brasília) não conta", async () => {
    await key("anthropic", { limitBrl: 100000 });
    await put({ service: "anthropic", limitBrl: (await brlOf(await cost())) + 1 });
    await spend("anthropic", 500, { at: new Date(monthStart().getTime() - 1000) });
    expect((await run(["youtube"])).result).toBe("anthropic");
  });
  it.each(["ia", "area", "teto"])("simultâneas: com saldo para uma só, 6 ao mesmo tempo chamam 1 (%s)", async (kind) => {
    await key("anthropic");
    const usd = await cost();
    const limit = (await brlOf(usd)) * 1.5;
    if (kind === "ia") await put({ service: "anthropic", limitBrl: limit });
    if (kind === "area") await put({ areaLimits: { youtube: limit } });
    if (kind === "teto") await Organization.updateOne({ _id: org._id }, { $set: { "studio.capUsd": usd * 1.5 } });
    let n = 0;
    const r = await Promise.allSettled(Array.from({ length: 6 }, () => run(["youtube"], async (_s, m) => { n++; await new Promise((ok) => setTimeout(ok, 400)); m.add(1, "tokens", usd); return 1; })));
    expect(n).toBe(1);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await AiReserve.countDocuments({})).toBe(0);
  });
  it("segunda tentativa na mesma IA também precisa caber", async () => {
    await key("anthropic");
    await put({ service: "anthropic", limitBrl: (await brlOf(await cost())) * 1.5 });
    expect((await run(["youtube"], (_s, m) => m.more())).result).toBe(false);
    await put({ service: "anthropic", limitBrl: (await brlOf(await cost())) * 2.5 });
    expect((await run(["youtube"], (_s, m) => m.more())).result).toBe(true);
    expect(await AiReserve.countDocuments({})).toBe(0);
  });
  it("dois Reels pedidos juntos: só entra na fila o que cabe no limite da área", async () => {
    await key("openai", { purposes: ["voz"] });
    const ask = (extra: any = {}) => call(trabalhos.POST, { method: "POST", path: "/api/estudio/trabalhos", cookie: owner, body: { project: pid, kind: "reel_montado", script: REEL_CURTO, voz: true, redes: ["tiktok"], confirm: true, ...extra } });
    const sim: any = (await ask({ simular: true })).data;
    expect(sim.estimateUsd).toBeGreaterThan(0);
    // limite digitado tem 2 casas: guarda direto o valor exato
    await Organization.updateOne({ _id: org._id }, { $set: { "ai.areaLimits": { tiktok: (await brlOf(sim.estimateUsd)) * 1.5 } } });
    const st = (await Promise.all([ask(), ask(), ask()])).map((r) => r.status).sort();
    expect(st).toEqual([201, 402, 402]);
    // e o que já está na fila roda: a própria reserva não o bloqueia
    const before: any = await StudioJob.findOne({ organization: org._id }).lean();
    expect(before.input.reserva[0]).toMatchObject({ service: "openai", house: false });
    await drain({ wait: true });
    expect((await AiUsage.find({ organization: org._id, purpose: "voz" }).lean<any[]>()).every((u) => u.ok && u.areas[0] === "tiktok")).toBe(true);
    expect(await AiUsage.countDocuments({ organization: org._id, purpose: "voz" })).toBeGreaterThan(0);
  });
  it("avisos de 80% e 100% por IA, por área e do teto; limite da casa só para o administrador", async () => {
    await key("anthropic", { limitBrl: 100 });
    await put({ areaLimits: { youtube: 80 } });
    await spend("anthropic", 80, { areas: ["youtube"] });
    await Organization.updateOne({ _id: org._id }, { $set: { "studio.capUsd": 18 } });
    await HouseCredential.create({ service: "openai", label: "O", purposes: ["texto"], active: true, limitBrl: 7 });
    const l = (await state()).limits as any[];
    expect(Object.fromEntries(l.map((x) => [x.kind, x.level]))).toEqual({ teto: "alerta", ia: "alerta", area: "atingido" });
  });
});

describe("grátis primeiro", () => {
  it("só conta como grátis o que o dono marcou (Azure e Google), e a ordem manual desliga", async () => {
    await key("openai", { purposes: ["voz"], freePlan: true });
    await key("azure", { extra: { region: "brazilsouth" } });
    await put({ chains: { voz: ["openai", "azure"] } });
    expect(await names("voz", ["instagram"])).toEqual(["openai", "azure"]);
    expect((await state()).keys.every((k: any) => !k.freePlan)).toBe(true);
    await put({ service: "azure", freePlan: true });
    expect(await names("voz", ["instagram"])).toEqual(["azure", "openai"]);
    await put({ freeFirst: false });
    expect(await names("voz", ["instagram"])).toEqual(["openai", "azure"]);
  });
});
