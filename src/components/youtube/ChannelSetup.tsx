"use client";
/* eslint-disable react-hooks/set-state-in-effect -- passo lido do link */

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, RefreshCw, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import { send } from "@/components/http";
import { Field, Notice, uploadRaw } from "@/components/studio/shared";
import { CHANNEL_STEPS, type ChannelStep, FACTORS, WEEKDAYS } from "@/lib/youtube/spec";
import StepText from "./StepText";
import { type Channel, type CompVideo, type Video, btn, generate, input, primary, when } from "./types";

type Draft = {
  niche: string; nicheScore: string; risk: string; angle: string;
  competitor: { name: string; url: string; gap: string };
  competitorText: string; name: string; positioning: string; tone: string[]; toneAvoid: string; audience: string; series: { premise: string; formula: string }; identityText: string;
  keywords: string[]; keywordsText: string; perWeek: number; days: string[]; startDate: string; narration: string; rules: string;
};
const toDraft = (c: Channel): Draft => ({
  niche: c.niche, nicheScore: c.nicheScore == null ? "" : String(c.nicheScore), risk: c.risk, angle: c.angle,
  competitor: { name: c.competitor.name, url: c.competitor.url, gap: c.competitor.gap }, competitorText: c.competitorStep.text,
  name: c.name, positioning: c.positioning, tone: [0, 1, 2].map((i) => c.tone[i] || ""), toneAvoid: c.toneAvoid, audience: c.audience, series: { ...c.series }, identityText: c.identityStep.text,
  keywords: [0, 1, 2, 3, 4].map((i) => c.keywords[i] || ""), keywordsText: c.keywordsStep.text, perWeek: c.perWeek || 2, days: c.days, startDate: c.startDate, narration: c.narration, rules: c.rules,
});
const fmt = (n: number | null | undefined) => (n == null ? "?" : n.toLocaleString("pt-BR"));
const trends = (q: string) => `https://trends.google.com/trends/explore?geo=BR&gprop=youtube&q=${encodeURIComponent(q)}`;
const done = (c: Channel): Record<ChannelStep, boolean> => ({ nicho: Boolean(c.niche), concorrente: Boolean(c.competitor.gap), identidade: Boolean(c.positioning && c.series.premise), palavras: c.keywords.length > 0, calendario: Boolean(c.calendarStep.text) });

