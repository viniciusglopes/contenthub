import { json, route } from "@/lib/api";
import { getAuto, saveAuto } from "@/lib/google/auto";
import { clientIp } from "@/lib/session";

// PUBLICAÇÃO AUTOMÁTICA (ES-0369), por projeto. GET ?project= mostra a política e os envios automáticos.
// PUT { project, time?, shortsTime?, shortsDays?, previewHours?, previewTo?, enabled?, declaracao? } só o dono.
export const GET = route("org", async ({ org, req }) => json(await getAuto(org, req.nextUrl.searchParams.get("project"))));
export const PUT = route("owner", async ({ org, session, req, body }) => json(await saveAuto({ org, user: session!.user, ip: clientIp(req) }, await body())));
