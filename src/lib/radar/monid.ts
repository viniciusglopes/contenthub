/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Types } from "mongoose";
import { nowMs } from "@/lib/clock";
import { decrypt } from "@/lib/crypto";
import { FriendlyError } from "@/lib/errors";
import { dayKeyBR } from "@/lib/studio/cost";
import ApiCredential from "@/models/ApiCredential";
import { RadarMeter } from "@/models/Radar";
import { MONID_CAP_USD, type RadarNetwork } from "./spec";

// MONID (api.monid.ai): agregador pago que consulta TikTok e Instagram. NÃO é fonte oficial das redes:
// pode parar ou mudar sem aviso. A chave é da conta (Configurações › APIs, serviço "monid"), fica
// criptografada e nunca vai para a tela, para o log nem para o endereço do arquivo de resposta.
// Gasto: cada busca reserva antes e acerta depois com o custo que a resposta informa. No teto do mês, para.

export const MONID_SERVICE = "monid";
const API = "https://api.monid.ai/v1";
const FILES_HOST = "sfs.monid.ai";
const MAX_BYTES = 8_000_000;
/** Preço visto em 20/12/2026: US$ 0,00188 por busca. Reserva um pouco acima. */
export const HOLD_USD = 0.002;

type Org = Types.ObjectId;
export type MonidFetch = (url: string, init?: RequestInit) => Promise<Response>;
let override: MonidFetch | null = null;
export function setMonidFetch(f: MonidFetch | null): void {
  override = f;
}
const doFetch: MonidFetch = (url, init) => (override || fetch)(url, { cache: "no-store", ...init });

export const capUsd = (): number => {
  const raw = process.env.RADAR_MONID_TETO_USD;
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 ? n : MONID_CAP_USD;
};
const monthKey = () => `monid:${dayKeyBR(nowMs()).slice(0, 7)}`;

export async function monidKey(org: Org): Promise<string | null> {
  const c: any = await ApiCredential.findOne({ organization: org, service: MONID_SERVICE, active: true }).lean();
  return c?.credentials?.apiKey ? decrypt(String(c.credentials.apiKey)) : null;
}

export async function monidSpend(org: Org): Promise<{ usd: number; capUsd: number; calls: number }> {
  const m: any = await RadarMeter.findOne({ organization: org, key: monthKey() }).lean();
  return { usd: (m?.usd || 0) + (m?.held || 0), capUsd: capUsd(), calls: m?.calls || 0 };
}

/** Garante o contador (duas criações ao mesmo tempo: o índice único recusa uma, e está certo). */
export async function ensureMeter(org: Org, key: string): Promise<void> {
  await RadarMeter.updateOne({ organization: org, key }, { $setOnInsert: { organization: org, key } }, { upsert: true }).catch((e: any) => {
    if (e?.code !== 11000) throw e;
  });
}

export class MonidCap extends Error {}

/** Conferir e reservar é UMA operação no banco: duas buscas juntas nunca usam o mesmo saldo. */
async function hold(org: Org, key: string): Promise<void> {
  await ensureMeter(org, key);
  const r = await RadarMeter.updateOne({ organization: org, key, $expr: { $lte: [{ $add: ["$usd", "$held", HOLD_USD] }, capUsd()] } }, { $inc: { held: HOLD_USD } });
  if (!r.modifiedCount) throw new MonidCap("teto");
}
const settle = (org: Org, key: string, usd: number) => RadarMeter.updateOne({ organization: org, key }, { $inc: { held: -HOLD_USD, usd, calls: 1 } });

const bad = (m: string, status = 502) => new FriendlyError(m, status);

