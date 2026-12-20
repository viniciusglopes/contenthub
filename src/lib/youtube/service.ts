// MÓDULO YOUTUBE (ES-0177): canal (ficha + nicho + concorrente + identidade + palavras-chave +
// calendário) e vídeos (títulos → gancho → roteiro → thumbnail → checklist → pronto).
// IA: a MESMA cadeia de provedores de texto do Estúdio (chaves do cliente, depois as da casa),
// com teto mensal, confirmação acima do valor configurado e registro de uso (Hub de IA › Uso e custos).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFile } from "node:fs/promises";
import type { Types } from "mongoose";
import { FriendlyError, notFound } from "@/lib/errors";
import { nowMs } from "@/lib/clock";
import { assertProject } from "@/lib/orgs";
import { toObjectId } from "@/lib/tenant";
import { fetchTopVideos, youtubeKey } from "@/lib/competitors/youtube";
import { mediaPath, resolveMedia } from "@/lib/media/store";
import type { Area } from "@/lib/studio/areas";
import { runChain } from "@/lib/studio/chain";
import { askText, confirmOf } from "@/lib/studio/texto";
import { tokensOf } from "@/lib/studio/catalog";
import { checkBudget } from "@/lib/studio/cost";
import { type TextImage, studioFetch } from "@/lib/studio/providers";
import { TEXT_TOTAL_MS, estimateFor } from "@/lib/studio/studio";
import MediaAsset from "@/models/MediaAsset";
import { YtChannel, YtVideo } from "@/models/YouTube";
import { installDemoAi } from "./demo-ai";
import { YtInvalid, parseCalendar, parseCompetitor, parseIdentity, parseKeywords, parseNiche, parseSections, parseTitles, titleWarnings } from "./parse";
import { PROMPTS_VERSION, type YtPrompt, calendarPrompt, competitorPrompt, hookPrompt, identityPrompt, keywordsPrompt, nichePrompt, scriptPrompt, thumbPrompt, titlesPrompt } from "./prompts";
import { CHECKLIST, DEFAULT_RULES, LIMITS, STATUS_IDS, type VideoStep, WEEKDAYS, checklistMissing, fichaProgress, fichaText, isStatus } from "./spec";

// Demo local (YT_DEMO_AI=1, nunca em produção): a IA responde com o exemplo de src/lib/youtube/demo-ai.ts.
installDemoAi();

type Org = Types.ObjectId;
export interface Who { org: Org; userId?: string; name: string }

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const line = (v: unknown, max: number) => str(v, max).replace(/\s+/g, " ");
const strList = (v: unknown, max: number, len: number) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\n]/) : []).map((x) => line(x, len)).filter(Boolean).slice(0, max);
const isoDay = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// ---------- saída para a tela ----------
const stepOut = (st: any) => ({ text: st?.text || "", data: st?.data ?? null, source: st?.source || "", provider: st?.provider || "", promptVersion: st?.promptVersion || "", at: st?.at || null, by: st?.by || "", versions: (st?.versions || []).map((v: any) => ({ text: v.text, at: v.at, by: v.by, source: v.source })).reverse() });

