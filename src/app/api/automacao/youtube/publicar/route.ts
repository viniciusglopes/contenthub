import { json, route } from "@/lib/api";
import { createAutoUpload } from "@/lib/google/auto";
import { clientIp } from "@/lib/session";

// AUTOMAÇÃO (ES-0369), só com CONTENTHUB_BOT_TOKEN: cria o cartão e o envio AGENDADO (privado + publishAt,
// sintético, não infantil). { project, ref, kind, asset, title, description, tags, publishAt? | date+time? | after+n? }
// Mesma ref de novo = devolve o envio que já existe (200), nunca dois.
export const POST = route("bot", async ({ req, body }) => {
  const r = await createAutoUpload(await body(), clientIp(req));
  return json(r, r.created ? 201 : 200);
});
