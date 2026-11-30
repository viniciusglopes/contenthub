export interface PublicAccount {
  _id: string;
  project: { _id: string; name: string; icon?: string; color?: string } | string;
  platform: string;
  accountName: string;
  accountId: string;
  credentials: Record<string, string>;
  credentialsFilled: Record<string, boolean>;
  active: boolean;
  lastSync: string | null;
  lastSyncError: string;
  tokenExpiresAt: string | null;
  tokenExpiryEstimated: boolean;
  tokenDaysLeft: number | null;
  tokenAction: string | null;
  /** instagram_login (token IG...) ou facebook_login (login unificado, token EAA...) */
  tokenKind?: "instagram_login" | "facebook_login";
  igPageName?: string;
  connected: boolean;
  username: string;
  accountType: string;
  followersCount: number | null;
  profilePictureUrl: string;
}

export const fmt = (n: number | null | undefined) => (n == null ? "–" : Math.round(n).toLocaleString("pt-BR"));

export const fmtPct = (p: number | null | undefined) =>
  p == null ? null : `${p > 0 ? "+" : ""}${(Math.round(p * 10) / 10).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

export const fmtDay = (iso: string | null | undefined, withYear = false) =>
  iso
    ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", ...(withYear ? { year: "numeric" } : {}) })
    : "";

export const fmtDateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso)
        .toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
        .replace(",", " às")
    : "";

/** POST/GET que sempre devolve { ok, data, error } com mensagem em português. */
export async function api<T = unknown>(url: string, body?: unknown): Promise<{ ok: boolean; data: T | null; error: string; field?: string }> {
  try {
    const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 401) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      return { ok: false, data: null, error: "Sessão expirada. Entre de novo." };
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, data: null, error: data?.error || "Não deu certo. Tente de novo.", field: data?.field };
    return { ok: true, data, error: "" };
  } catch {
    return { ok: false, data: null, error: "Sem conexão com o servidor. Tente de novo." };
  }
}

export function tokenLabel(a: PublicAccount): { text: string; tone: "ok" | "warn" | "bad" } {
  if (a.tokenKind === "facebook_login" && a.tokenDaysLeft == null) return { text: "não expira", tone: "ok" };
  if (a.tokenDaysLeft == null) return { text: "sem validade registrada", tone: "warn" };
  if (a.tokenDaysLeft < 0) return { text: `token venceu em ${fmtDay(a.tokenExpiresAt)}`, tone: "bad" };
  const approx = a.tokenExpiryEstimated ? " (previsão)" : "";
  return {
    text: `vence em ${fmtDay(a.tokenExpiresAt)}${approx}`,
    tone: a.tokenDaysLeft <= 7 ? "warn" : "ok",
  };
}

export function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* navegação privada */
  }
}

/**
 * Tipo da conta do Instagram (account_type da API com login do Instagram). No login unificado
 * (graph.facebook.com) a Meta não devolve esse campo: aparece "não informado".
 * Conta de CRIADOR vê os áudios em alta no app; conta COMERCIAL (empresa) costuma ver só a
 * biblioteca de músicas liberada para empresas.
 */
export function accountTypeInfo(t: string | null | undefined): { label: string; tone: "ok" | "warn" | "muted"; hint: string } {
  const v = String(t || "").toUpperCase();
  if (v === "MEDIA_CREATOR" || v === "CREATOR") return { label: "Criador de conteúdo", tone: "ok", hint: "Conta de criador tem acesso às músicas em alta no app: boa para postar pelo celular." };
  if (v === "BUSINESS") return { label: "Empresa (comercial)", tone: "warn", hint: "Conta comercial costuma ver só a biblioteca de músicas liberada para empresas, sem os áudios em alta. Para usar áudio em alta, troque para Criador de conteúdo no app (Configurações › Tipo de conta)." };
  if (v === "PERSONAL") return { label: "Pessoal", tone: "warn", hint: "Conta pessoal não funciona com a API. Troque para Criador de conteúdo no app." };
  return { label: "Tipo não informado", tone: "muted", hint: "A Meta não informa o tipo nesta conexão (login unificado). No app: Configurações › Tipo de conta e ferramentas. Conta de criador tem acesso às músicas em alta." };
}