export function publicChannel(c: any) {
  return {
    _id: String(c._id), project: String(c.project),
    candidates: (c.candidates || []).map((k: any) => ({ _id: String(k._id), niche: k.niche, factors: k.factors, total: k.total, verdict: k.verdict, enter: k.enter, risk: k.risk, angle: k.angle, cpm: k.cpm, competitors: k.competitors || [], text: k.text, at: k.at, by: k.by })),
    niche: c.niche, nicheScore: c.nicheScore, risk: c.risk, angle: c.angle,
    competitor: { name: c.competitor?.name || "", url: c.competitor?.url || "", channelId: c.competitor?.channelId || "", subscribers: c.competitor?.subscribers ?? null, source: c.competitor?.source || "", fetchedAt: c.competitor?.fetchedAt || null, gap: c.competitor?.gap || "", videos: (c.competitor?.videos || []).map((v: any) => ({ videoId: v.videoId, title: v.title, views: v.views, duration: v.duration, publishedAt: v.publishedAt, thumbnail: v.thumbnail, asset: v.asset ? String(v.asset) : null })) },
    competitorStep: stepOut(c.competitorStep),
    name: c.name, positioning: c.positioning, tone: c.tone || [], toneAvoid: c.toneAvoid, audience: c.audience, series: { premise: c.series?.premise || "", formula: c.series?.formula || "" },
    identityStep: stepOut(c.identityStep),
    keywords: c.keywords || [], keywordsStep: stepOut(c.keywordsStep),
    perWeek: c.perWeek, days: c.days || [], startDate: c.startDate || "", narration: c.narration, rules: c.rules || "",
    calendarStep: stepOut(c.calendarStep),
    ficha: fichaText(c), progress: fichaProgress(c),
    createdAt: c.createdAt, updatedAt: c.updatedAt,
  };
}
export function publicVideo(v: any) {
  return {
    _id: String(v._id), channel: String(v.channel), project: String(v.project), day: v.day, date: v.date, week: v.week, workingTitle: v.workingTitle, format: v.format, keyword: v.keyword, role: v.role, purpose: v.purpose, order: v.order, status: v.status, chosenTitle: v.chosenTitle,
    steps: { titulos: stepOut(v.steps?.titulos), gancho: stepOut(v.steps?.gancho), roteiro: stepOut(v.steps?.roteiro), thumbnail: stepOut(v.steps?.thumbnail) },
    checklist: Object.fromEntries(CHECKLIST.map((i) => [i.key, v.checklist?.[i.key] === true])), checklistBy: v.checklistBy, checklistAt: v.checklistAt,
    missing: checklistMissing(v.checklist).map((i) => i.key),
    updatedAt: v.updatedAt,
  };
}

/** Guarda o texto novo de uma etapa e empurra o anterior para o histórico (até 20 versões). */
function setStep(holder: any, path: string, next: { text: string; data?: any; source: "ia" | "manual"; provider?: string; by: string }) {
  const cur = holder.get(path) || {};
  const versions = [...(cur.versions || [])];
  if (cur.text) versions.push({ text: cur.text, data: cur.data ?? null, at: cur.at || new Date(nowMs()), by: cur.by || "", source: cur.source || "" });
  holder.set(path, {
    text: next.text, data: next.data === undefined ? (next.source === "manual" ? cur.data ?? null : null) : next.data, source: next.source, provider: next.provider || (next.source === "manual" ? "" : cur.provider || ""),
    promptVersion: next.source === "ia" ? PROMPTS_VERSION : cur.promptVersion || "", at: new Date(nowMs()), by: next.by, versions: versions.slice(-LIMITS.versions),
  });
}

// ---------- IA ----------
interface Asked { needsConfirm: true; message: string; estimateUsd: number; estimateBrl: number }
type AskOut<T> = Asked | { needsConfirm: false; result: T; provider: string };

/** Pedido de texto com teto, confirmação de custo e segunda chance (também usado pelo Radar, com a rede do vídeo). */
export async function ask<T>(who: Who, project: Types.ObjectId, what: string, prompt: YtPrompt, parse: (raw: string) => T, confirmed: boolean, images: TextImage[] = [], areas: Area[] = ["youtube"]): Promise<AskOut<T>> {
  const units = () => ({ inTokens: tokensOf(prompt.system + prompt.user) + images.length * 1600, outTokens: prompt.maxTokens, pics: images.length });
  const est = await estimateFor(who.org, "texto", areas, units, "ou escreva o texto à mão no campo");
  const budget = await checkBudget(who.org, est.usd, confirmed);
  if (budget.needsConfirm) return { needsConfirm: true, message: budget.message, estimateUsd: budget.estimateUsd, estimateBrl: budget.estimateBrl };
  const out = await runChain({ org: who.org, purpose: "texto", areas, units, what, project, by: who.name, timeoutMs: prompt.maxTokens > 4000 ? 240_000 : 120_000, totalMs: TEXT_TOTAL_MS, confirmed }, async (c, signal, meter) => {
    const run = (p: YtPrompt) => askText(c, { system: p.system, user: p.user, maxTokens: p.maxTokens, images }, signal, meter);
    try {
      return parse(await run(prompt));
    } catch (e) {
      if (!(e instanceof YtInvalid) || !(await meter.more())) throw e;
      // segunda chance no mesmo provedor, dizendo o que faltou
      return parse(await run({ ...prompt, user: `${prompt.user}\n\nSua resposta anterior foi recusada: ${e.message}. Refaça seguindo o formato.` }));
    }
  }).catch((e) => confirmOf(who.org, e));
  if ("needsConfirm" in out) return { needsConfirm: true, message: out.message, estimateUsd: out.estimateUsd, estimateBrl: out.estimateBrl };
  const { result, cred } = out;
  return { needsConfirm: false, result, provider: `${cred.service}:${cred.model}${cred.house ? " (chave da casa)" : ""}` };
}

