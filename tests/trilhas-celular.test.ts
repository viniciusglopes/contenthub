/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { DUCK_DEFAULT, SEED_TEMPLATES, TemplateInvalid, defaultSettings, storedSettings, validateSettings } from "@/lib/studio/cenas-spec";
import { TRACKS, TRACK_STYLES, pickTrack, trackOf, underVoiceDb } from "@/lib/studio/trilhas";
import { planMusic, trackFile } from "@/lib/studio/trilhas-server";
import { drain, setAutoKick } from "@/lib/studio/jobs";
import { setStudioFetch } from "@/lib/studio/providers";
import { runDue } from "@/lib/instagram/scheduler";
import { captionScore, matchMobilePosts, pendingNotifications } from "@/lib/mobile";
import { InstagramMedia } from "@/models/InstagramMedia";
import MediaAsset from "@/models/MediaAsset";
import Organization from "@/models/Organization";
import Post from "@/models/Post";
import Project from "@/models/Project";
import StudioJob from "@/models/StudioJob";
import * as trabalhos from "@/app/api/estudio/trabalhos/route";
import * as kitRoute from "@/app/api/estudio/kit/route";
import * as cenasRoute from "@/app/api/estudio/cenas/route";
import * as trilhas from "@/app/api/estudio/trilhas/route";
import * as trilha from "@/app/api/estudio/trilhas/[id]/route";
import * as celular from "@/app/api/posts/[id]/celular/route";
import * as workflow from "@/app/api/posts/[id]/workflow/route";
import * as postRoute from "@/app/api/posts/[id]/route";
import * as postsRoute from "@/app/api/posts/route";
import * as publishRoute from "@/app/api/instagram/publish/route";
import { NextRequest } from "next/server";
import { call, cookieFor, makeOrg, makeUser, setTestEnv } from "./helpers";
import { PALETTE, studioFake } from "./studio-fake";

// TRILHAS PRÓPRIAS + POSTAR PELO CELULAR.
// - biblioteca: 24 faixas (6 estilos x 4), arquivos íntegros, loudness medida de novo aqui;
// - padrão: trilha por estilo, faixa, do cliente, sem trilha, pad antigo (padrão guardado antes
//   continua com o pad);
// - MOTOR DE VERDADE (estudio/cenas.py + ffmpeg, voz simulada): ducking medido sob a fala e nas
//   pausas, versão "só voz" com o mesmo vídeo;
// - modo celular: vídeo só com voz, o agendador NÃO publica (nem com a publicação ligada), no horário
//   vira "pronto para postar pelo celular", qualquer pessoa marca como publicado, a sincronização casa.

const fake = studioFake();
let mongo: MongoMemoryServer;
let mediaDir = "";
let clipsDir = "";
let A: any, B: any;
const ff = (args: string[]) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
const req = (mod: any, method: string, p: string, cookie: string, body?: unknown, params?: Record<string, string>) => call(mod[method], { method, path: p, cookie, body, params });

/** loudness integrada e pico real (ffmpeg ebur128) de um arquivo */
function loudness(file: string): { I: number; TP: number } {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
  const txt = r.stderr.split("Summary:").pop() || "";
  return { I: Number(/I:\s+(-?[\d.]+) LUFS/.exec(txt)?.[1]), TP: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(txt)?.[1]) };
}

async function side(tag: string) {
  const org = await makeOrg(`Cliente ${tag}`, `cliente-${tag}`);
  const owner = await makeUser(org._id, "owner", `dona@${tag}.test`);
  const member = await makeUser(org._id, "member", `equipe@${tag}.test`, { name: `Equipe ${tag}` });
  const project = await Project.create({ organization: org._id, name: `Projeto ${tag}`, slug: "projeto" });
  return { org, owner, member, project, cookie: cookieFor(owner), memberCookie: cookieFor(member), pid: String(project._id) };
}

