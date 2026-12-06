/* eslint-disable @typescript-eslint/no-explicit-any */
import { decrypt, encrypt } from "@/lib/crypto";
import { FriendlyError } from "@/lib/errors";
import Organization from "@/models/Organization";
import { HouseCredential } from "@/models/Platform";
import { YtConnection } from "@/models/YtConnection";
import { type Client, GoogleError, exchangeCode } from "./api";
import { CALLBACK_PATH } from "./spec";

// CLIENTE OAUTH DO GOOGLE (um só, da plataforma). Só o administrador cadastra; o segredo fica
// criptografado como as outras chaves da casa e nunca volta para a tela.

const SERVICE = "google_oauth";

export function redirectUri(): string {
  const base = (process.env.APP_URL || "").replace(/\/+$/, "");
  return base ? base + CALLBACK_PATH : "";
}

export const UNAVAILABLE = "A ligação com o YouTube ainda não está disponível nesta conta. Fale com o suporte do ContentHub.";
/** Interruptor por conta (Clientes › cliente), desligado por padrão. */
export const connectEnabled = async (org: unknown) => Boolean(await Organization.exists({ _id: org as any, active: true, youtubeConnectEnabled: true }));
export async function assertConnectEnabled(org: unknown): Promise<void> {
  if (!(await connectEnabled(org))) throw new FriendlyError(UNAVAILABLE, 403, "indisponivel");
}

export async function googleClient(): Promise<Client | null> {
  const doc: any = await HouseCredential.findOne({ service: SERVICE, active: true }).lean();
  const c = doc?.credentials;
  return c?.clientId && c?.clientSecret ? { clientId: String(c.clientId), clientSecret: decrypt(String(c.clientSecret)) } : null;
}
export async function requireClient(): Promise<Client> {
  const c = await googleClient();
  if (!c || !redirectUri()) throw new FriendlyError(UNAVAILABLE, 409, "config");
  return c;
}

export async function clientState() {
  const doc: any = await HouseCredential.findOne({ service: SERVICE }).lean();
  return {
    redirectUri: redirectUri(), hasClient: Boolean(doc?.credentials?.clientId && doc?.credentials?.clientSecret),
    clientId: String(doc?.credentials?.clientId || ""), lastTest: doc?.lastTest?.at ? doc.lastTest : null,
    connections: await YtConnection.countDocuments({}).setOptions({ crossOrg: true }),
  };
}

const ID_RE = /^\d{6,20}-[a-z0-9]{10,60}\.apps\.googleusercontent\.com$/;

/** Aceita o JSON baixado do Google Cloud ou o par ID + segredo. */
export function parseClient(b: Record<string, any>): Client {
  let clientId = String(b.clientId || "").trim();
  let clientSecret = String(b.clientSecret || "").trim();
  const raw = typeof b.json === "string" ? b.json.trim() : "";
  if (raw) {
    let d: any;
    try {
      d = JSON.parse(raw.slice(0, 20_000));
    } catch {
      throw new FriendlyError("Isso não é o JSON do Google. Abra o arquivo baixado, copie tudo e cole aqui.", 400, "json");
    }
    if (d?.type === "service_account") throw new FriendlyError("Este arquivo é de conta de serviço. Baixe o do ID do cliente OAuth, tipo Aplicativo da Web.", 400, "json");
    if (d?.installed) throw new FriendlyError("Este cliente é do tipo computador. Crie um ID do cliente OAuth do tipo Aplicativo da Web.", 400, "json");
    if (!d?.web?.client_id || !d.web.client_secret) throw new FriendlyError("O JSON não tem o ID e o segredo do cliente. O Google só mostra o segredo na criação: gere um segredo novo e baixe de novo.", 400, "json");
    const uris: unknown[] = Array.isArray(d.web.redirect_uris) ? d.web.redirect_uris : [];
    if (!uris.includes(redirectUri())) throw new FriendlyError(`Falta a URI de redirecionamento neste cliente. No Google, acrescente ${redirectUri()} e baixe o JSON de novo.`, 400, "json");
    clientId = String(d.web.client_id).trim();
    clientSecret = String(d.web.client_secret).trim();
  }
  if (!ID_RE.test(clientId)) throw new FriendlyError("O ID do cliente parece errado. Ele termina em .apps.googleusercontent.com.", 400, raw ? "json" : "clientId");
  if (!/^[\w-]{16,100}$/.test(clientSecret)) throw new FriendlyError("O segredo do cliente parece incompleto. Copie de novo, inteiro e sem espaços.", 400, raw ? "json" : "clientSecret");
  return { clientId, clientSecret };
}

/** Pergunta ao Google com um código falso: "código inválido" quer dizer que ID, segredo e URI estão certos. */
async function probe(c: Client): Promise<{ ok: boolean; message: string }> {
  try {
    await exchangeCode(c, "teste-de-configuracao", "v".repeat(43), redirectUri());
  } catch (e) {
    if (!(e instanceof GoogleError)) throw e;
    if (e.reason === "invalid_grant") return { ok: true, message: "O Google reconheceu o cliente, o segredo e a URI de retorno." };
    if (e.reason === "redirect_uri_mismatch") throw new FriendlyError(`O Google não achou a URI de retorno neste cliente. Acrescente ${redirectUri()} e espere alguns minutos.`, 400, "json");
    if (/invalid_client|unauthorized_client|deleted_client/.test(e.reason)) throw new FriendlyError("O Google recusou este ID ou segredo. Se acabou de criar, espere 5 minutos e salve de novo.", 400, "json");
  }
  return { ok: false, message: "Salvo, mas o Google não confirmou o cadastro agora. Clique em Testar daqui a pouco." };
}

export async function saveClient(b: Record<string, any>) {
  if (!redirectUri()) throw new FriendlyError("Falta o endereço do sistema (APP_URL) no servidor.", 409);
  const c = parseClient(b);
  const cur = await googleClient();
  if (cur && cur.clientId !== c.clientId) await assertFree("trocar o cliente");
  const test = await probe(c);
  await HouseCredential.updateOne(
    { service: SERVICE },
    { $set: { "credentials.clientId": c.clientId, "credentials.clientSecret": encrypt(c.clientSecret), active: true, purposes: [], lastTest: { at: new Date(), ...test } }, $setOnInsert: { service: SERVICE } },
    { upsert: true }
  );
}
export async function testClient() {
  const test = await probe(await requireClient()).catch((e) => {
    if (e instanceof FriendlyError) return { ok: false, message: e.message };
    throw e;
  });
  await HouseCredential.updateOne({ service: SERVICE }, { $set: { lastTest: { at: new Date(), ...test } } });
}
/** Erro de cadastro visto quando um cliente tentou conectar: aparece para o administrador, não para o cliente. */
export async function noteProblem(message: string) {
  await HouseCredential.updateOne({ service: SERVICE }, { $set: { lastTest: { at: new Date(), ok: false, message } } });
}
export async function deleteClient() {
  await assertFree("apagar o cliente");
  await HouseCredential.deleteOne({ service: SERVICE });
}
/** Token do Google só vale com o cliente que o criou: sem ele não dá nem para revogar. */
async function assertFree(what: string) {
  const n = await YtConnection.countDocuments({}).setOptions({ crossOrg: true });
  if (n) throw new FriendlyError(`Há ${n} ${n === 1 ? "canal ligado" : "canais ligados"} com o cliente atual. Desconecte antes de ${what}.`, 409, "json");
}
