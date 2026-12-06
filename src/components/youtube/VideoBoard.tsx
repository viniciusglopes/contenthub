"use client";
/* eslint-disable react-hooks/set-state-in-effect -- vídeo aberto lido do link */

import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Plus, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import { send } from "@/components/http";
import { Field, Notice } from "@/components/studio/shared";
import { CHECKLIST, FORMATS, ROLES, VIDEO_STATUS, VIDEO_STEPS, type VideoStep, hexColors } from "@/lib/youtube/spec";
import StepText from "./StepText";
import UploadTab from "./UploadTab";
import { type Channel, type Video, btn, generate, input, primary } from "./types";

const ROLE_LABEL: Record<string, string> = Object.fromEntries(ROLES.map((r) => [r.id, r.label]));
const ROLE_CLS: Record<string, string> = { base: "bg-sky-500/15 text-sky-200", seo: "bg-emerald-500/15 text-emerald-200", entretenimento: "bg-fuchsia-500/15 text-fuchsia-200" };
const dayLabel = (v: Video) => (v.date ? v.date.split("-").reverse().slice(0, 2).join("/") : v.day ? `dia ${v.day}` : "sem dia");

function setParam(k: string, v: string | null) {
  const url = new URL(window.location.href);
  if (v) url.searchParams.set(k, v);
  else url.searchParams.delete(k);
  window.history.replaceState(null, "", url);
}

function VideoCard({ v, onOpen, onDragStart }: { v: Video; onOpen: () => void; onDragStart: (e: React.DragEvent) => void }) {
  const doneSteps = VIDEO_STEPS.filter((s) => v.steps[s.id].text).length;
  return (
    <button type="button" draggable onDragStart={onDragStart} onClick={onOpen} className="w-full text-left bg-gray-900 border border-gray-800 hover:border-gray-600 rounded-lg p-2.5 space-y-1.5 transition" data-testid="yt-cartao">
      <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
        <span className="tabular-nums">{dayLabel(v)}{v.week ? ` · sem. ${v.week}` : ""}</span>
        {v.role && <span className={`ml-auto px-1.5 py-0.5 rounded ${ROLE_CLS[v.role] || "bg-gray-800 text-gray-300"}`}>{ROLE_LABEL[v.role] || v.role}</span>}
      </div>
      <p className="text-sm text-gray-100 leading-snug line-clamp-3">{v.chosenTitle || v.workingTitle}</p>
      <div className="flex items-center gap-2 text-[11px] text-gray-500 min-w-0">
        {v.format && <span className="shrink-0">{v.format}</span>}
        {v.keyword && <span className="truncate" title={v.keyword}>· {v.keyword}</span>}
        <span className="ml-auto shrink-0 tabular-nums" title="etapas com texto">{doneSteps}/4</span>
      </div>
    </button>
  );
}

function NewVideo({ channel, onDone, onCancel }: { channel: Channel; onDone: (v: Video) => void; onCancel: () => void }) {
  const [f, setF] = useState({ workingTitle: "", day: "", keyword: "", format: "", role: "" });
  const [err, setErr] = useState<{ msg: string; field?: string } | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await send<Video>("POST", "/api/youtube/videos", { channel: channel._id, ...f });
    if (!r.ok) return setErr({ msg: r.error, field: r.field });
    onDone(r.data!);
  }
  return (
    <form onSubmit={submit} className="bg-gray-900 border border-gray-800 rounded-xl p-4 grid sm:grid-cols-6 gap-3 items-end" data-testid="yt-novo-video">
      <Field label="Ideia ou título provisório" className="sm:col-span-3" error={err?.field === "workingTitle" ? err.msg : undefined}><input className={input} value={f.workingTitle} onChange={(e) => setF({ ...f, workingTitle: e.target.value })} autoFocus /></Field>
      <Field label="Dia (1 a 30)"><input className={input} inputMode="numeric" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value.replace(/\D/g, "").slice(0, 2) })} /></Field>
      <Field label="Palavra-chave" className="sm:col-span-2"><input className={input} value={f.keyword} onChange={(e) => setF({ ...f, keyword: e.target.value })} /></Field>
      <div className="sm:col-span-6 flex items-center gap-3">
        <button type="submit" className={primary}>Adicionar</button>
        <button type="button" className="text-xs text-gray-400 hover:text-gray-200 underline underline-offset-2" onClick={onCancel}>Cancelar</button>
        {err && err.field !== "workingTitle" && <span className="text-xs text-red-400">{err.msg}</span>}
      </div>
    </form>
  );
}

