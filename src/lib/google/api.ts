/* eslint-disable @typescript-eslint/no-explicit-any */
import { FriendlyError } from "@/lib/errors";

// Conversa com o Google (OAuth, YouTube Data API v3, YouTube Analytics API).
// Regra da casa: token e segredo só vão em cabeçalho ou corpo, nunca em URL, log ou mensagem de erro.

const OFFICIAL = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
  data: "https://www.googleapis.com/youtube/v3",
  upload: "https://www.googleapis.com/upload/youtube/v3/videos",
  analytics: "https://youtubeanalytics.googleapis.com/v2/reports",
};
type Endpoints = typeof OFFICIAL;

/** Endereços do Google. Fora de produção, GOOGLE_FAKE_URL aponta para o simulador local (tests/google-fake.ts). */
export function endpoints(): Endpoints {
  // Em produção este bloco não existe: o build troca NODE_ENV por uma constante e descarta o resto.
  if (process.env.NODE_ENV !== "production") {
    const fake = process.env.GOOGLE_FAKE_URL || "";
    if (/^http:\/\/127\.0\.0\.1:\d+$/.test(fake))
      return { auth: `${fake}/auth`, token: `${fake}/token`, revoke: `${fake}/revoke`, data: `${fake}/youtube/v3`, upload: `${fake}/upload/youtube/v3/videos`, analytics: `${fake}/v2/reports` };
  }
  return OFFICIAL;
}

export class GoogleError extends Error {
  /** rede: sem resposta, 5xx ou 429 (vale tentar de novo) */
  constructor(public kind: "rede" | "recusado", public status: number, public reason: string) {
    super(`Google ${status} ${reason}`);
    this.name = "GoogleError";
  }
}

const safeReason = (v: unknown) => String(v || "").replace(/[^\w.-]/g, "").slice(0, 60);

export async function gfetch(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs = 20_000, ...rest } = init;
  try {
    return await fetch(url, { ...rest, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new GoogleError("rede", 0, "sem_resposta");
  }
}

export async function errorOf(res: Response): Promise<GoogleError> {
  const body: any = await res.json().catch(() => null);
  const e = body?.error;
  const reason = typeof e === "string" ? e : e?.errors?.[0]?.reason || e?.details?.find?.((d: any) => d?.reason)?.reason || e?.status || "";
  // cota e limite de taxa também podem vir em 403
  const rate = /^(rateLimitExceeded|userRateLimitExceeded|backendError)$/.test(String(reason));
  return new GoogleError(res.status >= 500 || res.status === 429 || rate ? "rede" : "recusado", res.status, safeReason(reason));
}

async function form(url: string, data: Record<string, string>): Promise<any> {
  const res = await gfetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(data).toString() });
  if (!res.ok) throw await errorOf(res);
  return res.json().catch(() => ({}));
}

export interface Client { clientId: string; clientSecret: string }
export interface Tokens { accessToken: string; expiresIn: number; refreshToken: string; refreshExpiresIn: number | null; scopes: string[] }
const tokens = (d: any): Tokens => {
  if (!d?.access_token) throw new GoogleError("recusado", 200, "sem_token");
  return { accessToken: String(d.access_token), expiresIn: Number(d.expires_in) || 3600, refreshToken: String(d.refresh_token || ""), refreshExpiresIn: Number(d.refresh_token_expires_in) || null, scopes: String(d.scope || "").split(" ").filter(Boolean) };
};

export const exchangeCode = async (c: Client, code: string, verifier: string, redirectUri: string) =>
  tokens(await form(endpoints().token, { client_id: c.clientId, client_secret: c.clientSecret, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirectUri }));
export const refreshAccess = async (c: Client, refreshToken: string) =>
  tokens(await form(endpoints().token, { client_id: c.clientId, client_secret: c.clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }));

/** Revoga no Google. Token que já não valia (invalid_token) conta como revogado. */
export async function revokeToken(token: string): Promise<void> {
  try {
    await form(endpoints().revoke, { token });
  } catch (e) {
    if (e instanceof GoogleError && e.kind === "recusado" && e.reason === "invalid_token") return;
    throw e;
  }
}

export async function getJson(base: string, params: Record<string, string>, accessToken: string): Promise<any> {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await gfetch(u.toString(), { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw await errorOf(res);
  return res.json().catch(() => ({}));
}

export interface ChannelInfo { id: string; title: string; handle: string; thumb: string; subscribers: number | null; views: number; videos: number; uploads: string; createdAt: string }
/** O canal que a pessoa escolheu na tela do Google (1 unidade da cota), ou null se a conta não tem canal. */
export async function myChannel(accessToken: string): Promise<ChannelInfo | null> {
  let d: any;
  try {
    d = await getJson(`${endpoints().data}/channels`, { part: "snippet,statistics,contentDetails", mine: "true" }, accessToken);
  } catch (e) {
    if (e instanceof GoogleError && e.reason === "youtubeSignupRequired") return null;
    throw e;
  }
  const c = d.items?.[0];
  if (!c?.id) return null;
  const thumb = String(c.snippet?.thumbnails?.medium?.url || c.snippet?.thumbnails?.default?.url || "");
  return {
    id: String(c.id), title: String(c.snippet?.title || ""), handle: String(c.snippet?.customUrl || ""), thumb: /^(https:\/\/|http:\/\/127\.0\.0\.1:)/.test(thumb) ? thumb : "",
    subscribers: c.statistics?.hiddenSubscriberCount === true ? null : Number(c.statistics?.subscriberCount ?? 0), views: Number(c.statistics?.viewCount ?? 0), videos: Number(c.statistics?.videoCount ?? 0),
    uploads: String(c.contentDetails?.relatedPlaylists?.uploads || ""), createdAt: String(c.snippet?.publishedAt || ""),
  };
}

/** Erro do Google em português, sem o corpo da resposta. */
export function friendlyGoogle(e: unknown): FriendlyError {
  if (e instanceof FriendlyError) return e;
  if (!(e instanceof GoogleError)) throw e;
  if (e.kind === "rede") return new FriendlyError("O Google não respondeu agora. Tente de novo em alguns minutos.", 502);
  if (/quota|dailyLimit/i.test(e.reason)) return new FriendlyError("A cota diária do YouTube acabou. Ela volta à meia-noite do horário do Pacífico (madrugada no Brasil).", 429);
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(e.reason)) return new FriendlyError("A ligação com o YouTube está com um problema do nosso lado. Avise o suporte do ContentHub.", 409);
  if (/invalid_client|unauthorized_client|deleted_client/.test(e.reason)) return new FriendlyError("A ligação com o YouTube está com um problema do nosso lado. Avise o suporte do ContentHub.", 409);
  return new FriendlyError(`O YouTube recusou o pedido${e.reason ? ` (${e.reason})` : ""}.`, 409);
}