// ---------- CANAL ----------
async function loadChannel(org: Org, id: unknown): Promise<any> {
  const oid = toObjectId(id);
  if (!oid) throw notFound("Canal");
  const c = await YtChannel.findOne({ organization: org, _id: oid });
  if (!c) throw notFound("Canal");
  return c;
}

export async function listChannels(org: Org, projectId: unknown) {
  const project = toObjectId(projectId);
  if (!project) throw notFound("Projeto");
  await assertProject(org, project);
  const list: any[] = await YtChannel.find({ organization: org, project }).sort({ createdAt: 1 }).lean();
  const counts: any[] = list.length ? await YtVideo.aggregate([{ $match: { organization: org, channel: { $in: list.map((c) => c._id) } } }, { $group: { _id: { c: "$channel", s: "$status" }, n: { $sum: 1 } } }]) : [];
  const key = await youtubeKey(org);
  return {
    channels: list.map((c) => ({ ...publicChannel(c), videoCounts: Object.fromEntries(counts.filter((x) => String(x._id.c) === String(c._id)).map((x) => [x._id.s, x.n])) })),
    sources: { youtube: Boolean(key), youtubeHouse: Boolean(key?.house) },
  };
}

export async function createChannel(who: Who, b: Record<string, any>) {
  const project = toObjectId(b.project);
  if (!project) throw notFound("Projeto");
  await assertProject(who.org, project);
  const n = await YtChannel.countDocuments({ organization: who.org, project });
  if (n >= 10) throw new FriendlyError("Este projeto já tem 10 canais em planejamento.", 400);
  const c = await YtChannel.create({ organization: who.org, project, name: line(b.name, 80), niche: line(b.niche, LIMITS.niche), rules: DEFAULT_RULES, createdBy: toObjectId(who.userId || "") });
  return publicChannel(c);
}

export async function getChannel(org: Org, id: unknown) {
  const c = await loadChannel(org, id);
  const videos: any[] = await YtVideo.find({ organization: org, channel: c._id }).sort({ order: 1, day: 1 }).lean();
  return { channel: publicChannel(c), videos: videos.map(publicVideo) };
}

const STEP_FIELDS: Record<string, string> = { competitorText: "competitorStep", identityText: "identityStep", keywordsText: "keywordsStep", calendarText: "calendarStep" };

