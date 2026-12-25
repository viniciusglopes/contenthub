import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { blockAuto } from "@/lib/google/auto";
import { cancelUpload, retryUpload } from "@/lib/google/uploads";
import { clientIp } from "@/lib/session";

// { acao: "continuar" } retoma de onde parou; { acao: "cancelar" } para antes do último pedaço;
// { acao: "barrar" } (ES-0369) impede a publicação agendada de um envio automático.
export const PUT = route("owner", async ({ org, params, body, session, req }) => {
  const { acao } = await body();
  if (acao === "barrar") return json(await blockAuto({ org, id: params.id, by: `ContentHub: ${session!.user?.name || session!.user?.email || "dono"}`, ip: clientIp(req), actor: session!.user }));
  if (acao === "continuar") return json(await retryUpload(org, params.id));
  if (acao === "cancelar") return json(await cancelUpload(org, params.id));
  throw new FriendlyError("Ação desconhecida.", 400);
});
