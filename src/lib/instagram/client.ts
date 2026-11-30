// Cliente do Instagram com dois caminhos (mesmos endpoints /{ig-user-id}/..., hosts diferentes):
//   instagram_login  "Instagram API com login do Instagram": token IGAA..., host graph.instagram.com,
//                    vale 60 dias e renova em /refresh_access_token.
//   facebook_login   "login unificado" (Instagram API com login do Facebook para empresas): token EAA...
//                    (de preferência token de usuário do sistema do Portfólio Empresarial), host
//                    graph.facebook.com, sem renovação: o token não expira (ou vale 60 dias, se foi
//                    gerado assim; aí é só gerar outro).
// Conferido na documentação oficial em 12/10/2026 (login do Instagram) e 29/11/2026 (login unificado):
// IG User no graph.facebook.com NÃO tem os campos user_id e account_type; o resto (media, insights
// reach/views com metric_type=total_value, content_publishing_limit, media_publish, comments) espelha.
// Versão: v25.0 continua valendo (a Meta já está na v27.0, de 04/11/2026); troque por IG_API_VERSION.
// Nunca registrar a URL em log: ela carrega o token.

export const IG_HOST = "https://graph.instagram.com";
export const FB_GRAPH_HOST = "https://graph.facebook.com";
export const IG_API_VERSION = process.env.IG_API_VERSION || "v25.0";

export type IgTokenKind = "instagram_login" | "facebook_login";

/** Token do login unificado (Facebook) começa com EAA; o do login do Instagram, com IG. */
export function detectTokenKind(token: string): IgTokenKind {
  return /^EAA/.test(String(token || "").trim()) ? "facebook_login" : "instagram_login";
}

export interface IgClientOptions {
  kind?: IgTokenKind;
  /** id da conta do Instagram (obrigatório no login unificado: lá /me é o usuário do sistema) */
  igUserId?: string;
  /** Página do Facebook ligada à conta (login unificado: usada no direct) */
  pageId?: string;
}

export interface FacebookIgOption {
  igUserId: string;
  username: string;
  name: string;
  profilePictureUrl: string;
  followersCount: number | null;
  pageId: string;
  pageName: string;
}

const FB_PERMISSION_MSG =
  "O token não tem a permissão necessária. No Portfólio Empresarial, gere o token do usuário do sistema marcando: instagram_basic, instagram_content_publish, instagram_manage_comments, instagram_manage_insights, instagram_manage_messages, pages_show_list, pages_read_engagement e business_management. A Página e a conta do Instagram precisam estar atribuídas a esse usuário do sistema.";
const FB_TOKEN_MSG =
  "O token não é válido ou já venceu. Gere um novo no Portfólio Empresarial (Usuários do sistema) e cole aqui.";

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
export type FetchLike = (
  url: string,
  init?: { method?: string; body?: string; headers?: Record<string, string> }
) => Promise<FetchResponseLike>;

export type IgErrorKind =
  | "token_invalido"
  | "permissao"
  | "conta_nao_profissional"
  | "limite"
  | "temporario"
  | "parametro"
  | "rede"
  | "desconhecido";

const FRIENDLY: Record<IgErrorKind, string> = {
  token_invalido:
    "O token não é válido ou já venceu. Gere um novo no painel do app da Meta e cole aqui.",
  permissao:
    "O token não tem a permissão necessária. Gere de novo marcando: instagram_business_basic, instagram_business_manage_insights, instagram_business_manage_comments e instagram_business_content_publish.",
  conta_nao_profissional:
    "Essa conta do Instagram não é profissional. Mude para Empresa ou Criador de conteúdo no app do Instagram e gere o token de novo.",
  limite: "O Instagram pediu para esperar (limite de chamadas atingido). Tente de novo em alguns minutos.",
  temporario: "O Instagram está instável agora. Tente de novo em alguns minutos.",
  parametro: "O Instagram recusou o pedido (dado inválido).",
  rede: "Não foi possível falar com o Instagram. Confira a conexão do servidor e tente de novo.",
  desconhecido: "O Instagram devolveu um erro inesperado.",
};

