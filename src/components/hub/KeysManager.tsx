"use client";
/* eslint-disable react-hooks/set-state-in-effect -- o aviso do Hub abre o cadastro */

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, CircleAlert, KeyRound, Plus } from "lucide-react";
import { fieldCls, ghostBtn, primaryBtn } from "@/components/brand";
import { type Result, fmtWhen } from "@/components/http";
import { AREAS, AREA_KEYS, type Area } from "@/lib/studio/areas";
import { PRICES_CHECKED, PURPOSES, PURPOSE_KEYS, type ModelSpec, type Purpose, SERVICES, TERMS_CHECKED, canBeFree, isFreeUse } from "@/lib/studio/catalog";
import type { KeyUse } from "@/lib/studio/consumo-spec";
import { KeyConsumption } from "./Consumo";
import { Card, Field, Notice, fmtBrl, linkBtn } from "@/components/studio/shared";

export interface KeyT { service: string; active: boolean; hasKey: boolean; purposes: string[]; models: Record<string, string>; extra: Record<string, string>; areas: string[]; limitBrl: number | null; freePlan: boolean; spentBrl: number; use?: KeyUse; lastTest: { at: string; ok: boolean; message: string } | null }
export interface KeysApi {
  save: (body: Record<string, unknown>) => Promise<Result<unknown>>;
  remove: (service: string) => Promise<Result<unknown>>;
  test: (service: string) => Promise<{ ok: boolean; message: string }>;
  order: (chains: Record<string, string[]>) => Promise<Result<unknown>>;
  freeFirst?: (on: boolean) => Promise<Result<unknown>>;
}
const areaNames = (list: string[]) => (list.length ? `só ${list.map((a) => AREAS[a as Area] || a).join(", ")}` : "todas as áreas");

export const priceText = (p: Purpose, m: ModelSpec) =>
  p === "texto" && !m.price.in && !m.price.out ? "sem custo por token" : p === "texto" ? `US$ ${m.price.in} / ${m.price.out} por 1M tokens` : p === "voz" ? `US$ ${m.price.kchars} por 1.000 caracteres` : p === "imagem" ? `US$ ${m.price.image} por imagem` : p === "video" ? `US$ ${m.price.second} por segundo` : "";

interface Form { service: string; apiKey: string; purposes: string[]; models: Record<string, string>; extra: Record<string, string>; active: boolean; isNew: boolean; all: boolean; areas: string[]; limitBrl: string; freePlan: boolean }

