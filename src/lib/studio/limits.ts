import { randomUUID } from "node:crypto";
import type { Types } from "mongoose";
import { FriendlyError } from "@/lib/errors";
import AiUsage from "@/models/AiUsage";
import ApiCredential from "@/models/ApiCredential";
import Organization from "@/models/Organization";
import { AiLock, AiReserve, HouseCredential } from "@/models/Platform";
import StudioJob from "@/models/StudioJob";
import { AREAS, AREA_KEYS, type Area, type LimitT, isArea, limitLevel } from "./areas";
import { SERVICES, isService } from "./catalog";
import { type Budget, brl, monthStart, settings, usdBrl } from "./cost";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Org = Types.ObjectId;

// LIMITES EM REAIS (por IA e por área) E RESERVA ANTES DE CADA CHAMADA PAGA.
// Gasto = soma de costBrl das linhas de uso do mês (o mesmo número do relatório, cotação de cada
// dia, mês de Brasília como o teto). A estimativa vira real pela cotação de hoje.
// Post para duas redes conta inteiro nas duas. Linha antiga, sem área, conta em "sem rede definida".
// Simultâneas: conferir e reservar acontece dentro de uma trava no banco, então duas gerações ao
// mesmo tempo nunca usam o mesmo saldo. O que está na fila (StudioJob) também conta como reservado.

const LOCK = "ia-reserva";
const LOCK_MS = 15_000;
export async function withLimitLock<T>(fn: () => Promise<T>): Promise<T> {
  const token = randomUUID();
  const giveUp = Date.now() + 12_000;
  for (;;) {
    const now = Date.now();
    try {
      await AiLock.updateOne({ _id: LOCK, until: { $lt: new Date(now) } }, { $set: { token, until: new Date(now + LOCK_MS) } }, { upsert: true });
      break;
    } catch (e: any) {
      if (e?.code !== 11000) throw e; // 11000 = outra geração está com a trava
      if (now > giveUp) throw new FriendlyError("Muitas gerações com IA ao mesmo tempo. Tente de novo em alguns segundos.", 503, "limite");
      await new Promise((r) => setTimeout(r, 15 + Math.random() * 40));
    }
  }
  try {
    return await fn();
  } finally {
    await AiLock.updateOne({ _id: LOCK, token }, { $set: { until: new Date(0) } }).catch(() => {});
  }
}

const areaMatch = (a: string) => (a === "sem_rede" ? { $or: [{ areas: "sem_rede" }, { areas: { $exists: false } }, { areas: { $size: 0 } }] } : { areas: a });
async function spent(match: Record<string, unknown>, cross = false): Promise<{ usd: number; brl: number }> {
  const agg = AiUsage.aggregate([{ $match: { ...match, at: { $gte: monthStart() } } }, { $group: { _id: null, usd: { $sum: "$costUsd" }, brl: { $sum: "$costBrl" } } }]);
  if (cross) agg.option({ crossOrg: true } as any);
  const r = await agg;
  return { usd: r[0]?.usd ?? 0, brl: r[0]?.brl ?? 0 };
}

export interface KeyRef { service: string; house: boolean; limitBrl: number | null }
interface Scope { kind: "teto" | "ia" | "area"; id: string; limit: number; label: string }
const keyMatch = (org: Org, k: KeyRef) => (k.house ? { service: k.service, house: true } : { organization: org, service: k.service, house: false });

