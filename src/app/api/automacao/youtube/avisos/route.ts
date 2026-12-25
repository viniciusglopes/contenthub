import { json, route } from "@/lib/api";
import { markNotice, pendingNotices } from "@/lib/google/auto";

// AUTOMAÇÃO (ES-0369), só com CONTENTHUB_BOT_TOKEN. O ContentHub NÃO fala com o Telegram: o Billy busca aqui
// as prévias (publishAt - previewHours já chegou) e os problemas, manda no chat de cada política e confirma.
// GET  => { previews: [{ id, code, chatId, publishAt, text }], problems: [{ id, code, chatId, text }] }
// POST { id, tipo: "previa" | "problema" }  => marca como mandado (não repete)
export const GET = route("bot", async () => json(await pendingNotices()));
export const POST = route("bot", async ({ body }) => {
  const b = await body();
  return json(await markNotice(b.id, b.tipo));
});
