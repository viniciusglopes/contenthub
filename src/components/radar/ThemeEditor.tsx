"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { send } from "@/components/http";
import { Card, Field, Notice, linkBtn } from "@/components/studio/shared";
import { btn, input, primary } from "@/components/youtube/types";
import { LOCALES, RADAR_LIMITS, SUGGESTIONS } from "@/lib/radar/spec";
import type { ThemeT } from "./types";

type Form = { id: string; name: string; query: string; loc: string };
const EMPTY: Form = { id: "", name: "", query: "", loc: "pt-BR" };
const locLabel = (t: { lang: string; region: string }) => LOCALES.find((l) => l.lang === t.lang && l.region === t.region)?.label || `${t.lang}-${t.region}`;

/** Temas do projeto: sugestões de um clique, criar, editar, ligar/desligar e tirar. */
export default function ThemeEditor({ project, themes, onChanged }: { project: string; themes: ThemeT[]; onChanged: (created?: string) => Promise<void> }) {
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ msg: string; field?: string } | null>(null);
  const full = themes.length >= RADAR_LIMITS.themesPerProject;
  const left = SUGGESTIONS.filter((s) => !themes.some((t) => t.query.toLowerCase() === s.query.toLowerCase() && t.lang === s.lang && t.region === s.region));

  async function run(method: "POST" | "PUT" | "DELETE", url: string, body?: unknown) {
    setBusy(true);
    setErr(null);
    const r = await send<ThemeT>(method, url, body);
    setBusy(false);
    if (!r.ok) { setErr({ msg: r.error, field: r.field }); return false; }
    await onChanged(method === "POST" ? r.data!._id : undefined);
    return true;
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const [lang, region] = form.loc.split("-");
    const body = { project, name: form.name, query: form.query, lang, region };
    if (await run(form.id ? "PUT" : "POST", form.id ? `/api/radar/temas/${form.id}` : "/api/radar/temas", body)) setForm(null);
  }
  const fe = (k: string) => (err?.field === k ? err.msg : undefined);

  return (
    <Card title="Temas deste projeto" hint={`O que o radar procura. Até ${RADAR_LIMITS.themesPerProject} por projeto.`} right={!form && !full ? <button type="button" className={btn} onClick={() => setForm(EMPTY)} data-testid="radar-tema-novo"><Plus size={15} /> Novo tema</button> : undefined}>
      <div className="space-y-3" data-testid="radar-temas">
        {err && !["name", "query"].includes(err.field || "") && <Notice tone="bad" onClose={() => setErr(null)}>{err.msg}</Notice>}
        {form && (
          <form onSubmit={save} className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] items-start border border-gray-800 rounded-lg p-3">
            <Field label="Nome" error={fe("name")}><input className={input} value={form.name} maxLength={RADAR_LIMITS.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Motivação" data-testid="radar-tema-nome" /></Field>
            <Field label="Termo de busca" error={fe("query")}><input className={input} value={form.query} maxLength={RADAR_LIMITS.query} onChange={(e) => setForm({ ...form, query: e.target.value })} placeholder="Ex.: motivação" data-testid="radar-tema-busca" /></Field>
            <Field label="Idioma e país"><select className={input} value={form.loc} onChange={(e) => setForm({ ...form, loc: e.target.value })}>{LOCALES.map((l) => <option key={`${l.lang}-${l.region}`} value={`${l.lang}-${l.region}`}>{l.label}</option>)}</select></Field>
            <div className="flex items-center gap-3 sm:pt-5"><button type="submit" className={primary} disabled={busy} data-testid="radar-tema-salvar">Salvar</button><button type="button" className={linkBtn} onClick={() => { setForm(null); setErr(null); }}>Cancelar</button></div>
            {form.id && <p className="text-xs text-gray-500 sm:col-span-4">Se mudar o termo, o idioma ou o país, o ranking deste tema recomeça na próxima varredura. Os roteiros já feitos ficam guardados.</p>}
          </form>
        )}
        {themes.length > 0 && (
          <ul className="divide-y divide-gray-800">
            {themes.map((t) => (
              <li key={t._id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-sm text-gray-100 truncate">{t.name}</p>
                  <p className="text-xs text-gray-500 truncate">“{t.query}” · {locLabel(t)}</p>
                </div>
                <label className="flex items-center gap-2 text-xs text-gray-400 cursor-pointer"><input type="checkbox" className="accent-brand-500 w-4 h-4" checked={t.active} disabled={busy} onChange={(e) => run("PUT", `/api/radar/temas/${t._id}`, { active: e.target.checked })} />Varredura diária</label>
                <button type="button" className={linkBtn} disabled={busy} onClick={() => { setErr(null); setForm({ id: t._id, name: t.name, query: t.query, loc: `${t.lang}-${t.region}` }); }}>Editar</button>
                <button type="button" className={linkBtn} disabled={busy} onClick={() => { if (window.confirm(`Tirar o tema "${t.name}" do radar? Os roteiros já feitos continuam guardados.`)) run("DELETE", `/api/radar/temas/${t._id}`); }}>Tirar</button>
              </li>
            ))}
          </ul>
        )}
        {!full && left.length > 0 && !form && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-gray-500">Sugestões:</span>
            {left.map((s) => <button key={s.query} type="button" disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs border border-dashed border-gray-600 text-gray-300 hover:bg-gray-800 disabled:opacity-50" onClick={() => run("POST", "/api/radar/temas", { project, ...s })} data-testid="radar-sugestao"><Plus size={13} /> {s.name}</button>)}
          </div>
        )}
      </div>
    </Card>
  );
}
