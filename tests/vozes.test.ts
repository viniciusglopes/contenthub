/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { encrypt } from "@/lib/crypto";
import { SEED_TEMPLATES, TemplateInvalid, defaultSettings, langOf, validateSettings } from "@/lib/studio/cenas-spec";
import { SERVICES } from "@/lib/studio/catalog";
import { runChain } from "@/lib/studio/chain";
import { azureQuota, ttsQuota } from "@/lib/studio/cost";
import { drain, setAutoKick } from "@/lib/studio/jobs";
import { VOICE, azureSsml, googleTtsBody, setStudioFetch, testKey } from "@/lib/studio/providers";
import { CLOUD_VOICES, edgeFallback, previewText, quotaState, slugOf, voiceBySlug } from "@/lib/studio/vozes";
import AiUsage from "@/models/AiUsage";
import ApiCredential from "@/models/ApiCredential";
import MediaAsset from "@/models/MediaAsset";
import { HouseCredential } from "@/models/Platform";
import Post from "@/models/Post";
import Project from "@/models/Project";
import StudioJob from "@/models/StudioJob";
import VideoTemplate from "@/models/VideoTemplate";
import * as vozes from "@/app/api/estudio/vozes/route";
import * as previa from "@/app/api/estudio/vozes/previa/[slug]/route";
import * as usar from "@/app/api/estudio/vozes/usar/route";
import * as chaves from "@/app/api/estudio/chaves/route";
import * as kitRoute from "@/app/api/estudio/kit/route";
import * as trabalhos from "@/app/api/estudio/trabalhos/route";
import * as adminEstudio from "@/app/api/admin/estudio/route";
import { call, cookieFor, makeOrg, makeUser, setTestEnv } from "./helpers";
import { PALETTE } from "./studio-fake";

// VOZES DA NUVEM (Azure e Google): catálogo e prévias, padrão de vídeo com voz do Azure, chave por organização,
// cota grátis (80% / 100%), "usar no canal" e o vídeo com cenas narrado pelo Azure (motor de
// verdade; a voz é simulada por STUDIO_TTS_FAKE, sem rede) com edge-tts de reserva.

let mongo: MongoMemoryServer;
let mediaDir = "";
let A: any, B: any;
const KEY = "azure-chave-de-teste-0000000000000000";
const req = (mod: any, method: string, p: string, cookie: string, body?: unknown, params?: Record<string, string>) => call(mod[method], { method, path: p, cookie, body, params });

async function side(tag: string) {
  const org = await makeOrg(`Cliente ${tag}`, `cliente-${tag}`);
  const owner = await makeUser(org._id, "owner", `dona@${tag}.test`);
  const project = await Project.create({ organization: org._id, name: `Projeto ${tag}`, slug: "projeto" });
  return { org, owner, project, cookie: cookieFor(owner), pid: String(project._id) };
}
const SCRIPT = {
  cenas: [
    { titulo: "Você não está *cansado.*", narracao: "Você não está cansado." },
    { kicker: "1", titulo: "Rotina *simples*", narracao: "Comece com uma rotina simples." },
    { titulo: "Comenta *EU*", narracao: "Se isso é você, comenta EU." },
  ],
  legenda: "Rotina simples vence motivação. Comece hoje com um passo pequeno e repita amanhã, sem esperar vontade.",
  hashtags: ["#rotina", "#disciplina", "#habitos"],
};

beforeAll(async () => {
  setTestEnv();
  process.env.STUDIO_TTS_FAKE = "1";
  mediaDir = mkdtempSync(path.join(os.tmpdir(), "contenthub-vozes-"));
  process.env.MEDIA_DIR = mediaDir;
  setAutoKick(false);
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("vozes"));
  A = await side("alfa");
  B = await side("beta");
  expect((await req(kitRoute, "PUT", "/api/estudio/kit", A.cookie, { project: A.pid, name: "Hora de Mudar o Jogo", handle: "@horademudarojogo", palette: PALETTE, fontPair: "impacto" })).status).toBe(200);
  // uma cena vertical de verdade na biblioteca da ALFA
  const dir = path.join(mediaDir, String(A.org._id));
  mkdirSync(dir, { recursive: true });
  const file = `${"a1".repeat(24)}.mp4`;
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:duration=8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", path.join(dir, file)]);
  await MediaAsset.create({ organization: A.org._id, kind: "cena", keep: true, file, mime: "video/mp4", bytes: statSync(path.join(dir, file)).size, width: 1080, height: 1920, durationMs: 8000, scene: { category: "cidade", tags: [], title: "Cidade teste", license: "proprio", licenseLabel: "Gravação própria", sourceUrl: "", author: "Teste", provider: "proprio", active: true } });
}, 120_000);
afterAll(async () => {
  setStudioFetch(null);
  delete process.env.STUDIO_TTS_FAKE;
  await mongoose.disconnect();
  await mongo.stop();
  delete process.env.MEDIA_DIR;
  rmSync(mediaDir, { recursive: true, force: true });
});

