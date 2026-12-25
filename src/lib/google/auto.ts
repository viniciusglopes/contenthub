/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomInt } from "node:crypto";
import type { Types } from "mongoose";
import { nowMs } from "@/lib/clock";
import { FriendlyError, notFound } from "@/lib/errors";
import { addDays, dayKey, dayStartMs, formatDateTimeBR } from "@/lib/instagram/dates";
import { receivePart } from "@/lib/media/partes";
import { audit } from "@/lib/orgs";
import { toObjectId } from "@/lib/tenant";
import MediaAsset from "@/models/MediaAsset";
import Organization from "@/models/Organization";
import Project from "@/models/Project";
import { YtChannel, YtVideo } from "@/models/YouTube";
import { YtConnection, YtUpload } from "@/models/YtConnection";
import { GoogleError, endpoints, errorOf, getJson, gfetch } from "./api";
import { START_MARGIN_MS, autoGlobalOn } from "./auto-guard";
import { connectEnabled } from "./client";
import { withToken } from "./connection";
import { SCOPES, canManage } from "./spec";
import { kickUploads, publicUpload, validateMeta } from "./uploads";

// PUBLICAÇÃO AUTOMÁTICA DO YOUTUBE (ES-0369)
// Pedido do Vinicius (Telegram 40668-40671, 25/12/2026): "eu preciso que seja tudo automático".
// Desenho: o Billy gera o vídeo e chama a automação (token de servidor CONTENTHUB_BOT_TOKEN); o ContentHub
// cria o cartão, recebe o arquivo e envia ao YouTube AGENDADO: privacyStatus "private" + status.publishAt
// (o YouTube torna público no horário), containsSyntheticMedia = true e selfDeclaredMadeForKids = false.
// A prévia fica pronta para o Telegram `previewHours` antes; responder "barrar <código>" impede.
//
// TRÊS chaves: env YT_AUTO_PUBLISH_ENABLED=true (servidor), interruptor do YouTube da conta
// (youtubeConnectEnabled) e a política do projeto (Project.ytAuto.enabled), ligada só pelo dono com a
// declaração abaixo. A política ligada substitui o checklist humano de cada vídeo: isso fica gravado
// na política (versão, quem, quando, texto), em cada envio (retrato da política) e na auditoria.
//
// Doc oficial (videos.insert/update e recurso videos, lida 25/12/2026):
//  - publishAt "can be set only if the video's privacy status is private and the video has never been published";
//    "Scheduling a time in the past publishes the video immediately" => folga mínima obrigatória.
//  - videos.update exige youtube / youtube.force-ssl / youtubepartner; youtube.upload NÃO basta (barrar depois
//    do envio precisa do escopo extra, ver EXTRA_SCOPES em spec.ts). A doc não diz como tirar o publishAt:
//    mandamos o status sem publishAt e CONFERIMOS lendo o vídeo de volta.

type Org = Types.ObjectId;
const cross = { crossOrg: true } as any;
const HOUR = 3_600_000;
const MAX_AHEAD_DAYS = 180;

export const DECLARATION = (previewHours: number) =>
  `Eu, dono desta conta, autorizo o ContentHub a enviar os vídeos que a automação deste projeto mandar, sem o checklist humano de cada vídeo, agendados para ficar PÚBLICOS no horário marcado, declarando conteúdo alterado ou sintético e que não é feito para crianças. A prévia chega ${previewHours} h antes no Telegram e eu posso barrar; sem resposta, publica.`;

// ---------- regras puras ----------
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface Policy { enabled: boolean; time: string; shortsTime: string; longWeekdays: number[]; shortWeekdays: number[]; shortsDays: number[]; previewHours: number; previewTo: string; version: number; declaration: string; enabledByName: string; enabledByEmail: string; enabledAt: Date | null; changedAt: Date | null }

