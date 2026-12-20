// RADAR DE VIRAIS (ES-0350): regras, rótulos e contas (arquivo puro: serve à tela e ao servidor).
// O que importa não é só o total de views: é quantas vezes o vídeo passou do tamanho do canal.

export const RADAR_NETWORKS = { youtube: "YouTube", tiktok: "TikTok", instagram: "Instagram" } as const;
export type RadarNetwork = keyof typeof RADAR_NETWORKS;
export const RADAR_NETWORK_KEYS = Object.keys(RADAR_NETWORKS) as RadarNetwork[];
export const isRadarNetwork = (n: unknown): n is RadarNetwork => typeof n === "string" && Object.hasOwn(RADAR_NETWORKS, n);

/** Idioma + região aceitos (as fontes filtram pelos dois). */
export const LOCALES = [
  { lang: "pt", region: "BR", label: "Português, Brasil" },
  { lang: "es", region: "MX", label: "Espanhol, México" },
  { lang: "es", region: "ES", label: "Espanhol, Espanha" },
  { lang: "en", region: "US", label: "Inglês, Estados Unidos" },
  { lang: "pt", region: "PT", label: "Português, Portugal" },
] as const;
export const localeOf = (lang: unknown, region: unknown) => LOCALES.find((l) => l.lang === lang && l.region === region) || null;
export const LANG_NAME: Record<string, string> = { pt: "português", es: "espanhol", en: "inglês" };

export const SUGGESTIONS = [
  { name: "Motivação", query: "motivação", lang: "pt", region: "BR" },
  { name: "História do Brasil", query: "história do Brasil", lang: "pt", region: "BR" },
  { name: "Fé em espanhol", query: "Jesús oración", lang: "es", region: "MX" },
] as const;

export const RADAR_LIMITS = {
  themesPerProject: 6,
  themesPerOrg: 12,
  /** "Varrer agora": uma vez a cada 30 min por tema e 30 varreduras por dia na conta (cota do YouTube). */
  manualEveryMs: 30 * 60_000,
  scansPerOrgDay: 30,
  name: 60,
  query: 80,
  text: 12_000,
};
/** Teto mensal da Monid por conta, em dólar (RADAR_MONID_TETO_USD troca). */
export const MONID_CAP_USD = 1;

export const PERIODS = [{ days: 7, label: "7 dias" }, { days: 14, label: "14 dias" }, { days: 30, label: "30 dias" }, { days: 0, label: "Tudo" }] as const;
export const MIN_VIEWS = [0, 1_000, 10_000, 100_000, 1_000_000] as const;
export const ORDERS = { estouro: "Views por inscrito", views: "Mais views", ritmo: "Views por dia" } as const;
export type Order = keyof typeof ORDERS;
export const isOrder = (o: unknown): o is Order => typeof o === "string" && Object.hasOwn(ORDERS, o);

/** Resultado de uma fonte na última varredura. Vazio de verdade e erro são coisas diferentes. */
export type SourceStatus = "ok" | "vazio" | "erro" | "nao_configurado" | "teto";
export interface SourceState { status: SourceStatus; message: string; found: number; at: string | Date | null }

/** Views por inscrito. Sem o número de inscritos (oculto ou não informado) não existe razão: null. */
export function burst(views: number, followers: number | null | undefined): number | null {
  return followers != null && followers > 0 && views >= 0 ? views / followers : null;
}
export function ageDays(publishedAt: string | Date | null | undefined, now: number): number | null {
  const t = publishedAt ? new Date(publishedAt).getTime() : NaN;
  return Number.isFinite(t) ? Math.max(0, (now - t) / 86_400_000) : null;
}
/** Média por dia até a hora em que as views foram lidas; vídeo com menos de 1 dia conta como 1 dia. */
export function perDay(views: number, publishedAt: string | Date | null | undefined, measuredAt: number): number | null {
  const a = ageDays(publishedAt, measuredAt);
  return a == null ? null : views / Math.max(1, a);
}

export interface Ranked { views: number; ratio: number | null; perDay: number | null }
/** Ordena o ranking. Quem não tem a conta da vez vai para o fim, por views. */
export function rank<T extends Ranked>(list: T[], order: Order): T[] {
  const v = (x: T) => (order === "views" ? x.views : order === "ritmo" ? x.perDay : x.ratio);
  return [...list].sort((a, b) => {
    const [x, y] = [v(a), v(b)];
    if (x == null && y == null) return b.views - a.views;
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x || b.views - a.views;
  });
}

const words = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
/** Trecho de `n` palavras seguidas do original que reaparece no texto novo (para recusar cópia). */
export function copiedPassage(original: string, text: string, n = 7): string | null {
  const a = words(original);
  const b = ` ${words(text).join(" ")} `;
  for (let i = 0; i + n <= a.length; i++) {
    const s = a.slice(i, i + n).join(" ");
    if (b.includes(` ${s} `)) return s;
  }
  return null;
}
