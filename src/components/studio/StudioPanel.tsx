"use client";
/* eslint-disable react-hooks/set-state-in-effect -- aba lida do link e carga inicial */

import { useCallback, useEffect, useState } from "react";
import { Clapperboard, Film, GalleryHorizontalEnd, LayoutTemplate, Library, Mic, Palette } from "lucide-react";
import { send } from "@/components/http";
import type { PostT, ProjectLite } from "@/components/posts/flow";
import { HubText } from "@/components/hub/HubLink";
import { type AiState, hasAi } from "@/lib/hub-ia";
import { type Network, areasOf } from "@/lib/studio/areas";
import { PURPOSE_KEYS } from "@/lib/studio/catalog";
import type { CarouselScript } from "@/lib/studio/script";
import CarouselTab from "./CarouselTab";
import BibliotecaTab from "./BibliotecaTab";
import CenasTab from "./CenasTab";
import Destino from "./Destino";
import KitTab from "./KitTab";
import PadroesTab from "./PadroesTab";
import ReelTab, { JOB_ACTIVE, type JobT } from "./ReelTab";
import VozesTab from "./VozesTab";
import { Notice, linkBtn } from "./shared";

const TABS = [
  { id: "carrossel", label: "Carrossel", icon: GalleryHorizontalEnd },
  { id: "reel", label: "Reel", icon: Clapperboard },
  { id: "cenas", label: "Reel com cenas", icon: Film },
  { id: "padroes", label: "Padrões de vídeo", icon: LayoutTemplate },
  { id: "vozes", label: "Vozes", icon: Mic },
  { id: "biblioteca", label: "Biblioteca de cenas", icon: Library },
  { id: "kit", label: "Kit de marca", icon: Palette },
] as const;
type Tab = (typeof TABS)[number]["id"];

