/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { decrypt, encrypt, isEncrypted } from "@/lib/crypto";
import Project from "@/models/Project";
import SocialAccount from "@/models/SocialAccount";
import { InstagramMedia } from "@/models/InstagramMedia";
import {
  connectInstagram,
  connectInstagramFlow,
  instagramClientFor,
  publicAccount,
  renewInstagram,
  testInstagram,
  tokenKindOf,
} from "@/lib/instagram/accounts";
import { type FetchLike, InstagramApiError, InstagramClient, detectTokenKind } from "@/lib/instagram/client";
import { MOCK_USER_ID, mockFetch } from "@/lib/instagram/mock";
import { publishPost } from "@/lib/instagram/publish";
import { syncAccount } from "@/lib/instagram/sync";
import { planTokenAction } from "@/lib/instagram/token";
import { POST as connectPOST } from "@/app/api/instagram/connect/route";
import { call, cookieFor, makeOrg, makeUser, setTestEnv } from "./helpers";

// Login unificado (token EAA de usuário do sistema, host graph.facebook.com) convivendo com o
// login do Instagram (token IGAA, host graph.instagram.com). Meta simulada, banco em memória.
const NOW = Date.parse("2026-11-29T15:00:00Z");
const SECOND_IG = "17841400000000222";
const TOKEN_MANY = "EAAGteste-usuario-do-sistema-varias-0000000000";
const TOKEN_ONE = "EAAGteste-usuario-do-sistema-uma-conta-000000";

let mongo: MongoMemoryServer;
let org: mongoose.Types.ObjectId;
let projectId: string;
let project2: string;
let owner: any;

/** Meta simulada que anota cada chamada (só host e caminho: nunca o token). */
function spy(base: FetchLike = mockFetch(() => NOW)) {
  const calls: { host: string; path: string; method: string }[] = [];
  const f: FetchLike = async (url, init) => {
    const u = new URL(url);
    calls.push({ host: u.hostname, path: u.pathname, method: init?.method || "GET" });
    return base(url, init);
  };
  return { f, calls };
}

