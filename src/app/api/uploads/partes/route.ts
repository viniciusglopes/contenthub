import { json, route } from "@/lib/api";
import { FriendlyError } from "@/lib/errors";
import { FILE_LIMITS } from "@/lib/google/spec";
import { receivePart } from "@/lib/media/partes";

// Vídeo grande (YouTube) em pedaços de até 4 MB: ?envio=<32 hex>&de=<byte>&total=<bytes>&name=.
// Resposta { done:false, next } (onde continuar) ou { done:true, asset }.
export const POST = route("owner", async ({ org, req, session }) => {
  const q = req.nextUrl.searchParams;
  if (Number(req.headers.get("content-length")) > FILE_LIMITS.partBytes) throw new FriendlyError("Pedaço inválido. Escolha o arquivo de novo.", 413);
  const body = Buffer.from(await req.arrayBuffer());
  const r = await receivePart(org, { id: q.get("envio") || "", from: Number(q.get("de")), total: Number(q.get("total")), name: q.get("name") || "", body, userId: session!.userId });
  return json(r.done ? { done: true, asset: { _id: String(r.asset._id), name: r.asset.originalName, bytes: r.asset.bytes, durationMs: r.asset.durationMs, width: r.asset.width, height: r.asset.height, createdAt: r.asset.createdAt } } : r);
});
