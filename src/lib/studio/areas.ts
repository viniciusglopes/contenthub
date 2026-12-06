// QUEM PODE USAR CADA CHAVE DE IA (arquivo puro: serve ao servidor e à tela).
// Área = a REDE DE DESTINO do conteúdo, nunca a tela aberta. Conteúdo sem rede (ou chamada que não
// disse a área) é "sem_rede": uma área como as outras, e não um passe livre.
export const NETWORKS = { youtube: "YouTube", instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", twitter: "X" } as const;
export type Network = keyof typeof NETWORKS;
export const NETWORK_KEYS = Object.keys(NETWORKS) as Network[];
export const AREAS = { ...NETWORKS, sem_rede: "Sem rede definida" } as const;
export type Area = keyof typeof AREAS;
export const AREA_KEYS = Object.keys(AREAS) as Area[];
export const isArea = (a: unknown): a is Area => typeof a === "string" && Object.hasOwn(AREAS, a);

/** Redes escolhidas no pedido. undefined = o pedido não falou de rede. */
export const cleanNetworks = (raw: unknown): Network[] | undefined => (Array.isArray(raw) ? NETWORK_KEYS.filter((n) => raw.includes(n)) : undefined);
/** Áreas de um conteúdo a partir das redes dele. */
export const areasOf = (networks: unknown): Area[] => { const n = cleanNetworks(networks); return n?.length ? n : ["sem_rede"]; };
/** A chave serve? Lista vazia = todas as áreas (chaves antigas). Várias redes: precisa valer para TODAS. */
export const allows = (keyAreas: string[] | null | undefined, areas: readonly string[]) => !keyAreas?.length || areas.every((a) => keyAreas.includes(a));
export const areasText = (areas: readonly string[]) => {
  const l = areas.map((a) => (a === "sem_rede" ? "conteúdo sem rede definida" : isArea(a) ? AREAS[a] : a));
  return l.length > 1 ? `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}` : l[0] || "";
};

/** Valor em reais digitado ("50", "1.500,00"). Vazio = null (sem limite); inválido = NaN. */
export function parseBrl(v: unknown): number | null {
  if (v === null || v === undefined || String(v).trim() === "") return null;
  let s = String(v).replace(/R\$|\s/g, "");
  if (typeof v !== "number" && (s.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(s))) s = s.replace(/\./g, "").replace(",", ".");
  const n = /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  return n <= 1_000_000 ? Math.round(n * 100) / 100 : NaN;
}

export type LimitLevel = "ok" | "alerta" | "atingido";
/** Aviso em 80% e em 100%. Limite zero = nada pago sai, então já está atingido. */
export const limitLevel = (spent: number, limit: number): LimitLevel => (spent >= limit - 1e-9 ? "atingido" : spent >= limit * 0.8 - 1e-9 ? "alerta" : "ok");
export interface LimitT { id: string; kind: "teto" | "ia" | "area" | "casa"; label: string; spentBrl: number; limitBrl: number; level: LimitLevel }