async function readJson(res: Response): Promise<any> {
  if (Number(res.headers.get("content-length") || 0) > MAX_BYTES) throw bad("A Monid devolveu uma resposta grande demais.");
  const text = await res.text();
  if (text.length > MAX_BYTES) throw bad("A Monid devolveu uma resposta grande demais.");
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const WAITING = /^(PENDING|QUEUED|RUNNING|PROCESSING|READY|STARTED|IN_PROGRESS)$/i;

const ENDPOINTS = {
  tiktok: { path: "/tiktok/search-keyword", params: (q: string, _lang: string, region: string) => ({ query: q, date_posted: "this-week", sort_by: "most-liked", region, trim: "true" }) },
  instagram: { path: "/instagram/search-reels", params: (q: string, lang: string, region: string) => ({ query: q, date_posted: "last-month", language: lang, region }) },
} as const;

/** Uma busca paga. Devolve o conteúdo da fonte (ou lança com mensagem pronta para a tela). */
export async function monidSearch(org: Org, apiKey: string, network: Exclude<RadarNetwork, "youtube">, theme: { query: string; lang: string; region: string }, pollMs = 3_000): Promise<any> {
  const key = monthKey();
  const ep = ENDPOINTS[network];
  const auth = { Authorization: `Bearer ${apiKey}`, "User-Agent": "contenthub" };
  await hold(org, key);
  // sem resposta não dá para saber se cobrou: conta como cobrado. Recusa (4xx) e erro informado saem grátis.
  let cost = HOLD_USD;
  try {
    let res: Response;
    try {
      res = await doFetch(`${API}/run`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ provider: "scrapecreators", endpoint: ep.path, input: { queryParams: ep.params(theme.query, theme.lang, theme.region) } }), signal: AbortSignal.timeout(60_000), redirect: "error" });
    } catch {
      throw bad("A Monid não respondeu. Tente de novo mais tarde.");
    }
    if (!res.ok) {
      if (res.status < 500) cost = 0;
      if (res.status === 401 || res.status === 403) throw bad("A Monid recusou a chave. Confira em Configurações › APIs.", 400);
      if (res.status === 402) throw bad("O saldo da Monid acabou. Recarregue na conta da Monid.", 402);
      if (res.status === 429) throw bad("A Monid pediu para esperar (muitos pedidos). Tente de novo mais tarde.", 429);
      throw bad(`A Monid devolveu erro (${res.status}). Tente de novo mais tarde.`);
    }
    let run = await readJson(res);
    for (let i = 0; i < 15 && run?.runId && WAITING.test(String(run.status)); i++) {
      await sleep(pollMs);
      const r = await doFetch(`${API}/runs/${encodeURIComponent(String(run.runId))}`, { headers: auth, signal: AbortSignal.timeout(20_000), redirect: "error" }).catch(() => null);
      if (!r?.ok) throw bad("A Monid não entregou a busca a tempo. Tente de novo mais tarde.");
      run = await readJson(r);
    }
    const informed = run?.cost?.value;
    if (typeof informed === "number" && Number.isFinite(informed) && informed >= 0 && (run.cost.currency ?? "USD") === "USD") cost = informed;
    if (run?.status !== "COMPLETED" || (run?.providerResponse?.httpStatus ?? 200) >= 400) throw bad("A busca na Monid falhou. Tente de novo mais tarde.");
    let out = run.output;
    const link = out?.data?.download_link;
    if (typeof link === "string") {
      // resposta grande vem num arquivo: só do endereço conhecido, sem mandar a chave e sem seguir desvio
      const u = URL.canParse(link) ? new URL(link) : null;
      if (!u || u.protocol !== "https:" || u.host !== FILES_HOST || u.username) throw bad("A Monid mandou a resposta por um endereço desconhecido. Nada foi baixado.");
      const f = await doFetch(u.toString(), { headers: { "User-Agent": "contenthub" }, signal: AbortSignal.timeout(40_000), redirect: "error" }).catch(() => null);
      if (!f?.ok) throw bad("Não deu para baixar a resposta da Monid. Tente de novo mais tarde.");
      out = await readJson(f);
    }
    if (!out || typeof out !== "object") throw bad("A Monid devolveu uma resposta que não deu para ler.");
    return out;
  } finally {
    await settle(org, key, cost);
  }
}
