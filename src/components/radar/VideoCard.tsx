"use client";

import { useState } from "react";
import { Camera, Check, Copy, ExternalLink, FileText, Lightbulb, Loader2, Music2, SquarePlay } from "lucide-react";
import { send } from "@/components/http";
import { Notice, linkBtn } from "@/components/studio/shared";
import { btn, generate, input, primary, when } from "@/components/youtube/types";
import { RADAR_NETWORKS } from "@/lib/radar/spec";
import { type RadarVideoT, fmtAge, fmtN, fmtRatio, fmtSecs } from "./types";

const ICON = { youtube: SquarePlay, tiktok: Music2, instagram: Camera };

function Stat({ value, label, strong, title }: { value: string; label: string; strong?: boolean; title?: string }) {
  return <div className="min-w-0" title={title}><p className={`tabular-nums truncate ${strong ? "text-xl font-bold text-brand-400 leading-6" : "text-sm font-semibold text-gray-200 leading-6"}`}>{value}</p><p className="text-[11px] text-gray-500 leading-tight">{label}</p></div>;
}

/** Um vídeo do ranking, com a hipótese e o roteiro abertos embaixo (a IA só roda no clique). */
export default function VideoCard({ v, pos, themeName, onChange, onOpenPost, onDraft }: { v: RadarVideoT; pos: number; themeName: string; onChange: (v: RadarVideoT) => void; onOpenPost: (id: string) => void; onDraft: () => void }) {
  const [open, setOpen] = useState<"" | "porque" | "roteiro">("");
  const [busy, setBusy] = useState<"" | "porque" | "roteiro" | "salvar" | "rascunho">("");
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const Icon = ICON[v.network];
  const text = draft ?? v.script?.text ?? "";
  const dirty = draft !== null && draft !== v.script?.text;

  async function ai(etapa: "porque" | "roteiro") {
    setBusy(etapa); setErr(""); setOpen(etapa);
    const r = await generate(`/api/radar/videos/${v._id}/gerar`, { etapa });
    setBusy("");
    if (!r.ok) { if (r.error) setErr(r.error); else if (!(etapa === "porque" ? v.why : v.script)) setOpen(""); return; }
    setDraft(null);
    onChange((r.data as unknown as { video: RadarVideoT }).video);
  }
  function toggle(etapa: "porque" | "roteiro") {
    if (open === etapa) { setOpen(""); setErr(""); } else if (etapa === "porque" ? v.why : v.script) { setOpen(etapa); setErr(""); } else ai(etapa);
  }
  async function save(): Promise<boolean> {
    if (!dirty) return true;
    setBusy("salvar"); setErr("");
    const r = await send<RadarVideoT>("PUT", `/api/radar/videos/${v._id}`, { script: text });
    setBusy("");
    if (!r.ok) { setErr(r.error); return false; }
    setDraft(null);
    onChange(r.data!);
    return true;
  }
  async function toPost() {
    if (!(await save())) return;
    setBusy("rascunho");
    const r = await send<{ post: string; video: RadarVideoT }>("POST", `/api/radar/videos/${v._id}/rascunho`, {});
    setBusy("");
    if (!r.ok) return setErr(r.error);
    onChange(r.data!.video);
    onDraft();
  }
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { setErr("O navegador não deixou copiar. Selecione o texto e copie à mão."); }
  }

  return (
    <article className="bg-gray-900 border border-gray-800 rounded-xl p-3 md:p-4" data-testid="radar-video">
      <div className="flex gap-3 md:gap-4">
        <a href={v.url} target="_blank" rel="noopener noreferrer" className="relative shrink-0 w-24 h-16 md:w-36 md:h-[81px] rounded-lg overflow-hidden bg-gray-800 flex items-center justify-center text-gray-500" aria-label={`Abrir no ${RADAR_NETWORKS[v.network]}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- miniatura pública do YouTube */}
          {v.thumbnail ? <img src={v.thumbnail} alt="" loading="lazy" className="w-full h-full object-cover" /> : <Icon size={26} />}
          {v.seconds != null && <span className="absolute bottom-1 right-1 text-[10px] bg-black/75 text-white rounded px-1 tabular-nums">{fmtSecs(v.seconds)}</span>}
        </a>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-100 line-clamp-2 [overflow-wrap:anywhere]"><span className="text-gray-500 font-normal tabular-nums mr-1.5">{pos}.</span>{v.title}</p>
          <p className="text-xs text-gray-400 mt-1 flex flex-wrap items-center gap-x-1.5"><Icon size={13} className="shrink-0" /><span>{RADAR_NETWORKS[v.network]}</span><span>·</span><span className="truncate max-w-[180px]">{v.author}</span><span>·</span><span>{fmtAge(v.age)}</span>{themeName && <><span>·</span><span>{themeName}</span></>}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div className="grid grid-cols-4 gap-3 md:gap-6 w-full md:w-auto md:min-w-[430px]">
          {v.ratio != null ? <Stat strong value={fmtRatio(v.ratio)} label="views por inscrito" /> : <Stat value="n/d" label="inscritos não informados" title="A fonte não disse quantos inscritos o canal tem, então não dá para comparar." />}
          <Stat value={fmtN(v.views)} label="views" title={`${v.views.toLocaleString("pt-BR")} views, lidas em ${when(v.measuredAt)}`} />
          <Stat value={v.followers != null ? fmtN(v.followers) : "?"} label={v.network === "youtube" ? "inscritos" : "seguidores"} />
          <Stat value={v.perDay != null ? fmtN(v.perDay) : "?"} label="views por dia" title="Média desde a publicação até a última leitura" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={`${btn} ${open === "porque" ? "bg-gray-800" : ""}`} disabled={busy !== ""} onClick={() => toggle("porque")} aria-expanded={open === "porque"} data-testid="radar-porque">{busy === "porque" ? <Loader2 size={15} className="animate-spin" /> : <Lightbulb size={15} />} Por que funcionou</button>
          <button type="button" className={`${btn} ${open === "roteiro" ? "bg-gray-800" : ""}`} disabled={busy !== ""} onClick={() => toggle("roteiro")} aria-expanded={open === "roteiro"} data-testid="radar-roteiro">{busy === "roteiro" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} {v.script ? "Ver roteiro" : "Virar roteiro"}</button>
          <a href={v.url} target="_blank" rel="noopener noreferrer" className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800" title="Abrir o original" aria-label="Abrir o original"><ExternalLink size={16} /></a>
        </div>
      </div>
      {open && (
        <div className="mt-3 pt-3 border-t border-gray-800 space-y-3">
          {err && <Notice tone="bad" onClose={() => setErr("")}>{err}</Notice>}
          {busy === open && <p className="text-sm text-gray-400" role="status">{open === "porque" ? "Analisando os dados do vídeo…" : "Escrevendo um roteiro original…"} Pode levar até um minuto.</p>}
          {open === "porque" && v.why && busy !== "porque" && (
            <div data-testid="radar-porque-texto">
              <p className="text-xs text-amber-200 mb-2">Hipótese da IA, só com título, legenda, duração e números. Ela não viu o vídeo.</p>
              <p className="text-sm text-gray-200 whitespace-pre-wrap leading-relaxed max-w-3xl">{v.why.text}</p>
              <button type="button" className={`${linkBtn} mt-2`} onClick={() => ai("porque")} disabled={busy !== ""}>Analisar de novo</button>
            </div>
          )}
          {open === "roteiro" && v.script && busy !== "roteiro" && (
            <div className="space-y-2" data-testid="radar-roteiro-texto">
              <p className="text-xs text-gray-400">Roteiro novo, inspirado só no formato. {text.includes("[CONFERIR]") && <span className="text-amber-200">Confira os trechos marcados com [CONFERIR] antes de gravar.</span>}</p>
              <textarea className={`${input} leading-relaxed`} rows={16} value={text} onChange={(e) => setDraft(e.target.value)} aria-label="Roteiro" />
              <div className="flex flex-wrap items-center gap-2">
                {v.script.post ? <button type="button" className={primary} onClick={() => onOpenPost(v.script!.post!)} data-testid="radar-abrir-post">Abrir o rascunho</button> : <button type="button" className={primary} disabled={busy !== ""} onClick={toPost} data-testid="radar-rascunho">{busy === "rascunho" && <Loader2 size={15} className="animate-spin" />} Criar rascunho no calendário</button>}
                <button type="button" className={btn} onClick={copy} data-testid="radar-copiar">{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copiado" : "Copiar"}</button>
                {dirty && <button type="button" className={btn} disabled={busy !== ""} onClick={save}>Salvar alterações</button>}
                <button type="button" className={linkBtn} disabled={busy !== ""} onClick={() => { if (window.confirm("Escrever outro roteiro? O atual será trocado.")) ai("roteiro"); }}>Escrever outro</button>
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
