import type { Types } from "mongoose";
import { decrypt, encrypt, publicCredentials } from "@/lib/crypto";
import { FriendlyError, notFound, toFriendly } from "@/lib/errors";
import { assertProject } from "@/lib/orgs";
import { toObjectId } from "@/lib/tenant";
import SocialAccount from "@/models/SocialAccount";
import {
  type FacebookIgOption,
  type IgTokenKind,
  InstagramApiError,
  InstagramClient,
  type FetchLike,
  type IgProfile,
  detectTokenKind,
  getDefaultFetch,
} from "./client";
import { type EstablishedToken, daysLeft, establishToken, isProfessionalAccount, planTokenAction, renewToken } from "./token";
import { ensureMock } from "./mock";

/* eslint-disable @typescript-eslint/no-explicit-any */

export { FriendlyError, toFriendly };
type Org = Types.ObjectId;

export function accountToken(account: any): string {
  const stored = account?.credentials?.accessToken;
  if (!stored) throw new FriendlyError("Essa conta ainda não tem token. Cole um token para conectar.", 400, "token");
  return decrypt(stored);
}

/** Tipo do token da conta. Documento antigo, sem o campo, é do login do Instagram. */
export function tokenKindOf(account: any): IgTokenKind {
  return account?.tokenKind === "facebook_login" ? "facebook_login" : "instagram_login";
}

/** Cliente certo para a conta (host graph.instagram.com ou graph.facebook.com). */
export function instagramClientFor(account: any, fetchImpl: FetchLike = getDefaultFetch()): InstagramClient {
  return new InstagramClient(accountToken(account), fetchImpl, undefined, {
    kind: tokenKindOf(account),
    igUserId: account?.accountId || "",
    pageId: account?.igPageId || "",
  });
}

/** O que a tela recebe de uma conta: nunca o token. */
export function publicAccount(account: any) {
  const a = typeof account.toObject === "function" ? account.toObject() : account;
  const { values, filled } = publicCredentials(a.credentials);
  return {
    _id: String(a._id),
    project: a.project,
    platform: a.platform,
    accountName: a.accountName,
    accountId: a.accountId,
    credentials: values,
    credentialsFilled: filled,
    active: a.active,
    lastSync: a.lastSync,
    lastSyncError: a.lastSyncError || "",
    lastSyncStats: a.lastSyncStats || null,
    mediaHistorySince: a.mediaHistorySince ?? null,
    historyFetchedAt: a.historyFetchedAt ?? null,
    historyNote: a.historyNote || "",
    tokenExpiresAt: a.tokenExpiresAt,
    tokenExpiryEstimated: Boolean(a.tokenExpiryEstimated),
    tokenDaysLeft: daysLeft(a.tokenExpiresAt),
    tokenAction: a.platform === "instagram" && filled.accessToken ? planTokenAction({
      obtainedAt: a.tokenObtainedAt,
      expiresAt: a.tokenExpiresAt,
      expiryEstimated: a.tokenExpiryEstimated,
      kind: tokenKindOf(a),
    }) : null,
    tokenKind: tokenKindOf(a),
    igPageName: a.igPageName || "",
    connected: a.platform === "instagram" && Boolean(filled.accessToken && a.username),
    username: a.username || "",
    accountType: a.accountType || "",
    followersCount: a.followersCount ?? null,
    profilePictureUrl: a.profilePictureUrl || "",
  };
}

function cleanToken(raw: string): string {
  return String(raw || "").replace(/\s+/g, "").replace(/^Bearer/i, "");
}

/**
 * Grava a conexão já validada (perfil + token). Serve ao "colar token" e ao login pelo
 * Instagram (OAuth). O projeto TEM de ser da organização; a conta também.
 */
export type SavedToken = Omit<EstablishedToken, "expiresAt" | "exchanged"> & { expiresAt: Date | null; exchanged?: boolean };

