"use client";

import { fmtWhen } from "@/components/http";
import { Card, Notice, fmtBrl } from "@/components/studio/shared";
import { AREAS, type Area } from "@/lib/studio/areas";
import { SERVICES } from "@/lib/studio/catalog";
import { type Count, type KeyUse, type QuotaT, countText, emptyCount, failText, quotaText } from "@/lib/studio/consumo-spec";

const BAR = { ok: "bg-brand-500", alerta: "bg-amber-400", atingido: "bg-red-400" };
const pct = (q: QuotaT) => (q.limit > 0 ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 100);
const svc = (s: string) => SERVICES[s]?.label || s;

/** Avisos de 80% e 100% da cota do provedor, no alto do Hub. */
export function QuotaAlerts({ quotas }: { quotas: QuotaT[] }) {
  const hit = quotas.filter((q) => q.level !== "ok");
  if (!hit.length) return null;
  return (
    <div data-testid="avisos-cota">
      <Notice tone={hit.some((q) => q.level === "atingido") ? "bad" : "warn"}>
        <ul className="space-y-1">
          {hit.map((q) => <li key={q.id}><strong className="font-semibold">{svc(q.service)}{q.house ? " (chave da casa)" : ""}:</strong> {q.level === "atingido" ? "cota usada por inteiro" : `${pct(q)}% da cota usada`}. {q.label}: {quotaText(q)}.</li>)}
        </ul>
      </Notice>
    </div>
  );
}

/** Consumo de uma chave, direto na lista: hoje, mês e, só quando existe número de verdade, a barra da cota. */
export function KeyConsumption({ service, use }: { service: string; use: KeyUse }) {
  const spec = SERVICES[service];
  const told = use.quotas.some((q) => q.source === "provedor") || Boolean(use.text);
  const line = (label: string, c: Count) => (
    <p className="flex flex-wrap gap-x-2">
      <span className="text-gray-500 w-12 shrink-0">{label}</span>
      <span className="text-gray-200">{countText(c)} · {fmtBrl(c.brl)}</span>
      {failText(c) && <span className="text-amber-300">{failText(c)}</span>}
    </p>
  );
  return (
    <div className="w-full text-xs space-y-1.5" data-testid={`consumo-${service}`}>
      {line("Hoje", use.today)}
      {line("No mês", use.month)}
      {use.quotas.map((q) => (
        <div key={q.id} className="md:max-w-md" data-testid={`cota-${q.id}`}>
          <p className="flex flex-wrap justify-between gap-x-3"><span className="text-gray-400">{q.label}</span><span className={q.level === "ok" ? "text-gray-300" : q.level === "alerta" ? "text-amber-300" : "text-red-300"}>{quotaText(q)} ({pct(q)}%)</span></p>
          <div className="h-1.5 bg-gray-800 rounded-full mt-1 overflow-hidden"><div className={`h-full ${BAR[q.level]}`} style={{ width: `${pct(q)}%` }} /></div>
        </div>
      ))}
      <p className="text-[11px] text-gray-500">
        {told ? `${use.text ? `${use.text} ` : ""}Cota lida no provedor em ${fmtWhen(use.readAt)}.` : use.stale ? "A última leitura da cota venceu; a próxima resposta do provedor atualiza." : "Só o que o ContentHub contou: o provedor não informou a cota."}
        {" "}&quot;Hoje&quot; começou em {fmtWhen(use.since)} ({use.dayOf}).
        {" "}<a className="underline hover:text-gray-300" href={spec.panel || `https://${spec.site}`} target="_blank" rel="noreferrer">Painel oficial</a>
      </p>
    </div>
  );
}

export type Slice = { key: string; service: string } & Count;
function total(rows: Slice[]): Count {
  const t = emptyCount();
  for (const r of rows) { t.calls += r.calls; t.failed += r.failed; t.limited += r.limited; t.brl += r.brl; for (const [u, v] of Object.entries(r.units)) t.units[u] = (t.units[u] || 0) + v; }
  return t;
}
const by = (rows: Slice[], f: (r: Slice) => string) => { const m = new Map<string, Slice[]>(); for (const r of rows) m.set(f(r), [...(m.get(f(r)) || []), r]); return [...m]; };
function Line({ name, c, strong }: { name: string; c: Count; strong?: boolean }) {
  return (
    <div className={`flex items-baseline gap-3 ${strong ? "text-sm" : "text-xs pl-3"}`}>
      <span className="flex flex-wrap items-baseline gap-x-3 flex-1 min-w-0"><span className={strong ? "text-gray-100 font-medium" : "text-gray-400"}>{name}</span>
      <span className="text-xs text-gray-400">{countText(c)}</span>
      {failText(c) && <span className="text-xs text-amber-300">{failText(c)}</span>}</span>
      <span className="text-gray-200 whitespace-nowrap shrink-0">{fmtBrl(c.brl)}</span>
    </div>
  );
}
/** Uso e custos: consumo por API, por rede e por dia no período escolhido. */
export function Breakdown({ byArea, byDay }: { byArea: Slice[]; byDay: Slice[] }) {
  if (!byDay.length) return null;
  const groups = (rows: Slice[], label: (k: string) => string) => by(rows, (r) => r.key).map(([k, list]) => (
    <li key={k} className="py-2 space-y-1"><Line strong name={label(k)} c={total(list)} />{list.map((r) => <Line key={r.service} name={svc(r.service)} c={r} />)}</li>
  ));
  return (
    <>
      <Card title="Por API" hint="Contado pelo ContentHub, inclusive pedidos que falharam. Uso da mesma chave fora daqui não entra.">
        <ul className="divide-y divide-gray-800" data-testid="uso-por-api">{by(byDay, (r) => r.service).map(([s, list]) => <li key={s} className="py-2"><Line strong name={svc(s)} c={total(list)} /></li>)}</ul>
      </Card>
      <div className="grid gap-4 grid-cols-1 md:grid-cols-2 items-start">
        <Card title="Por rede" hint="Conteúdo para duas redes conta inteiro nas duas.">
          <ul className="divide-y divide-gray-800 max-h-96 overflow-y-auto pr-1" data-testid="uso-por-rede">{groups(byArea, (k) => AREAS[k as Area] || k)}</ul>
        </Card>
        <Card title="Por dia" hint="Dias no horário de Brasília.">
          <ul className="divide-y divide-gray-800 max-h-96 overflow-y-auto pr-1" data-testid="uso-por-dia">{groups(byDay, (k) => k.split("-").reverse().join("/"))}</ul>
        </Card>
      </div>
    </>
  );
}
