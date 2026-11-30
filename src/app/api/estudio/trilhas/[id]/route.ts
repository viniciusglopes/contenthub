import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { trackFile } from "@/lib/studio/trilhas-server";

// UMA faixa da biblioteca de trilhas (?previa=1 = só os 10 s de prévia). Igual para todos os
// clientes: não há dado de organização aqui. O id precisa estar no catálogo. Aceita Range (o
// player do navegador pede pedaços).
export const GET = route("org", async ({ params, req }) => {
  const file = await trackFile(String(params.id || ""), req.nextUrl.searchParams.get("previa") === "1");
  if (!file) return new NextResponse("Trilha não encontrada.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const size = (await stat(file)).size;
  const base = { "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    let end = m[1] && m[2] ? Number(m[2]) : size - 1;
    end = Math.min(end, size - 1);
    start = Math.min(start, end);
    if (start > end || start >= size) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream;
    return new NextResponse(stream, { status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  const stream = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream;
  return new NextResponse(stream, { status: 200, headers: { ...base, "Content-Length": String(size) } });
});
