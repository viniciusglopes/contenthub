"use client";
/* eslint-disable react-hooks/set-state-in-effect -- carga inicial */

import { useCallback, useEffect, useState } from "react";
import { Ban, Bot, RefreshCw } from "lucide-react";
import { send } from "@/components/http";
import { Notice } from "@/components/studio/shared";
import { btn, input, primary, when } from "./types";

interface Up { related: { ref: string; videoId: string } | null; _id: string; title: string; status: string; kind: string; ref: string; code: string; publishAt: string | null; videoId: string; previewSentAt: string | null; block: string; blockNote: string; blockedBy: string; error: string }
interface Policy { enabled: boolean; time: string; shortsTime: string; longWeekdays: number[]; shortWeekdays: number[]; shortsDays: number[]; previewHours: number; previewTo: string; version: number; declaration: string; enabledByName: string; enabledAt: string | null }
interface State { loadedAt: number; policy: Policy; serverOn: boolean; connectEnabled: boolean; connected: boolean; canBlockAfterUpload: boolean; declaration: string; uploads: Up[] }
type Msg = { tone: "ok" | "bad" | "warn" | "info"; text: string } | null;

const STATUS: Record<string, string> = { fila: "Na fila", enviando: "Enviando", enviado: "Agendado no YouTube", falhou: "Falhou", cancelado: "Cancelado", conferir: "Conferir no Studio" };
const BLOCK: Record<string, string> = { barrado: "Barrado", manual: "Barrar no Studio", conferir: "Conferir no Studio" };

