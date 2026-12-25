/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from "node:crypto";
import type { Types } from "mongoose";
import { randomToken, readState, sha256, signState } from "@/lib/auth";
import { nowMs } from "@/lib/clock";
import { decrypt, encrypt } from "@/lib/crypto";
import { FriendlyError, notFound } from "@/lib/errors";
import { assertProject } from "@/lib/orgs";
import { toObjectId } from "@/lib/tenant";
import Project from "@/models/Project";
import { YtConnection, YtPending, YtUpload } from "@/models/YtConnection";
import { type ChannelInfo, GoogleError, type Tokens, endpoints, exchangeCode, friendlyGoogle, myChannel, refreshAccess, revokeToken } from "./api";
import { assertConnectEnabled, connectEnabled, googleClient, noteProblem, redirectUri, requireClient } from "./client";
import { missingExtra, missingScopes, requestedScopes } from "./spec";

// LIGAR UM CANAL A UM PROJETO. Ida: `state` assinado + registro de uso único preso a conta, projeto,
// usuário, sessão e navegador (nonce no cookie) + PKCE. Volta: troca o código, lê o canal e ESPERA a
// pessoa confirmar "é este canal" antes de gravar a conexão.

type Org = Types.ObjectId;
export const OAUTH_COOKIE = "ch_yt_oauth";
export const STATE_TTL_MS = 10 * 60_000;
const CONFIRM_TTL_MS = 15 * 60_000;
const DAY = 86_400_000;
const cross = { crossOrg: true } as any;

export interface Actor { org: Org; userId: string; name: string; /** valor do cookie de sessão */ session: string }

export async function startConnect(a: Actor, projectId: unknown) {
  const project = toObjectId(projectId);
  if (!project) throw notFound("Projeto");
  await assertProject(a.org, project);
  await assertConnectEnabled(a.org);
  const client = await requireClient();
  const nonce = randomToken(24);
  const verifier = randomToken(48);
  const sid = sha256(a.session);
  const old: any[] = await YtPending.find({ organization: a.org, project, user: toObjectId(a.userId) }).lean();
  for (const p of old) await dropPending(p);
  const p: any = await YtPending.create({ organization: a.org, project, user: toObjectId(a.userId), sessionHash: sid, nonceHash: sha256(nonce), verifier: encrypt(verifier), clientId: client.clientId, expiresAt: new Date(nowMs() + STATE_TTL_MS) });
  const state = signState({ t: "yt", pid: String(p._id), org: String(a.org), uid: a.userId, project: String(project), sid }, STATE_TTL_MS, nowMs());
  const u = new URL(endpoints().auth);
  for (const [k, v] of Object.entries({
    client_id: client.clientId, redirect_uri: redirectUri(), response_type: "code", scope: requestedScopes().join(" "), state,
    access_type: "offline", prompt: "consent select_account", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })) u.searchParams.set(k, v);
  return { url: u.toString(), nonce };
}