type Tab = VideoStep | "checklist" | "enviar";

function VideoEditor({ video, canManage, onGoConnection, onClose, onSaved, onDeleted }: { video: Video; canManage: boolean; onGoConnection: () => void; onClose: () => void; onSaved: (v: Video) => void; onDeleted: () => void }) {
  const [tab, setTabState] = useState<Tab>(() => {
    const p = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("etapa") : null;
    return (p === "checklist" || (p === "enviar" && video.status === "pronto") || VIDEO_STEPS.some((s) => s.id === p) ? p : VIDEO_STEPS.find((s) => !video.steps[s.id].text)?.id || "checklist") as Tab;
  });
  const init = () => ({ workingTitle: video.workingTitle, chosenTitle: video.chosenTitle, keyword: video.keyword, format: video.format, role: video.role, steps: Object.fromEntries(VIDEO_STEPS.map((s) => [s.id, video.steps[s.id].text])) as Record<VideoStep, string>, checklist: { ...video.checklist } });
  const [d, setD] = useState(init);
  const [base, setBase] = useState(init);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad" | "warn"; text: string } | null>(null);
  const dirty = JSON.stringify(d) !== JSON.stringify(base);
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && !dirty && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [dirty, onClose]);

  function setTab(t: Tab) { setTabState(t); setParam("etapa", t); }
  function take(v: Video) {
    const n = { workingTitle: v.workingTitle, chosenTitle: v.chosenTitle, keyword: v.keyword, format: v.format, role: v.role, steps: Object.fromEntries(VIDEO_STEPS.map((s) => [s.id, v.steps[s.id].text])) as Record<VideoStep, string>, checklist: { ...v.checklist } };
    setD(n); setBase(n); onSaved(v);
  }
  async function save(extra: Record<string, unknown> = {}, quiet = false): Promise<Video | null> {
    setBusy("salvar");
    const body: Record<string, unknown> = { ...d, ...extra };
    if (JSON.stringify(d.checklist) === JSON.stringify(base.checklist)) delete body.checklist; // só manda o que mudou
    const r = await send<Video>("PUT", `/api/youtube/videos/${video._id}`, body);
    setBusy("");
    if (!r.ok) { setMsg({ tone: "bad", text: r.error }); return null; }
    take(r.data!);
    if (!quiet) setMsg({ tone: "ok", text: extra.status === "pronto" ? "Vídeo pronto. Quando o arquivo estiver editado, use a aba Enviar ao YouTube." : "Salvo." });
    return r.data!;
  }
  async function gen(etapa: VideoStep) {
    if (dirty && !(await save({}, true))) return;
    setBusy(etapa); setMsg(null);
    const r = await generate(`/api/youtube/videos/${video._id}/gerar`, { etapa });
    setBusy("");
    if (!r.ok) { if (r.error) setMsg({ tone: "bad", text: r.error }); return; }
    take(r.data!.video!);
    if (r.data!.warnings?.length) setMsg({ tone: "warn", text: r.data!.warnings.join(" ") });
  }
  async function remove() {
    if (!window.confirm("Apagar este vídeo do calendário?")) return;
    const r = await send("DELETE", `/api/youtube/videos/${video._id}`);
    if (r.ok) onDeleted(); else setMsg({ tone: "bad", text: r.error });
  }

  const titles: { titulo: string; tipo: string }[] = video.steps.titulos.data?.titulos || [];
  const allChecked = CHECKLIST.every((i) => d.checklist[i.key]);
  const step = VIDEO_STEPS.find((s) => s.id === tab);
  const colors = tab === "thumbnail" ? hexColors(d.steps.thumbnail) : [];
  const words = tab === "roteiro" ? d.steps.roteiro.replace(/\[[^\]]+\]/g, " ").split(/\s+/).filter(Boolean).length : 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => !dirty && onClose()}>
      <aside className="w-full sm:max-w-3xl h-full bg-gray-950 border-l border-gray-800 flex flex-col" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Vídeo" data-testid="yt-editor">
        <header className="p-4 border-b border-gray-800 space-y-3">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[11px] text-gray-500">{dayLabel(video)}{video.week ? ` · semana ${video.week}` : ""}{video.role ? ` · ${ROLE_LABEL[video.role] || video.role}` : ""}</p>
              <h3 className="text-base font-bold text-white leading-snug line-clamp-2">{d.chosenTitle || d.workingTitle}</h3>
            </div>
            <span className="text-[11px] px-2 py-1 rounded-full bg-gray-800 text-gray-200 shrink-0" data-testid="yt-status">{VIDEO_STATUS.find((s) => s.id === video.status)?.label}</span>
            <button type="button" className="p-1.5 text-gray-400 hover:text-white" aria-label="Fechar" onClick={() => (!dirty || window.confirm("Fechar sem salvar?")) && onClose()}><X size={18} /></button>
          </div>
          <nav className="flex gap-1 overflow-x-auto" aria-label="Etapas do vídeo">
            {[...VIDEO_STEPS.map((s) => ({ id: s.id as Tab, label: s.label.replace("Briefing da thumbnail", "Thumbnail"), ok: Boolean(video.steps[s.id].text) })), { id: "checklist" as Tab, label: "Checklist", ok: video.missing.length === 0 }, ...(video.status === "pronto" ? [{ id: "enviar" as Tab, label: "Enviar ao YouTube", ok: false }] : [])].map((t, i) => (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm whitespace-nowrap ${tab === t.id ? "bg-gray-800 text-white font-semibold" : "text-gray-400 hover:bg-gray-800/50"}`} data-testid={`yt-etapa-${t.id}`}>
                <span className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center ${t.ok ? "bg-green-500/20 text-green-300" : "bg-gray-700 text-gray-300"}`}>{t.ok ? <Check size={10} /> : i + 1}</span>{t.label}
              </button>
            ))}
          </nav>
        </header>

        <div className="flex-1 overflow-auto p-4 space-y-4">
          {msg && <Notice tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Notice>}
          {step && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-gray-400 flex-1 min-w-[200px]">Prompt {step.prompt}: {step.hint}. A ficha do canal e as etapas anteriores entram sozinhas.</p>
              <button type="button" className={video.steps[step.id].text ? btn : primary} onClick={() => gen(step.id)} disabled={Boolean(busy)} data-testid={`yt-gerar-${step.id}`}>
                {busy === step.id ? <Loader2 size={15} className="animate-spin" /> : video.steps[step.id].text ? <RefreshCw size={14} /> : <Sparkles size={15} />} {busy === step.id ? "Gerando..." : video.steps[step.id].text ? "Gerar de novo" : `Gerar ${step.label.toLowerCase()}`}
              </button>
            </div>
          )}

          {tab === "titulos" && (
            <>
              <div className="grid sm:grid-cols-3 gap-3">
                <Field label="Ideia (linha do calendário)" className="sm:col-span-3"><input className={input} value={d.workingTitle} onChange={(e) => setD({ ...d, workingTitle: e.target.value })} /></Field>
                <Field label="Palavra-chave"><input className={input} value={d.keyword} onChange={(e) => setD({ ...d, keyword: e.target.value })} /></Field>
                <Field label="Formato"><select className={input} value={d.format} onChange={(e) => setD({ ...d, format: e.target.value })}><option value="">livre</option>{FORMATS.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
                <Field label="Papel"><select className={input} value={d.role} onChange={(e) => setD({ ...d, role: e.target.value })}><option value="">livre</option>{ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>
              </div>
              {titles.length > 0 && (
                <fieldset className="space-y-1.5" data-testid="yt-titulos">
                  <legend className="text-xs text-gray-400 mb-1">Escolha o título (segue para gancho, roteiro e thumbnail)</legend>
                  {titles.map((t) => (
                    <label key={t.titulo} className={`flex items-start gap-2 px-3 py-2 rounded-lg border cursor-pointer text-sm ${d.chosenTitle === t.titulo ? "border-brand-500/70 bg-gray-800/60 text-white" : "border-gray-800 text-gray-300 hover:bg-gray-900"}`}>
                      <input type="radio" name="titulo" className="mt-1" checked={d.chosenTitle === t.titulo} onChange={() => setD({ ...d, chosenTitle: t.titulo })} />
                      <span className="flex-1">{t.titulo}</span>
                      {t.titulo === video.steps.titulos.data?.melhor && <span className="text-[11px] text-brand-300 shrink-0">mais forte</span>}
                      <span className="text-[11px] text-gray-500 shrink-0">{t.tipo}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              <Field label="Título escolhido (pode ajustar)"><input className={input} value={d.chosenTitle} onChange={(e) => setD({ ...d, chosenTitle: e.target.value })} data-testid="yt-titulo-escolhido" /></Field>
              <StepText label="Texto da etapa" value={d.steps.titulos} onChange={(t) => setD({ ...d, steps: { ...d.steps, titulos: t } })} step={video.steps.titulos} rows={8} testid="yt-texto-titulos" />
            </>
          )}
          {tab === "gancho" && <StepText label="Primeiros 60 segundos (4 blocos)" value={d.steps.gancho} onChange={(t) => setD({ ...d, steps: { ...d.steps, gancho: t } })} step={video.steps.gancho} rows={16} testid="yt-texto-gancho" placeholder="[0 a 5s]&#10;...&#10;[5 a 20s]&#10;...&#10;[20 a 40s]&#10;...&#10;[40 a 60s]&#10;..." />}
          {tab === "roteiro" && (
            <>
              <StepText label="Roteiro de narração (4 fases)" value={d.steps.roteiro} onChange={(t) => setD({ ...d, steps: { ...d.steps, roteiro: t } })} step={video.steps.roteiro} rows={24} testid="yt-texto-roteiro" />
              <p className="text-[11px] text-gray-500 tabular-nums">{words.toLocaleString("pt-BR")} palavras · cerca de {Math.round(words / 150)} min de narração. Leia em voz alta e corte o que você não falaria: é a sua perspectiva que separa o vídeo de conteúdo genérico. Trechos com [CONFERIR] precisam de fonte antes de gravar.</p>
            </>
          )}
          {tab === "thumbnail" && (
            <>
              {colors.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Cores do briefing">{colors.map((c) => <span key={c} className="inline-flex items-center gap-1.5 text-[11px] text-gray-300"><span className="w-6 h-6 rounded border border-gray-700" style={{ background: c }} />{c}</span>)}</div>}
              <StepText label="Briefing da thumbnail" value={d.steps.thumbnail} onChange={(t) => setD({ ...d, steps: { ...d.steps, thumbnail: t } })} step={video.steps.thumbnail} rows={18} testid="yt-texto-thumbnail" />
              <p className="text-[11px] text-gray-500">Thumbnail em 16:9, JPG ou PNG, 3840x2160 recomendado e no mínimo 640 px de largura. Subir thumbnail personalizada pede o telefone confirmado no Studio.</p>
            </>
          )}
          {tab === "enviar" && <UploadTab video={video} canManage={canManage} onGoConnection={onGoConnection} />}
          {tab === "checklist" && (
            <div className="space-y-3" data-testid="yt-checklist">
              <p className="text-xs text-gray-400">Antes de cada upload: as 8 perguntas que o revisor do Programa de Parcerias olha num canal dark. Se uma falhar, o vídeo volta para a edição.</p>
              {CHECKLIST.map((i) => (
                <label key={i.key} className="flex items-start gap-3 px-3 py-2.5 rounded-lg border border-gray-800 cursor-pointer hover:bg-gray-900">
                  <input type="checkbox" className="mt-0.5 w-4 h-4" checked={Boolean(d.checklist[i.key])} onChange={(e) => setD({ ...d, checklist: { ...d.checklist, [i.key]: e.target.checked } })} data-testid={`yt-check-${i.key}`} />
                  <span className="text-sm text-gray-200">{i.label}</span>
                </label>
              ))}
              {!video.steps.roteiro.text && <p className="text-xs text-gray-500">Para marcar Pronto também falta o roteiro.</p>}
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={primary} disabled={!allChecked || !d.steps.roteiro || busy === "salvar" || video.status === "pronto"} onClick={() => save({ status: "pronto" })} data-testid="yt-pronto">
                  <Check size={15} /> {video.status === "pronto" ? "Pronto" : "Marcar como pronto"}
                </button>
                {!allChecked && <span className="text-xs text-gray-500">Faltam {CHECKLIST.filter((i) => !d.checklist[i.key]).length} itens.</span>}
              </div>
            </div>
          )}
        </div>

        <footer className="p-3 border-t border-gray-800 flex items-center gap-3">
          <button type="button" className="text-xs text-gray-500 hover:text-red-300 inline-flex items-center gap-1" onClick={remove}><Trash2 size={12} /> Apagar vídeo</button>
          <span className="ml-auto text-xs text-gray-500">{dirty ? "Alterações não salvas" : ""}</span>
          <button type="button" className={primary} onClick={() => save()} disabled={!dirty || busy === "salvar"} data-testid="yt-salvar-video">{busy === "salvar" ? "Salvando..." : "Salvar"}</button>
        </footer>
      </aside>
    </div>
  );
}

/** Quadro do calendário: uma coluna por situação; cartão abre o editor do vídeo por cima do quadro. */
export default function VideoBoard({ canManage, onGoConnection, channel, videos, onVideos, onGoSetup }: { canManage: boolean; onGoConnection: () => void; channel: Channel; videos: Video[]; onVideos: (v: Video[]) => void; onGoSetup: () => void }) {
  const [open, setOpen] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<{ tone: "bad" | "ok"; text: string } | null>(null);
  const [roleFilter, setRoleFilter] = useState("");
  useEffect(() => { const v = new URLSearchParams(window.location.search).get("video"); if (v) setOpen(v); }, []);
  function openVideo(id: string) { setOpen(id); setParam("video", id || null); if (!id) setParam("etapa", null); }
  const shown = useMemo(() => videos.filter((v) => !roleFilter || v.role === roleFilter), [videos, roleFilter]);
  const replace = (v: Video) => onVideos(videos.map((x) => (x._id === v._id ? v : x)));

  async function move(id: string, status: string) {
    const v = videos.find((x) => x._id === id);
    if (!v || v.status === status) return;
    const r = await send<Video>("PUT", `/api/youtube/videos/${id}`, { status });
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    replace(r.data!);
  }
  const current = videos.find((v) => v._id === open);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {!adding && <button type="button" className={`${btn}`} onClick={() => setAdding(true)} data-testid="yt-add-video"><Plus size={14} /> Novo vídeo</button>}
        <div className="flex gap-1 flex-wrap" role="group" aria-label="Filtrar por papel">
          {[{ id: "", label: "Todos" }, ...ROLES].map((r) => (
            <button key={r.id} type="button" onClick={() => setRoleFilter(r.id)} className={`px-2.5 py-1.5 rounded-full text-xs border ${roleFilter === r.id ? "border-gray-500 bg-gray-800 text-white" : "border-gray-800 text-gray-400 hover:bg-gray-800/50"}`} aria-pressed={roleFilter === r.id}>
              {r.label} <span className="tabular-nums text-gray-500">{r.id ? videos.filter((v) => v.role === r.id).length : videos.length}</span>
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-gray-500">{videos.filter((v) => v.status === "pronto").length} de {videos.length} prontos</span>
      </div>
      {msg && <Notice tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Notice>}
      {adding && <NewVideo channel={channel} onCancel={() => setAdding(false)} onDone={(v) => { setAdding(false); onVideos([...videos, v]); }} />}
      {!videos.length && !adding && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 text-center space-y-2">
          <p className="text-sm text-gray-300">Nenhum vídeo ainda.</p>
          <p className="text-xs text-gray-500">Gere o calendário de 30 dias no último passo da ficha ou adicione um vídeo à mão.</p>
          <button type="button" className={primary} onClick={onGoSetup}>Ir para o calendário da ficha</button>
        </div>
      )}
      {videos.length > 0 && (
        <div className="flex gap-3 overflow-x-auto pb-3 snap-x" data-testid="yt-quadro">
          {VIDEO_STATUS.map((s) => {
            const col = shown.filter((v) => v.status === s.id).sort((a, b) => (a.day ?? 99) - (b.day ?? 99) || a.order - b.order);
            return (
              <section key={s.id} className="w-[78vw] sm:w-60 shrink-0 snap-start bg-gray-900/40 border border-gray-800 rounded-xl p-2 space-y-2 min-h-40" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); move(e.dataTransfer.getData("text/plain"), s.id); }} data-testid={`yt-coluna-${s.id}`}>
                <h4 className="flex items-center justify-between px-1 text-xs font-semibold text-gray-300 uppercase tracking-wide">{s.label}<span className="tabular-nums text-gray-500 font-normal">{col.length}</span></h4>
                {col.map((v) => <VideoCard key={v._id} v={v} onOpen={() => openVideo(v._id)} onDragStart={(e) => e.dataTransfer.setData("text/plain", v._id)} />)}
              </section>
            );
          })}
        </div>
      )}
      {current && <VideoEditor key={current._id} video={current} canManage={canManage} onGoConnection={() => { openVideo(""); onGoConnection(); }} onClose={() => openVideo("")} onSaved={replace} onDeleted={() => { onVideos(videos.filter((v) => v._id !== current._id)); openVideo(""); }} />}
    </div>
  );
}