// ESTÚDIO: criar carrossel e Reel a partir do kit de marca do projeto. Vive dentro da casca do
// ContentHub (menu, projeto selecionado) e a aba fica no link (?view=estudio&aba=reel).
export default function StudioPanel({ projects, selectedProject, onSelectProject, carousel, setCarousel, goKeys, onDraft, onOpenPost }: { projects: ProjectLite[]; selectedProject: string; onSelectProject: (id: string) => void; carousel: CarouselScript | null; setCarousel: (s: CarouselScript | null) => void; goKeys: () => void; onDraft: (post: PostT) => void; onOpenPost: (id: string) => void }) {
  const [tab, setTabState] = useState<Tab>("carrossel");
  const [aiState, setAiState] = useState<AiState | null>(null);
  const [redes, setRedes] = useState<Network[]>(["instagram"]);
  const [jobs, setJobs] = useState<JobT[]>([]);
  const [savedPost, setSavedPost] = useState<PostT | null>(null);
  const project = projects.some((p) => p._id === selectedProject) ? selectedProject : projects[0]?._id || "";

  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get("aba");
    if (TABS.some((t) => t.id === a)) setTabState(a as Tab);
  }, []);
  // no celular as abas rolam de lado: a aba aberta fica à vista
  useEffect(() => {
    document.querySelector(`[data-testid="aba-${tab}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);
  function setTab(t: Tab) {
    setTabState(t);
    const url = new URL(window.location.href);
    if (t === "carrossel") url.searchParams.delete("aba");
    else url.searchParams.set("aba", t);
    window.history.replaceState(null, "", url);
  }

  // quais finalidades têm provedor (chave própria ou da casa): decide o que a tela oferece
  const loadAi = useCallback(async () => {
    const r = await send<AiState>("GET", "/api/estudio/chaves");
    if (r.ok) setAiState(r.data);
  }, []);
  const ai: Record<string, boolean> = Object.fromEntries(PURPOSE_KEYS.map((p) => [p, Boolean(aiState && hasAi(aiState, p, areasOf(redes)))]));
  // tem chave, mas não para as redes escolhidas
  const blocked = PURPOSE_KEYS.filter((p) => aiState && !ai[p] && hasAi(aiState, p));
  const loadJobs = useCallback(async () => {
    const r = await send<JobT[]>("GET", "/api/estudio/trabalhos");
    if (!r.ok) return;
    setJobs(r.data!);
  }, []);
  useEffect(() => {
    loadAi();
    loadJobs();
  }, [loadAi, loadJobs]);
  // enquanto houver trabalho andando, a tela acompanha
  const running = jobs.some((j) => JOB_ACTIVE.includes(j.status));
  useEffect(() => {
    if (!running) return;
    const t = setInterval(loadJobs, 3000);
    return () => clearInterval(t);
  }, [running, loadJobs]);

  async function seen(id: string) {
    setJobs((list) => list.map((j) => (j._id === id ? { ...j, seen: true } : j)));
    await send("PUT", `/api/estudio/trabalhos/${id}`, { seen: true });
  }
  const news = jobs.filter((j) => !j.seen && (j.status === "done" || j.status === "failed"));

  if (projects.length === 0) return <p className="text-sm text-gray-400 py-16 text-center">Crie um projeto primeiro: o Estúdio usa o kit de marca do projeto.</p>;
  return (
    <div className="flex-1 overflow-auto p-3 md:p-6" data-testid="estudio">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-gray-400 flex items-center gap-2">Projeto
            <select className="bg-gray-800 border border-gray-700 rounded-lg px-2.5 py-2 text-sm text-gray-100 max-w-[220px]" value={project} onChange={(e) => onSelectProject(e.target.value)} data-testid="estudio-projeto">
              {projects.map((p) => <option key={p._id} value={p._id}>{p.icon} {p.name}</option>)}
            </select>
          </label>
          <nav className="flex gap-1 overflow-x-auto ml-auto max-w-full" aria-label="Áreas do Estúdio">
            {TABS.map((t) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition ${tab === t.id ? "bg-gray-800 text-white font-semibold" : "text-gray-400 hover:bg-gray-800/50"}`} aria-current={tab === t.id ? "page" : undefined} data-testid={`aba-${t.id}`}>
                <t.icon size={15} />{t.label}
              </button>
            ))}
          </nav>
        </div>

        {news.map((j) => (
          <Notice key={j._id} tone={j.status === "done" ? "ok" : "bad"} onClose={() => seen(j._id)}>
            {j.status === "done" ? <>O Reel “{j.title}” ficou pronto e está nos rascunhos. {j.post && <button type="button" className={`${linkBtn} !text-green-100`} onClick={() => { seen(j._id); onOpenPost(j.post!); }}>Ver rascunho</button>}</> : <>O Reel “{j.title}” não deu certo: <HubText text={j.error} /></>}
          </Notice>
        ))}
        {savedPost && <Notice tone="ok" onClose={() => setSavedPost(null)}>Carrossel salvo como rascunho para amanhã às 09:00. <button type="button" className={`${linkBtn} !text-green-100`} onClick={() => { onOpenPost(savedPost._id); setSavedPost(null); }}>Abrir o rascunho</button></Notice>}

        {["carrossel", "reel", "cenas"].includes(tab) && <Destino redes={redes} setRedes={setRedes} blocked={blocked} />}
        {tab === "carrossel" && <CarouselTab key={project} project={project} redes={redes} hasText={Boolean(ai.texto)} script={carousel} setScript={setCarousel} onDraft={(p) => { setSavedPost(p); onDraft(p); }} goKeys={goKeys} />}
        {tab === "reel" && <ReelTab key={project} project={project} redes={redes} ai={ai} carousel={carousel} jobs={jobs} onJobs={loadJobs} onOpenPost={onOpenPost} goKeys={goKeys} />}
        {tab === "cenas" && <CenasTab key={project} project={project} redes={redes} ai={ai} jobs={jobs} onJobs={loadJobs} onOpenPost={onOpenPost} goTab={setTab} goKeys={goKeys} />}
        {tab === "padroes" && <PadroesTab key={project} project={project} />}
        {tab === "vozes" && <VozesTab key={project} projects={projects} project={project} goKeys={goKeys} />}
        {tab === "biblioteca" && <BibliotecaTab />}
        {tab === "kit" && <KitTab key={project} project={project} />}
      </div>
    </div>
  );
}
