"use client";
/* eslint-disable react-hooks/set-state-in-effect -- carga inicial */

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, RefreshCw } from "lucide-react";
import { send } from "@/components/http";
import { Notice, linkBtn } from "@/components/studio/shared";
import { SCOPE_LABEL, type ScopeKey } from "@/lib/google/spec";
import ConnectGuide from "./ConnectGuide";
import { btn, primary, when } from "./types";

interface VideoRow { id: string; title: string; publishedAt: string; privacy: string; views: number | null; likes: number | null; comments: number | null; minutes: number | null; avgSeconds: number | null; avgPercent: number | null }
interface Stats { subscribers: number | null; views: number; videos: number; period: { views: number | null; minutes: number | null; avgSeconds: number | null; avgPercent: number | null; gained: number | null; lost: number | null } | null; list: VideoRow[]; analyticsError: string; partial: boolean }
interface Conn { status: "ativa" | "caida"; title: string; handle: string; thumb: string; channelId: string; missing: ScopeKey[]; extraMissing?: string[]; connectedAt: string; connectedBy: string; refreshExpiresAt: string | null; stats: Stats | null; statsAt: string | null }
interface Pending { _id: string; title: string; handle: string; thumb: string; subscribers: number | null; videos: number; missing: ScopeKey[] }
interface State { available: boolean; connection: Conn | null; pending: Pending | null }
type Msg = { tone: "ok" | "bad" | "warn" | "info"; text: string } | null;

