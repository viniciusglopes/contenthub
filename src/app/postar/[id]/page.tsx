"use client";
/* eslint-disable react-hooks/set-state-in-effect -- carga inicial do post */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, Copy, Download, ExternalLink, Share2, Smartphone } from "lucide-react";
import { ghostBtn, primaryBtn, recallBrand, varsStyle } from "@/components/brand";
import { send } from "@/components/http";
import { fmtAt, statusOf, whenText } from "@/components/posts/flow";

interface MobilePost {
  _id: string; title: string; format: string; status: string; publishMode: "api" | "celular";
  scheduledDate: string; scheduledTime: string; caption: string; approved: boolean; permalink: string;
  project: { name: string; icon: string } | null;
  video: { url: string; bytes: number; durationMs: number | null; name: string; voiceOnly: boolean } | null;
  mobile: { readyAt: string | null; postedAt: string | null; postedByName: string; matchPending: boolean; matchedAt: string | null; matchNote: string };
}

const STEPS = [
  "Toque em Compartilhar e escolha o Instagram (ou baixe o vídeo e abra o Instagram).",
  "Escolha Reels e avance até a tela de edição.",
  "Toque no ícone de música, procure um áudio em alta (com a setinha ↗) e escolha.",
  "Deixe o volume da música baixo, perto de 10 a 20%, para a voz continuar clara.",
  "Cole a legenda (botão Copiar legenda) e publique.",
  "Volte aqui e toque em Marcar como publicado.",
];