/** Salva a ficha (UM botão Salvar na tela) e as edições à mão dos textos das etapas. */
export async function updateChannel(who: Who, id: unknown, b: Record<string, any>) {
  const c = await loadChannel(who.org, id);
  if (b.niche !== undefined) c.niche = line(b.niche, LIMITS.niche);
  if (b.nicheScore !== undefined) {
    const n = b.nicheScore === null || b.nicheScore === "" ? null : Number(b.nicheScore);
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 50)) throw new FriendlyError("A nota do nicho vai de 0 a 50.", 400, "nicheScore");
    c.nicheScore = n === null ? null : Math.round(n);
  }
  for (const k of ["risk", "angle", "positioning", "audience", "narration", "rules"] as const) if (b[k] !== undefined) c[k] = str(b[k], LIMITS.short * 2);
  if (b.name !== undefined) c.name = line(b.name, 80);
  if (b.toneAvoid !== undefined) c.toneAvoid = line(b.toneAvoid, 200);
  if (b.tone !== undefined) c.tone = strList(b.tone, 3, 40);
  if (b.keywords !== undefined) c.keywords = strList(b.keywords, LIMITS.keywords, 80);
  if (b.series !== undefined) c.series = { premise: str(b.series?.premise, LIMITS.short), formula: line(b.series?.formula, 200) };
  if (b.perWeek !== undefined) {
    const n = Number(b.perWeek);
    if (!Number.isInteger(n) || n < 1 || n > 7) throw new FriendlyError("A frequência vai de 1 a 7 vídeos por semana.", 400, "perWeek");
    c.perWeek = n;
  }
  if (b.days !== undefined) c.days = strList(b.days, 7, 5).filter((d) => (WEEKDAYS as readonly string[]).includes(d));
  if (b.startDate !== undefined) c.startDate = isoDay(b.startDate);
  if (b.competitor !== undefined) {
    const k = b.competitor || {};
    if (k.name !== undefined) c.set("competitor.name", line(k.name, 120));
    if (k.url !== undefined) c.set("competitor.url", line(k.url, 300));
    if (k.gap !== undefined) c.set("competitor.gap", str(k.gap, LIMITS.short * 2));
    if (k.subscribers !== undefined) c.set("competitor.subscribers", k.subscribers === null || k.subscribers === "" ? null : Math.max(0, Math.round(Number(k.subscribers) || 0)));
    if (k.videos !== undefined) {
      // lista colada à mão (sem chave do YouTube): até 10 linhas; thumbnail = arquivo enviado em /api/uploads
      const rows = (Array.isArray(k.videos) ? k.videos : []).slice(0, 10);
      const assetIds = rows.map((r: any) => toObjectId(r?.asset)).filter(Boolean) as Types.ObjectId[];
      const assets: any[] = assetIds.length ? await MediaAsset.find({ organization: who.org, _id: { $in: assetIds }, kind: "image" }).lean() : [];
      const videos = rows.map((r: any) => {
        const a = assets.find((x) => String(x._id) === String(r?.asset));
        return { videoId: line(r?.videoId, 20), title: line(r?.title, 200), views: r?.views === "" || r?.views == null ? null : Math.max(0, Math.round(Number(String(r.views).replace(/\D/g, "")) || 0)), duration: line(r?.duration, 12), publishedAt: line(r?.publishedAt, 20), thumbnail: a ? mediaPath(who.org, a.file) : line(r?.thumbnail, 400).startsWith("https://i.ytimg.com/") ? line(r?.thumbnail, 400) : "", asset: a ? a._id : null };
      }).filter((r: any) => r.title);
      if (assets.length) await MediaAsset.updateMany({ organization: who.org, _id: { $in: assets.map((a) => a._id) } }, { $set: { keep: true } });
      c.set("competitor.videos", videos);
      if (k.source !== "api") { c.set("competitor.source", "manual"); c.set("competitor.fetchedAt", new Date(nowMs())); }
    }
  }
  if (b.winner !== undefined) {
    const k = (c.candidates || []).find((x: any) => String(x._id) === String(b.winner));
    if (!k) throw notFound("Nicho");
    c.niche = k.niche; c.nicheScore = k.total; c.risk = k.risk; c.angle = k.angle;
  }
  if (b.removeCandidate !== undefined) c.candidates = (c.candidates || []).filter((x: any) => String(x._id) !== String(b.removeCandidate));
  for (const [field, path] of Object.entries(STEP_FIELDS))
    if (b[field] !== undefined && str(b[field], LIMITS.text) !== (c.get(path)?.text || "")) setStep(c, path, { text: str(b[field], LIMITS.text), source: "manual", by: who.name });
  await c.save();
  return publicChannel(c);
}

export async function deleteChannel(org: Org, id: unknown) {
  const c = await loadChannel(org, id);
  const thumbs = (c.competitor?.videos || []).map((v: any) => v.asset).filter(Boolean);
  if (thumbs.length) await MediaAsset.updateMany({ organization: org, _id: { $in: thumbs } }, { $set: { keep: false } }); // a limpeza de órfãos apaga em 24h
  await YtVideo.deleteMany({ organization: org, channel: c._id });
  await YtChannel.deleteOne({ organization: org, _id: c._id });
  return { ok: true };
}

