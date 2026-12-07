import type { Types } from "mongoose";
import { nowMs } from "@/lib/clock";
import { decrypt } from "@/lib/crypto";
import AiUsage from "@/models/AiUsage";
import ApiCredential from "@/models/ApiCredential";
import { HouseCredential } from "@/models/Platform";
import { limitLevel } from "./areas";
import { SERVICES, isService } from "./catalog";
import { type Count, type KeyUse, type QuotaT, type Reading, dayStart, emptyCount } from "./consumo-spec";
import { monthStart } from "./cost";
import { READERS } from "./providers";
import { PROVIDERS, providerOfService } from "./vozes";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Org = Types.ObjectId;

// CONSUMO DE CADA API. Contagem = as linhas de uso do ContentHub (uso da mesma chave em outro lugar
// não entra). Barra "usado de limite" só com número de verdade: o que o provedor informou (guardado
// com a hora da leitura) ou a cota mensal de voz que o dono cadastrou. Sem isso, não há barra.

const BR = "America/Sao_Paulo";
const CALLS = { $sum: { $ifNull: ["$calls", 1] } }; // linha antiga = 1 pedido
const LIMITED = { $sum: { $cond: [{ $or: [{ $in: ["$kind", ["minuto", "dia", "limite"]] }, { $eq: ["$error", "limite de uso atingido"] }] }, 1, 0] } };
export const COUNT_FIELDS = { calls: CALLS, failed: { $sum: { $cond: ["$ok", 0, 1] } }, limited: LIMITED, units: { $sum: "$units" }, brl: { $sum: "$costBrl" } };
export function addCount(c: Count, r: any, unit: string): Count {
  c.calls += r.calls; c.failed += r.failed; c.limited += r.limited; c.brl += r.brl;
  if (unit && r.units > 0) c.units[unit] = (c.units[unit] || 0) + r.units;
  return c;
}

/** org = chaves próprias da conta; null = chaves da casa, somando todos os clientes. */
async function counts(org: Org | null, from: Date, services?: string[]): Promise<Record<string, Count>> {
  const agg = AiUsage.aggregate([{ $match: { ...(org ? { organization: org, house: false } : { house: true }), at: { $gte: from }, ...(services ? { service: { $in: services } } : {}) } }, { $group: { _id: { s: "$service", u: "$unit" }, ...COUNT_FIELDS } }]);
  if (!org) agg.option({ crossOrg: true } as any);
  const out: Record<string, Count> = {};
  for (const r of await agg) addCount((out[r._id.s] ||= emptyCount()), r, r._id.u);
  return out;
}

export async function consumption(org: Org | null, docs: any[], now = nowMs()): Promise<Record<string, KeyUse>> {
  const keys = docs.filter((d) => isService(d.service));
  const zones = new Map<string, string[]>();
  for (const k of keys) { const tz = SERVICES[k.service].day?.tz || BR; zones.set(tz, [...(zones.get(tz) || []), k.service]); }
  const [month, ...days] = await Promise.all([counts(org, monthStart(now)), ...[...zones].map(([tz, s]) => counts(org, dayStart(tz, now), s))]);
  const today: Record<string, Count> = Object.assign({}, ...days);
  return Object.fromEntries(keys.map((k) => {
    const spec = SERVICES[k.service];
    const m = month[k.service] || emptyCount();
    const at = k.reading?.at ? new Date(k.reading.at) : null;
    const items: Reading["items"] = k.reading?.items || [];
    // a cota já virou depois da leitura: o número velho não vale mais
    const live = items.filter((i) => i.resetsAt === null || i.resetsAt > now).filter(() => at && now - at.getTime() < 86_400_000);
    const quotas: QuotaT[] = live.map((i, n) => ({ id: `${k.service}-${org ? "" : "casa-"}${n}`, service: k.service, house: !org, label: i.label, used: i.used, limit: i.limit, unit: i.unit, level: limitLevel(i.used, i.limit), source: "provedor", at: at!.toISOString() }));
    const voice = providerOfService(k.service);
    if (spec.freeQuota && voice) {
      const creds = k.credentials instanceof Map ? Object.fromEntries(k.credentials) : k.credentials || {};
      const limit = Number(creds.monthlyChars) > 0 ? Number(creds.monthlyChars) : PROVIDERS[voice].freeChars;
      const used = m.units.caracteres || 0;
      quotas.push({ id: `${k.service}-${org ? "" : "casa-"}mes`, service: k.service, house: !org, label: Number(creds.monthlyChars) > 0 ? "Cota do mês cadastrada na chave" : "Cota grátis do mês (padrão do provedor)", used, limit, unit: "caracteres", level: limitLevel(used, limit), source: "contagem", at: null });
    }
    const use: KeyUse = { today: today[k.service] || emptyCount(), month: m, since: dayStart(spec.day?.tz || BR, now).toISOString(), dayOf: spec.day?.text || "horário de Brasília", quotas, text: at && now - at.getTime() < 86_400_000 ? k.reading.text || "" : "", readAt: at?.toISOString() || null, stale: items.length > 0 && live.length === 0 };
    return [k.service, use];
  }));
}