export async function saveConnection(
  org: Org,
  input: { project: string; accountId?: string },
  me: IgProfile,
  established: SavedToken,
  link: { tokenKind?: IgTokenKind; igPageId?: string; igPageName?: string } = {}
) {
  const projectId = toObjectId(input.project);
  if (!projectId) throw new FriendlyError("Escolha o projeto dessa conta.", 400, "project");
  await assertProject(org, projectId);
  if (!me.userId || !me.username)
    throw new FriendlyError("O Instagram não devolveu os dados da conta. Gere um token novo e tente de novo.", 400, "token");
  if (!isProfessionalAccount(me.accountType)) throw new InstagramApiError("conta_nao_profissional");

  const fields = {
    project: projectId,
    platform: "instagram",
    accountName: `@${me.username}`,
    accountId: me.userId,
    username: me.username,
    accountType: me.accountType || "",
    followersCount: me.followersCount ?? null,
    mediaCount: me.mediaCount ?? null,
    profilePictureUrl: me.profilePictureUrl || "",
    "credentials.accessToken": encrypt(established.token),
    tokenObtainedAt: established.obtainedAt,
    tokenExpiresAt: established.expiresAt,
    tokenExpiryEstimated: established.expiryEstimated,
    tokenKind: link.tokenKind ?? "instagram_login",
    igPageId: link.igPageId ?? "",
    igPageName: link.igPageName ?? "",
    lastSyncError: "",
    active: true,
  };

  // Mesma conta do Instagram no mesmo projeto: atualiza em vez de duplicar.
  let existing: any = null;
  if (input.accountId) {
    const id = toObjectId(input.accountId);
    existing = id ? await SocialAccount.findOne({ _id: id, organization: org }) : null;
    if (!existing) throw notFound("Conta");
  } else {
    existing = await SocialAccount.findOne({ organization: org, project: projectId, platform: "instagram", accountId: me.userId });
  }
  return existing
    ? SocialAccount.findOneAndUpdate({ _id: existing._id, organization: org }, { $set: fields }, { returnDocument: "after" })
    : SocialAccount.create({ ...fields, organization: org, credentials: { accessToken: fields["credentials.accessToken"] } });
}

export interface ConnectInput {
  project: string;
  token: string;
  accountId?: string;
  /** login unificado: qual conta do Instagram (entre as que o token enxerga) vai para o projeto */
  igUserId?: string;
}

export type ConnectOutcome = { account: any; choose?: undefined } | { account?: undefined; choose: FacebookIgOption[] };

/**
 * Cola o token e conecta. Token EAA (login unificado) lista as contas do Instagram das Páginas
 * atribuídas ao token; com mais de uma e sem escolha, devolve `choose` para a tela perguntar.
 */
export async function connectInstagramFlow(org: Org, input: ConnectInput, opts: { fetchImpl?: FetchLike; now?: number } = {}): Promise<ConnectOutcome> {
  ensureMock();
  const fetchImpl = opts.fetchImpl ?? getDefaultFetch();
  const token = cleanToken(input.token);
  const projectId = toObjectId(input.project);
  if (!projectId) throw new FriendlyError("Escolha o projeto dessa conta.", 400, "project");
  await assertProject(org, projectId);
  if (token.length < 20)
    throw new FriendlyError("Cole o token inteiro (ele é longo, costuma começar com IG ou EAA).", 400, "token");
  if (detectTokenKind(token) === "facebook_login") return connectFacebookLogin(org, { ...input, token }, fetchImpl, opts.now ?? Date.now());
  return { account: await connectInstagramLogin(org, { ...input, token }, fetchImpl, opts.now) };
}

