import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { findPreview } from "@/lib/studio/vozes-server";

// PRÉVIA de uma voz do Azure (arquivo já gerado; ouvir não gasta cota). Igual para todos os
// clientes: não há dado de organização aqui. O nome precisa estar no catálogo.
export const GET = route("org", async ({ params }) => {
  const file = await findPreview(String(params.slug || ""));
  if (!file) return new NextResponse("Prévia não encontrada.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const info = await stat(file);
  const stream = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream;
  return new NextResponse(stream, { status: 200, headers: { "Content-Type": "audio/mpeg", "Content-Length": String(info.size), "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
});