beforeAll(async () => {
  setTestEnv();
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri("unificado"));
  const o = await makeOrg("Org unificado", "org-unificado");
  org = o._id;
  owner = await makeUser(org, "owner", "dona@unificado.test");
  projectId = String((await Project.create({ organization: org, name: "Um", slug: "um" }))._id);
  project2 = String((await Project.create({ organization: org, name: "Dois", slug: "dois" }))._id);
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

describe("tipo do token", () => {
  it("EAA é login unificado; IG e o resto, login do Instagram", () => {
    expect(detectTokenKind("EAAGabc")).toBe("facebook_login");
    expect(detectTokenKind("  EAAB123")).toBe("facebook_login");
    expect(detectTokenKind("IGAAabc")).toBe("instagram_login");
    expect(detectTokenKind("qualquer")).toBe("instagram_login");
  });

  it("renovação: token do sistema sem validade não expira; com validade, só ok ou vencido", () => {
    expect(planTokenAction({ kind: "facebook_login" }, NOW)).toBe("nao_expira");
    expect(planTokenAction({ kind: "facebook_login", expiresAt: new Date(NOW + 3 * 86_400_000), expiryEstimated: true }, NOW)).toBe("ok");
    expect(planTokenAction({ kind: "facebook_login", expiresAt: new Date(NOW - 1) }, NOW)).toBe("vencido");
    // o caminho antigo continua igual
    expect(planTokenAction({ expiresAt: new Date(NOW + 3 * 86_400_000), obtainedAt: new Date(NOW - 2 * 86_400_000) }, NOW)).toBe("renovar");
    expect(planTokenAction({}, NOW)).toBe("sem_token");
  });
});

describe("conectar com token do login unificado", () => {
  it("token inválido: erro em português apontando o Portfólio Empresarial, nada gravado", async () => {
    const e = await connectInstagram(org, { project: projectId, token: "EAAG-token-invalido-000000000" }, { fetchImpl: mockFetch(() => NOW) }).catch((x) => x);
    expect(e).toBeInstanceOf(InstagramApiError);
    expect(e.kind).toBe("token_invalido");
    expect(e.friendly).toMatch(/Portfólio Empresarial/);
    expect(await SocialAccount.countDocuments({ organization: org })).toBe(0);
  });

  it("sem permissão: lista as permissões do caminho novo", async () => {
    const denied: FetchLike = async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 10, message: "Application does not have permission" } }) });
    const e = await connectInstagram(org, { project: projectId, token: TOKEN_ONE }, { fetchImpl: denied }).catch((x) => x);
    expect(e.kind).toBe("permissao");
    expect(e.friendly).toMatch(/instagram_basic/);
    expect(e.friendly).toMatch(/business_management/);
  });

  it("token sem nenhuma conta do Instagram: explica como atribuir a Página", async () => {
    await expect(connectInstagram(org, { project: projectId, token: "EAAG-sem-conta-000000000000000" }, { fetchImpl: mockFetch(() => NOW) })).rejects.toThrow(/atribua ao usuário do sistema/);
  });

  it("uma conta só: conecta direto, guarda criptografado, tudo em graph.facebook.com", async () => {
    const s = spy();
    const r = await connectInstagramFlow(org, { project: projectId, token: TOKEN_ONE }, { fetchImpl: s.f, now: NOW });
    expect(r.choose).toBeUndefined();
    const acc = r.account;
    expect(acc).toMatchObject({ tokenKind: "facebook_login", accountId: MOCK_USER_ID, username: "horademudarojogo", igPageId: "1000000000000001", igPageName: "Hora de Mudar o Jogo", tokenExpiresAt: null });
    expect(s.calls.every((c) => c.host === "graph.facebook.com")).toBe(true);
    expect(s.calls.map((c) => c.path)).toEqual(["/v25.0/me/accounts", `/v25.0/${MOCK_USER_ID}`, "/v25.0/debug_token"]);
    const raw = await SocialAccount.findOne({ _id: acc._id, organization: org }).lean<any>();
    expect(isEncrypted(raw.credentials.accessToken)).toBe(true);
    expect(decrypt(raw.credentials.accessToken)).toBe(TOKEN_ONE);
    const pub = publicAccount(acc);
    expect(pub).toMatchObject({ connected: true, tokenKind: "facebook_login", tokenAction: "nao_expira", tokenDaysLeft: null, igPageName: "Hora de Mudar o Jogo" });
    expect(JSON.stringify(pub)).not.toContain("EAAG");
    expect(JSON.stringify(pub)).not.toContain("enc:v1");
  });

  it("várias contas: pergunta qual; depois grava a escolhida; escolha de fora é recusada", async () => {
    const before = await SocialAccount.countDocuments({ organization: org });
    const r = await connectInstagramFlow(org, { project: project2, token: TOKEN_MANY }, { fetchImpl: mockFetch(() => NOW), now: NOW });
    expect(r.account).toBeUndefined();
    expect(r.choose!.map((c) => c.username)).toEqual(["horademudarojogo", "lojadaana"]);
    expect(JSON.stringify(r.choose)).not.toContain("EAAG");
    expect(await SocialAccount.countDocuments({ organization: org })).toBe(before);
    // quem espera sempre uma conta recebe aviso, não conta errada
    await expect(connectInstagram(org, { project: project2, token: TOKEN_MANY }, { fetchImpl: mockFetch(() => NOW) })).rejects.toMatchObject({ status: 409, field: "igUserId" });
    await expect(connectInstagram(org, { project: project2, token: TOKEN_MANY, igUserId: "999" }, { fetchImpl: mockFetch(() => NOW) })).rejects.toThrow(/não aparece para esse token/);

    const acc = await connectInstagram(org, { project: project2, token: TOKEN_MANY, igUserId: SECOND_IG }, { fetchImpl: mockFetch(() => NOW), now: NOW });
    expect(acc).toMatchObject({ tokenKind: "facebook_login", accountId: SECOND_IG, username: "lojadaana", igPageId: "1000000000000002" });
  });

  it("token do sistema com validade (60 dias): a validade da Meta é guardada", async () => {
    const exp = Math.floor((NOW + 60 * 86_400_000) / 1000);
    const base = mockFetch(() => NOW);
    const f: FetchLike = async (url, init) =>
      new URL(url).pathname.endsWith("/debug_token") ? { ok: true, status: 200, json: async () => ({ data: { is_valid: true, expires_at: exp } }) } : base(url, init);
    const acc = await connectInstagram(org, { project: project2, token: TOKEN_MANY, igUserId: SECOND_IG }, { fetchImpl: f, now: NOW });
    expect(new Date(acc.tokenExpiresAt).getTime()).toBe(exp * 1000);
    expect(publicAccount(acc).tokenAction).toBe("ok");
  });

  it("rota: devolve a lista para escolher (200) e depois a conta (201), sem token na resposta", async () => {
    const { setFetchOverride } = await import("@/lib/instagram/client");
    setFetchOverride(mockFetch(() => Date.now()));
    try {
      const cookie = cookieFor(owner);
      const a = await call(connectPOST, { method: "POST", path: "/api/instagram/connect", cookie, body: { project: project2, token: TOKEN_MANY } });
      expect(a.status).toBe(200);
      expect(a.data.choose).toHaveLength(2);
      expect(a.text).not.toContain("EAAG");
      const b = await call(connectPOST, { method: "POST", path: "/api/instagram/connect", cookie, body: { project: project2, token: TOKEN_MANY, igUserId: SECOND_IG } });
      expect(b.status).toBe(201);
      expect(b.data).toMatchObject({ tokenKind: "facebook_login", username: "lojadaana", tokenAction: "nao_expira" });
      expect(b.text).not.toContain("EAAG");
    } finally {
      setFetchOverride(null);
    }
  });
});

