"use client";
/* eslint-disable react-hooks/set-state-in-effect -- canal e aba lidos do link e carga inicial */

import { useCallback, useEffect, useState } from "react";
import { Bot, CalendarDays, ClipboardList, Link2, Plus, SquarePlay } from "lucide-react";
import { send } from "@/components/http";
import { Notice } from "@/components/studio/shared";
import { RETURN_MESSAGES } from "@/lib/google/spec";
import AutoTab from "./AutoTab";
import ChannelSetup from "./ChannelSetup";
import ConnectionTab from "./ConnectionTab";
import VideoBoard from "./VideoBoard";
import { type Channel, type Video, input, primary } from "./types";

interface ProjectOpt { _id: string; name: string; icon?: string }

const TABS = [
  { id: "canal", label: "Ficha do canal", icon: ClipboardList },
  { id: "calendario", label: "Calendário e vídeos", icon: CalendarDays },
  { id: "conexao", label: "Canal conectado", icon: Link2 },
  { id: "automatico", label: "Publicação automática", icon: Bot },
] as const;
type Tab = (typeof TABS)[number]["id"];

function setParam(k: string, v: string | null) {
  const url = new URL(window.location.href);
  if (v) url.searchParams.set(k, v);
  else url.searchParams.delete(k);
  window.history.replaceState(null, "", url);
}