/** Volta do Google. Devolve só um código de RETURN_MESSAGES e o projeto. */
export async function finishConnect(a: Actor, q: { state: string | null; code: string | null; error: string | null }, nonce: string | undefined): Promise<{ result: string; project: string }> {
  const s = readState<{ t: string; pid: string; org: string; uid: string; project: string; sid: string }>(q.state, nowMs());
  const pid = toObjectId(s?.pid);
  if (!s || s.t !== "yt" || !pid || s.org !== String(a.org) || s.uid !== a.userId || s.sid !== sha256(a.session) || !nonce) return { result: "estado", project: "" };
  // uso único: só a primeira volta acha o registro em "iniciado"
  const p: any = await YtPending.findOneAndUpdate(
    { _id: pid, organization: a.org, project: toObjectId(s.project), user: toObjectId(a.userId), sessionHash: s.sid, nonceHash: sha256(nonce), stage: "iniciado", expiresAt: { $gt: new Date(nowMs()) } },
    { $set: { stage: "usado" } }
  ).lean();
  if (!p) return { result: "estado", project: "" };
  const done = async (result: string) => {
    await YtPending.deleteOne({ _id: pid, organization: a.org });
    return { result, project: s.project };
  };
  if (q.error) return done(q.error === "access_denied" ? "cancelado" : /admin_policy_enforced|org_internal/.test(q.error) ? "bloqueado" : "falhou");
  if (!q.code) return done("falhou");
  if (!(await connectEnabled(a.org))) return done("indisponivel");

  const client = await googleClient();
  if (!client || client.clientId !== p.clientId) return done("config");
  let t: Tokens;
  try {
    t = await exchangeCode(client, q.code, decrypt(p.verifier), redirectUri());
  } catch (e) {
    if (!(e instanceof GoogleError)) throw e;
    if (!/invalid_client|unauthorized_client|deleted_client|redirect_uri_mismatch/.test(e.reason)) return done("falhou");
    await noteProblem(`O Google recusou o cadastro quando um cliente tentou conectar (${e.reason}).`);
    return done("config");
  }
  const existing = await YtConnection.exists({ organization: a.org, project: p.project });
  const discard = async (channelId?: string) => {
    // revogar derruba TODO acesso dessa conta Google ao app: só quando não há conexão que dependa dele
    if (channelId ? !(await channelInUse(channelId)) : !existing) await revokeToken(t.refreshToken || t.accessToken).catch(() => {});
  };
  if (missingScopes(t.scopes).includes("leitura")) { await discard(); return done("permissao"); }
  let ch: ChannelInfo | null;
  try {
    ch = await myChannel(t.accessToken);
  } catch (e) {
    if (!(e instanceof GoogleError)) throw e;
    await discard();
    if (e.kind === "rede") return done("falhou");
    await noteProblem(`O YouTube recusou a leitura do canal (${e.reason || e.status}). Confira se a YouTube Data API v3 e a YouTube Analytics API estão ativadas.`);
    return done("api");
  }
  if (!ch) { await discard(); return done("sem_canal"); }
  if (!t.refreshToken) { await discard(ch.id); return done("sem_renovacao"); }
  await YtPending.updateOne({ _id: pid, organization: a.org }, { $set: {
    stage: "confirmar", verifier: "", refreshToken: encrypt(t.refreshToken), accessToken: encrypt(t.accessToken), accessExpiresAt: new Date(nowMs() + t.expiresIn * 1000),
    refreshExpiresAt: t.refreshExpiresIn ? new Date(nowMs() + t.refreshExpiresIn * 1000) : null, scopes: t.scopes, channel: ch, expiresAt: new Date(nowMs() + CONFIRM_TTL_MS),
  } });
  return { result: "confirmar", project: s.project };
}

const channelInUse = async (channelId: string) => (await YtConnection.countDocuments({ channelId, status: "ativa" }).setOptions(cross)) > 0;

/** Autorização que ninguém confirmou: revoga no Google (se nada depende dela) e apaga. */
async function dropPending(p: any): Promise<void> {
  const r = await YtPending.deleteOne({ _id: p._id, organization: p.organization, stage: { $ne: "gravando" } });
  if (r.deletedCount && p.refreshToken && p.channel?.id && !(await channelInUse(p.channel.id))) await revokeToken(decrypt(p.refreshToken)).catch(() => {});
}

export async function confirmConnect(a: Actor, pendingId: unknown, accept: boolean) {
  const pid = toObjectId(pendingId);
  if (!pid) throw notFound("Autorização");
  const own = { _id: pid, organization: a.org, user: toObjectId(a.userId), sessionHash: sha256(a.session), stage: "confirmar", expiresAt: { $gt: new Date(nowMs()) } };
  const p: any = await YtPending.findOne(own).lean();
  if (!p) throw new FriendlyError("Autorização não encontrada. Ela vale 15 minutos: clique em Conectar com Google de novo.", 404);
  if (!accept) {
    await dropPending(p);
    return { connected: false as const, project: String(p.project) };
  }
  await assertProject(a.org, p.project);
  await assertConnectEnabled(a.org);
  const cur: any = await YtConnection.findOne({ organization: a.org, project: p.project }).lean();
  if (cur && cur.channelId !== p.channel.id) throw new FriendlyError(`Este projeto já está ligado a ${cur.handle || cur.title || "outro canal"}. Desconecte esse canal antes de ligar outro.`, 409);
  const other: any = await YtConnection.findOne({ organization: a.org, channelId: p.channel.id, project: { $ne: p.project } }).lean();
  if (other) {
    const name = (await Project.findOne({ organization: a.org, _id: other.project }).select("name").lean<any>())?.name || "outro";
    throw new FriendlyError(`Este canal já está ligado ao projeto ${name}. Desconecte lá antes de ligar aqui.`, 409);
  }
  const won = await YtPending.updateOne(own, { $set: { stage: "gravando" } });
  if (!won.modifiedCount) throw notFound("Autorização");
  const now = new Date(nowMs());
  try {
    await YtConnection.updateOne({ organization: a.org, project: p.project, channelId: p.channel.id }, { $set: {
      status: "ativa", title: p.channel.title, handle: p.channel.handle, thumb: p.channel.thumb, scopes: p.scopes, clientId: p.clientId,
      refreshToken: p.refreshToken, accessToken: p.accessToken, accessExpiresAt: p.accessExpiresAt, refreshExpiresAt: p.refreshExpiresAt, verifiedAt: now, downAt: null,
      stats: baseStats(p.channel), statsAt: now, statsTryAt: null, connectedBy: toObjectId(a.userId), connectedByName: a.name, connectedAt: now,
    } }, { upsert: true });
  } finally {
    await YtPending.deleteOne({ _id: pid, organization: a.org });
  }
  return { connected: true as const, project: String(p.project), channelId: String(p.channel.id) };
}