describe("catálogo e prévias", () => {
  it("vozes pt-BR e espanhol dos dois provedores, masculinas e femininas, e prévia gerada para TODAS (arquivo no repositório)", () => {
    for (const [prov, loc] of [["azure", "pt-BR"], ["azure", "es-MX"], ["azure", "es-US"], ["azure", "es-ES"], ["google", "pt-BR"], ["google", "es-US"], ["google", "es-ES"]]) {
      const list = CLOUD_VOICES.filter((v) => v.provider === prov && v.locale === loc);
      expect(list.some((v) => v.gender === "M") && list.some((v) => v.gender === "F"), `${prov} ${loc}`).toBe(true);
    }
    expect(CLOUD_VOICES.filter((v) => v.provider === "azure" && v.locale === "pt-BR").length).toBeGreaterThanOrEqual(40);
    expect(CLOUD_VOICES.filter((v) => v.provider === "google" && v.locale === "pt-BR").length).toBeGreaterThanOrEqual(40);
    expect(new Set(CLOUD_VOICES.map((v) => v.kind))).toEqual(new Set(["padrao", "hd", "nova"]));
    const dir = path.join(process.env.ESTUDIO_DIR || path.join(process.cwd(), "estudio"), "vozes");
    const missing = CLOUD_VOICES.filter((v) => !existsSync(path.join(dir, `${slugOf(v.provider, v.id)}.mp3`)));
    expect(missing.map((v) => v.id)).toEqual([]);
    expect(voiceBySlug(slugOf("azure", "pt-BR-Pedro:MAI-Voice-2.1"))?.id).toBe("pt-BR-Pedro:MAI-Voice-2.1");
    expect(voiceBySlug(slugOf("google", "pt-BR-Chirp3-HD-Charon"))).toMatchObject({ provider: "google", name: "Charon", kind: "hd", gender: "M" });
    expect(previewText("es-MX")).toMatch(/^¡Hola!/);
    expect(previewText("pt-BR")).toMatch(/^Olá!/);
  });

  it("reserva no edge-tts: a mesma voz se existir lá, senão a do idioma e gênero", () => {
    expect(edgeFallback("azure", "pt-BR-FranciscaNeural")).toBe("pt-BR-FranciscaNeural");
    expect(edgeFallback("azure", "pt-BR-DonatoNeural")).toBe("pt-BR-AntonioNeural");
    expect(edgeFallback("azure", "pt-BR-Luana:MAI-Voice-2.1")).toBe("pt-BR-FranciscaNeural");
    expect(edgeFallback("azure", "es-MX-Valeria:MAI-Voice-2")).toBe("es-MX-DaliaNeural");
    expect(edgeFallback("azure", "es-ES-TeoNeural")).toBe("es-ES-AlvaroNeural");
    expect(edgeFallback("google", "pt-BR-Chirp3-HD-Kore")).toBe("pt-BR-FranciscaNeural");
    expect(edgeFallback("google", "es-US-Neural2-B")).toBe("es-US-AlonsoNeural");
  });

  it("prévia servida do arquivo, sem chamar o Azure; nome fora do catálogo = 404", async () => {
    let calls = 0;
    setStudioFetch(async () => { calls++; return new Response("x", { status: 500 }); });
    for (const [p, id] of [["azure", "pt-BR-Caio:MAI-Voice-2.1"], ["google", "pt-BR-Chirp3-HD-Kore"]] as const)
      expect((await call(previa.GET, { method: "GET", path: "/x", cookie: A.cookie, params: { slug: slugOf(p, id) } })).status).toBe(200);
    expect(calls).toBe(0);
    for (const slug of ["../../package", "azure-pt-BR-Inexistente", "pt-BR-FranciscaNeural", "google-pt-BR-Chirp3-HD-Nada"]) expect((await call(previa.GET, { method: "GET", path: "/x", cookie: A.cookie, params: { slug } })).status).toBe(404);
    expect((await call(previa.GET, { method: "GET", path: "/x", params: { slug: slugOf("azure", "pt-BR-FranciscaNeural") } })).status).toBe(401);
    setStudioFetch(null);
  });
});

