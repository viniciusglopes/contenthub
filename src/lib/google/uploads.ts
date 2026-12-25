/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomBytes } from "node:crypto";
import { open } from "node:fs/promises";
import type { Types } from "mongoose";
import { nowMs } from "@/lib/clock";
import { decrypt, encrypt } from "@/lib/crypto";
import { FriendlyError, notFound } from "@/lib/errors";
import { resolveMedia } from "@/lib/media/store";
import { connectDB } from "@/lib/mongodb";
import { toObjectId } from "@/lib/tenant";
import MediaAsset from "@/models/MediaAsset";
import Organization from "@/models/Organization";
import Post from "@/models/Post";
import { YtVideo } from "@/models/YouTube";
import { YtConnection, YtUpload } from "@/models/YtConnection";
import { UNAVAILABLE, assertConnectEnabled, connectEnabled } from "./client";
import { GoogleError, endpoints, errorOf, friendlyGoogle, getJson, gfetch, myChannel } from "./api";
import { maintain, withToken } from "./connection";
import { loadNumbers } from "./numbers";
import { SCOPES, YT_LIMITS, bytesOf, splitTags, tagsLength } from "./spec";
import { autoStartProblem } from "./auto-guard";

// ENVIO DE VÍDEO (upload retomável do YouTube), sempre PRIVADO e só a pedido do dono da conta.
// Não duplicar: um envio por cartão (índice único); o endereço da sessão é gravado ANTES do primeiro
// byte; toda retomada pergunta ao YouTube onde parou; e, se o último pedaço já saiu e a sessão sumiu,
// procura o vídeo no canal e, na dúvida, para em "conferir" em vez de mandar outra vez.

type Org = Types.ObjectId;
const cross = { crossOrg: true } as any;
/** Múltiplo de 256 KB, exigência do YouTube. */
export const CHUNK = 8 * 1024 * 1024;
const CHUNK_TIMEOUT = 5 * 60_000;
const STALE_MS = 12 * 60_000;
const MAX_ATTEMPTS = 8;
const OPEN = ["fila", "enviando"];

export const publicUpload = (u: any) => ({
  _id: String(u._id), video: String(u.video), status: u.status, title: u.title, fileName: u.fileName, bytes: u.bytes, sent: u.sent, finishing: Boolean(u.finalAt), error: u.error, videoId: u.videoId, privacy: u.privacy,
  byName: u.byName, createdAt: u.createdAt, finishedAt: u.finishedAt, waiting: Boolean(u.runAfter && u.status === "fila"), current: u.slot === "ativo",
  publishAt: u.publishAt || null, auto: Boolean(u.auto), kind: u.kind || "", ref: u.ref || "", code: u.code || "", related: u.related || null, previewSentAt: u.previewSentAt || null, block: u.block || "", blockedAt: u.blockedAt || null, blockedBy: u.blockedBy || "", blockNote: u.blockNote || "",
});

async function card(org: Org, id: unknown): Promise<any> {
  const oid = toObjectId(id);
  const v = oid && (await YtVideo.findOne({ organization: org, _id: oid }).lean());
  if (!v) throw notFound("Vídeo");
  return v;
}

/** O que a aba Enviar mostra: envios do cartão, vídeos da biblioteca do projeto e o canal ligado. */
export async function uploadOptions(org: Org, videoId: unknown) {
  const v = await card(org, videoId);
  const [ups, conn, posts]: [any[], any, any[]] = await Promise.all([
    YtUpload.find({ organization: org, video: v._id }).sort({ createdAt: -1 }).limit(10).lean(),
    YtConnection.findOne({ organization: org, project: v.project }).lean(),
    Post.find({ organization: org, project: v.project }).select("title").sort({ createdAt: -1 }).limit(500).lean(),
  ]);
  const files: any[] = await MediaAsset.find({ organization: org, kind: "video", $or: [{ post: null }, { post: { $in: posts.map((p) => p._id) } }] }).sort({ createdAt: -1 }).limit(60).lean();
  return {
    uploads: ups.map(publicUpload),
    channel: conn ? { id: conn.channelId, title: conn.title, handle: conn.handle, thumb: conn.thumb, status: conn.status, canUpload: (conn.scopes || []).includes(SCOPES.envio) } : null,
    library: files.map((f) => ({ _id: String(f._id), name: posts.find((p) => String(p._id) === String(f.post))?.title || f.originalName || "Vídeo sem nome", bytes: f.bytes, durationMs: f.durationMs, width: f.width, height: f.height, createdAt: f.createdAt })),
  };
}