/** MÓDULO YOUTUBE: planejar e produzir um canal (método dos 10 prompts), dentro da casca do ContentHub. */
export default function YoutubePanel({ projects, selectedProject, onSelectProject, canManage }: { projects: ProjectOpt[]; selectedProject: string; onSelectProject: (id: string) => void; canManage: boolean }) {
  const project = projects.some((p) => p._id === selectedProject) ? selectedProject : projects[0]?._id || "";
  const [list, setList] = useState<{ channels: Channel[]; sources: { youtube: boolean; youtubeHouse: boolean } } | null>(null);
  const [channelId, setChannelId] = useState("");
  const [channel, setChannel] = useState<Channel | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [tab, setTabState] = useState<Tab>("canal");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad" | "warn" | "info"; text: string } | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const aba = p.get("aba");
    if (aba === "calendario" || aba === "conexao" || aba === "automatico") setTabState(aba);
    // volta do Google: só o código do resultado vem no link, e sai dele depois de lido
    const back = RETURN_MESSAGES[p.get("yt") || ""];
    if (back) setMsg(back);
    if (p.get("yt")) setParam("yt", null);
    if (p.get("canal")) setChannelId(p.get("canal")!);
  }, []);
  function setTab(t: Tab) {
    setTabState(t);
    setParam("aba", t === "canal" ? null : t);
  }

  const loadList = useCallback(async () => {
    if (!project) return;
    const r = await send<{ channels: Channel[]; sources: { youtube: boolean; youtubeHouse: boolean } }>("GET", `/api/youtube/canais?project=${project}`);
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    setList(r.data);
    setChannelId((cur) => (r.data!.channels.some((c) => c._id === cur) ? cur : r.data!.channels[0]?._id || ""));
  }, [project]);
  useEffect(() => { setList(null); setChannel(null); loadList(); }, [loadList]);

  const loadChannel = useCallback(async () => {
    if (!channelId) { setChannel(null); setVideos([]); return; }
    const r = await send<{ channel: Channel; videos: Video[] }>("GET", `/api/youtube/canais/${channelId}`);
    if (!r.ok) { setChannel(null); return; }
    setChannel(r.data!.channel);
    setVideos(r.data!.videos);
  }, [channelId]);
  useEffect(() => { loadChannel(); }, [loadChannel]);
  useEffect(() => { if (channelId) setParam("canal", channelId); }, [channelId]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    const r = await send<Channel>("POST", "/api/youtube/canais", { project, name: newName });
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    setCreating(false);
    setNewName("");
    setTab("canal");
    await loadList();
    setChannelId(r.data!._id);
  }

  if (!projects.length) return <p className="text-sm text-gray-400 py-16 text-center">Crie um projeto primeiro.</p>;
  const channels = list?.channels || [];
  return (
    <div className="flex-1 overflow-auto p-3 md:p-6" data-testid="youtube">
      <div className="max-w-6xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-gray-400 flex items-center gap-2">Projeto
            <select className="bg-gray-800 border border-gray-700 rounded-lg px-2.5 py-2 text-sm text-gray-100 max-w-[180px]" value={project} onChange={(e) => onSelectProject(e.target.value)} data-testid="yt-projeto">
              {projects.map((p) => <option key={p._id} value={p._id}>{p.icon} {p.name}</option>)}
            </select>
          </label>
          {channels.length > 0 && (
            <label className="text-xs text-gray-400 flex items-center gap-2">Canal
              <select className="bg-gray-800 border border-gray-700 rounded-lg px-2.5 py-2 text-sm text-gray-100 max-w-[220px]" value={channelId} onChange={(e) => setChannelId(e.target.value)} data-testid="yt-canal">
                {channels.map((c) => <option key={c._id} value={c._id}>{c.name || c.niche || "Canal sem nome"}</option>)}
              </select>
            </label>
          )}
          {channels.length > 0 && !creating && <button type="button" className="text-xs text-gray-400 hover:text-gray-200 underline underline-offset-2" onClick={() => { setCreating(true); if (tab === "conexao" || tab === "automatico") setTab("canal"); }}>Novo canal</button>}
          {list && (
            <nav className="flex flex-wrap gap-1 md:ml-auto max-w-full" aria-label="Áreas do YouTube">
              {TABS.filter((t) => channel || t.id !== "calendario").map((t) => (
                <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition ${tab === t.id ? "bg-gray-800 text-white font-semibold" : "text-gray-400 hover:bg-gray-800/50"}`} aria-current={tab === t.id ? "page" : undefined} data-testid={`yt-aba-${t.id}`}>
                  <t.icon size={15} />{t.label}{t.id === "calendario" && videos.length > 0 && <span className="text-[11px] text-gray-500 tabular-nums">{videos.length}</span>}
                </button>
              ))}
            </nav>
          )}
        </div>
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Notice>}

        {list && tab !== "conexao" && tab !== "automatico" && (!channels.length || creating) && (
          <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3 max-w-xl" data-testid="yt-novo">
            <div className="flex items-center gap-2 text-gray-100 font-semibold"><SquarePlay size={18} className="text-brand-400" /> {channels.length ? "Novo canal" : "Planeje um canal do YouTube"}</div>
            {!channels.length && <p className="text-sm text-gray-400">Do nicho ao roteiro, na ordem do método dos 10 prompts: nota do nicho, concorrente, identidade, palavras-chave e calendário de 30 dias. Depois, cada vídeo passa por títulos, gancho, roteiro, thumbnail e o checklist de monetização. A ficha do canal entra sozinha em todo pedido à IA.</p>}
            <form onSubmit={create} className="flex flex-wrap items-end gap-2">
              <label className="text-xs text-gray-400 flex-1 min-w-[200px]">Nome provisório (pode deixar em branco)
                <input className={input} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Ex.: canal de aviação" data-testid="yt-novo-nome" />
              </label>
              <button type="submit" className={primary} data-testid="yt-criar"><Plus size={15} /> Começar</button>
              {creating && <button type="button" className="text-xs text-gray-400 hover:text-gray-200 underline underline-offset-2" onClick={() => setCreating(false)}>Cancelar</button>}
            </form>
          </section>
        )}

        {tab === "conexao" && <ConnectionTab key={project} project={project} projectName={projects.find((p) => p._id === project)?.name || ""} canManage={canManage} onMsg={setMsg} />}
        {tab === "automatico" && <AutoTab key={project} project={project} canManage={canManage} onMsg={setMsg} />}
        {channel && !creating && tab === "canal" && (
          <ChannelSetup key={channel._id} channel={channel} youtubeKey={Boolean(list?.sources.youtube)} onChannel={(c) => { setChannel(c); loadList(); }} onVideos={(v) => { setVideos(v); setTab("calendario"); }} onDeleted={() => { setChannelId(""); loadList(); }} />
        )}
        {channel && !creating && tab === "calendario" && (
          <VideoBoard canManage={canManage} onGoConnection={() => setTab("conexao")} channel={channel} videos={videos} onVideos={setVideos} onGoSetup={() => setTab("canal")} />
        )}
      </div>
    </div>
  );
}
