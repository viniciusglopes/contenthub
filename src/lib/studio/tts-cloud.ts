import type { Types } from "mongoose";
import { type Area, allows, areasText } from "./areas";
import { type Cred, resolveChain } from "./chain";
import { FriendlyError } from "@/lib/errors";
import { recordUsage, voiceQuota } from "./cost";
import { type CloudProvider, PROVIDERS, type QuotaState } from "./vozes";

type Org = Types.ObjectId;

// VOZ NA NUVEM (Azure, Google) no lado do servidor: qual chave a organização usa (a PRÓPRIA,
// cadastrada por ela em Hub de IA › Chaves de IA; a da casa só se o administrador liberou a voz da casa
// para esta conta) e quanto da cota grátis do mês (e do limite da conta) já foi.

export async function cloudCredFor(org: Org, provider: CloudProvider): Promise<Cred | null> {
  const list = await resolveChain(org, "voz", "qualquer");
  return list.find((c) => c.service === PROVIDERS[provider].service) || null;
}

export interface CloudStatus { provider: CloudProvider; configured: boolean; house: boolean; region: string; quota: QuotaState | null }
export async function cloudStatus(org: Org, provider: CloudProvider): Promise<CloudStatus> {
  const c = await cloudCredFor(org, provider);
  if (!c) return { provider, configured: false, house: false, region: "", quota: null };
  return { provider, configured: true, house: c.house, region: c.extra.region || "", quota: await voiceQuota(org, c.service, c.house, c.extra.monthlyChars) };
}

/** A voz do canal é de uma chave que não está liberada para esta rede: para com aviso, em vez de trocar a voz escondido. */
export function assertCloudArea(cred: Cred | null, provider: CloudProvider, areas: readonly Area[]) {
  if (cred && !allows(cred.areas, areas)) throw new FriendlyError(`A voz deste padrão usa a chave do ${PROVIDERS[provider].label}, que não está liberada para ${areasText(areas)}. Libere em Hub de IA › Chaves de IA, ou escolha outra voz no padrão.`, 400, "chave");
}
/** A chave para narrar um vídeo, ou o motivo de seguir no edge-tts. */
export async function cloudForJob(org: Org, provider: CloudProvider, areas: readonly Area[]): Promise<{ cred: Cred | null; quota: QuotaState | null; reason: string }> {
  const label = PROVIDERS[provider].label;
  const cred = await cloudCredFor(org, provider);
  assertCloudArea(cred, provider, areas);
  if (!cred) return { cred: null, quota: null, reason: `nenhuma chave do ${label} cadastrada (Hub de IA › Chaves de IA)` };
  const quota = await voiceQuota(org, cred.service, cred.house, cred.extra.monthlyChars);
  if (quota.level === "esgotada") return { cred: null, quota, reason: `cota grátis do ${label} no mês esgotada` };
  return { cred, quota, reason: "" };
}

/** Registra os caracteres narrados (custo zero dentro da cota grátis), por provedor. */
export async function recordCloudChars(org: Org, cred: Cred, chars: number, ok: boolean, extra: { calls?: number; what: string; areas: readonly Area[]; job?: unknown; project?: unknown; error?: string; ms?: number }) {
  await recordUsage(org, { purpose: "voz", service: cred.service, model: cred.model, what: extra.what, units: chars, unit: "caracteres", costUsd: 0, calls: extra.calls, ok, error: extra.error, ms: extra.ms, house: cred.house, areas: [...extra.areas], job: extra.job, project: extra.project });
}
