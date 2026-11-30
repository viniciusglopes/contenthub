"use client";
/* eslint-disable react-hooks/set-state-in-effect -- carga inicial e padrões por projeto */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Pause, Play, X } from "lucide-react";
import { fieldCls, ghostBtn, primaryBtn } from "@/components/brand";
import { send } from "@/components/http";
import type { ProjectLite } from "@/components/posts/flow";
import { TEMPLATE_LIMITS as L, type TemplateSettings } from "@/lib/studio/cenas-spec";
import { CLOUD_LOCALES, CLOUD_VOICES, type CloudProvider, type CloudVoice, KIND_HINT, KIND_LABEL, LOCALE_LABEL, PROVIDERS, type QuotaState, type VoiceKind, acceptsPitch, previewUrl, voiceLabel } from "@/lib/studio/vozes";
import type { TemplateT } from "./CenasTab";
import { Card, Field, Notice, linkBtn } from "./shared";

interface ProvStatus { provider: CloudProvider; configured: boolean; house: boolean; region: string; quota: QuotaState | null; quotaText: string }
interface Status { providers: ProvStatus[]; previews: { total: number; ready: number } }
type AzureVoice = CloudVoice;
const key = (v: CloudVoice) => `${v.provider}:${v.id}`;
const PROV_CLS: Record<CloudProvider, string> = { azure: "border-blue-400/50 text-blue-200", google: "border-emerald-400/50 text-emerald-200" };

const KIND_CLS: Record<VoiceKind, string> = {
  padrao: "border-gray-600 text-gray-300",
  hd: "border-sky-400/50 text-sky-200 bg-sky-400/10",
  nova: "border-fuchsia-400/50 text-fuchsia-200 bg-fuchsia-400/10",
};
const STYLE_PT: Record<string, string> = {
  softvoice: "voz suave", calm: "calma", cheerful: "alegre", sad: "triste", whispering: "sussurro", excited: "animada", chat: "conversa", narrator: "narradora", audiobook: "audiolivro",
  hopeful: "esperançosa", serious: "séria", reflective: "reflexiva", encouraging: "encorajadora", caringempathy: "acolhedora", friendlycheerful: "simpática", educational: "didática",
  determined: "determinada", happy: "feliz", joyful: "alegre", relieved: "aliviada", surprised: "surpresa", angry: "brava", confused: "confusa", embarrassed: "envergonhada", fearful: "com medo",
  regretful: "arrependida", shouting: "gritando", disgusted: "enojada", jealous: "ciumenta", agent: "atendente", customer_call_center: "central de atendimento", adventurous: "aventureira",
  curious: "curiosa", nostalgic: "nostálgica", saddisappointed: "decepcionada",
};
const styleLabel = (s: string) => STYLE_PT[s] || s;