export function normalizePolicy(raw: any): Policy {
  const r = raw || {};
  return {
    enabled: r.enabled === true, time: TIME_RE.test(r.time) ? r.time : "14:00", shortsTime: TIME_RE.test(r.shortsTime) ? r.shortsTime : "14:00",
    longWeekdays: Array.isArray(r.longWeekdays) && r.longWeekdays.length ? r.longWeekdays.map(Number) : [1, 4],
    shortWeekdays: Array.isArray(r.shortWeekdays) && r.shortWeekdays.length ? r.shortWeekdays.map(Number) : [3, 6],
    shortsDays: Array.isArray(r.shortsDays) && r.shortsDays.length ? r.shortsDays.map(Number) : [1, 2, 3],
    previewHours: Number(r.previewHours) || 24, previewTo: String(r.previewTo || ""), version: Number(r.version) || 0, declaration: String(r.declaration || ""),
    enabledByName: String(r.enabledByName || ""), enabledByEmail: String(r.enabledByEmail || ""), enabledAt: r.enabledAt || null, changedAt: r.changedAt || null,
  };
}

const bad = (msg: string, field: string) => new FriendlyError(msg, 400, field);

/** Confere o que a tela mandou. Não liga nada: só devolve os campos válidos. */
export function parsePolicyInput(b: Record<string, any>, cur: Policy) {
  const out = { time: cur.time, shortsTime: cur.shortsTime, longWeekdays: cur.longWeekdays, shortWeekdays: cur.shortWeekdays, shortsDays: cur.shortsDays, previewHours: cur.previewHours, previewTo: cur.previewTo };
  if (b.time !== undefined) { if (!TIME_RE.test(String(b.time))) throw bad("Horário inválido. Use HH:MM (Brasília).", "time"); out.time = String(b.time); }
  if (b.shortsTime !== undefined) { if (!TIME_RE.test(String(b.shortsTime))) throw bad("Horário dos Shorts inválido. Use HH:MM (Brasília).", "shortsTime"); out.shortsTime = String(b.shortsTime); }
  if (b.shortsDays !== undefined) {
    const raw = Array.isArray(b.shortsDays) ? b.shortsDays : String(b.shortsDays).split(/[,\s]+/).filter(Boolean);
    const days = raw.map(Number);
    if (!days.length || days.length > 7 || days.some((d: number) => !Number.isInteger(d) || d < 1 || d > 14)) throw bad("Dias dos Shorts: de 1 a 7 números entre 1 e 14 (dias depois do vídeo longo).", "shortsDays");
    out.shortsDays = [...new Set<number>(days)].sort((a, c) => a - c);
  }
  for (const k of ["longWeekdays", "shortWeekdays"] as const) {
    if (b[k] === undefined) continue;
    const raw = Array.isArray(b[k]) ? b[k] : String(b[k]).split(/[,\s]+/).filter(Boolean);
    const days = raw.map(Number);
    if (!days.length || days.some((d: number) => !Number.isInteger(d) || d < 0 || d > 6)) throw bad("Dias da semana: números de 0 (domingo) a 6 (sábado).", k);
    out[k] = [...new Set<number>(days)].sort((a, c) => a - c);
  }
  if (b.previewHours !== undefined) {
    const h = Number(b.previewHours);
    if (!Number.isInteger(h) || h < 1 || h > 72) throw bad("Prévia: entre 1 e 72 horas antes.", "previewHours");
    out.previewHours = h;
  }
  if (b.previewTo !== undefined) {
    const to = String(b.previewTo).trim();
    if (to && !/^-?\d{5,16}$/.test(to)) throw bad("Chat do Telegram inválido (só números).", "previewTo");
    out.previewTo = to;
  }
  return out;
}

const at = (key: string, time: string) => new Date(dayStartMs(key) + (Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))) * 60_000);

/** Menor horário aceito: a prévia precisa caber inteira antes, e o envio precisa de folga. */
export const earliest = (p: Policy, now: number) => now + p.previewHours * HOUR + START_MARGIN_MS;

/**
 * Horário de publicação (UTC). Entradas, em ordem: `publishAt` (ISO com fuso), `date` (+ `time`) em Brasília,
 * Short com `after` (horário do vídeo longo) + `n` (1º, 2º... Short => dias da política). Sem nada: o 1º dia
 * em que o horário padrão cabe depois da prévia.
 */