const n = (v: number | null | undefined) => (v == null ? "-" : v.toLocaleString("pt-BR"));
const pct = (v: number | null | undefined) => (v == null ? "-" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const watch = (min: number | null | undefined) => (min == null ? "-" : min >= 60 ? `${n(Math.round(min / 60))} h` : `${n(Math.round(min))} min`);
const clock = (s: number | null | undefined) => (s == null ? "-" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const PRIVACY: Record<string, string> = { private: "Privado", unlisted: "Não listado", public: "Público" };
const HOUR = 3_600_000;

export function Avatar({ src, size = 48 }: { src: string; size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- foto do canal, servida pelo Google
  return src ? <img src={src} alt="" width={size} height={size} referrerPolicy="no-referrer" className="rounded-full bg-gray-800 shrink-0 object-cover" style={{ width: size, height: size }} /> : <span className="rounded-full bg-gray-800 shrink-0" style={{ width: size, height: size }} />;
}
const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>
);

/** Canal do YouTube do projeto: conectar com Google, confirmar o canal, ver os números e desconectar. */
export default function ConnectionTab({ project, projectName, canManage, onMsg }: { project: string; projectName: string; canManage: boolean; onMsg: (m: Msg) => void }) {
  const [s, setS] = useState<State | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const r = await send<State>("GET", `/api/youtube/conexao?project=${project}`);
    if (!r.ok) onMsg({ tone: "bad", text: r.error });
    else setS(r.data);
    return r.data;
  }, [project, onMsg]);
  const refresh = useCallback(async (quiet: boolean) => {
    setBusy("numeros");
    const r = await send<{ cached: boolean; connection: Conn }>("POST", "/api/youtube/conexao/numeros", { project });
    setBusy("");
    if (r.ok) {
      setS((cur) => cur && { ...cur, connection: r.data!.connection });
      if (!quiet) onMsg({ tone: r.data!.cached ? "info" : "ok", text: r.data!.cached ? "Os números têm menos de 10 minutos. Tente daqui a pouco." : "Números atualizados." });
    } else {
      // conexão caída: o próprio cartão explica e traz o Reconectar
      if (r.field === "conexao") load();
      else onMsg({ tone: "bad", text: r.error });
    }
  }, [project, onMsg, load]);
  useEffect(() => {
    load().then((d) => {
      const c = d?.connection;
      if (c?.status === "ativa" && !d?.pending && (!c.statsAt || c.stats?.partial || Date.now() - new Date(c.statsAt).getTime() > HOUR)) refresh(true);
    });
  }, [load, refresh]);

  async function connect() {
    setBusy("conectar");
    const r = await send<{ url: string }>("POST", "/api/youtube/conexao", { project, aceite: agree });
    if (r.ok) return window.location.assign(r.data!.url);
    setBusy("");
    onMsg({ tone: "bad", text: r.error });
  }
  async function confirm(aceitar: boolean) {
    setBusy("confirmar");
    const r = await send("POST", "/api/youtube/conexao/confirmar", { pendente: s!.pending!._id, aceitar });
    setBusy("");
    onMsg(r.ok ? (aceitar ? { tone: "ok", text: "Canal ligado ao projeto." } : { tone: "info", text: "Nada foi ligado. Conecte de novo e escolha outro canal na tela do Google." }) : { tone: "bad", text: r.error });
    await load();
    if (r.ok && aceitar) refresh(true);
  }
  async function disconnect() {
    if (!window.confirm("Desconectar este canal? O ContentHub perde o acesso no Google e apaga os números guardados. Os vídeos continuam no YouTube.")) return;
    setBusy("desconectar");
    let r = await send<{ revoked: boolean }>("DELETE", `/api/youtube/conexao?project=${project}`);
    if (!r.ok && r.field === "revogar" && window.confirm("O Google não respondeu. Apagar só daqui? Depois remova o ContentHub em myaccount.google.com/permissions.")) r = await send("DELETE", `/api/youtube/conexao?project=${project}&so_aqui=1`);
    setBusy("");
    onMsg(r.ok ? (r.data!.revoked ? { tone: "ok", text: "Canal desconectado e acesso revogado no Google." } : { tone: "warn", text: "Apagado daqui. Remova também o acesso em myaccount.google.com/permissions." }) : { tone: "bad", text: r.error });
    load();
  }

  if (!s) return <p className="text-sm text-gray-500 py-10 text-center">Carregando...</p>;
  const c = s.connection;
  const p = s.pending;
  const missing = (m: ScopeKey[]) => m.length > 0 && <Notice tone="warn">Permissão não marcada no Google: {m.map((k) => SCOPE_LABEL[k]).join(" e ")}. O resto funciona. Para liberar, conecte de novo e marque todas as caixas.</Notice>;
  const connectBox = (label: string) => !s.available ? (
    <div data-testid="yt-indisponivel"><Notice tone="info">Ainda não disponível nesta conta. Quando for liberado, o botão Conectar com Google aparece aqui.</Notice></div>
  ) : canManage ? (
    <div className="space-y-3">
      <label className="flex items-start gap-2.5 text-sm text-gray-300 cursor-pointer">
        <input type="checkbox" className="mt-0.5 w-4 h-4 shrink-0" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid="yt-aceite" />
        <span>Li a <a className="underline" href="/privacidade" target="_blank">Política de Privacidade</a> e aceito os <a className="underline" href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">Termos de Serviço do YouTube</a>.</span>
      </label>
      <button type="button" onClick={connect} disabled={!agree || Boolean(busy)} className="inline-flex items-center gap-3 bg-white text-[#1f1f1f] border border-[#747775] rounded-lg px-4 py-2.5 text-sm font-medium hover:bg-gray-100 disabled:opacity-50" data-testid="yt-conectar"><GoogleG />{busy === "conectar" ? "Abrindo o Google..." : label}</button>
    </div>
  ) : <p className="text-sm text-gray-400">Só o dono da conta pode ligar o canal.</p>;

  return (
    <div className="space-y-4" data-testid="yt-conexao">
      {p && (
        <section className="bg-gray-900 border border-brand-500/50 rounded-xl p-5 space-y-4 max-w-xl" data-testid="yt-confirmar">
          <h3 className="text-base font-semibold text-white">Ligar este canal ao projeto {projectName}?</h3>
          <div className="flex items-center gap-4">
            <Avatar src={p.thumb} size={64} />
            <div className="min-w-0">
              <p className="text-lg font-semibold text-gray-100 break-words">{p.title}</p>
              <p className="text-sm text-gray-400 break-all">{p.handle || "canal sem @"}</p>
              <p className="text-xs text-gray-500 mt-0.5">{p.subscribers == null ? "inscritos ocultos" : `${n(p.subscribers)} inscritos`} · {n(p.videos)} vídeos públicos</p>
            </div>
          </div>
          {missing(p.missing)}
          <div className="flex flex-wrap gap-3">
            <button type="button" className={primary} disabled={Boolean(busy)} onClick={() => confirm(true)} data-testid="yt-confirmar-sim">Sim, ligar este canal</button>
            <button type="button" className={btn} disabled={Boolean(busy)} onClick={() => confirm(false)} data-testid="yt-confirmar-nao">Não é este</button>
          </div>
        </section>
      )}
      {!c && !p && (
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4 max-w-xl" data-testid="yt-sem-conexao">
          <div>
            <h3 className="text-base font-semibold text-white">Ligue o canal do YouTube deste projeto</h3>
            <p className="text-sm text-gray-400 mt-1">Você entra no Google, escolhe o canal e confirma aqui. O ContentHub passa a mostrar os números e a enviar vídeos como privados.</p>
          </div>
          {connectBox("Conectar com Google")}
        </section>
      )}
      {c && (
        <>
          <section className={`bg-gray-900 border rounded-xl p-4 flex flex-wrap items-center gap-x-4 gap-y-3 ${c.status === "ativa" ? "border-gray-800" : "border-red-500/50"}`} data-testid="yt-cartao-canal">
            <Avatar src={c.thumb} size={52} />
            <div className="min-w-0 flex-1 basis-40">
              <p className="text-base font-semibold text-gray-100 break-words">{c.title || "Canal ligado"}</p>
              <p className="text-sm text-gray-400 break-all">{c.handle}</p>
            </div>
            <span className={`text-xs px-2.5 py-1 rounded-full ${c.status === "ativa" ? "bg-green-500/15 text-green-300" : "bg-red-500/15 text-red-300"}`} data-testid="yt-conexao-status">{c.status === "ativa" ? "Conectado" : "Conexão caída"}</span>
            <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
              {c.status === "ativa" && <button type="button" className={btn} onClick={() => refresh(false)} disabled={Boolean(busy)} data-testid="yt-atualizar"><RefreshCw size={14} className={busy === "numeros" ? "animate-spin" : ""} /> {busy === "numeros" ? "Atualizando..." : "Atualizar números"}</button>}
              {canManage && <button type="button" className={linkBtn} disabled={Boolean(busy)} onClick={disconnect} data-testid="yt-desconectar">Desconectar</button>}
            </div>
          </section>
          {c.status === "caida" && !p && (
            <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3 max-w-xl" data-testid="yt-caida">
              <p className="flex items-start gap-2 text-sm text-red-200"><AlertTriangle size={16} className="mt-0.5 shrink-0" /> O Google encerrou a autorização (acesso removido na conta Google ou vencido). Números e envios param até reconectar.</p>
              {connectBox("Reconectar com Google")}
            </section>
          )}
          {c.status === "ativa" && !p && missing(c.missing)}
          {c.status === "ativa" && !p && c.missing.length > 0 && connectBox("Reconectar com Google")}
          {c.status === "ativa" && !p && !c.missing.length && (c.extraMissing?.length ?? 0) > 0 && (
            <div className="space-y-2" data-testid="yt-extra-escopo">
              <Notice tone="info">Para barrar um vídeo já agendado pela publicação automática, o ContentHub precisa da permissão de gerenciar vídeos. Reconecte com o mesmo canal e marque todas as caixas: nada é desligado.</Notice>
              {connectBox("Reconectar com Google")}
            </div>
          )}
          {c.status === "ativa" && c.refreshExpiresAt && <Notice tone="warn">{`O Google liberou este acesso só até ${when(c.refreshExpiresAt)}. Depois disso será preciso reconectar.`}</Notice>}
          {c.status === "ativa" && c.stats && <Numbers c={c} />}
        </>
      )}
      {(s.available || c || p) && <ConnectGuide key={c ? "ligado" : "novo"} connected={Boolean(c) || Boolean(p)} />}
      <p className="text-xs text-gray-500">Dados do YouTube, usados conforme a <a href="/privacidade" target="_blank" className="underline">Política de Privacidade</a> e a <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer" className="underline">do Google</a>.</p>
    </div>
  );
}

