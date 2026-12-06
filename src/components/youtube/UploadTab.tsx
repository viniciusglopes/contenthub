"use client";
/* eslint-disable react-hooks/set-state-in-effect -- carga inicial e acompanhamento do envio */

import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Lock, Upload } from "lucide-react";
import { send } from "@/components/http";
import { Field, Notice, linkBtn } from "@/components/studio/shared";
import { FILE_LIMITS, YT_LIMITS, bytesOf, splitTags, tagsLength } from "@/lib/google/spec";
import { fmtBytes } from "@/lib/media/specs";
import { Avatar } from "./ConnectionTab";
import { type Video, btn, input, primary, when } from "./types";

interface Up { _id: string; status: "fila" | "enviando" | "enviado" | "falhou" | "cancelado" | "conferir"; title: string; fileName: string; bytes: number; sent: number; finishing: boolean; error: string; videoId: string; privacy: string; byName: string; createdAt: string; finishedAt: string | null; waiting: boolean; current: boolean }
interface FileRow { _id: string; name: string; bytes: number; durationMs: number | null; width: number | null; height: number | null; createdAt: string }
interface Options { uploads: Up[]; channel: { id: string; title: string; handle: string; thumb: string; status: string; canUpload: boolean } | null; library: FileRow[] }

const dur = (ms: number | null) => (ms ? `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}` : "");

