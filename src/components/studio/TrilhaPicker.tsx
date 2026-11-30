"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play, Upload } from "lucide-react";
import { fieldCls, ghostBtn } from "@/components/brand";
import { type TemplateSettings, TEMPLATE_LIMITS as L } from "@/lib/studio/cenas-spec";
import { TRACKS, TRACKS_LICENSE, TRACK_STYLES, dbOf, styleOf, trackOf, trackPreviewUrl, tracksOfStyle, underVoiceDb } from "@/lib/studio/trilhas";
import { Field, uploadRaw } from "./shared";

type Music = TemplateSettings["music"];
type Choice = "nenhuma" | Music["source"];

const CHOICES: { id: Choice; label: string }[] = [
  { id: "estilo", label: "Por estilo (varia a cada vídeo)" },
  { id: "faixa", label: "Faixa específica" },
  { id: "minha", label: "Enviar minha trilha" },
  { id: "nenhuma", label: "Sem trilha" },
  { id: "sintetizada", label: "Pad suave (antigo)" },
];

const fmtDb = (v: number) => (Number.isFinite(v) ? `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dB` : "mudo");

// TRILHA do padrão de vídeo: estilo ou faixa da biblioteca própria (original Vínculo Digital), a
// trilha do cliente, sem trilha, ou o pad antigo. Prévia tocando aqui mesmo; volume nas pausas e
// quanto ela abaixa sob a voz (ducking).
export default function TrilhaPicker({ music, onChange }: { music: Music; onChange: (m: Music) => void }) {
  const [playing, setPlaying] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => audio.current?.pause(), []);

  const choice: Choice = music.on ? music.source : "nenhuma";
  const set = (patch: Partial<Music>) => onChange({ ...music, ...patch });
  const pick = (c: Choice) => {
    if (c === "nenhuma") return set({ on: false });
    const style = music.style || "calma";
    set({ on: true, source: c, style, ...(c === "faixa" && !music.track ? { track: tracksOfStyle(style)[0]?.id || TRACKS[0]?.id || "" } : {}) });
  };

  function play(key: string, url: string) {
    if (playing === key) { audio.current?.pause(); setPlaying(""); return; }
    audio.current?.pause();
    const a = new Audio(url);
    a.volume = 0.8;
    a.onended = () => setPlaying("");
    a.play().then(() => setPlaying(key), () => setErr("Não deu para tocar a prévia neste navegador."));
    audio.current = a;
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr("");
    const r = await uploadRaw<{ _id: string; name: string; url?: string }>(`/api/estudio/arquivo?tipo=trilha&name=${encodeURIComponent(file.name)}`, file);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    set({ on: true, source: "minha", asset: r.data!._id, assetName: r.data!.name || file.name });
  }

  const list = choice === "faixa" ? (music.style ? tracksOfStyle(music.style) : TRACKS) : choice === "estilo" ? tracksOfStyle(music.style) : [];
  const sel = trackOf(music.track);
  const libraryReady = TRACKS.length > 0;
  return (
    <div className="space-y-3" data-testid="trilha-picker">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Trilha">
        {CHOICES.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} onClick={() => pick(c.id)} className={`text-xs px-3 py-1.5 rounded-full border ${choice === c.id ? "border-brand-500 bg-brand-500/15 text-gray-100" : "border-gray-700 text-gray-400 hover:text-gray-200"}`} data-testid={`trilha-${c.id}`}>{c.label}</button>
        ))}
      </div>

      {(choice === "estilo" || choice === "faixa") && libraryReady && (
        <>
          <div className="flex flex-wrap gap-1.5" aria-label="Estilo">
            {TRACK_STYLES.map((s) => (
              <button key={s.id} type="button" onClick={() => set({ style: s.id, ...(choice === "faixa" ? { track: tracksOfStyle(s.id)[0]?.id || "" } : {}) })} className={`text-xs px-2.5 py-1 rounded-md ${music.style === s.id ? "bg-gray-100 text-gray-900 font-semibold" : "bg-gray-800 text-gray-300 hover:bg-gray-700"}`}>{s.label}</button>
            ))}
          </div>
          <ul className="divide-y divide-gray-800 border border-gray-800 rounded-lg" data-testid="trilha-lista">
            {list.map((t) => {
              const chosen = choice === "faixa" && music.track === t.id;
              return (
                <li key={t.id} className={`flex items-center gap-2 px-2.5 py-2 ${chosen ? "bg-brand-500/10" : ""}`}>
                  <button type="button" onClick={() => play(t.id, trackPreviewUrl(t.id))} className="w-8 h-8 rounded-full bg-gray-800 hover:bg-gray-700 flex items-center justify-center shrink-0" aria-label={`${playing === t.id ? "Parar" : "Ouvir"} a prévia de ${t.title}`}>{playing === t.id ? <Pause size={14} /> : <Play size={14} />}</button>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-gray-100 truncate">{t.title}</span>
                    <span className="block text-[11px] text-gray-500 truncate">{t.description} · {t.bpm} bpm · {t.key} · {Math.round(t.durationS)} s</span>
                  </span>
                  {choice === "faixa" && (chosen ? <span className="text-[11px] text-brand-300 font-semibold shrink-0">escolhida</span> : <button type="button" className={`${ghostBtn} !py-1 !px-2 text-xs shrink-0`} onClick={() => set({ track: t.id })}>Usar</button>)}
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] text-gray-500">
            {choice === "estilo" ? `Cada vídeo usa uma das ${list.length} faixas de "${styleOf(music.style)?.label || music.style}", sorteada pelo vídeo.` : sel ? `Faixa: ${sel.title}.` : "Escolha uma faixa."} Licença: {TRACKS_LICENSE} (composta por script, sem direito autoral de terceiros). A faixa repete sem emenda se o vídeo for mais longo.
          </p>
        </>
      )}
      {(choice === "estilo" || choice === "faixa") && !libraryReady && <p className="text-xs text-amber-200">A biblioteca de trilhas ainda não está instalada neste servidor.</p>}

      {choice === "minha" && (
        <div className="flex flex-wrap items-center gap-2">
          {music.asset ? <span className="text-xs bg-gray-800 rounded-full px-3 py-1 max-w-full truncate">{music.assetName || "trilha enviada"}</span> : <span className="text-xs text-gray-400">Nenhum arquivo enviado.</span>}
          <button type="button" className={`${ghostBtn} inline-flex items-center gap-1`} disabled={busy} onClick={() => fileRef.current?.click()}><Upload size={12} /> {busy ? "Enviando…" : music.asset ? "Trocar arquivo" : "Enviar MP3 ou M4A"}</button>
          <input ref={fileRef} type="file" accept="audio/mpeg,audio/mp4,.mp3,.m4a" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          <span className="text-[11px] text-gray-500 w-full">Até 8 MB. Só envie música que você tem o direito de usar. O volume é igualado (-16 LUFS) antes de entrar no vídeo.</span>
        </div>
      )}
      {choice === "sintetizada" && <p className="text-xs text-gray-400">Acorde suave gerado na hora (como os vídeos antigos). Sem ducking.</p>}
      {choice === "nenhuma" && <p className="text-xs text-gray-400">O vídeo sai só com a voz.</p>}

      {music.on && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Volume nas pausas: ${fmtDb(dbOf(music.volume))}`} hint="em relação à voz">
            <input type="range" aria-label="Volume da trilha nas pausas" min={0.02} max={L.volume[1]} step={0.01} value={music.volume} onChange={(e) => set({ volume: Number(e.target.value) })} className={`${fieldCls()} !p-0 !border-0 !bg-transparent`} />
          </Field>
          {choice !== "sintetizada" && (
            <Field label={`Sob a fala: ${fmtDb(underVoiceDb(music.volume, music.duckDb))}`} hint="abaixa enquanto alguém fala">
              <input type="range" aria-label="Quanto a trilha abaixa sob a voz" min={L.duck[0]} max={L.duck[1]} step={1} value={music.duckDb} onChange={(e) => set({ duckDb: Number(e.target.value) })} className={`${fieldCls()} !p-0 !border-0 !bg-transparent`} />
            </Field>
          )}
        </div>
      )}
      {err && <p className="text-xs text-red-400" role="alert">{err}</p>}
    </div>
  );
}
