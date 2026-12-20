/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import type { Types } from "mongoose";
import { nowMs } from "@/lib/clock";
import { searchTrending, youtubeKey } from "@/lib/competitors/youtube";
import { FriendlyError, notFound } from "@/lib/errors";
import { assertProject } from "@/lib/orgs";
import { dayKeyBR } from "@/lib/studio/cost";
import { createDraft } from "@/lib/studio/studio";
import { toObjectId } from "@/lib/tenant";
import { type Who, ask } from "@/lib/youtube/service";
import Post from "@/models/Post";
import Project from "@/models/Project";
import { RadarMeter, RadarTheme, RadarVideo } from "@/models/Radar";
import { MonidCap, ensureMeter, monidKey, monidSearch, monidSpend } from "./monid";
import { type Found, fromInstagram, fromTiktok } from "./normalize";
import { parseScript, parseWhy, scriptPrompt, whyPrompt } from "./prompts";
import { type Order, RADAR_LIMITS as L, RADAR_NETWORKS, RADAR_NETWORK_KEYS, type RadarNetwork, type SourceState, ageDays, burst, isOrder, isRadarNetwork, localeOf, perDay, rank } from "./spec";

// RADAR DE VIRAIS: temas do projeto, varredura das fontes, ranking e os textos da IA (só sob clique).

type Org = Types.ObjectId;
const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const searchOf = (t: any) => `${String(t.query).toLowerCase()}|${t.lang}|${t.region}`;
const dailyOn = () => process.env.RADAR_DIARIO === "true";

// ---------- temas ----------
export function publicTheme(t: any) {
  const src = (n: RadarNetwork) => { const s = t.sources?.[n]; return { status: s?.status || "", message: s?.message || "", found: s?.found || 0, at: s?.at || null }; };
  const next = t.lastScanAt ? new Date(t.lastScanAt).getTime() + L.manualEveryMs : 0;
  return {
    _id: String(t._id), project: String(t.project), name: t.name, query: t.query, lang: t.lang, region: t.region, active: t.active !== false, lastScanAt: t.lastScanAt || null,
    scanning: Boolean(t.lockUntil && new Date(t.lockUntil).getTime() > nowMs()), nextManualAt: next > nowMs() ? new Date(next) : null,
    sources: { youtube: src("youtube"), tiktok: src("tiktok"), instagram: src("instagram") },
  };
}

function cleanTheme(b: Record<string, any>, cur?: any) {
  const name = b.name === undefined && cur ? cur.name : line(b.name, L.name);
  const query = b.query === undefined && cur ? cur.query : line(b.query, L.query);
  if (name.length < 2) throw new FriendlyError("Dê um nome ao tema.", 400, "name");
  if (query.length < 3) throw new FriendlyError("Escreva o termo de busca (3 letras ou mais).", 400, "query");
  const loc = localeOf(b.lang ?? cur?.lang ?? "pt", b.region ?? cur?.region ?? "BR");
  if (!loc) throw new FriendlyError("Escolha um idioma e país da lista.", 400, "locale");
  return { name, query, lang: loc.lang, region: loc.region };
}

async function loadTheme(org: Org, id: unknown): Promise<any> {
  const oid = toObjectId(id);
  const t = oid && (await RadarTheme.findOne({ organization: org, _id: oid, archived: false }));
  if (!t) throw notFound("Tema");
  return t;
}

export async function listThemes(org: Org, projectId: unknown) {
  const project = toObjectId(projectId);
  if (!project) throw notFound("Projeto");
  await assertProject(org, project);
  const [themes, yt, monid, spend] = await Promise.all([
    RadarTheme.find({ organization: org, project, archived: false }).sort({ createdAt: 1 }).lean<any[]>(), youtubeKey(org), monidKey(org), monidSpend(org),
  ]);
  return { themes: themes.map(publicTheme), youtube: Boolean(yt), monid: { configured: Boolean(monid), ...spend }, daily: dailyOn() };
}