describe("padrão de vídeo com voz do Azure", () => {
  it("aceita voz do Azure com estilo; recusa estilo que a voz não tem; edge-tts segue igual", () => {
    const base = SEED_TEMPLATES[0].settings;
    const s = validateSettings({ voice: { name: "pt-BR-Pedro:MAI-Voice-2.1", provider: "azure", style: "softvoice", rate: -8, pitch: -2 } }, base);
    expect(s.voice).toEqual({ name: "pt-BR-Pedro:MAI-Voice-2.1", provider: "azure", style: "softvoice", rate: -8, pitch: -2 });
    // ajuste só de velocidade mantém voz, provedor e estilo
    expect(validateSettings({ voice: { rate: 4 } }, s).voice).toEqual({ ...s.voice, rate: 4 });
    // voltar para uma voz grátis tira o provedor e o estilo
    expect(validateSettings({ voice: { name: "pt-BR-AntonioNeural" } }, s).voice).toEqual({ name: "pt-BR-AntonioNeural", rate: -8, pitch: -2 });
    expect(() => validateSettings({ voice: { name: "pt-BR-DonatoNeural", provider: "azure", style: "softvoice" } }, base)).toThrow(TemplateInvalid);
    expect(() => validateSettings({ voice: { name: "pt-BR-Nada:MAI", provider: "azure" } }, base)).toThrow(TemplateInvalid);
    // voz que só existe no Azure é reconhecida mesmo sem dizer o provedor
    expect(validateSettings({ voice: { name: "pt-BR-DonatoNeural" } }, base).voice.provider).toBe("azure");
    expect(langOf(validateSettings({ voice: { name: "es-MX-Valeria:MAI-Voice-2", provider: "azure" } }, defaultSettings()))).toBe("es-MX");
    // Google: voz reconhecida pelo provedor; sem estilo
    const g = validateSettings({ voice: { name: "es-US-Chirp3-HD-Charon", provider: "google", rate: 5 } }, base);
    expect(g.voice).toEqual({ name: "es-US-Chirp3-HD-Charon", provider: "google", rate: 5, pitch: -6 });
    expect(langOf(g)).toBe("es-US");
    expect(() => validateSettings({ voice: { name: "pt-BR-DonatoNeural", provider: "google" } }, base)).toThrow(TemplateInvalid);
    expect(() => validateSettings({ voice: { name: "pt-BR-Neural2-B", provider: "google", style: "softvoice" } }, base)).toThrow(TemplateInvalid);
  });

  it("Google: texto puro; Chirp HD só com velocidade, as outras com tom em semitons", () => {
    expect(googleTtsBody({ voice: "pt-BR-Chirp3-HD-Charon", text: "Oi <b>", rate: -10, pitch: -8 })).toEqual({ input: { text: "Oi <b>" }, voice: { languageCode: "pt-BR", name: "pt-BR-Chirp3-HD-Charon" }, audioConfig: { audioEncoding: "MP3", sampleRateHertz: 24000, speakingRate: 0.9 } });
    expect(googleTtsBody({ voice: "pt-BR-Neural2-B", text: "Oi", rate: 0, pitch: -8 }).audioConfig).toEqual({ audioEncoding: "MP3", sampleRateHertz: 24000, pitch: -1 });
    expect(() => googleTtsBody({ voice: "pt-BR/../x", text: "Oi" })).toThrow();
  });

  it("SSML: escapa o texto e aplica velocidade, tom e estilo", () => {
    const x = azureSsml({ voice: "pt-BR-Pedro:MAI-Voice-2.1", text: `A & B <script>"'`, rate: -4, pitch: 2, style: "softvoice" });
    expect(x).toContain(`<voice name="pt-BR-Pedro:MAI-Voice-2.1"><mstts:express-as style="softvoice"><prosody rate="-4%" pitch="+2Hz">A &amp; B &lt;script&gt;&quot;&apos;</prosody></mstts:express-as></voice>`);
    expect(x).toContain(`xml:lang="pt-BR"`);
    expect(() => azureSsml({ voice: `pt-BR-X"><x`, text: "oi" })).toThrow();
  });

  it("usar no canal: grava no padrão principal, cria um se não houver, e não toca projeto de outra conta", async () => {
    const r = await req(usar, "POST", "/x", A.cookie, { project: A.pid, voice: { name: "pt-BR-DonatoNeural", provider: "azure", rate: -5, pitch: -3 } });
    expect([r.status, r.data.created, r.data.template.name, r.data.template.isDefault]).toEqual([200, true, "Padrão do canal", true]);
    expect(r.data.template.settings.voice).toEqual({ name: "pt-BR-DonatoNeural", provider: "azure", rate: -5, pitch: -3 });
    const r2 = await req(usar, "POST", "/x", A.cookie, { project: A.pid, voice: { name: "pt-BR-Rafael:MAI-Voice-2.1", provider: "azure", rate: 0, pitch: 0, style: "softvoice" } });
    expect([r2.status, r2.data.created, r2.data.template._id]).toEqual([200, false, r.data.template._id]);
    expect(await VideoTemplate.countDocuments({ organization: A.org._id })).toBe(1);
    const bad = await req(usar, "POST", "/x", A.cookie, { project: A.pid, voice: { name: "pt-BR-DonatoNeural", provider: "azure", style: "softvoice" } });
    expect(bad.status).toBe(400);
    expect((await req(usar, "POST", "/x", A.cookie, { project: B.pid, voice: { name: "pt-BR-DonatoNeural", provider: "azure" } })).status).toBe(404);
    expect(await VideoTemplate.countDocuments({ organization: B.org._id })).toBe(0);
  });
});

