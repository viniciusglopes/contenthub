"use client";
/* eslint-disable react-hooks/set-state-in-effect -- tema lido do link e carga inicial */

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Radar, Settings2 } from "lucide-react";
import { send } from "@/components/http";
import { Notice, fmtUsd, linkBtn } from "@/components/studio/shared";
import { btn, primary, when } from "@/components/youtube/types";
import { MIN_VIEWS, ORDERS, type Order, PERIODS, RADAR_NETWORKS, RADAR_NETWORK_KEYS } from "@/lib/radar/spec";
import ThemeEditor from "./ThemeEditor";
import VideoCard from "./VideoCard";
import { type RadarState, type RadarVideoT, type ThemeT, fmtN } from "./types";

interface ProjectOpt { _id: string; name: string; icon?: string }
const sel = "bg-gray-800 border border-gray-700 rounded-lg px-2.5 py-2 text-sm text-gray-100 max-w-full";
const DOT: Record<string, string> = { ok: "bg-green-400", vazio: "bg-gray-400", erro: "bg-red-400", teto: "bg-amber-400", nao_configurado: "bg-gray-600", "": "bg-gray-600" };
const STATUS: Record<string, string> = { vazio: "nada encontrado", erro: "falhou", teto: "teto do mês", nao_configurado: "não configurado", "": "ainda não varrido" };

