/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { encrypt } from "@/lib/crypto";
import { setStudioFetch } from "@/lib/studio/providers";
import { setYoutubeFetch } from "@/lib/competitors/youtube";
import { youtubeMockFetch } from "@/lib/ads/mock";
import { demoAnswer, demoTextFetch } from "@/lib/youtube/demo-ai";
import { YtInvalid, parseCalendar, parseKeywords, parseNiche, parseSections, parseTitles, titleWarnings } from "@/lib/youtube/parse";
import { PROMPTS_VERSION, calendarPrompt, hookPrompt, nichePrompt, scriptPrompt, titlesPrompt } from "@/lib/youtube/prompts";
import { CHECKLIST, fichaProgress, fichaText, hexColors } from "@/lib/youtube/spec";
import ApiCredential from "@/models/ApiCredential";
import AiUsage from "@/models/AiUsage";
import { HouseCredential } from "@/models/Platform";
import Project from "@/models/Project";
import { YtChannel, YtVideo } from "@/models/YouTube";
import * as canais from "@/app/api/youtube/canais/route";
import * as canal from "@/app/api/youtube/canais/[id]/route";
import * as canalGerar from "@/app/api/youtube/canais/[id]/gerar/route";
import * as canalConc from "@/app/api/youtube/canais/[id]/concorrente/route";
import * as videos from "@/app/api/youtube/videos/route";
import * as video from "@/app/api/youtube/videos/[id]/route";
import * as videoGerar from "@/app/api/youtube/videos/[id]/gerar/route";
import { call, cookieFor, makeOrg, makeUser, setTestEnv } from "./helpers";

const NICHE = "mistérios da aviação comercial para quem viaja";
let mongo: MongoMemoryServer;
let org: any, owner: any, project: any, cookie: string;
const calls: string[] = [];

beforeAll(async () => {
  setTestEnv();
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("youtube"));
  org = await makeOrg("Canal Teste", "canal-teste");
  owner = await makeUser(org._id, "owner", "dono@canal.test");
  project = await Project.create({ organization: org._id, name: "Projeto Aviação", slug: "aviacao" });
  cookie = cookieFor(owner);
  const fake = demoTextFetch();
  setStudioFetch(async (url, init) => {
    if (String(url).includes("anthropic")) calls.push(String(init?.body || ""));
    if (String(url).includes("i.ytimg.com")) return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200 });
    return fake(url, init);
  });
  setYoutubeFetch(youtubeMockFetch());
});
afterAll(async () => {
  setStudioFetch(null);
  setYoutubeFetch(null);
  await mongoose.disconnect();
  await mongo.stop();
});
beforeEach(() => { calls.length = 0; });

const key = async () => ApiCredential.updateOne({ organization: org._id, service: "anthropic" }, { $set: { label: "Claude", credentials: { apiKey: encrypt("sk-ant-teste-000000000000") }, purposes: ["texto"], active: true } }, { upsert: true });

