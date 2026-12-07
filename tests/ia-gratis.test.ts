/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { runChain } from "@/lib/studio/chain";
import { consumption, usageBreakdown } from "@/lib/studio/consumo";
import { dayStart, durationMs } from "@/lib/studio/consumo-spec";
import { setAutoKick } from "@/lib/studio/jobs";
import { classify, setStudioFetch } from "@/lib/studio/providers";
import { askText } from "@/lib/studio/texto";
import AiUsage from "@/models/AiUsage";
import ApiCredential from "@/models/ApiCredential";
import Organization from "@/models/Organization";
import { AiReserve, HouseCredential, PlatformSettings } from "@/models/Platform";
import Project from "@/models/Project";
import * as chaves from "@/app/api/estudio/chaves/route";
import * as testar from "@/app/api/estudio/chaves/testar/route";
import * as consumoRoute from "@/app/api/estudio/consumo/route";
import * as kitRoute from "@/app/api/estudio/kit/route";
import * as roteiro from "@/app/api/estudio/roteiro/route";
import * as uso from "@/app/api/estudio/uso/route";
import { call, cookieFor, makeOrg, makeUser, setTestEnv } from "./helpers";
import { KIT_DENTISTA, studioFake } from "./studio-fake";

// NVIDIA, GROQ, OPENROUTER, TEXTO GRÁTIS E CONSUMO POR API (ES-0185). Provedores simulados no formato de cada um.
const fake = studioFake();
let mongo: MongoMemoryServer;
let org: any, owner = "", member = "", pid = "";
const THEMES = JSON.stringify({ temas: ["Clareamento dental: mitos", "Como escolher a escova", "Quando trocar a restauração", "Dor ao mastigar", "Primeira consulta"] });
const put = (body: any) => call(chaves.PUT, { method: "PUT", path: "/api/estudio/chaves", cookie: owner, body });
const key = (service: string, extra: any = {}) => put({ service, apiKey: `chave-de-teste-${service}-0001`, purposes: ["texto"], ...extra });
const state = async () => (await call(chaves.GET, { path: "/api/estudio/chaves", cookie: owner })).data as any;
const use = async (s: string) => (await state()).keys.find((k: any) => k.service === s).use;
const temas = (extra: any = {}) => call(roteiro.POST, { method: "POST", path: "/api/estudio/roteiro", cookie: owner, body: { project: pid, tipo: "temas", redes: ["instagram"], ...extra } });
const rows = () => AiUsage.find({ organization: org._id }).sort({ _id: 1 }).lean() as any;
/** pedido de texto direto na cadeia, com o tamanho que o teste quiser */
const ask = (maxTokens: number, user = "oi", extra: any = {}) => runChain({ org: org._id, purpose: "texto", areas: ["youtube"], units: () => ({ inTokens: Math.ceil(user.length / 3), outTokens: maxTokens, pics: extra.pics }), what: "t", ...extra }, (c, s, m) => askText(c, { system: "", user, maxTokens }, s, m));
const chat = (content: string, finish = "stop") => ({ body: { choices: [{ message: { content }, finish_reason: finish }], usage: { prompt_tokens: 10, completion_tokens: 20 } } });

beforeAll(async () => {
  setTestEnv();
  setStudioFetch(fake.fetch);
  setAutoKick(false);
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("gratis"));
  org = await makeOrg("Cliente Grátis", "cliente-gratis");
  owner = cookieFor(await makeUser(org._id, "owner", "dona@gratis.test"));
  member = cookieFor(await makeUser(org._id, "member", "membro@gratis.test"));
  pid = String((await Project.create({ organization: org._id, name: "P", slug: "p" }))._id);
  expect((await call(kitRoute.PUT, { method: "PUT", path: "/api/estudio/kit", cookie: owner, body: { project: pid, ...KIT_DENTISTA } })).status).toBe(200);
});
afterAll(async () => { setStudioFetch(null); await mongoose.disconnect(); await mongo.stop(); });
beforeEach(async () => {
  for (const X of [AiUsage, ApiCredential]) await (X as any).deleteMany({ organization: org._id });
  for (const X of [HouseCredential, PlatformSettings, AiReserve]) await (X as any).deleteMany({});
  await Organization.updateOne({ _id: org._id }, { $unset: { studio: 1, ai: 1 } });
  fake.reset();
  fake.text["*"] = THEMES;
});

