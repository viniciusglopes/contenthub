// Confere e normaliza a resposta da IA de cada etapa do módulo YouTube e monta o texto editável.
// Arquivo puro (testado sem banco). Resposta fora do formato lança YtInvalid: o servidor pede
// de novo UMA vez ao mesmo provedor, dizendo o que faltou, e depois passa para o próximo.

/* eslint-disable @typescript-eslint/no-explicit-any */
import { FACTORS, ROLES } from "./spec";
import { TEXT_SECTIONS } from "./prompts";

export class YtInvalid extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "ScriptInvalid"; // a cadeia de provedores mostra "roteiro fora das regras"
  }
}

const s = (v: unknown, max = 2000) => (typeof v === "string" ? v.replace(/—/g, ",").replace(/\*\*/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const arr = (v: unknown, max = 20, len = 300) => (Array.isArray(v) ? v.map((x) => s(x, len)).filter(Boolean).slice(0, max) : []);
const num = (v: unknown, lo: number, hi: number) => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : null;
};

export function parseJsonLoose(raw: string): any {
  const t = String(raw ?? "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new YtInvalid("a resposta não trouxe um JSON");
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    throw new YtInvalid("a resposta trouxe um JSON quebrado");
  }
}

// ---------- prompt 1 ----------
export function parseNiche(raw: string, niche: string) {
  const j = parseJsonLoose(raw);
  const factors: Record<string, { score: number | null; why: string }> = {};
  for (const f of FACTORS) {
    const x = j?.fatores?.[f.key] || {};
    const score = num(x.nota, 1, 10);
    if (score == null) throw new YtInvalid(`faltou a nota do fator ${f.key}`);
    factors[f.key] = { score, why: s(x.porque, 400) };
  }
  const total = Object.values(factors).reduce((n, f) => n + (f.score || 0), 0); // a soma manda (a IA às vezes erra a conta)
  const out = {
    niche,
    factors,
    total,
    verdict: s(j.veredito, 300),
    enter: typeof j.entrar === "boolean" ? j.entrar : null,
    risk: s(j.maior_risco, 400),
    angle: s(j.angulo, 400),
    cpm: s(j.faixa_cpm, 200),
    competitors: arr(j.concorrentes, 5, 120),
  };
  if (!out.verdict || !out.risk || !out.angle) throw new YtInvalid("faltou o veredito, o maior risco ou o ângulo");
  if (out.cpm && !/estimativa/i.test(out.cpm)) out.cpm = `ESTIMATIVA: ${out.cpm}`;
  const text = [
    ...FACTORS.map((f) => `${f.label}: ${factors[f.key].score}/10. ${factors[f.key].why}`),
    out.cpm && `Faixa de CPM: ${out.cpm}`,
    `Total: ${total} de 50`,
    `Veredito: ${out.verdict}`,
    `Maior risco: ${out.risk}`,
    `Ângulo pouco explorado: ${out.angle}`,
    out.competitors.length ? `Canais citados: ${out.competitors.join(", ")}` : "",
  ].filter(Boolean).join("\n");
  return { ...out, text };
}

// ---------- prompt 2 ----------
export function parseCompetitor(raw: string) {
  const j = parseJsonLoose(raw);
  const data = { formato: s(j.formato, 1200), formula_titulo: s(j.formula_titulo, 1200), gatilhos: arr(j.gatilhos, 8, 200), palavras_recorrentes: arr(j.palavras_recorrentes, 15, 60), thumbnail: s(j.thumbnail, 1200), lacuna: s(j.lacuna, 800) };
  if (!data.formula_titulo || !data.lacuna) throw new YtInvalid("faltou a fórmula de título ou a lacuna");
  const text = [
    `Formato do conteúdo: ${data.formato}`,
    `Fórmula de título: ${data.formula_titulo}`,
    data.gatilhos.length ? `Gatilhos: ${data.gatilhos.join(", ")}` : "",
    data.palavras_recorrentes.length ? `Palavras que se repetem: ${data.palavras_recorrentes.join(", ")}` : "",
    `Estratégia de thumbnail: ${data.thumbnail}`,
    `Lacuna (porta de entrada): ${data.lacuna}`,
  ].filter(Boolean).join("\n\n");
  return { data, text, gap: data.lacuna };
}

// ---------- prompt 8 ----------
export function parseIdentity(raw: string) {
  const j = parseJsonLoose(raw);
  const e = j.espectador || {};
  const sr = j.serie || {};
  const data = {
    nomes: arr(j.nomes, 5, 60),
    nome: s(j.nome, 60),
    posicionamento: s(j.posicionamento, 500),
    tom: arr(j.tom, 3, 40),
    tom_evitar: s(j.tom_evitar, 120),
    tom_evitar_porque: s(j.tom_evitar_porque, 400),
    espectador: { faixa_etaria: s(e.faixa_etaria, 120), como_assiste: s(e.como_assiste, 400), o_que_assiste: s(e.o_que_assiste, 400), o_que_falta: s(e.o_que_falta, 400), por_que_se_inscreve: s(e.por_que_se_inscreve, 400), resumo: s(e.resumo, 400) },
    serie: { premissa: s(sr.premissa, 500), formula: s(sr.formula, 200), exemplos: arr(sr.exemplos, 5, 160), por_que_fideliza: s(sr.por_que_fideliza, 400) },
  };
  if (!data.posicionamento || data.tom.length < 3 || !data.serie.premissa || !data.serie.formula) throw new YtInvalid("faltou o posicionamento, os 3 adjetivos de tom ou a série recorrente");
  const text = [
    `Nome: ${data.nome}${data.nomes.length ? ` (opções: ${data.nomes.join(", ")})` : ""}`,
    `Posicionamento: ${data.posicionamento}`,
    `Tom de voz: ${data.tom.join(", ")}. Evitar: ${data.tom_evitar}. ${data.tom_evitar_porque}`,
    `Espectador-alvo: ${data.espectador.faixa_etaria}. Como assiste: ${data.espectador.como_assiste}. O que mais assiste: ${data.espectador.o_que_assiste}. O que não encontra: ${data.espectador.o_que_falta}. Por que se inscreve: ${data.espectador.por_que_se_inscreve}`,
    `Resumo do espectador: ${data.espectador.resumo}`,
    `Série recorrente: ${data.serie.premissa}\nFórmula de título: ${data.serie.formula}\nExemplos: ${data.serie.exemplos.join(" | ")}\nPor que fideliza: ${data.serie.por_que_fideliza}`,
  ].join("\n\n");
  return { data, text };
}

// ---------- prompt 9 ----------
export function parseKeywords(raw: string) {
  const j = parseJsonLoose(raw);
  const principais = (Array.isArray(j.principais) ? j.principais : []).slice(0, 5).map((k: any) => {
    const buscas = s(k?.buscas, 120);
    return { termo: s(k?.termo, 80), buscas: buscas && !/estimativa/i.test(buscas) ? `ESTIMATIVA: ${buscas}` : buscas || "ESTIMATIVA: sem número", intencao: s(k?.intencao, 40), concorrencia: s(k?.concorrencia, 200) };
  }).filter((k: any) => k.termo);
  const data = { principais, cauda_longa: arr(j.cauda_longa, 10, 140), perguntas: arr(j.perguntas, 5, 160), subtemas: (Array.isArray(j.subtemas) ? j.subtemas : []).slice(0, 3).map((x: any) => ({ tema: s(x?.tema, 120), porque: s(x?.porque, 300) })).filter((x: any) => x.tema) };
  if (principais.length < 3) throw new YtInvalid("vieram menos de 3 palavras-chave principais");
  const text = [
    "Principais (buscas mensais = ESTIMATIVA, confira no Google Trends com pesquisa do YouTube, Brasil, 12 meses):",
    ...principais.map((k: any, i: number) => `${i + 1}. ${k.termo} | ${k.buscas} | ${k.intencao} | ${k.concorrencia}`),
    "",
    "Cauda longa:",
    ...data.cauda_longa.map((x, i) => `${i + 1}. ${x}`),
    "",
    "Perguntas (servem de título sem edição):",
    ...data.perguntas.map((x, i) => `${i + 1}. ${x}`),
    "",
    "Subtemas em alta (ESTIMATIVA):",
    ...data.subtemas.map((x: any, i: number) => `${i + 1}. ${x.tema}: ${x.porque}`),
  ].join("\n");
  return { data, text, keywords: principais.map((k: any) => k.termo) };
}

// ---------- prompt 7 ----------
const ROLE_IDS = ROLES.map((r) => r.id) as string[];
export function parseCalendar(raw: string, perWeek: number) {
  const j = parseJsonLoose(raw);
  const list = (Array.isArray(j.videos) ? j.videos : []).map((v: any) => {
    const role = s(v?.papel, 30).toLowerCase().replace("busca", "seo");
    return { dia: num(v?.dia, 1, 30), semana: num(v?.semana, 1, 5), titulo: s(v?.titulo, 160), formato: s(v?.formato, 30).toLowerCase(), palavra_chave: s(v?.palavra_chave, 80), papel: ROLE_IDS.includes(role) ? role : "seo", proposito: s(v?.proposito, 300) };
  }).filter((v: any) => v.titulo && v.dia);
  list.sort((a: any, b: any) => a.dia - b.dia);
  const min = Math.max(4, Math.floor(perWeek * 4) - 2);
  if (list.length < min) throw new YtInvalid(`vieram ${list.length} vídeos; para ${perWeek} por semana o mês precisa de pelo menos ${min}`);
  const d = j.destaque || {};
  const data = { videos: list.slice(0, 31), destaque: { dia: num(d.dia, 1, 30), porque: s(d.porque, 500), o_que_precisa: s(d.o_que_precisa, 500) } };
  const text = [
    ...data.videos.map((v: any) => `Dia ${v.dia} (semana ${v.semana}) · ${v.titulo} · ${v.formato} · ${v.palavra_chave} · ${v.papel}${v.proposito ? ` · ${v.proposito}` : ""}`),
    "",
    data.destaque.porque ? `Maior potencial: dia ${data.destaque.dia}. ${data.destaque.porque} O que precisa dar certo: ${data.destaque.o_que_precisa}` : "",
  ].join("\n").trim();
  return { data, text };
}

// ---------- prompt 3 ----------
export function parseTitles(raw: string) {
  const j = parseJsonLoose(raw);
  const titulos = (Array.isArray(j.titulos) ? j.titulos : []).map((t: any) => ({ titulo: s(typeof t === "string" ? t : t?.titulo, 160), tipo: s(t?.tipo, 30) })).filter((t: any) => t.titulo).slice(0, 12);
  if (titulos.length < 8) throw new YtInvalid(`vieram ${titulos.length} títulos (o pedido é 10)`);
  const data = { titulos, melhor: s(j.melhor, 160) || titulos[0].titulo, porque: s(j.porque, 400), thumbnail: s(j.thumbnail, 600) };
  const text = [...titulos.map((t: any, i: number) => `${i + 1}. ${t.titulo}${t.tipo ? ` (${t.tipo})` : ""}`), "", `Mais forte: ${data.melhor}. ${data.porque}`, `Thumbnail que combina: ${data.thumbnail}`].join("\n");
  return { data, text };
}

/** Títulos que fogem da regra do método (6 a 12 palavras; pelo menos 3 começando com número). */
export function titleWarnings(titles: string[]): string[] {
  const out: string[] = [];
  const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
  const bad = titles.filter((t) => words(t) < 6 || words(t) > 12);
  if (bad.length) out.push(`${bad.length} título(s) fora de 6 a 12 palavras`);
  if (titles.filter((t) => /^\d/.test(t.trim())).length < 3) out.push("menos de 3 títulos começam com número");
  return out;
}

// ---------- prompts 4, 5 e 6 (texto com seções) ----------
export function parseSections(raw: string, kind: "gancho" | "roteiro" | "thumbnail") {
  const t = String(raw || "").replace(/\r/g, "").replace(/—/g, ",").replace(/\*\*/g, "").trim();
  const heads = TEXT_SECTIONS[kind];
  const missing = heads.filter((h) => !t.includes(h));
  if (missing.length) throw new YtInvalid(`faltou a seção ${missing.join(", ")}`);
  const text = t.slice(t.indexOf(heads[0])).trim();
  const words = text.replace(/\[[^\]]+\]/g, " ").split(/\s+/).filter(Boolean).length;
  if (kind === "roteiro" && words < 600) throw new YtInvalid(`o roteiro veio com ${words} palavras (o pedido é cerca de 1.500)`);
  return { text, data: { words, minutes: Math.round((words / 150) * 10) / 10 } };
}