export async function createTheme(org: Org, b: Record<string, any>) {
  const project = toObjectId(b.project);
  if (!project) throw notFound("Projeto");
  await assertProject(org, project);
  const t = cleanTheme(b);
  const all: any[] = await RadarTheme.find({ organization: org, archived: false }).select("project query lang region").lean();
  const here = all.filter((x) => String(x.project) === String(project));
  if (here.some((x) => searchOf(x) === searchOf(t))) throw new FriendlyError("Este projeto já acompanha essa busca.", 409, "query");
  if (here.length >= L.themesPerProject) throw new FriendlyError(`Este projeto já tem ${L.themesPerProject} temas. Tire um para pôr outro.`, 400);
  if (all.length >= L.themesPerOrg) throw new FriendlyError(`A conta já tem ${L.themesPerOrg} temas somando todos os projetos. Tire um para pôr outro.`, 400);
  return publicTheme(await RadarTheme.create({ organization: org, project, ...t }));
}

export async function updateTheme(org: Org, id: unknown, b: Record<string, any>) {
  const t = await loadTheme(org, id);
  const before = searchOf(t);
  const next = cleanTheme(b, t);
  if (searchOf(next) !== before) {
    const twins: any[] = await RadarTheme.find({ organization: org, project: t.project, archived: false, _id: { $ne: t._id } }).select("query lang region").lean();
    if (twins.some((x) => searchOf(x) === searchOf(next))) throw new FriendlyError("Este projeto já acompanha essa busca.", 409, "query");
  }
  const set: Record<string, unknown> = { ...next };
  if (b.active !== undefined) set.active = b.active === true;
  // só os campos da tela: a varredura pode estar gravando o resto deste documento agora
  const r = await RadarTheme.findOneAndUpdate({ organization: org, _id: t._id }, { $set: set }, { returnDocument: "after" });
  return publicTheme(r);
}

/** Tirar o tema: some da tela e da varredura, mas nada é apagado. */
export async function archiveTheme(org: Org, id: unknown) {
  const t = await loadTheme(org, id);
  await RadarTheme.updateOne({ organization: org, _id: t._id }, { $set: { archived: true, active: false } });
  return { ok: true };
}

// ---------- varredura ----------
const LOCK_MS = 5 * 60_000;
const SOURCE_MS = 150_000;

async function fetchSource(org: Org, t: any, network: RadarNetwork): Promise<{ state: SourceState; list: Found[] }> {
  const at = new Date(nowMs());
  const none = (status: SourceState["status"], message: string) => ({ state: { status, message, found: 0, at }, list: [] });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const work = async (): Promise<Found[] | null> => {
      if (network === "youtube") {
        const key = await youtubeKey(org);
        if (!key) return null;
        return (await searchTrending(t.query, t.lang, t.region, key.key, nowMs())).map((v) => ({
          network, videoId: v.videoId, title: v.title, caption: v.caption, author: v.channel, url: `https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`, thumbnail: v.thumbnail.startsWith("https://i.ytimg.com/") ? v.thumbnail : "",
          followers: v.subscribers || null, views: v.views, likes: v.likes, comments: v.comments, seconds: v.seconds, publishedAt: v.publishedAt ? new Date(v.publishedAt) : null,
        }));
      }
      const key = await monidKey(org);
      if (!key) return null;
      const out = await monidSearch(org, key, network, t);
      return network === "tiktok" ? fromTiktok(out) : fromInstagram(out);
    };
    const list = await Promise.race([work(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new FriendlyError("A fonte demorou demais para responder.", 502)), SOURCE_MS); })]);
    if (!list) return none("nao_configurado", network === "youtube" ? "Cadastre a chave do YouTube em Configurações › APIs." : "Cadastre a chave da Monid em Configurações › APIs.");
    if (!list.length) return none("vazio", "A busca funcionou, mas não trouxe vídeos.");
    return { state: { status: "ok", message: "", found: list.length, at }, list };
  } catch (e) {
    if (e instanceof MonidCap) return none("teto", "O teto de gasto da Monid neste mês foi atingido. Volta no mês que vem.");
    if (!(e instanceof FriendlyError)) console.error("[radar]", network, e instanceof Error ? e.name : "erro");
    return none("erro", e instanceof FriendlyError ? e.message : "Algo deu errado nesta fonte. Tente de novo mais tarde.");
  } finally {
    clearTimeout(timer);
  }
}