function Section({ n, title, hint, children, right }: { n: number; title: string; hint?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-4 min-w-0">
      <div className="flex flex-wrap items-start gap-3">
        <span className="w-7 h-7 rounded-full bg-gray-800 text-gray-200 text-sm font-bold flex items-center justify-center shrink-0">{n}</span>
        <div className="min-w-0 flex-1"><h3 className="font-semibold text-gray-100">{title}</h3>{hint && <p className="text-xs text-gray-400 mt-0.5">{hint}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Bar({ score }: { score: number | null }) {
  const v = score || 0;
  return <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden"><div className={`h-full rounded-full ${v >= 7 ? "bg-green-400/80" : v >= 5 ? "bg-amber-300/80" : "bg-red-400/80"}`} style={{ width: `${v * 10}%` }} /></div>;
}

export default function ChannelSetup({ channel, youtubeKey, onChannel, onVideos, onDeleted }: { channel: Channel; youtubeKey: boolean; onChannel: (c: Channel) => void; onVideos: (v: Video[]) => void; onDeleted: () => void }) {
  const [step, setStepState] = useState<ChannelStep>("nicho");
  const [draft, setDraft] = useState<Draft>(() => toDraft(channel));
  const [base, setBase] = useState<Draft>(() => toDraft(channel));
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ tone: "ok" | "bad" | "warn" | "info"; text: string } | null>(null);
  const [nicheInput, setNicheInput] = useState("");
  const [ref, setRef] = useState(channel.competitor.channelId ? channel.competitor.url : "");
  const [manual, setManual] = useState(!youtubeKey && channel.competitor.source !== "api");
  const [paste, setPaste] = useState(() => channel.competitor.source === "manual" ? channel.competitor.videos.map((v) => [v.title, v.views ?? "", v.duration, v.publishedAt].join(" | ")).join("\n") : "");
  const [thumbs, setThumbs] = useState<File[]>([]);
  const [fichaOpen, setFichaOpen] = useState(false);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(base), [draft, base]);
  const steps = done(channel);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("passo");
    if (CHANNEL_STEPS.some((s) => s.id === p)) setStepState(p as ChannelStep);
  }, []);
  function setStep(s: ChannelStep) {
    setStepState(s);
    const url = new URL(window.location.href);
    url.searchParams.set("passo", s);
    window.history.replaceState(null, "", url);
  }
  function apply(c: Channel) {
    const d = toDraft(c);
    setDraft(d);
    setBase(d);
    onChannel(c);
  }
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  function payload(d: Draft) {
    return { ...d, nicheScore: d.nicheScore === "" ? null : Number(d.nicheScore), tone: d.tone.filter(Boolean), keywords: d.keywords.filter(Boolean) };
  }
  async function save(silent = false): Promise<boolean> {
    if (!dirty) return true;
    setBusy("salvar");
    const r = await send<Channel>("PUT", `/api/youtube/canais/${channel._id}`, payload(draft));
    setBusy("");
    if (!r.ok) { setMsg({ tone: "bad", text: r.error }); return false; }
    apply(r.data!);
    if (!silent) setMsg({ tone: "ok", text: "Ficha salva." });
    return true;
  }
  async function gen(etapa: string, extra: Record<string, unknown> = {}) {
    if (!(await save(true))) return;
    setBusy(etapa);
    setMsg(null);
    const r = await generate(`/api/youtube/canais/${channel._id}/gerar`, { etapa, ...extra });
    setBusy("");
    if (!r.ok) { if (r.error) setMsg({ tone: "bad", text: r.error }); return; }
    if (r.data!.channel) apply(r.data!.channel);
    if (r.data!.warnings?.length) setMsg({ tone: "warn", text: r.data!.warnings.join(" ") });
    if (etapa === "nicho") setNicheInput("");
    if (r.data!.videos) onVideos(r.data!.videos);
  }
  async function quick(body: Record<string, unknown>) {
    const r = await send<Channel>("PUT", `/api/youtube/canais/${channel._id}`, body);
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    apply(r.data!);
  }
  async function fetchTop() {
    setBusy("buscar");
    setMsg(null);
    const r = await send<{ channel: Channel; units: number; house: boolean }>("POST", `/api/youtube/canais/${channel._id}/concorrente`, { ref });
    setBusy("");
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    apply(r.data!.channel);
    setMsg({ tone: "ok", text: `${r.data!.channel.competitor.videos.length} vídeos lidos do YouTube (gastou ${r.data!.units} unidades da cota grátis${r.data!.house ? " da chave da casa" : ""}).` });
  }
  async function useManual() {
    const rows = paste.split("\n").map((l) => l.split("|").map((x) => x.trim())).filter((p) => p[0]).slice(0, 10);
    if (rows.length < 3) return setMsg({ tone: "bad", text: "Cole pelo menos 3 vídeos, um por linha: título | visualizações | duração | publicado." });
    setBusy("manual");
    const assets: (string | null)[] = [];
    for (const f of thumbs.slice(0, 10)) {
      const up = await uploadRaw<{ _id: string }>(`/api/uploads?name=${encodeURIComponent(f.name)}`, f);
      if (!up.ok) { setBusy(""); return setMsg({ tone: "bad", text: `Thumbnail ${f.name}: ${up.error}` }); }
      assets.push(up.data!._id);
    }
    const videos = rows.map((p, i) => ({ title: p[0], views: p[1] || "", duration: p[2] || "", publishedAt: p[3] || "", asset: assets[i] || channel.competitor.videos[i]?.asset || null }));
    const r = await send<Channel>("PUT", `/api/youtube/canais/${channel._id}`, { competitor: { name: draft.competitor.name, url: draft.competitor.url, videos } });
    setBusy("");
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    setThumbs([]);
    apply(r.data!);
    setMsg({ tone: "ok", text: `Lista com ${videos.length} vídeos guardada${assets.length ? ` e ${assets.length} thumbnails` : ""}.` });
  }
  async function remove() {
    if (!window.confirm("Apagar este canal, a ficha e todos os vídeos planejados dele?")) return;
    const r = await send("DELETE", `/api/youtube/canais/${channel._id}`);
    if (!r.ok) return setMsg({ tone: "bad", text: r.error });
    onDeleted();
  }

  const winnerComps = channel.candidates.find((k) => k.niche === channel.niche)?.competitors || [];
  const idx = CHANNEL_STEPS.findIndex((s) => s.id === step);
  const genButton = (etapa: string, label: string, has: boolean, disabled?: boolean) => (
    <button type="button" className={has ? btn : primary} onClick={() => gen(etapa)} disabled={Boolean(busy) || disabled} data-testid={`yt-gerar-${etapa}`}>
      {busy === etapa ? <Loader2 size={15} className="animate-spin" /> : has ? <RefreshCw size={14} /> : <Sparkles size={15} />} {busy === etapa ? "Gerando..." : has ? "Gerar de novo" : label}
    </button>
  );

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start pb-20">
      <div className="space-y-4 min-w-0">
        <ol className="flex gap-1 overflow-x-auto pb-1" aria-label="Passos do canal">
          {CHANNEL_STEPS.map((s, i) => (
            <li key={s.id}>
              <button type="button" onClick={() => setStep(s.id)} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm whitespace-nowrap border transition ${step === s.id ? "border-brand-500/60 bg-gray-800 text-white" : "border-gray-800 text-gray-400 hover:bg-gray-800/50"}`} aria-current={step === s.id ? "step" : undefined} data-testid={`yt-passo-${s.id}`}>
                <span className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${steps[s.id] ? "bg-green-500/20 text-green-300" : "bg-gray-700 text-gray-300"}`}>{steps[s.id] ? <Check size={12} /> : i + 1}</span>
                {s.label}
              </button>
            </li>
          ))}
        </ol>
        {msg && <Notice tone={msg.tone} onClose={() => setMsg(null)}>{msg.text}</Notice>}

        {step === "nicho" && (
          <Section n={1} title="Nota do nicho" hint="Compare até 3 nichos lado a lado e fique com o de maior total que você aguenta produzir por 6 meses. Escreva o nicho com assunto e público.">
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); gen("nicho", { niche: nicheInput }); }}>
              <label className="text-xs text-gray-400 flex-1 min-w-[240px]">Nicho candidato
                <input className={input} value={nicheInput} onChange={(e) => setNicheInput(e.target.value)} placeholder="Ex.: mistérios da aviação comercial para quem viaja" maxLength={160} disabled={channel.candidates.length >= 3} data-testid="yt-nicho-input" />
              </label>
              <button type="submit" className={primary} disabled={Boolean(busy) || nicheInput.trim().length < 8 || channel.candidates.length >= 3} data-testid="yt-gerar-nicho">
                {busy === "nicho" ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} {busy === "nicho" ? "Avaliando..." : "Avaliar nicho"}
              </button>
            </form>
            {channel.candidates.length >= 3 && <p className="text-xs text-gray-500">Já são 3 nichos. Tire um (X) para avaliar outro.</p>}
            {channel.candidates.length > 0 && (
              <div className={`grid gap-3 ${channel.candidates.length > 1 ? "md:grid-cols-2 xl:grid-cols-3" : ""}`} data-testid="yt-nichos">
                {[...channel.candidates].sort((a, b) => (b.total || 0) - (a.total || 0)).map((k) => {
                  const chosen = k.niche === channel.niche;
                  return (
                    <article key={k._id} className={`rounded-xl border p-3 space-y-3 min-w-0 ${chosen ? "border-brand-500/70 bg-gray-800/40" : "border-gray-800"}`} data-testid="yt-nicho-card">
                      <div className="flex items-start gap-2">
                        <h4 className="text-sm font-semibold text-gray-100 flex-1 min-w-0 leading-snug">{k.niche}</h4>
                        <button type="button" className="p-1 text-gray-500 hover:text-gray-200" aria-label={`Tirar ${k.niche}`} onClick={() => quick({ removeCandidate: k._id })}><X size={14} /></button>
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold text-white tabular-nums">{k.total}</span><span className="text-xs text-gray-400">de 50</span>
                        {k.enter != null && <span className={`ml-auto text-[11px] px-2 py-0.5 rounded-full ${k.enter ? "bg-green-500/15 text-green-300" : "bg-red-500/15 text-red-300"}`}>{k.enter ? "vale entrar" : "não entrar"}</span>}
                      </div>
                      <ul className="space-y-2">
                        {FACTORS.map((f) => (
                          <li key={f.key} className="space-y-1" title={k.factors[f.key]?.why}>
                            <div className="flex justify-between text-[11px] text-gray-400"><span className="truncate">{f.label}</span><span className="tabular-nums text-gray-200">{k.factors[f.key]?.score ?? "?"}/10</span></div>
                            <Bar score={k.factors[f.key]?.score ?? null} />
                          </li>
                        ))}
                      </ul>
                      <p className="text-xs text-gray-200">{k.verdict}</p>
                      <p className="text-xs text-gray-400"><span className="text-gray-300">Maior risco:</span> {k.risk}</p>
                      <p className="text-xs text-gray-400"><span className="text-gray-300">Ângulo:</span> {k.angle}</p>
                      {k.cpm && <p className="text-[11px] text-gray-500">CPM: {k.cpm}</p>}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {chosen ? <span className="inline-flex items-center gap-1 text-xs text-brand-300 font-semibold"><Check size={14} /> Nicho escolhido</span> : <button type="button" className={btn} onClick={() => quick({ winner: k._id })} data-testid="yt-escolher-nicho">Escolher este</button>}
                        <a className="text-[11px] text-gray-400 hover:text-gray-200 inline-flex items-center gap-1 ml-auto" href={trends(k.niche.split(" para ")[0])} target="_blank" rel="noreferrer">Google Trends <ExternalLink size={11} /></a>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {channel.candidates.length > 0 && <p className="text-[11px] text-gray-500">No Google Trends, escolha Brasil e troque a pesquisa na Web pela pesquisa do YouTube: curva caindo há anos é o fator longevidade na prática. CPM é sempre ESTIMATIVA para comparar os nichos entre si.</p>}
            {channel.niche && (
              <div className="grid sm:grid-cols-2 gap-3 border-t border-gray-800 pt-4">
                <Field label="Nicho escolhido"><input className={input} value={draft.niche} onChange={(e) => set("niche", e.target.value)} /></Field>
                <Field label="Nota (0 a 50)"><input className={input} inputMode="numeric" value={draft.nicheScore} onChange={(e) => set("nicheScore", e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
                <Field label="Maior risco"><textarea className={`${input} min-h-16`} value={draft.risk} onChange={(e) => set("risk", e.target.value)} /></Field>
                <Field label="Ângulo pouco explorado"><textarea className={`${input} min-h-16`} value={draft.angle} onChange={(e) => set("angle", e.target.value)} /></Field>
              </div>
            )}
          </Section>
        )}

        {step === "concorrente" && (
          <Section n={2} title="DNA do concorrente" hint="O maior canal do nicho: os 10 vídeos mais vistos (título, visualizações, duração, data e thumbnail) viram fórmula de título, estratégia de thumbnail e a lacuna que é a sua porta de entrada.">
            {!youtubeKey && <Notice tone="warn">Falta a chave do YouTube (YouTube Data API v3): cole a lista e envie as thumbnails à mão. Para buscar sozinho, cadastre a chave em Configurações › APIs, serviço youtube.</Notice>}
            {winnerComps.length > 0 && (
              <p className="text-xs text-gray-400 flex flex-wrap items-center gap-1.5">Citados na nota do nicho:
                {winnerComps.map((n) => <button key={n} type="button" className="px-2 py-1 rounded-full border border-gray-700 text-gray-200 hover:bg-gray-800" onClick={() => { setRef(n.startsWith("@") ? n : ""); set("competitor", { ...draft.competitor, name: n }); }}>{n}</button>)}
              </p>
            )}
            {youtubeKey && !manual && (
              <div className="space-y-2">
                <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); fetchTop(); }}>
                  <label className="text-xs text-gray-400 flex-1 min-w-[240px]">Canal do concorrente
                    <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="@canal ou link do canal" autoCapitalize="none" data-testid="yt-concorrente-ref" />
                  </label>
                  <button type="submit" className={btn} disabled={Boolean(busy) || ref.trim().length < 3} data-testid="yt-buscar-top">{busy === "buscar" ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Buscar os 10 mais vistos</button>
                </form>
                <p className="text-[11px] text-gray-500">Lê do YouTube (filtro Populares). Gasta cerca de 102 das 10.000 unidades grátis por dia. <button type="button" className="underline underline-offset-2 hover:text-gray-300" onClick={() => setManual(true)}>Prefiro colar a lista</button></p>
              </div>
            )}
            {manual && (
              <div className="space-y-3 border border-gray-800 rounded-lg p-3">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Nome do canal"><input className={input} value={draft.competitor.name} onChange={(e) => set("competitor", { ...draft.competitor, name: e.target.value })} /></Field>
                  <Field label="Link do canal"><input className={input} value={draft.competitor.url} onChange={(e) => set("competitor", { ...draft.competitor, url: e.target.value })} placeholder="https://www.youtube.com/@canal" /></Field>
                </div>
                <Field label="Os 10 mais vistos (aba Vídeos, filtro Populares)" hint="um por linha: título | visualizações | duração | publicado">
                  <textarea className={`${input} min-h-36 font-mono text-xs`} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"O voo que sumiu do radar | 2.300.000 | 18:42 | há 2 anos"} data-testid="yt-colar-lista" />
                </Field>
                <label className={`${btn} cursor-pointer w-fit`}><Upload size={14} /> {thumbs.length ? `${thumbs.length} thumbnails escolhidas` : "Enviar thumbnails (na ordem da lista)"}
                  <input type="file" accept="image/jpeg,image/png" multiple className="sr-only" onChange={(e) => setThumbs(Array.from(e.target.files || []).slice(0, 10))} />
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className={btn} onClick={useManual} disabled={Boolean(busy)} data-testid="yt-usar-lista">{busy === "manual" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Usar esta lista</button>
                  {youtubeKey && <button type="button" className="text-xs text-gray-400 hover:text-gray-200 underline underline-offset-2" onClick={() => setManual(false)}>Buscar pelo YouTube</button>}
                </div>
              </div>
            )}
            {channel.competitor.videos.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs text-gray-400">
                  <span className="text-gray-200 font-semibold">{channel.competitor.name}</span>
                  {channel.competitor.subscribers != null && ` · ${fmt(channel.competitor.subscribers)} inscritos`}
                  {` · ${channel.competitor.source === "api" ? "lido do YouTube" : "lista colada"} em ${when(channel.competitor.fetchedAt)}`}
                  {channel.competitor.url && <a href={channel.competitor.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex align-middle text-gray-400 hover:text-gray-200" aria-label="Abrir canal"><ExternalLink size={12} /></a>}
                </p>
                <ol className="grid sm:grid-cols-2 gap-2" data-testid="yt-top10">
                  {channel.competitor.videos.map((v: CompVideo, i) => (
                    <li key={i} className="flex gap-2 min-w-0 items-center">
                      {/* eslint-disable-next-line @next/next/no-img-element -- thumbnail do YouTube (i.ytimg.com) ou enviada */}
                      {v.thumbnail ? <img src={v.thumbnail} alt="" className="w-24 aspect-video object-cover rounded shrink-0 bg-gray-800" loading="lazy" /> : <span className="w-24 aspect-video rounded bg-gray-800 shrink-0" />}
                      <div className="min-w-0">
                        <p className="text-xs text-gray-200 line-clamp-2" title={v.title}>{i + 1}. {v.title}</p>
                        <p className="text-[11px] text-gray-500 tabular-nums">{fmt(v.views)} visualizações · {v.duration || "?"} · {v.publishedAt || "?"}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t border-gray-800 pt-4">
              {genButton("concorrente", "Analisar concorrente", Boolean(channel.competitorStep.text), channel.competitor.videos.length < 3)}
              {channel.competitor.videos.length < 3 && <span className="text-xs text-gray-500">Traga os vídeos primeiro.</span>}
            </div>
            {(channel.competitorStep.text || draft.competitorText) && (
              <>
                <StepText label="Relatório do DNA do canal" value={draft.competitorText} onChange={(v) => set("competitorText", v)} step={channel.competitorStep} rows={12} testid="yt-concorrente-texto" />
                <Field label="Lacuna (vai para a ficha e abre a identidade)"><textarea className={`${input} min-h-16`} value={draft.competitor.gap} onChange={(e) => set("competitor", { ...draft.competitor, gap: e.target.value })} data-testid="yt-lacuna" /></Field>
              </>
            )}
          </Section>
        )}

        {step === "identidade" && (
          <Section n={3} title="Identidade do canal" hint="A lacuna do concorrente vira posicionamento, tom de voz, espectador-alvo e uma série que aguenta 50 episódios, mudando de tema a cada um." right={genButton("identidade", "Gerar identidade", Boolean(channel.identityStep.text), !channel.niche)}>
            {!channel.niche && <p className="text-sm text-gray-400">Escolha o nicho no passo 1.</p>}
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Nome do canal" hint={channel.identityStep.data?.nomes?.length ? `opções: ${channel.identityStep.data.nomes.join(", ")}` : undefined}><input className={input} value={draft.name} onChange={(e) => set("name", e.target.value)} data-testid="yt-nome" /></Field>
              <Field label="Tom a evitar"><input className={input} value={draft.toneAvoid} onChange={(e) => set("toneAvoid", e.target.value)} /></Field>
              <Field label="Posicionamento (1 frase)" className="sm:col-span-2"><textarea className={`${input} min-h-16`} value={draft.positioning} onChange={(e) => set("positioning", e.target.value)} data-testid="yt-posicionamento" /></Field>
              <Field label="Tom de voz (3 adjetivos)" className="sm:col-span-2">
                <div className="grid grid-cols-3 gap-2">{draft.tone.map((t, i) => <input key={i} className={input} value={t} onChange={(e) => set("tone", draft.tone.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Adjetivo ${i + 1}`} />)}</div>
              </Field>
              <Field label="Espectador-alvo (resumo em 2 linhas)" className="sm:col-span-2"><textarea className={`${input} min-h-16`} value={draft.audience} onChange={(e) => set("audience", e.target.value)} /></Field>
              <Field label="Série recorrente: premissa" className="sm:col-span-2"><textarea className={`${input} min-h-16`} value={draft.series.premise} onChange={(e) => set("series", { ...draft.series, premise: e.target.value })} /></Field>
              <Field label="Série recorrente: fórmula de título" className="sm:col-span-2"><input className={input} value={draft.series.formula} onChange={(e) => set("series", { ...draft.series, formula: e.target.value })} /></Field>
            </div>
            {channel.identityStep.data?.serie?.exemplos?.length > 0 && <p className="text-xs text-gray-400">Exemplos de episódio: {channel.identityStep.data.serie.exemplos.join(" · ")}</p>}
            <p className="text-[11px] text-gray-500">Confira se cada episódio da série muda de tema, enredo ou foco: é o que a política de conteúdo repetitivo do YouTube aceita. Com o nome escolhido, crie o canal numa Conta de Marca e confirme o telefone no Studio (libera thumbnail personalizada).</p>
            {(channel.identityStep.text || draft.identityText) && <details><summary className="text-xs text-gray-400 cursor-pointer">Texto completo da identidade</summary><div className="mt-2"><StepText label="Briefing criativo" value={draft.identityText} onChange={(v) => set("identityText", v)} step={channel.identityStep} rows={12} /></div></details>}
          </Section>
        )}

        {step === "palavras" && (
          <Section n={4} title="Palavras-chave" hint="5 principais, 10 de cauda longa, 5 em forma de pergunta e 3 subtemas em alta. As 5 principais vão para o calendário e para a descrição de cada vídeo." right={genButton("palavras", "Gerar palavras-chave", Boolean(channel.keywordsStep.text), !channel.niche)}>
            <Notice tone="info">Buscas mensais são ESTIMATIVA: a IA não tem o volume de busca do YouTube. Compare as 5 principais juntas no Google Trends (Brasil, pesquisa do YouTube, 12 meses) e troque as que aparecerem como 0.{draft.keywords.some(Boolean) && <> <a className="underline underline-offset-2" href={trends(draft.keywords.filter(Boolean).join(","))} target="_blank" rel="noreferrer">Abrir a comparação</a></>}</Notice>
            <Field label="As 5 principais (vão para a ficha)">
              <div className="grid sm:grid-cols-5 gap-2">{draft.keywords.map((k, i) => <input key={i} className={input} value={k} onChange={(e) => set("keywords", draft.keywords.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Palavra-chave ${i + 1}`} data-testid="yt-palavra" />)}</div>
            </Field>
            {(channel.keywordsStep.text || draft.keywordsText) && <StepText label="Relatório de palavras-chave" value={draft.keywordsText} onChange={(v) => set("keywordsText", v)} step={channel.keywordsStep} rows={14} testid="yt-palavras-texto" />}
          </Section>
        )}

        {step === "calendario" && (
          <Section n={5} title="Ritmo e calendário de 30 dias" hint="Os 4 primeiros vídeos são a base; a partir da semana 2, busca alternada com entretenimento. Cada linha vira um cartão no quadro.">
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Vídeos por semana (o que você produz de verdade)">
                <select className={input} value={draft.perWeek} onChange={(e) => set("perWeek", Number(e.target.value))} data-testid="yt-por-semana">{[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}</option>)}</select>
              </Field>
              <Field label="1º dia do calendário" hint="opcional"><input type="date" className={input} value={draft.startDate} onChange={(e) => set("startDate", e.target.value)} /></Field>
              <Field label="Narração" hint="sua voz ou a voz de IA"><input className={input} value={draft.narration} onChange={(e) => set("narration", e.target.value)} placeholder="Ex.: minha voz" /></Field>
            </div>
            <div className="text-xs text-gray-400 space-y-1.5"><span>Dias de publicação</span>
              <div className="flex flex-wrap gap-1.5">{WEEKDAYS.map((d) => { const on = draft.days.includes(d); return <button key={d} type="button" onClick={() => set("days", on ? draft.days.filter((x) => x !== d) : WEEKDAYS.filter((x) => x === d || draft.days.includes(x)))} className={`px-3 py-1.5 rounded-full border text-sm ${on ? "border-brand-500/70 bg-brand-500/15 text-white" : "border-gray-700 text-gray-400 hover:bg-gray-800"}`} aria-pressed={on}>{d}</button>; })}</div>
            </div>
            <Field label="Regras do canal (entram em todo pedido)"><textarea className={`${input} min-h-20`} value={draft.rules} onChange={(e) => set("rules", e.target.value)} /></Field>
            <div className="flex flex-wrap items-center gap-3 border-t border-gray-800 pt-4">
              {genButton("calendario", "Gerar calendário de 30 dias", Boolean(channel.calendarStep.text), !channel.niche)}
              {channel.calendarStep.text && <span className="text-xs text-gray-500">Gerar de novo troca só os cartões ainda em Ideia e sem texto; vídeo já trabalhado fica.</span>}
            </div>
            {channel.calendarStep.data?.destaque?.porque && <Notice tone="info">Maior potencial de estourar: dia {channel.calendarStep.data.destaque.dia}. {channel.calendarStep.data.destaque.porque}</Notice>}
          </Section>
        )}

        <div className="flex items-center justify-between gap-2">
          <button type="button" className="text-xs text-gray-400 hover:text-gray-200 disabled:opacity-40" disabled={idx <= 0} onClick={() => setStep(CHANNEL_STEPS[idx - 1].id)}>← {CHANNEL_STEPS[idx - 1]?.label || ""}</button>
          <button type="button" className="text-xs text-gray-400 hover:text-gray-200 disabled:opacity-40" disabled={idx >= CHANNEL_STEPS.length - 1} onClick={() => setStep(CHANNEL_STEPS[idx + 1].id)}>{CHANNEL_STEPS[idx + 1]?.label || ""} →</button>
        </div>
      </div>

      <aside className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3 lg:sticky lg:top-0 min-w-0" data-testid="yt-ficha">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-gray-100 flex-1">Ficha do canal</h3>
          <button type="button" className="p-1.5 text-gray-400 hover:text-gray-200" aria-label="Copiar ficha" title="Copiar ficha" onClick={() => navigator.clipboard?.writeText(channel.ficha)}><Copy size={14} /></button>
          <button type="button" className="text-xs text-gray-400 hover:text-gray-200 lg:hidden" onClick={() => setFichaOpen(!fichaOpen)} aria-expanded={fichaOpen}>{fichaOpen ? "Esconder" : "Ver"}</button>
        </div>
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-gray-400"><span>Preenchida</span><span className="tabular-nums">{channel.progress.done} de {channel.progress.total}</span></div>
          <div className="h-1.5 bg-gray-800 rounded-full overflow-hidden"><div className="h-full bg-brand-500 rounded-full" style={{ width: `${(channel.progress.done / channel.progress.total) * 100}%` }} /></div>
        </div>
        <pre className={`${fichaOpen ? "block" : "hidden"} lg:block whitespace-pre-wrap text-[11px] leading-relaxed text-gray-300 font-[inherit] max-h-[60vh] overflow-auto`}>{channel.ficha}</pre>
        <p className="text-[11px] text-gray-500">Vai sozinha no topo de todo pedido à IA. Você nunca precisa colar.</p>
        <button type="button" className="text-[11px] text-gray-500 hover:text-red-300 inline-flex items-center gap-1" onClick={remove}><Trash2 size={12} /> Apagar canal</button>
      </aside>

      {dirty && (
        <div className="fixed bottom-0 inset-x-0 z-40 border-t border-gray-800 bg-gray-950/95 backdrop-blur px-3 py-2.5 flex items-center justify-end gap-3" data-testid="yt-salvar-barra">
          <span className="text-sm text-gray-400 mr-auto md:mr-0">Alterações na ficha ainda não salvas</span>
          <button type="button" className="text-xs text-gray-400 hover:text-gray-200 underline underline-offset-2" onClick={() => setDraft(base)}>Descartar</button>
          <button type="button" className={primary} onClick={() => save()} disabled={busy === "salvar"} data-testid="yt-salvar">{busy === "salvar" ? "Salvando..." : "Salvar"}</button>
        </div>
      )}
    </div>
  );
}