/** Manda o arquivo em pedaços de 4 MB; pedaço que falha é repetido e o servidor diz de onde continuar. */
async function sendFile(file: File, onPct: (p: number) => void): Promise<{ asset?: FileRow; error?: string }> {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  let from = 0;
  let fails = 0;
  while (from < file.size) {
    const q = new URLSearchParams({ envio: id, de: String(from), total: String(file.size), name: file.name });
    try {
      const res = await fetch(`/api/uploads/partes?${q}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file.slice(from, from + FILE_LIMITS.partBytes) });
      const d = await res.json().catch(() => null);
      if (res.ok && d?.done) return { asset: d.asset };
      if (res.ok && typeof d?.next === "number") { from = d.next; fails = 0; onPct(Math.round((from / file.size) * 100)); continue; }
      if (res.status < 500 || res.status === 507) return { error: d?.error || "Não deu para enviar esse arquivo." };
    } catch { /* sem conexão: tenta de novo */ }
    if (++fails > 6) return { error: "A conexão caiu durante o envio. Tente de novo." };
    await new Promise((r) => setTimeout(r, 1500 * fails));
  }
  return { error: "O envio não terminou. Tente de novo." };
}

function Progress({ u, canManage, onChange, onAgain }: { u: Up; canManage: boolean; onChange: () => void; onAgain: () => void }) {
  const [err, setErr] = useState("");
  const pct = Math.min(100, Math.floor((u.sent / u.bytes) * 100));
  const live = u.status === "fila" || u.status === "enviando";
  const act = async (acao: string) => { const r = await send("PUT", `/api/youtube/envios/${u._id}`, { acao }); setErr(r.ok ? "" : r.error); onChange(); };
  const label = { fila: u.waiting ? "O YouTube não respondeu. Nova tentativa em instantes, de onde parou." : "Na fila", enviando: u.finishing ? "Terminando no YouTube..." : `Enviando ao YouTube: ${pct}%`, enviado: u.videoId ? "Enviado como privado" : "Enviado (canal desconectado depois)", falhou: "O envio parou", cancelado: "Cancelado", conferir: "Confira no YouTube Studio" }[u.status];
  return (
    <div className="border border-gray-800 rounded-xl p-4 space-y-2.5 bg-gray-900" data-testid="yt-envio" data-status={u.status}>
      <p className="text-sm font-semibold text-gray-100">{u.status === "enviado" && u.privacy && u.privacy !== "private" ? "Enviado" : label}</p>
      <p className="text-xs text-gray-400 break-words">{u.title} · {fmtBytes(u.bytes)} · {when(u.createdAt)}{u.byName ? ` · ${u.byName}` : ""}</p>
      {(live || u.status === "falhou") && <div className="h-2 rounded bg-gray-800 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso do envio"><div className="h-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} /></div>}
      {live && <p className="text-xs text-gray-500">Pode fechar esta tela: o envio continua no servidor.</p>}
      {u.error && <Notice tone={u.status === "enviado" ? "bad" : "warn"}>{u.error}</Notice>}
      {err && <p className="text-xs text-red-400" role="alert">{err}</p>}
      <div className="flex flex-wrap items-center gap-4">
        {u.status === "enviado" && u.videoId && <a className={btn} href={`https://studio.youtube.com/video/${u.videoId}/edit`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Abrir no YouTube Studio</a>}
        {u.status === "conferir" && <a className={btn} href="https://studio.youtube.com" target="_blank" rel="noreferrer"><ExternalLink size={14} /> Abrir o YouTube Studio</a>}
        {canManage && u.status === "falhou" && u.current && <button type="button" className={primary} onClick={() => act("continuar")} data-testid="yt-continuar">Continuar envio</button>}
        {canManage && live && !u.finishing && <button type="button" className={linkBtn} onClick={() => act("cancelar")}>Cancelar envio</button>}
        {canManage && u.current && ["enviado", "conferir", "falhou"].includes(u.status) && <button type="button" className={linkBtn} onClick={() => window.confirm("Enviar de novo cria outro vídeo no canal se o anterior tiver chegado. Continuar?") && onAgain()} data-testid="yt-de-novo">Enviar outro arquivo</button>}
      </div>
    </div>
  );
}

function YesNo({ legend, hint, value, onChange, error, testid }: { legend: string; hint: string; value: boolean | null; onChange: (v: boolean) => void; error?: string; testid: string }) {
  return (
    <fieldset className={`border rounded-lg px-3 py-2.5 ${error ? "border-red-500/70" : "border-gray-800"}`}>
      <legend className="sr-only">{legend}</legend>
      <p className="text-sm text-gray-200">{legend}</p>
      <p className="text-xs text-gray-500 mt-0.5">{hint}</p>
      <div className="flex gap-5 mt-2">
        {[true, false].map((v) => <label key={String(v)} className="flex items-center gap-2 text-sm text-gray-200 cursor-pointer py-1"><input type="radio" name={testid} className="w-4 h-4" checked={value === v} onChange={() => onChange(v)} data-testid={`${testid}-${v ? "sim" : "nao"}`} />{v ? "Sim" : "Não"}</label>)}
      </div>
      {error && <p className="text-xs text-red-400" role="alert">{error}</p>}
    </fieldset>
  );
}

/** Aba Enviar do cartão Pronto: arquivo, dados do vídeo, confirmação e andamento. Sempre privado. */
export default function UploadTab({ video, canManage, onGoConnection }: { video: Video; canManage: boolean; onGoConnection: () => void }) {
  const [o, setO] = useState<Options | null>(null);
  const [f, setF] = useState({ asset: "", title: [...(video.chosenTitle || video.workingTitle)].slice(0, YT_LIMITS.title).join(""), description: "", tags: video.keyword || "", kids: null as boolean | null, synthetic: null as boolean | null, confirm: false });
  const [again, setAgain] = useState("");
  const [pct, setPct] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; field?: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const r = await send<Options>("GET", `/api/youtube/envios?video=${video._id}`);
    if (r.ok) setO(r.data); else setErr({ msg: r.error });
  }, [video._id]);
  useEffect(() => { load(); }, [load]);
  const cur = o?.uploads.find((u) => u.current);
  const live = cur && (cur.status === "fila" || cur.status === "enviando");
  useEffect(() => { if (!live) return; const t = setInterval(load, 2000); return () => clearInterval(t); }, [live, load]);

  async function pick(x: File | undefined) {
    if (!x) return;
    setErr(null);
    if (x.size > FILE_LIMITS.maxBytes) return setErr({ msg: `"${x.name}" tem ${fmtBytes(x.size)}. O limite é ${fmtBytes(FILE_LIMITS.maxBytes)}.`, field: "asset" });
    setPct(0);
    const r = await sendFile(x, setPct);
    setPct(null);
    if (file.current) file.current.value = "";
    if (!r.asset) return setErr({ msg: r.error || "Não deu para enviar esse arquivo.", field: "asset" });
    setO((c) => c && { ...c, library: [r.asset!, ...c.library.filter((l) => l._id !== r.asset!._id)] });
    setF((c) => ({ ...c, asset: r.asset!._id }));
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!f.asset) return setErr({ msg: "Escolha o arquivo do vídeo.", field: "asset" });
    if (f.kids === null) return setErr({ msg: "Responda se o vídeo é feito para crianças.", field: "madeForKids" });
    if (f.synthetic === null) return setErr({ msg: "Responda se o vídeo tem conteúdo alterado ou sintético.", field: "synthetic" });
    setBusy(true);
    const r = await send("POST", "/api/youtube/envios", { video: video._id, asset: f.asset, title: f.title, description: f.description, tags: f.tags, madeForKids: f.kids, synthetic: f.synthetic, confirm: f.confirm, channelId: o?.channel?.id, again: again || undefined });
    setBusy(false);
    if (!r.ok) return setErr({ msg: r.error, field: r.field });
    setAgain(""); setF((c) => ({ ...c, confirm: false }));
    load();
  }

  if (!o) return err ? <Notice tone="bad">{err.msg}</Notice> : <p className="text-sm text-gray-500">Carregando...</p>;
  const e = (k: string) => (err?.field === k ? err.msg : undefined);
  const ready = o.channel?.status === "ativa" && o.channel.canUpload;
  const tags = splitTags(f.tags);
  const form = canManage && ready && (!cur || again === cur._id);
  return (
    <div className="space-y-4" data-testid="yt-enviar">
      {o.uploads.filter((u) => u.current || u.status !== "cancelado").slice(0, 3).map((u) => <Progress key={u._id} u={u} canManage={canManage} onChange={load} onAgain={() => setAgain(u._id)} />)}
      {!ready && <Notice tone="warn"><span>{!o.channel ? "Este projeto ainda não tem canal do YouTube ligado." : o.channel.status !== "ativa" ? "A conexão com o YouTube caiu." : "A permissão de enviar vídeos não foi marcada no Google."} <button type="button" className="underline" onClick={onGoConnection}>Abrir Canal conectado</button></span></Notice>}
      {ready && !canManage && !cur && <p className="text-sm text-gray-400">Só o dono da conta envia vídeos ao canal.</p>}
      {form && (
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Field label="Arquivo do vídeo" error={e("asset")}>
              <select className={input} value={f.asset} onChange={(x) => setF({ ...f, asset: x.target.value })} disabled={pct !== null} data-testid="yt-arquivo">
                <option value="">{o.library.length ? "Escolha da biblioteca" : "Nenhum vídeo na biblioteca deste projeto"}</option>
                {o.library.map((l) => <option key={l._id} value={l._id}>{[l.name, dur(l.durationMs), l.width && `${l.width}x${l.height}`, fmtBytes(l.bytes)].filter(Boolean).join(" · ")}</option>)}
              </select>
            </Field>
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <button type="button" className={btn} disabled={pct !== null} onClick={() => file.current?.click()}><Upload size={14} /> {pct === null ? "Enviar arquivo" : `Recebendo ${pct}%`}</button>
              <span className="text-xs text-gray-500">MP4 ou MOV até {fmtBytes(FILE_LIMITS.maxBytes)}</span>
            </div>
            <input ref={file} type="file" accept="video/mp4,video/quicktime,.mp4,.mov" className="hidden" onChange={(x) => pick(x.target.files?.[0])} data-testid="yt-arquivo-novo" />
          </div>
          <Field label="Título" hint={`${[...f.title].length}/${YT_LIMITS.title}`} error={e("title")}><input className={input} value={f.title} onChange={(x) => setF({ ...f, title: x.target.value })} data-testid="yt-env-titulo" /></Field>
          <Field label="Descrição" hint={`${bytesOf(f.description)}/${YT_LIMITS.descriptionBytes}`} error={e("description")}><textarea rows={5} className={input} value={f.description} onChange={(x) => setF({ ...f, description: x.target.value })} data-testid="yt-env-descricao" /></Field>
          <Field label="Tags, separadas por vírgula" hint={`${tagsLength(tags)}/${YT_LIMITS.tags}`} error={e("tags")}><input className={input} value={f.tags} onChange={(x) => setF({ ...f, tags: x.target.value })} /></Field>
          <YesNo legend="O vídeo é feito para crianças?" hint="Resposta obrigatória por lei. Vale para o público principal do vídeo." value={f.kids} onChange={(v) => setF({ ...f, kids: v })} error={e("madeForKids")} testid="yt-kids" />
          <YesNo legend="Tem conteúdo alterado ou sintético realista?" hint="Marque Sim se uma pessoa real parece dizer ou fazer o que não fez, se um lugar ou fato real foi alterado, ou se há cena realista que não aconteceu." value={f.synthetic} onChange={(v) => setF({ ...f, synthetic: v })} error={e("synthetic")} testid="yt-sintetico" />
          <div className="border border-gray-700 rounded-xl p-4 space-y-3 bg-gray-900">
            <div className="flex items-center gap-3"><Avatar src={o.channel!.thumb} size={36} /><p className="text-sm text-gray-200 min-w-0 break-words">Vai para <strong>{o.channel!.title}</strong> {o.channel!.handle}</p></div>
            <p className="flex items-start gap-2 text-sm text-gray-300"><Lock size={15} className="mt-0.5 shrink-0" /><span>O vídeo sobe como <strong>privado</strong>: só você vê. O ContentHub não publica nem agenda. Para publicar, mude a visibilidade no YouTube Studio.</span></p>
            <label className="flex items-start gap-2.5 text-sm text-gray-200 cursor-pointer"><input type="checkbox" className="mt-0.5 w-4 h-4 shrink-0" checked={f.confirm} onChange={(x) => setF({ ...f, confirm: x.target.checked })} data-testid="yt-env-confirmo" /><span>Conferi o canal e os dados. Pode enviar como privado.</span></label>
            {err && !["asset", "title", "description", "tags", "madeForKids", "synthetic"].includes(err.field || "") && <p className="text-xs text-red-400" role="alert">{err.msg}</p>}
            <button type="submit" className={primary} disabled={busy || pct !== null || !f.confirm} data-testid="yt-env-enviar">{busy ? "Colocando na fila..." : "Enviar como privado"}</button>
          </div>
        </form>
      )}
    </div>
  );
}