/** PUBLICAÇÃO AUTOMÁTICA (ES-0369): política do projeto e os envios que a automação fez. */
export default function AutoTab({ project, canManage, onMsg }: { project: string; canManage: boolean; onMsg: (m: Msg) => void }) {
  const [s, setS] = useState<State | null>(null);
  const [form, setForm] = useState({ time: "14:00", shortsTime: "14:00", longWeekdays: "1, 4", shortWeekdays: "3, 6", shortsDays: "1, 2, 3", previewHours: "24", previewTo: "" });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const r = await send<State>("GET", `/api/youtube/automatico?project=${project}`);
    if (!r.ok || !r.data) return onMsg({ tone: "bad", text: r.error });
    setS({ ...r.data, loadedAt: Date.now() });
    const p = r.data.policy;
    setForm({ time: p.time, shortsTime: p.shortsTime, longWeekdays: p.longWeekdays.join(", "), shortWeekdays: p.shortWeekdays.join(", "), shortsDays: p.shortsDays.join(", "), previewHours: String(p.previewHours), previewTo: p.previewTo });
  }, [project, onMsg]);
  useEffect(() => { load(); }, [load]);

  async function save(extra: Record<string, unknown> = {}) {
    setBusy("salvar");
    const r = await send<State>("PUT", "/api/youtube/automatico", { project, ...form, previewHours: Number(form.previewHours), ...extra });
    setBusy("");
    if (!r.ok || !r.data) return onMsg({ tone: "bad", text: r.error });
    setS({ ...r.data, loadedAt: Date.now() });
    setAgree(false);
    onMsg({ tone: "ok", text: extra.enabled === true ? "Publicação automática LIGADA neste projeto." : extra.enabled === false ? "Publicação automática desligada." : "Salvo." });
  }
  async function block(u: Up) {
    if (!window.confirm(`Barrar "${u.title}"? Ele não será publicado no horário.`)) return;
    setBusy(u._id);
    const r = await send<{ block: string; message: string }>("PUT", `/api/youtube/envios/${u._id}`, { acao: "barrar" });
    setBusy("");
    if (!r.ok || !r.data) return onMsg({ tone: "bad", text: r.error });
    onMsg({ tone: r.data.block === "barrado" ? "ok" : "warn", text: r.data.message });
    load();
  }

  if (!s) return <p className="text-sm text-gray-400">Carregando…</p>;
  const p = s.policy;
  const field = (k: keyof typeof form, label: string, hint = "") => (
    <label className="text-xs text-gray-400">{label}
      <input className={input} value={form[k]} disabled={!canManage} onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-testid={`yt-auto-${k}`} />
      {hint && <span className="text-[11px] text-gray-500">{hint}</span>}
    </label>
  );
  return (
    <div className="space-y-4" data-testid="yt-automatico">
      <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4 max-w-2xl">
        <div className="flex items-center gap-2 text-gray-100 font-semibold"><Bot size={18} className="text-brand-400" /> Publicação automática
          <span className={`ml-auto text-xs px-2.5 py-1 rounded-full ${p.enabled ? "bg-green-500/15 text-green-300" : "bg-gray-700/50 text-gray-300"}`} data-testid="yt-auto-estado">{p.enabled ? `Ligada (v${p.version})` : "Desligada"}</span>
        </div>
        <p className="text-sm text-gray-400">A automação envia o vídeo já AGENDADO: fica privado e o YouTube torna público no horário. Marca conteúdo alterado ou sintético e &quot;não é para crianças&quot;. A prévia vai ao Telegram antes; sem resposta, publica.</p>
        {!s.serverOn && <Notice tone="warn">Desligada no servidor: mesmo com o projeto ligado, nada é enviado sozinho.</Notice>}
        {!s.connected && <Notice tone="warn">O projeto não tem canal conectado.</Notice>}
        {s.connected && !s.canBlockAfterUpload && <Notice tone="info">Barrar depois do envio pede a permissão de alterar vídeo no Google (reconectar o canal). Sem ela, barrar já enviado vira aviso para tirar o agendamento no YouTube Studio.</Notice>}
        {p.enabled && <p className="text-xs text-gray-500">Ligada por {p.enabledByName || "dono"} em {when(p.enabledAt)}.</p>}
        <div className="grid sm:grid-cols-2 gap-3">
          {field("time", "Horário do vídeo longo (Brasília)", "HH:MM")}
          {field("shortsTime", "Horário dos Shorts (Brasília)", "HH:MM")}
          {field("longWeekdays", "Dias dos vídeos longos", "0 = domingo ... 6 = sábado. Ex.: 1, 4 (seg e qui)")}
          {field("shortWeekdays", "Dias dos Shorts", "Ex.: 3, 6 (qua e sáb). Shorts de vídeo antigo entram aqui")}
          {field("shortsDays", "Short preso a um longo: dias depois", "Só quando a automação manda o número do Short. Ex.: 1, 2, 3")}
          {field("previewHours", "Prévia: horas antes", "De 1 a 72")}
          {field("previewTo", "Telegram que recebe a prévia (chat)", "Só números")}
        </div>
        {canManage && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btn} disabled={!!busy} onClick={() => save()} data-testid="yt-auto-salvar">Salvar horários</button>
              {p.enabled && <button type="button" className={btn} disabled={!!busy} onClick={() => save({ enabled: false })} data-testid="yt-auto-desligar">Desligar</button>}
            </div>
            {!p.enabled && (
              <div className="border border-gray-800 rounded-lg p-3 space-y-2">
                <label className="flex gap-2 text-sm text-gray-300"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid="yt-auto-declaracao" /> <span>{s.declaration}</span></label>
                <button type="button" className={primary} disabled={!agree || !!busy} onClick={() => save({ enabled: true, declaracao: true })} data-testid="yt-auto-ligar">Ligar publicação automática</button>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2 text-gray-100 font-semibold">Envios automáticos
          <button type="button" className={`${btn} ml-auto`} onClick={load}><RefreshCw size={14} /> Atualizar</button>
        </div>
        {!s.uploads.length && <p className="text-sm text-gray-400">Nenhum envio automático ainda.</p>}
        <ul className="divide-y divide-gray-800">
          {s.uploads.map((u) => {
            const future = u.publishAt && new Date(u.publishAt).getTime() > s.loadedAt;
            return (
              <li key={u._id} className="py-3 flex flex-wrap items-center gap-3" data-testid="yt-auto-item">
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-gray-100 truncate">{u.title}</div>
                  <div className="text-xs text-gray-500">{u.kind === "short" ? "Short" : "Vídeo longo"} · publica {when(u.publishAt)} · código {u.code} · {u.block ? BLOCK[u.block] || u.block : STATUS[u.status] || u.status}{u.previewSentAt ? " · prévia enviada" : ""}{u.related?.videoId ? ` · relacionado youtu.be/${u.related.videoId}` : u.related?.ref ? ` · relacionado ${u.related.ref}` : ""}</div>
                  {(u.blockNote || u.error) && <div className="text-xs text-amber-300 mt-0.5">{u.blockNote || u.error}</div>}
                </div>
                {u.videoId && <a className="text-xs underline text-gray-300" href={`https://studio.youtube.com/video/${u.videoId}/edit`} target="_blank" rel="noreferrer">Abrir no Studio</a>}
                {canManage && future && !u.block && u.status !== "cancelado" && (
                  <button type="button" className={btn} disabled={busy === u._id} onClick={() => block(u)} data-testid="yt-auto-barrar"><Ban size={14} /> Barrar</button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
