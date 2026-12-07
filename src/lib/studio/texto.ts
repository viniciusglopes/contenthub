import { type Cred, type Meter, NeedsConfirm } from "./chain";
import { costUsd, modelSpec } from "./catalog";
import { type BudgetCheck, checkBudget } from "./cost";
import { ProviderError, TEXT, type TextRequest, type TextResult } from "./providers";

// UMA chamada de texto, para todas as telas: conta o pedido, os tokens e o custo. No plano grátis
// o custo é zero, mas o uso aparece igual. Resposta cortada ou vazia também conta o que consumiu.
export async function askText(c: Cred, req: TextRequest, signal: AbortSignal, meter: Meter): Promise<string> {
  const add = (r: Pick<TextResult, "inTokens" | "outTokens">) => meter.add(r.inTokens + r.outTokens, "tokens", c.free ? 0 : costUsd(modelSpec(c.service, "texto", c.model), r));
  meter.calls++;
  try {
    const r = await TEXT[c.service](c, req, signal);
    if (r.limits) meter.limits = r.limits;
    add(r);
    return r.text;
  } catch (e) {
    if (e instanceof ProviderError && e.limits) meter.limits = e.limits;
    if (e instanceof ProviderError && e.used) add(e.used);
    throw e;
  }
}

/** A primeira (em geral a grátis) falhou e a próxima é paga acima do valor de confirmação: vira o pedido de confirmação de sempre. */
export async function confirmOf(org: Parameters<typeof checkBudget>[0], e: unknown): Promise<BudgetCheck> {
  if (!(e instanceof NeedsConfirm)) throw e;
  const c = await checkBudget(org, e.usd, false);
  return { ...c, needsConfirm: true, message: `A primeira IA não atendeu (${e.why}). ${c.message || "A próxima é paga. Confirme para continuar."}` };
}