describe("adaptador comum", () => {
  it("cada provedor recebe no endereço fixo, com a chave no cabeçalho e o raciocínio no mínimo", async () => {
    const want: Record<string, [string, any]> = {
      groq: ["https://api.groq.com/openai/v1/chat/completions", { model: "openai/gpt-oss-120b", reasoning_effort: "low", include_reasoning: false }],
      openrouter: ["https://openrouter.ai/api/v1/chat/completions", { model: "google/gemma-4-31b-it:free", provider: { max_price: { prompt: 0, completion: 0 } } }],
      nvidia: ["https://integrate.api.nvidia.com/v1/chat/completions", { model: "nvidia/nemotron-3-ultra-550b-a55b", reasoning_effort: "none" }],
    };
    for (const [s, [url, body]] of Object.entries(want)) {
      await ApiCredential.deleteMany({ organization: org._id });
      expect((await key(s, { freePlan: true, url: "http://interno.test" })).status).toBe(200);
      const r = await temas();
      expect([r.status, r.data.provider.service]).toEqual([200, s]);
      const c = fake.calls.filter((x) => x.kind === "text").at(-1)!;
      expect(c.url).toBe(url);
      expect(c.body).toMatchObject(body);
      expect(c.headers.authorization).toBe(`Bearer chave-de-teste-${s}-0001`);
    }
  });

  it("erros do provedor: cada um com o seu nome", () => {
    expect(classify(429, "Rate limit reached for model in organization on tokens per minute (TPM): Limit 8000")).toBe("minuto");
    expect(classify(429, "on requests per day (RPD): Limit 1000")).toBe("dia");
    expect(classify(429, "Rate limit exceeded: free-models-per-day")).toBe("dia");
    expect(classify(429, '{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","message":"check your plan and billing"}')).toBe("dia");
    expect(classify(429, '{"code":"insufficient_quota"}')).toBe("saldo");
    expect(classify(400, "The model `x` has been decommissioned")).toBe("modelo");
    expect(classify(404, "models/gemini-x is not found: model not found")).toBe("modelo");
    expect(classify(404, "No endpoints found matching your data policy")).toBe("privacidade");
    expect(classify(413, "Request too large")).toBe("grande");
    expect(classify(402, "")).toBe("saldo");
  });

  it("429, modelo retirado, vazio, cortado, erro dentro do 200 e JSON inválido passam para a próxima", async () => {
    await key("groq", { freePlan: true });
    await key("openrouter", { freePlan: true });
    await put({ chains: { texto: ["openrouter", "groq"] } });
    const cases: [any[], RegExp, string, number][] = [
      [[{ status: 429, body: { error: { message: "free-models-per-min" } } }], /por minuto/, "minuto", 1],
      [[{ status: 429, body: { error: { message: "free-models-per-day" } } }], /limite do dia/, "dia", 1],
      [[{ status: 410, body: {} }], /modelo retirado/, "modelo", 1],
      [[chat("")], /resposta vazia/, "vazio", 1],
      [[chat('{"temas":["Cort', "length")], /cortada/, "cortado", 1],
      [[{ body: { error: { code: 502, message: "Provider returned error" } } }], /erro do provedor/, "provedor", 1],
      [[chat("isto não é json"), chat("nem isto")], /fora das regras/, "formato", 2],
    ];
    for (const [raw, error, kind, calls] of cases) {
      await AiUsage.deleteMany({ organization: org._id });
      fake.raw["openrouter:text"] = raw;
      const r = await temas();
      expect([r.status, r.data.provider?.service]).toEqual([200, "groq"]);
      expect(r.data.attempts[0].error).toMatch(error);
      const [bad] = await rows();
      expect([bad.ok, bad.kind, bad.calls]).toEqual([false, kind, calls]);
    }
  });

  it("a primeira lenta não come o tempo da próxima", async () => {
    await key("openrouter", { freePlan: true });
    await key("groq", { freePlan: true });
    await put({ chains: { texto: ["openrouter", "groq"] } });
    fake.delay.openrouter = 900;
    const r = await ask(100, "oi", { timeoutMs: 5000, totalMs: 800 });
    expect(r.cred.service).toBe("groq");
    expect(r.attempts[0].error).toBe("não respondeu a tempo");
    expect(r.attempts[0].ms).toBeLessThan(700);
    await new Promise((ok) => setTimeout(ok, 600));
  });

  it("Groq grátis: pedido que não cabe nos 8 mil por minuto nem sai, e o que cabe pede espaço só até o teto", async () => {
    await key("groq", { freePlan: true });
    await expect(ask(7000, "a".repeat(3000))).rejects.toThrow(/Groq: pedido grande demais para o plano grátis/);
    expect(fake.count("groq")).toBe(0);
    await ask(4000, "a".repeat(6000));
    expect(fake.calls.at(-1)!.body.max_completion_tokens).toBe(5900);
    await key("google", { freePlan: true });
    expect((await ask(7000, "a".repeat(3000))).cred.service).toBe("google");
    expect((await ask(500, "oi", { pics: 1 })).cred.service).toBe("google"); // modelo do Groq não lê imagem
  });
});

