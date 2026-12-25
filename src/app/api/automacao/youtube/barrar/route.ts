import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { blockAuto } from "@/lib/google/auto";
import { clientIp } from "@/lib/session";

// AUTOMAÇÃO (ES-0369), só com CONTENTHUB_BOT_TOKEN: o Vinicius respondeu "barrar <código>" no Telegram.
// { code, por } => { block: barrado | manual | conferir, message, upload }
export const POST = route("bot", async ({ req, body }) => {
  const b = await body();
  if (!b.code || !/^[a-z0-9]{6}$/i.test(String(b.code))) throw new FriendlyError("Código inválido.", 400, "code");
  return json(await blockAuto({ code: b.code, by: `Telegram: ${String(b.por || "Vinicius").slice(0, 60)}`, ip: clientIp(req) }));
});
