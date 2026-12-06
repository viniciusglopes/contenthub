import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { clientState, deleteClient, saveClient, testClient } from "@/lib/google/client";
import { audit } from "@/lib/orgs";
import { clientIp } from "@/lib/session";

// CLIENTE OAUTH DO GOOGLE (liga os canais do YouTube). O segredo entra e nunca volta.
export const GET = route("admin", async () => json(await clientState()));

// { acao: "salvar", json } | { acao: "salvar", clientId, clientSecret } | { acao: "testar" } | { acao: "apagar" }
export const PUT = route("admin", async ({ body, session, req }) => {
  const b = await body();
  if (b.acao === "salvar") await saveClient(b);
  else if (b.acao === "testar") await testClient();
  else if (b.acao === "apagar") await deleteClient();
  else throw new FriendlyError("Ação desconhecida.", 400);
  if (b.acao !== "testar") await audit({ action: b.acao === "salvar" ? "integracoes.google_cliente_salvo" : "integracoes.google_cliente_apagado", actor: session!.user, ip: clientIp(req) });
  return json(await clientState());
});
