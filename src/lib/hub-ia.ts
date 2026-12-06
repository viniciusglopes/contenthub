// HUB DE IA (arquivo puro: serve à casca, às telas e aos testes). As chaves são da conta inteira.
import type { Purpose } from "@/lib/studio/catalog";

export type HubTab = "chaves" | "uso";
export const isHubTab = (t: unknown): t is HubTab => t === "chaves" || t === "uso";
export const hubUrl = (tab: HubTab) => `/?view=hub-ia&aba=${tab}`;

/** Links de antes do Hub (?view=estudio&aba=chaves|uso): as duas abas moravam no Estúdio. */
export const isOldHubLink = (view: string | null, tab: string | null) => view === "estudio" && isHubTab(tab);

/** Onde cada finalidade é usada DE VERDADE (chamadas de runChain e cloudForJob). Área nova que
 *  passar a usar IA entra aqui. Música fica fora: ainda não tem provedor. */
export const AI_USES: { purpose: Purpose; areas: { area: string; what: string }[] }[] = [
  { purpose: "texto", areas: [{ area: "Estúdio", what: "temas e roteiros de carrossel e Reel" }, { area: "YouTube", what: "da nota do nicho ao roteiro e ao briefing da thumbnail" }] },
  { purpose: "voz", areas: [{ area: "Estúdio", what: "narração do Reel e do Reel com cenas" }] },
  { purpose: "imagem", areas: [{ area: "Estúdio", what: "fundo das cenas do Reel" }] },
  { purpose: "video", areas: [{ area: "Estúdio", what: "cenas do Reel com vídeo de IA" }] },
];

/** Há chave ligada para a finalidade? (a própria ou a da casa, quando liberada) */
export const hasAi = (st: { keys: { active: boolean; hasKey: boolean; purposes: string[] }[]; house: Record<string, string[]> }, p: Purpose) =>
  st.keys.some((k) => k.active && k.hasKey && k.purposes.includes(p)) || (st.house[p] || []).length > 0;
