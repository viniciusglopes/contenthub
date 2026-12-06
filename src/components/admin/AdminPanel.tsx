"use client";
/* eslint-disable react-hooks/set-state-in-effect -- aba lida do link */

import { useEffect, useState } from "react";
import AdminClients from "./AdminClients";
import AdminIntegrations from "./AdminIntegrations";

const TABS = [{ id: "clientes", label: "Clientes" }, { id: "integracoes", label: "Integrações" }] as const;
type Tab = (typeof TABS)[number]["id"];

/** Admin da plataforma: Clientes e Integrações (?view=clientes&aba=integracoes). */
export default function AdminPanel({ homeOrgId }: { homeOrgId: string }) {
  const [tab, setTabState] = useState<Tab>("clientes");
  useEffect(() => { if (new URLSearchParams(window.location.search).get("aba") === "integracoes") setTabState("integracoes"); }, []);
  function setTab(t: Tab) {
    setTabState(t);
    const url = new URL(window.location.href);
    if (t === "clientes") url.searchParams.delete("aba");
    else url.searchParams.set("aba", t);
    window.history.replaceState(null, "", url);
  }
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <nav className="shrink-0 flex gap-1 px-3 md:px-6 pt-3" aria-label="Administração">
        {TABS.map((t) => <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? "page" : undefined} data-testid={`admin-aba-${t.id}`} className={`px-3 py-2 rounded-lg text-sm transition ${tab === t.id ? "bg-gray-800 text-white font-semibold" : "text-gray-400 hover:bg-gray-800/50"}`}>{t.label}</button>)}
      </nav>
      {tab === "clientes" ? <AdminClients homeOrgId={homeOrgId} /> : <AdminIntegrations />}
    </div>
  );
}
