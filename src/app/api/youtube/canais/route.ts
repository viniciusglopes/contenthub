import { json, route } from "@/lib/api";
import { createChannel, listChannels } from "@/lib/youtube/service";

// MÓDULO YOUTUBE: canais em planejamento do projeto (?project=) e criação { project, name?, niche? }.
export const GET = route("org", async ({ org, req }) => json(await listChannels(org, req.nextUrl.searchParams.get("project"))));

export const POST = route("org", async ({ org, body, session }) => json(await createChannel({ org, userId: session!.userId, name: session!.user?.name || "" }, await body()), 201));