async function connectFacebookLogin(org: Org, input: ConnectInput, fetchImpl: FetchLike, now: number): Promise<ConnectOutcome> {
  const base = new InstagramClient(input.token, fetchImpl, undefined, { kind: "facebook_login" });
  const options = await base.listFacebookIgAccounts();
  if (options.length === 0)
    throw new FriendlyError(
      "Esse token não enxerga nenhuma conta do Instagram. No Portfólio Empresarial, atribua ao usuário do sistema a Página do Facebook ligada ao Instagram (e a conta do Instagram), depois gere o token de novo.",
      400,
      "token"
    );
  let chosen: FacebookIgOption | undefined;
  if (input.igUserId) {
    chosen = options.find((o) => o.igUserId === String(input.igUserId));
    if (!chosen) throw new FriendlyError("Essa conta do Instagram não aparece para esse token.", 400, "igUserId");
  } else if (options.length === 1) chosen = options[0];
  else return { choose: options };

  const client = new InstagramClient(input.token, fetchImpl, undefined, { kind: "facebook_login", igUserId: chosen.igUserId, pageId: chosen.pageId });
  const me = await client.getIgUser(chosen.igUserId);
  const expiry = await client.debugTokenExpiry();
  const account = await saveConnection(
    org,
    input,
    { ...me, username: me.username || chosen.username },
    { token: input.token, obtainedAt: new Date(now), expiresAt: expiry?.expiresAt ?? null, expiryEstimated: false },
    { tokenKind: "facebook_login", igPageId: chosen.pageId, igPageName: chosen.pageName }
  );
  return { account };
}

/** Cola o token e conecta. Mantido para quem espera sempre uma conta (sem etapa de escolha). */
export async function connectInstagram(org: Org, input: ConnectInput, opts: { fetchImpl?: FetchLike; now?: number } = {}) {
  const r = await connectInstagramFlow(org, input, opts);
  if (r.choose) throw new FriendlyError("Esse token enxerga mais de uma conta do Instagram. Escolha qual vai para este projeto.", 409, "igUserId");
  return r.account;
}

/** Login do Instagram: valida em /me -> guarda criptografado com validade. */
async function connectInstagramLogin(org: Org, input: ConnectInput, fetchImpl: FetchLike, now?: number) {
  const token = input.token;

  const me = await new InstagramClient(token, fetchImpl).getMe();
  if (!me.userId || !me.username)
    throw new FriendlyError("O Instagram não devolveu os dados da conta. Gere um token novo e tente de novo.", 400, "token");
  if (!isProfessionalAccount(me.accountType)) throw new InstagramApiError("conta_nao_profissional");
  const established = await establishToken(token, { appSecret: process.env.IG_APP_SECRET, fetchImpl, now });
  return saveConnection(org, input, me, established, { tokenKind: "instagram_login" });
}

async function ownAccount(org: Org, accountId: string): Promise<any> {
  const id = toObjectId(accountId);
  const account = id ? await SocialAccount.findOne({ _id: id, organization: org }) : null;
  if (!account) throw notFound("Conta");
  return account;
}

export async function testInstagram(org: Org, accountId: string, opts: { fetchImpl?: FetchLike } = {}) {
  ensureMock();
  const account = await ownAccount(org, accountId);
  const me = await instagramClientFor(account, opts.fetchImpl ?? getDefaultFetch()).getMe();
  account.username = me.username || account.username;
  account.accountName = me.username ? `@${me.username}` : account.accountName;
  account.accountType = me.accountType || account.accountType;
  if (me.followersCount != null) account.followersCount = me.followersCount;
  if (me.profilePictureUrl) account.profilePictureUrl = me.profilePictureUrl;
  await account.save();
  return account;
}

/** Renova agora. Devolve aviso amigável quando a Meta ainda não deixa (menos de 24h). */
export async function renewInstagram(
  org: Org,
  accountId: string,
  opts: { fetchImpl?: FetchLike; now?: number } = {}
) {
  ensureMock();
  const account = await ownAccount(org, accountId);
  // Login unificado: o token do usuário do sistema não se renova por aqui (não expira, ou é gerar outro).
  if (tokenKindOf(account) === "facebook_login") return account;
  const now = opts.now ?? Date.now();
  const age = account.tokenObtainedAt ? now - new Date(account.tokenObtainedAt).getTime() : Infinity;
  if (age < 86_400_000)
    throw new FriendlyError(
      "A Meta só deixa renovar um token com mais de 24 horas. O sistema renova sozinho na próxima sincronização depois disso.",
      409
    );
  const renewed = await renewToken(accountToken(account), { fetchImpl: opts.fetchImpl, now });
  account.set("credentials.accessToken", encrypt(renewed.token));
  account.tokenObtainedAt = renewed.obtainedAt;
  account.tokenExpiresAt = renewed.expiresAt;
  account.tokenExpiryEstimated = false;
  await account.save();
  return account;
}