export const baseStats = (c: ChannelInfo) => ({ subscribers: c.subscribers, views: c.views, videos: c.videos, period: null, list: [], analyticsError: "", partial: true });

// ---------- leitura para a tela ----------
export function publicConnection(c: any) {
  return {
    status: c.status, title: c.title, handle: c.handle, thumb: c.thumb, channelId: c.channelId, missing: missingScopes(c.scopes || []), extraMissing: missingExtra(c.scopes || []), connectedAt: c.connectedAt, connectedBy: c.connectedByName,
    refreshExpiresAt: c.refreshExpiresAt, downAt: c.downAt, stats: c.stats || null, statsAt: c.statsAt,
  };
}
export async function connectionState(a: Actor, projectId: unknown) {
  const project = toObjectId(projectId);
  if (!project) throw notFound("Projeto");
  await assertProject(a.org, project);
  const [c, p, client, enabled]: [any, any, any, boolean] = await Promise.all([
    YtConnection.findOne({ organization: a.org, project }).lean(),
    YtPending.findOne({ organization: a.org, project, user: toObjectId(a.userId), sessionHash: sha256(a.session), stage: "confirmar", expiresAt: { $gt: new Date(nowMs()) } }).sort({ createdAt: -1 }).lean(),
    googleClient(),
    connectEnabled(a.org),
  ]);
  return {
    available: Boolean(enabled && client && redirectUri()), connection: c ? publicConnection(c) : null,
    pending: p ? { _id: String(p._id), title: p.channel.title, handle: p.channel.handle, thumb: p.channel.thumb, subscribers: p.channel.subscribers, videos: p.channel.videos, missing: missingScopes(p.scopes) } : null,
  };
}

// ---------- token ----------
async function markDown(c: any) {
  // Autorização acabou: token e números saem na hora; nome e @ ficam até 7 dias para a pessoa reconectar.
  await YtConnection.updateOne({ _id: c._id, organization: c.organization, refreshToken: c.refreshToken }, { $set: { status: "caida", downAt: new Date(nowMs()), refreshToken: "", accessToken: "", accessExpiresAt: null, stats: null, statsAt: null } });
}
export const DOWN_MSG = "A conexão com o YouTube caiu. O dono da conta precisa clicar em Reconectar (YouTube › Canal conectado).";

/** Token de acesso válido, renovado no servidor. Conexão revogada vira "caida". */
export async function accessTokenFor(c: any, force = false): Promise<string> {
  if (c.status !== "ativa" || !c.refreshToken) throw new FriendlyError(DOWN_MSG, 409, "conexao");
  if (!force && c.accessToken && c.accessExpiresAt && new Date(c.accessExpiresAt).getTime() - nowMs() > 5 * 60_000) return decrypt(c.accessToken);
  const client = await requireClient();
  let t: Tokens;
  try {
    t = await refreshAccess(client, decrypt(c.refreshToken));
  } catch (e) {
    if (e instanceof GoogleError && e.kind === "recusado" && e.reason === "invalid_grant") {
      await markDown(c);
      throw new FriendlyError(DOWN_MSG, 409, "conexao");
    }
    throw e;
  }
  const set: any = { accessToken: encrypt(t.accessToken), accessExpiresAt: new Date(nowMs() + t.expiresIn * 1000), verifiedAt: new Date(nowMs()) };
  if (t.refreshToken) set.refreshToken = encrypt(t.refreshToken);
  if (t.scopes.length) set.scopes = t.scopes;
  const saved = await YtConnection.updateOne({ _id: c._id, organization: c.organization, refreshToken: c.refreshToken }, { $set: set });
  // reconectado ou desconectado no meio do caminho: não usar um token que saiu daqui
  if (!saved.matchedCount) throw new FriendlyError("A conexão mudou agora há pouco. Atualize a página e tente de novo.", 409, "conexao");
  Object.assign(c, set);
  return t.accessToken;
}

