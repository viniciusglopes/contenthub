import type { Types } from "mongoose";
import { decrypt } from "@/lib/crypto";
import { FriendlyError } from "@/lib/errors";
import ApiCredential from "@/models/ApiCredential";
import Organization from "@/models/Organization";
import { HouseCredential } from "@/models/Platform";
import { type Area, allows, areasText } from "./areas";
import { type ModelSpec, PURPOSES, type Purpose, SERVICES, type Units, costUsd, defaultModel, isFreeUse, modelSpec } from "./catalog";
import { saveReading } from "./consumo";
import type { Reading } from "./consumo-spec";
import { assertUnderCap, recordUsage, settings, voiceQuota } from "./cost";
import { release, reserve } from "./limits";
import { ProviderError, chatRoom } from "./providers";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Org = Types.ObjectId;

// CADEIA DE PROVEDORES POR FINALIDADE, COM FALLBACK EM SEQUÊNCIA.
// Ordem: as chaves do cliente, na ordem de preferência dele; depois (se o cliente não tem chave
// daquele serviço e a conta permite) as chaves "da casa", na ordem da plataforma. Se o primeiro
// falhar, estourar o tempo ou estiver sem saldo, tenta o próximo; cada tentativa fica registrada
// no uso (quem respondeu, quanto custou, de quem era a chave).
// QUEM PODE USAR: só entram chaves liberadas para TODAS as redes de destino do conteúdo. Chave
// própria restrita não é trocada pela da casa do mesmo serviço: a restrição do dono vale.

export interface Cred { service: string; apiKey: string; model: string; house: boolean; extra: Record<string, string>; areas?: string[]; limitBrl?: number | null; free?: boolean }
export interface Meter {
  units: number; unit: string; costUsd: number;
  /** pedidos feitos ao provedor (0 = quem chama não conta: vale 1) e a cota que ele informou */
  calls: number; limits?: Reading;
  add(units: number, unit: string, costUsd: number): void;
  /** antes de repetir a chamada na mesma IA: reserva mais uma vez a estimativa. false = não cabe no limite */
  more(): Promise<boolean>;
}

function ordered<T extends { service: string }>(list: T[], order: unknown): T[] {
  const pref = Array.isArray(order) ? order.map(String) : [];
  const pos = (s: string) => (pref.includes(s) ? pref.indexOf(s) : pref.length + Object.keys(SERVICES).indexOf(s));
  return [...list].sort((a, b) => pos(a.service) - pos(b.service));
}
/** Voz na nuvem: a chave da casa só vale para a conta que o administrador liberou (studio.houseVoice). */
export const HOUSE_GATED = new Set(["azure", "googletts"]);
export const houseAllowed = (o: any, service: string) => o?.studio?.useHouse !== false && (!HOUSE_GATED.has(service) || o?.studio?.houseVoice === true);
const serves = (c: any, purpose: Purpose) => c.active !== false && SERVICES[c.service]?.purposes[purpose] && (c.purposes || []).includes(purpose);
export function toCred(c: any, purpose: Purpose, house: boolean): Cred | null {
  const raw = c.credentials instanceof Map ? c.credentials.get("apiKey") : c.credentials?.apiKey;
  if (!raw) return null;
  const models = c.models instanceof Map ? Object.fromEntries(c.models) : c.models || {};
  const allowed = SERVICES[c.service].purposes[purpose]!.map((m) => m.id);
  const all: Record<string, string> = c.credentials instanceof Map ? Object.fromEntries(c.credentials) : c.credentials || {};
  const extra = Object.fromEntries((SERVICES[c.service].extra || []).map((f) => [f.key, String(all[f.key] || "")]));
  const model = allowed.includes(models[purpose]) ? models[purpose] : defaultModel(c.service, purpose);
  return { service: c.service, apiKey: decrypt(String(raw)), model, house, extra, areas: c.areas || [], limitBrl: typeof c.limitBrl === "number" ? c.limitBrl : null, free: isFreeUse(c.service, purpose, model, c.freePlan) };
}

/** `areas` = redes de destino. "qualquer" só para MOSTRAR o que existe ou buscar o que já foi pago, nunca para gerar. */
export async function resolveChain(org: Org, purpose: Purpose, areas: readonly Area[] | "qualquer"): Promise<Cred[]> {
  const [o, own, cfg]: [any, any[], any] = await Promise.all([
    Organization.findById(org).select("ai studio").lean(),
    ApiCredential.find({ organization: org }).lean(),
    settings(),
  ]);
  const mine = ordered(own.filter((c) => serves(c, purpose)), o?.ai?.chains?.[purpose]).map((c) => toCred(c, purpose, false)).filter(Boolean) as Cred[];
  const finish = (list: Cred[]) => {
    const ok = areas === "qualquer" ? list : list.filter((c) => allows(c.areas, areas));
    return o?.ai?.freeFirst === false ? ok : [...ok.filter((c) => c.free), ...ok.filter((c) => !c.free)];
  };
  if (o?.studio?.useHouse === false) return finish(mine);
  const house: any[] = await HouseCredential.find({ active: true }).lean();
  const extra = ordered(house.filter((c) => serves(c, purpose) && houseAllowed(o, c.service) && !mine.some((m) => m.service === c.service)), cfg.chains?.[purpose]).map((c) => toCred(c, purpose, true)).filter(Boolean) as Cred[];
  return finish([...mine, ...extra]);
}

