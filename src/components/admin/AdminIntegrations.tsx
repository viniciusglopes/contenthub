"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { fieldCls, primaryBtn } from "@/components/brand";
import { fmtWhen, send } from "@/components/http";
import { Notice, linkBtn } from "@/components/studio/shared";

interface State { redirectUri: string; hasClient: boolean; clientId: string; lastTest: { at: string; ok: boolean; message: string } | null; connections: number }

/** Cliente OAuth do Google: o administrador cola o JSON uma vez e os clientes passam a ligar o canal do YouTube. */
export default function AdminIntegrations() {
  const [s, setS] = useState<State | null>(null);
  const [raw, setRaw] = useState("");
  const [pair, setPair] = useState({ clientId: "", clientSecret: "" });
  const [manual, setManual] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { send<State>("GET", "/api/admin/integracoes/google").then((r) => (r.ok ? setS(r.data) : setErr(r.error))); }, []);

  async function act(acao: string, body: Record<string, unknown> = {}) {
    setBusy(acao); setErr("");
    const r = await send<State>("PUT", "/api/admin/integracoes/google", { acao, ...body });
    setBusy("");
    if (!r.ok) return setErr(r.error);
    setS(r.data); setRaw(""); setPair({ clientId: "", clientSecret: "" }); setEditing(false);
  }
  async function copy() {
    try { await navigator.clipboard.writeText(s!.redirectUri); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sem permissão: copia na mão */ }
  }
  const form = s && (!s.hasClient || editing);
  return (
    <div className="flex-1 overflow-auto" data-testid="admin-integracoes">
      <div className="max-w-3xl mx-auto p-3 md:p-6">
        <section className="bg-gray-900 border border-gray-800 rounded-xl p-4 md:p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-gray-100">Google: ligar canais do YouTube</h3>
            <p className="text-sm text-gray-400 mt-1">Cadastre uma vez o cliente OAuth do Google Cloud. Depois, em Clientes, ligue o interruptor das contas que podem conectar. O cliente nunca vê esta configuração.</p>
          </div>
          {err && <Notice tone="bad" onClose={() => setErr("")}>{err}</Notice>}
          {s && (
            <div>
              <label htmlFor="g-uri" className="text-xs text-gray-400">URI de redirecionamento autorizada (cole no cliente OAuth, no Google)</label>
              <div className="flex gap-2 mt-1">
                <input id="g-uri" readOnly value={s.redirectUri || "Falta APP_URL no servidor"} onFocus={(e) => e.currentTarget.select()} className="flex-1 min-w-0 bg-gray-950 border border-gray-700 rounded-lg px-3 py-2 text-xs font-mono text-gray-200" data-testid="g-uri" />
                <button type="button" onClick={copy} disabled={!s.redirectUri} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm border border-gray-700 text-gray-200 hover:bg-gray-800">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copiado" : "Copiar"}</button>
              </div>
            </div>
          )}
          {s?.hasClient && (
            <div className="rounded-lg border border-gray-800 p-3 space-y-2 text-sm" data-testid="g-salvo">
              <p className="text-gray-200 break-all"><span className="text-gray-400">ID do cliente:</span> {s.clientId}</p>
              <p className="text-gray-400">Segredo guardado com criptografia. {s.connections === 1 ? "1 canal ligado." : `${s.connections} canais ligados.`}</p>
              {s.lastTest && <p className={s.lastTest.ok ? "text-green-300" : "text-amber-200"}>{s.lastTest.message} <span className="text-gray-500">{fmtWhen(s.lastTest.at)}</span></p>}
              <div className="flex flex-wrap gap-4 pt-1">
                <button type="button" className={linkBtn} disabled={Boolean(busy)} onClick={() => act("testar")}>{busy === "testar" ? "Testando..." : "Testar"}</button>
                {!editing && <button type="button" className={linkBtn} onClick={() => setEditing(true)}>Trocar</button>}
                <button type="button" className={linkBtn} disabled={Boolean(busy)} onClick={() => window.confirm("Apagar o cliente do Google? Ninguém mais consegue ligar canal até cadastrar outro.") && act("apagar")}>Apagar</button>
              </div>
            </div>
          )}
          <details className="text-sm text-gray-300" open={s ? !s.hasClient : false} data-testid="g-guia">
            <summary className="cursor-pointer text-gray-200">Como criar o cliente no Google</summary>
            <ol className="list-decimal pl-5 mt-2 space-y-1.5 text-gray-400">
              <li>No <a className="underline" href="https://console.cloud.google.com/apis/library" target="_blank" rel="noreferrer">Google Cloud</a>, abra o projeto contenthub-voz (o mesmo da voz) e ative a YouTube Data API v3 e a YouTube Analytics API.</li>
              <li>Em Google Auth Platform, deixe o público Externo e clique em Publicar app. Em modo Teste a conexão cai a cada 7 dias.</li>
              <li>Em Branding, informe a política de privacidade: {s?.redirectUri ? new URL(s.redirectUri).origin : ""}/privacidade. Não envie logotipo por enquanto.</li>
              <li>Em Clientes, crie um do tipo Aplicativo da Web com a URI acima.</li>
              <li>Baixe o JSON, cole abaixo e salve.</li>
              <li>Em Clientes, aqui no ContentHub, ligue Ligar o canal do YouTube com o Google em cada conta liberada.</li>
            </ol>
            <a className="inline-block mt-2 underline" href="/?view=ajuda&artigo=admin-youtube-google" target="_blank">Guia completo</a>
          </details>
          {form && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); act("salvar", manual ? pair : { json: raw }); }}>
              {manual ? (
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="text-xs text-gray-400">ID do cliente<input className={fieldCls()} value={pair.clientId} onChange={(e) => setPair({ ...pair, clientId: e.target.value })} autoComplete="off" placeholder="...apps.googleusercontent.com" /></label>
                  <label className="text-xs text-gray-400">Segredo do cliente<input type="password" className={fieldCls()} value={pair.clientSecret} onChange={(e) => setPair({ ...pair, clientSecret: e.target.value })} autoComplete="new-password" /></label>
                </div>
              ) : (
                <label className="block text-xs text-gray-400">JSON do cliente (abra o arquivo baixado do Google, copie tudo e cole)
                  <textarea rows={4} className={`${fieldCls()} font-mono text-xs [-webkit-text-security:disc]`} value={raw} onChange={(e) => setRaw(e.target.value)} autoComplete="off" spellCheck={false} data-testid="g-json" />
                </label>
              )}
              <div className="flex flex-wrap items-center gap-4">
                <button type="submit" className={primaryBtn} disabled={Boolean(busy) || (manual ? !pair.clientId || !pair.clientSecret : !raw.trim())} data-testid="g-salvar">{busy === "salvar" ? "Conferindo no Google..." : "Salvar"}</button>
                <button type="button" className={linkBtn} onClick={() => setManual(!manual)}>{manual ? "Colar o JSON" : "Digitar ID e segredo"}</button>
                {editing && <button type="button" className={linkBtn} onClick={() => setEditing(false)}>Cancelar</button>}
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