describe("plano grátis no texto", () => {
  it("custo 0, fora do teto e dos limites, sem confirmação, e o uso aparece", async () => {
    await Organization.updateOne({ _id: org._id }, { $set: { "studio.capUsd": 0 } });
    await PlatformSettings.create({ capUsd: 0, confirmAboveUsd: 0 });
    await key("google", { freePlan: true, limitBrl: 0 });
    await put({ areaLimits: { instagram: 0 } });
    const r = await temas();
    expect(r.status).toBe(200);
    const [row] = await rows();
    expect([row.costUsd, row.costBrl, row.units, row.unit]).toEqual([0, 0, 1500, "tokens"]);
  });
  it("sem marcar continua pago, e só o texto do Google fica grátis", async () => {
    await key("google");
    await temas();
    expect((await rows())[0].costUsd).toBeGreaterThan(0);
    await key("google", { purposes: ["texto", "imagem"], freePlan: true });
    const { resolveChain } = await import("@/lib/studio/chain");
    expect((await resolveChain(org._id, "texto", ["instagram"]))[0].free).toBe(true);
    expect((await resolveChain(org._id, "imagem", ["instagram"]))[0].free).toBe(false);
  });
  it("modelo pago do OpenRouter não aceita a marca de grátis", async () => {
    const r = await key("openrouter", { models: { texto: "google/gemma-4-31b-it" }, freePlan: true });
    expect([r.status, r.data.field]).toEqual([400, "freePlan"]);
    expect((await key("openrouter", { models: { texto: "google/gemma-4-31b-it" } })).status).toBe(200);
  });
  it("grátis falhou e a próxima é paga acima do limite de confirmação: pergunta antes de gastar", async () => {
    await PlatformSettings.create({ capUsd: 5, confirmAboveUsd: 0 });
    await key("groq", { freePlan: true });
    await key("anthropic");
    fake.fail.groq = 500;
    const r = await temas();
    expect([r.status, r.data.needsConfirm]).toEqual([409, true]);
    expect(r.data.message).toMatch(/Groq: erro do provedor.*Confirme/);
    expect(fake.count("anthropic")).toBe(0);
    const ok = await temas({ confirm: true });
    expect([ok.status, ok.data.provider.service]).toEqual([200, "anthropic"]);
  });
  it("nunca cai em chave de outra rede", async () => {
    await key("groq", { freePlan: true });
    await key("google", { freePlan: true, areas: ["youtube"] });
    fake.fail.groq = 500;
    expect((await temas()).status).toBe(502);
    expect(fake.count("google")).toBe(0);
  });
});