const SCRIPT = {
  cenas: [
    { titulo: "Você não está *cansado.*", narracao: "Você não está cansado." },
    { kicker: "1", titulo: "Vida que *não te representa*", narracao: "Você está entediado de uma vida que não te representa." },
    { titulo: "Se isso é você, comenta *EU*", narracao: "Se isso é você, comenta EU." },
  ],
  legenda: "Cansaço passa com descanso. O tédio de uma vida sem propósito só passa com mudança. Comece com uma decisão pequena hoje.",
  hashtags: ["#mudanca", "#disciplina", "#motivacao"],
};

beforeAll(async () => {
  setTestEnv();
  process.env.STUDIO_TTS_FAKE = "1";
  delete process.env.IG_PUBLISH_ENABLED;
  mediaDir = mkdtempSync(path.join(os.tmpdir(), "contenthub-trilhas-"));
  clipsDir = mkdtempSync(path.join(os.tmpdir(), "contenthub-trilhas-clipes-"));
  process.env.MEDIA_DIR = mediaDir;
  setStudioFetch(fake.fetch);
  setAutoKick(false);
  ff(["-f", "lavfi", "-i", "mandelbrot=size=720x1280:rate=25", "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", path.join(clipsDir, "vertical.mp4")]);
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("trilhas"));
  A = await side("alfa");
  B = await side("beta");
  for (const s of [A, B]) {
    expect((await req(kitRoute, "PUT", "/api/estudio/kit", s.cookie, { project: s.pid, name: "Hora de Mudar o Jogo", handle: "@horademudarojogo", palette: PALETTE, fontPair: "impacto" })).status).toBe(200);
    const body = readFileSync(path.join(clipsDir, "vertical.mp4"));
    const r = new NextRequest(`http://localhost/api/estudio/cenas?${new URLSearchParams({ categoria: "cidade", titulo: "Rua", licenca: "proprio", autor: "Equipe" })}`, { method: "POST", headers: { cookie: s.cookie, "content-type": "application/octet-stream", "x-forwarded-for": "10.0.0.1" }, body });
    const res: Response = await (cenasRoute as any).POST(r, { params: Promise.resolve({}) });
    expect(res.status, await res.clone().text()).toBe(201);
  }
}, 180_000);
afterAll(async () => {
  setStudioFetch(null);
  delete process.env.STUDIO_TTS_FAKE;
  delete process.env.IG_PUBLISH_ENABLED;
  await mongoose.disconnect();
  await mongo.stop();
  delete process.env.MEDIA_DIR;
  rmSync(mediaDir, { recursive: true, force: true });
  rmSync(clipsDir, { recursive: true, force: true });
});