const scopeOf = (org: Org | null, service: string) => (org ? { organization: org, service } : { service });
const modelOf = (org: Org | null): any => (org ? ApiCredential : HouseCredential);
export async function saveReading(org: Org | null, service: string, r: Reading): Promise<void> {
  await modelOf(org).updateOne(scopeOf(org, service), { $set: { reading: { ...r, at: new Date(nowMs()) }, readTried: new Date(nowMs()) } }, { timestamps: false }).catch(() => {});
}

const CACHE_MS = 5 * 60_000;
/** Consulta GRATUITA de saldo/cota de quem oferece. No máximo uma a cada 5 minutos por chave; falha não trava nada. */
export async function refreshReadings(org: Org | null, now = nowMs()): Promise<void> {
  const list: any[] = await modelOf(org).find({ ...(org ? { organization: org } : {}), service: { $in: Object.keys(READERS) }, active: { $ne: false } }).lean();
  await Promise.all(list.map(async (d) => {
    const raw = d.credentials?.apiKey;
    if (!raw) return;
    // marca antes de consultar: duas telas abertas juntas fazem uma consulta só
    const mine = await modelOf(org).updateOne({ ...scopeOf(org, d.service), $or: [{ readTried: null }, { readTried: { $lt: new Date(now - CACHE_MS) } }] }, { $set: { readTried: new Date(now) } }, { timestamps: false });
    if (!mine.modifiedCount) return;
    try {
      const key = { service: d.service, apiKey: decrypt(String(raw)), model: "" };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const r = await Promise.race([READERS[d.service](key, AbortSignal.timeout(5000)), new Promise<null>((ok) => { timer = setTimeout(() => ok(null), 5500); })]).finally(() => clearTimeout(timer));
      if (r) await saveReading(org, d.service, r);
    } catch { /* o provedor não respondeu: fica a última leitura, com a hora dela */ }
  }));
}

/** Uso por API, por rede e por dia (dias de Brasília) no período. */
export async function usageBreakdown(org: Org, from: Date, to: Date) {
  const match = { organization: org, at: { $gte: from, $lt: to } };
  const [area, day]: any[][] = await Promise.all([
    AiUsage.aggregate([{ $match: match }, { $addFields: { areas: { $cond: [{ $gt: [{ $size: { $ifNull: ["$areas", []] } }, 0] }, "$areas", ["sem_rede"]] } } }, { $unwind: "$areas" }, { $group: { _id: { k: "$areas", s: "$service", u: "$unit" }, ...COUNT_FIELDS } }]),
    AiUsage.aggregate([{ $match: match }, { $group: { _id: { k: { $dateToString: { format: "%Y-%m-%d", date: "$at", timezone: "-03:00" } }, s: "$service", u: "$unit" }, ...COUNT_FIELDS } }]),
  ]);
  const fold = (rows: any[]) => {
    const out = new Map<string, { key: string; service: string } & Count>();
    for (const r of rows) {
      const id = `${r._id.k}|${r._id.s}`;
      if (!out.has(id)) out.set(id, { key: r._id.k, service: r._id.s, ...emptyCount() });
      addCount(out.get(id)!, r, r._id.u);
    }
    return [...out.values()];
  };
  return { byArea: fold(area).sort((a, b) => b.calls - a.calls), byDay: fold(day).sort((a, b) => b.key.localeCompare(a.key) || b.calls - a.calls) };
}
