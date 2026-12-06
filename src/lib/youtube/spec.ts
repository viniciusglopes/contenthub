// MÓDULO YOUTUBE: regras, rótulos e a FICHA DO CANAL (arquivo puro: serve à tela e ao servidor).
// Base: o método dos 10 prompts de canal dark (PDF recebido em 05/12/2026, ordem de uso
// 1 → 2 → 8 → 9 → 7 → 3 → 4 → 5 → 6 → 10). O prompt 10 (números do Studio) fica para depois.

/* eslint-disable @typescript-eslint/no-explicit-any */

export const FACTORS = [
  { key: "monetizacao", label: "Teto de monetização", hint: "faixa de CPM (ESTIMATIVA), patrocinadores, afiliados" },
  { key: "demanda", label: "Público e demanda de busca", hint: "volume constante para 2 a 3 vídeos por semana" },
  { key: "concorrencia", label: "Concorrência", hint: "dá para superar os canais do topo?" },
  { key: "longevidade", label: "Longevidade", hint: "atemporal ou depende de tendência" },
  { key: "producao", label: "Dificuldade de produção", hint: "para um criador dark sozinho (10 = fácil)" },
] as const;
export type FactorKey = (typeof FACTORS)[number]["key"];

export const VIDEO_STATUS = [
  { id: "ideia", label: "Ideia" },
  { id: "titulos", label: "Títulos" },
  { id: "gancho", label: "Gancho" },
  { id: "roteiro", label: "Roteiro" },
  { id: "thumbnail", label: "Thumbnail" },
  { id: "checklist", label: "Checklist" },
  { id: "pronto", label: "Pronto" },
] as const;
export type VideoStatus = (typeof VIDEO_STATUS)[number]["id"];
export const STATUS_IDS = VIDEO_STATUS.map((s) => s.id) as VideoStatus[];
export const isStatus = (s: unknown): s is VideoStatus => typeof s === "string" && (STATUS_IDS as string[]).includes(s);

/** Etapas do ciclo de cada vídeo (prompts 3, 4, 5 e 6), na ordem. */
export const VIDEO_STEPS = [
  { id: "titulos", label: "Títulos", prompt: 3, hint: "10 títulos na mistura do método, o mais forte e a thumbnail que combina" },
  { id: "gancho", label: "Gancho", prompt: 4, hint: "os primeiros 60 segundos em 4 blocos" },
  { id: "roteiro", label: "Roteiro", prompt: 5, hint: "narração em 4 fases, cerca de 11 minutos" },
  { id: "thumbnail", label: "Briefing da thumbnail", prompt: 6, hint: "fundo, primeiro plano, texto, emoção, cores, risco de CTR e A/B" },
] as const;
export type VideoStep = (typeof VIDEO_STEPS)[number]["id"];
export const isVideoStep = (s: unknown): s is VideoStep => typeof s === "string" && VIDEO_STEPS.some((x) => x.id === s);

/** Etapas do canal (semana 1), na ordem de uso do método. */
export const CHANNEL_STEPS = [
  { id: "nicho", label: "Nota do nicho", prompt: 1 },
  { id: "concorrente", label: "Concorrente", prompt: 2 },
  { id: "identidade", label: "Identidade", prompt: 8 },
  { id: "palavras", label: "Palavras-chave", prompt: 9 },
  { id: "calendario", label: "Calendário 30 dias", prompt: 7 },
] as const;
export type ChannelStep = (typeof CHANNEL_STEPS)[number]["id"];
export const isChannelStep = (s: unknown): s is ChannelStep => typeof s === "string" && CHANNEL_STEPS.some((x) => x.id === s);

export const FORMATS = ["lista", "história", "explicativo", "comparação", "estudo de caso"] as const;
export const ROLES = [
  { id: "base", label: "Base" },
  { id: "seo", label: "Busca (SEO)" },
  { id: "entretenimento", label: "Entretenimento" },
] as const;
export const WEEKDAYS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"] as const;