/** Nenhuma chave serve: diz se falta cadastrar ou se falta liberar para a área. */
export async function noKeyError(org: Org, purpose: Purpose, areas: readonly Area[], orElse = ""): Promise<FriendlyError> {
  const label = PURPOSES[purpose].label.toLowerCase();
  const tail = `Hub de IA › Chaves de IA${orElse ? `, ${orElse}` : ""}.`;
  return (await resolveChain(org, purpose, "qualquer")).length
    ? new FriendlyError(`Nenhuma chave de IA para ${label} está liberada para ${areasText(areas)}. Libere em ${tail}`, 400, "chave")
    : new FriendlyError(`Nenhuma chave de IA para ${label} está cadastrada. Cadastre em ${tail}`, 400, "chave");
}
/** Voz na nuvem (Azure, Google) com a cota grátis do mês esgotada: nem chama. */
export const quotaOut = async (org: Org, c: Cred) => Boolean(SERVICES[c.service].freeQuota) && (await voiceQuota(org, c.service, c.house, c.extra.monthlyChars)).level === "esgotada";
/** Custo estimado de uma chamada com esta chave: zero quando ela é do plano grátis. */
export const callCost = (c: Cred, purpose: Purpose, u: Units) => (c.free ? 0 : costUsd(modelSpec(c.service, purpose, c.model), u));
/** Texto que este modelo não consegue atender: nem manda, passa para a próxima chave liberada. */
export function cantDo(c: Cred, purpose: Purpose, u: Units): string {
  const spec = purpose === "texto" ? modelSpec(c.service, purpose, c.model) : null;
  if (!spec?.maxOut) return "";
  if (u.pics && spec.noImages) return "este modelo não lê imagens";
  if (chatRoom(c.service, c.model, Boolean(c.free), u.inTokens || 0, u.outTokens || 0)) return "";
  return c.free && spec.freeTpm ? `pedido grande demais para o plano grátis (${spec.freeTpm.toLocaleString("pt-BR")} tokens por minuto)` : "pedido grande demais para este modelo";
}
/** A chave que sobrou é paga e passa do valor que pede confirmação: quem chama pergunta antes. */
export class NeedsConfirm extends Error {
  usd: number; why: string;
  constructor(usd: number, why: string) { super("precisa confirmar o custo"); this.name = "NeedsConfirm"; this.usd = usd; this.why = why; }
}
export const keyRef = (c: Cred) => ({ service: c.service, house: c.house, limitBrl: c.limitBrl ?? null });

export interface Attempt { service: string; model: string; house: boolean; ok: boolean; ms: number; error?: string }
/** totalMs = tempo somado das tentativas (cada uma deixa margem para a próxima); confirmed=false = chave paga acima do valor de confirmação não roda sem perguntar.
 *  areas = redes de destino (sem dizer = "sem rede definida"); units = o que UMA chamada deve consumir, para reservar antes. */
export interface ChainCtx { org: Org; purpose: Purpose; areas?: readonly Area[]; units: (spec: ModelSpec | null) => Units; what: string; job?: unknown; project?: unknown; by?: string; timeoutMs?: number; totalMs?: number; confirmed?: boolean }

const KIND_MSG: Record<string, string> = { chave: "chave recusada", saldo: "sem saldo ou cota", limite: "limite de uso atingido", tempo: "não respondeu a tempo", rede: "sem conexão", recusado: "pedido recusado pelo provedor", invalido: "resposta inválida", provedor: "erro do provedor", minuto: "limite de pedidos por minuto atingido, tente de novo em 1 minuto", dia: "limite do dia atingido", modelo: "modelo retirado pelo provedor, escolha outro em Editar", grande: "pedido grande demais para o plano", cortado: "resposta cortada no meio", vazio: "resposta vazia", privacidade: "modelos grátis bloqueados na privacidade da conta do provedor" };
export const attemptText = (a: Attempt) => `${SERVICES[a.service]?.label || a.service}: ${a.error || "falhou"}`;

/**
 * Tenta os provedores NA ORDEM. `call` faz a chamada com a credencial e anota no medidor o que
 * consumiu (unidades e custo); pode lançar para forçar o próximo (ex.: saída que não passou na
 * validação): o que já foi consumido fica registrado mesmo assim.
 */