export const weekdayOf = (key: string) => new Date(`${key}T00:00:00Z`).getUTCDay();

export function schedule(p: Policy, input: { kind: "video" | "short"; publishAt?: unknown; date?: unknown; time?: unknown; after?: Date | null; n?: unknown; taken?: Date[] }, now: number): Date {
  const time = input.time !== undefined && input.time !== null && input.time !== "" ? String(input.time) : input.kind === "short" ? p.shortsTime : p.time;
  if (!TIME_RE.test(time)) throw bad("Horário inválido. Use HH:MM (Brasília).", "time");
  let when: Date;
  if (input.publishAt !== undefined && input.publishAt !== null && input.publishAt !== "") {
    const s = String(input.publishAt);
    if (!/(Z|[+-]\d{2}:\d{2})$/.test(s) || Number.isNaN(Date.parse(s))) throw bad("publishAt precisa de data, hora e fuso (ex.: 2026-12-27T13:00:00-03:00).", "publishAt");
    when = new Date(Date.parse(s));
  } else if (input.date !== undefined && input.date !== null && input.date !== "") {
    if (!DATE_RE.test(String(input.date)) || Number.isNaN(Date.parse(String(input.date)))) throw bad("Data inválida. Use AAAA-MM-DD.", "date");
    when = at(String(input.date), time);
  } else if (input.kind === "short" && input.after) {
    const n = Number(input.n);
    if (!Number.isInteger(n) || n < 1 || n > p.shortsDays.length) throw bad(`Número do Short inválido: de 1 a ${p.shortsDays.length} (dias da política: ${p.shortsDays.join(", ")}).`, "n");
    when = at(addDays(dayKey(input.after), p.shortsDays[n - 1]), time);
  } else {
    // FILA: o próximo dia da semana da política (longos ou Shorts) que cabe depois da prévia e ainda não
    // tem envio automático do mesmo tipo neste projeto (ex.: Shorts de vídeos antigos entram aqui)
    const days = input.kind === "short" ? p.shortWeekdays : p.longWeekdays;
    const busy = new Set((input.taken || []).map((d) => dayKey(d)));
    let key = dayKey(now);
    let found = "";
    for (let i = 0; i < 120 && !found; i++, key = addDays(key, 1)) if (days.includes(weekdayOf(key)) && !busy.has(key) && at(key, time).getTime() >= earliest(p, now)) found = key;
    if (!found) throw bad("Fila cheia: nenhum dia livre nos próximos 120 dias. Informe a data.", "date");
    when = at(found, time);
  }
  if (when.getTime() < earliest(p, now)) throw bad(`Horário cedo demais: precisa ser depois de ${formatDateTimeBR(earliest(p, now))} (prévia de ${p.previewHours} h + 1 h de folga para o envio).`, "publishAt");
  if (when.getTime() > now + MAX_AHEAD_DAYS * 86_400_000) throw bad(`Horário longe demais (máximo ${MAX_AHEAD_DAYS} dias).`, "publishAt");
  return when;
}

const ALPHA = "abcdefghjkmnpqrstuvwxyz23456789";
export const newCode = () => Array.from({ length: 6 }, () => ALPHA[randomInt(ALPHA.length)]).join("");