// POSTAR PELO CELULAR: página feita para a tela do celular. Logada (o proxy manda para o login).
export default function PostarPeloCelular() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<MobilePost | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [vars, setVars] = useState<Record<string, string> | null>(null);
  useEffect(() => { setVars(recallBrand()?.vars || null); }, []);

  const load = useCallback(async () => {
    const r = await send<MobilePost>("GET", `/api/posts/${id}/celular`);
    if (!r.ok) return setError(r.error);
    setP(r.data!);
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function copy() {
    if (!p) return;
    try {
      await navigator.clipboard.writeText(p.caption);
    } catch {
      const t = document.createElement("textarea");
      t.value = p.caption; document.body.appendChild(t); t.select();
      try { document.execCommand("copy"); } catch { /* sem área de transferência */ }
      t.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  async function share() {
    if (!p?.video) return;
    setBusy("share"); setMsg("");
    try {
      const blob = await (await fetch(p.video.url)).blob();
      const file = new File([blob], p.video.name, { type: "video/mp4" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await copy(); // a legenda já fica copiada para colar no Instagram
        await nav.share({ files: [file], title: p.title });
        setMsg("Legenda copiada. No Instagram, escolha Reels, o áudio em alta e cole a legenda.");
      } else {
        setMsg("Este navegador não compartilha arquivos. Use Baixar vídeo e abra o Instagram.");
      }
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setMsg("Não deu para compartilhar. Use Baixar vídeo e abra o Instagram.");
    }
    setBusy("");
  }

  async function markPosted() {
    if (!p || !window.confirm("Já publicou este Reel no Instagram?")) return;
    setBusy("mark"); setMsg("");
    const r = await send("POST", `/api/posts/${p._id}/workflow`, { action: "mobile_posted" });
    setBusy("");
    if (!r.ok) return setMsg(r.error);
    load();
  }

  const st = p ? statusOf(p.status) : null;
  const posted = p?.status === "posted";
  const notReady = p && !posted && p.status !== "mobile" && !(p.status === "scheduled" && p.publishMode === "celular");
  return (
    <main className="min-h-dvh bg-gray-950 text-gray-100" style={varsStyle(vars)} data-testid="postar-celular">
      <div className="max-w-md mx-auto px-4 pt-3 pb-48">
        <Link href="/?view=aprovacoes" className="inline-flex items-center gap-1 text-sm text-gray-400 py-2"><ArrowLeft size={16} /> ContentHub</Link>
        {!p ? (
          <p className="text-sm text-gray-400 py-16 text-center" role={error ? "alert" : "status"}>{error || "Carregando…"}</p>
        ) : (
          <>
            <header className="mt-1">
              <p className="text-xs text-gray-400 flex items-center gap-1.5"><Smartphone size={13} /> Postar pelo celular · {p.project?.icon} {p.project?.name}</p>
              <h1 className="text-lg font-bold leading-snug mt-1">{p.title}</h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                <span className={`px-2 py-0.5 rounded-full font-semibold ${st!.chip}`}>{st!.label}</span>
                <span className="text-gray-400">marcado para {whenText(p)}</span>
              </p>
            </header>

            {notReady && (
              <p className="mt-3 text-sm bg-amber-500/10 text-amber-100 rounded-lg px-3 py-2.5" role="status">
                {p.publishMode !== "celular" ? "Este post está na publicação automática. Dá para postar pelo celular mesmo assim, mas ele também pode sair pela API." : "Este post ainda não foi aprovado. Você pode adiantar, mas confira com o dono antes de publicar."}
              </p>
            )}
            {posted && (
              <div className="mt-3 text-sm bg-green-500/10 text-green-200 rounded-lg px-3 py-2.5" role="status" data-testid="postar-feito">
                <p className="flex gap-2"><Check size={16} className="shrink-0 mt-0.5" /> {p.mobile.postedAt ? `Publicado pelo celular em ${fmtAt(p.mobile.postedAt)}${p.mobile.postedByName ? ` por ${p.mobile.postedByName}` : ""}.` : "Publicado."}</p>
                <p className="text-xs mt-1 opacity-80">{p.mobile.matchNote || (p.mobile.matchPending ? "Na próxima sincronização o ContentHub procura este Reel no perfil para trazer as métricas." : "")}</p>
                {p.permalink && <a href={p.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline mt-1">Ver no Instagram <ExternalLink size={12} /></a>}
              </div>
            )}

            {p.video ? (
              <section className="mt-4">
                <video src={p.video.url} controls playsInline preload="metadata" className="w-full max-h-[60dvh] rounded-xl bg-black aspect-[9/16] object-contain" />
                <p className="text-xs text-gray-400 mt-1.5">
                  {p.video.voiceOnly ? "Versão só com a voz, sem música: a música você escolhe no Instagram." : "Este é o vídeo do post. Se ele já tiver música, a do Instagram vai tocar junto."}
                  {p.video.bytes ? ` ${(p.video.bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB.` : ""}
                </p>
              </section>
            ) : (
              <p className="mt-4 text-sm bg-red-500/10 text-red-200 rounded-lg px-3 py-2.5" role="alert">Este post não tem vídeo. Envie o vídeo pelo computador antes de postar.</p>
            )}

            <section className="mt-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Legenda</h2>
                <button type="button" onClick={copy} className="text-xs text-brand-400 inline-flex items-center gap-1 py-1" data-testid="postar-copiar">{copied ? <><Check size={13} /> Copiada</> : <><Copy size={13} /> Copiar legenda</>}</button>
              </div>
              <p className="mt-1 text-sm text-gray-300 whitespace-pre-wrap bg-gray-900 rounded-lg px-3 py-2.5 max-h-48 overflow-auto">{p.caption || "(sem legenda)"}</p>
            </section>

            <section className="mt-4">
              <h2 className="text-sm font-semibold">Passo a passo</h2>
              <ol className="mt-1.5 space-y-1.5 text-sm text-gray-300 list-decimal pl-5">
                {STEPS.map((s) => <li key={s}>{s}</li>)}
              </ol>
              <p className="mt-2 text-xs text-gray-500">Áudio em alta aparece para conta de Criador de conteúdo. Conta Comercial (Empresa) costuma ver só a biblioteca liberada para empresas.</p>
            </section>

            {msg && <p className="mt-3 text-sm bg-gray-800 rounded-lg px-3 py-2.5" role="status">{msg}</p>}
          </>
        )}
      </div>

      {p && (
        <div className="fixed bottom-0 inset-x-0 bg-gray-950/95 backdrop-blur border-t border-gray-800 px-4 py-3" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
          <div className="max-w-md mx-auto grid grid-cols-2 gap-2">
            {p.video && <button type="button" onClick={share} disabled={busy !== ""} className={`${primaryBtn} !py-3 inline-flex items-center justify-center gap-1.5`} data-testid="postar-compartilhar"><Share2 size={16} /> {busy === "share" ? "Abrindo…" : "Compartilhar"}</button>}
            {p.video && <a href={p.video.url} download={p.video.name} className={`${ghostBtn} !py-3 inline-flex items-center justify-center gap-1.5`} data-testid="postar-baixar"><Download size={16} /> Baixar vídeo</a>}
            {!posted && p.publishMode === "celular" && <button type="button" onClick={markPosted} disabled={busy !== ""} className={`${ghostBtn} !py-3 col-span-2 inline-flex items-center justify-center gap-1.5`} data-testid="postar-marcar"><Check size={16} /> {busy === "mark" ? "Marcando…" : "Marcar como publicado"}</button>}
          </div>
        </div>
      )}
    </main>
  );
}
