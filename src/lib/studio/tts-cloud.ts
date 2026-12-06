import type { Types } from "mongoose";
import { type Cred, resolveChain } from "./chain";
import { recordUsage, voiceQuota } from "./cost";
import { type CloudProvider, PROVIDERS, type QuotaState } from "./vozes";

type Org = Types.ObjectId;

// VOZ NA NUVEM (Azure, Google) no lado do servidor: qual chave a organização usa (a PRÓPRIA,
// cadastrada por ela em Hub de IA › Chaves de IA; a da casa só se o administrador liberou a voz da casa
// para esta conta) e quanto da cota grátis do mês (e do limite da conta) já foi.

export async function cloudCredFor(org: Org, provider: CloudProvider): Promise<Cred | null> {
  const list = await resolveChain(org, "voz");
  return list.find((c) => c.service === PROVIDERS[provider].service) || null;
}

export interface CloudStatus { provider: CloudProvider; configured: boolean; house: boolean; region: string; quota: QuotaState | null }
export async function cloudStatus(org: Org, provider: CloudProvider): Promise<CloudStatus> {
  const c = await cloudCredFor(org, provider);
  if (!c) return { provider, configured: false, house: false, region: "", quota: null };
  return { provider, configured: true, house: c.house, region: c.extra.region || "", quota: await voiceQuota(org, c.service, c.house, c.extra.monthlyChars) };
}

/** A chave para narrar um vídeo, ou o motivo de seguir no edge-tts. */
export async function cloudForJob(org: Org, provider: CloudProvider): Promise<{ cred: Cred | null; quota: QuotaState | null; reason: string }> {
  const label = PROVIDERS[provider].label;
  const cred = await cloudCredFor(org, provider);
  if (!cred) return { cred: null, quota: null, reason: `nenhuma chave do ${label} cadastrada (Hub de IA › Chaves de IA)` };
  const quota = await voiceQuota(org, cred.service, cred.house, cred.extra.monthlyChars);
  if (quota.level === "esgotada") return { cred: null, quota, reason: `cota grátis do ${label} no mês esgotada` };
  return { cred, quota, reason: "" };
}

/** Registra os caracteres narrados (custo zero dentro da cota grátis), por provedor. */
export async function recordCloudChars(org: Org, cred: Cred, chars: number, ok: boolean, extra: { what: string; job?: unknown; project?: unknown; error?: string; ms?: number }) {
  await recordUsage(org, { purpose: "voz", service: cred.service, model: cred.model, what: extra.what, units: chars, unit: "caracteres", costUsd: 0, ok, error: extra.error, ms: extra.ms, house: cred.house, job: extra.job, project: extra.project });
}