// Chaves de IA: lista (1 linha por provedor), ordem de preferência por finalidade e um formulário
// só, com UM botão Salvar. A chave nunca volta do servidor: o campo fica vazio na edição.
export default function KeysManager({ keys, chains, canManage, api, house, houseAreas, freeFirst = false, houseScope, addText = 0 }: { keys: KeyT[]; chains: Record<string, string[]>; canManage: boolean; api: KeysApi; house?: Record<string, string[]>; houseAreas?: Record<string, string[]>; freeFirst?: boolean; houseScope?: boolean; addText?: number }) {
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<{ msg: string; field?: string } | null>(null);
  const [tests, setTests] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [removing, setRemoving] = useState("");

  const free = Object.keys(SERVICES).filter((s) => !keys.some((k) => k.service === s));
  const open = (service: string, isNew: boolean) => {
    const k = keys.find((x) => x.service === service);
    setError(null);
    // provedor só de teste (NVIDIA) começa fora das redes: não entra sozinho em conteúdo publicado
    const trial = isNew && SERVICES[service]?.terms?.tone === "warn";
    setForm({ service, apiKey: "", purposes: k?.purposes ?? Object.keys(SERVICES[service]?.purposes || {}), models: { ...(k?.models || {}) }, extra: { ...(k?.extra || {}) }, active: k?.active ?? true, isNew, all: !trial && !k?.areas.length, areas: k?.areas ?? (trial ? ["sem_rede"] : []), limitBrl: k?.limitBrl == null ? "" : String(k.limitBrl).replace(".", ","), freePlan: k?.freePlan ?? false });
  };
  // "Cadastrar chave de texto" (aviso do Hub): provedor de texto ainda livre; se todos já têm chave, edita a que existe
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!addText) return;
    const able = Object.keys(SERVICES).filter((s) => SERVICES[s].purposes.texto);
    const service = able.find((s) => free.includes(s));
    open(service || able[0], Boolean(service));
    const t = setTimeout(() => { formRef.current?.scrollIntoView({ block: "center" }); formRef.current?.querySelector<HTMLInputElement>('[data-testid="campo-chave"]')?.focus(); }, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só o clique abre
  }, [addText]);
  /** Mexeu no campo: o aviso dele (ou o aviso geral do formulário) some; o de outro campo continua. */
  const change = (patch: Partial<Form>, field: string) => {
    setForm((f) => f && { ...f, ...patch });
    setError((e) => (e && e.field !== field && inField(e.field) ? e : null));
  };
  const inField = (f = "") => ["apiKey", "purposes", "areas", "limitBrl", ...(spec?.extra || []).map((x) => x.key)].includes(f);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy("save");
    const r = await api.save({ service: form.service, apiKey: form.apiKey || undefined, purposes: form.purposes, models: form.models, extra: form.extra, active: form.active, areas: form.all ? null : form.areas, limitBrl: form.limitBrl, freePlan: form.freePlan });
    setBusy("");
    if (!r.ok) return setError({ msg: r.error, field: r.field });
    setForm(null);
  }
  async function test(service: string) {
    setBusy(`test:${service}`);
    const r = await api.test(service);
    setTests((t) => ({ ...t, [service]: r }));
    setBusy("");
  }
  const isFree = (s: string, p: Purpose) => { const k = keys.find((x) => x.service === s); return isFreeUse(s, p, k?.models[p], k?.freePlan); };
  /** Marcou plano grátis: o modelo de texto pago não pode ficar escolhido. */
  const setFree = (on: boolean) => { const list = spec?.purposes.texto || []; const now = list.find((m) => m.id === form!.models.texto) || list[0]; change({ freePlan: on, ...(on && !spec?.freeQuota && now && !now.free ? { models: { ...form!.models, texto: list.find((m) => m.free)!.id } } : {}) }, "freePlan"); };
  /** Ordem efetiva de uma finalidade: a escolhida, depois as demais chaves que servem. */
  const chainOf = (p: Purpose) => {
    const able = keys.filter((k) => k.active && k.hasKey && k.purposes.includes(p)).map((k) => k.service);
    const list = [...(chains[p] || []).filter((s) => able.includes(s)), ...able.filter((s) => !(chains[p] || []).includes(s))];
    return freeFirst ? [...list.filter((s) => isFree(s, p)), ...list.filter((s) => !isFree(s, p))] : list;
  };
  async function move(p: Purpose, i: number, d: number) {
    const list = chainOf(p);
    [list[i], list[i + d]] = [list[i + d], list[i]];
    setBusy(`order:${p}`);
    await api.order({ ...Object.fromEntries(PURPOSE_KEYS.map((x) => [x, chainOf(x)])), [p]: list });
    setBusy("");
  }
  const spec = form ? SERVICES[form.service] : null;

  return (
    <div className="space-y-4">
      {api.freeFirst && keys.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-200" role="radiogroup" aria-label="Ordem das IAs" data-testid="ordem-ias">
          <span className="text-xs text-gray-400">Ordem das IAs</span>
          {([[true, "Grátis primeiro"], [false, "Manual"]] as const).map(([on, label]) => (
            <label key={label} className="flex items-center gap-1.5"><input type="radio" name="ordem-ias" checked={freeFirst === on} disabled={!canManage || busy !== ""} onChange={async () => { setBusy("free"); await api.freeFirst!(on); setBusy(""); }} data-testid={on ? "gratis-primeiro" : "ordem-manual"} />{label}</label>
          ))}
          <span className="text-xs text-gray-500 w-full md:w-auto">{freeFirst ? "Tenta antes as chaves marcadas como plano grátis. A voz escolhida num padrão de vídeo não muda." : "Vale só a ordem das setas abaixo."}</span>
        </div>
      )}
      {/* sem nenhuma chave (nem da casa) não há ordem a mostrar: a tela vai direto ao cadastro */}
      <div className={`grid gap-3 grid-cols-1 md:grid-cols-2 ${keys.length === 0 && !Object.values(house || {}).some((l) => l.length) ? "hidden" : ""}`}>
        {PURPOSE_KEYS.filter((p) => p !== "musica").map((p) => {
          const list = chainOf(p);
          const fromHouse = !houseScope && list.length === 0 ? house?.[p] || [] : [];
          return (
            <Card key={p} title={`${PURPOSES[p].label}: ordem de tentativa`} hint={PURPOSES[p].hint}>
              {list.length === 0 && (
                <p className="text-xs text-gray-500" data-testid={`cadeia-vazia-${p}`}>
                  {fromHouse.length ? `Sem chave sua: usa a chave da casa (${fromHouse.map((s) => `${SERVICES[s].label}${houseAreas?.[s]?.length ? `, ${areaNames(houseAreas[s])}` : ""}`).join("; ")}). O custo entra no seu uso.` : "Nenhuma chave cadastrada para isto."}
                </p>
              )}
              <ol className="space-y-1.5">
                {list.map((s, i) => {
                  const k = keys.find((x) => x.service === s)!;
                  const m = SERVICES[s].purposes[p]!.find((x) => x.id === k.models[p]) || SERVICES[s].purposes[p]![0];
                  return (
                    <li key={s} className="flex items-center gap-2 text-sm bg-gray-800/60 rounded-lg px-2.5 py-1.5">
                      <span className="text-[11px] font-bold text-brand-400 w-5 shrink-0">{i + 1}º</span>
                      <span className="text-gray-100 shrink-0">{SERVICES[s].label}</span>
                      {isFree(s, p) && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-green-500/15 text-green-300 shrink-0">grátis</span>}
                      <span className="text-xs text-gray-500 truncate flex-1" title={`${m.label} · ${isFree(s, p) ? "custo R$ 0" : priceText(p, m)}`}>{m.label} · {isFree(s, p) ? "custo R$ 0" : priceText(p, m)}</span>
                      {canManage && list.length > 1 && (
                        <span className="flex shrink-0">
                          <button type="button" disabled={i === 0 || busy !== "" || (freeFirst && isFree(s, p) !== isFree(list[i - 1], p))} onClick={() => move(p, i, -1)} aria-label={`Subir ${SERVICES[s].label}`} className="p-1 text-gray-400 hover:text-white disabled:opacity-30"><ArrowUp size={14} /></button>
                          <button type="button" disabled={i === list.length - 1 || busy !== "" || (freeFirst && isFree(s, p) !== isFree(list[i + 1], p))} onClick={() => move(p, i, 1)} aria-label={`Descer ${SERVICES[s].label}`} className="p-1 text-gray-400 hover:text-white disabled:opacity-30"><ArrowDown size={14} /></button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
              {list.length > 1 && <p className="text-[11px] text-gray-500 mt-2">Se o 1º falhar, demorar ou estiver sem saldo, o sistema tenta o próximo liberado para a mesma rede e registra quem respondeu.</p>}
            </Card>
          );
        })}
      </div>

      <Card
        title={houseScope ? "Chaves da casa" : "Suas chaves"}
        hint={houseScope ? "Usadas quando o cliente não tem a própria. O custo é contabilizado para o cliente." : "Cada chave fica criptografada e nunca volta para a tela."}
        right={canManage && !form && free.length > 0 ? <button type="button" className={primaryBtn} onClick={() => open(free[0], true)} data-testid="nova-chave"><Plus size={14} className="inline -mt-0.5 mr-1" />Adicionar chave</button> : undefined}
      >
        {keys.length === 0 && !form && (
          <div className="text-center py-8 text-gray-500">
            <KeyRound size={32} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm">Nenhuma chave de IA cadastrada.</p>
            <p className="text-xs mt-1">{houseScope ? "Sem chave da casa, cada cliente precisa da própria." : "Sem chave, o Estúdio segue funcionando com roteiro escrito à mão e Reel sem voz."}</p>
          </div>
        )}
        {keys.length > 0 && <p className="text-xs text-gray-500" data-testid="nota-consumo">O consumo abaixo é o que o ContentHub contou, inclusive pedidos que falharam. Uso da mesma chave fora daqui não entra.</p>}
        <ul className="divide-y divide-gray-800">
          {keys.map((k) => {
            const t = tests[k.service] || (k.lastTest ? { ok: k.lastTest.ok, message: k.lastTest.message } : null);
            return (
              <li key={k.service} className="py-2.5 flex flex-wrap items-center gap-2 text-sm" data-testid={`chave-${k.service}`}>
                <span className="text-gray-100 font-medium shrink-0">{SERVICES[k.service].label}</span>
                <span className="text-xs text-gray-500 truncate flex-1" title={k.purposes.map((p) => PURPOSES[p as Purpose].label).join(", ")}>{k.purposes.map((p) => PURPOSES[p as Purpose].label).join(", ")}{!k.active && " · desligada"}</span>
                <span className={`text-[11px] px-2 py-0.5 rounded-full shrink-0 max-w-[45%] truncate ${!t ? "bg-gray-700/50 text-gray-400" : t.ok ? "bg-green-500/15 text-green-300" : "bg-red-500/15 text-red-300"}`} title={t?.message || "Clique em Testar para conferir a chave no provedor"}>
                  {!t ? "não testada" : t.ok ? <><Check size={11} className="inline -mt-0.5" /> {tests[k.service] ? t.message : `ok ${fmtWhen(k.lastTest?.at)}`}</> : <><CircleAlert size={11} className="inline -mt-0.5" /> {t.message}</>}
                </span>
                {canManage && (
                  <span className="flex gap-1.5 shrink-0">
                    <button type="button" className={ghostBtn} disabled={busy !== ""} onClick={() => test(k.service)} title={SERVICES[k.service].freeTest ? "Consulta de leitura ao provedor: não gera nada" : "Este provedor não tem consulta de teste"}>{busy === `test:${k.service}` ? "Testando…" : "Testar"}</button>
                    <button type="button" className={ghostBtn} onClick={() => open(k.service, false)}>Editar</button>
                    {removing === k.service ? (
                      <button type="button" className={`${ghostBtn} !border-red-500/50 !text-red-300`} onClick={async () => { setRemoving(""); await api.remove(k.service); }}>Confirmar</button>
                    ) : (
                      <button type="button" className={ghostBtn} onClick={() => setRemoving(k.service)}>Remover</button>
                    )}
                  </span>
                )}
                <span className="w-full text-xs text-gray-400" data-testid={`regras-${k.service}`}>Quem pode usar: <span className="text-gray-200">{areaNames(k.areas)}</span>{k.limitBrl !== null && ` · ${fmtBrl(k.spentBrl)} de ${fmtBrl(k.limitBrl)} do limite do mês`}{k.freePlan && (SERVICES[k.service].freeQuota || Object.keys(SERVICES[k.service].purposes).length === 1 ? " · plano grátis" : " · plano grátis (só texto)")}</span>
                {k.use && <KeyConsumption service={k.service} use={k.use} />}
              </li>
            );
          })}
        </ul>
        {!canManage && <p className="text-xs text-gray-500 mt-2">Só o dono da conta cadastra e testa chaves.</p>}

        {form && spec && (
          <form ref={formRef} onSubmit={submit} className="mt-3 border border-brand-500/30 rounded-xl p-4 space-y-3 bg-gray-800/40" data-testid="form-chave">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Provedor" hint={`chave em ${spec.site}`}>
                <select className={fieldCls()} value={form.service} disabled={!form.isNew} onChange={(e) => open(e.target.value, true)}>
                  {(form.isNew ? free : [form.service]).map((s) => <option key={s} value={s}>{SERVICES[s].label}</option>)}
                </select>
              </Field>
              <Field label="Chave da API" error={error?.field === "apiKey" ? error.msg : ""} hint={form.isNew ? "" : "em branco = manter a atual"}>
                <input className={fieldCls(error?.field === "apiKey")} type="password" autoComplete="off" value={form.apiKey} onChange={(e) => change({ apiKey: e.target.value }, "apiKey")} placeholder={form.isNew ? "Cole a chave aqui" : "•••••••• (guardada)"} data-testid="campo-chave" />
              </Field>
            </div>
            {spec.terms && (
              <div data-testid="aviso-provedor">
                <Notice tone={spec.terms.tone}>
                  {spec.terms.text} <span className="whitespace-nowrap"><a className="underline" href={spec.terms.url} target="_blank" rel="noreferrer">Termos oficiais</a> (lidos em {TERMS_CHECKED})</span>
                  {spec.guide && <> · <a className="underline" href={`/?view=ajuda&artigo=${spec.guide}`} target="_blank" data-testid="passo-a-passo">Passo a passo para pegar a chave</a></>}
                </Notice>
              </div>
            )}
            <div>
              <p className="text-xs text-gray-400 mb-1.5">Para que serve {error?.field === "purposes" && <span className="text-red-400">· {error.msg}</span>}</p>
              <div className="space-y-1.5">
                {(Object.keys(spec.purposes) as Purpose[]).map((p) => (
                  <div key={p} className="flex items-center gap-2 flex-wrap">
                    <label className="flex items-center gap-2 text-sm text-gray-200 w-24 shrink-0">
                      <input type="checkbox" checked={form.purposes.includes(p)} onChange={(e) => change({ purposes: e.target.checked ? [...form.purposes, p] : form.purposes.filter((x) => x !== p) }, "purposes")} />
                      {PURPOSES[p].label}
                    </label>
                    <select className="flex-1 min-w-[200px] bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-xs text-gray-200 disabled:opacity-40" disabled={!form.purposes.includes(p)} value={form.models[p] || spec.purposes[p]![0].id} onChange={(e) => change({ models: { ...form.models, [p]: e.target.value } }, "purposes")} aria-label={`Modelo de ${PURPOSES[p].label}`}>
                      {spec.purposes[p]!.map((m) => <option key={m.id} value={m.id} disabled={form.freePlan && p === "texto" && !spec.freeQuota && !m.free}>{m.label} · {isFreeUse(form.service, p, m.id, form.freePlan) ? "custo R$ 0" : priceText(p, m)}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-gray-500 mt-1.5">Preços lidos na página oficial em {spec.terms && Object.keys(spec.purposes).length === 1 ? TERMS_CHECKED : PRICES_CHECKED}. Como se paga: {spec.pay}. O custo mostrado no sistema é estimado.</p>
            </div>
            {(spec.extra || []).map((f) => (
              <Field key={f.key} label={f.label} hint={f.hint} error={error?.field === f.key ? error.msg : ""}>
                <input className={fieldCls(error?.field === f.key)} value={form.extra[f.key] || ""} onChange={(e) => change({ extra: { ...form.extra, [f.key]: e.target.value } }, f.key)} />
              </Field>
            ))}
            <fieldset data-testid="quem-pode-usar">
              <legend className="text-xs text-gray-400 mb-1.5">Quem pode usar {error?.field === "areas" && <span className="text-red-400">· {error.msg}</span>}</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-gray-200">
                <label className="flex items-center gap-2"><input type="radio" name="areas" checked={form.all} onChange={() => change({ all: true }, "areas")} data-testid="areas-todas" />Todas as áreas</label>
                <label className="flex items-center gap-2"><input type="radio" name="areas" checked={!form.all} onChange={() => change({ all: false }, "areas")} data-testid="areas-so-estas" />Só estas</label>
              </div>
              {!form.all && (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5 mt-2 text-sm text-gray-200">
                    {AREA_KEYS.map((a) => <label key={a} className="flex items-center gap-2"><input type="checkbox" checked={form.areas.includes(a)} onChange={(e) => change({ areas: e.target.checked ? [...form.areas, a] : form.areas.filter((x) => x !== a) }, "areas")} data-testid={`area-${a}`} />{AREAS[a]}</label>)}
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1.5">Vale a rede para onde o conteúdo vai. Post para duas redes só usa chave liberada para as duas.</p>
                </>
              )}
            </fieldset>
            <div className="grid gap-3 md:grid-cols-2 items-start">
              <Field label="Limite por mês (R$)" hint="vazio = sem limite" error={error?.field === "limitBrl" ? error.msg : ""}>
                <input className={fieldCls(error?.field === "limitBrl")} inputMode="decimal" value={form.limitBrl} onChange={(e) => change({ limitBrl: e.target.value }, "limitBrl")} placeholder="Ex.: 50" data-testid="limite-chave" />
              </Field>
              {canBeFree(form.service) && <label className="flex items-start gap-2 text-sm text-gray-200 md:pt-5"><input type="checkbox" className="mt-1" checked={form.freePlan} onChange={(e) => setFree(e.target.checked)} data-testid="plano-gratis" /><span>Esta chave é do plano grátis<span className="block text-xs text-gray-500">Marque só se você confirmou no site do provedor. Na dúvida, deixe sem marcar.{!spec.freeQuota && ` O custo${Object.keys(spec.purposes).length > 1 ? " do texto" : ""} fica R$ 0 aqui e não conta nos limites. Se o projeto tiver cobrança ativada, o provedor cobra e o ContentHub não vê.`}</span></span></label>}
            </div>
            <label className="flex items-center gap-2 text-sm text-gray-300"><input type="checkbox" checked={form.active} onChange={(e) => change({ active: e.target.checked }, "active")} /> Chave ligada</label>
            {error && !inField(error.field) && <Notice tone="bad">{error.msg}</Notice>}
            <div className="flex items-center gap-3">
              <button type="submit" className={primaryBtn} disabled={busy === "save"} data-testid="salvar-chave">{busy === "save" ? "Salvando…" : "Salvar"}</button>
              <button type="button" className={linkBtn} onClick={() => setForm(null)}>Cancelar</button>
              <span className="text-[11px] text-gray-500">Salvar não testa: clique em Testar depois.</span>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