export class InstagramApiError extends Error {
  kind: IgErrorKind;
  code?: number;
  subcode?: number;
  status?: number;
  metaMessage?: string;
  constructor(kind: IgErrorKind, opts: { code?: number; subcode?: number; status?: number; metaMessage?: string } = {}) {
    super(FRIENDLY[kind]);
    this.name = "InstagramApiError";
    this.kind = kind;
    Object.assign(this, opts);
  }
  /** Mensagem para a tela: em português, com o código da Meta entre parênteses quando ajuda. */
  get friendly(): string {
    const detail =
      (this.kind === "parametro" || this.kind === "desconhecido") && this.metaMessage
        ? ` Detalhe: ${this.metaMessage}`
        : "";
    return `${this.message}${detail}${this.code ? ` (código ${this.code})` : ""}`;
  }
}

export function classifyError(
  err: { code?: number; error_subcode?: number; type?: string; message?: string } | undefined,
  status: number
): InstagramApiError {
  const code = err?.code;
  const msg = err?.message || "";
  const opts = { code, subcode: err?.error_subcode, status, metaMessage: msg };
  if (code === 190 || code === 102 || code === 463 || code === 467)
    return new InstagramApiError("token_invalido", opts);
  if (code === 10 || code === 3 || (code !== undefined && code >= 200 && code <= 299))
    return new InstagramApiError("permissao", opts);
  if (code === 4 || code === 17 || code === 32 || code === 613 || status === 429)
    return new InstagramApiError("limite", opts);
  if (code === 1 || code === 2 || status >= 500) return new InstagramApiError("temporario", opts);
  if (code === 100) return new InstagramApiError("parametro", opts);
  return new InstagramApiError("desconhecido", opts);
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") p.set(k, String(v));
  return p.toString();
}

export interface IgProfile {
  userId: string;
  username: string;
  name?: string;
  accountType?: string;
  followersCount?: number;
  followsCount?: number;
  mediaCount?: number;
  profilePictureUrl?: string;
}

export interface RawMedia {
  id: string;
  caption?: string;
  media_type?: string;
  media_product_type?: string;
  permalink?: string;
  timestamp?: string;
  thumbnail_url?: string;
  media_url?: string;
  like_count?: number;
  comments_count?: number;
}

export interface RawComment {
  id: string;
  text?: string;
  timestamp?: string;
  username?: string;
  like_count?: number;
  hidden?: boolean;
  parent_id?: string;
  from?: { id?: string; username?: string };
  replies?: { data?: RawComment[]; paging?: { cursors?: { after?: string }; next?: string } };
}

export interface CommentsPage {
  /** comentários de primeiro nível, cada um com TODAS as respostas que a Meta entregou */
  items: (RawComment & { allReplies: RawComment[] })[];
  /** foi até o fim da paginação (comentários e respostas) */
  complete: boolean;
  pages: number;
  stopped: "paginas" | "chamadas" | null;
}

export interface RawInsight {
  name: string;
  values?: { value?: number | Record<string, number>; end_time?: string }[];
  total_value?: { value?: number };
}

export interface MediaPage {
  items: RawMedia[];
  /** chegou na data de corte ou no fim das mídias */
  complete: boolean;
  pages: number;
  /** por que parou antes do fim: teto de mídias, teto de páginas, ou a Meta limitou/falhou */
  stopped: "max" | "paginas" | "limite" | "temporario" | "rede" | null;
}

const MEDIA_FIELDS_FULL =
  "id,caption,media_type,media_product_type,permalink,timestamp,thumbnail_url,media_url,like_count,comments_count";
// Conjunto mínimo, caso a Meta recuse algum campo do conjunto completo.
// Comentários (documentação oficial conferida em 12/10/2026: IG Media › comments e IG Comment).
// A lista devolve só o primeiro nível, no máximo 50 por consulta, do mais novo para o mais antigo;
// as respostas vêm por expansão de campo (`replies`) ou por GET /{comentário}/replies.
const COMMENT_FIELDS = "id,text,timestamp,username,like_count,hidden,parent_id";
const COMMENT_FIELDS_FULL = `${COMMENT_FIELDS},replies.limit(50){${COMMENT_FIELDS}}`;
const COMMENT_FIELDS_SAFE = "id,text,timestamp,username,like_count";
export const COMMENTS_PAGE_SIZE = 50;

const MEDIA_FIELDS_SAFE = "id,media_type,permalink,timestamp,thumbnail_url,media_url,like_count,comments_count";

export class InstagramClient {
  /** Chamadas feitas à Meta por este cliente (para o limite de segurança do histórico). */
  calls = 0;

  readonly kind: IgTokenKind;
  private igUserId: string;
  private pageId: string;
  private pageToken: string | null = null;