async function store(t: any, list: Found[]) {
  if (!list.length) return;
  const measuredAt = new Date(nowMs());
  const unique = [...new Map(list.map((v) => [v.videoId, v])).values()];
  await RadarVideo.bulkWrite(unique.map(({ network, videoId, ...v }) => ({
    updateOne: {
      filter: { organization: t.organization, theme: t._id, network, videoId },
      update: { $set: { ...v, search: searchOf(t), measuredAt }, $setOnInsert: { project: t.project, why: {}, script: {} } },
      upsert: true,
    },
  })) as any, { ordered: false });
}

/** Pega a vez (uma operação no banco). `auto` = varredura do dia: só uma por tema por dia. */
async function claim(org: Org, id: unknown, auto: boolean): Promise<any | null> {
  const now = nowMs();
  const free = { $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date(now) } }] };
  const turn = auto ? { active: true, autoDay: { $ne: dayKeyBR(now) } } : { $or: [{ lastScanAt: null }, { lastScanAt: { $lte: new Date(now - L.manualEveryMs) } }] };
  return RadarTheme.findOneAndUpdate({ organization: org, _id: id as any, archived: false, $and: [free, turn] }, { $set: { lockUntil: new Date(now + LOCK_MS), lockToken: randomUUID(), ...(auto ? { autoDay: dayKeyBR(now) } : {}) } }, { returnDocument: "after" });
}

/** Conta a varredura do dia na conta; false = passou do limite. */
async function countScan(org: Org): Promise<boolean> {
  const key = `dia:${dayKeyBR(nowMs())}`;
  await ensureMeter(org, key);
  return Boolean((await RadarMeter.updateOne({ organization: org, key, calls: { $lt: L.scansPerOrgDay } }, { $inc: { calls: 1 } })).modifiedCount);
}

async function runClaimed(t: any) {
  const org = t.organization as Org;
  const mine = { organization: org, _id: t._id, lockToken: t.lockToken };
  try {
    const sources: Record<string, SourceState> = {};
    await Promise.all(RADAR_NETWORK_KEYS.map(async (n) => {
      const r = await fetchSource(org, t, n);
      try {
        await store(t, r.list);
        sources[n] = r.state;
      } catch (e) {
        console.error("[radar] gravar", n, e instanceof Error ? e.name : "erro");
        sources[n] = { status: "erro", message: "Os vídeos vieram, mas não deu para guardar. Tente de novo.", found: 0, at: new Date(nowMs()) };
      }
    }));
    await RadarTheme.updateOne(mine, { $set: { sources, lastScanAt: new Date(nowMs()) } });
  } finally {
    await RadarTheme.updateOne(mine, { $set: { lockUntil: null, lockToken: "" } });
  }
}

export async function scanNow(org: Org, id: unknown) {
  const t = await loadTheme(org, id);
  const got = await claim(org, t._id, false);
  if (!got) {
    const p = publicTheme(await loadTheme(org, id));
    if (p.scanning) throw new FriendlyError("Este tema já está sendo varrido. Aguarde terminar.", 409, "varrendo");
    throw new FriendlyError(`Este tema foi varrido há pouco. Dá para varrer de novo em ${Math.max(1, Math.ceil(((p.nextManualAt?.getTime() || 0) - nowMs()) / 60_000))} min.`, 429, "espera");
  }
  if (!(await countScan(org))) {
    await RadarTheme.updateOne({ organization: org, _id: got._id, lockToken: got.lockToken }, { $set: { lockUntil: null, lockToken: "" } });
    throw new FriendlyError(`A conta já fez ${L.scansPerOrgDay} varreduras hoje. Volta amanhã.`, 429, "espera");
  }
  await runClaimed(got);
  return publicTheme(await loadTheme(org, id));
}