/** Reservado e ainda não gasto, em dólar: chamadas no ar + trabalhos na fila (o maior dos dois, por trabalho). */
async function committed(org: Org, s: Scope, key: KeyRef | null, mine: unknown): Promise<number> {
  const cross = s.kind === "ia" && Boolean(key?.house);
  const [live, jobQ]: [any[], any] = [
    await AiReserve.find({ until: { $gt: new Date() }, ...(cross ? {} : { org }), ...(s.kind === "ia" ? { service: key!.service, house: key!.house } : s.kind === "area" ? { areas: s.id } : {}) }).lean(),
    StudioJob.find({ ...(cross ? {} : { organization: org }), status: { $in: ["queued", "running", "waiting"] }, estimateUsd: { $gt: 0 } }).select("estimateUsd spentUsd input.areas input.reserva"),
  ];
  if (cross) jobQ.setOptions({ crossOrg: true });
  const open: any[] = (await jobQ.lean()).filter((j: any) => String(j._id) !== String(mine || "") && (s.kind !== "area" || (j.input?.areas || ["sem_rede"]).includes(s.id)));
  let left = (j: any) => Math.max(0, (j.estimateUsd || 0) - (j.spentUsd || 0));
  if (s.kind === "ia") {
    const agg = AiUsage.aggregate([{ $match: { ...(cross ? {} : { organization: org }), job: { $in: open.map((j) => j._id) }, service: key!.service, house: key!.house } }, { $group: { _id: "$job", usd: { $sum: "$costUsd" } } }]);
    if (cross) agg.option({ crossOrg: true } as any);
    const done = new Map((open.length ? await agg : []).map((r: any) => [String(r._id), r.usd as number]));
    left = (j) => Math.max(0, (j.input?.reserva || []).filter((l: any) => l.service === key!.service && Boolean(l.house) === key!.house).reduce((n: number, l: any) => n + (l.usd || 0), 0) - (done.get(String(j._id)) || 0));
  }
  const byJob = new Map<string, number>();
  let total = 0;
  for (const r of live) {
    if (r.job) byJob.set(String(r.job), (byJob.get(String(r.job)) || 0) + r.usd);
    else total += r.usd;
  }
  for (const j of open) byJob.set(String(j._id), Math.max(left(j), byJob.get(String(j._id)) || 0));
  for (const v of byJob.values()) total += v;
  return total;
}

export interface Need { org: Org; key: KeyRef; areas: Area[]; usd: number; job?: unknown; skipCap?: boolean }
/** Por que este gasto NÃO cabe (texto curto para a tela), ou "" quando cabe. Custo zero sempre cabe. */
export async function whyNot(n: Need): Promise<string> {
  if (!(n.usd > 0)) return "";
  const [o, cfg, fx]: [any, any, any] = [await Organization.findById(n.org).select("ai studio").lean(), await settings(), await usdBrl()];
  const scopes: Scope[] = [];
  if (!n.skipCap) scopes.push({ kind: "teto", id: "teto", label: "teto mensal da conta", limit: typeof o?.studio?.capUsd === "number" && o.studio.capUsd >= 0 ? o.studio.capUsd : cfg.capUsd });
  if (typeof n.key.limitBrl === "number") scopes.push({ kind: "ia", id: n.key.service, label: n.key.house ? "limite da chave da casa" : "limite desta IA", limit: n.key.limitBrl });
  for (const a of n.areas) if (typeof o?.ai?.areaLimits?.[a] === "number") scopes.push({ kind: "area", id: a, label: `limite de ${AREAS[a]}`, limit: o.ai.areaLimits[a] });
  for (const s of scopes) {
    const used = await spent(s.kind === "ia" ? keyMatch(n.org, n.key) : { organization: n.org, ...(s.kind === "area" ? areaMatch(s.id) : {}) }, s.kind === "ia" && n.key.house);
    const want = (await committed(n.org, s, n.key, n.job)) + n.usd;
    if (s.kind === "teto" ? used.usd + want > s.limit + 1e-9 : used.brl + want * fx.rate > s.limit + 1e-9)
      // o total da chave da casa soma outros clientes: o valor não aparece para a conta
      return s.kind === "ia" && n.key.house ? "limite do mês da chave da casa atingido" : `não cabe no ${s.label} (${brl(s.kind === "teto" ? s.limit * fx.rate : s.limit)} por mês, usado ${brl(s.kind === "teto" ? used.usd * fx.rate : used.brl)}; esta geração custaria cerca de ${brl(n.usd * fx.rate)})`;
  }
  return "";
}

/** Confere e reserva de uma vez. Devolve o id da reserva, ou o motivo de não caber. */
export async function reserve(n: Need, ms: number): Promise<{ id: unknown; problem: string }> {
  if (!(n.usd > 0)) return { id: null, problem: "" };
  return withLimitLock(async () => {
    const problem = await whyNot(n);
    if (problem) return { id: null, problem };
    const r: any = await AiReserve.create({ org: n.org, service: n.key.service, house: n.key.house, areas: n.areas, usd: n.usd, job: n.job || null, until: new Date(Date.now() + ms + 60_000) });
    return { id: r._id, problem: "" };
  });
}
export const release = (ids: unknown[]) => (ids.length ? AiReserve.deleteMany({ _id: { $in: ids } }).then(() => {}, () => {}) : Promise.resolve());