/** Prompt 2, parte de dados: os 10 mais vistos pela YouTube Data API v3 (cota grátis, ~102 unidades). */
export async function fetchCompetitor(org: Org, id: unknown, ref: unknown) {
  const c = await loadChannel(org, id);
  const key = await youtubeKey(org);
  if (!key) throw new FriendlyError("Sem chave do YouTube cadastrada: cole a lista dos 10 vídeos à mão e envie as thumbnails (ou cadastre a chave em Configurações › APIs, serviço youtube).", 400, "chave");
  const snap = await fetchTopVideos(String(ref || ""), key.key);
  c.set("competitor.name", snap.title);
  c.set("competitor.url", snap.handle ? `https://www.youtube.com/${snap.handle}` : `https://www.youtube.com/channel/${snap.channelId}`);
  c.set("competitor.channelId", snap.channelId);
  c.set("competitor.subscribers", snap.subscribers);
  c.set("competitor.videos", snap.videos.map((v) => ({ ...v, asset: null })));
  c.set("competitor.source", "api");
  c.set("competitor.fetchedAt", new Date(nowMs()));
  await c.save();
  return { channel: publicChannel(c), units: snap.units, house: key.house };
}

const fmtViews = (n: number | null) => (n == null ? "?" : n.toLocaleString("pt-BR"));

/** Thumbnails do concorrente como imagem para a IA (até 10; as que não abrirem ficam de fora). */
async function competitorImages(org: Org, videos: any[]): Promise<TextImage[]> {
  const out: TextImage[] = [];
  for (const v of videos.slice(0, 10)) {
    try {
      if (v.asset) {
        const a: any = await MediaAsset.findOne({ organization: org, _id: v.asset }).lean();
        const p = a ? resolveMedia(String(org), a.file) : null;
        if (p) out.push({ mime: a.mime === "image/png" ? "image/png" : "image/jpeg", data: (await readFile(p)).toString("base64") });
      } else if (typeof v.thumbnail === "string" && v.thumbnail.startsWith("https://i.ytimg.com/")) {
        const r = await studioFetch(v.thumbnail, { signal: AbortSignal.timeout(8000) } as RequestInit);
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length > 0 && buf.length < 2_000_000) out.push({ mime: "image/jpeg", data: buf.toString("base64") });
        }
      }
    } catch {
      /* thumbnail que não abriu fica de fora; o prompt avisa quando não veio nenhuma */
    }
  }
  return out;
}

export type GenerateOut = { needsConfirm: true; message: string; estimateUsd: number; estimateBrl: number } | { needsConfirm: false; channel?: any; videos?: any[]; video?: any; provider: string; warnings: string[] };