// VOZES DA NUVEM (Azure e Google): catálogo separado em masculinas e femininas, com o provedor em
// cada voz, prévia para ouvir (arquivo já gerado, não gasta cota) e "Usar no canal", que grava a
// voz no padrão de vídeo do projeto.
export default function VozesTab({ projects, project, goKeys }: { projects: ProjectLite[]; project: string; goKeys: () => void }) {
  const [locale, setLocale] = useState<string>("pt-BR");
  const [kind, setKind] = useState<VoiceKind | "">("");
  const [prov, setProv] = useState<CloudProvider | "">("");
  const [status, setStatus] = useState<Status | null>(null);
  const [current, setCurrent] = useState<TemplateSettings["voice"] | null>(null);
  const [playing, setPlaying] = useState("");
  const [pick, setPick] = useState<AzureVoice | null>(null);
  const [saved, setSaved] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);

  const loadCurrent = useCallback(async () => {
    const r = await send<TemplateT[]>("GET", `/api/estudio/padroes?project=${project}`);
    const t = r.ok ? r.data!.find((x) => x.isDefault) || r.data![0] : null;
    setCurrent(t?.settings.voice || null);
    return t;
  }, [project]);
  useEffect(() => {
    send<Status>("GET", "/api/estudio/vozes").then((r) => r.ok && setStatus(r.data));
    loadCurrent().then((t) => {
      const loc = t?.settings.voice.name.slice(0, 5);
      if (loc && (CLOUD_LOCALES as readonly string[]).includes(loc)) setLocale(loc);
    });
  }, [loadCurrent]);
  useEffect(() => () => audio.current?.pause(), []);

  function play(v: AzureVoice) {
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.onended = () => setPlaying("");
      audio.current.onerror = () => setPlaying("");
    }
    const a = audio.current;
    if (playing === key(v)) { a.pause(); setPlaying(""); return; }
    a.src = previewUrl(v);
    a.currentTime = 0;
    void a.play().then(() => setPlaying(key(v)), () => setPlaying(""));
  }

  const list = useMemo(() => CLOUD_VOICES.filter((v) => v.locale === locale && (!kind || v.kind === kind) && (!prov || v.provider === prov)), [locale, kind, prov]);
  const groups = [{ g: "M" as const, title: "Masculinas" }, { g: "F" as const, title: "Femininas" }];
  const inUse = (v: AzureVoice) => current?.provider === v.provider && current.name === v.id;
  const chip = (on: boolean, label: string, onClick: () => void, testid?: string) => <button type="button" onClick={onClick} data-testid={testid} className={`px-3 py-1.5 rounded-full text-xs border whitespace-nowrap ${on ? "bg-brand-500 text-brand-ink border-brand-500 font-bold" : "border-gray-700 text-gray-300 hover:bg-gray-800"}`}>{label}</button>;

  return (
    <div className="space-y-4" data-testid="vozes">
      {status?.providers.map((p) => p.configured ? p.quota && (
        <Notice key={p.provider} tone={p.quota.level === "esgotada" ? "bad" : p.quota.level === "alerta" ? "warn" : "info"}>
          <span className="block">{p.quotaText}</span>
          <span className="block mt-1.5 h-1.5 rounded-full bg-gray-700/60 overflow-hidden" aria-hidden><span className={`block h-full ${p.quota.level === "esgotada" ? "bg-red-400" : p.quota.level === "alerta" ? "bg-amber-300" : "bg-green-400"}`} style={{ width: `${Math.min(100, p.quota.pct)}%` }} /></span>
          <span className="block text-[11px] opacity-70 mt-1">Chave {p.house ? "da plataforma" : "própria"}{p.region ? ` · região ${p.region}` : ""} · ouvir prévia não gasta cota</span>
        </Notice>
      ) : (
        <Notice key={p.provider} tone="warn">Sem chave do {PROVIDERS[p.provider].label} nesta conta: as prévias tocam, mas os vídeos com voz do {PROVIDERS[p.provider].label} saem com a voz gratuita (edge-tts) até cadastrar a chave. <button type="button" className={`${linkBtn} !text-amber-100`} onClick={goKeys}>Cadastrar em Chaves de IA</button></Notice>
      ))}
      {saved && <Notice tone="ok" onClose={() => setSaved("")}>{saved}</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5 overflow-x-auto max-w-full" role="group" aria-label="Idioma">
          {CLOUD_LOCALES.map((l) => chip(locale === l, LOCALE_LABEL[l], () => setLocale(l), `vozes-idioma-${l}`))}
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Provedor">
          {chip(prov === "", "Azure e Google", () => setProv(""))}
          {(Object.keys(PROVIDERS) as CloudProvider[]).map((p) => chip(prov === p, PROVIDERS[p].label, () => setProv(p), `vozes-provedor-${p}`))}
        </div>
        <div className="flex gap-1.5 md:ml-auto" role="group" aria-label="Tipo de voz">
          {chip(kind === "", "Todas", () => setKind(""))}
          {(Object.keys(KIND_LABEL) as VoiceKind[]).map((k) => chip(kind === k, KIND_LABEL[k], () => setKind(k)))}
        </div>
      </div>

      {groups.map(({ g, title }) => {
        const vs = list.filter((v) => v.gender === g);
        return (
          <Card key={g} title={`${title} (${vs.length})`} hint={g === "M" ? "Toque no play para ouvir a prévia." : undefined}>
            {vs.length === 0 ? <p className="text-xs text-gray-500">Nenhuma voz deste tipo neste idioma.</p> : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" data-testid={`vozes-${g === "M" ? "masculinas" : "femininas"}`}>
                {vs.map((v) => (
                  <li key={key(v)} className={`border rounded-lg p-3 flex flex-col gap-2 ${inUse(v) ? "border-brand-500 bg-brand-500/5" : "border-gray-800 bg-gray-950/40"}`}>
                    <div className="flex items-center gap-3">
                      <button type="button" onClick={() => play(v)} aria-label={playing === key(v) ? `Parar a prévia de ${v.name}` : `Ouvir a prévia de ${v.name}`} className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition ${playing === key(v) ? "bg-brand-500 text-brand-ink" : "bg-gray-800 text-gray-100 hover:bg-gray-700"}`} data-testid="voz-play">
                        {playing === key(v) ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-gray-100 truncate">{v.name}</p>
                        <p className="text-[11px] text-gray-500 truncate" title={v.id}>{v.variant || "Neural"}{v.preview ? " · prévia da Microsoft" : ""}</p>
                      </div>
                      <span className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`text-[11px] px-2 py-0.5 rounded-full border ${PROV_CLS[v.provider]}`} data-testid="voz-provedor">{PROVIDERS[v.provider].label}</span>
                        <span className={`text-[11px] px-2 py-0.5 rounded-full border ${KIND_CLS[v.kind]}`} title={KIND_HINT[v.kind]}>{KIND_LABEL[v.kind]}</span>
                      </span>
                    </div>
                    {v.styles.length > 0 && (
                      <p className="flex flex-wrap gap-1" aria-label="Estilos">
                        {v.styles.slice(0, 5).map((s) => <span key={s} className="text-[11px] px-1.5 py-0.5 rounded bg-gray-800 text-gray-300">{styleLabel(s)}</span>)}
                        {v.styles.length > 5 && <span className="text-[11px] px-1.5 py-0.5 text-gray-500" title={v.styles.map(styleLabel).join(", ")}>+{v.styles.length - 5} estilos</span>}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 mt-auto">
                      {inUse(v) ? <span className="text-xs text-brand-300 flex items-center gap-1"><Check size={13} /> Em uso no canal</span> : <span />}
                      <button type="button" className={ghostBtn} onClick={() => setPick(v)} data-testid="voz-usar">Usar no canal</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}
      <p className="text-[11px] text-gray-500">Vozes do Google e as &quot;Nova&quot; do Azure (MAI-Voice) não informam o tempo de cada palavra: a legenda do vídeo é sincronizada por estimativa. Chirp HD do Google e as &quot;Nova&quot; ignoram o ajuste de tom.</p>

      {pick && <UseDialog voice={pick} projects={projects} project={project} current={current} onClose={() => setPick(null)} onPlay={() => play(pick)} playing={playing === key(pick)}
        onSaved={(msg, proj) => { setPick(null); setSaved(msg); if (proj === project) loadCurrent(); }} />}
    </div>
  );
}

function UseDialog({ voice, projects, project, current, onClose, onPlay, playing, onSaved }: { voice: AzureVoice; projects: ProjectLite[]; project: string; current: TemplateSettings["voice"] | null; onClose: () => void; onPlay: () => void; playing: boolean; onSaved: (msg: string, project: string) => void }) {
  const [proj, setProj] = useState(project);
  const [templates, setTemplates] = useState<TemplateT[] | null>(null);
  const [tpl, setTpl] = useState("");
  const [rate, setRate] = useState(current?.rate ?? -4);
  const [pitch, setPitch] = useState(current?.pitch ?? 0);
  const [style, setStyle] = useState(voice.styles.includes("softvoice") ? "softvoice" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setTemplates(null);
    send<TemplateT[]>("GET", `/api/estudio/padroes?project=${proj}`).then((r) => {
      const list = r.ok ? r.data! : [];
      setTemplates(list);
      setTpl((list.find((x) => x.isDefault) || list[0])?._id || "");
    });
  }, [proj]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function save() {
    setBusy(true); setError("");
    const r = await send<{ template: TemplateT; created: boolean }>("POST", "/api/estudio/vozes/usar", { project: proj, template: tpl || undefined, voice: { name: voice.id, provider: voice.provider, rate, pitch: acceptsPitch(voice) ? pitch : 0, style } });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const pName = projects.find((p) => p._id === proj)?.name || "projeto";
    onSaved(`${voiceLabel(voice)} agora é a voz do padrão “${r.data!.template.name}” em ${pName}${r.data!.created ? " (padrão criado agora)" : ""}. Os próximos vídeos saem com ela.`, proj);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Usar ${voice.name} no canal`} className="bg-gray-900 border border-gray-800 rounded-t-2xl sm:rounded-xl w-full sm:max-w-md p-4 space-y-3 max-h-[90vh] overflow-auto" onClick={(e) => e.stopPropagation()} data-testid="voz-dialogo">
        <div className="flex items-start gap-3">
          <button type="button" onClick={onPlay} aria-label="Ouvir a prévia" className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${playing ? "bg-brand-500 text-brand-ink" : "bg-gray-800 text-gray-100"}`}>{playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}</button>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-gray-100">Usar {voiceLabel(voice)} no canal</h3>
            <p className="text-xs text-gray-500">{PROVIDERS[voice.provider].label} · {LOCALE_LABEL[voice.locale]} · {voice.gender === "M" ? "masculina" : "feminina"} · {KIND_LABEL[voice.kind]}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="p-1 text-gray-400 hover:text-gray-100"><X size={18} /></button>
        </div>
        <Field label="Projeto (canal)">
          <select className={fieldCls()} value={proj} onChange={(e) => setProj(e.target.value)} data-testid="voz-projeto">{projects.map((p) => <option key={p._id} value={p._id}>{p.icon} {p.name}</option>)}</select>
        </Field>
        <Field label="Padrão de vídeo" hint={templates && templates.length === 0 ? "cria “Padrão do canal”" : undefined}>
          <select className={fieldCls()} value={tpl} onChange={(e) => setTpl(e.target.value)} disabled={!templates || templates.length === 0} data-testid="voz-padrao">
            {!templates ? <option>Carregando…</option> : templates.length === 0 ? <option value="">Nenhum ainda (será criado)</option> : templates.map((t) => <option key={t._id} value={t._id}>{t.isDefault ? "★ " : ""}{t.name}</option>)}
          </select>
        </Field>
        {voice.styles.length > 0 && (
          <Field label="Estilo">
            <select className={fieldCls()} value={style} onChange={(e) => setStyle(e.target.value)} data-testid="voz-estilo"><option value="">Normal</option>{voice.styles.map((s) => <option key={s} value={s}>{styleLabel(s)}</option>)}</select>
          </Field>
        )}
        <Field label={`Velocidade ${rate > 0 ? "+" : ""}${rate}%`}><input type="range" min={L.rate[0]} max={L.rate[1]} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="w-full mt-2" data-testid="voz-velocidade" /></Field>
        {acceptsPitch(voice) ? <Field label={`Tom ${pitch > 0 ? "+" : ""}${pitch} Hz`} hint={voice.kind !== "padrao" ? "esta voz pode ignorar o tom" : undefined}><input type="range" min={L.pitch[0]} max={L.pitch[1]} value={pitch} onChange={(e) => setPitch(Number(e.target.value))} className="w-full mt-2" /></Field> : <p className="text-[11px] text-gray-500">Esta voz não aceita ajuste de tom.</p>}
        <p className="text-[11px] text-gray-500">A prévia toca a voz normal; velocidade, tom e estilo valem nos próximos vídeos.</p>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="flex gap-2 justify-end">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancelar</button>
          <button type="button" className={primaryBtn} disabled={busy || !templates} onClick={save} data-testid="voz-salvar">{busy ? "Gravando…" : "Gravar no padrão"}</button>
        </div>
      </div>
    </div>
  );
}
