import { json, route } from "@/lib/api";
import { createVideo, listVideos } from "@/lib/youtube/service";

// Vídeos (linhas do calendário) de um canal: ?canal=. Criar à mão: { channel, workingTitle, day?, keyword?, format?, role? }.
export const GET = route("org", async ({ org, req }) => json(await listVideos(org, req.nextUrl.searchParams.get("canal"))));

export const POST = route("org", async ({ org, body }) => json(await createVideo(org, await body()), 201));