/** Gera uma etapa do canal com IA: nicho | concorrente | identidade | palavras | calendario. */
export async function generateChannelStep(who: Who, id: unknown, etapa: string, b: Record<string, any>): Promise<GenerateOut> {
  const c = await loadChannel(who.org, id);
  const confirmed = b.confirm === true;
  const warnings: string[] = [];
  if (etapa === "nicho") {
    const niche = line(b.niche, LIMITS.niche);
    if (niche.length < 8) throw new FriendlyError("Escreva o nicho com assunto e público (ex.: mistérios da aviação comercial para quem viaja).", 400, "niche");
    const others = (c.candidates || []).filter((k: any) => k.niche.toLowerCase() !== niche.toLowerCase());
    if (others.length >= LIMITS.candidates) throw new FriendlyError("Já são 3 nichos na comparação. Tire um para avaliar outro.", 400, "niche");
    // cada nicho é avaliado sozinho (como "uma conversa por nicho"): a ficha vai sem o nicho de outro candidato
    const r = await ask(who, c.project, "YouTube: nota do nicho", nichePrompt({ rules: c.rules, perWeek: c.perWeek }, niche), (raw) => parseNiche(raw, niche), confirmed);
    if (r.needsConfirm) return r;
    const k = { ...r.result, at: new Date(nowMs()), by: who.name };
    c.candidates = [...others, k];
    await c.save();
    return { needsConfirm: false, channel: publicChannel(c), provider: r.provider, warnings };
  }
  if (etapa === "concorrente") {
    const videos = c.competitor?.videos || [];
    if (!c.competitor?.name || videos.length < 3) throw new FriendlyError("Traga primeiro os vídeos mais vistos do concorrente (pela API ou colando a lista).", 400, "competitor");
    const list = videos.map((v: any, i: number) => `${i + 1}. ${v.title} | ${fmtViews(v.views)} | ${v.duration || "?"} | ${v.publishedAt || "?"}`).join("\n");
    const images = await competitorImages(who.org, videos);
    if (!images.length) warnings.push("Sem as thumbnails, a parte de thumbnail do relatório é suposição a partir dos títulos.");
    const r = await ask(who, c.project, "YouTube: DNA do concorrente", competitorPrompt(c, list, images.length > 0), parseCompetitor, confirmed, images);
    if (r.needsConfirm) return r;
    setStep(c, "competitorStep", { text: r.result.text, data: { ...r.result.data, thumbsSeen: images.length }, source: "ia", provider: r.provider, by: who.name });
    c.set("competitor.gap", r.result.gap);
    await c.save();
    return { needsConfirm: false, channel: publicChannel(c), provider: r.provider, warnings };
  }
  if (!c.niche) throw new FriendlyError("Escolha o nicho primeiro (passo 1).", 400, "niche");
  if (etapa === "identidade") {
    if (!c.competitor?.gap) warnings.push("Sem a lacuna do concorrente, a identidade sai sem a porta de entrada.");
    const r = await ask(who, c.project, "YouTube: identidade do canal", identityPrompt(c), parseIdentity, confirmed);
    if (r.needsConfirm) return r;
    const d = r.result.data;
    setStep(c, "identityStep", { text: r.result.text, data: d, source: "ia", provider: r.provider, by: who.name });
    // passa para a ficha o que o método manda (o usuário pode editar tudo depois)
    c.name = d.nome || c.name; c.positioning = d.posicionamento; c.tone = d.tom; c.toneAvoid = d.tom_evitar; c.audience = d.espectador.resumo || c.audience;
    c.series = { premise: d.serie.premissa, formula: d.serie.formula };
    await c.save();
    return { needsConfirm: false, channel: publicChannel(c), provider: r.provider, warnings };
  }
  if (etapa === "palavras") {
    const r = await ask(who, c.project, "YouTube: palavras-chave", keywordsPrompt(c), parseKeywords, confirmed);
    if (r.needsConfirm) return r;
    setStep(c, "keywordsStep", { text: r.result.text, data: r.result.data, source: "ia", provider: r.provider, by: who.name });
    c.keywords = r.result.keywords.slice(0, LIMITS.keywords);
    warnings.push("Buscas mensais são ESTIMATIVA. Confira as 5 principais no Google Trends (Brasil, pesquisa do YouTube, 12 meses) e tire as que derem 0.");
    await c.save();
    return { needsConfirm: false, channel: publicChannel(c), provider: r.provider, warnings };
  }
  if (etapa === "calendario") {
    if (!c.series?.premise) warnings.push("Sem a série recorrente (identidade), o calendário sai sem a série do canal.");
    if (!(c.keywords || []).length) warnings.push("Sem as palavras-chave, o calendário sai sem a busca do canal.");
    const r = await ask(who, c.project, "YouTube: calendário de 30 dias", calendarPrompt(c), (raw) => parseCalendar(raw, c.perWeek || 2), confirmed);
    if (r.needsConfirm) return r;
    setStep(c, "calendarStep", { text: r.result.text, data: r.result.data, source: "ia", provider: r.provider, by: who.name });
    await c.save();
    const videos = await applyCalendar(who.org, c, r.result.data.videos);
    return { needsConfirm: false, channel: publicChannel(c), videos, provider: r.provider, warnings };
  }
  throw new FriendlyError("Etapa desconhecida.", 400);
}