/** Trabalho inteiro (várias linhas, talvez na mesma IA): a soma precisa caber por IA e por área. */
export async function assertPlanFits(org: Org, areas: Area[], lines: { usd: number; key: KeyRef }[]): Promise<void> {
  const total = lines.reduce((n, l) => n + l.usd, 0);
  const byKey = new Map<string, { usd: number; key: KeyRef }>();
  for (const l of lines) { const id = `${l.key.service}:${l.key.house}`; byKey.set(id, { key: l.key, usd: (byKey.get(id)?.usd || 0) + l.usd }); }
  const checks: Need[] = [...[...byKey.values()].map((k) => ({ org, key: k.key, areas: [] as Area[], usd: k.usd, skipCap: true })), { org, key: { service: "", house: false, limitBrl: null }, areas, usd: total, skipCap: true }];
  for (const c of checks) {
    const why = await whyNot(c);
    if (why) throw new FriendlyError(`${c.key.service ? `${SERVICES[c.key.service].label}: ` : ""}${why}. Veja os limites em Hub de IA › Chaves de IA.`, 402, "limite");
  }
}

/** Gasto do mês por chave própria (ou da casa, somando todos os clientes). */
export async function spentByKey(org: Org | null): Promise<Record<string, number>> {
  const agg = AiUsage.aggregate([{ $match: { ...(org ? { organization: org, house: false } : { house: true }), at: { $gte: monthStart() } } }, { $group: { _id: "$service", brl: { $sum: "$costBrl" } } }]);
  if (!org) agg.option({ crossOrg: true } as any);
  return Object.fromEntries((await agg).map((r: any) => [r._id, r.brl]));
}
export async function spentByArea(org: Org): Promise<Record<Area, number>> {
  const rows: any[] = await AiUsage.aggregate([
    { $match: { organization: org, at: { $gte: monthStart() } } },
    { $project: { costBrl: 1, areas: { $cond: [{ $gt: [{ $size: { $ifNull: ["$areas", []] } }, 0] }, "$areas", ["sem_rede"]] } } },
    { $unwind: "$areas" }, { $group: { _id: "$areas", brl: { $sum: "$costBrl" } } },
  ]);
  return Object.fromEntries(AREA_KEYS.map((a) => [a, rows.find((r) => r._id === a)?.brl ?? 0])) as Record<Area, number>;
}

const item = (kind: LimitT["kind"], id: string, label: string, spentBrl: number, limitBrl: number): LimitT => ({ kind, id, label, spentBrl, limitBrl, level: limitLevel(spentBrl, limitBrl) });
const keyLimits = (kind: "ia" | "casa", docs: any[], used: Record<string, number>) =>
  docs.filter((d) => isService(d.service) && typeof d.limitBrl === "number").map((d) => item(kind, d.service, `${SERVICES[d.service].label}${kind === "casa" ? " (chave da casa)" : ""}`, used[d.service] || 0, d.limitBrl));

/** Tudo que tem limite nesta conta, com o nível do aviso. As chaves da casa só para o administrador. */
export async function limitsOf(org: Org, budget: Budget, withHouse: boolean): Promise<LimitT[]> {
  const [o, keys, byKey, byArea, house, houseUsed]: [any, any[], any, any, any[], any] = await Promise.all([
    Organization.findById(org).select("ai").lean(), ApiCredential.find({ organization: org }).select("service limitBrl").lean(), spentByKey(org), spentByArea(org),
    withHouse ? HouseCredential.find({}).select("service limitBrl").lean() : [], withHouse ? spentByKey(null) : {},
  ] as any) as any;
  return [
    item("teto", "teto", "Teto geral da conta", budget.spentUsd * budget.fx.rate, budget.capUsd * budget.fx.rate),
    ...keyLimits("ia", keys, byKey),
    ...Object.entries(o?.ai?.areaLimits || {}).filter(([a, v]) => isArea(a) && typeof v === "number").map(([a, v]) => item("area", a, AREAS[a as Area], byArea[a], v as number)),
    ...keyLimits("casa", house, houseUsed),
  ];
}