describe("conta do login unificado no dia a dia", () => {
  async function fbAccount() {
    return SocialAccount.findOne({ organization: org, project: projectId, tokenKind: "facebook_login" });
  }

  it("sincroniza perfil, alcance e posts pelo graph.facebook.com, sem tentar renovar", async () => {
    const acc: any = await fbAccount();
    const s = spy();
    const r = await syncAccount(org, String(acc._id), { fetchImpl: s.f, now: NOW });
    expect(r).toMatchObject({ ok: true, tokenRenewed: false, username: "horademudarojogo" });
    expect(r.media).toBeGreaterThan(0);
    expect(s.calls.length).toBeGreaterThan(0);
    expect(s.calls.every((c) => c.host === "graph.facebook.com")).toBe(true);
    expect(s.calls.some((c) => c.path.includes("refresh_access_token"))).toBe(false);
    expect(s.calls.some((c) => c.path === "/v25.0/me")).toBe(false); // /me no Facebook é o usuário do sistema
    expect(s.calls.some((c) => c.path === `/v25.0/${MOCK_USER_ID}/insights`)).toBe(true);
    expect(await InstagramMedia.countDocuments({ organization: org, account: acc._id })).toBe(r.media);
    const after: any = await SocialAccount.findOne({ _id: acc._id, organization: org }).lean();
    expect(after.tokenKind).toBe("facebook_login");
    expect(after.tokenExpiresAt).toBeNull();
  });

  it("renovar: não chama a Meta e não quebra (token não expira)", async () => {
    const acc: any = await fbAccount();
    const s = spy();
    const r = await renewInstagram(org, String(acc._id), { fetchImpl: s.f, now: NOW });
    expect(s.calls).toHaveLength(0);
    expect(publicAccount(r).tokenAction).toBe("nao_expira");
    expect(decrypt((await SocialAccount.findOne({ _id: acc._id, organization: org }).lean<any>()).credentials.accessToken)).toBe(TOKEN_ONE);
  });

  it("testar conexão lê o perfil pelo id da conta", async () => {
    const acc: any = await fbAccount();
    const s = spy();
    await testInstagram(org, String(acc._id), { fetchImpl: s.f });
    expect(s.calls).toEqual([{ host: "graph.facebook.com", path: `/v25.0/${MOCK_USER_ID}`, method: "GET" }]);
  });

  it("publica (container -> media_publish) no host do Facebook, com a chave ligada", async () => {
    const acc: any = await fbAccount();
    const s = spy();
    const client = instagramClientFor(acc, s.f);
    const r = await publishPost(
      { format: "post", platforms: ["instagram"], status: "approved", mediaUrls: ["https://exemplo.test/foto.jpg"], caption: "Oi" },
      { client, igUserId: acc.accountId, enabled: true, sleep: async () => {} }
    );
    expect(r).toMatchObject({ kind: "IMAGE", mediaId: "17900000000009999" });
    expect(s.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `GET /v25.0/${MOCK_USER_ID}/content_publishing_limit`,
      `POST /v25.0/${MOCK_USER_ID}/media`,
      expect.stringMatching(/^GET \/v25\.0\/\d+$/),
      `POST /v25.0/${MOCK_USER_ID}/media_publish`,
    ]);
    expect(s.calls.every((c) => c.host === "graph.facebook.com")).toBe(true);
    // a trava continua: sem IG_PUBLISH_ENABLED nada sai
    delete process.env.IG_PUBLISH_ENABLED;
    await expect(publishPost({ format: "post", platforms: ["instagram"], status: "approved", mediaUrls: ["https://exemplo.test/foto.jpg"] }, { client, igUserId: acc.accountId })).rejects.toThrow(/desligada/);
  });

  it("comentários: resposta vai para /{comentário}/replies no host do Facebook", async () => {
    const acc: any = await fbAccount();
    const s = spy();
    await instagramClientFor(acc, s.f).replyToComment("17900000000000555", "Obrigada!");
    expect(s.calls).toEqual([{ host: "graph.facebook.com", path: "/v25.0/17900000000000555/replies", method: "POST" }]);
  });

  it("direct usa o token da Página; webhook pede o painel da Meta (sem escrita daqui)", async () => {
    const acc: any = await fbAccount();
    const seen: { path: string; token: string }[] = [];
    const f: FetchLike = async (url, init) => {
      const u = new URL(url);
      const p = init?.body ? new URLSearchParams(init.body) : u.searchParams;
      seen.push({ path: u.pathname, token: p.get("access_token") || "" });
      if (u.pathname.endsWith("/1000000000000001")) return { ok: true, status: 200, json: async () => ({ access_token: "token-da-pagina", id: "1000000000000001" }) };
      return { ok: true, status: 200, json: async () => ({ recipient_id: "1", message_id: "m1" }) };
    };
    const c = instagramClientFor(acc, f);
    await c.sendMessage(acc.accountId, { id: "1" }, { text: "oi" });
    expect(seen.map((x) => x.path)).toEqual(["/v25.0/1000000000000001", "/v25.0/me/messages"]);
    expect(seen[1].token).toBe("token-da-pagina");
    await expect(c.subscribeApp(["comments"])).rejects.toBeInstanceOf(InstagramApiError);
  });
});