describe("biblioteca de trilhas", () => {
  it("24 faixas originais: 6 estilos x 4, metadados completos, arquivos íntegros (sha256) e prévia", async () => {
    expect(TRACK_STYLES.map((s) => s.id)).toEqual(["calma", "motivacional", "reflexiva", "suspense", "alegre", "epica"]);
    expect(TRACKS).toHaveLength(24);
    for (const s of TRACK_STYLES) expect(TRACKS.filter((t) => t.style === s.id), s.id).toHaveLength(4);
    expect(new Set(TRACKS.map((t) => t.title)).size).toBe(24);
    for (const t of TRACKS) {
      expect(t.durationS, t.id).toBeGreaterThanOrEqual(45);
      expect(t.durationS, t.id).toBeLessThanOrEqual(90);
      expect(t.loopEndS - t.loopStartS, t.id).toBeGreaterThan(8);
      expect(t.loopEndS, t.id).toBeLessThanOrEqual(t.durationS);
      expect(Math.abs(t.lufs + 16), t.id).toBeLessThanOrEqual(0.5);
      expect(t.truePeakDb, t.id).toBeLessThanOrEqual(-1);
      const full = (await trackFile(t.id))!;
      expect(full, t.id).toBeTruthy();
      expect(statSync(full).size).toBe(t.bytes);
      expect(createHash("sha256").update(readFileSync(full)).digest("hex")).toBe(t.sha256);
      expect(await trackFile(t.id, true), `${t.id} prévia`).toBeTruthy();
    }
    // nome de arquivo nunca sai do navegador
    expect(await trackFile("../../package")).toBeNull();
    expect(await trackFile("calma-99")).toBeNull();
  });

  it("loudness medida de novo aqui: -16 LUFS ±0,5 e sem clipping (amostra de 6, uma por estilo)", () => {
    for (const s of TRACK_STYLES) {
      const t = TRACKS.find((x) => x.style === s.id)!;
      const m = loudness(path.join(process.cwd(), "estudio/trilhas", `${t.id}.mp3`));
      expect(Math.abs(m.I + 16), `${t.id} ${m.I}`).toBeLessThanOrEqual(0.6);
      expect(m.TP, `${t.id} pico ${m.TP}`).toBeLessThan(-0.5);
    }
  });

  it("estilo sorteia faixa fixa pelo vídeo (mesmo vídeo = mesma faixa; vídeos diferentes variam)", () => {
    const a = pickTrack("motivacional", "job-1");
    expect(a?.style).toBe("motivacional");
    expect(pickTrack("motivacional", "job-1")).toEqual(a);
    const seen = new Set(Array.from({ length: 40 }, (_, i) => pickTrack("motivacional", `job-${i}`)!.id));
    expect(seen.size).toBeGreaterThan(2);
    expect(pickTrack("inexistente", "x")).toBeNull();
  });

  it("rotas: catálogo e faixa (inteira, prévia e Range) só com login; id fora do catálogo = 404", async () => {
    const cat = await req(trilhas, "GET", "/api/estudio/trilhas", A.cookie);
    expect(cat.status).toBe(200);
    expect(cat.data.tracks.every((t: any) => t.ready)).toBe(true);
    expect(cat.data.license).toBe("original Vínculo Digital");
    expect((await call(trilhas.GET, { path: "/api/estudio/trilhas" })).status).toBe(401);
    const id = TRACKS[0].id;
    const full = await call(trilha.GET, { path: `/api/estudio/trilhas/${id}`, cookie: A.cookie, params: { id } });
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/mpeg");
    const part = await call(trilha.GET, { path: `/api/estudio/trilhas/${id}`, cookie: A.cookie, params: { id }, headers: { range: "bytes=0-99" } });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-length")).toBe("100");
    expect((await call(trilha.GET, { path: "/api/estudio/trilhas/x", cookie: A.cookie, params: { id: "../../package.json" } })).status).toBe(404);
  });
});

describe("trilha no padrão de vídeo", () => {
  it("padrão novo: trilha por estilo do tema de base, ducking de 18 dB; padrões semeados idem", () => {
    expect(defaultSettings("impacto").music).toMatchObject({ on: true, source: "estilo", style: "motivacional", duckDb: DUCK_DEFAULT });
    expect(defaultSettings("sereno").music).toMatchObject({ source: "estilo", style: "reflexiva" });
    expect(SEED_TEMPLATES[1].settings.music.style).toBe("reflexiva");
    expect(underVoiceDb(0.3, 18)).toBe(-18);
    expect(underVoiceDb(0.05, 18)).toBeCloseTo(-26, 0);
  });

  it("padrão GUARDADO antes da biblioteca continua com o pad antigo; ajuste parcial não muda a origem", () => {
    const old = { ...defaultSettings("impacto"), music: { on: true, volume: 0.3 } };
    expect(storedSettings(old).music.source).toBe("sintetizada");
    const base = defaultSettings("impacto");
    expect(validateSettings({ music: { on: false } }, base).music).toMatchObject({ on: false, source: "estilo", style: "motivacional" });
    expect(validateSettings({ music: { volume: 0.2 } }, storedSettings(old)).music.source).toBe("sintetizada");
  });

  it("confere estilo, faixa, arquivo próprio e limites", () => {
    const base = defaultSettings();
    const t = TRACKS[5];
    expect(validateSettings({ music: { source: "faixa", track: t.id } }, base).music.track).toBe(t.id);
    try {
      validateSettings({ music: { source: "faixa", track: "nada-01", duckDb: 50 } }, base);
      throw new Error("devia recusar");
    } catch (e: any) {
      expect(e).toBeInstanceOf(TemplateInvalid);
      expect(e.problems.join(" | ")).toMatch(/faixa da biblioteca desconhecida.*redução sob a voz/);
    }
    expect(() => validateSettings({ music: { source: "minha", asset: "" } }, base)).toThrow(/envie a sua trilha/);
    expect(() => validateSettings({ music: { source: "estilo", style: "funk" } }, base)).toThrow(/estilo de trilha desconhecido/);
    // sem trilha não exige nada
    expect(validateSettings({ music: { on: false, source: "minha", asset: "" } }, base).music.on).toBe(false);
  });

  it("trilha enviada por OUTRA organização não entra no vídeo (isolamento)", async () => {
    const asset = await MediaAsset.create({ organization: B.org._id, kind: "audio", file: `${"b".repeat(48)}.mp3`, mime: "audio/mpeg", bytes: 10, keep: true });
    const s = validateSettings({ music: { source: "minha", asset: String(asset._id), assetName: "da beta" } }, defaultSettings());
    await expect(planMusic(A.org._id, s, "x")).rejects.toThrow(/não existe mais/);
    const own = await planMusic(B.org._id, s, "x");
    expect(own.trilha?.normalizar).toBe(true);
    expect(own.trilha?.path).toContain(String(B.org._id));
    const cel = await planMusic(B.org._id, s, "x", true);
    expect(cel.trilha).toBeNull();
    expect(cel.pad).toBe(false);
  });
});