describe("chave, teste e cota do Azure", () => {
  it("chave por organização: região obrigatória, testar lista as vozes; a chave nunca volta", async () => {
    expect(SERVICES.azure.purposes.voz?.[0].price.kchars).toBe(0);
    const noRegion = await req(chaves, "PUT", "/api/estudio/chaves", A.cookie, { service: "azure", apiKey: KEY, purposes: ["voz"] });
    expect([noRegion.status, noRegion.data.field]).toEqual([400, "region"]);
    const saved = await req(chaves, "PUT", "/api/estudio/chaves", A.cookie, { service: "azure", apiKey: KEY, purposes: ["voz"], extra: { region: "eastus", monthlyChars: "1000" } });
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.data)).not.toContain(KEY);
    const seen: any[] = [];
    setStudioFetch(async (url, init) => {
      seen.push({ url, key: (init?.headers as any)?.["Ocp-Apim-Subscription-Key"] });
      return new Response(JSON.stringify([{ Locale: "pt-BR" }, { Locale: "es-MX" }, { Locale: "en-US" }]), { status: 200 });
    });
    const t = await testKey({ service: "azure", apiKey: KEY, model: "", extra: { region: "eastus" } });
    expect(t).toEqual({ ok: true, message: expect.stringMatching(/2 vozes.*eastus/) });
    expect(seen[0]).toEqual({ url: "https://eastus.tts.speech.microsoft.com/cognitiveservices/voices/list", key: KEY });
    setStudioFetch(null);
  });

  it("Google: chave por organização, testar lista as vozes; adaptador manda a chave só no cabeçalho", async () => {
    const GK = "AIza-google-chave-de-teste-000000000000";
    const saved = await req(chaves, "PUT", "/api/estudio/chaves", A.cookie, { service: "googletts", apiKey: GK, purposes: ["voz"], extra: { voice: "pt-BR-Chirp3-HD-Kore" } });
    expect(saved.status).toBe(200);
    expect(JSON.stringify(saved.data)).not.toContain(GK);
    const seen: any[] = [];
    setStudioFetch(async (url, init) => {
      seen.push({ url, key: (init?.headers as any)?.["X-Goog-Api-Key"], body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response(JSON.stringify(/voices/.test(url) ? { voices: [{ name: "a" }, { name: "b" }] } : { audioContent: Buffer.alloc(3000, 2).toString("base64") }), { status: 200 });
    });
    expect(await testKey({ service: "googletts", apiKey: GK, model: "" })).toEqual({ ok: true, message: "Chave aceita (2 vozes em português do Brasil)." });
    const r = await VOICE.googletts({ service: "googletts", apiKey: GK, model: "google-cloud-tts", extra: { voice: "pt-BR-Chirp3-HD-Kore" } }, "Olá");
    expect([r.ext, r.audio.length]).toEqual(["mp3", 3000]);
    expect(seen[0]).toMatchObject({ url: "https://texttospeech.googleapis.com/v1/voices?languageCode=pt-BR", key: GK });
    expect(seen[1]).toMatchObject({ url: "https://texttospeech.googleapis.com/v1/text:synthesize", key: GK, body: { input: { text: "Olá" }, voice: { name: "pt-BR-Chirp3-HD-Kore" } } });
    expect(seen.map((x) => x.url).join()).not.toContain(GK);
    setStudioFetch(null);
  });

  it("adaptador de voz (Reel simples): SSML no corpo, chave só no cabeçalho", async () => {
    let got: any = null;
    setStudioFetch(async (url, init) => { got = { url, headers: init?.headers, body: String(init?.body) }; return new Response(Buffer.alloc(4000, 1), { status: 200 }); });
    const r = await VOICE.azure({ service: "azure", apiKey: KEY, model: "azure-neural", extra: { region: "eastus", voice: "pt-BR-Thalita:DragonHDLatestNeural" } }, "Olá & tchau");
    expect(r.ext).toBe("mp3");
    expect(got.url).toBe("https://eastus.tts.speech.microsoft.com/cognitiveservices/v1");
    expect(got.headers["X-Microsoft-OutputFormat"]).toBe("audio-24khz-48kbitrate-mono-mp3");
    expect(got.body).toContain(`<voice name="pt-BR-Thalita:DragonHDLatestNeural">Olá &amp; tchau</voice>`);
    expect(got.url + got.body).not.toContain(KEY);
    setStudioFetch(null);
  });

  it("cota: própria conta por organização; da casa soma todas; 80% avisa e 100% pula o Azure", async () => {
    expect(quotaState(399_999, 500_000).level).toBe("ok");
    expect(quotaState(400_000, 500_000).level).toBe("alerta");
    expect(quotaState(500_000, 500_000).level).toBe("esgotada");
    expect(quotaState(10, 0).limit).toBe(500_000);
    const at = new Date();
    await AiUsage.create({ organization: A.org._id, at, purpose: "voz", service: "azure", units: 850, unit: "caracteres", costUsd: 0, house: false });
    await AiUsage.create({ organization: B.org._id, at, purpose: "voz", service: "azure", units: 999, unit: "caracteres", costUsd: 0, house: false });
    expect(await azureQuota(A.org._id, false, "1000")).toMatchObject({ used: 850, level: "alerta" });
    await AiUsage.create({ organization: A.org._id, at, purpose: "voz", service: "azure", units: 300, unit: "caracteres", costUsd: 0, house: true });
    await AiUsage.create({ organization: B.org._id, at, purpose: "voz", service: "azure", units: 450, unit: "caracteres", costUsd: 0, house: true });
    expect((await azureQuota(A.org._id, true)).used).toBe(750);
    // uso contado POR PROVEDOR: o Google tem a própria cota (padrão 1 milhão)
    await AiUsage.create({ organization: A.org._id, at, purpose: "voz", service: "googletts", units: 5000, unit: "caracteres", costUsd: 0, house: false });
    expect(await ttsQuota(A.org._id, "googletts", false)).toMatchObject({ used: 5000, limit: 1_000_000, level: "ok" });
    expect((await azureQuota(A.org._id, false, "1000")).used).toBe(850);
    const st = await req(vozes, "GET", "/api/estudio/vozes", A.cookie);
    const az = st.data.providers.find((p: any) => p.provider === "azure");
    const gg = st.data.providers.find((p: any) => p.provider === "google");
    expect(az).toMatchObject({ configured: true, house: false, region: "eastus", quota: { used: 850, limit: 1000, level: "alerta" } });
    expect(az.quotaText).toMatch(/^Azure: 85% da cota/);
    expect(gg).toMatchObject({ configured: true, quota: { used: 5000, level: "ok" } });
    // passa de 100%: a cadeia de voz nem chama o Azure
    await AiUsage.create({ organization: A.org._id, at, purpose: "voz", service: "azure", units: 200, unit: "caracteres", costUsd: 0, house: false });
    let calls = 0;
    const used: string[] = [];
    await runChain({ org: A.org._id, purpose: "voz", units: () => ({}), what: "teste" }, async (k) => { calls++; used.push(k.service); return 1; });
    expect(used).toEqual(["googletts"]); // Azure pulado sem chamada; o Google respondeu
    expect(calls).toBe(1);
    await AiUsage.deleteMany({ service: { $in: ["azure", "googletts"] } }).setOptions({ crossOrg: true } as any);
    await ApiCredential.deleteOne({ organization: A.org._id, service: "googletts" });
  });
});