const bad = (msg: string, field: string) => new FriendlyError(msg, 400, field);

/** Título, descrição e tags dentro das regras do YouTube (serve ao envio manual e ao automático). */
export function validateMeta(b: Record<string, any>) {
  const title = typeof b.title === "string" ? b.title.trim() : "";
  const description = typeof b.description === "string" ? b.description.replace(/\r\n/g, "\n") : "";
  const tags = splitTags(Array.isArray(b.tags) ? b.tags.join(",") : String(b.tags || ""));
  if (!title) throw bad("Escreva o título.", "title");
  if ([...title].length > YT_LIMITS.title) throw bad(`O título passa de ${YT_LIMITS.title} caracteres.`, "title");
  if (/[<>]/.test(title)) throw bad("O YouTube não aceita os sinais < e > no título.", "title");
  if (bytesOf(description) > YT_LIMITS.descriptionBytes) throw bad("A descrição passa do limite do YouTube (5.000 bytes; letra com acento conta 2).", "description");
  if (/[<>]/.test(description)) throw bad("O YouTube não aceita os sinais < e > na descrição.", "description");
  if (tagsLength(tags) > YT_LIMITS.tags) throw bad(`As tags passam de ${YT_LIMITS.tags} caracteres.`, "tags");
  if (/[<>]/.test(tags.join())) throw bad("O YouTube não aceita os sinais < e > nas tags.", "tags");
  return { title, description, tags };
}

export async function createUpload(who: { org: Org; userId: string; name: string }, b: Record<string, any>) {
  const org = who.org;
  await assertConnectEnabled(org);
  const v = await card(org, b.video);
  if (v.status !== "pronto") throw new FriendlyError("Só vídeo marcado Pronto pode ser enviado. Complete o checklist primeiro.", 409);
  const conn: any = await YtConnection.findOne({ organization: org, project: v.project }).lean();
  if (!conn || conn.status !== "ativa") throw new FriendlyError("Este projeto não tem canal do YouTube ligado. Conecte em YouTube › Canal conectado.", 409, "conexao");
  if (!conn.scopes.includes(SCOPES.envio)) throw new FriendlyError("A permissão de enviar vídeos não foi marcada no Google. Reconecte o canal e marque todas as caixas.", 409, "conexao");
  const { title, description, tags } = validateMeta(b);
  if (typeof b.madeForKids !== "boolean") throw bad("Responda se o vídeo é feito para crianças.", "madeForKids");
  if (typeof b.synthetic !== "boolean") throw bad("Responda se o vídeo tem conteúdo alterado ou sintético.", "synthetic");
  if (b.confirm !== true || b.channelId !== conn.channelId) throw bad("Confirme o canal e o envio como privado.", "confirm");
  const aid = toObjectId(b.asset);
  const asset: any = aid && (await MediaAsset.findOne({ organization: org, _id: aid, kind: "video" }).lean());
  if (!asset) throw notFound("Arquivo de vídeo");

  // Envio anterior deste cartão: só libera outro se aquele terminou e a pessoa pediu de novo, sabendo disso.
  const cur: any = await YtUpload.findOne({ organization: org, video: v._id, slot: "ativo" }).lean();
  if (cur) {
    if (OPEN.includes(cur.status)) throw new FriendlyError("Este vídeo já está sendo enviado.", 409);
    if (String(b.again || "") !== String(cur._id)) throw new FriendlyError(cur.status === "enviado" ? "Este vídeo já foi enviado ao canal." : "Confira no YouTube Studio se o vídeo chegou antes de enviar de novo.", 409, "again");
    await YtUpload.updateOne({ organization: org, _id: cur._id, slot: "ativo", status: { $nin: OPEN } }, { $set: { slot: "" } });
  }
  let u: any;
  try {
    u = await YtUpload.create({
      organization: org, project: v.project, video: v._id, channelId: conn.channelId, asset: asset._id, keepSet: !asset.keep && !asset.post, fileName: asset.originalName || "", bytes: asset.bytes, mime: asset.mime,
      title, description, tags, madeForKids: b.madeForKids, synthetic: b.synthetic, by: toObjectId(who.userId), byName: who.name,
    });
  } catch (e) {
    if ((e as any)?.code === 11000) throw new FriendlyError("Este vídeo já está sendo enviado.", 409);
    throw e;
  }
  if (u.keepSet) await MediaAsset.updateOne({ organization: org, _id: asset._id }, { $set: { keep: true } });
  kickUploads();
  return publicUpload(u);
}