/** Calendário novo vira cartões. Vídeo já trabalhado (fora de "Ideia" ou com texto) nunca é apagado. */
async function applyCalendar(org: Org, c: any, rows: any[]) {
  const existing: any[] = await YtVideo.find({ organization: org, channel: c._id }).lean();
  const untouched = existing.filter((v) => v.status === "ideia" && !["titulos", "gancho", "roteiro", "thumbnail"].some((s) => v.steps?.[s]?.text));
  if (untouched.length) await YtVideo.deleteMany({ organization: org, channel: c._id, _id: { $in: untouched.map((v) => v._id) } });
  const kept = existing.length - untouched.length;
  const docs = rows.slice(0, Math.max(0, LIMITS.videos - kept)).map((r, i) => ({
    organization: org, channel: c._id, project: c.project, day: r.dia, week: r.semana, date: c.startDate ? addDays(c.startDate, r.dia - 1) : "",
    workingTitle: r.titulo, format: r.formato, keyword: r.palavra_chave, role: r.papel, purpose: r.proposito, order: kept + i, status: "ideia",
  }));
  if (docs.length) await YtVideo.insertMany(docs);
  const all: any[] = await YtVideo.find({ organization: org, channel: c._id }).sort({ order: 1, day: 1 }).lean();
  return all.map(publicVideo);
}

// ---------- VÍDEOS ----------
async function loadVideo(org: Org, id: unknown): Promise<any> {
  const oid = toObjectId(id);
  if (!oid) throw notFound("Vídeo");
  const v = await YtVideo.findOne({ organization: org, _id: oid });
  if (!v) throw notFound("Vídeo");
  return v;
}

export async function listVideos(org: Org, channelId: unknown) {
  const c = await loadChannel(org, channelId);
  const list: any[] = await YtVideo.find({ organization: org, channel: c._id }).sort({ order: 1, day: 1 }).lean();
  return { videos: list.map(publicVideo) };
}

export async function createVideo(org: Org, b: Record<string, any>) {
  const c = await loadChannel(org, b.channel);
  const title = line(b.workingTitle, LIMITS.title);
  if (title.length < 4) throw new FriendlyError("Escreva a ideia ou o título provisório.", 400, "workingTitle");
  const n = await YtVideo.countDocuments({ organization: org, channel: c._id });
  if (n >= LIMITS.videos) throw new FriendlyError(`Este canal já tem ${LIMITS.videos} vídeos.`, 400);
  const day = b.day == null || b.day === "" ? null : Math.min(30, Math.max(1, Math.round(Number(b.day)) || 1));
  const v = await YtVideo.create({ organization: org, channel: c._id, project: c.project, workingTitle: title, keyword: line(b.keyword, 80), format: line(b.format, 30), role: line(b.role, 30), day, week: day ? Math.ceil(day / 7) : null, date: day && c.startDate ? addDays(c.startDate, day - 1) : "", order: n, status: "ideia" });
  return publicVideo(v);
}

const STEP_ORDER: VideoStep[] = ["titulos", "gancho", "roteiro", "thumbnail"];
const advance = (v: any, to: string) => {
  if (STATUS_IDS.indexOf(to as any) > STATUS_IDS.indexOf(v.status)) v.status = to;
};

/** Pronto só com o checklist inteiro e o roteiro escrito. */
function readyProblems(v: any): string[] {
  const out: string[] = checklistMissing(v.checklist).map((i) => i.label);
  if (!v.steps?.roteiro?.text) out.unshift("o roteiro ainda não foi escrito");
  return out;
}