/** Texto da prévia (TEXTO PLANO, vai para o Telegram: sem markdown e sem travessão). */
export function previewText(u: any, projectName: string, appUrl = process.env.APP_URL || ""): string {
  const lines = [
    "Prévia ContentHub: publicação automática no YouTube",
    `Projeto: ${projectName}`,
    `Título: ${u.title}`,
    `Tipo: ${u.kind === "short" ? "Short" : "vídeo longo"}`,
    `Publica em: ${formatDateTimeBR(u.publishAt)} (Brasília)`,
    `Link (privado até o horário, abre logado na conta do canal): https://youtu.be/${u.videoId}`,
    ...(u.kind === "short" && (u.related?.videoId || u.related?.ref) ? [`Vídeo relacionado (pôr no app do YouTube ou no Studio, a API não aceita): ${u.related.videoId ? `https://youtu.be/${u.related.videoId}` : `o longo ${u.related.ref}, ainda sem link`}`] : []),
    `Para barrar, responda: barrar ${u.code}`,
  ];
  if (appUrl) lines.push(`Ou no ContentHub: ${appUrl.replace(/\/$/, "")}/?view=youtube&project=${u.project}&aba=automatico`);
  lines.push("Sem resposta, publica no horário.");
  return lines.join("\n");
}

export function problemText(u: any, projectName: string): string {
  return [
    "ContentHub: problema na publicação automática do YouTube",
    `Projeto: ${projectName}`,
    `Título: ${u.title}`,
    `Horário marcado: ${u.publishAt ? `${formatDateTimeBR(u.publishAt)} (Brasília)` : "sem horário"}`,
    `Situação: ${u.status}${u.block ? ` (${u.block})` : ""}`,
    `Detalhe: ${u.error || u.blockNote || "sem detalhe"}`,
    `Código: ${u.code}`,
  ].join("\n");
}

// ---------- política (tela, dono) ----------
async function projectOf(org: Org, id: unknown): Promise<any> {
  const oid = toObjectId(id);
  const p = oid && (await Project.findOne({ organization: org, _id: oid }).lean());
  if (!p) throw notFound("Projeto");
  return p;
}

export async function getAuto(org: Org, projectId: unknown) {
  const p = await projectOf(org, projectId);
  const pol = normalizePolicy(p.ytAuto);
  const ups: any[] = await YtUpload.find({ organization: org, project: p._id, auto: true }).sort({ publishAt: -1, createdAt: -1 }).limit(40).lean();
  const conn: any = await YtConnection.findOne({ organization: org, project: p._id }).select("scopes status").lean();
  return {
    policy: pol, serverOn: autoGlobalOn(), connectEnabled: await connectEnabled(org), declaration: DECLARATION(pol.previewHours),
    canBlockAfterUpload: Boolean(conn && canManage(conn.scopes || [])), connected: conn?.status === "ativa",
    uploads: ups.map(publicUpload),
  };
}

/** Salva horários e, se pedido, liga/desliga. Ligar exige a declaração marcada; quem ligou fica gravado. */
export async function saveAuto(who: { org: Org; user: any; ip?: string }, b: Record<string, any>) {
  const p = await projectOf(who.org, b.project);
  const cur = normalizePolicy(p.ytAuto);
  const fields = parsePolicyInput(b, cur);
  const set: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) set[`ytAuto.${k}`] = v;
  const now = new Date(nowMs());
  set["ytAuto.changedAt"] = now;
  let action = "youtube.automatico_ajustado";
  if (b.enabled === true && !cur.enabled) {
    if (b.declaracao !== true) throw bad("Para ligar, marque a declaração.", "declaracao");
    if (!(await connectEnabled(who.org))) throw new FriendlyError("A ligação com o YouTube não está liberada nesta conta.", 403);
    const text = DECLARATION(fields.previewHours);
    Object.assign(set, { "ytAuto.enabled": true, "ytAuto.version": cur.version + 1, "ytAuto.declaration": text, "ytAuto.enabledByName": who.user?.name || "", "ytAuto.enabledByEmail": who.user?.email || "", "ytAuto.enabledAt": now });
    action = "youtube.automatico_ligado";
  } else if (b.enabled === false && cur.enabled) {
    set["ytAuto.enabled"] = false;
    action = "youtube.automatico_desligado";
  } else if (cur.enabled && fields.previewHours !== cur.previewHours) {
    // a declaração cita as horas da prévia: mudou, vira outra versão (mesmo dono que está mudando)
    Object.assign(set, { "ytAuto.version": cur.version + 1, "ytAuto.declaration": DECLARATION(fields.previewHours), "ytAuto.enabledByName": who.user?.name || "", "ytAuto.enabledByEmail": who.user?.email || "", "ytAuto.enabledAt": now });
  }
  await Project.updateOne({ organization: who.org, _id: p._id }, { $set: set });
  const after = normalizePolicy((await Project.findOne({ organization: who.org, _id: p._id }).lean<any>())?.ytAuto);
  await audit({ action, actor: who.user, organization: who.org, target: String(p._id), ip: who.ip, meta: { version: after.version, enabled: after.enabled, time: after.time, shortsTime: after.shortsTime, longWeekdays: after.longWeekdays, shortWeekdays: after.shortWeekdays, shortsDays: after.shortsDays, previewHours: after.previewHours, previewTo: after.previewTo, declaration: action === "youtube.automatico_ligado" ? after.declaration : undefined } });
  return getAuto(who.org, p._id);
}

// ---------- automação (token de servidor) ----------
/** Projeto pedido pela automação: a organização sai DELE. Só passa com as três chaves ligadas. */
export async function autoProject(projectId: unknown): Promise<{ project: any; org: Org; policy: Policy }> {
  const oid = toObjectId(projectId);
  const project: any = oid && (await Project.findOne({ _id: oid }).setOptions(cross).lean());
  if (!project || !project.active) throw notFound("Projeto");
  const org: Org = project.organization;
  if (!(await Organization.exists({ _id: org, active: true }))) throw notFound("Projeto");
  const policy = normalizePolicy(project.ytAuto);
  if (!autoGlobalOn()) throw new FriendlyError("Publicação automática desligada no servidor (YT_AUTO_PUBLISH_ENABLED).", 403, "servidor");
  if (!(await connectEnabled(org))) throw new FriendlyError("A ligação com o YouTube não está liberada nesta conta.", 403, "conta");
  if (!policy.enabled) throw new FriendlyError("A publicação automática não está ligada neste projeto. Ligue em YouTube › Publicação automática (só o dono).", 403, "politica");
  return { project, org, policy };
}

/** Arquivo em pedaços de até 4 MB, igual ao da tela, na pasta da organização do projeto. */
export async function receiveAutoPart(q: URLSearchParams, body: Buffer) {
  const { org } = await autoProject(q.get("project"));
  const r = await receivePart(org, { id: q.get("envio") || "", from: Number(q.get("de")), total: Number(q.get("total")), name: q.get("name") || "", body, userId: "" });
  return r.done ? { done: true as const, asset: { _id: String(r.asset._id), name: r.asset.originalName, bytes: r.asset.bytes, durationMs: r.asset.durationMs, width: r.asset.width, height: r.asset.height } } : r;
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const REF_RE = /^[a-z0-9][a-z0-9._-]{2,79}$/;

/**
 * Cria cartão + envio agendado. Idempotente por `ref`: chamar de novo devolve o mesmo envio (created=false).
 * Corpo: { project, ref, kind: "video"|"short", asset, title, description, tags, publishAt? | date (+time)? | after (ref do longo) + n }
 */
export async function createAutoUpload(b: Record<string, any>, ip = "") {
  const { project, org, policy } = await autoProject(b.project);
  const ref = String(b.ref || "").trim().toLowerCase();
  if (!REF_RE.test(ref)) throw bad("ref obrigatória: 3 a 80 caracteres (a-z, 0-9, ponto, hífen, sublinhado), ex.: mz-video02-short1.", "ref");
  const existing: any = await YtUpload.findOne({ organization: org, ref }).lean();
  if (existing) {
    if (String(existing.project) !== String(project._id)) throw new FriendlyError("Esta ref já foi usada em outro projeto.", 409, "ref");
    return { created: false, upload: publicUpload(existing) };
  }
  const kind = b.kind === "short" ? "short" : b.kind === "video" ? "video" : null;
  if (!kind) throw bad('kind deve ser "video" ou "short".', "kind");
  const { title, description, tags } = validateMeta(b);
  const conn: any = await YtConnection.findOne({ organization: org, project: project._id }).lean();
  if (!conn || conn.status !== "ativa") throw new FriendlyError("Este projeto não tem canal do YouTube ligado.", 409, "conexao");
  if (!conn.scopes.includes(SCOPES.envio)) throw new FriendlyError("A permissão de enviar vídeos não foi dada no Google. Reconecte o canal.", 409, "conexao");
  const aid = toObjectId(b.asset);
  const asset: any = aid && (await MediaAsset.findOne({ organization: org, _id: aid, kind: "video" }).lean());
  if (!asset) throw notFound("Arquivo de vídeo");
  let after: Date | null = null;
  // Short: "vídeo relacionado" = o longo dele (do after, ou um id do YouTube de vídeo antigo, ex.: Np4rca5QgVo)
  const related = { ref: "", videoId: "" };
  if (b.relatedVideoId !== undefined && b.relatedVideoId !== null && b.relatedVideoId !== "") {
    if (!YT_ID_RE.test(String(b.relatedVideoId))) throw bad("relatedVideoId deve ser o id do vídeo no YouTube (11 caracteres).", "relatedVideoId");
    related.videoId = String(b.relatedVideoId);
  }
  if (kind === "short" && b.after) {
    const parent: any = await YtUpload.findOne({ organization: org, project: project._id, ref: String(b.after).trim().toLowerCase(), auto: true }).lean();
    if (!parent?.publishAt) throw new FriendlyError("Vídeo longo de referência (after) não encontrado neste projeto.", 404, "after");
    after = b.n !== undefined && b.n !== null && b.n !== "" ? parent.publishAt : null;
    related.ref = parent.ref;
    related.videoId ||= parent.videoId || "";
  }
  const now = nowMs();
  const taken = (await YtUpload.find({ organization: org, project: project._id, auto: true, kind, block: "", status: { $ne: "cancelado" }, publishAt: { $gt: new Date(now) } }).select("publishAt").lean<any[]>()).map((x) => x.publishAt);
  const publishAt = schedule(policy, { kind, publishAt: b.publishAt, date: b.date, time: b.time, after, n: b.n, taken }, now);
  const channel: any = await YtChannel.findOne({ organization: org, project: project._id }).sort({ createdAt: -1 }).select("_id").lean();
  if (!channel) throw new FriendlyError("O projeto não tem ficha do canal (YouTube › Canal). Crie a ficha uma vez antes da automação.", 409, "canal");
  const snapshot = { version: policy.version, enabledByName: policy.enabledByName, enabledByEmail: policy.enabledByEmail, enabledAt: policy.enabledAt, declaration: policy.declaration, previewHours: policy.previewHours };
  const checklistBy = `Política de publicação automática v${policy.version} (ligada por ${policy.enabledByName || policy.enabledByEmail || "dono"} em ${policy.enabledAt ? formatDateTimeBR(policy.enabledAt) : "?"})`;
  const video: any = await YtVideo.create({
    organization: org, channel: channel._id, project: project._id, workingTitle: title, chosenTitle: title, format: kind === "short" ? "shorts" : "video", status: "pronto",
    checklistBy, checklistAt: new Date(now), auto: { by: "automacao", ref, policyVersion: policy.version },
  });
  let u: any;
  for (let i = 0; i < 5 && !u; i++) {
    const code = newCode();
    if (await YtUpload.exists({ code, status: { $nin: ["cancelado"] } }).setOptions(cross)) continue;
    try {
      u = await YtUpload.create({
        organization: org, project: project._id, video: video._id, channelId: conn.channelId, asset: asset._id, keepSet: !asset.keep && !asset.post, fileName: asset.originalName || "", bytes: asset.bytes, mime: asset.mime,
        title, description, tags, madeForKids: false, synthetic: true, byName: "Automação (Billy)",
        publishAt, auto: true, policy: snapshot, kind, ref, code, related, previewAt: new Date(publishAt.getTime() - policy.previewHours * HOUR),
      });
    } catch (e) {
      if ((e as any)?.code === 11000) {
        await YtVideo.deleteOne({ organization: org, _id: video._id });
        const again: any = await YtUpload.findOne({ organization: org, ref }).lean();
        if (again) return { created: false, upload: publicUpload(again) };
      }
      throw e;
    }
  }
  if (!u) throw new FriendlyError("Não consegui gerar o código do envio. Tente de novo.", 503);
  if (u.keepSet) await MediaAsset.updateOne({ organization: org, _id: asset._id }, { $set: { keep: true } });
  await audit({ action: "youtube.envio_automatico", organization: org, target: String(u._id), ip, meta: { automatico: true, por: "automação (token de servidor)", ref, kind, publishAt: publishAt.toISOString(), politica: snapshot, madeForKids: false, synthetic: true, project: String(project._id) } });
  kickUploads();
  return { created: true, upload: publicUpload(u) };
}

// ---------- prévia e avisos (o Billy busca e manda no Telegram) ----------
export async function pendingNotices(now = nowMs()) {
  const previews: any[] = await YtUpload.find({ auto: true, status: "enviado", block: "", previewSentAt: null, publishAt: { $gt: new Date(now) }, previewAt: { $lte: new Date(now) } }).setOptions(cross).sort({ publishAt: 1 }).limit(50).lean();
  const problems: any[] = await YtUpload.find({ auto: true, problemSentAt: null, $or: [{ status: { $in: ["falhou", "conferir"] } }, { status: "cancelado", block: "" }, { status: "enviado", error: { $gt: "" } }, { block: { $in: ["manual", "conferir"] } }] }).setOptions(cross).sort({ createdAt: 1 }).limit(50).lean();
  const ids = [...new Set([...previews, ...problems].map((u) => String(u.project)))];
  const projects: any[] = ids.length ? await Project.find({ _id: { $in: ids } }).setOptions(cross).select("name ytAuto organization").lean() : [];
  const pj = (u: any) => projects.find((p) => String(p._id) === String(u.project) && String(p.organization) === String(u.organization));
  return {
    previews: previews.map((u) => ({ id: String(u._id), code: u.code, chatId: normalizePolicy(pj(u)?.ytAuto).previewTo, publishAt: u.publishAt, text: previewText(u, pj(u)?.name || "") })),
    problems: problems.map((u) => ({ id: String(u._id), code: u.code, chatId: normalizePolicy(pj(u)?.ytAuto).previewTo, text: problemText(u, pj(u)?.name || "") })),
  };
}

/** O Billy avisa que mandou (só depois do Telegram aceitar): não repete. */
export async function markNotice(id: unknown, tipo: unknown) {
  const oid = toObjectId(id);
  if (!oid) throw notFound("Envio");
  const field = tipo === "problema" ? "problemSentAt" : tipo === "previa" ? "previewSentAt" : "";
  if (!field) throw bad('tipo deve ser "previa" ou "problema".', "tipo");
  const r = await YtUpload.updateOne({ _id: oid, auto: true, [field]: null }, { $set: { [field]: new Date(nowMs()) } }).setOptions(cross);
  return { ok: true, marked: r.modifiedCount === 1 };
}

// ---------- barrar ----------
/** Tira o agendamento: status sem publishAt. A doc não diz como remover; conferimos lendo de volta. */
async function unschedule(conn: any, u: any): Promise<"barrado" | "conferir"> {
  return withToken(conn, async (t) => {
    const r = await gfetch(`${endpoints().data}/videos?part=status`, {
      method: "PUT", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json; charset=UTF-8" },
      // status inteiro: o que fica de fora em videos.update pode voltar ao padrão (doc oficial)
      body: JSON.stringify({ id: u.videoId, status: { privacyStatus: "private", embeddable: true, publicStatsViewable: true, license: "youtube", selfDeclaredMadeForKids: u.madeForKids, containsSyntheticMedia: u.synthetic } }),
    });
    if (!r.ok) throw await errorOf(r);
    const d = await getJson(`${endpoints().data}/videos`, { part: "status", id: u.videoId }, t);
    const st = d.items?.[0]?.status;
    return st && st.privacyStatus === "private" && !st.publishAt ? "barrado" : "conferir";
  });
}

/**
 * Barra uma publicação automática (pelo código do Telegram ou pelo id). Antes do envio: cancela (nada sobe).
 * Depois: tira o agendamento no YouTube se o canal deu o escopo de alterar vídeo; sem ele, marca "manual".
 */
export async function blockAuto(q: { org?: Org; id?: unknown; code?: unknown; by: string; ip?: string; actor?: any }) {
  const filter: any = { auto: true };
  if (q.org) filter.organization = q.org;
  if (q.code) filter.code = String(q.code).trim().toLowerCase();
  else { const oid = toObjectId(q.id); if (!oid) throw notFound("Envio"); filter._id = oid; }
  const list: any[] = await YtUpload.find(filter).setOptions(cross).sort({ createdAt: -1 }).limit(2).lean();
  if (!list.length) throw notFound("Envio automático");
  if (list.length > 1) throw new FriendlyError("Código repetido em dois envios. Barre pelo ContentHub.", 409);
  const u = list[0];
  if (u.block === "barrado") return { block: "barrado", message: "Já estava barrado.", upload: publicUpload(u) };
  const now = nowMs();
  if (u.publishAt && new Date(u.publishAt).getTime() <= now && u.status === "enviado") throw new FriendlyError("Já passou do horário: o vídeo pode estar público. Tire do ar no YouTube Studio.", 409);
  const stamp = { blockedAt: new Date(now), blockedBy: q.by };
  const org = u.organization;
  let block = "barrado";
  let note = "";
  // ainda não saiu o último pedaço: cancela (o executor perde a trava e para)
  const c = await YtUpload.updateOne({ organization: org, _id: u._id, status: { $in: ["fila", "enviando", "falhou"] }, finalAt: null }, { $set: { status: "cancelado", slot: "", lockId: "", sessionUri: "", finishedAt: new Date(now), block, ...stamp, blockNote: "Barrado antes do envio: nada foi ao YouTube." } });
  if (c.modifiedCount) {
    note = "Barrado antes do envio: nada foi ao YouTube.";
    if (u.keepSet) await MediaAsset.updateOne({ organization: org, _id: u.asset }, { $set: { keep: false } });
  } else if (u.status === "enviado" && u.videoId) {
    const conn: any = await YtConnection.findOne({ organization: org, project: u.project, channelId: u.channelId }).lean();
    if (conn && canManage(conn.scopes || [])) {
      try {
        block = await unschedule(conn, u);
        note = block === "barrado" ? "Agendamento retirado no YouTube: o vídeo fica privado." : "Pedi ao YouTube para tirar o agendamento, mas a leitura de volta não confirmou. Confira no YouTube Studio AGORA.";
      } catch (e) {
        block = "conferir";
        note = `O YouTube recusou tirar o agendamento${e instanceof GoogleError ? ` (${e.reason || e.status})` : ""}. Tire no YouTube Studio AGORA: Visibilidade > Privado.`;
      }
    } else {
      block = "manual";
      note = "O canal não deu permissão de alterar vídeo (falta reconectar com o escopo extra). Tire o agendamento no YouTube Studio: Visibilidade > Privado.";
    }
    await YtUpload.updateOne({ organization: org, _id: u._id }, { $set: { block, ...stamp, blockNote: note, problemSentAt: null } });
  } else {
    // envio em "conferir"/cancelado ou último pedaço já saído: pode existir no canal
    block = u.status === "cancelado" ? "barrado" : "manual";
    note = block === "barrado" ? "Envio já estava cancelado: nada publica." : "O vídeo pode já estar no canal. Confira no YouTube Studio e deixe Privado.";
    await YtUpload.updateOne({ organization: org, _id: u._id }, { $set: { block, ...stamp, blockNote: note, problemSentAt: block === "manual" ? null : u.problemSentAt } });
  }
  await audit({ action: "youtube.automatico_barrado", actor: q.actor, organization: org, target: String(u._id), ip: q.ip, meta: { por: q.by, code: u.code, ref: u.ref, resultado: block, publishAt: u.publishAt } });
  const fresh: any = await YtUpload.findOne({ organization: org, _id: u._id }).lean();
  return { block, message: note, upload: publicUpload(fresh) };
}