describe("vídeo com cenas narrado pelo Azure (motor de verdade, voz simulada)", () => {
  async function run(fakeMode: string) {
    process.env.STUDIO_TTS_FAKE = fakeMode;
    try {
      const created = await req(trabalhos, "POST", "/api/estudio/trabalhos", A.cookie, { project: A.pid, kind: "reel_cenas", script: SCRIPT });
      expect(created.status, created.data.error).toBe(201);
      await drain({ wait: true });
      const job: any = await StudioJob.findOne({ organization: A.org._id, _id: created.data._id }).lean();
      expect([job.status, job.error]).toEqual(["done", ""]);
      const post: any = await Post.findOne({ organization: A.org._id, _id: job.post }).lean();
      return { job, post };
    } finally {
      process.env.STUDIO_TTS_FAKE = "1";
    }
  }

  it("padrão com voz do Azure: narra pelo Azure e registra os caracteres no uso (custo zero)", async () => {
    const { job, post } = await run("1");
    expect(job.state.voz).toMatchObject({ provedor: "azure", voice: "pt-BR-Rafael:MAI-Voice-2.1" });
    expect(post.productionNotes).toMatch(/Rafael \(MAI-Voice 2.1\), Azure/);
    expect(post.productionNotes).toMatch(/Narração: Azure Speech/);
    const u: any[] = await AiUsage.find({ organization: A.org._id, service: "azure" }).lean();
    const chars = SCRIPT.cenas.reduce((n, c) => n + c.narracao.length, 0);
    expect(u.map((x) => [x.units, x.unit, x.costUsd, x.ok, x.house])).toEqual([[chars, "caracteres", 0, true, false]]);
  }, 240_000);

  it("Azure recusando: o vídeo sai inteiro no edge-tts com a voz parecida e a nota explica", async () => {
    const { job, post } = await run("nuvem_falha");
    expect(job.state.voz).toMatchObject({ provedor: "edge", voice: "pt-BR-AntonioNeural", aviso: "o Azure não respondeu" });
    expect(post.productionNotes).toMatch(/edge-tts\), porque o Azure não respondeu/);
    const fails: any[] = await AiUsage.find({ organization: A.org._id, service: "azure", ok: false }).lean();
    expect(fails.length).toBe(1);
  }, 240_000);

  it("sem chave do Azure: segue no edge-tts com a voz parecida", async () => {
    await ApiCredential.deleteOne({ organization: A.org._id, service: "azure" });
    expect(await HouseCredential.countDocuments({ service: "azure" })).toBe(0);
    const { job, post } = await run("1");
    expect(job.state.voz).toMatchObject({ provedor: "edge", voice: "pt-BR-AntonioNeural", aviso: expect.stringMatching(/nenhuma chave do Azure/) });
    expect(post.productionNotes).toMatch(/porque nenhuma chave do Azure/);
  }, 240_000);

  it("padrão com voz do Google: narra pelo Google e conta os caracteres no serviço do Google", async () => {
    await ApiCredential.create({ organization: A.org._id, service: "googletts", label: "Google", credentials: { apiKey: encrypt("AIza-google-chave-de-teste-000000000000") }, purposes: ["voz"] });
    const u = await req(usar, "POST", "/x", A.cookie, { project: A.pid, voice: { name: "pt-BR-Chirp3-HD-Charon", provider: "google", rate: -4 } });
    expect(u.data.template.settings.voice).toMatchObject({ name: "pt-BR-Chirp3-HD-Charon", provider: "google" });
    const { job, post } = await run("1");
    expect(job.state.voz).toMatchObject({ provedor: "google", voice: "pt-BR-Chirp3-HD-Charon" });
    expect(post.productionNotes).toMatch(/Charon \(Chirp 3 HD\), Google/);
    expect(post.productionNotes).toMatch(/Narração: Google Cloud Text-to-Speech/);
    const rows: any[] = await AiUsage.find({ organization: A.org._id, service: "googletts" }).lean();
    expect(rows.map((x) => [x.unit, x.costUsd, x.ok])).toEqual([["caracteres", 0, true]]);
    await ApiCredential.deleteOne({ organization: A.org._id, service: "googletts" });
    await req(usar, "POST", "/x", A.cookie, { project: A.pid, voice: { name: "pt-BR-Rafael:MAI-Voice-2.1", provider: "azure", style: "softvoice" } });
  }, 240_000);

  it("chave da casa de voz: só para a conta que o administrador liberou, com limite por conta", async () => {
    await HouseCredential.create({ service: "azure", credentials: { apiKey: encrypt(KEY), region: "eastus" }, purposes: ["voz"], active: true });
    // sem liberação: a ALFA (sem chave própria) não enxerga nem usa a chave da casa
    let st = await req(vozes, "GET", "/api/estudio/vozes", A.cookie);
    expect(st.data.providers.find((p: any) => p.provider === "azure")).toMatchObject({ configured: false });
    expect((await req(chaves, "GET", "/api/estudio/chaves", A.cookie)).data.house.voz).not.toContain("azure");
    let { job } = await run("1");
    expect(job.state.voz).toMatchObject({ provedor: "edge", aviso: expect.stringMatching(/nenhuma chave do Azure/) });
    // o administrador libera a voz da casa só para a ALFA, com limite de 2.000 caracteres no mês
    const adminOrg = await makeOrg("Plataforma", "plataforma");
    const admin = await makeUser(adminOrg._id, "platform_admin", "admin@plataforma.test");
    const lib = await req(adminEstudio, "PUT", "/api/admin/estudio", cookieFor(admin), { acao: "cliente", organization: String(A.org._id), houseVoice: true, voiceCharsCap: 2000 });
    expect(lib.status).toBe(200);
    expect(lib.data.organizations.find((o: any) => o._id === String(A.org._id))).toMatchObject({ houseVoice: true, voiceCharsCap: 2000 });
    expect(lib.data.organizations.find((o: any) => o._id === String(B.org._id))).toMatchObject({ houseVoice: false, voiceCharsCap: null });
    // dono de cliente não libera para si
    expect((await req(adminEstudio, "PUT", "/api/admin/estudio", A.cookie, { acao: "cliente", organization: String(A.org._id), houseVoice: true })).status).toBe(404);
    ({ job } = await run("1"));
    expect(job.state.voz.provedor).toBe("azure");
    st = await req(vozes, "GET", "/api/estudio/vozes", A.cookie);
    expect(st.data.providers.find((p: any) => p.provider === "azure")).toMatchObject({ configured: true, house: true, quota: { limit: 2000, scope: "conta" } });
    // a BETA continua sem a chave da casa
    st = await req(vozes, "GET", "/api/estudio/vozes", B.cookie);
    expect(st.data.providers.find((p: any) => p.provider === "azure")).toMatchObject({ configured: false });
    // a BETA gasta a cota da casa? não: nada dela; e a ALFA estourando o limite DELA cai no edge-tts
    expect((await azureQuota(A.org._id, true)).used).toBeGreaterThan(0);
    await AiUsage.create({ organization: A.org._id, at: new Date(), purpose: "voz", service: "azure", units: 5000, unit: "caracteres", costUsd: 0, house: true });
    ({ job } = await run("1"));
    expect(job.state.voz).toMatchObject({ provedor: "edge", aviso: "cota grátis do Azure no mês esgotada" });
  }, 600_000);

  it("isolamento: a chave de voz de uma conta nunca narra o vídeo de outra", async () => {
    await HouseCredential.deleteMany({});
    await ApiCredential.create({ organization: B.org._id, service: "azure", label: "Azure Beta", credentials: { apiKey: encrypt("chave-da-beta-0000000000000000"), region: "brazilsouth" }, purposes: ["voz"] });
    await ApiCredential.create({ organization: B.org._id, service: "googletts", label: "Google Beta", credentials: { apiKey: encrypt("chave-google-da-beta-000000000000") }, purposes: ["voz"] });
    const st = await req(vozes, "GET", "/api/estudio/vozes", A.cookie);
    expect(st.data.providers.map((p: any) => p.configured)).toEqual([false, false]);
    const { job } = await run("1");
    expect(job.state.voz.provedor).toBe("edge");
    const stB = await req(vozes, "GET", "/api/estudio/vozes", B.cookie);
    expect(stB.data.providers.map((p: any) => [p.configured, p.house, p.region])).toEqual([[true, false, "brazilsouth"], [true, false, ""]]);
    expect(JSON.stringify(stB.data)).not.toMatch(/chave-da-beta|chave-google-da-beta/);
  }, 240_000);
});