  constructor(
    private token: string,
    private fetchImpl: FetchLike = getDefaultFetch(),
    private version: string = IG_API_VERSION,
    opts: IgClientOptions = {}
  ) {
    this.kind = opts.kind ?? "instagram_login";
    this.igUserId = opts.igUserId || "";
    this.pageId = opts.pageId || "";
  }

  get host(): string {
    return this.kind === "facebook_login" ? FB_GRAPH_HOST : IG_HOST;
  }

  private async call<T>(
    path: string,
    params: Record<string, string | number | boolean | undefined> = {},
    method: "GET" | "POST" = "GET",
    versioned = true,
    tokenOverride?: string
  ): Promise<T> {
    try {
      return await this.rawCall<T>(path, params, method, versioned, tokenOverride);
    } catch (e) {
      // Mensagem certa para o caminho do Facebook (as permissões e o lugar de gerar são outros).
      if (this.kind === "facebook_login" && e instanceof InstagramApiError) {
        if (e.kind === "permissao") e.message = FB_PERMISSION_MSG;
        if (e.kind === "token_invalido") e.message = FB_TOKEN_MSG;
      }
      throw e;
    }
  }

  private async rawCall<T>(
    path: string,
    params: Record<string, string | number | boolean | undefined>,
    method: "GET" | "POST",
    versioned: boolean,
    tokenOverride?: string
  ): Promise<T> {
    const base = `${this.host}${versioned ? `/${this.version}` : ""}${path}`;
    const all = { ...params, access_token: tokenOverride ?? this.token };
    let res: FetchResponseLike;
    this.calls++;
    try {
      res =
        method === "GET"
          ? await this.fetchImpl(`${base}?${qs(all)}`)
          : await this.fetchImpl(base, {
              method: "POST",
              body: qs(all),
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
            });
    } catch {
      throw new InstagramApiError("rede");
    }
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* corpo vazio */
    }
    const b = body as { error?: Parameters<typeof classifyError>[0] } | null;
    if (!res.ok || b?.error) throw classifyError(b?.error, res.status);
    return body as T;
  }

  async getMe(): Promise<IgProfile> {
    if (this.kind === "facebook_login") return this.getIgUser(this.igUserId);
    const r = await this.call<Record<string, unknown> & { data?: Record<string, unknown>[] }>("/me", {
      fields: "user_id,username,name,account_type,followers_count,follows_count,media_count,profile_picture_url",
    });
    const d = (Array.isArray(r.data) ? r.data[0] : r) as Record<string, unknown>;
    return {
      userId: String(d.user_id ?? d.id ?? ""),
      username: String(d.username ?? ""),
      name: d.name as string | undefined,
      accountType: d.account_type as string | undefined,
      followersCount: d.followers_count as number | undefined,
      followsCount: d.follows_count as number | undefined,
      mediaCount: d.media_count as number | undefined,
      profilePictureUrl: d.profile_picture_url as string | undefined,
    };
  }

  /** Login unificado: perfil da conta do Instagram pelo id (no graph.facebook.com não há user_id nem account_type). */
  async getIgUser(igUserId: string): Promise<IgProfile> {
    if (!igUserId) throw new InstagramApiError("parametro", { metaMessage: "falta o id da conta do Instagram" });
    const d = await this.call<Record<string, unknown>>(`/${igUserId}`, {
      fields: "id,username,name,followers_count,follows_count,media_count,profile_picture_url",
    });
    return {
      userId: String(d.id ?? igUserId),
      username: String(d.username ?? ""),
      name: d.name as string | undefined,
      // conta ligada a uma Página é sempre profissional (Empresa ou Criador); a Meta não informa qual
      accountType: undefined,
      followersCount: d.followers_count as number | undefined,
      followsCount: d.follows_count as number | undefined,
      mediaCount: d.media_count as number | undefined,
      profilePictureUrl: d.profile_picture_url as string | undefined,
    };
  }

  /**
   * Login unificado: contas do Instagram que o token enxerga, pelas Páginas atribuídas a ele
   * (GET /me/accounts com instagram_business_account expandido). Páginas sem Instagram ficam de fora.
   */
  async listFacebookIgAccounts(maxPages = 10): Promise<FacebookIgOption[]> {
    type Page = { id: string; name?: string; instagram_business_account?: Record<string, unknown> };
    const out: FacebookIgOption[] = [];
    let after: string | undefined;
    for (let i = 0; i < maxPages; i++) {
      const r = await this.call<{ data?: Page[]; paging?: { cursors?: { after?: string }; next?: string } }>("/me/accounts", {
        fields: "id,name,instagram_business_account{id,username,name,profile_picture_url,followers_count}",
        limit: 100,
        after,
      });
      for (const p of r.data || []) {
        const ig = p.instagram_business_account;
        if (!ig?.id) continue;
        out.push({
          igUserId: String(ig.id),
          username: String(ig.username ?? ""),
          name: String(ig.name ?? ""),
          profilePictureUrl: String(ig.profile_picture_url ?? ""),
          followersCount: typeof ig.followers_count === "number" ? ig.followers_count : null,
          pageId: String(p.id),
          pageName: String(p.name ?? ""),
        });
      }
      after = r.paging?.cursors?.after;
      if (!r.paging?.next || !after) break;
    }
    // a mesma conta pode aparecer por mais de uma Página
    return out.filter((o, i) => out.findIndex((x) => x.igUserId === o.igUserId) === i);
  }

  /**
   * Login unificado: validade do token (0 = não expira). Melhor esforço: se a Meta não deixar
   * o token conferir a si mesmo, devolve null e o token é tratado como sem validade.
   */
  async debugTokenExpiry(): Promise<{ expiresAt: Date | null } | null> {
    try {
      const r = await this.call<{ data?: { is_valid?: boolean; expires_at?: number } }>("/debug_token", { input_token: this.token });
      const exp = Number(r.data?.expires_at || 0);
      return { expiresAt: exp > 0 ? new Date(exp * 1000) : null };
    } catch (e) {
      if (e instanceof InstagramApiError && (e.kind === "token_invalido" || e.kind === "rede")) throw e;
      return null;
    }
  }

  /** Login unificado: token da Página (direct e webhook são da Página). Lido uma vez por cliente. */
  private async getPageToken(): Promise<string> {
    if (this.pageToken) return this.pageToken;
    if (!this.pageId) throw new InstagramApiError("parametro", { metaMessage: "a conta não tem a Página do Facebook registrada; conecte de novo" });
    const r = await this.call<{ access_token?: string }>(`/${this.pageId}`, { fields: "access_token" });
    if (!r.access_token) throw new InstagramApiError("permissao");
    this.pageToken = r.access_token;
    return this.pageToken;
  }

  /** Troca token curto (1h) por longo (60 dias). Só no servidor: usa o segredo do app. */
  async exchangeForLongLived(appSecret: string): Promise<{ accessToken: string; expiresIn: number }> {
    const r = await this.call<{ access_token: string; expires_in: number }>(
      "/access_token",
      { grant_type: "ig_exchange_token", client_secret: appSecret },
      "GET",
      false
    );
    return { accessToken: r.access_token, expiresIn: r.expires_in };
  }

  /** Renova token longo. A Meta exige: token com mais de 24h e ainda não vencido. */
  async refreshLongLived(): Promise<{ accessToken: string; expiresIn: number }> {
    if (this.kind === "facebook_login")
      throw new InstagramApiError("parametro", { metaMessage: "token do login unificado não se renova por aqui" });
    const r = await this.call<{ access_token: string; expires_in: number }>(
      "/refresh_access_token",
      { grant_type: "ig_refresh_token" },
      "GET",
      false
    );
    return { accessToken: r.access_token, expiresIn: r.expires_in };
  }

  /** Lista mídias da mais nova para a mais antiga, parando em `sinceMs` ou em `max`. */
  async listMedia(igUserId: string, opts: { sinceMs?: number; max?: number } = {}): Promise<RawMedia[]> {
    const r = await this.listMediaPaged(igUserId, { ...opts, tolerant: false });
    return r.items;
  }

  /**
   * Paginação com limites de segurança, para o histórico.
   * `complete` = chegou na data de corte (ou no fim das mídias da conta).
   * Com `tolerant`, limite de taxa / instabilidade DEPOIS da primeira página não joga fora o que
   * já veio: devolve o que tem e diz por que parou em `stopped`.
   */
  async listMediaPaged(
    igUserId: string,
    opts: { sinceMs?: number; max?: number; maxPages?: number; pageSize?: number; tolerant?: boolean } = {}
  ): Promise<MediaPage> {
    const max = opts.max ?? 200;
    const maxPages = opts.maxPages ?? 20;
    const out: RawMedia[] = [];
    let after: string | undefined;
    let fields = MEDIA_FIELDS_FULL;
    let pages = 0;
    let complete = false;
    let stopped: MediaPage["stopped"] = null;
    for (let page = 0; ; page++) {
      if (out.length >= max) {
        stopped = "max";
        break;
      }
      if (page >= maxPages) {
        stopped = "paginas";
        break;
      }
      let r: { data?: RawMedia[]; paging?: { cursors?: { after?: string }; next?: string } };
      try {
        r = await this.call(`/${igUserId}/media`, { fields, limit: opts.pageSize ?? 50, after });
      } catch (e) {
        if (e instanceof InstagramApiError && e.kind === "parametro" && fields === MEDIA_FIELDS_FULL) {
          fields = MEDIA_FIELDS_SAFE;
          page--;
          continue;
        }
        if (opts.tolerant && pages > 0 && e instanceof InstagramApiError && (e.kind === "limite" || e.kind === "temporario" || e.kind === "rede")) {
          stopped = e.kind;
          break;
        }
        throw e;
      }
      pages++;
      const items = r.data || [];
      let reachedOld = false;
      for (const m of items) {
        if (opts.sinceMs && m.timestamp && new Date(m.timestamp).getTime() < opts.sinceMs) {
          reachedOld = true;
          break;
        }
        if (out.length >= max) break;
        out.push(m);
      }
      after = r.paging?.cursors?.after;
      if (reachedOld || !r.paging?.next || !after || items.length === 0) {
        complete = true;
        break;
      }
    }
    return { items: out, complete, pages, stopped };
  }

  async getMediaInsights(mediaId: string, metrics: string[]): Promise<RawInsight[]> {
    const r = await this.call<{ data?: RawInsight[] }>(`/${mediaId}/insights`, { metric: metrics.join(",") });
    return r.data || [];
  }

  /** Totais da conta num intervalo (um dia por chamada para montar o histórico diário). */
  async getAccountTotals(igUserId: string, sinceUnix: number, untilUnix: number): Promise<RawInsight[]> {
    const r = await this.call<{ data?: RawInsight[] }>(`/${igUserId}/insights`, {
      metric: "reach,views",
      period: "day",
      metric_type: "total_value",
      since: sinceUnix,
      until: untilUnix,
    });
    return r.data || [];
  }

  // ---- Comentários (leitura) ----

  /**
   * Comentários de UMA mídia com as respostas, paginando. Só leitura.
   * `budget()` devolve quantas chamadas ainda podem ser feitas: ao zerar, para e avisa em `stopped`.
   */
  async listComments(mediaId: string, opts: { maxPages?: number; budget?: () => number } = {}): Promise<CommentsPage> {
    const maxPages = opts.maxPages ?? 40;
    const left = opts.budget ?? (() => Infinity);
    type Page = { data?: RawComment[]; paging?: { cursors?: { after?: string }; next?: string } };
    const items: CommentsPage["items"] = [];
    let fields = COMMENT_FIELDS_FULL;
    let after: string | undefined;
    let pages = 0;
    let stopped: CommentsPage["stopped"] = null;
    let complete = false;
    for (;;) {
      if (pages >= maxPages) { stopped = "paginas"; break; }
      if (left() <= 0) { stopped = "chamadas"; break; }
      let r: Page;
      try {
        r = await this.call<Page>(`/${mediaId}/comments`, { fields, limit: COMMENTS_PAGE_SIZE, after });
      } catch (e) {
        // A Meta recusou algum campo: tenta de novo só com o conjunto mínimo.
        if (e instanceof InstagramApiError && e.kind === "parametro" && fields === COMMENT_FIELDS_FULL && pages === 0) {
          fields = COMMENT_FIELDS_SAFE;
          continue;
        }
        throw e;
      }
      pages++;
      for (const c of r.data || []) {
        const allReplies = [...(c.replies?.data || [])];
        // mais respostas do que couberam na expansão: busca o restante na borda /replies
        let rAfter = c.replies?.paging?.next ? c.replies.paging.cursors?.after : undefined;
        while (rAfter) {
          if (left() <= 0) { stopped = "chamadas"; break; }
          const rr = await this.call<Page>(`/${c.id}/replies`, { fields: COMMENT_FIELDS, limit: COMMENTS_PAGE_SIZE, after: rAfter });
          allReplies.push(...(rr.data || []));
          rAfter = rr.paging?.next ? rr.paging.cursors?.after : undefined;
        }
        items.push({ ...c, allReplies });
        if (stopped) break;
      }
      if (stopped) break;
      after = r.paging?.cursors?.after;
      if (!r.paging?.next || !after || (r.data || []).length === 0) { complete = true; break; }
    }
    return { items, complete, pages, stopped };
  }

  /** Resposta PÚBLICA a um comentário. ESCRITA: só é chamada com as duas chaves de resposta ligadas. */
  async replyToComment(commentId: string, message: string): Promise<string> {
    const r = await this.call<{ id: string }>(`/${commentId}/replies`, { message }, "POST");
    return r.id;
  }

  // ---- Mensagens (automações do direct). ESCRITA: só com as três chaves de automação ligadas
  // e fora do modo ensaio. Documentação oficial lida em 18/10/2026:
  //   POST /<IG_ID>/messages  recipient {id: IGSID} (dentro das 24h) ou {comment_id} (private reply,
  //   1 por comentário, até 7 dias). Nunca mandamos `tag` (HUMAN_AGENT exige App Review e humano).

  // Login unificado (Messenger Platform para Instagram): POST /me/messages com o token da PÁGINA
  // ligada à conta e a permissão instagram_manage_messages. NÃO conferido com token real.
  async sendMessage(igUserId: string, recipient: { id: string } | { comment_id: string }, message: Record<string, unknown>): Promise<{ messageId: string; recipientId: string }> {
    const body = { recipient: JSON.stringify(recipient), message: JSON.stringify(message) };
    const r =
      this.kind === "facebook_login"
        ? await this.call<{ message_id?: string; recipient_id?: string }>("/me/messages", body, "POST", true, await this.getPageToken())
        : await this.call<{ message_id?: string; recipient_id?: string }>(`/${igUserId}/messages`, body, "POST");
    return { messageId: String(r.message_id || ""), recipientId: String(r.recipient_id || "") };
  }

  /** Liga o webhook do app para esta conta (comments, messages, messaging_postbacks). ESCRITA. */
  async subscribeApp(fields: string[]): Promise<boolean> {
    // Login unificado: a assinatura é da Página e os campos do Instagram ficam no painel do app.
    // Sem conferência com token real, não fazemos essa escrita daqui.
    if (this.kind === "facebook_login")
      throw new InstagramApiError("parametro", {
        metaMessage: "conta do login unificado: ligue o webhook do Instagram no painel do app da Meta (Webhooks) e assine a Página",
      });
    const r = await this.call<{ success?: boolean }>("/me/subscribed_apps", { subscribed_fields: fields.join(",") }, "POST");
    return r.success === true;
  }

  /** Data de publicação de uma mídia (para o escopo "próximo post"). Só leitura. */
  async getMediaTimestamp(mediaId: string): Promise<string> {
    const r = await this.call<{ timestamp?: string }>(`/${mediaId}`, { fields: "timestamp" });
    return r.timestamp || "";
  }

  // ---- Publicação (container -> publish) ----

  async createContainer(igUserId: string, params: Record<string, string | boolean | undefined>): Promise<string> {
    const r = await this.call<{ id: string }>(`/${igUserId}/media`, params, "POST");
    return r.id;
  }

  async getContainerStatus(containerId: string): Promise<string> {
    const r = await this.call<{ status_code?: string }>(`/${containerId}`, { fields: "status_code" });
    return r.status_code || "IN_PROGRESS";
  }

  async publishContainer(igUserId: string, creationId: string): Promise<string> {
    const r = await this.call<{ id: string }>(`/${igUserId}/media_publish`, { creation_id: creationId }, "POST");
    return r.id;
  }

  /** Link público de uma mídia já publicada. */
  async getPermalink(mediaId: string): Promise<string> {
    const r = await this.call<{ permalink?: string }>(`/${mediaId}`, { fields: "permalink" });
    return r.permalink || "";
  }

  async getPublishingLimit(igUserId: string): Promise<{ used: number; total: number }> {
    const r = await this.call<{ data?: { quota_usage?: number; config?: { quota_total?: number } }[] }>(
      `/${igUserId}/content_publishing_limit`,
      { fields: "quota_usage,config" }
    );
    const d = r.data?.[0];
    // A documentação cita 100 e, em outro trecho, 50 por 24h; vale o que a própria API informar.
    return { used: d?.quota_usage ?? 0, total: d?.config?.quota_total ?? 50 };
  }
}

let overrideFetch: FetchLike | null = null;
/** Usado pelo modo de demonstração (IG_MOCK=1) e pelos testes. */
export function setFetchOverride(f: FetchLike | null) {
  overrideFetch = f;
}
export function getDefaultFetch(): FetchLike {
  if (overrideFetch) return overrideFetch;
  return (url, init) => fetch(url, { ...init, cache: "no-store" }) as Promise<FetchResponseLike>;
}