function Numbers({ c }: { c: Conn }) {
  const s = c.stats!;
  const tile = (label: string, value: string, hint?: string) => <div key={label} className="bg-gray-900 border border-gray-800 rounded-xl p-3"><p className="text-xs text-gray-400">{label}</p><p className="text-xl font-bold text-white tabular-nums mt-1">{value}</p>{hint && <p className="text-[11px] text-gray-500 mt-0.5">{hint}</p>}</div>;
  return (
    <div className="space-y-4" data-testid="yt-numeros">
      <div className="grid grid-cols-3 gap-2 md:gap-3">
        {tile("Inscritos", s.subscribers == null ? "Oculto" : n(s.subscribers))}
        {tile("Visualizações", n(s.views))}
        {tile("Vídeos públicos", n(s.videos))}
      </div>
      {s.period && (
        <div>
          <h4 className="text-sm font-semibold text-gray-200 mb-2">Últimos 28 dias</h4>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3">
            {tile("Visualizações", n(s.period.views))}
            {tile("Tempo assistido", watch(s.period.minutes))}
            {tile("Retenção média", pct(s.period.avgPercent), `${clock(s.period.avgSeconds)} por visualização`)}
            {tile("Inscritos ganhos", n(s.period.gained), `${n(s.period.lost)} perdidos`)}
          </div>
        </div>
      )}
      {s.analyticsError && <Notice tone="warn">{s.analyticsError}</Notice>}
      {!s.partial && s.list.length === 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl p-6 text-center" data-testid="yt-vazio">
          <p className="text-sm text-gray-200">Este canal ainda não tem vídeos.</p>
          <p className="text-xs text-gray-500 mt-1">Marque um cartão como Pronto em Calendário e vídeos e use a aba Enviar ao YouTube. Retenção e tempo assistido aparecem depois das primeiras visualizações.</p>
        </div>
      )}
      {s.list.length > 0 && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="hidden md:grid grid-cols-[minmax(0,1fr)_6rem_6rem_6rem_7rem_2rem] gap-3 px-4 py-2 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-800"><span>Últimos vídeos</span><span>Situação</span><span className="text-right">Visualiz.</span><span className="text-right">Retenção</span><span className="text-right">Tempo assistido</span><span /></div>
          <ul className="divide-y divide-gray-800">
            {s.list.map((v) => (
              <li key={v.id} className="px-4 py-3 md:grid md:grid-cols-[minmax(0,1fr)_6rem_6rem_6rem_7rem_2rem] md:gap-3 md:items-center text-sm" data-testid="yt-linha-video">
                <p className="text-gray-100 md:truncate" title={v.title}>{v.title}</p>
                <span className="hidden md:block text-xs text-gray-400">{PRIVACY[v.privacy] || "-"}</span>
                <span className="hidden md:block text-right tabular-nums">{n(v.views)}</span>
                <span className="hidden md:block text-right tabular-nums">{pct(v.avgPercent)}</span>
                <span className="hidden md:block text-right tabular-nums">{watch(v.minutes)}</span>
                <p className="md:hidden text-xs text-gray-400 mt-1">{PRIVACY[v.privacy] || ""} · {n(v.views)} visualizações{v.avgPercent != null && ` · retenção ${pct(v.avgPercent)}`}{v.minutes != null && ` · ${watch(v.minutes)} assistidos`}</p>
                <a href={`https://studio.youtube.com/video/${v.id}/edit`} target="_blank" rel="noreferrer" aria-label={`Abrir ${v.title} no YouTube Studio`} className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-white mt-1 md:mt-0"><ExternalLink size={14} /><span className="md:hidden">Abrir no Studio</span></a>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-gray-500">Atualizado {when(c.statsAt)}. O CTR da thumbnail fica no <a className="underline" href="https://studio.youtube.com" target="_blank" rel="noreferrer">YouTube Studio</a>.</p>
    </div>
  );
}