describe("contas antigas (login do Instagram) seguem iguais", () => {
  it("documento sem tokenKind vale instagram_login e usa graph.instagram.com", async () => {
    const { insertedId } = await SocialAccount.collection.insertOne({
      organization: org, project: new mongoose.Types.ObjectId(projectId), platform: "instagram", accountName: "@antiga", accountId: "17841400000000777",
      username: "antiga", credentials: { accessToken: encrypt("IGAA-token-antigo-000000000") }, active: true,
      tokenObtainedAt: new Date(NOW - 10 * 86_400_000), tokenExpiresAt: new Date(NOW + 50 * 86_400_000), tokenExpiryEstimated: false,
    } as any);
    const lean = await SocialAccount.findOne({ _id: insertedId, organization: org }).lean<any>();
    expect(lean.tokenKind).toBeUndefined(); // nada foi migrado no banco
    expect(tokenKindOf(lean)).toBe("instagram_login");
    expect(publicAccount(lean)).toMatchObject({ tokenKind: "instagram_login", tokenAction: "ok" });
    const client = instagramClientFor(lean);
    expect(client.kind).toBe("instagram_login");
    expect(client.host).toBe("https://graph.instagram.com");
    const s = spy();
    await instagramClientFor(lean, s.f).getMe();
    expect(s.calls).toEqual([{ host: "graph.instagram.com", path: "/v25.0/me", method: "GET" }]);
  });

  it("token IG colado continua no caminho antigo", async () => {
    const s = spy();
    const acc = await connectInstagram(org, { project: projectId, token: "IGAA-conta-outraconta-000000" }, { fetchImpl: s.f, now: NOW });
    expect(acc.tokenKind).toBe("instagram_login");
    expect(s.calls.every((c) => c.host === "graph.instagram.com")).toBe(true);
    expect(new InstagramClient("x").host).toBe("https://graph.instagram.com");
  });
});