export async function updateVideo(who: Who, id: unknown, b: Record<string, any>) {
  const v = await loadVideo(who.org, id);
  if (b.workingTitle !== undefined) {
    const t = line(b.workingTitle, LIMITS.title);
    if (t.length < 4) throw new FriendlyError("Escreva a ideia ou o título provisório.", 400, "workingTitle");
    v.workingTitle = t;
  }
  for (const k of ["keyword", "format", "role"] as const) if (b[k] !== undefined) v[k] = line(b[k], 80);
  if (b.purpose !== undefined) v.purpose = str(b.purpose, 300);
  if (b.chosenTitle !== undefined) v.chosenTitle = line(b.chosenTitle, LIMITS.title);
  if (b.order !== undefined && Number.isFinite(Number(b.order))) v.order = Math.round(Number(b.order));
  if (b.day !== undefined) {
    const day = b.day == null || b.day === "" ? null : Math.min(30, Math.max(1, Math.round(Number(b.day)) || 1));
    v.day = day; v.week = day ? Math.ceil(day / 7) : null;
  }
  if (b.steps && typeof b.steps === "object") {
    for (const s of STEP_ORDER) {
      if (b.steps[s] === undefined) continue;
      const text = str(b.steps[s], LIMITS.text);
      if (text === (v.steps?.[s]?.text || "")) continue;
      setStep(v, `steps.${s}`, { text, source: "manual", by: who.name });
      if (text) advance(v, s);
    }
  }
  if (b.checklist && typeof b.checklist === "object") {
    const next: Record<string, boolean> = {};
    for (const i of CHECKLIST) next[i.key] = b.checklist[i.key] === undefined ? v.checklist?.[i.key] === true : b.checklist[i.key] === true;
    v.checklist = next;
    v.checklistBy = who.name;
    v.checklistAt = new Date(nowMs());
    v.markModified("checklist");
    advance(v, "checklist");
    if (v.status === "pronto" && checklistMissing(next).length) v.status = "checklist"; // desmarcou item: sai de Pronto
  }
  if (b.status !== undefined) {
    if (!isStatus(b.status)) throw new FriendlyError("Situação desconhecida.", 400, "status");
    if (b.status === "pronto") {
      const p = readyProblems(v);
      if (p.length) throw new FriendlyError(`Ainda não dá para marcar Pronto. Falta: ${p.slice(0, 3).join("; ")}${p.length > 3 ? ` e mais ${p.length - 3}` : ""}.`, 409, "checklist");
    }
    v.status = b.status;
  }
  await v.save();
  return publicVideo(v);
}

export async function deleteVideo(org: Org, id: unknown) {
  const v = await loadVideo(org, id);
  await YtVideo.deleteOne({ organization: org, _id: v._id });
  return { ok: true };
}

/** Gera uma etapa do vídeo com IA (títulos → gancho → roteiro → thumbnail), com a ficha e as etapas anteriores no contexto. */
export async function generateVideoStep(who: Who, id: unknown, etapa: string, b: Record<string, any>): Promise<GenerateOut> {
  const v = await loadVideo(who.org, id);
  const c = await loadChannel(who.org, v.channel);
  const confirmed = b.confirm === true;
  const warnings: string[] = [];
  const title = v.chosenTitle || v.steps?.titulos?.data?.melhor || v.workingTitle;
  if (fichaProgress(c).done < 4) warnings.push("A ficha do canal está quase vazia: o texto sai genérico. Complete nicho, identidade e palavras-chave.");
  let out: AskOut<{ text: string; data: any }>;
  if (etapa === "titulos") out = await ask(who, v.project, "YouTube: títulos", titlesPrompt(c, v), parseTitles, confirmed);
  else if (etapa === "gancho") out = await ask(who, v.project, "YouTube: gancho", hookPrompt(c, v, title), (raw) => parseSections(raw, "gancho"), confirmed);
  else if (etapa === "roteiro") {
    if (!v.steps?.gancho?.text) warnings.push("Sem o gancho, a Fase 1 do roteiro foi escrita do zero.");
    out = await ask(who, v.project, "YouTube: roteiro", scriptPrompt(c, v, title), (raw) => parseSections(raw, "roteiro"), confirmed);
  } else if (etapa === "thumbnail") out = await ask(who, v.project, "YouTube: briefing de thumbnail", thumbPrompt(c, v, title), (raw) => parseSections(raw, "thumbnail"), confirmed);
  else throw new FriendlyError("Etapa desconhecida.", 400);
  if (out.needsConfirm) return out;
  setStep(v, `steps.${etapa}`, { text: out.result.text, data: out.result.data, source: "ia", provider: out.provider, by: who.name });
  if (etapa === "titulos") {
    if (!v.chosenTitle) v.chosenTitle = out.result.data.melhor;
    warnings.push(...titleWarnings(out.result.data.titulos.map((t: any) => t.titulo)));
  } else if (!v.chosenTitle) v.chosenTitle = title;
  advance(v, etapa);
  await v.save();
  return { needsConfirm: false, video: publicVideo(v), provider: out.provider, warnings };
}


