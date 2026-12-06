import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { audit } from "@/lib/orgs";
import { allows } from "@/lib/studio/areas";
import { toCred } from "@/lib/studio/chain";
import { previewCoverage, regeneratePreviews } from "@/lib/studio/vozes-server";
import { CLOUD_LOCALES, PROVIDERS } from "@/lib/studio/vozes";
import { HouseCredential } from "@/models/Platform";

/* eslint-disable @typescript-eslint/no-explicit-any */

// PRÉVIAS DAS VOZES (plataforma): quantas existem e (re)gerar com a chave da casa do provedor.
export const GET = route("admin", async () => {
  const c = previewCoverage();
  return json({ total: c.total, ready: c.ready, missing: c.missing });
});

// { provider: "azure" | "google", force?: boolean, locale?: "pt-BR" | "es-MX" | "es-US" | "es-ES", ids?: string[] }
export const POST = route("admin", async ({ body, session, req }) => {
  const b = await body();
  const provider = b.provider === "google" ? "google" : b.provider === "azure" ? "azure" : null;
  if (!provider) throw new FriendlyError("Escolha o provedor (azure ou google).", 400, "provider");
  const house: any = await HouseCredential.findOne({ service: PROVIDERS[provider].service, active: true }).lean();
  const cred = house ? toCred(house, "voz", true) : null;
  if (!cred) throw new FriendlyError(`Cadastre a chave da casa do ${PROVIDERS[provider].label} (Hub de IA › Chaves de IA, parte Plataforma) antes de gerar as prévias.`, 400, "chave");
  if (!allows(cred.areas, ["sem_rede"])) throw new FriendlyError(`A chave da casa do ${PROVIDERS[provider].label} não está liberada para conteúdo sem rede definida, que é o caso das prévias. Libere em Hub de IA › Chaves de IA.`, 400, "chave");
  const locale = (CLOUD_LOCALES as readonly string[]).includes(b.locale) ? b.locale : undefined;
  const ids = Array.isArray(b.ids) ? b.ids.map(String).slice(0, 200) : undefined;
  const r = await regeneratePreviews(provider, cred, { force: b.force === true, locale, ids });
  await audit({ action: "estudio.vozes_previas", actor: session!.user, ip: req.headers.get("x-forwarded-for") || "", meta: { provider, made: r.made, chars: r.chars, failed: r.failed.length } });
  return json({ ...r, ...previewCoverage() });
});