describe("motor: trilha com ducking e versão só voz", () => {
  it("gera o Reel com a faixa da biblioteca: sob a fala ~-18 dB, nas pausas o volume; só voz sai com o MESMO vídeo", async () => {
    const t = trackOf("motivacional-01") || TRACKS.find((x) => x.style === "motivacional")!;
    const r = await req(trabalhos, "POST", "/api/estudio/trabalhos", A.cookie, { project: A.pid, kind: "reel_cenas", settings: { music: { on: true, source: "faixa", track: t.id, volume: 0.35, duckDb: 18 } }, script: SCRIPT });
    expect(r.status, JSON.stringify(r.data)).toBe(201);
    await drain({ wait: true });
    const job: any = await StudioJob.findOne({ organization: A.org._id, _id: r.data._id }).lean();
    expect(job.status, job.error).toBe("done");
    // medido no motor (ganho da trilha, mediana por trecho)
    expect(job.state.music.track).toBe(t.id);
    expect(job.state.music.sob_fala_db).toBeGreaterThanOrEqual(-19.5);
    expect(job.state.music.sob_fala_db).toBeLessThanOrEqual(-16.5);
    expect(job.state.music.pausas_db).toBeCloseTo(20 * Math.log10(0.35), 0);
    expect(job.state.music.fala_pct).toBeGreaterThan(30);
    const post: any = await Post.findOne({ organization: A.org._id, _id: job.post }).lean();
    expect(post.publishMode).toBe("api");
    expect(post.productionNotes).toContain(`Trilha: "${t.title}"`);
    const main: any = await MediaAsset.findOne({ organization: A.org._id, _id: post.media[0] }).lean();
    const voice: any = await MediaAsset.findOne({ organization: A.org._id, _id: post.mobile.voiceAsset }).lean();
    expect(voice.variantOf.toString()).toBe(main._id.toString());
    const mf = path.join(mediaDir, String(A.org._id), main.file);
    const vf = path.join(mediaDir, String(A.org._id), voice.file);
    // o vídeo da versão só voz é cópia (mesmo fluxo de vídeo, byte a byte)
    const vhash = (f: string) => execFileSync("ffmpeg", ["-v", "error", "-i", f, "-map", "0:v", "-c", "copy", "-f", "md5", "-"]).toString().trim();
    expect(vhash(vf)).toBe(vhash(mf));
    // a mistura fica perto de -16 LUFS e sem clipping; a só voz é mais baixa no fundo
    const lm = loudness(mf);
    const lv = loudness(vf);
    expect(lm.TP).toBeLessThan(0);
    expect(Math.abs(lv.I + 16)).toBeLessThan(2.5);
    expect(lm.I).toBeGreaterThanOrEqual(lv.I - 0.5);
    // editar a mídia do post mantendo o vídeo de origem NÃO apaga a versão só voz
    const put = await req(postRoute, "PUT", "/api/posts/x", A.cookie, { media: [String(main._id)], title: "Novo título" }, { id: String(post._id) });
    expect(put.status).toBe(200);
    expect(await MediaAsset.exists({ organization: A.org._id, _id: voice._id })).toBeTruthy();
  }, 400_000);
});

