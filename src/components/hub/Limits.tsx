"use client";

import { useState } from "react";
import { fieldCls, primaryBtn } from "@/components/brand";
import type { Result } from "@/components/http";
import { Card, Field, Notice, fmtBrl } from "@/components/studio/shared";
import { AREAS, AREA_KEYS, type LimitT } from "@/lib/studio/areas";

const BAR = { ok: "bg-brand-500", alerta: "bg-amber-400", atingido: "bg-red-400" };
const name = (l: LimitT) => (l.kind === "area" ? `Conteúdo: ${l.label}` : l.label);
const pct = (l: LimitT) => (l.limitBrl > 0 ? Math.round((l.spentBrl / l.limitBrl) * 100) : 100);

/** Avisos de 80% e 100%, no alto do Hub. */
export function LimitAlerts({ limits }: { limits: LimitT[] }) {
  const hit = limits.filter((l) => l.level !== "ok");
  if (!hit.length) return null;
  return (
    <div data-testid="avisos-limite">
      <Notice tone={hit.some((l) => l.level === "atingido") ? "bad" : "warn"}>
        <ul className="space-y-1">
          {hit.map((l) => (
            <li key={`${l.kind}-${l.id}`}><strong className="font-semibold">{name(l)}:</strong> {l.level === "atingido" ? "limite do mês atingido" : `${pct(l)}% do limite do mês`} ({fmtBrl(l.spentBrl)} de {fmtBrl(l.limitBrl)}, estimado).{l.level === "atingido" && " Geração paga fica parada aqui até o mês virar ou o limite aumentar."}</li>
          ))}
        </ul>
      </Notice>
    </div>
  );
}

/** Barras de todos os limites ligados (aba Uso e custos). */
export function LimitBars({ limits }: { limits: LimitT[] }) {
  return (
    <Card title="Limites do mês" hint="Gasto estimado. Um post para duas redes conta inteiro nas duas.">
      <ul className="space-y-3" data-testid="limites-do-mes">
        {limits.map((l) => (
          <li key={`${l.kind}-${l.id}`} className="text-sm">
            <span className="flex flex-wrap justify-between gap-x-3"><span className="text-gray-200">{name(l)}</span><span className="text-xs text-gray-400">{fmtBrl(l.spentBrl)} de {fmtBrl(l.limitBrl)}</span></span>
            <span className="block h-1.5 bg-gray-800 rounded-full mt-1 overflow-hidden"><span className={`block h-full ${BAR[l.level]}`} style={{ width: `${Math.min(100, pct(l))}%` }} /></span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Limite mensal por rede. Vazio = sem limite próprio. */
export function AreaLimits({ limits, spent, canManage, save }: { limits: Record<string, number>; spent: Record<string, number>; canManage: boolean; save: (body: Record<string, unknown>) => Promise<Result<unknown>> }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(AREA_KEYS.map((a) => [a, limits[a] === undefined ? "" : String(limits[a]).replace(".", ",")])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await save({ areaLimits: v });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Limites salvos." } : { ok: false, text: r.error, field: r.field });
  }
  return (
    <Card title="Limite por rede (opcional)" hint="Quanto a IA pode gastar por mês em cada rede. Vazio = sem limite. O teto geral da conta continua valendo.">
      <form onSubmit={submit} className="space-y-3" data-testid="limites-area">
        <div className="grid gap-3 grid-cols-2 md:grid-cols-3">
          {AREA_KEYS.map((a) => (
            <Field key={a} label={AREAS[a]} error={msg?.field === `limite-${a}` ? msg.text : ""}>
              <span className="flex items-center gap-1.5"><span>R$</span><input className={fieldCls(msg?.field === `limite-${a}`)} inputMode="decimal" placeholder="sem limite" disabled={!canManage} value={v[a]} onChange={(e) => { setV({ ...v, [a]: e.target.value }); setMsg(null); }} aria-label={`Limite de ${AREAS[a]} em reais por mês`} data-testid={`limite-${a}`} /></span>
              <span className="block text-[11px] text-gray-500 mt-1">usado {fmtBrl(spent[a] || 0)}</span>
            </Field>
          ))}
        </div>
        {msg && !msg.field && <Notice tone={msg.ok ? "ok" : "bad"} onClose={() => setMsg(null)}>{msg.text}</Notice>}
        {canManage && <button type="submit" className={primaryBtn} disabled={busy} data-testid="salvar-limites">{busy ? "Salvando…" : "Salvar limites"}</button>}
      </form>
    </Card>
  );
}
