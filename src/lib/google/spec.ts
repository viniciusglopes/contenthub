// CONEXÃO COM O GOOGLE / YOUTUBE: constantes e regras puras (servem à tela e ao servidor).
// Conferido na documentação oficial do Google em 06/12/2026.

export const CALLBACK_PATH = "/api/youtube/conexao/callback";
export const SCOPES = {
  leitura: "https://www.googleapis.com/auth/youtube.readonly",
  numeros: "https://www.googleapis.com/auth/yt-analytics.readonly",
  envio: "https://www.googleapis.com/auth/youtube.upload",
} as const;
export type ScopeKey = keyof typeof SCOPES;
/** Escopo EXTRA, só pedido com YT_PEDIR_GERENCIAR=true (ES-0369): alterar vídeo já enviado (videos.update), usado
 *  para BARRAR uma publicação agendada. youtube.upload não basta para videos.update (doc oficial, 25/12/2026). */
export const EXTRA_SCOPES = { gerenciar: "https://www.googleapis.com/auth/youtube.force-ssl" } as const;
export const requestedScopes = (): string[] => [...Object.values(SCOPES), ...(process.env.YT_PEDIR_GERENCIAR === "true" ? Object.values(EXTRA_SCOPES) : [])];
/** Escopo extra pedido (YT_PEDIR_GERENCIAR=true) e ainda não dado: a tela oferece "Reconectar com Google". */
export const missingExtra = (granted: string[]): string[] => (process.env.YT_PEDIR_GERENCIAR === "true" && !canManage(granted) ? ["gerenciar"] : []);
/** Escopos que deixam alterar o vídeo (videos.update). */
export const canManage = (granted: string[]) => ["https://www.googleapis.com/auth/youtube", "https://www.googleapis.com/auth/youtube.force-ssl", "https://www.googleapis.com/auth/youtubepartner"].some((s) => granted.includes(s));
export const SCOPE_LABEL: Record<ScopeKey, string> = { leitura: "ver o canal", numeros: "ver os relatórios do canal", envio: "enviar vídeos" };
export const missingScopes = (granted: string[]): ScopeKey[] => (Object.keys(SCOPES) as ScopeKey[]).filter((k) => !granted.includes(SCOPES[k]));

/** Limites do YouTube: título 100 caracteres, descrição 5.000 bytes, tags 500 caracteres; sem < e >. */
export const YT_LIMITS = { title: 100, descriptionBytes: 5000, tags: 500 };
export const bytesOf = (s: string) => new TextEncoder().encode(s).length;
/** A conta do YouTube: vírgula entre tags conta, e tag com espaço ganha duas aspas. */
export const tagsLength = (tags: string[]) => tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), Math.max(0, tags.length - 1));
export const splitTags = (raw: string) => [...new Set(raw.split(/[,\n]/).map((t) => t.trim().replace(/^#/, "")).filter(Boolean))];

/** Arquivo para o YouTube: vai em pedaços (conexão lenta não derruba) e pode passar dos 300 MB do Instagram. */
export const FILE_LIMITS = { maxBytes: 1024 * 1024 * 1024, partBytes: 4 * 1024 * 1024 };

/** Resultado da volta do Google: no link vai só o código, nunca texto vindo de fora. */
export const RETURN_MESSAGES: Record<string, { tone: "ok" | "bad" | "warn"; text: string }> = {
  confirmar: { tone: "ok", text: "O Google autorizou. Falta confirmar se este é o canal certo." },
  cancelado: { tone: "warn", text: "Você cancelou no Google. Nada foi ligado." },
  estado: { tone: "bad", text: "Esta autorização venceu, já foi usada ou não começou neste navegador. Clique em Conectar com Google de novo." },
  permissao: { tone: "bad", text: "Faltou marcar a permissão de ver o canal na tela do Google. Conecte de novo e marque todas as caixas." },
  sem_canal: { tone: "bad", text: "Essa conta Google não tem canal do YouTube. Crie o canal no YouTube ou escolha outra conta." },
  sem_renovacao: { tone: "bad", text: "O Google não liberou o acesso contínuo. Remova o ContentHub em myaccount.google.com/permissions e conecte de novo." },
  bloqueado: { tone: "bad", text: "O administrador dessa conta Google (Workspace) não deixa ligar este aplicativo." },
  indisponivel: { tone: "warn", text: "A ligação com o YouTube ainda não está disponível nesta conta. Fale com o suporte do ContentHub." },
  config: { tone: "bad", text: "A ligação com o YouTube está com um problema do nosso lado. Nada foi ligado. Avise o suporte do ContentHub." },
  api: { tone: "bad", text: "O YouTube não deixou ler o canal por um problema do nosso lado. Nada foi ligado. Avise o suporte do ContentHub." },
  dono: { tone: "bad", text: "Só o dono da conta pode ligar um canal." },
  falhou: { tone: "bad", text: "O Google não respondeu como esperado. Tente conectar de novo." },
};