describe("modo postar pelo celular", () => {
  let postId = "";
  it("gerado no modo celular: vídeo só com voz (sem trilha), post marcado 'celular'", async () => {
    const r = await req(trabalhos, "POST", "/api/estudio/trabalhos", A.cookie, { project: A.pid, kind: "reel_cenas", publishMode: "celular", script: SCRIPT });
    expect(r.status).toBe(201);
    await drain({ wait: true });
    const job: any = await StudioJob.findOne({ organization: A.org._id, _id: r.data._id }).lean();
    expect(job.status, job.error).toBe("done");
    const post: any = await Post.findOne({ organization: A.org._id, _id: job.post }).lean();
    expect(post.publishMode).toBe("celular");
    expect(post.mobile.voiceAsset).toBeNull(); // o vídeo principal já é só voz
    expect(post.productionNotes).toMatch(/Sem trilha \(só voz\)/);
    postId = String(post._id);
  }, 300_000);

  it("aprova sem conta do Instagram; o agendador NÃO publica (nem com a publicação ligada); no horário vira 'pronto'", async () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect((await req(postRoute, "PUT", "/api/posts/x", A.cookie, { scheduledDate: tomorrow, scheduledTime: "12:00" }, { id: postId })).status).toBe(200);
    const ap = await req(workflow, "POST", "/api/posts/x/workflow", A.cookie, { action: "approve" }, { id: postId });
    expect(ap.status, JSON.stringify(ap.data)).toBe(200);
    expect(ap.data.post.status).toBe("scheduled");
    // nem o "publicar agora" passa
    const now = await req(publishRoute, "POST", "/api/instagram/publish", A.cookie, { postId });
    expect(now.status).toBe(403); // publicação desligada antes de tudo
    // ligando TUDO: o agendador ainda assim não chama a API para post "celular"
    process.env.IG_PUBLISH_ENABLED = "true";
    await Organization.updateOne({ _id: A.org._id }, { $set: { publishEnabled: true } });
    let calls = 0;
    const later = Date.now() + 3 * 86_400_000;
    const report = await runDue({ now: () => later, clientFor: () => { calls++; throw new Error("não devia chamar a API"); } });
    delete process.env.IG_PUBLISH_ENABLED;
    expect(calls).toBe(0);
    expect(report.published).toBe(0);
    expect(report.mobileReady).toBe(1);
    const p: any = await Post.findOne({ organization: A.org._id, _id: postId }).lean();
    expect(p.status).toBe("mobile");
    expect(p.mobile.readyAt).toBeTruthy();
    expect(p.history.at(-1).type).toBe("pronto_celular");
    // ainda sem canal externo: fica na lista do "avisar depois"
    expect((await pendingNotifications(A.org._id)).map((x) => String(x._id))).toContain(postId);
    // e aparece na fila (contador) para todos da equipe
    const fila = await req(postsRoute, "GET", "/api/posts?fila=aprovacao", A.memberCookie);
    expect(fila.data.filter((x: any) => x.status === "mobile").map((x: any) => x._id)).toContain(postId);
  });

  it("página do celular: vídeo, legenda com hashtags; outra organização = 404", async () => {
    const r = await req(celular, "GET", "/api/posts/x/celular", A.memberCookie, undefined, { id: postId });
    expect(r.status).toBe(200);
    expect(r.data.status).toBe("mobile");
    expect(r.data.video.url).toMatch(/^\/api\/media\//);
    expect(r.data.video.name).toMatch(/\.mp4$/);
    expect(r.data.caption).toContain("#mudanca");
    expect((await req(celular, "GET", "/api/posts/x/celular", B.cookie, undefined, { id: postId })).status).toBe(404);
    expect((await req(workflow, "POST", "/api/posts/x/workflow", B.cookie, { action: "mobile_posted" }, { id: postId })).status).toBe(404);
  });

  it("qualquer pessoa da equipe marca como publicado (quem e quando); a sincronização casa com o Reel do perfil", async () => {
    const r = await req(workflow, "POST", "/api/posts/x/workflow", A.memberCookie, { action: "mobile_posted" }, { id: postId });
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    const p: any = await Post.findOne({ organization: A.org._id, _id: postId }).lean();
    expect(p.status).toBe("posted");
    expect(p.mobile).toMatchObject({ postedByName: "Equipe alfa", matchPending: true });
    expect(String(p.mobile.postedBy)).toBe(String(A.member._id));
    // de novo não duplica
    expect((await req(workflow, "POST", "/api/posts/x/workflow", A.memberCookie, { action: "mobile_posted" }, { id: postId })).status).toBe(200);
    const account = { _id: new mongoose.Types.ObjectId(), project: A.project._id };
    const at = new Date(p.mobile.postedAt).getTime();
    await InstagramMedia.create([
      { organization: A.org._id, account: account._id, project: A.project._id, igId: "999", productType: "REELS", kind: "reel", caption: "Outro assunto qualquer", timestamp: new Date(at - 40 * 60_000) },
      { organization: A.org._id, account: account._id, project: A.project._id, igId: "1000", productType: "REELS", kind: "reel", caption: "Cansaço passa com descanso. O tédio de uma vida sem propósito...", permalink: "https://www.instagram.com/reel/abc/", timestamp: new Date(at - 5 * 60_000) },
      // a mesma mídia na BETA nunca é olhada
      { organization: B.org._id, account: new mongoose.Types.ObjectId(), project: B.project._id, igId: "1000", productType: "REELS", kind: "reel", caption: "Cansaço passa", timestamp: new Date(at) },
    ]);
    expect(await matchMobilePosts(A.org._id, account)).toBe(1);
    const m: any = await Post.findOne({ organization: A.org._id, _id: postId }).lean();
    expect(m.externalIds.instagram).toBe("1000");
    expect(m.externalIds.instagramPermalink).toBe("https://www.instagram.com/reel/abc/");
    expect(m.mobile.matchPending).toBe(false);
    expect(String((await InstagramMedia.findOne({ organization: A.org._id, igId: "1000" }).lean() as any).post)).toBe(postId);
    expect(await InstagramMedia.exists({ organization: B.org._id, post: { $ne: null } })).toBeNull();
    expect(captionScore("Cansaço passa com descanso", "cansaco PASSA com descanso!")).toBe(1);
  });

  it("post automático não aceita 'marcar como publicado pelo celular'; Reel automático pode virar celular (volta para aprovação)", async () => {
    const p = await Post.create({ organization: A.org._id, project: A.project._id, title: "Auto", format: "reel", platforms: ["instagram"], scheduledDate: new Date(), scheduledTime: "09:00", status: "draft" });
    const r = await req(workflow, "POST", "/api/posts/x/workflow", A.cookie, { action: "mobile_posted" }, { id: String(p._id) });
    expect(r.status).toBe(409);
    const bad = await req(postRoute, "PUT", "/api/posts/x", A.cookie, { publishMode: "drone" }, { id: String(p._id) });
    expect(bad.status).toBe(400);
    const ok = await req(postRoute, "PUT", "/api/posts/x", A.cookie, { publishMode: "celular" }, { id: String(p._id) });
    expect(ok.status).toBe(200);
    expect(ok.data.publishMode).toBe("celular");
    expect(existsSync(mediaDir)).toBe(true);
  });
});