describe("consumo por API", () => {
  it("dia de cada provedor e duração dos cabeçalhos", () => {
    const t = Date.UTC(2026, 11, 7, 1, 30); // 06/12 22h30 em Brasília
    expect(dayStart("UTC", t).toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(dayStart("America/Sao_Paulo", t).toISOString()).toBe("2026-12-06T03:00:00.000Z");
    expect(dayStart("America/Los_Angeles", t).toISOString()).toBe("2026-12-06T08:00:00.000Z");
    expect(dayStart("America/Los_Angeles", Date.UTC(2026, 2, 8, 20)).toISOString()).toBe("2026-03-08T08:00:00.000Z"); // dia da troca do horário de verão
    expect([durationMs("2m59.56s"), durationMs("7.66s"), durationMs("1h2m"), durationMs("500ms"), durationMs(null), durationMs("x")]).toEqual([179560, 7660, 3720000, 500, null, null]);
  });
  it("conta pedidos, falhas e limites batidos; a barra do Groq vem dos cabeçalhos", async () => {
    await key("groq", { freePlan: true });
    await temas();
    fake.raw["groq:text"] = [{ status: 429, body: { error: { message: "tokens per minute (TPM)" } } }];
    expect((await temas()).status).toBe(502);
    const u = await use("groq");
    expect(u.month).toMatchObject({ calls: 2, failed: 1, limited: 1, units: { tokens: 1500 }, brl: 0 });
    expect(u.today).toEqual(u.month);
    expect(u.quotas).toMatchObject([{ used: 850, limit: 1000, level: "alerta", source: "provedor" }]);
    expect(u.readAt).toBeTruthy();
    expect((await state()).quotas).toHaveLength(1);
    // a cota virou depois da leitura: a barra some em vez de mostrar número velho
    const docs = await ApiCredential.find({ organization: org._id }).lean();
    const later = (await consumption(org._id, docs, Date.now() + 10 * 60_000)).groq;
    expect([later.quotas.length, later.stale]).toEqual([0, true]);
    // chave trocada: a leitura era da anterior
    await key("groq");
    expect((await use("groq")).quotas).toEqual([]);
  });
  it("provedor que não informa: sem barra; voz usa a cota cadastrada; linha antiga conta 1 pedido", async () => {
    await key("google", { freePlan: true });
    await key("azure", { purposes: ["voz"], extra: { region: "brazilsouth", monthlyChars: "1000" } });
    await AiUsage.collection.insertOne({ organization: org._id, at: new Date(), purpose: "voz", service: "azure", units: 1000, unit: "caracteres", costUsd: 0, costBrl: 0, ok: true, house: false } as any);
    await temas();
    expect((await use("google")).quotas).toEqual([]);
    const a = await use("azure");
    expect(a.month.calls).toBe(1);
    expect(a.quotas).toMatchObject([{ used: 1000, limit: 1000, level: "atingido", source: "contagem" }]);
  });
  it("consulta gratuita com cache de 5 minutos; falha não trava e membro não vê chave da casa", async () => {
    await key("openrouter", { freePlan: true });
    await key("google");
    const get = (cookie = member) => call(consumoRoute.GET, { path: "/api/estudio/consumo", cookie });
    const [r] = await Promise.all([get(), get()]);
    expect([r.status, r.data.house]).toEqual([200, null]);
    await get();
    expect(fake.calls.map((c) => c.url)).toEqual(["https://openrouter.ai/api/v1/key"]);
    expect((await use("openrouter")).quotas).toMatchObject([{ used: 41, limit: 50, level: "alerta", unit: "pedidos" }]);
    await ApiCredential.updateMany({ organization: org._id }, { $set: { readTried: null } });
    fake.fail.openrouter = 500;
    const bad = await get();
    expect([bad.status, bad.data.use.openrouter.quotas.length]).toEqual([200, 1]);
    expect(JSON.stringify(bad.data)).not.toContain("chave-de-teste");
  });
  it("Uso e custos: por rede (duas redes contam nas duas) e por dia", async () => {
    await key("groq", { freePlan: true });
    await temas({ redes: ["instagram", "youtube"] });
    const r = await call(uso.GET, { path: "/api/estudio/uso", cookie: owner });
    expect(r.data.byArea.map((x: any) => [x.key, x.service, x.calls]).sort()).toEqual([["instagram", "groq", 1], ["youtube", "groq", 1]]);
    expect(r.data.byDay).toHaveLength(1);
    expect((await usageBreakdown(org._id, new Date(0), new Date(1))).byDay).toEqual([]);
  });
  it("Testar: OpenRouter e Groq por consulta gratuita; NVIDIA não tem", async () => {
    for (const s of ["groq", "openrouter", "nvidia"]) await key(s);
    const t = async (service: string) => (await call(testar.POST, { method: "POST", path: "/api/estudio/chaves/testar", cookie: owner, body: { service } })).data.message;
    expect(await t("openrouter")).toMatch(/41 de 50/);
    expect(await t("groq")).toMatch(/aceita/);
    expect(await t("nvidia")).toMatch(/não tem consulta/);
    expect([fake.calls.filter((c) => c.kind === "text").length, fake.count("nvidia")]).toEqual([0, 0]);
  });
});