/** Solta o arquivo que só estava guardado por causa do envio (a limpeza de 24h apaga), se nenhum outro envio precisa dele. */
async function release(u: any) {
  if (u.keepSet && !(await YtUpload.exists({ organization: u.organization, asset: u.asset, _id: { $ne: u._id }, status: { $in: OPEN } }))) await MediaAsset.updateOne({ organization: u.organization, _id: u.asset }, { $set: { keep: false } });
}

async function load(org: Org, id: unknown): Promise<any> {
  const oid = toObjectId(id);
  const u = oid && (await YtUpload.findOne({ organization: org, _id: oid }).lean());
  if (!u) throw notFound("Envio");
  return u;
}
export async function cancelUpload(org: Org, id: unknown) {
  const u = await load(org, id);
  // depois que o último pedaço sai, o vídeo pode já existir: não dá mais para cancelar por aqui
  const r = await YtUpload.updateOne({ organization: org, _id: u._id, status: { $in: OPEN }, finalAt: null }, { $set: { status: "cancelado", slot: "", lockId: "", sessionUri: "", finishedAt: new Date(nowMs()) } });
  if (!r.modifiedCount) throw new FriendlyError("Este envio não dá mais para cancelar.", 409);
  await release(u);
  return publicUpload(await load(org, id));
}
/** Continua um envio que falhou: mesma sessão, de onde o YouTube parou. */
export async function retryUpload(org: Org, id: unknown) {
  const u = await load(org, id);
  if (u.status !== "falhou") throw new FriendlyError("Este envio não está parado.", 409);
  const v: any = await YtVideo.findOne({ organization: org, _id: u.video }).select("status").lean();
  if (v?.status !== "pronto") throw new FriendlyError("O cartão saiu de Pronto. Complete o checklist e envie de novo.", 409);
  const r = await YtUpload.updateOne({ organization: org, _id: u._id, status: "falhou", slot: "ativo" }, { $set: { status: "fila", attempts: 0, runAfter: null, error: "", finishedAt: null } });
  if (!r.modifiedCount) throw new FriendlyError("Este envio não está parado.", 409);
  if (u.keepSet) await MediaAsset.updateOne({ organization: org, _id: u.asset }, { $set: { keep: true } });
  kickUploads();
  return publicUpload(await load(org, id));
}

// ---------- executor ----------
class Lost extends Error {}
class Permanent extends Error {}

const REASONS: Record<string, string> = {
  uploadLimitExceeded: "O canal atingiu o limite de vídeos do YouTube por dia. Tente amanhã; confirmar o telefone no YouTube aumenta o limite.",
  quotaExceeded: "A cota diária de envios acabou (100 por dia para todo o ContentHub). Tente amanhã.",
  youtubeSignupRequired: "Essa conta Google não tem mais canal no YouTube.",
  invalidTitle: "O YouTube recusou o título.", invalidDescription: "O YouTube recusou a descrição.", invalidTags: "O YouTube recusou as tags.", insufficientPermissions: "Falta a permissão de enviar vídeos. Reconecte o canal e marque todas as caixas.",
};
const validSession = (uri: string) => {
  try {
    const u = new URL(uri);
    return u.origin === new URL(endpoints().upload).origin || (u.protocol === "https:" && u.hostname.endsWith(".googleapis.com"));
  } catch {
    return false;
  }
};