/** Varredura diária de uma organização: cada tema ligado, um por vez. Devolve quantos varreu. */
export async function scanDaily(org: Org): Promise<number> {
  const projects = await Project.find({ organization: org, active: { $ne: false } }).distinct("_id");
  const due: any[] = await RadarTheme.find({ organization: org, project: { $in: projects }, active: true, archived: false, autoDay: { $ne: dayKeyBR(nowMs()) } }).select("_id").sort({ createdAt: 1 }).lean();
  let done = 0;
  for (const d of due) {
    const t = await claim(org, d._id, true);
    if (!t) continue;
    if (!(await countScan(org))) {
      await RadarTheme.updateOne({ organization: org, _id: t._id, lockToken: t.lockToken }, { $set: { lockUntil: null, lockToken: "" } });
      break;
    }
    await runClaimed(t);
    done++;
  }
  return done;
}

// ---------- ranking ----------
const textOut = (t: any) => (t?.text ? { text: t.text, provider: t.provider || "", edited: Boolean(t.edited), at: t.at || null, by: t.by || "", post: t.post ? String(t.post) : null } : null);
export function publicVideo(v: any, now: number) {
  const measured = new Date(v.measuredAt).getTime();
  return {
    _id: String(v._id), theme: String(v.theme), network: v.network as RadarNetwork, title: v.title, author: v.author, url: v.url, thumbnail: v.thumbnail,
    followers: v.followers ?? null, views: v.views, likes: v.likes ?? null, comments: v.comments ?? null, seconds: v.seconds ?? null, publishedAt: v.publishedAt || null, measuredAt: v.measuredAt,
    ratio: burst(v.views, v.followers), age: ageDays(v.publishedAt, now), perDay: perDay(v.views, v.publishedAt, measured), why: textOut(v.why), script: textOut(v.script),
  };
}

export async function listVideos(org: Org, q: { project: unknown; tema?: string | null; rede?: string | null; dias?: string | null; min?: string | null; ordem?: string | null; salvos?: string | null }) {
  const project = toObjectId(q.project);
  if (!project) throw notFound("Projeto");
  await assertProject(org, project);
  const now = nowMs();
  const themes: any[] = q.tema ? [await loadTheme(org, q.tema)] : await RadarTheme.find({ organization: org, project, archived: false }).lean();
  if (q.tema && String(themes[0].project) !== String(project)) throw notFound("Tema");
  const order: Order = isOrder(q.ordem) ? q.ordem : "estouro";
  const days = Math.min(365, Math.max(0, Math.round(Number(q.dias ?? 14)) || 0));
  const min = Math.max(0, Math.round(Number(q.min ?? 0)) || 0);
  if (!themes.length) return { videos: [], hidden: 0 };
  const base: Record<string, any> = { organization: org, project, ...(isRadarNetwork(q.rede) ? { network: q.rede } : {}) };
  if (q.salvos === "1") {
    // roteiros guardados: valem mesmo que o tema tenha mudado de busca ou saído da tela
    const saved: any[] = await RadarVideo.find({ ...base, ...(q.tema ? { theme: themes[0]._id } : {}), "script.text": { $nin: ["", null] } }).sort({ "script.at": -1 }).limit(100).lean();
    return { videos: saved.map((v) => publicVideo(v, now)), hidden: 0 };
  }
  const match = { ...base, $or: themes.map((t) => ({ theme: t._id, search: searchOf(t) })), ...(days ? { publishedAt: { $gte: new Date(now - days * 86_400_000) } } : {}) };
  const [list, hidden] = await Promise.all([
    RadarVideo.find({ ...match, views: { $gte: min } }).sort({ views: -1 }).limit(1000).lean<any[]>(),
    min ? RadarVideo.countDocuments({ ...match, views: { $lt: min } }) : 0,
  ]);
  return { videos: rank(list.map((v) => publicVideo(v, now)), order).slice(0, 60), hidden };
}

// ---------- IA (só sob clique) ----------
async function loadVideo(org: Org, id: unknown): Promise<any> {
  const oid = toObjectId(id);
  const v = oid && (await RadarVideo.findOne({ organization: org, _id: oid }));
  if (!v) throw notFound("Vídeo");
  return v;
}