/** Roda `fn` com o token; se o Google disser 401, renova uma vez e repete. */
export async function withToken<T>(c: any, fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await accessTokenFor(c));
  } catch (e) {
    if (!(e instanceof GoogleError) || e.status !== 401 || e.reason === "youtubeSignupRequired") throw e;
    return fn(await accessTokenFor(c, true));
  }
}

// ---------- desconectar ----------
/** Revoga no Google e apaga token, canal e números. `force` apaga daqui mesmo se o Google não responder. */
export async function disconnect(org: Org, projectId: unknown, force: boolean) {
  const project = toObjectId(projectId);
  if (!project) throw notFound("Projeto");
  const c: any = await YtConnection.findOne({ organization: org, project }).lean();
  if (!c) throw notFound("Conexão");
  // o último pedaço de um vídeo está a caminho: cortar agora deixaria um vídeo sem registro
  if (await YtUpload.exists({ organization: org, project, channelId: c.channelId, status: "enviando", finalAt: { $ne: null } })) throw new FriendlyError("Um vídeo está terminando de subir. Espere um minuto e desconecte.", 409);
  let revoked = !c.refreshToken;
  if (c.refreshToken) {
    try {
      await revokeToken(decrypt(c.refreshToken));
      revoked = true;
    } catch (e) {
      if (!(e instanceof GoogleError)) throw e;
      if (!force) throw new FriendlyError("O Google não confirmou a revogação. Tente de novo, ou apague só daqui e remova o acesso em myaccount.google.com/permissions.", 502, "revogar");
    }
  }
  await forget(c);
  return { revoked, channelId: String(c.channelId) };
}
/** Apaga os dados que vieram da API. Do envio fica só o que a pessoa escreveu. */
async function forget(c: any) {
  const org = c.organization;
  await YtConnection.deleteOne({ _id: c._id, organization: org });
  await YtUpload.updateMany({ organization: org, project: c.project, channelId: c.channelId, status: { $in: ["fila", "enviando"] } }, { $set: { status: "cancelado", error: "O canal foi desconectado.", finishedAt: new Date(nowMs()), slot: "", lockId: "" } });
  await YtUpload.updateMany({ organization: org, project: c.project, channelId: c.channelId }, { $set: { videoId: "", sessionUri: "", privacy: "" } });
}

// ---------- rotina ----------
/** A cada dia confirma no Google que cada autorização vale; limpa o que venceu (regra dos 30 dias da API). */
export async function maintain(refreshNumbers: (c: any) => Promise<unknown>): Promise<void> {
  const now = nowMs();
  for (const p of await YtPending.find({ expiresAt: { $lt: new Date(now) } }).setOptions(cross).limit(50).lean<any[]>()) {
    if (p.stage === "gravando" || !p.refreshToken) await YtPending.deleteOne({ _id: p._id, organization: p.organization });
    else await dropPending(p);
  }
  for (const c of await YtConnection.find({ status: "caida", downAt: { $lt: new Date(now - 7 * DAY) } }).setOptions(cross).limit(50).lean<any[]>()) await forget(c);
  // sem confirmação do Google há 29 dias (fora do ar ou cliente trocado): apaga, como a regra manda
  for (const c of await YtConnection.find({ status: "ativa", verifiedAt: { $lt: new Date(now - 29 * DAY) } }).setOptions(cross).limit(50).lean<any[]>()) await markDown(c);
  for (const c of await YtConnection.find({ status: "ativa", verifiedAt: { $lt: new Date(now - DAY) } }).setOptions(cross).sort({ verifiedAt: 1 }).limit(50).lean<any[]>()) {
    try {
      await accessTokenFor(c, true);
      if (!c.statsAt || now - new Date(c.statsAt).getTime() > 20 * DAY) await refreshNumbers(c);
    } catch (e) {
      try { friendlyGoogle(e); } catch { console.error("[youtube] verificação:", e instanceof Error ? e.name : "erro"); }
    }
  }
  await YtConnection.updateMany({ statsAt: { $lt: new Date(now - 29 * DAY) } }, { $set: { stats: null, statsAt: null, title: "", handle: "", thumb: "" } }).setOptions(cross);
}