async function run(u: any, lock: string): Promise<void> {
  const org: Org = u.organization;
  const save = async (set: Record<string, unknown>) => {
    const r = await YtUpload.updateOne({ _id: u._id, organization: org, lockId: lock, status: "enviando" }, { $set: { lockedAt: new Date(nowMs()), ...set } });
    if (!r.matchedCount) throw new Lost(); // cancelado, desconectado ou pego por outro processo
    Object.assign(u, set);
  };
  const finish = async (status: string, set: Record<string, unknown> = {}) => save({ status, lockId: "", lockedAt: null, finishedAt: new Date(nowMs()), ...set });
  const complete = async (v: any) => {
    if (!v?.id) throw new GoogleError("rede", 200, "sem_video");
    const privacy = String(v.status?.privacyStatus || "private");
    const unscheduled = u.publishAt && !v.status?.publishAt;
    const error = privacy !== "private" ? "ATENÇÃO: o YouTube informou que este vídeo não está privado. Confira agora no YouTube Studio." : unscheduled ? "ATENÇÃO: o YouTube não devolveu o horário de publicação. Confira o agendamento no YouTube Studio." : "";
    await finish("enviado", { videoId: String(v.id), privacy, sent: u.bytes, sessionUri: "", error });
    await release(u);
  };
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    const conn: any = await YtConnection.findOne({ organization: org, project: u.project, channelId: u.channelId }).lean();
    if (!conn) throw new Permanent("O canal foi desconectado.");
    const put = (token: string, headers: Record<string, string>, body?: Buffer) => gfetch(decrypt(u.sessionUri), { method: "PUT", headers: { Authorization: `Bearer ${token}`, ...headers }, body: body as any, timeoutMs: body ? CHUNK_TIMEOUT : 30_000 });
    const authed = (fn: (t: string) => Promise<Response>) => withToken(conn, async (t) => {
      const r = await fn(t);
      if (r.status === 401) throw await errorOf(r);
      return r;
    });
    const received = (r: Response) => Number(/bytes=0-(\d+)/.exec(r.headers.get("range") || "")?.[1] ?? -1) + 1;

    if (u.auto && !u.finalAt) {
      // ES-0369: a cada volta (inclusive retomada) a política tem de continuar ligada, nada barrado, e o
      // envio tem de acabar antes da hora da prévia (publishAt no passado faz o YouTube publicar NA HORA).
      // Antes do último pedaço o vídeo ainda não existe no YouTube: parar aqui não publica nada.
      const why = await autoStartProblem(u);
      if (why) throw new Permanent(why);
    }
    if (u.sessionUri) {
      // retomada: quem diz quanto chegou é o YouTube
      const r = await authed((t) => put(t, { "Content-Length": "0", "Content-Range": `bytes */${u.bytes}` }));
      if (r.status === 200 || r.status === 201) return await complete(await r.json().catch(() => null));
      if (r.status === 308) await save({ sent: received(r), finalAt: null });
      else if (r.status === 404 || r.status === 410) {
        if (u.finalAt) {
          const found = await findOnChannel(conn, u);
          if (found) return await complete(found);
          return await finish("conferir", { sessionUri: "", error: "O último pedaço foi enviado, mas o YouTube não confirmou. Confira no YouTube Studio se o vídeo chegou antes de enviar de novo." });
        }
        await save({ sessionUri: "", sent: 0 }); // sessão venceu antes do fim: nenhum vídeo foi criado, recomeça
      } else throw await errorOf(r);
    }
    const asset: any = await MediaAsset.findOne({ organization: org, _id: u.asset }).lean();
    const file = asset && resolveMedia(String(org), asset.file);
    fh = file ? await open(file, "r").catch(() => null) : null;
    if (!fh || (await fh.stat()).size !== u.bytes) throw new Permanent("O arquivo de vídeo não existe mais no ContentHub. Envie o arquivo de novo.");
    if (!u.sessionUri) {
      const v: any = await YtVideo.findOne({ organization: org, _id: u.video }).select("status").lean();
      if (v?.status !== "pronto") throw new Permanent("O cartão saiu de Pronto antes do envio. Nada foi enviado.");
      if (!(await connectEnabled(org))) throw new Permanent(UNAVAILABLE);
      const url = `${endpoints().upload}?uploadType=resumable&part=snippet,status&notifySubscribers=false`;
      const meta = JSON.stringify({
        snippet: { title: u.title, description: u.description, tags: u.tags },
        // privacyStatus é fixo: sem ele o YouTube publica o vídeo como PÚBLICO
        status: { privacyStatus: "private", selfDeclaredMadeForKids: u.madeForKids, containsSyntheticMedia: u.synthetic, ...(u.publishAt ? { publishAt: new Date(u.publishAt).toISOString() } : {}) },
      });
      const r = await authed((t) => gfetch(url, { method: "POST", headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Length": String(u.bytes), "X-Upload-Content-Type": u.mime }, body: meta }));
      if (!r.ok) throw await errorOf(r);
      const uri = r.headers.get("location") || "";
      if (!validSession(uri)) throw new GoogleError("rede", r.status, "sem_sessao");
      await save({ sessionUri: encrypt(uri), sessionAt: new Date(nowMs()), sent: 0, finalAt: null });
    }
    const buf = Buffer.alloc(Math.min(CHUNK, u.bytes));
    for (let guard = 0; guard < 5000; guard++) {
      const from = u.sent;
      const size = Math.min(CHUNK, u.bytes - from);
      for (let off = 0; off < size; ) {
        const { bytesRead } = await fh.read(buf, off, size - off, from + off);
        if (!bytesRead) throw new Permanent("O arquivo de vídeo mudou durante o envio. Envie o arquivo de novo.");
        off += bytesRead;
      }
      const last = from + size === u.bytes;
      await save(last ? { finalAt: new Date(nowMs()) } : {});
      const r = await authed((t) => put(t, { "Content-Type": u.mime, "Content-Length": String(size), "Content-Range": `bytes ${from}-${from + size - 1}/${u.bytes}` }, buf.subarray(0, size)));
      if (r.status === 200 || r.status === 201) return await complete(await r.json().catch(() => null));
      if (r.status !== 308) throw r.status === 404 || r.status === 410 ? new GoogleError("rede", r.status, "sessao") : await errorOf(r);
      const sent = received(r);
      if (sent <= from) throw new GoogleError("rede", 308, "sem_avanco");
      await save({ sent, attempts: 0, finalAt: null });
    }
  } catch (e) {
    if (e instanceof Lost) return;
    const net = e instanceof GoogleError && e.kind === "rede";
    const known = net || e instanceof GoogleError || e instanceof Permanent || e instanceof FriendlyError;
    if (!known) console.error("[youtube] envio", String(u._id), e instanceof Error ? e.name : "erro");
    try {
      if ((net || !known) && u.attempts < MAX_ATTEMPTS) return await save({ status: "fila", lockId: "", lockedAt: null, runAfter: new Date(nowMs() + Math.min(15 * 60_000, 5000 * 2 ** u.attempts)) });
      const msg = e instanceof GoogleError ? REASONS[e.reason] || friendlyGoogle(e).message : known ? (e as Error).message : "O envio falhou no servidor. Clique em Continuar envio; se repetir, avise o suporte.";
      await finish("falhou", { error: msg });
    } catch (x) {
      if (!(x instanceof Lost)) throw x;
    }
  } finally {
    await fh?.close().catch(() => {});
  }
}

/** A sessão sumiu depois do último pedaço: procura nos envios recentes do canal um vídeo com o mesmo título, criado depois que a sessão abriu. */
async function findOnChannel(conn: any, u: any): Promise<any> {
  return withToken(conn, async (t) => {
    const ch = await myChannel(t);
    if (!ch?.uploads) return null;
    const pl = await getJson(`${endpoints().data}/playlistItems`, { part: "contentDetails", playlistId: ch.uploads, maxResults: "25" }, t).catch((e) => {
      if (e instanceof GoogleError && e.status === 404) return { items: [] };
      throw e;
    });
    const ids = (pl.items || []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
    if (!ids.length) return null;
    const vids = await getJson(`${endpoints().data}/videos`, { part: "snippet,status", id: ids.join(",") }, t);
    const since = new Date(u.sessionAt).getTime() - 60_000;
    const hits = (vids.items || []).filter((v: any) => v.snippet?.title === u.title && Date.parse(v.snippet?.publishedAt) >= since);
    return hits.length === 1 ? hits[0] : null;
  });
}

/** Um envio por vez na plataforma (memória e banda do servidor). Devolve quantos rodou. */
export async function drainUploads(): Promise<number> {
  await connectDB();
  let n = 0;
  for (; n < 20; n++) {
    const now = nowMs();
    const stale = new Date(now - STALE_MS);
    if (await YtUpload.countDocuments({ status: "enviando", lockedAt: { $gte: stale } }).setOptions(cross)) break;
    const orgs = (await Organization.find({ active: true }).select("_id").lean<any[]>()).map((o) => String(o._id));
    const due: any[] = await YtUpload.find({ $or: [{ status: "fila", $or: [{ runAfter: null }, { runAfter: { $lte: new Date(now) } }] }, { status: "enviando", lockedAt: { $lt: stale } }] }).setOptions(cross).sort({ createdAt: 1 }).limit(100).lean();
    const c = due.find((x) => orgs.includes(String(x.organization)));
    if (!c) break;
    const lock = randomBytes(12).toString("hex");
    const u: any = await YtUpload.findOneAndUpdate({ _id: c._id, organization: c.organization, status: c.status, lockId: c.lockId }, { $set: { status: "enviando", lockId: lock, lockedAt: new Date(now), runAfter: null }, $inc: { attempts: 1 } }, { returnDocument: "after" }).lean();
    if (u) await run(u, lock);
  }
  return n;
}

let busy = false;
let auto = true;
/** Os testes desligam o disparo automático para controlar a fila passo a passo. */
export function setUploadAuto(on: boolean): void {
  auto = on;
}
export function kickUploads(): void {
  if (busy || !auto) return;
  busy = true;
  void drainUploads().catch((e) => console.error("[youtube] fila:", e instanceof Error ? e.name : "erro")).finally(() => { busy = false; });
}

/** Envio que falhou e ninguém retomou em 7 dias: encerra. Arquivo preso a envio já encerrado: solta. */
async function expireFailed() {
  for (const u of await YtUpload.find({ keepSet: true, status: { $in: ["enviado", "cancelado", "conferir"] }, finishedAt: { $lt: new Date(nowMs() - 7 * 86_400_000) } }).setOptions(cross).limit(50).lean<any[]>()) {
    await release(u);
    await YtUpload.updateOne({ _id: u._id, organization: u.organization }, { $set: { keepSet: false } });
  }
  for (const u of await YtUpload.find({ status: "falhou", slot: "ativo", finishedAt: { $lt: new Date(nowMs() - 7 * 86_400_000) } }).setOptions(cross).limit(50).lean<any[]>()) {
    await YtUpload.updateOne({ _id: u._id, organization: u.organization, status: "falhou" }, { $set: { slot: "", sessionUri: "" } });
    await release(u);
  }
}
export async function routine(): Promise<void> {
  await connectDB();
  await maintain(loadNumbers);
  await expireFailed();
}

let timers = false;
/** Laço do servidor: retoma envios a cada 15 s e confere as autorizações de hora em hora. Nunca cria envio. */
export function startYoutubeLoop(): void {
  if (timers) return;
  timers = true;
  setInterval(kickUploads, 15_000).unref?.();
  setInterval(() => void routine().catch((e) => console.error("[youtube] rotina:", e instanceof Error ? e.name : "erro")), 3_600_000).unref?.();
}
