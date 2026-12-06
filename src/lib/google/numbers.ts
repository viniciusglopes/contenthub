/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Types } from "mongoose";
import { nowMs } from "@/lib/clock";
import { FriendlyError, notFound } from "@/lib/errors";
import { toObjectId } from "@/lib/tenant";
import { YtConnection } from "@/models/YtConnection";
import { GoogleError, endpoints, friendlyGoogle, getJson, myChannel } from "./api";
import { noteProblem } from "./client";
import { DOWN_MSG, baseStats, publicConnection, withToken } from "./connection";
import { SCOPES } from "./spec";

// NÚMEROS DO CANAL. Custo por atualização: 3 unidades da Data API + 2 consultas da Analytics API.
// CTR de thumbnail não existe na YouTube Analytics API; só nos relatórios em lote da YouTube Reporting API.

export const CACHE_MS = 10 * 60_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

const rowsOf = (d: any): Record<string, any>[] => {
  const heads: string[] = (d?.columnHeaders || []).map((h: any) => h.name);
  return (d?.rows || []).map((r: any[]) => Object.fromEntries(heads.map((h, i) => [h, r[i]])));
};

export async function loadNumbers(c: any): Promise<void> {
  const data = endpoints().data;
  const { ch, videos } = await withToken(c, async (token) => {
    const ch = await myChannel(token);
    if (!ch || ch.id !== c.channelId) throw new FriendlyError("O Google devolveu outro canal. Desconecte e ligue o canal certo.", 409);
    let ids: string[] = [];
    if (ch.uploads) {
      try {
        const pl = await getJson(`${data}/playlistItems`, { part: "contentDetails", playlistId: ch.uploads, maxResults: "25" }, token);
        ids = (pl.items || []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
      } catch (e) {
        // canal sem nenhum vídeo: o YouTube responde que a lista de envios não existe
        if (!(e instanceof GoogleError) || e.status !== 404) throw e;
      }
    }
    const videos: any[] = ids.length ? (await getJson(`${data}/videos`, { part: "snippet,statistics,status", id: ids.join(",") }, token)).items || [] : [];
    return { ch, videos };
  });
  const stats: any = { ...baseStats(ch), partial: false };
  let per: Record<string, any>[] = [];
  if (videos.length && (c.scopes || []).includes(SCOPES.numeros)) {
    const today = isoDay(nowMs());
    const q = { ids: "channel==MINE", endDate: today };
    try {
      await withToken(c, async (token) => {
        const r = rowsOf(await getJson(endpoints().analytics, { ...q, startDate: isoDay(nowMs() - 28 * 86_400_000), metrics: "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,subscribersLost" }, token))[0];
        stats.period = r ? { views: num(r.views), minutes: num(r.estimatedMinutesWatched), avgSeconds: num(r.averageViewDuration), avgPercent: num(r.averageViewPercentage), gained: num(r.subscribersGained), lost: num(r.subscribersLost) } : null;
        per = rowsOf(await getJson(endpoints().analytics, { ...q, startDate: /^\d{4}-\d\d-\d\d/.test(ch.createdAt) ? ch.createdAt.slice(0, 10) : "2005-02-14", dimensions: "video", metrics: "views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage", sort: "-views", maxResults: "200" }, token));
      });
    } catch (e) {
      if (!(e instanceof GoogleError)) throw e;
      if (/accessNotConfigured|SERVICE_DISABLED/i.test(e.reason)) await noteProblem("A YouTube Analytics API não está ativada no projeto do Google: os clientes ficam sem retenção e tempo assistido.");
      stats.analyticsError = "O YouTube não liberou retenção e tempo assistido agora.";
    }
  }
  stats.list = videos.map((v) => {
    const a = per.find((r) => r.video === v.id);
    return { id: String(v.id), title: String(v.snippet?.title || ""), publishedAt: String(v.snippet?.publishedAt || ""), privacy: String(v.status?.privacyStatus || ""), views: num(v.statistics?.viewCount), likes: num(v.statistics?.likeCount), comments: num(v.statistics?.commentCount), minutes: num(a?.estimatedMinutesWatched), avgSeconds: num(a?.averageViewDuration), avgPercent: num(a?.averageViewPercentage) };
  });
  await YtConnection.updateOne({ _id: c._id, organization: c.organization, channelId: c.channelId, status: "ativa" }, { $set: { stats, statsAt: new Date(nowMs()), title: ch.title, handle: ch.handle, thumb: ch.thumb } });
}

/** Atualiza sob demanda. Menos de 10 minutos depois da última vez, devolve o que já está guardado. */
export async function refreshNumbers(org: Types.ObjectId, projectId: unknown) {
  const project = toObjectId(projectId);
  if (!project) throw notFound("Projeto");
  const c: any = await YtConnection.findOne({ organization: org, project }).lean();
  if (!c) throw notFound("Conexão");
  if (c.status !== "ativa") throw new FriendlyError(DOWN_MSG, 409, "conexao");
  const cutoff = new Date(nowMs() - CACHE_MS);
  // quem marca a tentativa primeiro é quem gasta a cota
  const mine = await YtConnection.updateOne({ _id: c._id, organization: org, $or: [{ statsTryAt: null }, { statsTryAt: { $lt: cutoff } }] }, { $set: { statsTryAt: new Date(nowMs()) } });
  if (mine.modifiedCount) {
    try {
      await loadNumbers(c);
    } catch (e) {
      // falhou: libera outra tentativa daqui a 1 minuto
      await YtConnection.updateOne({ _id: c._id, organization: org }, { $set: { statsTryAt: new Date(nowMs() - CACHE_MS + 60_000) } });
      throw friendlyGoogle(e);
    }
  }
  return { cached: !mine.modifiedCount, connection: publicConnection(await YtConnection.findOne({ _id: c._id, organization: org }).lean()) };
}