export async function generate(who: Who, id: unknown, etapa: string, confirmed: boolean) {
  const v = await loadVideo(who.org, id);
  if (etapa !== "porque" && etapa !== "roteiro") throw new FriendlyError("Etapa desconhecida.", 400);
  const theme: any = await RadarTheme.findOne({ organization: who.org, _id: v.theme }).lean();
  if (!theme) throw notFound("Tema");
  const project = await assertProject(who.org, v.project);
  const net = v.network as RadarNetwork;
  const r = etapa === "porque"
    ? await ask(who, v.project, `Radar: por que funcionou (${RADAR_NETWORKS[net]})`, whyPrompt(v, theme), parseWhy, confirmed, [], [net])
    : await ask(who, v.project, `Radar: roteiro original (${RADAR_NETWORKS[net]})`, scriptPrompt(v, theme, { name: project.name, description: project.description }), (raw) => parseScript(raw, { title: v.title, caption: v.caption }), confirmed, [], [net]);
  if (r.needsConfirm) return r;
  const next = { text: r.result.text, data: r.result.data, provider: r.provider, edited: false, at: new Date(nowMs()), by: who.name, post: null };
  const saved = await RadarVideo.findOneAndUpdate({ organization: who.org, _id: v._id }, { $set: { [etapa === "porque" ? "why" : "script"]: next } }, { returnDocument: "after" }).lean();
  return { needsConfirm: false as const, video: publicVideo(saved, nowMs()) };
}

/** Edição do roteiro à mão. */
export async function saveScript(who: Who, id: unknown, raw: unknown) {
  const v = await loadVideo(who.org, id);
  if (!v.script?.text) throw new FriendlyError("Gere o roteiro primeiro.", 409);
  const text = typeof raw === "string" ? raw.replace(/\r/g, "").trim().slice(0, L.text) : "";
  if (text.length < 20) throw new FriendlyError("O roteiro ficou curto demais.", 400, "script");
  const saved = await RadarVideo.findOneAndUpdate({ organization: who.org, _id: v._id }, { $set: { "script.text": text, "script.edited": true, "script.by": who.name } }, { returnDocument: "after" }).lean();
  return publicVideo(saved, nowMs());
}

/** O roteiro vira um post em RASCUNHO no calendário (o fluxo de sempre: mídia, aprovação e agenda). */
export async function scriptToDraft(who: Who, id: unknown) {
  const v = await loadVideo(who.org, id);
  if (!v.script?.text) throw new FriendlyError("Gere o roteiro primeiro.", 409);
  if (v.script.post && (await Post.exists({ organization: who.org, _id: v.script.post }))) throw new FriendlyError("Este roteiro já virou um rascunho.", 409, "post");
  const d = v.script.data || {};
  const text: string = v.script.text;
  // editado à mão: título e legenda saem do texto que a pessoa deixou, não do que a IA escreveu
  const title = /^Título:\s*(.+)$/m.exec(text)?.[1] || d.titulo || "Roteiro do Radar";
  const caption = /(?:^|\n)Legenda:\s*([\s\S]+?)(?=\n\s*#[^\n]+\s*$|$)/.exec(text)?.[1]?.trim() || "";
  const hashtags = (/\n\s*(#[^\n]+)\s*$/.exec(text)?.[1].match(/#[\p{L}\p{N}_]+/gu) || []).map((h) => h.slice(1));
  const post = await createDraft(who, v.project, {
    title, format: "reel", caption, hashtags, content: text, media: [], blockers: [], redes: [v.network],
    notes: `Roteiro do Radar de Virais. Inspirado no formato de ${v.url}.${text.includes("[CONFERIR]") ? " Confira os trechos marcados com [CONFERIR] antes de gravar." : ""}`,
  });
  await RadarVideo.updateOne({ organization: who.org, _id: v._id }, { $set: { "script.post": post._id } });
  return { post: String(post._id), video: publicVideo(await RadarVideo.findOne({ organization: who.org, _id: v._id }).lean(), nowMs()) };
}