describe("regras puras", () => {
  it("ficha do canal tem todos os campos do método e marca o que falta", () => {
    const t = fichaText({ niche: NICHE, perWeek: 2, days: ["ter", "sex"] });
    for (const k of ["Nicho:", "Nota do nicho:", "Ângulo pouco explorado:", "Concorrente analisado:", "Nome do canal:", "Posicionamento:", "Tom de voz:", "Espectador-alvo:", "Série recorrente:", "Palavras-chave principais:", "Frequência: 2 vídeos por semana, publicando ter, sex", "Narração:", "Regras do canal:"]) expect(t).toContain(k);
    expect(t).toContain("ESTIMATIVA");
    expect(fichaProgress({ niche: NICHE }).done).toBe(1);
  });
  it("nota do nicho: total é a soma dos fatores e o CPM vira ESTIMATIVA", () => {
    const raw = JSON.stringify({ ...JSON.parse(demoAnswer(`no nicho: ${NICHE}. Antes de investir`)), total: 99, faixa_cpm: "R$ 10" });
    const n = parseNiche(raw, NICHE);
    expect(n.total).toBe(37);
    expect(n.cpm).toMatch(/^ESTIMATIVA/);
    expect(() => parseNiche("{}", NICHE)).toThrow(YtInvalid);
  });
  it("palavras-chave sempre marcadas como ESTIMATIVA", () => {
    const k = parseKeywords(JSON.stringify({ principais: [{ termo: "a", buscas: "10 mil" }, { termo: "b" }, { termo: "c" }] }));
    expect(k.data.principais.every((p: any) => p.buscas.startsWith("ESTIMATIVA"))).toBe(true);
  });
  it("calendário curto demais é recusado; títulos e seções conferidos", () => {
    expect(() => parseCalendar(JSON.stringify({ videos: [{ dia: 1, titulo: "x" }] }), 2)).toThrow(/pelo menos/);
    expect(parseTitles(demoAnswer("Escreva 10 títulos")).data.titulos).toHaveLength(10);
    expect(titleWarnings(["curto"])).toHaveLength(2);
    expect(() => parseSections("[0 a 5s] só um bloco", "gancho")).toThrow(/faltou a seção/);
    expect(parseSections(demoAnswer("roteiro de narração completo"), "roteiro").data.words).toBeGreaterThan(600);
    expect(hexColors("cor #0b1e3f e #FFD23F")).toEqual(["#0B1E3F", "#FFD23F"]);
  });
  it("prompts levam a ficha no topo e a etapa anterior", () => {
    const c = { niche: NICHE, name: "Assento 14C", keywords: ["voo"], series: { premise: "p", formula: "f" } };
    const v = { workingTitle: "Janelas redondas", day: 1, week: 1, steps: { gancho: { text: "[0 a 5s]\nGANCHO-ANTERIOR" }, titulos: { data: { thumbnail: "THUMB-ANTERIOR" } } } };
    expect(nichePrompt({}, NICHE).user).toContain("FICHA DO CANAL");
    expect(calendarPrompt(c).user).toContain("Assento 14C");
    expect(titlesPrompt(c, v).user.startsWith("FICHA DO CANAL")).toBe(true);
    expect(hookPrompt(c, v, "T").user).toContain("THUMB-ANTERIOR");
    expect(scriptPrompt(c, v, "T").user).toContain("GANCHO-ANTERIOR");
    expect(PROMPTS_VERSION).toMatch(/^yt-/);
  });
});