export async function runChain<T>(ctx: ChainCtx, call: (cred: Cred, signal: AbortSignal, meter: Meter) => Promise<T>): Promise<{ result: T; cred: Cred; attempts: Attempt[] }> {
  const areas: Area[] = ctx.areas?.length ? [...ctx.areas] : ["sem_rede"];
  const creds = await resolveChain(ctx.org, ctx.purpose, areas);
  const label = PURPOSES[ctx.purpose].label.toLowerCase();
  if (!creds.length) throw await noKeyError(ctx.org, ctx.purpose, areas);
  const deadline = ctx.totalMs ? Date.now() + ctx.totalMs : Infinity;
  const askAbove = ctx.confirmed === false ? (await settings()).confirmAboveUsd : Infinity;
  let mustConfirm = 0;
  let called = false;
  const attempts: Attempt[] = [];
  for (const [i, cred] of creds.entries()) {
    const skip = (error: string) => attempts.push({ service: cred.service, model: cred.model, house: cred.house, ok: false, ms: 0, error });
    // teto do mês: não segura a chave grátis, e a paga só passa a vez se ainda houver uma grátis depois
    if (!cred.free) {
      try { await assertUnderCap(ctx.org); } catch (e) {
        if (!(e instanceof FriendlyError) || (!called && !creds.slice(i + 1).some((c) => c.free))) throw e;
        skip("teto do mês atingido");
        continue;
      }
    }
    const left = deadline - Date.now();
    const timeoutMs = Math.floor(Math.min(ctx.timeoutMs ?? 60_000, i === creds.length - 1 ? left : left / 2));
    if (timeoutMs < Math.min(10_000, (ctx.totalMs || 0) / 10)) { skip("não deu tempo de tentar"); continue; }
    // voz na nuvem (Azure, Google) com a cota grátis do mês esgotada: nem chama, passa para o próximo
    if (await quotaOut(ctx.org, cred)) {
      attempts.push({ service: cred.service, model: cred.model, house: cred.house, ok: false, ms: 0, error: "cota grátis do mês esgotada" });
      continue;
    }
    // confere e reserva o custo estimado ANTES de chamar (teto, limite da IA e limite das áreas)
    const spec = modelSpec(cred.service, ctx.purpose, cred.model);
    const units = ctx.units(spec);
    const cant = cantDo(cred, ctx.purpose, units);
    if (cant) { skip(cant); continue; }
    const need = { org: ctx.org, key: keyRef(cred), areas, usd: callCost(cred, ctx.purpose, units), job: ctx.job };
    if (need.usd > askAbove) { mustConfirm ||= need.usd; skip("paga, espera a sua confirmação"); continue; }
    const held = await reserve(need, timeoutMs);
    if (held.problem) {
      attempts.push({ service: cred.service, model: cred.model, house: cred.house, ok: false, ms: 0, error: held.problem });
      continue;
    }
    const ids = held.id ? [held.id] : [];
    called = true;
    const started = Date.now();
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const base = { purpose: ctx.purpose, service: cred.service, model: cred.model, what: ctx.what, house: cred.house, areas, job: ctx.job, project: ctx.project, by: ctx.by };
    const meter: Meter = { units: 0, unit: "", costUsd: 0, calls: 0, add(u, unit, c) { this.units += u; this.unit = unit; this.costUsd += c; }, async more() { const r = await reserve(need, timeoutMs); if (r.id) ids.push(r.id); return !r.problem; } };
    try {
      const result = await Promise.race([
        call(cred, ctl.signal, meter),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new ProviderError("tempo", "tempo esgotado")); }, timeoutMs); }),
      ]);
      const ms = Date.now() - started;
      await recordUsage(ctx.org, { ...base, units: meter.units, unit: meter.unit, costUsd: meter.costUsd, calls: meter.calls || 1, ok: true, ms });
      attempts.push({ service: cred.service, model: cred.model, house: cred.house, ok: true, ms });
      return { result, cred, attempts };
    } catch (e) {
      const ms = Date.now() - started;
      // a mensagem pode carregar texto do provedor; a chave nunca entra aqui
      const error = e instanceof ProviderError ? KIND_MSG[e.kind] || e.kind : e instanceof Error && e.name === "ScriptInvalid" ? "roteiro fora das regras" : "erro inesperado";
      // tentativa falha também fica registrada, com o que chegou a consumir antes de falhar
      await recordUsage(ctx.org, { ...base, units: meter.units, unit: meter.unit, costUsd: meter.costUsd, calls: meter.calls || 1, kind: e instanceof ProviderError ? e.kind : e instanceof Error && e.name === "ScriptInvalid" ? "formato" : "erro", ok: false, error, ms });
      attempts.push({ service: cred.service, model: cred.model, house: cred.house, ok: false, ms, error });
    } finally {
      clearTimeout(timer);
      if (meter.limits) await saveReading(cred.house ? null : ctx.org, cred.service, meter.limits);
      await release(ids); // depois de gravar o uso: nunca fica um instante sem contar
    }
  }
  const why = attempts.map(attemptText).join("; ");
  if (mustConfirm) throw new NeedsConfirm(mustConfirm, attempts.filter((a) => a.error !== "paga, espera a sua confirmação").map(attemptText).join("; "));
  if (!called) throw new FriendlyError(`Nenhuma IA de ${label} liberada para ${areasText(areas)} pode ser usada agora. ${why}. Veja os limites em Hub de IA › Chaves de IA.`, 402, "limite");
  throw new FriendlyError(`Nenhum provedor de ${label} respondeu. ${why}. Só foram tentadas as chaves liberadas para ${areasText(areas)}: confira em Hub de IA › Chaves de IA.`, 502, "provedor");
}