/** Checklist antes de cada upload (8 perguntas do PDF). Se uma falhar, o vídeo volta para a edição. */
export const CHECKLIST = [
  { key: "analise_propria", label: "O roteiro traz análise, história ou explicação própria, e não é leitura de texto de site ou de notícia" },
  { key: "episodio_muda", label: "Este episódio muda de tema, enredo ou foco em relação ao anterior da mesma série" },
  { key: "trecho_terceiro", label: "Todo trecho de vídeo de outra pessoa vem com comentário e edição que deixam a diferença visível" },
  { key: "musica_biblioteca", label: "A música saiu da Biblioteca de áudio do YouTube, com o crédito na descrição se a faixa for Creative Commons" },
  { key: "uso_ia_marcado", label: "Uso de IA marcado como Sim se tem cena realista que não existiu, pessoa real dizendo o que não disse, filmagem real alterada ou música de IA como foco" },
  { key: "sem_conselho_ia", label: "Nenhum narrador de IA dá conselho de saúde, jurídico, financeiro ou político como se fosse especialista" },
  { key: "cinco_segundos", label: "Os primeiros 5 segundos entregam o que o título e a thumbnail prometem" },
  { key: "zero_comprado", label: "Zero visualização, inscrito ou curtida comprada" },
] as const;
export type ChecklistKey = (typeof CHECKLIST)[number]["key"];
export const checklistMissing = (c: Record<string, unknown> | null | undefined) => CHECKLIST.filter((i) => c?.[i.key] !== true);

export const DEFAULT_RULES =
  "português do Brasil; cada vídeo traz análise, história ou explicação própria; nada de ler texto de site ou de notícia; cada episódio da série muda de tema, enredo ou foco; número que não veio de mim ou de fonte com link vem marcado como ESTIMATIVA.";

export const LIMITS = { niche: 160, candidates: 3, text: 40_000, short: 600, title: 160, keywords: 5, versions: 20, videos: 60 };

const nz = (v: unknown, empty = "(ainda não definido)") => {
  const s = typeof v === "string" ? v.trim() : Array.isArray(v) ? v.filter(Boolean).join(", ") : v == null ? "" : String(v);
  return s || empty;
};

/** A FICHA DO CANAL em texto, igual ao bloco do método: vai no topo de TODO pedido à IA (o usuário nunca cola). */
export function fichaText(c: any): string {
  const days = Array.isArray(c?.days) && c.days.length ? c.days.join(", ") : "(dias ainda não definidos)";
  return [
    "FICHA DO CANAL",
    `Nicho: ${nz(c?.niche)}`,
    `Nota do nicho: ${c?.nicheScore == null ? "(ainda não definida)" : `${c.nicheScore} de 50`}  maior risco: ${nz(c?.risk)}`,
    `Ângulo pouco explorado: ${nz(c?.angle)}`,
    `Concorrente analisado: ${nz(c?.competitor?.name)}  lacuna: ${nz(c?.competitor?.gap)}`,
    `Nome do canal: ${nz(c?.name)}`,
    `Posicionamento: ${nz(c?.positioning)}`,
    `Tom de voz: ${nz(c?.tone)}  tom a evitar: ${nz(c?.toneAvoid)}`,
    `Espectador-alvo: ${nz(c?.audience)}`,
    `Série recorrente: ${c?.series?.premise ? `${c.series.premise} Fórmula de título: ${nz(c.series.formula)}` : "(ainda não definida)"}`,
    `Palavras-chave principais: ${nz(c?.keywords)}`,
    `Frequência: ${c?.perWeek || 2} vídeos por semana, publicando ${days}`,
    `Narração: ${nz(c?.narration)}`,
    `Regras do canal: ${nz(c?.rules, DEFAULT_RULES)}`,
  ].join("\n");
}

/** Quanto da ficha está preenchido (para a barra de progresso e para avisar antes de gerar). */
export function fichaProgress(c: any): { done: number; total: number; missing: string[] } {
  const items: [string, boolean][] = [
    ["nicho", Boolean(c?.niche)],
    ["nota do nicho", c?.nicheScore != null],
    ["concorrente e lacuna", Boolean(c?.competitor?.gap)],
    ["nome", Boolean(c?.name)],
    ["posicionamento", Boolean(c?.positioning)],
    ["tom de voz", (c?.tone || []).length > 0],
    ["espectador-alvo", Boolean(c?.audience)],
    ["série recorrente", Boolean(c?.series?.premise)],
    ["palavras-chave", (c?.keywords || []).length > 0],
    ["dias de publicação", (c?.days || []).length > 0],
    ["narração", Boolean(c?.narration)],
  ];
  return { done: items.filter((i) => i[1]).length, total: items.length, missing: items.filter((i) => !i[1]).map((i) => i[0]) };
}

/** Cores hex citadas num texto (para mostrar as amostras do briefing da thumbnail). */
export const hexColors = (text: string) => [...new Set((String(text || "").match(/#[0-9a-fA-F]{6}\b/g) || []).map((h) => h.toUpperCase()))].slice(0, 6);
