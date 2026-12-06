import { mkdir, open, readdir, rename, rm, stat, statfs } from "node:fs/promises";
import path from "node:path";
import type { Types } from "mongoose";
import { FriendlyError } from "@/lib/errors";
import { FILE_LIMITS } from "@/lib/google/spec";
import { toObjectId } from "@/lib/tenant";
import MediaAsset from "@/models/MediaAsset";
import { VideoParseError, probeVideo, videoProblems } from "./mp4";
import { fmtBytes } from "./specs";
import { cleanupOrphans, newName, orgDir, quotaBytes, sniff, usedBytes } from "./store";

// VÍDEO GRANDE EM PEDAÇOS (para o YouTube): cada pedido leva até 4 MB, então internet lenta não
// estoura o tempo do servidor e uma queda continua de onde parou. O arquivo em montagem fica na
// pasta da organização da sessão; o código do envio só serve para achar esse arquivo.

/** Espaço que sempre sobra no disco do servidor. */
const DISK_RESERVE = 5 * 1024 ** 3;
const MAX_OPEN = 2;
const ID_RE = /^[a-f0-9]{32}$/;
const part = (org: Types.ObjectId, id: string) => path.join(orgDir(org), `.yt-${id}`);

async function openParts(org: Types.ObjectId, now = Date.now()): Promise<string[]> {
  const out: string[] = [];
  for (const f of await readdir(orgDir(org)).catch(() => [] as string[])) {
    if (!f.startsWith(".yt-")) continue;
    const p = path.join(orgDir(org), f);
    const s = await stat(p).catch(() => null);
    if (s && now - s.mtimeMs > 24 * 3_600_000) await rm(p, { force: true });
    else if (s) out.push(f);
  }
  return out;
}

export async function receivePart(org: Types.ObjectId, input: { id: string; from: number; total: number; name: string; body: Buffer; userId: string }) {
  const { id, from, total, body } = input;
  if (!ID_RE.test(id) || !Number.isSafeInteger(from) || from < 0 || !Number.isSafeInteger(total) || total <= 0) throw new FriendlyError("Envio inválido. Escolha o arquivo de novo.", 400);
  if (total > FILE_LIMITS.maxBytes) throw new FriendlyError(`O vídeo passa do limite de ${fmtBytes(FILE_LIMITS.maxBytes)}.`, 413);
  if (!body.length || body.length > FILE_LIMITS.partBytes || from + body.length > total) throw new FriendlyError("Pedaço inválido. Escolha o arquivo de novo.", 400);
  await mkdir(orgDir(org), { recursive: true });
  const file = part(org, id);
  if (from === 0) {
    await cleanupOrphans(org).catch(() => {});
    const others = (await openParts(org)).filter((f) => f !== `.yt-${id}`);
    if (others.length >= MAX_OPEN) throw new FriendlyError("Já há dois vídeos sendo recebidos nesta conta. Espere terminar; um envio abandonado sai sozinho em 24 horas.", 409);
    const used = await usedBytes(org);
    if (used + total > quotaBytes()) throw new FriendlyError(`O espaço de mídia desta conta não comporta o vídeo (${fmtBytes(used)} de ${fmtBytes(quotaBytes())} em uso). Apague mídias antigas.`, 413);
  }
  const fsInfo = await statfs(orgDir(org));
  if (fsInfo.bavail * fsInfo.bsize - (total - from) < DISK_RESERVE) throw new FriendlyError("O servidor está com pouco espaço para receber este vídeo. Avise o administrador.", 507);
  const size = from === 0 ? 0 : await stat(file).then((s) => s.size, () => -1);
  if (size < 0) throw new FriendlyError("O envio foi interrompido há muito tempo. Escolha o arquivo de novo.", 409);
  // pedaço repetido (a resposta anterior se perdeu) ou fora de ordem: diz onde continuar
  if (size !== from) return { done: false as const, next: size };
  const fh = await open(file, from === 0 ? "w" : "r+", 0o640);
  try {
    await fh.write(body, 0, body.length, from);
  } finally {
    await fh.close();
  }
  if (from + body.length < total) return { done: false as const, next: from + body.length };

  let final = "";
  try {
    const head = Buffer.alloc(32);
    const h = await open(file, "r");
    await h.read(head, 0, 32, 0).finally(() => h.close());
    const type = sniff(head);
    if (type !== "mp4" && type !== "mov") throw new FriendlyError("Envie o vídeo em MP4 ou MOV.", 415);
    const info = await probeVideo(file).catch((e) => {
      if (e instanceof VideoParseError) throw new FriendlyError("Não foi possível ler esse vídeo. Exporte de novo em MP4 e envie.", 400);
      throw e;
    });
    const name = newName(type);
    final = path.join(orgDir(org), name);
    await rename(file, final);
    const asset = await MediaAsset.create({
      organization: org, kind: "video", file: name, mime: type === "mov" ? "video/quicktime" : "video/mp4", bytes: total, width: info.width, height: info.height, durationMs: info.durationMs, fps: info.fps,
      videoCodec: info.videoCodec, audioCodec: info.audioCodec, originalFormat: type, originalName: input.name.replace(/[^\p{L}\p{N} ._()-]/gu, "").slice(0, 120), createdBy: toObjectId(input.userId),
      problems: videoProblems(info, total),
    });
    return { done: true as const, asset };
  } catch (e) {
    await rm(file, { force: true });
    if (final) await rm(final, { force: true });
    throw e;
  }
}