describe("fluxo ponta a ponta (IA simulada, YouTube simulado)", () => {
  let ch: any;
  it("sem chave de texto: 400 dizendo onde cadastrar", async () => {
    const r = await call(canais.POST, { method: "POST", path: "/api/youtube/canais", cookie, body: { project: String(project._id) } });
    expect(r.status).toBe(201);
    ch = r.data;
    const g = await call(canalGerar.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { etapa: "nicho", niche: NICHE } });
    expect(g.status).toBe(400);
    expect(g.data.error).toMatch(/Hub de IA › Chaves de IA/);
  });
  it("3 nichos lado a lado, o 4º é recusado; escolher o vencedor passa para a ficha", async () => {
    await key();
    for (const n of [NICHE, "curiosidades de trens de alta velocidade para quem viaja", "naufrágios famosos para curiosos de história"]) {
      const g = await call(canalGerar.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { etapa: "nicho", niche: n } });
      expect(g.status, g.text).toBe(200);
    }
    expect(calls[0]).toContain("FICHA DO CANAL");
    const four = await call(canalGerar.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { etapa: "nicho", niche: "outro nicho candidato qualquer" } });
    expect(four.status).toBe(400);
    const got = await call(canal.GET, { path: "/x", cookie, params: { id: ch._id } });
    expect(got.data.channel.candidates).toHaveLength(3);
    const best = got.data.channel.candidates.find((k: any) => k.niche === NICHE);
    const put = await call(canal.PUT, { method: "PUT", path: "/x", cookie, params: { id: ch._id }, body: { winner: best._id } });
    expect(put.data).toMatchObject({ niche: NICHE, nicheScore: 37 });
    expect(put.data.ficha).toContain(`Nicho: ${NICHE}`);
  });
  it("concorrente pela API do YouTube (10 mais vistos) e análise com as thumbnails anexadas", async () => {
    await HouseCredential.create({ service: "youtube", credentials: { apiKey: encrypt("AIzaChaveDeTesteDoSimulador000000000000") }, purposes: [] });
    const f = await call(canalConc.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { ref: "@concorrentea" } });
    expect(f.status, f.text).toBe(200);
    expect(f.data.units).toBe(102);
    expect(f.data.channel.competitor.videos).toHaveLength(10);
    expect(f.data.channel.competitor.source).toBe("api");
    const g = await call(canalGerar.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { etapa: "concorrente" } });
    expect(g.status, g.text).toBe(200);
    expect(g.data.channel.competitor.gap).toMatch(/passageiro/);
    const sent = JSON.parse(calls[0]);
    expect(sent.messages[0].content.filter((c: any) => c.type === "image").length).toBe(10);
  });
  it("sem chave do YouTube: busca recusada, lista colada à mão funciona", async () => {
    await HouseCredential.deleteMany({ service: "youtube" });
    const f = await call(canalConc.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { ref: "@concorrentea" } });
    expect(f.status).toBe(400);
    expect(f.data.error).toMatch(/cole a lista/);
    const rows = Array.from({ length: 4 }, (_, i) => ({ title: `Vídeo colado ${i}`, views: "1.234.567", duration: "12:00", publishedAt: "há 1 ano" }));
    const put = await call(canal.PUT, { method: "PUT", path: "/x", cookie, params: { id: ch._id }, body: { competitor: { name: "Canal colado", videos: rows } } });
    expect(put.data.competitor).toMatchObject({ name: "Canal colado", source: "manual" });
    expect(put.data.competitor.videos[0].views).toBe(1234567);
  });
  it("identidade, palavras-chave e calendário enchem a ficha e viram cartões", async () => {
    for (const etapa of ["identidade", "palavras", "calendario"]) {
      const g = await call(canalGerar.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { etapa } });
      expect(g.status, `${etapa} ${g.text}`).toBe(200);
      if (etapa === "palavras") expect(g.data.warnings.join(" ")).toMatch(/ESTIMATIVA/);
      if (etapa === "calendario") expect(g.data.videos).toHaveLength(9);
    }
    const got = await call(canal.GET, { path: "/x", cookie, params: { id: ch._id } });
    const c = got.data.channel;
    expect(c).toMatchObject({ name: "Assento 14C", tone: ["curioso", "calmo", "preciso"] });
    expect(c.keywords).toHaveLength(5);
    expect(c.series.formula).toMatch(/caso que mudou tudo/);
    expect(c.progress.done).toBeGreaterThanOrEqual(9);
    expect(got.data.videos[0]).toMatchObject({ day: 1, role: "base", status: "ideia" });
    // o calendário usou a série e as palavras-chave da ficha
    expect(calls.at(-1)).toContain("caso que mudou tudo");
  });
  it("vídeo: títulos → gancho → roteiro → thumbnail, cada um com a etapa anterior no contexto", async () => {
    const list = await call(videos.GET, { path: `/api/youtube/videos?canal=${ch._id}`, cookie });
    const v = list.data.videos[0];
    let last: any;
    for (const etapa of ["titulos", "gancho", "roteiro", "thumbnail"]) {
      const g = await call(videoGerar.POST, { method: "POST", path: "/x", cookie, params: { id: v._id }, body: { etapa } });
      expect(g.status, `${etapa} ${g.text}`).toBe(200);
      last = g.data.video;
      expect(last.status).toBe(etapa);
    }
    const bodies = calls.map((b) => JSON.parse(b).messages[0].content as string);
    expect(bodies.every((b) => b.startsWith("FICHA DO CANAL"))).toBe(true);
    expect(bodies[1]).toContain("Thumbnail combinada na etapa de títulos");
    expect(bodies[2]).toContain("GANCHO (Fase 1)");
    expect(bodies[2]).toContain("O jato mais moderno do mundo caiu por causa de um canto");
    expect(last.chosenTitle).toBe("O jato mais moderno do mundo caiu por causa de um canto");
    expect(last.steps.roteiro.promptVersion).toBe(PROMPTS_VERSION);
    expect(await AiUsage.countDocuments({ organization: org._id, what: /^YouTube/ })).toBeGreaterThan(8);
  });
  it("edição à mão guarda a versão anterior; Pronto só com o checklist inteiro", async () => {
    const v = (await YtVideo.findOne({ organization: org._id, status: "thumbnail" }).lean()) as any;
    const id = String(v._id);
    const e = await call(video.PUT, { method: "PUT", path: "/x", cookie, params: { id }, body: { steps: { roteiro: "[Fase 1 · Gancho]\nmeu texto" } } });
    expect(e.data.steps.roteiro.source).toBe("manual");
    expect(e.data.steps.roteiro.versions).toHaveLength(1);
    const no = await call(video.PUT, { method: "PUT", path: "/x", cookie, params: { id }, body: { status: "pronto" } });
    expect(no.status).toBe(409);
    expect(no.data.error).toMatch(/Falta/);
    const half = Object.fromEntries(CHECKLIST.map((i, n) => [i.key, n < 7]));
    expect((await call(video.PUT, { method: "PUT", path: "/x", cookie, params: { id }, body: { checklist: half, status: "pronto" } })).status).toBe(409);
    const all = Object.fromEntries(CHECKLIST.map((i) => [i.key, true]));
    const ok = await call(video.PUT, { method: "PUT", path: "/x", cookie, params: { id }, body: { checklist: all, status: "pronto" } });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.data.status).toBe("pronto");
    // desmarcar um item tira de Pronto
    const back = await call(video.PUT, { method: "PUT", path: "/x", cookie, params: { id }, body: { checklist: { zero_comprado: false } } });
    expect(back.data.status).toBe("checklist");
  });
  it("gerar o calendário de novo não apaga vídeo já trabalhado", async () => {
    const before = await YtVideo.countDocuments({ organization: org._id, channel: ch._id, status: { $ne: "ideia" } });
    const g = await call(canalGerar.POST, { method: "POST", path: "/x", cookie, params: { id: ch._id }, body: { etapa: "calendario" } });
    expect(g.status).toBe(200);
    expect(await YtVideo.countDocuments({ organization: org._id, channel: ch._id, status: { $ne: "ideia" } })).toBe(before);
    expect(await YtVideo.countDocuments({ organization: org._id, channel: ch._id })).toBe(9 + before);
  });
  it("vídeo à mão, apagar vídeo e apagar canal (só o dono)", async () => {
    const n = await call(videos.POST, { method: "POST", path: "/x", cookie, body: { channel: ch._id, workingTitle: "Ideia solta", day: 10 } });
    expect(n.status).toBe(201);
    expect(n.data.week).toBe(2);
    expect((await call(video.DELETE, { method: "DELETE", path: "/x", cookie, params: { id: n.data._id } })).status).toBe(200);
    const member = await makeUser(org._id, "member", "membro@canal.test");
    expect((await call(canal.DELETE, { method: "DELETE", path: "/x", cookie: cookieFor(member), params: { id: ch._id } })).status).toBe(403);
    expect((await call(canal.DELETE, { method: "DELETE", path: "/x", cookie, params: { id: ch._id } })).status).toBe(200);
    expect(await YtVideo.countDocuments({ organization: org._id, channel: ch._id })).toBe(0);
    expect(await YtChannel.countDocuments({ organization: org._id })).toBe(0);
  });
});
