import { json, route } from "@/lib/api";
import { fetchCompetitor } from "@/lib/youtube/service";

// Os 10 vídeos mais vistos do concorrente pela YouTube Data API v3: { ref: "@canal" | link | UC... }.
// Sem chave responde 400 dizendo para colar a lista à mão.
export const POST = route("org", async ({ org, params, body }) => json(await fetchCompetitor(org, params.id, (await body()).ref)));
