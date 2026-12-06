import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { cancelUpload, retryUpload } from "@/lib/google/uploads";

// { acao: "continuar" } retoma de onde parou; { acao: "cancelar" } para antes do último pedaço.
export const PUT = route("owner", async ({ org, params, body }) => {
  const { acao } = await body();
  if (acao === "continuar") return json(await retryUpload(org, params.id));
  if (acao === "cancelar") return json(await cancelUpload(org, params.id));
  throw new FriendlyError("Ação desconhecida.", 400);
});
