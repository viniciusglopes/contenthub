import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { receiveAutoPart } from "@/lib/google/auto";
import { FILE_LIMITS } from "@/lib/google/spec";

// AUTOMAÇÃO (ES-0369), só com CONTENTHUB_BOT_TOKEN: vídeo em pedaços de até 4 MB para o projeto pedido.
// ?project=<id>&envio=<32 hex>&de=<byte>&total=<bytes>&name=  =>  { done:false, next } | { done:true, asset }
// Só funciona com a publicação automática ligada no projeto (as três chaves).
export const POST = route("bot", async ({ req }) => {
  if (Number(req.headers.get("content-length")) > FILE_LIMITS.partBytes) throw new FriendlyError("Pedaço inválido.", 413);
  return json(await receiveAutoPart(req.nextUrl.searchParams, Buffer.from(await req.arrayBuffer())));
});