/** RADAR DE VIRAIS: o que estourou em cada tema, comparado com o tamanho do canal. */
export default function RadarPanel({ projects, selectedProject, onSelectProject, onOpenPost, onDraft, onOpenKeys }: { projects: ProjectOpt[]; selectedProject: string; onSelectProject: (id: string) => void; onOpenPost: (id: string) => void; onDraft: () => void; onOpenKeys: () => void }) {
  const project = projects.some((p) => p._id === selectedProject) ? selectedProject : projects[0]?._id || "";
  const [state, setState] = useState<RadarState | null>(null);
  const [theme, setTheme] = useState("");
  const [editing, setEditing] = useState(false);
  const [net, setNet] = useState("");
  const [days, setDays] = useState(14);
  const [min, setMin] = useState(10_000);
  const [order, setOrder] = useState<Order>("estouro");
  const [saved, setSaved] = useState(false);
  const [data, setData] = useState<{ videos: RadarVideoT[]; hidden: number } | null>(null);
  const [scanning, setScanning] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad" | "warn"; text: string } | null>(null);
  const turn = useRef(0);

  const loadState = useCallback(async () => {
    if (!project) return;
    const r = await send<RadarState>("GET", `/api/radar/temas?project=${project}`);
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    setState(r.data);
    setTheme((t) => (t && !r.data!.themes.some((x) => x._id === t) ? "" : t));
  }, [project]);
  useEffect(() => { setState(null); setData(null); setTheme(""); setMsg(null); setEditing(false); loadState(); }, [loadState]);

  const loadVideos = useCallback(async () => {
    if (!project) return;
    const mine = ++turn.current; // resposta atrasada de um filtro antigo não troca a lista nova
    const q = new URLSearchParams({ project, tema: theme, rede: net, dias: String(days), min: String(min), ordem: order, ...(saved ? { salvos: "1" } : {}) });
    const r = await send<{ videos: RadarVideoT[]; hidden: number }>("GET", `/api/radar/videos?${q}`);
    if (mine !== turn.current) return;
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    setData(r.data);
  }, [project, theme, net, days, min, order, saved]);
  useEffect(() => { loadVideos(); }, [loadVideos]);

  async function scan(t: ThemeT) {
    setScanning(t._id);
    setMsg(null);
    const r = await send<ThemeT>("POST", `/api/radar/temas/${t._id}/varrer`, {});
    setScanning("");
    await Promise.all([loadState(), loadVideos()]);
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    const src = RADAR_NETWORK_KEYS.map((n) => r.data!.sources[n]);
    const total = src.reduce((n, s) => n + s.found, 0);
    const failed = src.some((s) => s.status === "erro" || s.status === "teto");
    setMsg({ tone: failed ? "warn" : "ok", text: `${total} vídeos lidos em ${t.name}.${failed ? " Uma ou mais fontes falharam: veja abaixo." : ""}` });
  }

  if (!projects.length) return <p className="text-sm text-gray-400 py-16 text-center">Crie um projeto primeiro.</p>;
  const themes = state?.themes || [];
  const current = themes.find((t) => t._id === theme) || (themes.length === 1 ? themes[0] : null);
  const showEditor = state && (editing || !themes.length);
  const monidPct = state ? state.monid.usd / (state.monid.capUsd || 1) : 0;

  return (
    <div className="flex-1 overflow-auto p-3 md:p-6" data-testid="radar">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-gray-400 flex items-center gap-2">Projeto
            <select className={`${sel} max-w-[200px]`} value={project} onChange={(e) => onSelectProject(e.target.value)} data-testid="radar-projeto">{projects.map((p) => <option key={p._id} value={p._id}>{p.icon} {p.name}</option>)}</select>
          </label>
          {themes.length > 0 && <button type="button" className={`${btn} ml-auto ${editing ? "bg-gray-800" : ""}`} onClick={() => setEditing(!editing)} aria-expanded={editing} data-testid="radar-editar-temas"><Settings2 size={15} /> Temas</button>}
        </div>

        {msg && <Notice tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Notice>}
        {!state && !msg && <p className="text-sm text-gray-400 py-10 text-center">Carregando...</p>}

        {state && !themes.length && (
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-gray-100 font-semibold flex items-center gap-2"><Radar size={18} className="text-brand-400" /> Descubra o que estourou no seu assunto</p>
            <p className="text-sm text-gray-400">O radar procura os vídeos mais vistos de cada tema e compara com o tamanho do canal. Canal pequeno com muitas views indica que o formato puxou, não a fama. Escolha um tema para começar.</p>
          </div>
        )}
        {showEditor && <ThemeEditor key={project} project={project} themes={themes} onChanged={async (created) => { await loadState(); if (created) setTheme(created); await loadVideos(); }} />}

        {state && themes.length > 0 && (
          <>
            <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Tema" data-testid="radar-tema-filtro">
              {[...(themes.length > 1 ? [{ _id: "", name: "Todos" }] : []), ...themes].map((t) => {
                const on = (current?._id || "") === t._id;
                return <button key={t._id} type="button" aria-pressed={on} onClick={() => setTheme(t._id)} className={`px-3.5 py-2 rounded-full text-sm whitespace-nowrap border transition ${on ? "bg-brand-500 text-brand-ink border-brand-500 font-semibold" : "border-gray-700 text-gray-300 hover:bg-gray-800"}`}>{t.name}</button>;
              })}
            </div>

            <section className="bg-gray-900 border border-gray-800 rounded-xl p-3 md:p-4 space-y-3" data-testid="radar-fontes">
              {current ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-gray-300">{current.lastScanAt ? <>Última varredura: <span className="text-gray-100">{when(current.lastScanAt)}</span></> : "Este tema ainda não foi varrido."}</p>
                    <button type="button" className={primary} disabled={scanning !== "" || current.scanning || Boolean(current.nextManualAt)} onClick={() => scan(current)} data-testid="radar-varrer">{scanning === current._id || current.scanning ? <><Loader2 size={15} className="animate-spin" /> Varrendo...</> : <><Radar size={15} /> Varrer agora</>}</button>
                  </div>
                  {current.nextManualAt && scanning !== current._id && <p className="text-xs text-gray-500 sm:text-right">Dá para varrer de novo a partir de {when(current.nextManualAt)}.</p>}
                  <ul className="grid gap-2 sm:grid-cols-3">
                    {RADAR_NETWORK_KEYS.map((n) => {
                      const s = current.sources[n];
                      return (
                        <li key={n} className="text-xs min-w-0">
                          <p className="flex items-center gap-2 text-gray-200"><span className={`w-2 h-2 rounded-full shrink-0 ${DOT[s.status]}`} />{RADAR_NETWORKS[n]}<span className="text-gray-500">{s.status === "ok" ? `${s.found} ${s.found === 1 ? "vídeo" : "vídeos"}` : STATUS[s.status]}</span></p>
                          {s.message && s.status !== "vazio" && <p className={`mt-1 ml-4 ${s.status === "erro" ? "text-red-300" : "text-gray-400"}`}>{s.message}</p>}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : <p className="text-sm text-gray-400">Escolha um tema para varrer e ver o estado de cada fonte.</p>}
              <p className="text-xs text-gray-500 border-t border-gray-800 pt-3">
                {state.daily ? "Varredura diária ligada, a partir das 6h. " : "Varredura diária desligada no servidor: use Varrer agora. "}
                TikTok e Instagram vêm pela Monid, que não é fonte oficial das redes e pode falhar ou parar.{" "}
                {state.monid.configured
                  ? <span className={monidPct >= 0.8 ? "text-amber-200" : ""}>Gasto da Monid no mês: {fmtUsd(state.monid.usd)} de {fmtUsd(state.monid.capUsd)}.</span>
                  : <button type="button" className={linkBtn} onClick={onOpenKeys} data-testid="radar-chave">Cadastrar a chave da Monid</button>}
              </p>
            </section>

            <div className="flex flex-wrap items-end gap-2" data-testid="radar-filtros">
              <label className="text-xs text-gray-400 w-[calc(50%-4px)] sm:w-auto">Rede<select className={`${sel} block w-full mt-1`} value={net} onChange={(e) => setNet(e.target.value)}><option value="">Todas</option>{RADAR_NETWORK_KEYS.map((n) => <option key={n} value={n}>{RADAR_NETWORKS[n]}</option>)}</select></label>
              {!saved && <>
                <label className="text-xs text-gray-400 w-[calc(50%-4px)] sm:w-auto">Publicado em<select className={`${sel} block w-full mt-1`} value={days} onChange={(e) => setDays(Number(e.target.value))}>{PERIODS.map((p) => <option key={p.days} value={p.days}>{p.label}</option>)}</select></label>
                <label className="text-xs text-gray-400 w-[calc(50%-4px)] sm:w-auto">Mínimo de views<select className={`${sel} block w-full mt-1`} value={min} onChange={(e) => setMin(Number(e.target.value))}>{MIN_VIEWS.map((m) => <option key={m} value={m}>{m ? fmtN(m) : "Qualquer"}</option>)}</select></label>
                <label className="text-xs text-gray-400 w-[calc(50%-4px)] sm:w-auto">Ordenar por<select className={`${sel} block w-full mt-1`} value={order} onChange={(e) => setOrder(e.target.value as Order)} data-testid="radar-ordem">{Object.entries(ORDERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              </>}
              <label className="flex items-center gap-2 text-xs text-gray-300 py-2.5 sm:ml-auto cursor-pointer"><input type="checkbox" className="accent-brand-500 w-4 h-4" checked={saved} onChange={(e) => setSaved(e.target.checked)} data-testid="radar-salvos" />Só com roteiro</label>
            </div>

            {data && data.videos.length > 0 && (
              <div className="space-y-3">
                {data.videos.map((v, i) => <VideoCard key={v._id} v={v} pos={i + 1} themeName={current ? "" : themes.find((t) => t._id === v.theme)?.name || ""} onOpenPost={onOpenPost} onDraft={onDraft} onChange={(nv) => setData((d) => d && { ...d, videos: d.videos.map((x) => (x._id === nv._id ? nv : x)) })} />)}
              </div>
            )}
            {data && !data.videos.length && <p className="text-sm text-gray-400 py-10 text-center" data-testid="radar-vazio">{saved ? "Nenhum roteiro guardado ainda." : data.hidden ? "Nenhum vídeo passa desses filtros." : "Nenhum vídeo por aqui ainda. Varra um tema ou aumente o período."}</p>}
            {data && data.hidden > 0 && !saved && <p className="text-xs text-gray-500 text-center">{data.hidden} {data.hidden === 1 ? "vídeo escondido" : "vídeos escondidos"} por ter menos de {fmtN(min)} views. <button type="button" className={linkBtn} onClick={() => setMin(0)}>Mostrar todos</button></p>}
          </>
        )}
      </div>
    </div>
  );
}
