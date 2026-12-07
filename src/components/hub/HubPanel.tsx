"use client";
/* eslint-disable react-hooks/set-state-in-effect -- aba lida do link e carga inicial */

import { useCallback, useEffect, useState } from "react";
import { BarChart3, KeyRound } from "lucide-react";
import { primaryBtn } from "@/components/brand";
import { send } from "@/components/http";
import { Card, Notice } from "@/components/studio/shared";
import { AI_USES, type HubTab, hasAi, isHubTab } from "@/lib/hub-ia";
import { PURPOSES } from "@/lib/studio/catalog";
import type { KeyUse } from "@/lib/studio/consumo-spec";
import { QuotaAlerts } from "./Consumo";
import KeysTab, { type OrgState } from "./KeysTab";
import { LimitAlerts } from "./Limits";
import UsageTab from "./UsageTab";

const TABS = [
  { id: "chaves", label: "Chaves de IA", icon: KeyRound },
  { id: "uso", label: "Uso e custos", icon: BarChart3 },
] as const;

// HUB DE IA: as chaves e o gasto de IA da conta inteira, fora de qualquer área
// (?view=hub-ia&aba=uso). Quem pode mexer continua sendo decidido no servidor (canManage, isAdmin).
export default function HubPanel({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTabState] = useState<HubTab>("chaves");
  const [st, setSt] = useState<OrgState | null>(null);
  const [houseUse, setHouseUse] = useState<Record<string, KeyUse> | null>(null);
  const [error, setError] = useState("");
  const [addText, setAddText] = useState(0); // cada clique no aviso abre o cadastro da chave de texto

  const load = useCallback(async () => {
    const r = await send<OrgState>("GET", "/api/estudio/chaves");
    if (r.ok) { setSt(r.data); setError(""); }
    else setError(r.error);
  }, []);
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("aba");
    if (isHubTab(a)) setTabState(a);
  }, []);
  function setTab(t: HubTab) {
    setTabState(t);
    setAddText(0);
    const url = new URL(window.location.href);
    url.searchParams.set("aba", t);
    window.history.replaceState(null, "", url);
    load();
  }
  // abre com o que já está contado; a consulta (gratuita) aos provedores vem depois e não trava a tela
  useEffect(() => {
    load();
    send<{ house: Record<string, KeyUse> | null }>("GET", "/api/estudio/consumo").then((r) => { if (r.ok) { setHouseUse(r.data!.house); load(); } });
  }, [load]);

  return (
    <div className="flex-1 overflow-auto p-3 md:p-6" data-testid="hub-ia">
      <div className="max-w-5xl mx-auto space-y-4">
        <Card>
          <p className="text-sm text-gray-100 font-semibold">As chaves daqui valem para todos os projetos da conta. Em cada uma você escolhe quais redes podem usar.</p>
          <dl className="mt-2 grid gap-x-6 gap-y-1.5 md:grid-cols-2 text-xs" data-testid="hub-usos">
            {AI_USES.map((u) => (
              <div key={u.purpose} className="flex gap-2">
                <dt className="w-14 shrink-0 font-semibold text-gray-200">{PURPOSES[u.purpose].label}</dt>
                <dd className="text-gray-400">{u.areas.map((a) => <span key={a.area} className="block"><span className="text-gray-200">{a.area}</span>: {a.what}</span>)}</dd>
              </div>
            ))}
          </dl>
        </Card>

        {st && <LimitAlerts limits={st.limits} />}
        {st && <QuotaAlerts quotas={st.quotas} />}

        {st && !hasAi(st, "texto") && (
          <div data-testid="sem-chave-texto">
            <Notice tone="warn">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="min-w-0"><strong className="font-semibold">Nenhuma chave de texto ativa.</strong> A IA não escreve no Estúdio nem no YouTube até ter uma.{!st.canManage && " Peça ao dono da conta para cadastrar."}</p>
                {st.canManage && <button type="button" className={primaryBtn} onClick={() => { setTab("chaves"); setAddText(Date.now()); }} data-testid="cadastrar-chave-texto">Cadastrar chave de texto</button>}
              </div>
            </Notice>
          </div>
        )}

        <nav className="flex gap-1 overflow-x-auto" aria-label="Áreas do Hub de IA">
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition ${tab === t.id ? "bg-gray-800 text-white font-semibold" : "text-gray-400 hover:bg-gray-800/50"}`} aria-current={tab === t.id ? "page" : undefined} data-testid={`aba-${t.id}`}>
              <t.icon size={15} />{t.label}
            </button>
          ))}
        </nav>

        {tab === "chaves" && <KeysTab isAdmin={isAdmin} st={st} error={error} load={load} addText={addText} houseUse={houseUse} />}
        {tab === "uso" && <UsageTab limits={st?.limits || []} />}
      </div>
    </div>
  );
}
